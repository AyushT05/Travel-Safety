// Node 24 ESM loader shim + real SQLite (node:sqlite) adapter for testing LocationShare/lib/* unmodified.
import module from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '..', '..');
export const LOCATIONSHARE_LIB = path.join(REPO_ROOT, 'LocationShare', 'lib');
export const SUPABASE_JS_ENTRY = path.join(
  REPO_ROOT,
  'LocationShare',
  'node_modules',
  '@supabase',
  'supabase-js',
  'dist',
  'index.mjs'
);

// Mutable controller shared with virtual shim modules loaded via registerHooks.
const state = (globalThis.__MARGARAKSHAK_SHIM__ = {
  dbPath: ':memory:',
  openDb: null,
  _reopenTarget: null,
  _reopenFn: null,
  closeDb() {
    if (this.openDb) {
      try {
        this.openDb.close();
      } catch {
        // ignore
      }
      this.openDb = null;
    }
  },
  reopenDb() {
    if (this._reopenFn) this._reopenFn();
  },
  supabaseUrl: 'http://127.0.0.1:1',
  supabaseKey: 'test-anon-key',
  net: {
    type: 'wifi',
    isConnected: true,
    isInternetReachable: true,
    details: { strength: 90, cellularGeneration: '4g' },
  },
  netListeners: new Set(),
  appListeners: new Set(),
  locationPermissionGranted: true,
  liveFixHandler: async () => ({
    coords: { latitude: 12.2958, longitude: 76.6394, accuracy: 8, speed: 1.2 },
    timestamp: Date.now(),
  }),
  smsAvailable: true,
  smsComposerHandler: async () => ({ result: 'sent' }),
  smsSendHandler: async () => ({ status: 'sent' }),
  battery: { level: 0.85, state: 1, lowPower: false },
  setNet(next) {
    this.net = { ...this.net, ...next };
    for (const fn of this.netListeners) {
      try {
        fn(this.net);
      } catch {
        // ignore listener failure
      }
    }
  },
  createSqliteDb(filename) {
    const target = this.dbPath && this.dbPath !== ':memory:' ? this.dbPath : filename === ':memory:' ? ':memory:' : this.dbPath;
    if (target !== ':memory:') fs.mkdirSync(path.dirname(target), { recursive: true });
    let raw = new DatabaseSync(target);
    this.openDb = raw;
    this._reopenTarget = target;
    this._reopenFn = () => {
      if (!this.openDb) {
        raw = new DatabaseSync(target);
        raw.exec('PRAGMA busy_timeout = 5000;');
        this.openDb = raw;
      }
    };
    const ensureRaw = () => {
      if (!this.openDb) this._reopenFn();
      return raw;
    };
    return {
      async execAsync(sql) {
        ensureRaw().exec(sql);
      },
      async runAsync(sql, params = []) {
        const stmt = ensureRaw().prepare(sql);
        return stmt.run(...params);
      },
      async getAllAsync(sql, params = []) {
        const stmt = ensureRaw().prepare(sql);
        return stmt.all(...params);
      },
      async getFirstAsync(sql, params = []) {
        const stmt = ensureRaw().prepare(sql);
        const row = stmt.get(...params);
        return row ?? null;
      },
      async closeAsync() {
        if (state.openDb === raw) state.closeDb();
      },
    };
  },
});

export function getShimState() {
  return state;
}

const VIRTUAL = {
  'expo-sqlite': `
    const s = () => globalThis.__MARGARAKSHAK_SHIM__;
    export async function openDatabaseAsync(name) { return s().createSqliteDb(name); }
  `,
  'expo-crypto': `
    import crypto from 'node:crypto';
    export function randomUUID() { return crypto.randomUUID(); }
  `,
  '@react-native-community/netinfo': `
    const s = () => globalThis.__MARGARAKSHAK_SHIM__;
    const NetInfo = {
      async fetch() { return s().net; },
      addEventListener(fn) { s().netListeners.add(fn); return () => s().netListeners.delete(fn); },
    };
    export default NetInfo;
  `,
  'react-native': `
    const s = () => globalThis.__MARGARAKSHAK_SHIM__;
    export const Platform = { OS: 'android' };
    export const PermissionsAndroid = {
      PERMISSIONS: { SEND_SMS: 'android.permission.SEND_SMS' },
      RESULTS: { GRANTED: 'granted', DENIED: 'denied' },
      async check() { return true; },
      async request() { return 'granted'; },
    };
    export const AppState = {
      addEventListener(_ev, fn) {
        s().appListeners.add(fn);
        return { remove: () => s().appListeners.delete(fn) };
      },
    };
  `,
  'expo-location': `
    const s = () => globalThis.__MARGARAKSHAK_SHIM__;
    export const Accuracy = { High: 4, Balanced: 3 };
    export async function getForegroundPermissionsAsync() { return { granted: !!s().locationPermissionGranted }; }
    export async function getCurrentPositionAsync(opts) { return s().liveFixHandler(opts); }
  `,
  'expo-sms': `
    const s = () => globalThis.__MARGARAKSHAK_SHIM__;
    export async function isAvailableAsync() { return !!s().smsAvailable; }
    export async function sendSMSAsync(addresses, message) { return s().smsComposerHandler(addresses, message); }
  `,
  'expo-battery': `
    const s = () => globalThis.__MARGARAKSHAK_SHIM__;
    export async function getBatteryLevelAsync() { return s().battery.level; }
    export async function getBatteryStateAsync() { return s().battery.state; }
    export async function isLowPowerModeEnabledAsync() { return s().battery.lowPower; }
  `,
  'sms-sender': `
    const s = () => globalThis.__MARGARAKSHAK_SHIM__;
    const native = {
      canSendSms() { return true; },
      async send(to, body) { return s().smsSendHandler(to, body); },
    };
    export default native;
  `,
  'supabase-client': `
    import { createClient } from ${JSON.stringify(pathToFileURL(SUPABASE_JS_ENTRY).href)};
    const s = globalThis.__MARGARAKSHAK_SHIM__;
    export const supabase = createClient(s.supabaseUrl, s.supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  `,
};

let installed = false;
export function installRnNodeHooks() {
  if (installed) return;
  installed = true;
  module.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (Object.hasOwn(VIRTUAL, specifier)) {
        return { url: `shim:///${specifier}`, shortCircuit: true };
      }
      if (specifier === '../modules/sms-sender' || specifier.endsWith('/modules/sms-sender')) {
        return { url: 'shim:///sms-sender', shortCircuit: true };
      }
      if (
        (specifier === './supabase' || specifier === '../lib/supabase') &&
        context.parentURL &&
        context.parentURL.includes('LocationShare')
      ) {
        return { url: 'shim:///supabase-client', shortCircuit: true };
      }
      if (specifier.startsWith('.') && context.parentURL && context.parentURL.startsWith('file:')) {
        const parentPath = fileURLToPath(context.parentURL);
        const candidate = path.resolve(path.dirname(parentPath), specifier);
        if (!path.extname(candidate) && fs.existsSync(candidate + '.js')) {
          return { url: pathToFileURL(candidate + '.js').href, shortCircuit: true };
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith('shim:///')) {
        const key = url.slice('shim:///'.length);
        return { format: 'module', shortCircuit: true, source: VIRTUAL[key] };
      }
      return nextLoad(url, context);
    },
  });
}

export function uuid() {
  return crypto.randomUUID();
}
