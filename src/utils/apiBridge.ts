import { isAndroidDevice } from './mobilePlatform';

const ANDROID_SERVER_ORIGIN_KEY = 'paijo.android.serverOrigin.v1';
let bridgeInstalled = false;

interface CapacitorGlobalLike {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

function getCapacitorGlobal(): CapacitorGlobalLike | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { Capacitor?: CapacitorGlobalLike }).Capacitor;
}

/**
 * Returns true when executing inside the compiled native Android (.apk) Capacitor shell.
 */
export function isCapacitorNativePlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = getCapacitorGlobal();
  if (cap?.isNativePlatform?.()) return true;
  if (cap?.getPlatform?.() === 'android') return true;
  if (
    isAndroidDevice() &&
    window.location.protocol === 'https:' &&
    window.location.hostname === 'localhost'
  ) {
    return true;
  }
  return false;
}

export function sanitizeServerOrigin(raw: string): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.origin;
  } catch {
    return '';
  }
}

export function getEnvFallbackServerOrigin(): string {
  try {
    const envVal = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.VITE_APP_WEB_ORIGIN;
    return sanitizeServerOrigin(envVal || '');
  } catch {
    return '';
  }
}

export function getConfiguredAndroidServerOrigin(): string {
  try {
    const saved = sanitizeServerOrigin(localStorage.getItem(ANDROID_SERVER_ORIGIN_KEY) || '');
    if (saved) return saved;
  } catch {
    // ignore storage read error
  }
  return getEnvFallbackServerOrigin();
}

export function setConfiguredAndroidServerOrigin(rawOrigin: string): string {
  const clean = sanitizeServerOrigin(rawOrigin);
  try {
    if (!clean) {
      localStorage.removeItem(ANDROID_SERVER_ORIGIN_KEY);
    } else {
      localStorage.setItem(ANDROID_SERVER_ORIGIN_KEY, clean);
    }
  } catch {
    // ignore storage write error
  }
  return clean;
}

export function resolveCapacitorApiUrl(inputUrl: string): string {
  if (!isCapacitorNativePlatform()) return inputUrl;
  if (!inputUrl.startsWith('/api/')) return inputUrl;
  const origin = getConfiguredAndroidServerOrigin();
  if (!origin) return inputUrl;
  return `${origin}${inputUrl}`;
}

/**
 * Bridges relative `/api/...` fetch requests inside packaged Android APK WebViews
 * toward an optional online Paijo Clip backend server when configured, while
 * leaving offline local AI, blob/data URLs, and Termux/LAN calls untouched.
 */
export function installCapacitorApiFetchBridge(): void {
  if (typeof window === 'undefined' || bridgeInstalled) return;
  if (!isCapacitorNativePlatform()) return;
  if (typeof window.fetch !== 'function') return;

  const nativeFetch = window.fetch.bind(window);
  bridgeInstalled = true;

  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (typeof input === 'string' && input.startsWith('/api/')) {
      const origin = getConfiguredAndroidServerOrigin();
      if (origin) {
        return nativeFetch(`${origin}${input}`, init);
      }
    }
    return nativeFetch(input, init);
  };
}
