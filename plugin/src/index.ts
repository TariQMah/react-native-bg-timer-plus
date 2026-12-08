/**
 * Expo config plugin for react-native-bg-timer-plus.
 *
 * app.json:
 *   "plugins": [["react-native-bg-timer-plus", {
 *     "android": { "foregroundService": { "enabled": true, "types": ["dataSync"] } }
 *   }]]
 * (When installed through the npm alias, use "react-native-background-timer" as the plugin name.)
 *
 * Defaults change NOTHING: no service, no FGS permission, no exact alarms, no iOS background modes.
 * https://docs.expo.dev/config-plugins/plugins/
 */
import type { ConfigPlugin } from '@expo/config-plugins';
import { applyExactAlarm, applyForegroundService, validateForegroundService } from './manifest';
import type { AndroidPluginOptions } from './manifest';

// Prefer the copy bundled with `expo` (Expo's recommendation), fall back to @expo/config-plugins.
function configPlugins(): typeof import('@expo/config-plugins') {
  try {
    return require('expo/config-plugins');
  } catch {
    return require('@expo/config-plugins');
  }
}

export type IOSBackgroundMode = 'audio' | 'voip' | 'location' | 'fetch' | 'processing';

export interface BgTimerPlusPluginOptions {
  android?: AndroidPluginOptions;
  ios?: {
    /**
     * UIBackgroundModes to add. Default none. These keep the app running in the background only if
     * the app REALLY does that work (App Review rejects misuse); the timer itself cannot justify them.
     */
    backgroundModes?: IOSBackgroundMode[];
  };
}

const pkg = require('../../package.json');

const withBgTimerPlus: ConfigPlugin<BgTimerPlusPluginOptions | void> = (config, props) => {
  const { withAndroidManifest, withInfoPlist, createRunOncePlugin } = configPlugins();
  const options = props || {};
  const fgs = options.android?.foregroundService ?? {};
  if (fgs.enabled) validateForegroundService(fgs); // fail fast at prebuild time
  const exact = options.android?.exactAlarmPermission ?? 'none';
  const modes = options.ios?.backgroundModes ?? [];

  const plugin: ConfigPlugin = (cfg) => {
    let next = cfg;
    if (fgs.enabled || exact !== 'none') {
      next = withAndroidManifest(next, (c) => {
        applyForegroundService(c.modResults, fgs);
        applyExactAlarm(c.modResults, exact);
        return c;
      });
    }
    if (modes.length > 0) {
      next = withInfoPlist(next, (c) => {
        const current: string[] = Array.isArray(c.modResults.UIBackgroundModes)
          ? (c.modResults.UIBackgroundModes as string[])
          : [];
        c.modResults.UIBackgroundModes = [...new Set([...current, ...modes])];
        return c;
      });
    }
    return next;
  };
  return createRunOncePlugin(plugin, pkg.name, pkg.version)(config);
};

export default withBgTimerPlus;
export * from './manifest';
