package com.bgtimerplus;

import com.facebook.proguard.annotations.DoNotStrip;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReactModuleWithSpec;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.turbomodule.core.interfaces.TurboModule;

/**
 * Old Architecture copy of the class that codegen generates from src/NativeRNBackgroundTimer.ts
 * on the New Architecture (builder-bob templates are new-arch only, so this is hand-written).
 *
 * <p>It implements ReactModuleWithSpec (like every generated old-arch spec) on purpose: RN 0.71's
 * JavaModuleWrapper.findMethods only reads {@code @ReactMethod} annotations from the superclass
 * when that superclass is a ReactModuleWithSpec. Without it the module registers but exposes ZERO
 * JS methods (NativeModules.RNBackgroundTimer.schedule is undefined) and the JS layer silently
 * falls back to JS timers. It also implements TurboModule so the concrete module is the same
 * class on both architectures. Keep it in sync with the
 * TS spec (a unit test in src/__tests__/spec-parity.test.ts checks the method names).
 */
public abstract class NativeRNBackgroundTimerSpec extends ReactContextBaseJavaModule
    implements ReactModuleWithSpec, TurboModule {
  public static final String NAME = "RNBackgroundTimer";

  public NativeRNBackgroundTimerSpec(ReactApplicationContext reactContext) {
    super(reactContext);
  }

  @Override
  public String getName() {
    return NAME;
  }

  @ReactMethod
  @DoNotStrip
  public abstract void start(double delay, Promise promise);

  @ReactMethod
  @DoNotStrip
  public abstract void stop(Promise promise);

  @ReactMethod
  @DoNotStrip
  public abstract void setTimeout(double id, double timeout);

  @ReactMethod
  @DoNotStrip
  public abstract void clearTimeout(double id);

  @ReactMethod
  @DoNotStrip
  public abstract void schedule(double id, double delayMs, double periodMs, String policy);

  @ReactMethod
  @DoNotStrip
  public abstract void cancel(double id);

  @ReactMethod
  @DoNotStrip
  public abstract void cancelAll();

  @ReactMethod
  @DoNotStrip
  public abstract void ack();

  @ReactMethod
  @DoNotStrip
  public abstract void configure(ReadableMap options);

  @ReactMethod
  @DoNotStrip
  public abstract void startForegroundService(ReadableMap options, Promise promise);

  @ReactMethod
  @DoNotStrip
  public abstract void stopForegroundService(Promise promise);

  @ReactMethod
  @DoNotStrip
  public abstract void isForegroundServiceRunning(Promise promise);

  @ReactMethod
  @DoNotStrip
  public abstract void getBackgroundTimeRemaining(Promise promise);

  @ReactMethod
  @DoNotStrip
  public abstract void getInfo(Promise promise);

  @ReactMethod
  @DoNotStrip
  public abstract void addListener(String eventName);

  @ReactMethod
  @DoNotStrip
  public abstract void removeListeners(double count);
}
