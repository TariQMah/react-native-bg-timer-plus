package com.bgtimerplus;

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.PowerManager;
import android.util.Log;

/**
 * Partial wake lock policy. Only touched on the scheduler thread.
 *
 * <p>Modes (configure({ wakeLock })):
 *
 * <ul>
 *   <li>"start" (default, same as 2.4.1): held between start() and stop().
 *   <li>"whileTimersActive": also held while any timer exists, so screen-off timers stay on time.
 *   <li>"never": never held (timers then pause while the CPU sleeps).
 * </ul>
 *
 * <p>The lock is not reference counted (one acquire / one release). Tag uses the "app:component"
 * format so the InvalidWakeLockTag lint passes (2.4.1 used "rohit_bg_wakelock", issue #531).
 * https://developer.android.com/reference/android/os/PowerManager#newWakeLock(int,%20java.lang.String)
 * https://developer.android.com/develop/background-work/background-tasks/awake/wakelock
 */
final class WakeLockController {
  static final String MODE_START = "start";
  static final String MODE_WHILE_TIMERS = "whileTimersActive";
  static final String MODE_NEVER = "never";

  private final PowerManager.WakeLock lock;
  private final PowerManager.WakeLock burst;
  private String mode = MODE_START;
  private long timeoutMs = 0;

  WakeLockController(Context context) {
    PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
    lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RNBackgroundTimer:timers");
    lock.setReferenceCounted(false);
    burst = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RNBackgroundTimer:alarm");
    burst.setReferenceCounted(false);
  }

  void setMode(String m) {
    if (MODE_START.equals(m) || MODE_WHILE_TIMERS.equals(m) || MODE_NEVER.equals(m)) {
      mode = m;
    } else {
      Log.w(RNBackgroundTimerModule.TAG, "Unknown wakeLock mode '" + m + "', keeping " + mode);
    }
  }

  String getMode() {
    return mode;
  }

  /** 0 = no cap (2.4.1 behaviour). Otherwise the lock auto-releases after this many ms. */
  void setTimeoutMs(long ms) {
    timeoutMs = Math.max(0L, ms);
  }

  boolean isHeld() {
    return lock.isHeld();
  }

  @SuppressLint("WakelockTimeout") // Deliberate: 2.4.1 semantics; opt-in cap via wakeLockTimeoutMs.
  void sync(boolean started, boolean timersActive) {
    boolean want;
    switch (mode) {
      case MODE_NEVER:
        want = false;
        break;
      case MODE_WHILE_TIMERS:
        want = started || timersActive;
        break;
      default:
        want = started;
    }
    if (want && !lock.isHeld()) {
      if (timeoutMs > 0) lock.acquire(timeoutMs);
      else lock.acquire();
    } else if (!want && lock.isHeld()) {
      lock.release();
    }
  }

  /** Short, always time-limited lock used after an AlarmManager wake-up. */
  void acquireBurst(long ms) {
    if (MODE_NEVER.equals(mode)) return;
    burst.acquire(ms);
  }

  void releaseAll() {
    if (lock.isHeld()) lock.release();
    if (burst.isHeld()) burst.release();
  }
}
