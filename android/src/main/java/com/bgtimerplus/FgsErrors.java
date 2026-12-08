package com.bgtimerplus;

/**
 * Maps foreground-service start failures to stable error codes.
 *
 * <p>On Android 14+ InvalidForegroundServiceTypeException and MissingForegroundServiceTypeException
 * extend ForegroundServiceTypeException -> ServiceStartNotAllowedException ->
 * IllegalStateException (checked with javap against android-35/android.jar), so a plain
 * {@code catch (IllegalStateException)} would report a type problem as "start not allowed".
 * Classes are matched by name so this compiles and runs on every API level.
 * https://developer.android.com/reference/android/app/ForegroundServiceTypeException
 * https://developer.android.com/reference/android/app/ForegroundServiceStartNotAllowedException
 */
final class FgsErrors {
  static final String E_NOT_DECLARED = "E_FGS_NOT_DECLARED";
  static final String E_TYPE_NOT_DECLARED = "E_FGS_TYPE_NOT_DECLARED";
  static final String E_START_NOT_ALLOWED = "E_FGS_START_NOT_ALLOWED";
  static final String E_PERMISSION = "E_FGS_PERMISSION";
  static final String E_INVALID_TYPE = "E_FGS_INVALID_TYPE";
  static final String E_UNKNOWN = "E_FGS_FAILED";

  private FgsErrors() {}

  static String codeFor(Throwable e) {
    for (Class<?> c = e.getClass(); c != null; c = c.getSuperclass()) {
      String n = c.getName();
      if ("android.app.ForegroundServiceTypeException".equals(n)) return E_INVALID_TYPE;
      if ("android.app.ForegroundServiceStartNotAllowedException".equals(n)) {
        return E_START_NOT_ALLOWED;
      }
    }
    if (e instanceof SecurityException) return E_PERMISSION;
    // API 29-33: "foregroundServiceType ... is not a subset of foregroundServiceType attribute".
    if (e instanceof IllegalArgumentException) return E_INVALID_TYPE;
    if (e instanceof IllegalStateException) return E_START_NOT_ALLOWED;
    return E_UNKNOWN;
  }
}
