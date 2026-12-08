package com.bgtimerplus;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.List;
import org.junit.Test;

public class ForegroundServiceLogicTest {

  // ------------------------------------------------------------------ FgsLifecycle

  @Test
  public void stopWhileStartIsPendingIsDeferredUntilStartForeground() {
    FgsLifecycle l = new FgsLifecycle();
    l.beginStart();
    // JS: startForegroundService(); stopForegroundService() before onStartCommand ran.
    assertEquals(FgsLifecycle.DEFERRED, l.requestStop());
    assertFalse(l.isRunning());
    // Service calls startForeground(), then must stop itself.
    assertTrue(l.started(true));
    assertFalse(l.isRunning());
    assertEquals(FgsLifecycle.NOOP, l.requestStop());
  }

  @Test
  public void stopWhenRunningIsImmediate() {
    FgsLifecycle l = new FgsLifecycle();
    l.beginStart();
    assertFalse(l.started(true));
    assertTrue(l.isRunning());
    assertEquals(FgsLifecycle.STOP_NOW, l.requestStop());
    assertFalse(l.isRunning());
    assertFalse(l.stopped()); // onDestroy afterwards: no second "stopped" event
  }

  @Test
  public void restartToUpdateTheNotificationThenStopWaitsForTheSecondStart() {
    FgsLifecycle l = new FgsLifecycle();
    l.beginStart();
    l.started(true);
    l.beginStart(); // startForegroundService() again (new notification text)
    assertEquals(FgsLifecycle.DEFERRED, l.requestStop());
    assertTrue(l.started(true));
  }

  @Test
  public void startCallThatThrowsLeavesNothingPending() {
    FgsLifecycle l = new FgsLifecycle();
    l.beginStart();
    l.startCallFailed(); // ForegroundServiceStartNotAllowedException from startForegroundService()
    assertFalse(l.isStarting());
    assertEquals(FgsLifecycle.NOOP, l.requestStop());
  }

  @Test
  public void failedStartInsideTheServiceIsNotRunning() {
    FgsLifecycle l = new FgsLifecycle();
    l.beginStart();
    assertFalse(l.started(false));
    assertFalse(l.isRunning());
    assertEquals(FgsLifecycle.NOOP, l.requestStop());
  }

  // ------------------------------------------------------------------ preflight permissions

  private static boolean has(List<String[]> groups, String... anyOf) {
    for (String[] g : groups) {
      if (java.util.Arrays.equals(g, anyOf)) return true;
    }
    return false;
  }

  @Test
  public void preflightNeedsTypePermissionsOnlyOnAndroid14() {
    int dataSync = FgsTypes.valueOf("dataSync");
    List<String[]> api33 = FgsTypes.requiredPermissions(dataSync, 33);
    assertEquals(1, api33.size());
    assertArrayEquals(new String[] {"android.permission.FOREGROUND_SERVICE"}, api33.get(0));
    List<String[]> api34 = FgsTypes.requiredPermissions(dataSync, 34);
    assertTrue(has(api34, "android.permission.FOREGROUND_SERVICE_DATA_SYNC"));
    assertTrue(FgsTypes.requiredPermissions(dataSync, 27).isEmpty());
  }

  @Test
  public void preflightRuntimePrerequisites() {
    int mask = FgsTypes.valueOf("location") | FgsTypes.valueOf("microphone");
    List<String[]> g = FgsTypes.requiredPermissions(mask, 34);
    assertTrue(has(g, "android.permission.FOREGROUND_SERVICE_LOCATION"));
    assertTrue(
        has(
            g,
            "android.permission.ACCESS_COARSE_LOCATION",
            "android.permission.ACCESS_FINE_LOCATION"));
    assertTrue(has(g, "android.permission.RECORD_AUDIO"));
    // shortService needs no type permission.
    assertEquals(1, FgsTypes.requiredPermissions(FgsTypes.valueOf("shortService"), 35).size());
  }

  @Test
  public void typePermissionTableMatchesNames() {
    assertEquals(FgsTypes.NAMES.length, FgsTypes.TYPE_PERMISSIONS.length);
    assertEquals(FgsTypes.NAMES.length, FgsTypes.VALUES.length);
    for (int i = 0; i < FgsTypes.NAMES.length; i++) {
      String p = FgsTypes.TYPE_PERMISSIONS[i];
      if (p == null) continue;
      String upper = FgsTypes.NAMES[i].replaceAll("([A-Z])", "_$1").toUpperCase();
      assertEquals("android.permission.FOREGROUND_SERVICE_" + upper, p);
    }
  }

  // ------------------------------------------------------------------ error codes

  @Test
  public void errorCodes() {
    assertEquals(FgsErrors.E_PERMISSION, FgsErrors.codeFor(new SecurityException("x")));
    assertEquals(FgsErrors.E_INVALID_TYPE, FgsErrors.codeFor(new IllegalArgumentException("x")));
    assertEquals(FgsErrors.E_START_NOT_ALLOWED, FgsErrors.codeFor(new IllegalStateException("x")));
    assertEquals(FgsErrors.E_UNKNOWN, FgsErrors.codeFor(new RuntimeException("x")));
  }

  /** Real instance of an android.jar class without running its stub constructor. */
  private static Throwable instance(String className) throws Exception {
    // Reflection only: Android unit tests compile against android.jar, where sun.misc is hidden.
    Class<?> unsafeClass = Class.forName("sun.misc.Unsafe");
    java.lang.reflect.Field f = unsafeClass.getDeclaredField("theUnsafe");
    f.setAccessible(true);
    Object u = f.get(null);
    return (Throwable)
        unsafeClass
            .getMethod("allocateInstance", Class.class)
            .invoke(u, Class.forName(className));
  }

  @Test
  public void android14TypeExceptionsAreNotReportedAsStartNotAllowed() throws Exception {
    // These extend IllegalStateException (via ServiceStartNotAllowedException).
    Throwable invalid = instance("android.app.InvalidForegroundServiceTypeException");
    assertTrue(invalid instanceof IllegalStateException);
    assertEquals(FgsErrors.E_INVALID_TYPE, FgsErrors.codeFor(invalid));
    assertEquals(
        FgsErrors.E_INVALID_TYPE,
        FgsErrors.codeFor(instance("android.app.MissingForegroundServiceTypeException")));
    assertEquals(
        FgsErrors.E_START_NOT_ALLOWED,
        FgsErrors.codeFor(instance("android.app.ForegroundServiceStartNotAllowedException")));
  }
}
