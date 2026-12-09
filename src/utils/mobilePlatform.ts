import type { AiAspectRatio, ExportResolution } from '../types/clipper';
import { getExportDimensions } from './aiPipeline';

export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent || '');
}

export function isMobileOrTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (isAndroidDevice() || isIOSDevice()) return true;
  if (typeof window.matchMedia === 'function') {
    if (window.matchMedia('(pointer: coarse)').matches) return true;
  }
  return false;
}

/**
 * Prevents Android Chrome / WebView tab OOM crashes when decoding large raw video buffers.
 */
export function getSafeDecodeAudioBytesLimit(): number {
  if (isAndroidDevice() || isIOSDevice()) {
    const devMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (typeof devMem === 'number' && devMem <= 4) {
      return 48 * 1024 * 1024;
    }
    return 75 * 1024 * 1024;
  }
  return 180 * 1024 * 1024;
}

/**
 * Prevents Android Chrome / WebView crashes on multi-hundred-MB videos during WAV transcription extraction.
 */
export function getSafeTranscribeBytesLimit(): number {
  if (isAndroidDevice() || isIOSDevice()) {
    const devMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (typeof devMem === 'number' && devMem <= 4) {
      return 90 * 1024 * 1024;
    }
    return 140 * 1024 * 1024;
  }
  return 900 * 1024 * 1024;
}

/**
 * Clamps heavy 2K/4K export dimensions & bitrates on Android/mobile browsers
 * so hardware MediaRecorder / WebCodecs encoders stay within mobile RAM & codec limits.
 */
export function getMobileSafeExportDimensions(
  ratio: AiAspectRatio = '9:16',
  resolution: ExportResolution = '1080p'
): { width: number; height: number; bitrate: number; label: string; clampedForMobile: boolean } {
  const isMobile = isAndroidDevice() || isIOSDevice();
  if (!isMobile) {
    return { ...getExportDimensions(ratio, resolution), clampedForMobile: false };
  }

  const devMem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const maxRes: ExportResolution =
    typeof devMem === 'number' && devMem <= 4 ? '720p' : '1080p';

  let effectiveRes = resolution;
  let clamped = false;
  if (resolution === '4k' || resolution === '2k') {
    effectiveRes = maxRes;
    clamped = true;
  } else if (resolution === '1080p' && maxRes === '720p') {
    effectiveRes = '720p';
    clamped = true;
  }

  const dims = getExportDimensions(ratio, effectiveRes);
  return {
    ...dims,
    bitrate: Math.min(dims.bitrate, maxRes === '720p' ? 4_000_000 : 6_500_000),
    clampedForMobile: clamped,
  };
}

export function canNativeShareFiles(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function'
  );
}

export async function shareBlobWithNativeSheet(params: {
  blob?: Blob;
  url?: string;
  filename: string;
  title?: string;
  text?: string;
}): Promise<'shared' | 'downloaded' | 'cancelled'> {
  let resolvedBlob = params.blob;
  if (!resolvedBlob && params.url) {
    try {
      const res = await fetch(params.url);
      if (res.ok) resolvedBlob = await res.blob();
    } catch {
      resolvedBlob = undefined;
    }
  }

  if (resolvedBlob && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const mimeType =
        resolvedBlob.type ||
        (params.filename.toLowerCase().endsWith('.mp4')
          ? 'video/mp4'
          : params.filename.toLowerCase().endsWith('.jpg') || params.filename.toLowerCase().endsWith('.jpeg')
            ? 'image/jpeg'
            : 'video/webm');
      const file = new File([resolvedBlob], params.filename, { type: mimeType });
      if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: params.title || params.filename,
          text: params.text || undefined,
        });
        return 'shared';
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to standard anchor download if OS share sheet rejects files
    }
  }

  const href = params.url || (resolvedBlob ? URL.createObjectURL(resolvedBlob) : '');
  if (href) {
    const a = document.createElement('a');
    a.href = href;
    a.download = params.filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    if (!params.url && resolvedBlob) {
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(href);
        } catch {}
      }, 10_000);
    }
  }
  return 'downloaded';
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

/**
 * Requests an Android screen Wake Lock during active clip rendering/exporting
 * so mobile browsers don't suspend MediaRecorder/rAF mid-render.
 */
export async function acquireMobileWakeLock(): Promise<() => void> {
  if (typeof navigator === 'undefined') return () => {};
  const wl = (
    navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
    }
  ).wakeLock;
  if (!wl || typeof wl.request !== 'function') return () => {};

  let sentinel: WakeLockSentinelLike | null = null;
  let released = false;
  try {
    sentinel = await wl.request('screen');
  } catch {
    sentinel = null;
  }

  return () => {
    if (released) return;
    released = true;
    if (sentinel) {
      sentinel.release().catch(() => {});
      sentinel = null;
    }
  };
}
