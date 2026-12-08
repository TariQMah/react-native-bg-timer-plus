#import <React/RCTEventEmitter.h>

#ifdef RCT_NEW_ARCH_ENABLED
#import <RNBackgroundTimerSpec/RNBackgroundTimerSpec.h>

/// Same module name as react-native-background-timer 2.4.1 ("RNBackgroundTimer").
@interface RNBackgroundTimer : RCTEventEmitter <NativeRNBackgroundTimerSpec>
#else
#import <React/RCTBridgeModule.h>

/// Same module name as react-native-background-timer 2.4.1 ("RNBackgroundTimer").
@interface RNBackgroundTimer : RCTEventEmitter <RCTBridgeModule>
#endif

@end
