package com.bgtimerplus;

import android.os.Handler;
import android.os.HandlerThread;
import android.os.Process;
import android.os.SystemClock;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.LifecycleEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.core.DeviceEventManagerModule;
import java.util.List;

/**
 * Native module "RNBackgroundTimer" (same name as react-native-background-timer 2.4.1).
 *
 * <p>Threading: every scheduler mutation runs on one dedicated HandlerThread, so TimerScheduler
 * needs no locks and JS-thread calls return immediately.
 * https://developer.android.com/reference/android/os/HandlerThread
 *
 * <p>Clock: SystemClock.elapsedRealtime() (counts deep sleep). Handler.postDelayed uses
 * uptimeMillis (pauses in deep sleep), so after every wake-up we re-read elapsedRealtime and let
 * the scheduler compute real lateness and missed ticks.
 * https://developer.android.com/reference/android/os/SystemClock
 */
public class RNBackgroundTimerModule extends NativeRNBackgroundTimerSpec
    implements LifecycleEventListener {

  static final String TAG = "RNBackgroundTimer";

  // Legacy 2.4.1 events (payloads kept identical).
  static final String EVENT_LEGACY_START = "backgroundTimer";
  static final String EVENT_LEGACY_TIMEOUT = "backgroundTimer.timeout";
  // New events.
  static final String EVENT_FIRED = "RNBackgroundTimer.fired";
  static final String EVENT_FGS = "RNBackgroundTimer.foregroundService";

  private final HandlerThread thread;
  private final Handler handler;
  private final TimerScheduler scheduler = new TimerScheduler();
  private final WakeLockController wakeLocks;
  private final AlarmBackstop alarms;

  // Touched only on the scheduler thread.
  private boolean started = false;
  private boolean debug = false;
  private volatile boolean invalidated = false;

  private final Runnable tick = this::runTick;
  private final ForegroundServiceController.Listener fgsListener = this::emitForegroundServiceEvent;

  public RNBackgroundTimerModule(ReactApplicationContext reactContext) {
    super(reactContext);
    thread = new HandlerThread("RNBackgroundTimer", Process.THREAD_PRIORITY_DEFAULT);
    thread.start();
    handler = new Handler(thread.getLooper());
    wakeLocks = new WakeLockController(reactContext);
    alarms = new AlarmBackstop(reactContext, handler, this::onAlarm);
    reactContext.addLifecycleEventListener(this);
    ForegroundServiceController.attach(reactContext, fgsListener);
  }

  // ---------------------------------------------------------------- legacy surface

  @Override
  public void start(double delay, Promise promise) {
    // `delay` is accepted and ignored, exactly like 2.4.1.
    handler.post(
        () -> {
          started = true;
          syncPower();
          emit(EVENT_LEGACY_START, null);
        });
    promise.resolve(true);
  }

  @Override
  public void stop(Promise promise) {
    handler.post(
        () -> {
          started = false;
          syncPower();
        });
    promise.resolve(true);
  }

  @Override
  public void setTimeout(double id, double timeout) {
    handler.post(
        () -> {
          scheduler.schedule(id, timeout, 0, TimerScheduler.POLICY_COALESCE, true, now());
          reschedule();
        });
  }

  @Override
  public void clearTimeout(double id) {
    handler.post(
        () -> {
          scheduler.cancel(id, true);
          reschedule();
        });
  }

  // ---------------------------------------------------------------- scheduler surface

  @Override
  public void schedule(double id, double delayMs, double periodMs, String policy) {
    final int p = TimerScheduler.parsePolicy(policy);
    handler.post(
        () -> {
          scheduler.schedule(id, delayMs, periodMs, p, false, now());
          reschedule();
        });
  }

  @Override
  public void cancel(double id) {
    handler.post(
        () -> {
          scheduler.cancel(id, false);
          reschedule();
        });
  }

  @Override
  public void cancelAll() {
    handler.post(
        () -> {
          scheduler.cancelAll();
          reschedule();
        });
  }

  @Override
  public void ack() {
    handler.post(
        () -> {
          scheduler.ack(now());
          runTick();
        });
  }

  @Override
  public void configure(ReadableMap options) {
    final String wakeLock = optString(options, "wakeLock", null);
    final double wakeLockTimeoutMs = optDouble(options, "wakeLockTimeoutMs", Double.NaN);
    final String alarmBackstop = optString(options, "alarmBackstop", null);
    final double alarmThresholdMs = optDouble(options, "alarmBackstopThresholdMs", Double.NaN);
    final double ackTimeoutMs = optDouble(options, "ackTimeoutMs", Double.NaN);
    final double maxBurst = optDouble(options, "maxBurst", Double.NaN);
    final Boolean dbg =
        options.hasKey("debug") && !options.isNull("debug") ? options.getBoolean("debug") : null;
    handler.post(
        () -> {
          if (wakeLock != null) wakeLocks.setMode(wakeLock);
          if (!Double.isNaN(wakeLockTimeoutMs)) wakeLocks.setTimeoutMs((long) wakeLockTimeoutMs);
          if (alarmBackstop != null) alarms.setMode(alarmBackstop);
          if (!Double.isNaN(alarmThresholdMs)) alarms.setThresholdMs((long) alarmThresholdMs);
          if (!Double.isNaN(ackTimeoutMs)) scheduler.ackTimeoutMs = Math.max(50L, (long) ackTimeoutMs);
          if (!Double.isNaN(maxBurst)) scheduler.maxBurst = (int) Math.max(1, Math.min(1_000_000, maxBurst));
          if (dbg != null) debug = dbg;
          syncPower();
          reschedule();
        });
  }

  // ---------------------------------------------------------------- platform extras

  @Override
  public void startForegroundService(ReadableMap options, Promise promise) {
    ForegroundServiceController.start(getReactApplicationContext(), options, promise);
  }

  @Override
  public void stopForegroundService(Promise promise) {
    ForegroundServiceController.stop(getReactApplicationContext(), promise);
  }

  @Override
  public void isForegroundServiceRunning(Promise promise) {
    promise.resolve(ForegroundServiceController.isRunning());
  }

  @Override
  public void getBackgroundTimeRemaining(Promise promise) {
    // Android has no per-app background time budget like iOS. -1 = "not limited by the OS clock".
    promise.resolve(-1.0);
  }

  @Override
  public void getInfo(Promise promise) {
    handler.post(
        () -> {
          WritableMap m = Arguments.createMap();
          m.putString("implementation", "react-native-bg-timer-plus");
          m.putString("version", BuildConfig.BG_TIMER_PLUS_VERSION);
          m.putString("platform", "android");
          m.putBoolean("newArchitecture", BuildConfig.IS_NEW_ARCHITECTURE_ENABLED);
          m.putString("clock", "SystemClock.elapsedRealtime");
          m.putInt("activeTimers", scheduler.activeCount());
          m.putBoolean("started", started);
          m.putString("wakeLockMode", wakeLocks.getMode());
          m.putBoolean("wakeLockHeld", wakeLocks.isHeld());
          m.putString("alarmBackstop", alarms.getMode());
          m.putBoolean("exactAlarmsAllowed", alarms.canScheduleExact());
          m.putBoolean("foregroundServiceRunning", ForegroundServiceController.isRunning());
          m.putBoolean(
              "foregroundServiceDeclared",
              ForegroundServiceController.isDeclared(getReactApplicationContext()));
          m.putArray(
              "foregroundServiceTypesDeclared",
              ForegroundServiceController.declaredTypes(getReactApplicationContext()));
          m.putInt("sdkInt", android.os.Build.VERSION.SDK_INT);
          promise.resolve(m);
        });
  }

  @Override
  public void addListener(String eventName) {
    // Required by NativeEventEmitter on RN >= 0.65 (fixes the 2.4.1 warning, issue #366).
  }

  @Override
  public void removeListeners(double count) {
    // See addListener.
  }

  // ---------------------------------------------------------------- core loop (scheduler thread)

  private static long now() {
    return SystemClock.elapsedRealtime();
  }

  private void runTick() {
    if (invalidated) return;
    List<TimerScheduler.Fire> fires = scheduler.poll(now());
    if (!fires.isEmpty() && !deliver(fires)) scheduler.deliveryFailed();
    reschedule();
  }

  private void onAlarm() {
    // AlarmManager woke the device: hold the CPU briefly so JS can run the callbacks.
    wakeLocks.acquireBurst(10_000L);
    runTick();
  }

  private void reschedule() {
    handler.removeCallbacks(tick);
    long at = scheduler.nextWakeAt();
    if (at != Long.MAX_VALUE) {
      long delay = at == Long.MIN_VALUE ? 0 : Math.max(0L, at - now());
      handler.postDelayed(tick, delay);
    }
    syncPower();
    long earliest = scheduler.earliestDeadline();
    alarms.update(earliest == Long.MAX_VALUE ? -1 : earliest, wakeLocks.isHeld());
  }

  private void syncPower() {
    wakeLocks.sync(started, scheduler.activeCount() > 0);
  }

  /** @return false when the batched event could not be emitted (no active React instance). */
  private boolean deliver(List<TimerScheduler.Fire> fires) {
    WritableArray ids = null;
    WritableArray counts = null;
    WritableArray missed = null;
    WritableArray drift = null;
    for (TimerScheduler.Fire f : fires) {
      if (f.legacy) {
        // 2.4.1 payload: the bare numeric id (it was an int on Android).
        emit(EVENT_LEGACY_TIMEOUT, (int) f.id);
        continue;
      }
      if (ids == null) {
        ids = Arguments.createArray();
        counts = Arguments.createArray();
        missed = Arguments.createArray();
        drift = Arguments.createArray();
      }
      ids.pushDouble(f.id);
      counts.pushInt(f.count);
      missed.pushInt(f.missed);
      drift.pushDouble(f.driftMs);
    }
    if (ids != null) {
      WritableMap batch = Arguments.createMap();
      batch.putArray("ids", ids);
      batch.putArray("counts", counts);
      batch.putArray("missed", missed);
      batch.putArray("drift", drift);
      if (debug) Log.d(TAG, "fired " + batch);
      return emit(EVENT_FIRED, batch);
    }
    return true;
  }

  private boolean emit(String event, @Nullable Object payload) {
    ReactApplicationContext ctx = getReactApplicationContext();
    if (invalidated || !ctx.hasActiveReactInstance()) return false;
    try {
      ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class).emit(event, payload);
      return true;
    } catch (RuntimeException e) {
      // The JS runtime can go away between the check and the call (reload). Never crash the app.
      Log.w(TAG, "emit " + event + " failed", e);
      return false;
    }
  }

  private void emitForegroundServiceEvent(WritableMap payload) {
    emit(EVENT_FGS, payload);
  }

  // ---------------------------------------------------------------- lifecycle

  @Override
  public void onHostResume() {
    // Re-evaluate right away: Handler delays paused while the device was in deep sleep.
    handler.post(tick);
  }

  @Override
  public void onHostPause() {}

  @Override
  public void onHostDestroy() {
    // 2.4.1 released its wake lock here; keep that behaviour for the start()/stop() lock.
    handler.post(
        () -> {
          started = false;
          syncPower();
        });
  }

  @Override
  public void invalidate() {
    invalidated = true;
    getReactApplicationContext().removeLifecycleEventListener(this);
    handler.removeCallbacksAndMessages(null);
    handler.post(
        () -> {
          scheduler.cancelAll();
          alarms.release();
          wakeLocks.releaseAll();
          thread.quitSafely();
        });
    ForegroundServiceController.detach(getReactApplicationContext(), fgsListener);
    super.invalidate();
  }

  // ---------------------------------------------------------------- helpers

  @Nullable
  private static String optString(@NonNull ReadableMap m, String key, @Nullable String def) {
    return m.hasKey(key) && !m.isNull(key) ? m.getString(key) : def;
  }

  private static double optDouble(@NonNull ReadableMap m, String key, double def) {
    return m.hasKey(key) && !m.isNull(key) ? m.getDouble(key) : def;
  }
}
