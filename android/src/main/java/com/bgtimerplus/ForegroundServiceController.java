package com.bgtimerplus;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.Nullable;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableType;
import com.facebook.react.bridge.WritableArray;
import com.facebook.react.bridge.WritableMap;

/**
 * Opt-in foreground service. NOTHING is merged into the app manifest by this library: the app
 * declares {@link BackgroundTimerService} with its own foregroundServiceType(s) and permissions,
 * through the Expo config plugin or by hand (README, "Foreground service"). This keeps Play
 * Console FGS declarations under the developer's control. specialUse is never a default.
 *
 * https://developer.android.com/develop/background-work/services/fgs
 * https://developer.android.com/develop/background-work/services/fgs/service-types
 * https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start
 * https://developer.android.com/reference/android/app/Service#startForeground(int,%20android.app.Notification,%20int)
 */
final class ForegroundServiceController {
  interface Listener {
    void onEvent(WritableMap payload);
  }

  static final String E_NOT_DECLARED = FgsErrors.E_NOT_DECLARED;
  static final String E_TYPE_NOT_DECLARED = FgsErrors.E_TYPE_NOT_DECLARED;
  static final String E_START_NOT_ALLOWED = FgsErrors.E_START_NOT_ALLOWED;
  static final String E_PERMISSION = FgsErrors.E_PERMISSION;
  static final String E_INVALID_TYPE = FgsErrors.E_INVALID_TYPE;
  static final String E_UNKNOWN = FgsErrors.E_UNKNOWN;

  private static final Handler main = new Handler(Looper.getMainLooper());
  static final FgsLifecycle lifecycle = new FgsLifecycle();
  @Nullable private static Promise pendingStart;
  @Nullable private static Listener listener;
  private static boolean stopOnInvalidate = true;

  private ForegroundServiceController() {}

  static void attach(ReactApplicationContext ctx, Listener l) {
    listener = l;
  }

  /** Only clears the listener it registered: a reloaded module may already have attached. */
  static void detach(ReactApplicationContext ctx, Listener l) {
    if (listener == l) listener = null;
    // Deferred while a start is pending: stopping before startForeground() crashes the app.
    if (stopOnInvalidate && lifecycle.requestStop() == FgsLifecycle.STOP_NOW) {
      ctx.stopService(new Intent(ctx, BackgroundTimerService.class));
    }
  }

  static boolean isRunning() {
    return lifecycle.isRunning();
  }

  @Nullable
  static ServiceInfo serviceInfo(Context ctx) {
    try {
      return ctx.getPackageManager()
          .getServiceInfo(new ComponentName(ctx, BackgroundTimerService.class), 0);
    } catch (PackageManager.NameNotFoundException e) {
      return null;
    }
  }

  static boolean isDeclared(Context ctx) {
    return serviceInfo(ctx) != null;
  }

  static WritableArray declaredTypes(Context ctx) {
    WritableArray out = Arguments.createArray();
    ServiceInfo si = serviceInfo(ctx);
    if (si == null || Build.VERSION.SDK_INT < 29) return out;
    int mask = si.getForegroundServiceType();
    for (int i = 0; i < FgsTypes.NAMES.length; i++) {
      if ((mask & FgsTypes.VALUES[i]) != 0) out.pushString(FgsTypes.NAMES[i]);
    }
    return out;
  }

  static void start(ReactApplicationContext ctx, ReadableMap options, Promise promise) {
    ServiceInfo si = serviceInfo(ctx);
    if (si == null) {
      promise.reject(
          E_NOT_DECLARED,
          "com.bgtimerplus.BackgroundTimerService is not declared in AndroidManifest.xml. Add it with"
              + " the Expo config plugin (foregroundService.enabled) or by hand; see README"
              + " 'Foreground service'.");
      return;
    }
    int requested;
    try {
      requested = FgsTypes.parse(options.hasKey("type") ? dynamicTypes(options) : null);
    } catch (IllegalArgumentException e) {
      promise.reject(E_INVALID_TYPE, e.getMessage());
      return;
    }
    if (Build.VERSION.SDK_INT >= 29 && requested != FgsTypes.MANIFEST) {
      int declared = si.getForegroundServiceType();
      if ((requested & ~declared) != 0) {
        promise.reject(
            E_TYPE_NOT_DECLARED,
            "Requested foregroundServiceType is not declared on BackgroundTimerService (declared: "
                + declaredTypes(ctx).toArrayList()
                + "). Add it to android:foregroundServiceType in the manifest / config plugin.");
        return;
      }
    }
    // Preflight: a start that fails INSIDE the service leaves a started-but-not-foreground service
    // (crash risk on Android 8-13), so reject missing permissions here, before starting anything.
    int effective =
        requested == FgsTypes.MANIFEST
            ? (Build.VERSION.SDK_INT >= 29 ? si.getForegroundServiceType() : 0)
            : requested;
    String missing = missingPermissions(ctx, effective);
    if (missing != null) {
      promise.reject(
          E_PERMISSION,
          "Missing permission(s) for the foreground service: "
              + missing
              + ". Declare them in AndroidManifest.xml (the config plugin does) and request the"
              + " runtime ones (location / camera / microphone) before starting.");
      return;
    }
    if (options.hasKey("stopOnInvalidate") && !options.isNull("stopOnInvalidate")) {
      stopOnInvalidate = options.getBoolean("stopOnInvalidate");
    }

    Bundle extras = Arguments.toBundle(options);
    Intent intent = new Intent(ctx, BackgroundTimerService.class);
    if (extras != null) intent.putExtras(extras);
    intent.putExtra(BackgroundTimerService.EXTRA_TYPE_MASK, requested);

    synchronized (ForegroundServiceController.class) {
      if (pendingStart != null) {
        pendingStart.reject(E_UNKNOWN, "Superseded by a newer startForegroundService() call.");
      }
      pendingStart = promise;
    }
    lifecycle.beginStart();
    try {
      if (Build.VERSION.SDK_INT >= 26) {
        ctx.startForegroundService(intent);
      } else {
        ctx.startService(intent);
      }
    } catch (RuntimeException e) {
      // Android 12+: ForegroundServiceStartNotAllowedException when the app is in the background
      // and no exemption applies. Nothing was started, so nothing has to be stopped.
      lifecycle.startCallFailed();
      settle(false, FgsErrors.codeFor(e), e.getMessage());
    }
  }

  static void stop(Context ctx, Promise promise) {
    int action = lifecycle.requestStop();
    if (action == FgsLifecycle.STOP_NOW) {
      ctx.stopService(new Intent(ctx, BackgroundTimerService.class));
      emit("stopped", null);
    }
    // DEFERRED: the service stops itself right after its pending startForeground() call.
    promise.resolve(action != FgsLifecycle.NOOP);
  }

  @Nullable
  private static String missingPermissions(Context ctx, int typeMask) {
    StringBuilder sb = null;
    for (String[] group : FgsTypes.requiredPermissions(typeMask, Build.VERSION.SDK_INT)) {
      boolean ok = false;
      for (String p : group) {
        if (ctx.checkPermission(p, android.os.Process.myPid(), android.os.Process.myUid())
            == PackageManager.PERMISSION_GRANTED) {
          ok = true;
          break;
        }
      }
      if (!ok) {
        if (sb == null) sb = new StringBuilder();
        else sb.append(", ");
        sb.append(group.length == 1 ? group[0] : "one of " + java.util.Arrays.toString(group));
      }
    }
    return sb == null ? null : sb.toString();
  }

  // ----- called by the service (main thread)

  /** @return true when stop() / a reload arrived during the start: the service must stop now. */
  static boolean onStarted(int typeMask) {
    boolean stopNow = lifecycle.started(true);
    settle(true, null, null);
    WritableMap extra = Arguments.createMap();
    extra.putInt("typeMask", typeMask);
    emit("started", extra);
    return stopNow;
  }

  static void onStartFailed(String code, String message) {
    lifecycle.started(false);
    settle(false, code, message);
    WritableMap extra = Arguments.createMap();
    extra.putString("code", code);
    extra.putString("message", message);
    emit("failed", extra);
  }

  static void onStopped(String reason) {
    boolean was = lifecycle.stopped();
    if (was) {
      WritableMap extra = Arguments.createMap();
      extra.putString("reason", reason);
      emit("stopped", extra);
    }
  }

  static void onTimeout(int fgsType) {
    WritableMap extra = Arguments.createMap();
    extra.putString("type", FgsTypes.nameOf(fgsType));
    emit("timeout", extra);
  }

  private static void settle(boolean ok, @Nullable String code, @Nullable String message) {
    Promise p;
    synchronized (ForegroundServiceController.class) {
      p = pendingStart;
      pendingStart = null;
    }
    if (p == null) return;
    if (ok) p.resolve(true);
    else p.reject(code != null ? code : E_UNKNOWN, message != null ? message : "unknown error");
  }

  private static void emit(String state, @Nullable WritableMap extra) {
    final Listener l = listener;
    if (l == null) return;
    WritableMap payload = Arguments.createMap();
    payload.putString("state", state);
    if (extra != null) payload.merge(extra);
    main.post(() -> l.onEvent(payload));
  }

  @Nullable
  private static Object dynamicTypes(ReadableMap options) {
    if (options.isNull("type")) return null;
    if (options.getType("type") == ReadableType.Array) {
      ReadableArray arr = options.getArray("type");
      String[] out = new String[arr == null ? 0 : arr.size()];
      for (int i = 0; i < out.length; i++) out[i] = arr.getString(i);
      return out;
    }
    return options.getString("type");
  }
}
