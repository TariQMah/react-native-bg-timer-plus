import {
  applyExactAlarm,
  applyForegroundService,
  manualManifestSnippet,
  SERVICE_CLASS,
  validateForegroundService,
} from '../manifest';
import withBgTimerPlus from '../index';

const empty = () => ({
  manifest: { $: {}, application: [{ $: { 'android:name': '.MainApplication' } }] },
});
const perms = (m: any) =>
  (m.manifest['uses-permission'] ?? []).map((p: any) => p.$['android:name']);

describe('manifest edits', () => {
  it('defaults change nothing', () => {
    const m = empty();
    applyForegroundService(m, {});
    applyExactAlarm(m, 'none');
    expect(m).toEqual(empty());
  });

  it('enabled with no types declares dataSync (never specialUse by default)', () => {
    const m = applyForegroundService(empty(), { enabled: true });
    expect(perms(m)).toEqual([
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
      'android.permission.POST_NOTIFICATIONS',
    ]);
    const svc = m.manifest.application[0].service[0];
    expect(svc.$).toEqual({
      'android:name': SERVICE_CLASS,
      'android:exported': 'false',
      'android:foregroundServiceType': 'dataSync',
    });
  });

  it('multiple types, no notification permission, stopWithTask, idempotent', () => {
    let m = applyForegroundService(empty(), {
      enabled: true,
      types: ['phoneCall', 'microphone', 'shortService'],
      notificationPermission: false,
      stopWithTask: true,
    });
    m = applyForegroundService(m, {
      enabled: true,
      types: ['phoneCall', 'microphone', 'shortService'],
      notificationPermission: false,
      stopWithTask: true,
    });
    expect(perms(m)).toEqual([
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_PHONE_CALL',
      'android.permission.FOREGROUND_SERVICE_MICROPHONE',
    ]);
    expect(m.manifest.application[0].service).toHaveLength(1);
    expect(m.manifest.application[0].service[0].$['android:foregroundServiceType']).toBe(
      'phoneCall|microphone|shortService'
    );
    expect(m.manifest.application[0].service[0].$['android:stopWithTask']).toBe('true');
  });

  it('specialUse requires a subtype and adds the property', () => {
    expect(() => validateForegroundService({ enabled: true, types: ['specialUse'] })).toThrow(
      /specialUseSubtype/
    );
    const m = applyForegroundService(empty(), {
      enabled: true,
      types: ['specialUse'],
      specialUseSubtype: 'Keeps a workout timer running',
    });
    expect(m.manifest.application[0].service[0].property[0].$).toEqual({
      'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
      'android:value': 'Keeps a workout timer running',
    });
  });

  it('rejects unknown types', () => {
    expect(() => validateForegroundService({ types: ['nope' as any] })).toThrow(
      /Unknown foregroundServiceType/
    );
  });

  it('exact alarm permission is opt-in', () => {
    expect(perms(applyExactAlarm(empty(), 'SCHEDULE_EXACT_ALARM'))).toEqual([
      'android.permission.SCHEDULE_EXACT_ALARM',
    ]);
    expect(perms(applyExactAlarm(empty(), 'USE_EXACT_ALARM'))).toEqual([
      'android.permission.USE_EXACT_ALARM',
    ]);
  });

  it('prints a manual snippet for bare apps', () => {
    const s = manualManifestSnippet({ types: ['dataSync'] });
    expect(s).toContain('android:foregroundServiceType="dataSync"');
    expect(s).toContain('FOREGROUND_SERVICE_DATA_SYNC');
  });
});

describe('config plugin', () => {
  it('registers mods only for chosen options', () => {
    const base = () => ({ name: 'x', slug: 'x' } as any);
    const untouched: any = withBgTimerPlus(base(), undefined);
    expect(untouched.mods).toBeUndefined();
    const withFgs: any = withBgTimerPlus(base(), {
      android: { foregroundService: { enabled: true } },
    });
    expect(typeof withFgs.mods.android.manifest).toBe('function');
    const withIos: any = withBgTimerPlus(base(), { ios: { backgroundModes: ['audio'] } });
    expect(typeof withIos.mods.ios.infoPlist).toBe('function');
  });

  it('fails fast on invalid options', () => {
    expect(() =>
      withBgTimerPlus({ name: 'x', slug: 'x' } as any, {
        android: { foregroundService: { enabled: true, types: ['specialUse'] } },
      })
    ).toThrow(/specialUseSubtype/);
  });
});

describe('manualManifestSnippet escaping (round 2)', () => {
  it('escapes the specialUse subtype so the printed XML stays valid', () => {
    const xml: string = manualManifestSnippet({
      enabled: true,
      types: ['specialUse'],
      specialUseSubtype: 'Keeps "live" calls & <timers>',
    });
    expect(xml).toContain('android:value="Keeps &quot;live&quot; calls &amp; &lt;timers&gt;"');
  });
});
