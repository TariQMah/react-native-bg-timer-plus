package com.bgtimerplus;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import androidx.annotation.Nullable;

/**
 * Foreground service that keeps the app process at foreground priority while JS timers run.
 * Declared ONLY by the app (config plugin or manual manifest), never by this library.
 *
 * <p>Timeouts: shortService (Android 14+) and dataSync / mediaProcessing (Android 15+) have time
 * limits; the system calls onTimeout and the service must stop within seconds or the app crashes.
 * We stop immediately and emit a "timeout" event to JS.
 * https://developer.android.com/reference/android/app/Service#onTimeout(int,%20int)
 * https://developer.android.com/develop/background-work/services/fgs/timeout
 * https://developer.android.com/reference/android/app/Notification.Builder#setForegroundServiceBehavior(int)
 */
public class BackgroundTimerService extends Service {
  static final String EXTRA_TYPE_MASK = "com.bgtimerplus.TYPE_MASK";
  static final String DEFAULT_CHANNEL_ID = "bg-timer-plus";
  static final int DEFAULT_NOTIFICATION_ID = 0x6274; // "bt"

  private boolean stopOnTaskRemoved = true;
  private boolean timedOut = false;

  @Nullable
  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }

  @Override
  public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
    Bundle extras = intent != null && intent.getExtras() != null ? intent.getExtras() : new Bundle();
    int typeMask = extras.getInt(EXTRA_TYPE_MASK, FgsTypes.MANIFEST);
    timedOut = false;
    stopOnTaskRemoved = extras.getBoolean("stopOnTaskRemoved", true);
    int notificationId = (int) extras.getDouble("notificationId", DEFAULT_NOTIFICATION_ID);
    // startForeground(0, ...) is not a valid foreground start (id 0 means "no notification").
    if (notificationId == 0) notificationId = DEFAULT_NOTIFICATION_ID;
    try {
      Notification n = buildNotification(extras);
      if (Build.VERSION.SDK_INT >= 29) {
        startForeground(notificationId, n, typeMask);
      } else {
        startForeground(notificationId, n);
      }
      if (ForegroundServiceController.onStarted(typeMask)) {
        // stopForegroundService() or a JS reload arrived while this start was pending.
        stopNow();
      }
    } catch (RuntimeException e) {
      // SecurityException (missing permission), ForegroundServiceStartNotAllowedException (12+),
      // ForegroundServiceTypeException (14+), IllegalArgumentException (type not in manifest,
      // 10-13), bad notification... See FgsErrors for the mapping.
      ForegroundServiceController.onStartFailed(FgsErrors.codeFor(e), e.toString());
      recoverThenStop(notificationId);
    }
    // Timers live in the JS runtime of this process; restarting the service alone is useless.
    return START_NOT_STICKY;
  }

  /**
   * After startForegroundService() the service must call startForeground() before it stops, or
   * Android 8-13 crash the whole app ("did not then call Service.startForeground()"). Try once
   * with a minimal notification and the manifest types (works when only the requested type was
   * the problem), then stop. Permission problems are rejected before the start (preflight in
   * ForegroundServiceController), so this path is rare.
   */
  private void recoverThenStop(int notificationId) {
    try {
      Notification n = fallbackNotification();
      if (Build.VERSION.SDK_INT >= 29) {
        startForeground(notificationId, n, FgsTypes.MANIFEST);
      } else {
        startForeground(notificationId, n);
      }
    } catch (RuntimeException ignored) {
      // Nothing else can satisfy the contract; stop anyway.
    }
    stopNow();
  }

  @SuppressWarnings("deprecation") // stopForeground(boolean) only below API 24
  private void stopNow() {
    if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
    else stopForeground(true);
    stopSelf();
  }

  private Notification fallbackNotification() {
    Context ctx = getApplicationContext();
    Notification.Builder b;
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
      if (nm.getNotificationChannel(DEFAULT_CHANNEL_ID) == null) {
        nm.createNotificationChannel(
            new NotificationChannel(
                DEFAULT_CHANNEL_ID, "Background tasks", NotificationManager.IMPORTANCE_LOW));
      }
      b = new Notification.Builder(ctx, DEFAULT_CHANNEL_ID);
    } else {
      b = new Notification.Builder(ctx);
    }
    return b.setSmallIcon(android.R.drawable.ic_popup_reminder)
        .setContentTitle(String.valueOf(ctx.getPackageManager().getApplicationLabel(ctx.getApplicationInfo())))
        .build();
  }

  @Override
  public void onTaskRemoved(Intent rootIntent) {
    if (stopOnTaskRemoved) {
      ForegroundServiceController.onStopped("taskRemoved");
      stopSelf();
    }
    super.onTaskRemoved(rootIntent);
  }

  // Android 14 (API 34): called for shortService when its time limit is reached.
  public void onTimeout(int startId) {
    if (timedOut) return;
    timedOut = true;
    ForegroundServiceController.onTimeout(2048);
    ForegroundServiceController.onStopped("timeout");
    stopSelf();
  }

  // Android 15 (API 35): called for dataSync / mediaProcessing (and shortService) time limits.
  public void onTimeout(int startId, int fgsType) {
    if (timedOut) return;
    timedOut = true;
    ForegroundServiceController.onTimeout(fgsType);
    ForegroundServiceController.onStopped("timeout");
    stopSelf();
  }

  @Override
  public void onDestroy() {
    ForegroundServiceController.onStopped("destroyed");
    super.onDestroy();
  }

  private Notification buildNotification(Bundle o) {
    Context ctx = getApplicationContext();
    String channelId = o.getString("channelId", DEFAULT_CHANNEL_ID);
    String channelName = o.getString("channelName", "Background tasks");
    if (Build.VERSION.SDK_INT >= 26) {
      NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
      if (nm.getNotificationChannel(channelId) == null) {
        NotificationChannel ch =
            new NotificationChannel(channelId, channelName, importance(o.getString("importance")));
        String desc = o.getString("channelDescription");
        if (desc != null) ch.setDescription(desc);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
      }
    }

    Notification.Builder b =
        Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, channelId) : new Notification.Builder(ctx);
    ApplicationInfo ai = ctx.getApplicationInfo();
    String title = o.getString("title");
    if (title == null) title = String.valueOf(ctx.getPackageManager().getApplicationLabel(ai));
    b.setContentTitle(title);
    b.setContentText(o.getString("text", "Running in the background"));
    b.setSmallIcon(resolveIcon(ctx, o.getString("smallIcon"), ai.icon));
    b.setOngoing(o.getBoolean("ongoing", true));
    b.setOnlyAlertOnce(true);
    b.setShowWhen(o.getBoolean("showWhen", false));
    String color = o.getString("color");
    if (color != null) {
      try {
        b.setColor(Color.parseColor(color));
      } catch (IllegalArgumentException ignored) {
        // invalid color string: keep the default
      }
    }
    if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_LOW);
    if (Build.VERSION.SDK_INT >= 31) {
      String behavior = o.getString("notificationBehavior", "default");
      if ("immediate".equals(behavior)) {
        b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
      } else if ("deferred".equals(behavior)) {
        b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_DEFERRED);
      }
    }
    Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
    if (launch != null && o.getBoolean("openAppOnTap", true)) {
      int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
      if (Build.VERSION.SDK_INT >= 23) piFlags |= PendingIntent.FLAG_IMMUTABLE;
      b.setContentIntent(PendingIntent.getActivity(ctx, 0, launch, piFlags));
    }
    return b.build();
  }

  private static int importance(@Nullable String s) {
    if (Build.VERSION.SDK_INT < 24) return 2;
    if ("min".equals(s)) return NotificationManager.IMPORTANCE_MIN;
    if ("default".equals(s)) return NotificationManager.IMPORTANCE_DEFAULT;
    if ("high".equals(s)) return NotificationManager.IMPORTANCE_HIGH;
    return NotificationManager.IMPORTANCE_LOW;
  }

  // The icon is chosen from JS by resource name, so a by-name lookup is unavoidable. Apps that use
  // resource shrinking must keep that drawable (res/raw/keep.xml, tools:keep="@drawable/<name>").
  // https://developer.android.com/build/shrink-code#keep-resources
  @SuppressLint("DiscouragedApi")
  private static int resolveIcon(Context ctx, @Nullable String name, int fallback) {
    if (name != null && !name.isEmpty()) {
      int id = ctx.getResources().getIdentifier(name, "drawable", ctx.getPackageName());
      if (id == 0) id = ctx.getResources().getIdentifier(name, "mipmap", ctx.getPackageName());
      if (id != 0) return id;
    }
    return fallback != 0 ? fallback : android.R.drawable.ic_popup_reminder;
  }
}
