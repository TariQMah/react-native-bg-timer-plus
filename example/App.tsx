/**
 * react-native-bg-timer-plus example. Imports through the alias name on purpose:
 * `react-native-background-timer` resolves to this repository (see metro.config.js and
 * react-native.config.js), exactly like an app using
 * "react-native-background-timer": "npm:react-native-bg-timer-plus@^2.5.0".
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import BackgroundTimer, {
  configure,
  getTimerStats,
  scheduleInterval,
  sleep,
  startForegroundService,
  stopForegroundService,
  useBackgroundInterval,
  type MissedTickPolicy,
  type TimerStats,
} from 'react-native-background-timer';
import { installDeviceTestRunner } from './src/deviceTests';

const C = {
  bg: '#0E1116',
  card: '#161B22',
  border: '#262C36',
  text: '#E6EDF3',
  dim: '#8B949E',
  accent: '#58A6FF',
  ok: '#3FB950',
  warn: '#D29922',
  bad: '#F85149',
};

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {subtitle ? <Text style={styles.cardSub}>{subtitle}</Text> : null}
      <View style={styles.cardBody}>{children}</View>
    </View>
  );
}

function Btn({ label, onPress, tone = 'accent', testID }: { label: string; onPress: () => void; tone?: keyof typeof C; testID?: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.btn, { borderColor: C[tone], opacity: pressed ? 0.6 : 1 }]}
    >
      <Text style={[styles.btnText, { color: C[tone] }]}>{label}</Text>
    </Pressable>
  );
}

const Row = ({ children }: { children: React.ReactNode }) => <View style={styles.row}>{children}</View>;
const Mono = ({ children }: { children: React.ReactNode }) => <Text style={styles.mono}>{children}</Text>;

function fmtStats(s?: TimerStats) {
  if (!s) return 'no stats';
  return `fires ${s.fires}  missed ${s.missedTicks}  drift last ${s.lastDriftMs.toFixed(0)} ms / max ${s.maxDriftMs.toFixed(0)} / mean ${s.meanDriftMs.toFixed(1)}${s.active ? '' : '  (done)'}`;
}

// ---------------------------------------------------------------- 2.4.1 API
function LegacyCard() {
  const [log, setLog] = useState<string[]>([]);
  const add = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${s}`, ...l].slice(0, 6));
  const ids = useRef<{ t?: number; i?: number }>({});
  const [ticks, setTicks] = useState(0);
  return (
    <Card title="2.4.1 API" subtitle="setTimeout / setInterval / runBackgroundTimer, unchanged">
      <Row>
        <Btn label="setTimeout 2s" onPress={() => {
          ids.current.t = BackgroundTimer.setTimeout((who: string) => add(`timeout fired (${who})`), 2000, 'arg');
          add(`setTimeout id ${ids.current.t}`);
        }} />
        <Btn label="clearTimeout" tone="warn" onPress={() => {
          BackgroundTimer.clearTimeout(ids.current.t as number);
          add(`cleared ${ids.current.t} (native cancel)`);
        }} />
      </Row>
      <Row>
        <Btn label="setInterval 1s" onPress={() => {
          BackgroundTimer.clearInterval(ids.current.i as number);
          ids.current.i = BackgroundTimer.setInterval(() => setTicks((n) => n + 1), 1000);
          add(`setInterval id ${ids.current.i}`);
        }} />
        <Btn label="clearInterval" tone="warn" onPress={() => BackgroundTimer.clearInterval(ids.current.i as number)} />
      </Row>
      <Row>
        <Btn label="runBackgroundTimer 3s" onPress={() => {
          BackgroundTimer.runBackgroundTimer(() => add('runBackgroundTimer tick'), 3000);
          add('runBackgroundTimer started (wake lock / bg task)');
        }} />
        <Btn label="stopBackgroundTimer" tone="warn" onPress={() => {
          BackgroundTimer.stopBackgroundTimer();
          add('stopBackgroundTimer');
        }} />
      </Row>
      <Mono>interval ticks: {ticks}   active timers: {BackgroundTimer.getActiveTimerCount()}</Mono>
      {log.map((l, i) => <Mono key={i}>{l}</Mono>)}
    </Card>
  );
}

// ---------------------------------------------------------------- drift test (device: screen off)
function DriftCard() {
  const [id, setId] = useState<number | null>(null);
  const [stats, setStats] = useState<TimerStats | undefined>();
  const [wallDrift, setWallDrift] = useState(0);
  const start = useRef(0);
  const n = useRef(0);
  useEffect(() => {
    const t = setInterval(() => id !== null && setStats(getTimerStats(id)), 500);
    return () => clearInterval(t);
  }, [id]);
  const begin = () => {
    if (id !== null) BackgroundTimer.clearInterval(id);
    start.current = Date.now();
    n.current = 0;
    const newId = BackgroundTimer.setInterval(() => {
      n.current += 1;
      const expected = start.current + n.current * 1000;
      const d = Date.now() - expected;
      setWallDrift(d);
      // Grep logcat / Xcode console for BGTP_DRIFT during the screen-off test.
      console.log(`BGTP_DRIFT tick=${n.current} wallDriftMs=${d} appState=${AppState.currentState}`);
    }, 1000);
    setId(newId);
  };
  return (
    <Card title="Drift test" subtitle="1 s interval. Lock the phone for 10+ minutes, unlock, compare. Cumulative wall-clock drift should stay near 0 (no accumulation).">
      <Row>
        <Btn testID="drift-start" label="Start drift test" onPress={begin} />
        <Btn label="Stop" tone="warn" onPress={() => { if (id !== null) BackgroundTimer.clearInterval(id); setId(null); }} />
      </Row>
      <Row>
        <Btn label="wakeLock: whileTimersActive" tone="ok" onPress={() => configure({ android: { wakeLock: 'whileTimersActive' } })} />
        <Btn label="wakeLock: start (2.4.1)" tone="dim" onPress={() => configure({ android: { wakeLock: 'start' } })} />
      </Row>
      <Mono>{fmtStats(stats)}</Mono>
      <Mono>cumulative wall-clock drift vs start: {wallDrift} ms</Mono>
    </Card>
  );
}

// ---------------------------------------------------------------- missed tick policies
function PolicyCard() {
  const [rows, setRows] = useState<Record<MissedTickPolicy, { calls: number; id?: number }>>({
    coalesce: { calls: 0 },
    burst: { calls: 0 },
    skip: { calls: 0 },
  });
  const ac = useRef<AbortController | null>(null);
  const run = () => {
    ac.current?.abort();
    ac.current = new AbortController();
    const next: typeof rows = { coalesce: { calls: 0 }, burst: { calls: 0 }, skip: { calls: 0 } };
    (Object.keys(next) as MissedTickPolicy[]).forEach((p) => {
      next[p].id = scheduleInterval(
        () => setRows((r) => ({ ...r, [p]: { ...r[p], calls: r[p].calls + 1 } })),
        200,
        { missedTickPolicy: p, signal: ac.current!.signal }
      );
    });
    setRows(next);
  };
  // Busy-block the JS thread for 2 s so ~10 ticks are missed.
  const block = () => {
    const end = Date.now() + 2000;
    while (Date.now() < end) {
      // spin
    }
  };
  return (
    <Card title="Missed ticks" subtitle="Three 200 ms intervals. Block JS for 2 s, then compare: coalesce +1, burst +~10, skip +0.">
      <Row>
        <Btn label="Start" onPress={run} />
        <Btn label="Block JS 2 s" tone="bad" onPress={block} />
        <Btn label="Abort all" tone="warn" onPress={() => ac.current?.abort()} />
      </Row>
      {(Object.keys(rows) as MissedTickPolicy[]).map((p) => (
        <Mono key={p}>
          {p.padEnd(9)} calls {rows[p].calls}  {rows[p].id ? fmtStats(getTimerStats(rows[p].id!)) : ''}
        </Mono>
      ))}
    </Card>
  );
}

// ---------------------------------------------------------------- sleep + AbortSignal
function SleepCard() {
  const [state, setState] = useState('idle');
  const ac = useRef<AbortController | null>(null);
  return (
    <Card title="sleep(ms, { signal })" subtitle="Promise on the native timer; abort cancels natively.">
      <Row>
        <Btn label="sleep 3 s" onPress={async () => {
          ac.current = new AbortController();
          setState('sleeping...');
          try {
            await sleep(3000, { signal: ac.current.signal });
            setState('woke up');
          } catch (e: any) {
            setState(`rejected: ${e?.name}`);
          }
        }} />
        <Btn label="abort" tone="warn" onPress={() => ac.current?.abort()} />
      </Row>
      <Mono>{state}</Mono>
    </Card>
  );
}

// ---------------------------------------------------------------- hook
function HookCard() {
  const [running, setRunning] = useState(false);
  const [count, setCount] = useState(0);
  const handle = useBackgroundInterval(() => setCount((c) => c + 1), running ? 1000 : null);
  return (
    <Card title="useBackgroundInterval" subtitle="Latest callback without restarting; null pauses.">
      <Row>
        <Btn label={running ? 'Pause' : 'Run'} onPress={() => setRunning((r) => !r)} />
      </Row>
      <Mono>count {count}  id {String(handle.id)}  {fmtStats(handle.getStats())}</Mono>
    </Card>
  );
}

// ---------------------------------------------------------------- foreground service
function ForegroundCard() {
  const [msg, setMsg] = useState('stopped');
  useEffect(() => {
    const sub = BackgroundTimer.onForegroundServiceEvent((e) => setMsg(JSON.stringify(e)));
    return () => sub.remove();
  }, []);
  return (
    <Card title="Android foreground service" subtitle="Opt-in. This example declares type dataSync via bgTimerPlus.foregroundServiceTypes in gradle.properties.">
      <Row>
        <Btn label="Start FGS" onPress={async () => {
          try {
            const ok = await startForegroundService({ type: 'dataSync', title: 'bg-timer-plus example', text: 'Timers keep running', notificationBehavior: 'immediate' });
            setMsg(`resolved ${ok}`);
          } catch (e: any) {
            setMsg(`${e.code}: ${e.message}`);
          }
        }} />
        <Btn label="Stop FGS" tone="warn" onPress={async () => setMsg(`stopped: ${await stopForegroundService()}`)} />
      </Row>
      <Mono>{Platform.OS === 'ios' ? 'iOS: not applicable (resolves false)' : msg}</Mono>
    </Card>
  );
}

// ---------------------------------------------------------------- id collision lab (study C item 5)
function CollisionCard() {
  const [result, setResult] = useState('not run');
  const run = () => {
    const g: any = globalThis;
    const orig = { st: g.setTimeout, ct: g.clearTimeout };
    let rnFired = false;
    let victimFired = false;
    // 1. A React Native timer created BEFORE the patch (RN's own small-integer id space).
    const rnId: number = orig.st(() => {
      rnFired = true;
    }, 1500);
    // 2. The Daily/CometChat/Jitsi patch (they do it on Android only; here on both for the test).
    g.clearTimeout = BackgroundTimer.clearTimeout.bind(BackgroundTimer);
    g.setTimeout = (fn: () => void, ms = 0) => BackgroundTimer.setTimeout(fn, ms);
    // 3. Try to line a background timer up with the same number.
    let victim = -1;
    for (let k = 0; k < 100000; k++) {
      const id = BackgroundTimer.setTimeout(() => {
        victimFired = true;
      }, 1000);
      if (id === rnId) {
        victim = id;
        break;
      }
      BackgroundTimer.clearTimeout(id);
      if (id > rnId) break;
    }
    // 4. Library code clears its pre-patch timer through the (now patched) global.
    g.clearTimeout(rnId);
    Object.assign(g, { setTimeout: orig.st, clearTimeout: orig.ct });
    orig.st(() => {
      const lines = [
        `rnId=${rnId} lined-up background id=${victim === -1 ? 'none' : victim}`,
        `(a) pre-patch RN timer cancelled by patched clearTimeout: ${!rnFired}${rnFired ? '  <- REPRODUCED: not cancelled' : ''}`,
      ];
      if (victim !== -1) {
        lines.push(`(b) colliding background timer still fired: ${victimFired}${victimFired ? '' : '  <- REPRODUCED: wrong timer cancelled'}`);
      } else {
        lines.push('(b) ids did not line up (our counter was already past the RN id)');
      }
      console.log('BGTP_COLLISION', lines.join(' | '));
      setResult(lines.join('\n'));
    }, 2500);
    setResult('running...');
  };
  return (
    <Card title="Timer id collision lab" subtitle="Reproduces the Daily-style global patch case. Result decides whether the id range changes (pending device run).">
      <Row>
        <Btn label="Run collision test" tone="bad" onPress={run} />
        <Btn label="Mitigation ON" tone="ok" onPress={() => configure({ idStart: 2 ** 30, forwardUnknownClears: true })} />
      </Row>
      <Mono>{result}</Mono>
    </Card>
  );
}

// ---------------------------------------------------------------- info
function InfoCard() {
  const [info, setInfo] = useState<string>('...');
  const [remaining, setRemaining] = useState<number | null>(null);
  const refresh = useCallback(async () => {
    setInfo(JSON.stringify(await BackgroundTimer.getInfo(), null, 1));
    setRemaining(await BackgroundTimer.getBackgroundTimeRemaining());
  }, []);
  useEffect(() => {
    refresh();
    const sub = BackgroundTimer.onBackgroundTaskExpiring((e) => console.log('BGTP_EXPIRING', e));
    return () => sub.remove();
  }, [refresh]);
  return (
    <Card title="getInfo()" subtitle="Backend, architecture, clock, wake lock, FGS state.">
      <Row>
        <Btn label="Refresh" onPress={refresh} />
      </Row>
      <Mono>{info}</Mono>
      <Mono>backgroundTimeRemaining: {String(remaining)}</Mono>
    </Card>
  );
}

export default function App() {
  // Device tests: adb shell am start -a android.intent.action.VIEW -d "bgtp://run/selftest"
  useEffect(() => installDeviceTestRunner(), []);
  const header = useMemo(() => `${Platform.OS} · RN ${Platform.constants?.reactNativeVersion?.major}.${Platform.constants?.reactNativeVersion?.minor}`, []);
  return (
    <SafeAreaProvider>
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.h1}>bg-timer-plus</Text>
        <Text style={styles.h2}>drop-in for react-native-background-timer · {header}</Text>
        <InfoCard />
        <LegacyCard />
        <DriftCard />
        <PolicyCard />
        <SleepCard />
        <HookCard />
        <ForegroundCard />
        <CollisionCard />
      </ScrollView>
    </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: 16, paddingBottom: 48 },
  h1: { color: C.text, fontSize: 28, fontWeight: '700', marginTop: 8 },
  h2: { color: C.dim, fontSize: 13, marginBottom: 16 },
  card: { backgroundColor: C.card, borderColor: C.border, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 14 },
  cardTitle: { color: C.text, fontSize: 17, fontWeight: '600' },
  cardBody: { marginTop: 10 },
  cardSub: { color: C.dim, fontSize: 12, marginTop: 4, lineHeight: 17 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  btn: { borderWidth: 1, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 },
  btnText: { fontSize: 13, fontWeight: '600' },
  mono: { color: C.text, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 11.5, lineHeight: 17 },
});
