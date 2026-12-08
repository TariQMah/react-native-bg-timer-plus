// react-native-bg-timer-plus, iOS implementation of the "RNBackgroundTimer" native module.
//
// Threading: every exported method runs on one private serial queue (methodQueue), and the single
// GCD timer source fires on that queue, so the scheduler state below needs no locks.
//   https://developer.apple.com/documentation/dispatch/dispatch_source_t
//
// Clock: mach_continuous_time() keeps counting while the device sleeps, so lateness and missed
// ticks are measured against real elapsed time. The timer source is armed with dispatch_walltime(),
// whose deadlines also advance during sleep; every wake-up re-reads the continuous clock.
//   https://developer.apple.com/documentation/kernel/1646199-mach_continuous_time
//   https://developer.apple.com/documentation/dispatch/1420517-dispatch_walltime
//
// Background execution: one shared UIApplication background task (instead of one per timer in
// 2.4.1, which caused "Background task creates the risk of termination", #373). iOS grants about
// 30 seconds; the expiration handler ends the task and emits RNBackgroundTimer.expiring.
//   https://developer.apple.com/documentation/uikit/uiapplication/beginbackgroundtask(withname:expirationhandler:)
//   https://developer.apple.com/documentation/uikit/uiapplication/backgroundtimeremaining
//   https://developer.apple.com/documentation/uikit/extending-your-app-s-background-execution-time

#import "RNBackgroundTimer.h"

#import <React/RCTLog.h>
#import <UIKit/UIKit.h>
#import <mach/mach_time.h>
#import <os/log.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <memory>
#include <unordered_map>
#include <vector>

static NSString *const kEventLegacyStart = @"backgroundTimer";
static NSString *const kEventLegacyTimeout = @"backgroundTimer.timeout";
static NSString *const kEventFired = @"RNBackgroundTimer.fired";
static NSString *const kEventExpiring = @"RNBackgroundTimer.expiring";
static NSString *const kEventForegroundService = @"RNBackgroundTimer.foregroundService";

#ifndef BG_TIMER_PLUS_VERSION
#define BG_TIMER_PLUS_VERSION @"2.5.0"
#endif

namespace bgtimerplus {

enum Policy { kCoalesce = 0, kBurst = 1, kSkip = 2 };

static Policy ParsePolicy(NSString *s)
{
  if ([s isEqualToString:@"burst"]) return kBurst;
  if ([s isEqualToString:@"skip"]) return kSkip;
  return kCoalesce;
}

struct Timer {
  double id;
  bool legacy;
  int64_t periodMs;
  Policy policy;
  int64_t deadline;
  uint64_t seq;
};

struct Fire {
  double id;
  bool legacy;
  int count;
  int missed;
  double driftMs;
};

static int SatAdd(int a, int64_t b)
{
  int64_t r = (int64_t)a + b;
  return r > INT32_MAX ? INT32_MAX : (int)r;
}

static int64_t Sanitize(double ms)
{
  if (std::isnan(ms) || ms <= 0) return 0;
  if (ms >= 4.0e15) return (int64_t)4.0e15;
  return (int64_t)std::ceil(ms);
}

/// Same algorithm as android/.../TimerScheduler.java (see the comment there). Single-threaded.
class Scheduler {
 public:
  int64_t ackTimeoutMs = 5000;  // see TimerScheduler.java: long on purpose (JS stalls)
  int maxBurst = 1000;

  static int64_t Key(double id, bool legacy)
  {
    int64_t k = (int64_t)id;
    return legacy ? (k | (int64_t(1) << 62)) : k;
  }

  void Schedule(double id, double delayMs, double periodMs, Policy policy, bool legacy, int64_t now)
  {
    int64_t key = Key(id, legacy);
    RemovePending(key);
    Timer t;
    t.id = id;
    t.legacy = legacy;
    t.periodMs = periodMs > 0 ? std::max<int64_t>(1, Sanitize(periodMs)) : 0;
    t.policy = policy;
    t.deadline = now + Sanitize(delayMs);
    t.seq = ++seq_;
    timers_[key] = t;
  }

  bool Cancel(double id, bool legacy)
  {
    int64_t key = Key(id, legacy);
    // A fired-but-undelivered one-shot lives only in pending_: dropping it is a real cancel too.
    bool hadPending = RemovePending(key);
    return timers_.erase(key) > 0 || hadPending;
  }

  void CancelAll()
  {
    timers_.clear();
    pending_.clear();
    inFlight_ = false;
  }

  size_t ActiveCount() const { return timers_.size(); }

  std::vector<Fire> Poll(int64_t now)
  {
    std::vector<Fire> out;
    // Due timers in deadline order (FIFO on ties), like the Java heap.
    std::vector<int64_t> due;
    for (auto &kv : timers_) {
      if (kv.second.deadline <= now) due.push_back(kv.first);
    }
    std::sort(due.begin(), due.end(), [this](int64_t a, int64_t b) {
      const Timer &ta = timers_[a];
      const Timer &tb = timers_[b];
      if (ta.deadline != tb.deadline) return ta.deadline < tb.deadline;
      return ta.seq < tb.seq;
    });
    for (int64_t key : due) {
      auto it = timers_.find(key);
      if (it == timers_.end()) continue;
      Timer &t = it->second;
      int64_t late = now - t.deadline;
      if (t.periodMs == 0) {
        Fire f{t.id, t.legacy, 1, 0, (double)late};
        bool legacy = t.legacy;
        timers_.erase(it);
        if (legacy) out.push_back(f);
        else Merge(key, kCoalesce, f);
        continue;
      }
      int64_t missedNow = late / t.periodMs;
      Fire f{t.id, false, 1, SatAdd(0, missedNow), (double)(late - missedNow * t.periodMs)};
      if (t.policy == kBurst) {
        f.count = (int)std::min<int64_t>(maxBurst, missedNow + 1);
        f.missed = SatAdd(0, missedNow + 1 - f.count);
      } else if (t.policy == kSkip) {
        f.count = missedNow == 0 ? 1 : 0;
      }
      Merge(key, t.policy, f);
      t.deadline = t.deadline + (missedNow + 1) * t.periodMs;
      t.seq = ++seq_;
    }
    if (!pending_.empty() && (!inFlight_ || now - inFlightSince_ >= ackTimeoutMs)) {
      for (auto &p : pending_) out.push_back(p.second);
      pending_.clear();
      inFlight_ = true;
      inFlightSince_ = now;
    }
    return out;
  }

  void Ack() { inFlight_ = false; }

  /// Absolute ms on the same clock, INT64_MAX = nothing to do, INT64_MIN = now.
  int64_t NextWakeAt() const
  {
    int64_t next = INT64_MAX;
    for (auto &kv : timers_) next = std::min(next, kv.second.deadline);
    if (!pending_.empty()) {
      if (inFlight_) next = std::min(next, inFlightSince_ + ackTimeoutMs);
      else next = INT64_MIN;
    }
    return next;
  }

 private:
  void Merge(int64_t key, Policy policy, const Fire &f)
  {
    for (auto &p : pending_) {
      if (p.first != key) continue;
      Fire &e = p.second;
      e.driftMs = f.driftMs;
      if (policy == kBurst) {
        int64_t total = (int64_t)e.count + f.count;
        int capped = (int)std::min<int64_t>(maxBurst, total);
        e.missed = SatAdd(SatAdd(e.missed, f.missed), total - capped);
        e.count = capped;
      } else if (policy == kSkip) {
        e.missed = SatAdd(e.missed, (int64_t)f.missed + f.count);
      } else {
        e.missed = SatAdd(e.missed, (int64_t)f.missed + f.count);
        e.count = std::max(1, e.count);
      }
      return;
    }
    pending_.emplace_back(key, f);
  }

  bool RemovePending(int64_t key)
  {
    auto it = std::remove_if(pending_.begin(), pending_.end(), [key](const std::pair<int64_t, Fire> &p) {
      return p.first == key;
    });
    bool removed = it != pending_.end();
    pending_.erase(it, pending_.end());
    return removed;
  }

  std::unordered_map<int64_t, Timer> timers_;
  std::vector<std::pair<int64_t, Fire>> pending_;  // insertion-ordered
  uint64_t seq_ = 0;
  bool inFlight_ = false;
  int64_t inFlightSince_ = 0;
};

}  // namespace bgtimerplus

static char kRNBTQueueKey;

typedef NS_ENUM(NSInteger, RNBTTaskMode) {
  RNBTTaskModeWhileTimersActive = 0,
  RNBTTaskModeStart = 1,
  RNBTTaskModeNever = 2,
};

@implementation RNBackgroundTimer {
  dispatch_queue_t _queue;
  dispatch_source_t _source;
  bgtimerplus::Scheduler _scheduler;
  UIBackgroundTaskIdentifier _bgTask;
  // Shared with the expiration handler (main thread): whoever ends the task first wins, so it is
  // never ended twice ("Can't end BackgroundTask ... may have already been ended").
  std::shared_ptr<std::atomic<bool>> _bgTaskEnded;
  RNBTTaskMode _taskMode;
  BOOL _started;
  BOOL _expiredInThisBackground;
  BOOL _debug;
  BOOL _invalidated;
  mach_timebase_info_data_t _timebase;
  os_log_t _log;
}

RCT_EXPORT_MODULE()

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

- (instancetype)init
{
  if (self = [super init]) {
    _queue = dispatch_queue_create("com.bgtimerplus.scheduler", DISPATCH_QUEUE_SERIAL);
    dispatch_queue_set_specific(_queue, &kRNBTQueueKey, &kRNBTQueueKey, NULL);
    _bgTask = UIBackgroundTaskInvalid;
    _taskMode = RNBTTaskModeWhileTimersActive;
    mach_timebase_info(&_timebase);
    _log = os_log_create("com.bgtimerplus", "RNBackgroundTimer");
    NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
    [nc addObserver:self
           selector:@selector(onForeground)
               name:UIApplicationWillEnterForegroundNotification
             object:nil];
    [nc addObserver:self
           selector:@selector(onForeground)
               name:UIApplicationDidBecomeActiveNotification
             object:nil];
  }
  return self;
}

- (dispatch_queue_t)methodQueue
{
  return _queue;
}

- (NSArray<NSString *> *)supportedEvents
{
  return @[ kEventLegacyStart, kEventLegacyTimeout, kEventFired, kEventExpiring, kEventForegroundService ];
}

#pragma mark - clock

- (int64_t)nowMs
{
  uint64_t t = mach_continuous_time();
  return (int64_t)((t * _timebase.numer / _timebase.denom) / NSEC_PER_MSEC);
}

#pragma mark - legacy 2.4.1 surface

RCT_EXPORT_METHOD(start : (double)delay resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
{
  // `delay` is accepted and ignored, as in 2.4.1.
  _started = YES;
  [self syncBackgroundTask];
  NSNumber *task = @(_bgTask);
  dispatch_async(_queue, ^{
    [self emit:kEventLegacyStart body:task];
  });
  resolve(@YES);
}

RCT_EXPORT_METHOD(stop : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
{
  _started = NO;
  [self syncBackgroundTask];
  resolve(@YES);
}

RCT_EXPORT_METHOD(setTimeout : (double)timerId timeout : (double)timeout)
{
  _scheduler.Schedule(timerId, timeout, 0, bgtimerplus::kCoalesce, true, [self nowMs]);
  [self reschedule];
}

RCT_EXPORT_METHOD(clearTimeout : (double)timerId)
{
  _scheduler.Cancel(timerId, true);
  [self reschedule];
}

#pragma mark - scheduler surface

RCT_EXPORT_METHOD(schedule : (double)timerId delayMs : (double)delayMs periodMs : (double)periodMs policy : (NSString *)policy)
{
  _scheduler.Schedule(timerId, delayMs, periodMs, bgtimerplus::ParsePolicy(policy), false, [self nowMs]);
  [self reschedule];
}

RCT_EXPORT_METHOD(cancel : (double)timerId)
{
  _scheduler.Cancel(timerId, false);
  [self reschedule];
}

RCT_EXPORT_METHOD(cancelAll)
{
  _scheduler.CancelAll();
  [self reschedule];
}

RCT_EXPORT_METHOD(ack)
{
  _scheduler.Ack();
  [self tick];
}

RCT_EXPORT_METHOD(configure : (NSDictionary *)options)
{
  id mode = options[@"iosBackgroundTask"];
  if ([mode isKindOfClass:[NSString class]]) {
    if ([mode isEqualToString:@"start"]) _taskMode = RNBTTaskModeStart;
    else if ([mode isEqualToString:@"never"]) _taskMode = RNBTTaskModeNever;
    else _taskMode = RNBTTaskModeWhileTimersActive;
  }
  id ack = options[@"ackTimeoutMs"];
  if ([ack isKindOfClass:[NSNumber class]]) _scheduler.ackTimeoutMs = std::max<int64_t>(50, [ack longLongValue]);
  id burst = options[@"maxBurst"];
  if ([burst isKindOfClass:[NSNumber class]]) _scheduler.maxBurst = (int)std::max<long long>(1, std::min<long long>(1000000, [burst longLongValue]));
  id dbg = options[@"debug"];
  if ([dbg isKindOfClass:[NSNumber class]]) _debug = [dbg boolValue];
  [self reschedule];
}

#pragma mark - platform extras

RCT_EXPORT_METHOD(startForegroundService : (NSDictionary *)options resolve : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
{
  // Android-only concept. iOS has no foreground services; see README "What this cannot do".
  resolve(@NO);
}

RCT_EXPORT_METHOD(stopForegroundService : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
{
  resolve(@NO);
}

RCT_EXPORT_METHOD(isForegroundServiceRunning : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
{
  resolve(@NO);
}

RCT_EXPORT_METHOD(getBackgroundTimeRemaining : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    NSTimeInterval remaining = [UIApplication sharedApplication].backgroundTimeRemaining;
    // DBL_MAX while in the foreground: report -1 ("not limited right now").
    resolve(@(remaining > 1.0e9 ? -1.0 : remaining));
  });
}

RCT_EXPORT_METHOD(getInfo : (RCTPromiseResolveBlock)resolve reject : (RCTPromiseRejectBlock)reject)
{
#ifdef RCT_NEW_ARCH_ENABLED
  BOOL newArch = YES;
#else
  BOOL newArch = NO;
#endif
  NSString *mode = _taskMode == RNBTTaskModeStart ? @"start" : (_taskMode == RNBTTaskModeNever ? @"never" : @"whileTimersActive");
  resolve(@{
    @"implementation" : @"react-native-bg-timer-plus",
    @"version" : BG_TIMER_PLUS_VERSION,
    @"platform" : @"ios",
    @"newArchitecture" : @(newArch),
    @"clock" : @"mach_continuous_time",
    @"activeTimers" : @(_scheduler.ActiveCount()),
    @"started" : @(_started),
    @"backgroundTaskMode" : mode,
    @"backgroundTaskActive" : @(_bgTask != UIBackgroundTaskInvalid),
  });
}

#pragma mark - core loop (on _queue)

- (void)tick
{
  if (_invalidated) return;
  std::vector<bgtimerplus::Fire> fires = _scheduler.Poll([self nowMs]);
  if (!fires.empty()) [self deliver:fires];
  [self reschedule];
}

- (void)reschedule
{
  if (_invalidated) return;
  int64_t at = _scheduler.NextWakeAt();
  if (at == INT64_MAX) {
    // Park the source far in the future (suspend/resume would have to stay balanced).
    if (_source) dispatch_source_set_timer(_source, DISPATCH_TIME_FOREVER, DISPATCH_TIME_FOREVER, 0);
  } else {
    int64_t delay = at == INT64_MIN ? 0 : std::max<int64_t>(0, at - [self nowMs]);
    [self armAfter:delay];
  }
  [self syncBackgroundTask];
}

- (void)armAfter:(int64_t)delayMs
{
  if (!_source) {
    _source = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, _queue);
    __weak RNBackgroundTimer *weakSelf = self;
    dispatch_source_set_event_handler(_source, ^{
      [weakSelf tick];
    });
    dispatch_resume(_source);
  }
  // setTimeout(cb, Infinity) arrives as ~4e15 ms; times NSEC_PER_MSEC that overflows int64 and
  // would wrap to a past deadline (a busy loop). Anything beyond ~100 years simply never fires.
  static const int64_t kMaxArmMs = INT64_MAX / (int64_t)NSEC_PER_MSEC / 3;
  if (delayMs > kMaxArmMs) {
    dispatch_source_set_timer(_source, DISPATCH_TIME_FOREVER, DISPATCH_TIME_FOREVER, 0);
    return;
  }
  // Leeway: 5% of the delay, at most 10 ms, so short timers stay precise and long ones let the
  // system batch wake-ups.
  uint64_t leeway = (uint64_t)std::min<int64_t>(10, delayMs / 20) * NSEC_PER_MSEC;
  dispatch_source_set_timer(
      _source, dispatch_walltime(NULL, (int64_t)delayMs * (int64_t)NSEC_PER_MSEC), DISPATCH_TIME_FOREVER, leeway);
}

- (void)deliver:(const std::vector<bgtimerplus::Fire> &)fires
{
  NSMutableArray *ids = nil, *counts = nil, *missed = nil, *drift = nil;
  for (const auto &f : fires) {
    if (f.legacy) {
      [self emit:kEventLegacyTimeout body:@((int)f.id)];
      continue;
    }
    if (!ids) {
      ids = [NSMutableArray new];
      counts = [NSMutableArray new];
      missed = [NSMutableArray new];
      drift = [NSMutableArray new];
    }
    [ids addObject:@(f.id)];
    [counts addObject:@(f.count)];
    [missed addObject:@(f.missed)];
    [drift addObject:@(f.driftMs)];
  }
  if (ids) {
    NSDictionary *batch = @{@"ids" : ids, @"counts" : counts, @"missed" : missed, @"drift" : drift};
    if (_debug) os_log_debug(_log, "fired %{public}@", batch);
    [self emit:kEventFired body:batch];
  }
}

- (void)emit:(NSString *)name body:(id)body
{
  if (_invalidated) return;
  [self sendEventWithName:name body:body];
}

#pragma mark - background task (on _queue; begin/end are thread-safe)

- (void)syncBackgroundTask
{
  BOOL want;
  switch (_taskMode) {
    case RNBTTaskModeNever:
      want = NO;
      break;
    case RNBTTaskModeStart:
      want = _started;
      break;
    default:
      want = _started || _scheduler.ActiveCount() > 0;
  }
  if (_invalidated) want = NO;
  if (want && _bgTask == UIBackgroundTaskInvalid && !_expiredInThisBackground) {
    __weak RNBackgroundTimer *weakSelf = self;
    __block UIBackgroundTaskIdentifier task = UIBackgroundTaskInvalid;
    auto ended = std::make_shared<std::atomic<bool>>(false);
    task = [[UIApplication sharedApplication] beginBackgroundTaskWithName:@"RNBackgroundTimer"
                                                       expirationHandler:^{
                                                         // Must end the task synchronously here.
                                                         NSTimeInterval left = [UIApplication sharedApplication].backgroundTimeRemaining;
                                                         if (!ended->exchange(true)) {
                                                           [[UIApplication sharedApplication] endBackgroundTask:task];
                                                         }
                                                         RNBackgroundTimer *strongSelf = weakSelf;
                                                         if (!strongSelf) return;
                                                         dispatch_async(strongSelf->_queue, ^{
                                                           if (strongSelf->_bgTask == task) {
                                                             strongSelf->_bgTask = UIBackgroundTaskInvalid;
                                                             strongSelf->_bgTaskEnded.reset();
                                                           }
                                                           strongSelf->_expiredInThisBackground = YES;
                                                           [strongSelf emit:kEventExpiring
                                                                       body:@{@"remaining" : @(left > 1.0e9 ? 0 : left)}];
                                                         });
                                                       }];
    _bgTask = task;
    _bgTaskEnded = ended;
  } else if (!want && _bgTask != UIBackgroundTaskInvalid) {
    [self endBackgroundTaskOnce];
  }
}

- (void)endBackgroundTaskOnce
{
  if (_bgTask == UIBackgroundTaskInvalid) return;
  if (!_bgTaskEnded || !_bgTaskEnded->exchange(true)) {
    [[UIApplication sharedApplication] endBackgroundTask:_bgTask];
  }
  _bgTask = UIBackgroundTaskInvalid;
  _bgTaskEnded.reset();
}

- (void)onForeground
{
  dispatch_async(_queue, ^{
    self->_expiredInThisBackground = NO;
    // GCD deadlines may have been held while the app was suspended: re-evaluate now.
    [self tick];
  });
}

#pragma mark - lifecycle

- (void)invalidate
{
  [[NSNotificationCenter defaultCenter] removeObserver:self];
  dispatch_block_t teardown = ^{
    self->_invalidated = YES;
    self->_scheduler.CancelAll();
    if (self->_source) {
      dispatch_source_cancel(self->_source);
      self->_source = nil;
    }
    [self endBackgroundTaskOnce];
  };
  // The bridge usually invalidates modules on their methodQueue: never dispatch_sync onto it then.
  if (dispatch_get_specific(&kRNBTQueueKey) == &kRNBTQueueKey) teardown();
  else dispatch_sync(_queue, teardown);
  [super invalidate];
}

#ifdef RCT_NEW_ARCH_ENABLED
- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeRNBackgroundTimerSpecJSI>(params);
}
#endif

@end
