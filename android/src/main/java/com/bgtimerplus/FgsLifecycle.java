package com.bgtimerplus;

/**
 * Start/stop state of the foreground service, shared by the JS-facing controller and the service
 * (different threads, hence synchronized). Pure Java so it is unit-tested on the JVM.
 *
 * <p>Why it exists: after Context.startForegroundService() the service MUST call startForeground()
 * before it is stopped. Stopping it earlier (stopService() from JS racing a start, a JS reload, or
 * stopSelf() after a failed startForeground) makes the system crash the app with "Context.
 * startForegroundService() did not then call Service.startForeground()". So a stop that arrives
 * while a start is pending is deferred until the service has called startForeground().
 * https://developer.android.com/reference/android/content/Context#startForegroundService(android.content.Intent)
 */
final class FgsLifecycle {
  static final int NOOP = 0;
  static final int STOP_NOW = 1;
  static final int DEFERRED = 2;

  private int pendingStarts = 0;
  private boolean running = false;
  private boolean stopAfterStart = false;

  /** Context.startForegroundService() is about to be called. */
  synchronized void beginStart() {
    pendingStarts++;
  }

  /** startForegroundService() itself threw: no onStartCommand will follow for this call. */
  synchronized void startCallFailed() {
    if (pendingStarts > 0) pendingStarts--;
    if (pendingStarts == 0 && stopAfterStart && !running) stopAfterStart = false;
  }

  /** @return NOOP, STOP_NOW (safe to stopService now) or DEFERRED (stop after startForeground). */
  synchronized int requestStop() {
    if (pendingStarts > 0) {
      stopAfterStart = true;
      return DEFERRED;
    }
    if (running) {
      running = false;
      return STOP_NOW;
    }
    return NOOP;
  }

  /**
   * The service called startForeground() (successfully, or as part of a failure recovery).
   *
   * @return true when a stop was requested meanwhile and the service must stop itself now
   */
  synchronized boolean started(boolean ok) {
    if (pendingStarts > 0) pendingStarts--;
    running = ok;
    if (stopAfterStart && pendingStarts == 0) {
      stopAfterStart = false;
      running = false;
      return true;
    }
    return false;
  }

  /** Service destroyed, timed out or removed with the task. */
  synchronized boolean stopped() {
    boolean was = running;
    running = false;
    return was;
  }

  synchronized boolean isRunning() {
    return running;
  }

  synchronized boolean isStarting() {
    return pendingStarts > 0;
  }
}
