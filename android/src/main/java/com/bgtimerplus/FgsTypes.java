package com.bgtimerplus;

/**
 * foregroundServiceType names (as written in AndroidManifest.xml) to ServiceInfo bit values.
 * Literal values so the library compiles against older compileSdk levels.
 * https://developer.android.com/reference/android/content/pm/ServiceInfo#FOREGROUND_SERVICE_TYPE_DATA_SYNC
 * https://developer.android.com/develop/background-work/services/fgs/service-types
 */
final class FgsTypes {
  /** ServiceInfo.FOREGROUND_SERVICE_TYPE_MANIFEST: "all types declared in the manifest". */
  static final int MANIFEST = -1;

  static final String[] NAMES = {
    "dataSync", // 1, API 29
    "mediaPlayback", // 2, API 29
    "phoneCall", // 4, API 29
    "location", // 8, API 29
    "connectedDevice", // 16, API 29
    "mediaProjection", // 32, API 29
    "camera", // 64, API 30
    "microphone", // 128, API 30
    "health", // 256, API 34
    "remoteMessaging", // 512, API 34
    "systemExempted", // 1024, API 34
    "shortService", // 2048, API 34
    "fileManagement", // 4096, API 35 (reserved; system apps)
    "mediaProcessing", // 8192, API 35
    "specialUse", // 1 << 30, API 34
  };

  static final int[] VALUES = {
    1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 1 << 30,
  };

  private FgsTypes() {}

  /**
   * @param types null (= manifest types), a String, or a String[]
   * @return bit mask, or MANIFEST
   */
  static int parse(Object types) {
    if (types == null) return MANIFEST;
    String[] list = types instanceof String[] ? (String[]) types : new String[] {(String) types};
    if (list.length == 0) return MANIFEST;
    int mask = 0;
    for (String t : list) {
      if ("manifest".equals(t)) return MANIFEST;
      int v = valueOf(t);
      if (v == 0) {
        throw new IllegalArgumentException(
            "Unknown foregroundServiceType '" + t + "'. Use one of " + joinedNames());
      }
      mask |= v;
    }
    return mask;
  }

  private static String joinedNames() {
    StringBuilder sb = new StringBuilder();
    for (String n : NAMES) {
      if (sb.length() > 0) sb.append(", ");
      sb.append(n);
    }
    return sb.toString();
  }

  /**
   * Permissions that must be granted before startForeground() with {@code mask}, as any-of groups
   * (each inner array: at least one must be granted). Checked up front so a failed start never
   * leaves a started-but-not-foreground service behind (that crashes the app, see FgsLifecycle).
   * Only prerequisites with a single clear rule are listed; the rest are left to the system.
   * https://developer.android.com/develop/background-work/services/fgs/service-types
   * https://developer.android.com/about/versions/14/changes/fgs-types-required
   */
  static java.util.List<String[]> requiredPermissions(int mask, int sdkInt) {
    java.util.List<String[]> out = new java.util.ArrayList<>();
    if (sdkInt >= 28) out.add(new String[] {"android.permission.FOREGROUND_SERVICE"});
    if (sdkInt < 34 || mask == MANIFEST || mask == 0) return out;
    for (int i = 0; i < VALUES.length; i++) {
      if ((mask & VALUES[i]) == 0) continue;
      String perm = TYPE_PERMISSIONS[i];
      if (perm != null) out.add(new String[] {perm});
      switch (NAMES[i]) {
        case "location":
          out.add(
              new String[] {
                "android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_FINE_LOCATION"
              });
          break;
        case "camera":
          out.add(new String[] {"android.permission.CAMERA"});
          break;
        case "microphone":
          out.add(new String[] {"android.permission.RECORD_AUDIO"});
          break;
        default:
          break;
      }
    }
    return out;
  }

  /** Android 14+ per-type permission, same order as NAMES (shortService needs none). */
  static final String[] TYPE_PERMISSIONS = {
    "android.permission.FOREGROUND_SERVICE_DATA_SYNC",
    "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    "android.permission.FOREGROUND_SERVICE_PHONE_CALL",
    "android.permission.FOREGROUND_SERVICE_LOCATION",
    "android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE",
    "android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION",
    "android.permission.FOREGROUND_SERVICE_CAMERA",
    "android.permission.FOREGROUND_SERVICE_MICROPHONE",
    "android.permission.FOREGROUND_SERVICE_HEALTH",
    "android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING",
    "android.permission.FOREGROUND_SERVICE_SYSTEM_EXEMPTED",
    null,
    null, // fileManagement: system apps only, no public permission constant (android-35/36)
    "android.permission.FOREGROUND_SERVICE_MEDIA_PROCESSING",
    "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
  };

  static int valueOf(String name) {
    for (int i = 0; i < NAMES.length; i++) if (NAMES[i].equals(name)) return VALUES[i];
    return 0;
  }

  static String nameOf(int value) {
    for (int i = 0; i < VALUES.length; i++) if (VALUES[i] == value) return NAMES[i];
    return String.valueOf(value);
  }
}
