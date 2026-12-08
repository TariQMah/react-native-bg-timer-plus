package com.bgtimerplus;

import androidx.annotation.Nullable;
import com.facebook.react.TurboReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;
import java.util.HashMap;
import java.util.Map;

/** RN < 0.74: TurboReactPackage + 7-argument ReactModuleInfo (with hasConstants). */
public class RNBackgroundTimerPackage extends TurboReactPackage {
  @Nullable
  @Override
  public NativeModule getModule(String name, ReactApplicationContext reactContext) {
    return NativeRNBackgroundTimerSpec.NAME.equals(name)
        ? new RNBackgroundTimerModule(reactContext)
        : null;
  }

  @Override
  public ReactModuleInfoProvider getReactModuleInfoProvider() {
    return () -> {
      Map<String, ReactModuleInfo> map = new HashMap<>();
      map.put(
          NativeRNBackgroundTimerSpec.NAME,
          new ReactModuleInfo(
              NativeRNBackgroundTimerSpec.NAME,
              RNBackgroundTimerModule.class.getName(),
              false, // canOverrideExistingModule
              false, // needsEagerInit
              false, // hasConstants
              false, // isCxxModule
              BuildConfig.IS_NEW_ARCHITECTURE_ENABLED // isTurboModule
              ));
      return map;
    };
  }
}
