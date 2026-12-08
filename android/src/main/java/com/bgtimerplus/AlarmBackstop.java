package com.bgtimerplus;

import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Handler;
import android.os.SystemClock;
import android.util.Log;

/**
 * Optional AlarmManager backstop (configure({ alarmBackstop })). OFF by default.
 *
 * <p>Without a wake lock the CPU sleeps and in-process timers stop. When enabled, the earliest
 * deadline that is at least {@code thresholdMs} away (and only while no wake lock is held) is
 * mirrored into ONE alarm. The alarm targets a receiver registered at runtime (not exported, no
 * manifest entry), so nothing is added to the app manifest and nothing happens after process death.
 *
 * <ul>
 *   <li>"inexact": setAndAllowWhileIdle. May be deferred; in Doze roughly once per 9 minutes.
 *   <li>"exact": setExactAndAllowWhileIdle when AlarmManager.canScheduleExactAlarms() is true
 *       (Android 12+ needs SCHEDULE_EXACT_ALARM or USE_EXACT_ALARM in the APP manifest; this
 *       library never adds those restricted permissions). Falls back to inexact otherwise.
 * </ul>
 *
 * https://developer.android.com/reference/android/app/AlarmManager#setAndAllowWhileIdle(int,%20long,%20android.app.PendingIntent)
 * https://developer.android.com/reference/android/app/AlarmManager#setExactAndAllowWhileIdle(int,%20long,%20android.app.PendingIntent)
 * https://developer.android.com/reference/android/app/AlarmManager#canScheduleExactAlarms()
 * https://developer.android.com/develop/background-work/services/alarms/schedule
 * https://developer.android.com/reference/android/content/Context#registerReceiver(android.content.BroadcastReceiver,%20android.content.IntentFilter,%20java.lang.String,%20android.os.Handler,%20int)
 */
final class AlarmBackstop {
  static final String MODE_OFF = "off";
  static final String MODE_INEXACT = "inexact";
  static final String MODE_EXACT = "exact";

  private final Context context;
  private final AlarmManager alarmManager;
  private final Handler handler;
  private final Runnable onAlarm;
  private final String action;
  private String mode = MODE_OFF;
  private long thresholdMs = 60_000L;
  private long armedFor = -1;
  private PendingIntent pendingIntent;
  private BroadcastReceiver receiver;

  AlarmBackstop(Context context, Handler handler, Runnable onAlarm) {
    this.context = context.getApplicationContext();
    this.alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    this.handler = handler;
    this.onAlarm = onAlarm;
    this.action = context.getPackageName() + ".bgtimerplus.BACKSTOP";
  }

  void setMode(String m) {
    if (MODE_OFF.equals(m) || MODE_INEXACT.equals(m) || MODE_EXACT.equals(m)) {
      mode = m;
      if (MODE_OFF.equals(m)) cancel();
    } else {
      Log.w(RNBackgroundTimerModule.TAG, "Unknown alarmBackstop '" + m + "', keeping " + mode);
    }
  }

  String getMode() {
    return mode;
  }

  void setThresholdMs(long ms) {
    thresholdMs = Math.max(0L, ms);
  }

  boolean canScheduleExact() {
    if (alarmManager == null) return false;
    if (Build.VERSION.SDK_INT < 31) return true;
    return alarmManager.canScheduleExactAlarms();
  }

  /**
   * @param deadline earliest timer deadline in elapsedRealtime ms, or -1 for none
   * @param wakeLockHeld no alarm is needed while the CPU is kept awake anyway
   */
  void update(long deadline, boolean wakeLockHeld) {
    if (MODE_OFF.equals(mode) || deadline < 0 || wakeLockHeld || alarmManager == null) {
      cancel();
      return;
    }
    if (deadline - SystemClock.elapsedRealtime() < thresholdMs) {
      // Short timers: the in-process Handler is good enough; an alarm would only cost battery.
      cancel();
      return;
    }
    if (armedFor == deadline) return;
    arm(deadline);
  }

  @SuppressLint("InlinedApi") // RECEIVER_NOT_EXPORTED is inlined; older releases ignore the flag.
  private void ensureReceiver() {
    if (receiver != null) return;
    receiver =
        new BroadcastReceiver() {
          @Override
          public void onReceive(Context c, Intent intent) {
            armedFor = -1;
            onAlarm.run();
          }
        };
    IntentFilter filter = new IntentFilter(action);
    if (Build.VERSION.SDK_INT >= 26) {
      // RECEIVER_NOT_EXPORTED is a compile-time constant (API 33); API 26-32 ignore the flag and
      // the receiver stays private anyway because the PendingIntent targets our own package.
      // https://developer.android.com/reference/android/content/Context#registerReceiver(android.content.BroadcastReceiver,%20android.content.IntentFilter,%20java.lang.String,%20android.os.Handler,%20int)
      context.registerReceiver(receiver, filter, null, handler, Context.RECEIVER_NOT_EXPORTED);
    } else {
      context.registerReceiver(receiver, filter, null, handler);
    }
  }

  // Exact alarms are only used after canScheduleExact() (AlarmManager#canScheduleExactAlarms on
  // API 31+) and the call is wrapped in a SecurityException catch, so the permission is checked.
  @SuppressLint("MissingPermission")
  private void arm(long deadline) {
    ensureReceiver();
    if (pendingIntent == null) {
      Intent intent = new Intent(action).setPackage(context.getPackageName());
      int flags = PendingIntent.FLAG_UPDATE_CURRENT;
      if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
      pendingIntent = PendingIntent.getBroadcast(context, 0x6274, intent, flags);
    }
    try {
      boolean exact = MODE_EXACT.equals(mode) && canScheduleExact();
      if (Build.VERSION.SDK_INT >= 23) {
        if (exact) {
          alarmManager.setExactAndAllowWhileIdle(
              AlarmManager.ELAPSED_REALTIME_WAKEUP, deadline, pendingIntent);
        } else {
          alarmManager.setAndAllowWhileIdle(
              AlarmManager.ELAPSED_REALTIME_WAKEUP, deadline, pendingIntent);
        }
      } else {
        alarmManager.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, deadline, pendingIntent);
      }
      armedFor = deadline;
    } catch (SecurityException e) {
      Log.w(RNBackgroundTimerModule.TAG, "Alarm backstop not allowed: " + e.getMessage());
    }
  }

  void cancel() {
    if (pendingIntent != null && alarmManager != null) alarmManager.cancel(pendingIntent);
    armedFor = -1;
  }

  void release() {
    cancel();
    if (receiver != null) {
      try {
        context.unregisterReceiver(receiver);
      } catch (IllegalArgumentException ignored) {
        // already unregistered
      }
      receiver = null;
    }
  }
}
