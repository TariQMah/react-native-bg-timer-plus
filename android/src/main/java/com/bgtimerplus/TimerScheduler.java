package com.bgtimerplus;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;

/**
 * Pure, single-threaded timer bookkeeping. No Android dependencies so it can be unit-tested on the
 * JVM (see src/test). The caller owns threading (RNBackgroundTimerModule runs every call on one
 * HandlerThread) and the clock (SystemClock.elapsedRealtime(), which keeps counting in deep sleep:
 * https://developer.android.com/reference/android/os/SystemClock#elapsedRealtime()).
 *
 * <p>Algorithm (identical on iOS, see ios/RNBackgroundTimer.mm, and in the JS fallback,
 * see src/core/tick.ts):
 *
 * <ul>
 *   <li>Every timer has an absolute deadline. Intervals advance on a fixed grid anchored at the
 *       first deadline: next = due + (missed + 1) * period, so callback time and wake-up latency
 *       never accumulate (drift-free).
 *   <li>missed = floor((now - due) / period) ticks that passed while the device slept or the
 *       thread was busy. Policy decides what JS sees: COALESCE fires once, BURST fires 1 + missed
 *       times (capped), SKIP fires only if nothing was missed.
 *   <li>Backpressure: at most one batch is in flight to JS. Ticks that come due while JS is still
 *       busy merge into the pending batch by the same policy. JS calls ack() when done. If no ack
 *       arrives within ackTimeoutMs (default 5000), the merged pending batch is sent anyway, so a
 *       lost event can never stall every timer. A batch that could not be emitted at all (no
 *       active React instance) is reported with deliveryFailed() and does not block the next.
 *       The timeout is deliberately long: each expiry during a JS stall sends one more batch,
 *       which means one more coalesced callback after the stall.
 * </ul>
 */
final class TimerScheduler {

  static final int POLICY_COALESCE = 0;
  static final int POLICY_BURST = 1;
  static final int POLICY_SKIP = 2;

  static int parsePolicy(String policy) {
    if ("burst".equals(policy)) return POLICY_BURST;
    if ("skip".equals(policy)) return POLICY_SKIP;
    return POLICY_COALESCE;
  }

  /** One delivery for one timer id. */
  static final class Fire {
    final double id;
    final boolean legacy;
    /** How many times JS should invoke the callback (0 for a SKIP that only reports missed ticks). */
    int count;
    /** Ticks that were not delivered as callbacks. */
    int missed;
    /** Lateness of the most recent due tick vs its grid deadline, in ms. */
    double driftMs;
    /** True when the timer is finished after this delivery (one-shot). */
    boolean done;

    Fire(double id, boolean legacy) {
      this.id = id;
      this.legacy = legacy;
    }
  }

  private static final class Timer {
    final long key;
    final double id;
    final boolean legacy;
    final long periodMs;
    final int policy;
    long deadline;
    long generation;

    Timer(long key, double id, boolean legacy, long periodMs, int policy) {
      this.key = key;
      this.id = id;
      this.legacy = legacy;
      this.periodMs = periodMs;
      this.policy = policy;
    }
  }

  private static final class HeapEntry implements Comparable<HeapEntry> {
    final long deadline;
    final long key;
    final long generation;
    final long seq;

    HeapEntry(long deadline, long key, long generation, long seq) {
      this.deadline = deadline;
      this.key = key;
      this.generation = generation;
      this.seq = seq;
    }

    @Override
    public int compareTo(HeapEntry o) {
      if (deadline != o.deadline) return deadline < o.deadline ? -1 : 1;
      // FIFO for equal deadlines, like JS timers.
      return Long.compare(seq, o.seq);
    }
  }

  private final HashMap<Long, Timer> timers = new HashMap<>();
  private final PriorityQueue<HeapEntry> heap = new PriorityQueue<>();
  private final LinkedHashMap<Long, Fire> pending = new LinkedHashMap<>();
  private long generationCounter = 0;
  private long seqCounter = 0;
  private boolean inFlight = false;
  private long inFlightSince = 0;

  long ackTimeoutMs = 5000;
  int maxBurst = 1000;

  private static long keyOf(double id, boolean legacy) {
    long k = (long) id;
    // Legacy native setTimeout ids live in their own space (bit 62 set) so they never clash with
    // ids from the JS layer.
    return legacy ? (k | (1L << 62)) : k;
  }

  void schedule(double id, double delayMs, double periodMs, int policy, boolean legacy, long now) {
    long delay = sanitize(delayMs);
    long period = periodMs > 0 ? Math.max(1L, sanitize(periodMs)) : 0L;
    long key = keyOf(id, legacy);
    pending.remove(key);
    Timer t = new Timer(key, id, legacy, period, policy);
    t.generation = ++generationCounter;
    t.deadline = now + delay;
    timers.put(key, t);
    heap.add(new HeapEntry(t.deadline, key, t.generation, ++seqCounter));
  }

  boolean cancel(double id, boolean legacy) {
    long key = keyOf(id, legacy);
    // A fired-but-undelivered one-shot lives only in `pending`: dropping it is a real cancel too.
    boolean hadPending = pending.remove(key) != null;
    return timers.remove(key) != null || hadPending;
  }

  void cancelAll() {
    timers.clear();
    heap.clear();
    pending.clear();
    inFlight = false;
  }

  int activeCount() {
    return timers.size();
  }

  boolean hasIntervals() {
    for (Timer t : timers.values()) if (t.periodMs > 0) return true;
    return false;
  }

  /**
   * Moves every due timer into the pending batch and returns what should be delivered now: legacy
   * fires always, the batched fires only when nothing is in flight (or the ack timed out). Never
   * returns null.
   */
  List<Fire> poll(long now) {
    ArrayList<Fire> legacyOut = new ArrayList<>();
    while (!heap.isEmpty() && heap.peek().deadline <= now) {
      HeapEntry e = heap.poll();
      Timer t = timers.get(e.key);
      if (t == null || t.generation != e.generation) continue; // cancelled or rescheduled
      long late = now - t.deadline;
      if (t.periodMs == 0) {
        timers.remove(t.key);
        Fire f = new Fire(t.id, t.legacy);
        f.count = 1;
        f.driftMs = late;
        f.done = true;
        if (t.legacy) legacyOut.add(f);
        else merge(t, f);
        continue;
      }
      long missedNow = late / t.periodMs;
      long nextDeadline = t.deadline + (missedNow + 1) * t.periodMs;
      Fire f = new Fire(t.id, false);
      f.driftMs = late - missedNow * t.periodMs;
      f.missed = (int) Math.min(Integer.MAX_VALUE, missedNow);
      switch (t.policy) {
        case POLICY_BURST:
          f.count = (int) Math.min((long) maxBurst, missedNow + 1);
          f.missed = (int) Math.min(Integer.MAX_VALUE, missedNow + 1 - f.count);
          break;
        case POLICY_SKIP:
          f.count = missedNow == 0 ? 1 : 0;
          break;
        default:
          f.count = 1;
      }
      merge(t, f);
      t.deadline = nextDeadline;
      t.generation = ++generationCounter;
      heap.add(new HeapEntry(t.deadline, t.key, t.generation, ++seqCounter));
    }

    ArrayList<Fire> out = legacyOut;
    if (!pending.isEmpty() && (!inFlight || now - inFlightSince >= ackTimeoutMs)) {
      out.addAll(pending.values());
      pending.clear();
      inFlight = true;
      inFlightSince = now;
    }
    return out;
  }

  /** Merge a new due tick into the not-yet-delivered pending entry for the same timer. */
  private void merge(Timer t, Fire f) {
    Fire existing = pending.get(t.key);
    if (existing == null) {
      pending.put(t.key, f);
      return;
    }
    existing.driftMs = f.driftMs;
    existing.done = existing.done || f.done;
    switch (t.policy) {
      case POLICY_BURST: {
        long total = (long) existing.count + f.count;
        int capped = (int) Math.min((long) maxBurst, total);
        existing.missed = saturatingAdd(saturatingAdd(existing.missed, f.missed), (int) (total - capped));
        existing.count = capped;
        break;
      }
      case POLICY_SKIP:
        // The JS thread was busy: this tick is late from JS' point of view, so it is skipped.
        existing.missed = saturatingAdd(existing.missed, saturatingAdd(f.missed, f.count));
        break;
      default:
        existing.missed = saturatingAdd(existing.missed, saturatingAdd(f.missed, f.count));
        existing.count = Math.max(1, existing.count);
    }
  }

  void ack(long now) {
    inFlight = false;
  }

  /** The batch returned by the last poll() never reached JS: do not wait for its ack. */
  void deliveryFailed() {
    inFlight = false;
  }

  /** Absolute time (same clock as now) when poll() should run next, or Long.MAX_VALUE. */
  long nextWakeAt() {
    long next = Long.MAX_VALUE;
    // Drop stale heap heads so they do not cause useless wake-ups.
    while (!heap.isEmpty()) {
      HeapEntry e = heap.peek();
      Timer t = timers.get(e.key);
      if (t == null || t.generation != e.generation) {
        heap.poll();
        continue;
      }
      next = e.deadline;
      break;
    }
    if (inFlight && !pending.isEmpty()) {
      next = Math.min(next, inFlightSince + ackTimeoutMs);
    } else if (!inFlight && !pending.isEmpty()) {
      next = Long.MIN_VALUE; // deliver right away
    }
    return next;
  }

  /** Earliest deadline among live timers (for the alarm backstop), or Long.MAX_VALUE. */
  long earliestDeadline() {
    long min = Long.MAX_VALUE;
    for (Timer t : timers.values()) min = Math.min(min, t.deadline);
    return min;
  }

  Map<Long, Fire> pendingView() {
    return pending;
  }

  boolean isInFlight() {
    return inFlight;
  }

  private static int saturatingAdd(int a, int b) {
    long r = (long) a + b;
    return r > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) r;
  }

  private static long sanitize(double ms) {
    if (Double.isNaN(ms) || ms <= 0) return 0L;
    if (ms >= (double) (Long.MAX_VALUE / 4)) return Long.MAX_VALUE / 4;
    return (long) Math.ceil(ms);
  }
}
