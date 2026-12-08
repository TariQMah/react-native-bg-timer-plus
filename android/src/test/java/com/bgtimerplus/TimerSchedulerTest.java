package com.bgtimerplus;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.List;
import org.junit.Test;

public class TimerSchedulerTest {

  private static TimerScheduler.Fire only(List<TimerScheduler.Fire> fires) {
    assertEquals(1, fires.size());
    return fires.get(0);
  }

  @Test
  public void timeoutFiresOnceAtDeadline() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(1, 100, 0, TimerScheduler.POLICY_COALESCE, false, 1000);
    assertTrue(s.poll(1099).isEmpty());
    TimerScheduler.Fire f = only(s.poll(1100));
    assertEquals(1.0, f.id, 0);
    assertEquals(1, f.count);
    assertEquals(0.0, f.driftMs, 0);
    assertTrue(f.done);
    assertEquals(0, s.activeCount());
  }

  @Test
  public void intervalStaysOnGridDespiteLateWakeups() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(7, 100, 100, TimerScheduler.POLICY_COALESCE, false, 0);
    // Wakes 30 ms late: next deadline must still be 200, not 230.
    TimerScheduler.Fire f = only(s.poll(130));
    assertEquals(30.0, f.driftMs, 0);
    s.ack(130);
    assertEquals(200, s.nextWakeAt());
    f = only(s.poll(200));
    assertEquals(0.0, f.driftMs, 0);
  }

  @Test
  public void coalesceReportsMissedTicksAndFiresOnce() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(1, 100, 100, TimerScheduler.POLICY_COALESCE, false, 0);
    // Device slept from 0 to 1050: ticks at 100..1000 were due (10 ticks).
    TimerScheduler.Fire f = only(s.poll(1050));
    assertEquals(1, f.count);
    assertEquals(9, f.missed);
    assertEquals(50.0, f.driftMs, 0);
    s.ack(1050);
    assertEquals(1100, s.nextWakeAt());
  }

  @Test
  public void burstDeliversEveryMissedTickCapped() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(1, 100, 100, TimerScheduler.POLICY_BURST, false, 0);
    TimerScheduler.Fire f = only(s.poll(1050));
    assertEquals(10, f.count);
    assertEquals(0, f.missed);

    TimerScheduler capped = new TimerScheduler();
    capped.maxBurst = 3;
    capped.schedule(1, 100, 100, TimerScheduler.POLICY_BURST, false, 0);
    f = only(capped.poll(1050));
    assertEquals(3, f.count);
    assertEquals(7, f.missed);
  }

  @Test
  public void skipDropsLateTicksButFiresOnTimeOnes() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(1, 100, 100, TimerScheduler.POLICY_SKIP, false, 0);
    TimerScheduler.Fire f = only(s.poll(1050));
    assertEquals(0, f.count);
    assertEquals(9, f.missed);
    s.ack(1050);
    f = only(s.poll(1105)); // slightly late but within the period: delivered
    assertEquals(1, f.count);
    assertEquals(0, f.missed);
  }

  @Test
  public void backpressureMergesWhileInFlight() {
    TimerScheduler s = new TimerScheduler();
    s.ackTimeoutMs = 10_000;
    s.schedule(1, 10, 10, TimerScheduler.POLICY_COALESCE, false, 0);
    only(s.poll(10)); // in flight now
    assertTrue(s.poll(20).isEmpty());
    assertTrue(s.poll(30).isEmpty());
    s.ack(31);
    TimerScheduler.Fire f = only(s.poll(31));
    assertEquals(1, f.count);
    assertEquals(1, f.missed); // tick at 20 merged into the one at 30
  }

  @Test
  public void backpressureBurstAccumulates() {
    TimerScheduler s = new TimerScheduler();
    s.ackTimeoutMs = 10_000;
    s.schedule(1, 10, 10, TimerScheduler.POLICY_BURST, false, 0);
    only(s.poll(10));
    s.poll(20);
    s.poll(30);
    s.ack(30);
    TimerScheduler.Fire f = only(s.poll(30));
    assertEquals(2, f.count);
  }

  @Test
  public void ackTimeoutResendsPending() {
    TimerScheduler s = new TimerScheduler();
    s.ackTimeoutMs = 100;
    s.schedule(1, 10, 10, TimerScheduler.POLICY_COALESCE, false, 0);
    only(s.poll(10));
    assertTrue(s.poll(20).isEmpty());
    // JS never acked (e.g. reload): after ackTimeoutMs the pending batch is sent anyway.
    assertFalse(s.poll(110).isEmpty());
  }

  @Test
  public void cancelRemovesTimerAndPendingFire() {
    TimerScheduler s = new TimerScheduler();
    s.ackTimeoutMs = 10_000;
    s.schedule(1, 10, 10, TimerScheduler.POLICY_COALESCE, false, 0);
    s.schedule(2, 15, 0, TimerScheduler.POLICY_COALESCE, false, 0);
    only(s.poll(10));
    s.poll(20); // id 1 tick + id 2 pending
    assertTrue(s.cancel(2, false));
    s.cancel(1, false);
    s.ack(20);
    assertTrue(s.poll(1000).isEmpty());
    assertEquals(0, s.activeCount());
    assertEquals(Long.MAX_VALUE, s.nextWakeAt());
  }

  @Test
  public void legacyIdsAreSeparateAndNotBatched() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(1, 10, 0, TimerScheduler.POLICY_COALESCE, true, 0);
    s.schedule(1, 10, 0, TimerScheduler.POLICY_COALESCE, false, 0);
    List<TimerScheduler.Fire> fires = s.poll(10);
    assertEquals(2, fires.size());
    assertTrue(fires.get(0).legacy);
    assertFalse(fires.get(1).legacy);
    assertFalse(s.cancel(1, true));
  }

  @Test
  public void rescheduleSameIdReplaces() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(1, 10, 0, TimerScheduler.POLICY_COALESCE, false, 0);
    s.schedule(1, 50, 0, TimerScheduler.POLICY_COALESCE, false, 0);
    assertTrue(s.poll(10).isEmpty());
    assertEquals(1, s.poll(50).size());
  }

  @Test
  public void invalidDelaysAreClamped() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(1, Double.NaN, 0, TimerScheduler.POLICY_COALESCE, false, 5);
    s.schedule(2, -100, 0, TimerScheduler.POLICY_COALESCE, false, 5);
    s.schedule(3, 0, 0.2, TimerScheduler.POLICY_COALESCE, false, 5); // period clamped to 1 ms
    assertEquals(3, s.poll(5).size());
  }

  @Test
  public void equalDeadlinesFireInScheduleOrder() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(3, 10, 0, TimerScheduler.POLICY_COALESCE, false, 0);
    s.schedule(1, 10, 0, TimerScheduler.POLICY_COALESCE, false, 0);
    s.schedule(2, 10, 0, TimerScheduler.POLICY_COALESCE, false, 0);
    List<TimerScheduler.Fire> fires = s.poll(10);
    assertEquals(3.0, fires.get(0).id, 0);
    assertEquals(1.0, fires.get(1).id, 0);
    assertEquals(2.0, fires.get(2).id, 0);
  }

  @Test
  public void parsePolicy() {
    assertEquals(TimerScheduler.POLICY_BURST, TimerScheduler.parsePolicy("burst"));
    assertEquals(TimerScheduler.POLICY_SKIP, TimerScheduler.parsePolicy("skip"));
    assertEquals(TimerScheduler.POLICY_COALESCE, TimerScheduler.parsePolicy("coalesce"));
    assertEquals(TimerScheduler.POLICY_COALESCE, TimerScheduler.parsePolicy("nonsense"));
  }

  @Test
  public void fgsTypesParse() {
    assertEquals(FgsTypes.MANIFEST, FgsTypes.parse(null));
    assertEquals(1, FgsTypes.parse("dataSync"));
    assertEquals(1 | 2048, FgsTypes.parse(new String[] {"dataSync", "shortService"}));
    assertEquals(1 << 30, FgsTypes.parse("specialUse"));
    assertEquals("shortService", FgsTypes.nameOf(2048));
    try {
      FgsTypes.parse("bogus");
      throw new AssertionError("expected IllegalArgumentException");
    } catch (IllegalArgumentException expected) {
      assertTrue(expected.getMessage().contains("dataSync"));
    }
  }

  /** Total JS callback invocations for one timer across every batch delivered by the loop. */
  private static int callbacksFor(double id, List<TimerScheduler.Fire> fires) {
    int n = 0;
    for (TimerScheduler.Fire f : fires) if (f.id == id) n += f.count;
    return n;
  }

  @Test
  public void jsStallOfTwoSecondsGivesAtMostTwoCoalescedCallbacks() {
    // 200 ms interval, JS thread blocked from t=100 to t=2200 (example app "Block JS 2 s").
    TimerScheduler s = new TimerScheduler();
    s.schedule(1, 200, 200, TimerScheduler.POLICY_COALESCE, false, 0);
    int callbacks = 0;
    for (long t = 200; t <= 2200; t += 200) callbacks += callbacksFor(1, s.poll(t));
    // JS wakes up: handles the in-flight batch, acks, gets the merged catch-up batch, acks.
    s.ack(2200);
    callbacks += callbacksFor(1, s.poll(2200));
    s.ack(2200);
    callbacks += callbacksFor(1, s.poll(2200));
    assertTrue("callbacks=" + callbacks, callbacks <= 2);
  }

  @Test
  public void ackTimeoutStillUnblocksWhenAnEventIsLost() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(1, 100, 100, TimerScheduler.POLICY_COALESCE, false, 0);
    only(s.poll(100)); // sent, never acked (lost)
    assertTrue(s.poll(200).isEmpty());
    assertTrue(s.poll(100 + s.ackTimeoutMs - 1).isEmpty());
    assertEquals(1, s.poll(100 + s.ackTimeoutMs).size());
  }

  @Test
  public void failedDeliveryDoesNotBlockTheNextBatch() {
    TimerScheduler s = new TimerScheduler();
    s.schedule(1, 100, 100, TimerScheduler.POLICY_COALESCE, false, 0);
    only(s.poll(100));
    s.deliveryFailed(); // no active React instance: the event was never emitted
    assertFalse(s.isInFlight());
    TimerScheduler.Fire f = only(s.poll(200));
    assertEquals(1, f.count);
  }

  @Test
  public void defaultAckTimeoutIsFiveSeconds() {
    assertEquals(5000, new TimerScheduler().ackTimeoutMs);
  }
}
