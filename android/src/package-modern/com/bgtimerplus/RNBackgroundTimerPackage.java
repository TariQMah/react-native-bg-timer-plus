package com.bgtimerplus;

import androidx.annotation.Nullable;
import com.facebook.react.BaseReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.module.model.ReactModuleInfo;
import com.facebook.react.module.model.ReactModuleInfoProvider;
import java.util.HashMap;
import java.util.Map;

/** RN >= 0.74: BaseReactPackage + 6-argument ReactModuleInfo. */
public class RNBackgroundTimerPackage extends BaseReactPackage {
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
              false, // isCxxModule
              BuildConfig.IS_NEW_ARCHITECTURE_ENABLED // isTurboModule
              ));
      return map;
    };
  }
}
