/**
 * Pure AndroidManifest edits (Expo's xml2js JSON shape), shared by the config plugin and tests.
 *
 * Nothing here runs unless the developer opts in: with the plugin's defaults the app manifest is
 * left exactly as it was (the library manifest itself only merges WAKE_LOCK, like 2.4.1).
 *
 * Primary docs:
 *   https://developer.android.com/develop/background-work/services/fgs/service-types
 *   https://developer.android.com/develop/background-work/services/fgs/declare
 *   https://developer.android.com/reference/android/Manifest.permission#FOREGROUND_SERVICE
 *   https://developer.android.com/reference/android/Manifest.permission#POST_NOTIFICATIONS
 *   https://developer.android.com/reference/android/Manifest.permission#SCHEDULE_EXACT_ALARM
 *   https://developer.android.com/reference/android/Manifest.permission#USE_EXACT_ALARM
 *   https://developer.android.com/reference/android/content/pm/ServiceInfo#PROPERTY_SPECIAL_USE_FGS_SUBTYPE
 *   https://support.google.com/googleplay/android-developer/answer/13392821 (Play FGS declaration)
 */

export const SERVICE_CLASS = 'com.bgtimerplus.BackgroundTimerService';

export type ForegroundServiceType =
  | 'dataSync'
  | 'mediaPlayback'
  | 'phoneCall'
  | 'location'
  | 'connectedDevice'
  | 'mediaProjection'
  | 'camera'
  | 'microphone'
  | 'health'
  | 'remoteMessaging'
  | 'systemExempted'
  | 'shortService'
  | 'mediaProcessing'
  | 'specialUse';

/** Type -> the Android 14+ per-type permission (shortService needs none). */
export const TYPE_PERMISSIONS: Record<ForegroundServiceType, string | null> = {
  dataSync: 'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
  mediaPlayback: 'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  phoneCall: 'android.permission.FOREGROUND_SERVICE_PHONE_CALL',
  location: 'android.permission.FOREGROUND_SERVICE_LOCATION',
  connectedDevice: 'android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE',
  mediaProjection: 'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION',
  camera: 'android.permission.FOREGROUND_SERVICE_CAMERA',
  microphone: 'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  health: 'android.permission.FOREGROUND_SERVICE_HEALTH',
  remoteMessaging: 'android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING',
  systemExempted: 'android.permission.FOREGROUND_SERVICE_SYSTEM_EXEMPTED',
  shortService: null,
  mediaProcessing: 'android.permission.FOREGROUND_SERVICE_MEDIA_PROCESSING',
  specialUse: 'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
};

export interface ForegroundServicePluginOptions {
  /** Declare the service at all. Default false. */
  enabled?: boolean;
  /** android:foregroundServiceType values. Default ['dataSync'] when enabled. Never specialUse by default. */
  types?: ForegroundServiceType[];
  /** Required when types include 'specialUse' (Play reviews this text). */
  specialUseSubtype?: string;
  /** Add POST_NOTIFICATIONS (Android 13+) so the notification is visible. Default true. */
  notificationPermission?: boolean;
  /** android:stopWithTask on the service element. Default unset (runtime option decides). */
  stopWithTask?: boolean;
}

export interface AndroidPluginOptions {
  foregroundService?: ForegroundServicePluginOptions;
  /**
   * Exact alarms for configure({ android: { alarmBackstop: 'exact' } }). Default 'none'.
   * Both are restricted by Play policy: only pick one if your app qualifies.
   */
  exactAlarmPermission?: 'none' | 'SCHEDULE_EXACT_ALARM' | 'USE_EXACT_ALARM';
}

type Manifest = any;

export const ALL_TYPES = Object.keys(TYPE_PERMISSIONS) as ForegroundServiceType[];

export function validateForegroundService(
  opts: ForegroundServicePluginOptions
): ForegroundServiceType[] {
  const types =
    opts.types && opts.types.length > 0 ? opts.types : (['dataSync'] as ForegroundServiceType[]);
  for (const t of types) {
    if (!ALL_TYPES.includes(t)) {
      throw new Error(
        `[react-native-bg-timer-plus] Unknown foregroundServiceType "${t}". Use one of: ${ALL_TYPES.join(
          ', '
        )}`
      );
    }
  }
  if (types.includes('specialUse') && !opts.specialUseSubtype) {
    throw new Error(
      '[react-native-bg-timer-plus] foregroundService.types includes "specialUse": set ' +
        'foregroundService.specialUseSubtype to a short description of the use case (Play Console reviews it).'
    );
  }
  return [...new Set(types)];
}

function ensureArray<T>(obj: any, key: string): T[] {
  if (!Array.isArray(obj[key])) obj[key] = [];
  return obj[key];
}

export function addPermission(manifest: Manifest, name: string): void {
  const perms = ensureArray<any>(manifest.manifest, 'uses-permission');
  if (!perms.some((p) => p?.$?.['android:name'] === name)) {
    perms.push({ $: { 'android:name': name } });
  }
}

function mainApplication(manifest: Manifest): any {
  const apps = ensureArray<any>(manifest.manifest, 'application');
  if (apps.length === 0) apps.push({ $: { 'android:name': '.MainApplication' } });
  return apps[0];
}

export function applyForegroundService(
  manifest: Manifest,
  opts: ForegroundServicePluginOptions
): Manifest {
  if (!opts.enabled) return manifest;
  const types = validateForegroundService(opts);
  addPermission(manifest, 'android.permission.FOREGROUND_SERVICE');
  for (const t of types) {
    const p = TYPE_PERMISSIONS[t];
    if (p) addPermission(manifest, p);
  }
  if (opts.notificationPermission !== false)
    addPermission(manifest, 'android.permission.POST_NOTIFICATIONS');

  const app = mainApplication(manifest);
  const services = ensureArray<any>(app, 'service');
  let svc = services.find((s) => s?.$?.['android:name'] === SERVICE_CLASS);
  if (!svc) {
    svc = { $: { 'android:name': SERVICE_CLASS } };
    services.push(svc);
  }
  svc.$['android:exported'] = 'false';
  svc.$['android:foregroundServiceType'] = types.join('|');
  if (typeof opts.stopWithTask === 'boolean')
    svc.$['android:stopWithTask'] = String(opts.stopWithTask);
  if (types.includes('specialUse')) {
    svc.property = [
      {
        $: {
          'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
          'android:value': opts.specialUseSubtype,
        },
      },
    ];
  } else if (svc.property) {
    delete svc.property;
  }
  return manifest;
}

export function applyExactAlarm(
  manifest: Manifest,
  choice: AndroidPluginOptions['exactAlarmPermission']
): Manifest {
  if (choice === 'SCHEDULE_EXACT_ALARM')
    addPermission(manifest, 'android.permission.SCHEDULE_EXACT_ALARM');
  else if (choice === 'USE_EXACT_ALARM')
    addPermission(manifest, 'android.permission.USE_EXACT_ALARM');
  return manifest;
}

function escapeXmlAttr(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** The XML a bare React Native app adds by hand (printed by `npx react-native-bg-timer-plus manifest`). */
export function manualManifestSnippet(
  opts: ForegroundServicePluginOptions & {
    exactAlarmPermission?: AndroidPluginOptions['exactAlarmPermission'];
  }
): string {
  const types = validateForegroundService(opts);
  const perms = ['android.permission.FOREGROUND_SERVICE'];
  for (const t of types) {
    const p = TYPE_PERMISSIONS[t];
    if (p) perms.push(p);
  }
  if (opts.notificationPermission !== false) perms.push('android.permission.POST_NOTIFICATIONS');
  if (opts.exactAlarmPermission && opts.exactAlarmPermission !== 'none')
    perms.push(`android.permission.${opts.exactAlarmPermission}`);
  const prop = types.includes('specialUse')
    ? `\n        <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"\n                  android:value="${escapeXmlAttr(
        String(opts.specialUseSubtype)
      )}" />\n    `
    : '';
  const stop =
    typeof opts.stopWithTask === 'boolean'
      ? `\n        android:stopWithTask="${opts.stopWithTask}"`
      : '';
  return [
    '<!-- android/app/src/main/AndroidManifest.xml, inside <manifest> -->',
    ...perms.map((p) => `<uses-permission android:name="${p}" />`),
    '',
    '<!-- inside <application> -->',
    `<service\n        android:name="${SERVICE_CLASS}"\n        android:exported="false"${stop}\n        android:foregroundServiceType="${types.join(
      '|'
    )}"${prop ? `>${prop}</service>` : ' />'}`,
  ].join('\n');
}
