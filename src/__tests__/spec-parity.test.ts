/**
 * The codegen spec, the hand-written Old Architecture Java spec and the iOS exports must list the
 * same methods, or one architecture/platform silently misses a method.
 */
import * as fs from 'fs';
import * as path from 'path';

const root = path.join(__dirname, '..', '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

function specMethods(): string[] {
  const src = read('src/NativeRNBackgroundTimer.ts');
  const body = src.slice(src.indexOf('export interface Spec'), src.indexOf('export default'));
  return [...body.matchAll(/^\s{2}(\w+)\(/gm)].map((m) => m[1]!).sort();
}

describe('native spec parity', () => {
  const spec = specMethods();

  it('spec has the expected surface', () => {
    expect(spec).toEqual(
      [
        'ack',
        'addListener',
        'cancel',
        'cancelAll',
        'clearTimeout',
        'configure',
        'getBackgroundTimeRemaining',
        'getInfo',
        'isForegroundServiceRunning',
        'removeListeners',
        'schedule',
        'setTimeout',
        'start',
        'startForegroundService',
        'stop',
        'stopForegroundService',
      ].sort()
    );
  });

  it('old-arch Java spec declares every method with @ReactMethod', () => {
    const java = read('android/src/oldarch/com/bgtimerplus/NativeRNBackgroundTimerSpec.java');
    const methods = [...java.matchAll(/@ReactMethod\s+@DoNotStrip\s+public abstract void (\w+)\(/g)]
      .map((m) => m[1]!)
      .sort();
    expect(methods).toEqual(spec);
  });

  it('old-arch Java spec implements ReactModuleWithSpec (RN 0.71 JavaModuleWrapper needs it)', () => {
    // RN 0.71 JavaModuleWrapper.findMethods reads @ReactMethod from the superclass only if it is a
    // ReactModuleWithSpec; otherwise the module registers with zero JS methods and the JS layer
    // falls back to JS timers (seen on a real device: backend "js-fallback").
    const java = read('android/src/oldarch/com/bgtimerplus/NativeRNBackgroundTimerSpec.java');
    expect(java).toMatch(/import com\.facebook\.react\.bridge\.ReactModuleWithSpec;/);
    expect(java).toMatch(/implements\s+[^{]*\bReactModuleWithSpec\b/);
  });

  it('Android module implements every method', () => {
    const java = read('android/src/main/java/com/bgtimerplus/RNBackgroundTimerModule.java');
    for (const m of spec) expect(java).toMatch(new RegExp(`public void ${m}\\(`));
  });

  it('iOS exports every method (addListener/removeListeners come from RCTEventEmitter)', () => {
    const mm = read('ios/RNBackgroundTimer.mm');
    const exported = [...mm.matchAll(/RCT_EXPORT_METHOD\((\w+)/g)].map((m) => m[1]!);
    for (const m of spec.filter((x) => x !== 'addListener' && x !== 'removeListeners')) {
      expect(exported).toContain(m);
    }
  });

  it('module name is RNBackgroundTimer everywhere', () => {
    expect(read('src/NativeRNBackgroundTimer.ts')).toContain(
      "TurboModuleRegistry.get<Spec>('RNBackgroundTimer')"
    );
    expect(read('android/src/oldarch/com/bgtimerplus/NativeRNBackgroundTimerSpec.java')).toContain(
      'NAME = "RNBackgroundTimer"'
    );
    expect(read('ios/RNBackgroundTimer.mm')).toContain('RCT_EXPORT_MODULE()');
    expect(read('ios/RNBackgroundTimer.h')).toContain('@interface RNBackgroundTimer');
  });
});
