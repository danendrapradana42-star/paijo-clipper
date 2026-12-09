import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AiAspectRatio } from '../src/types/clipper';
import { detectVideoPlatform, type VideoLinkPlatformId } from '../src/utils/videoLinks';
import {
  downloadFastToFile,
  downloadFastWithFallback,
  formatEtaText,
  formatSpeedText,
} from './fastDownload';
import { probeSystemAiBinaries } from './localAi';

const execFileAsync = promisify(execFile);

const MAX_LINK_FILE_BYTES = 500 * 1024 * 1024;
const MAX_HTML_SNIFF_BYTES = 512 * 1024;
const METADATA_CACHE_TTL_MS = 10 * 60 * 1000;
const FILE_CACHE_TTL_MS = 45 * 60 * 1000;

export const linkDownloadDir = path.resolve(os.tmpdir(), 'paijoclip-links');

export interface LinkEngineDownloadState {
  stage: 'idle' | 'downloading' | 'verifying' | 'done' | 'error';
  receivedBytes: number;
  totalBytes: number;
  pct: number;
  speedBytesPerSec?: number;
  installedPath?: string;
  version?: string;
  error?: string;
  updatedAt: number;
}

export interface HeatmapPoint {
  s: number;
  e: number;
  v: number;
}

export interface InspectedVideoLink {
  id: string;
  url: string;
  canonicalUrl: string;
  platform: VideoLinkPlatformId;
  platformLabel: string;
  title: string;
  channel: string;
  thumbnail: string;
  duration: number;
  width?: number;
  height?: number;
  aspectRatioHint: AiAspectRatio;
  subtitlesAvailable: boolean;
  directMedia: boolean;
  directVideoUrl?: string;
  canDownloadDirect: boolean;
  ytDlpReady: boolean;
  heatmap?: HeatmapPoint[];
}

export interface LinkImportResult {
  fileId: string;
  fileUrl: string;
  filename: string;
  sizeBytes: number;
  title: string;
  channel: string;
  platform: VideoLinkPlatformId;
  platformLabel: string;
  duration: number;
  width?: number;
  height?: number;
  aspectRatioHint: AiAspectRatio;
  subtitleText?: string;
  subtitleLabel?: string;
  heatmap?: HeatmapPoint[];
  fromCache?: boolean;
}

export interface LinkImportJobState {
  jobId: string;
  status:
    | 'queued'
    | 'installing_engine'
    | 'fetching_info'
    | 'downloading'
    | 'processing'
    | 'done'
    | 'error'
    | 'cancelled';
  progressPct: number;
  stageLabel: string;
  speedText?: string;
  etaText?: string;
  platform: VideoLinkPlatformId;
  platformLabel: string;
  result?: LinkImportResult;
  error?: string;
  updatedAt: number;
}

interface InternalLinkJob extends LinkImportJobState {
  abortCtrl: AbortController;
  child?: ChildProcess;
  createdAt: number;
}

interface CachedFileEntry {
  fileId: string;
  path: string;
  filename: string;
  sizeBytes: number;
  result: LinkImportResult;
  createdAt: number;
}

const metadataCache = new Map<string, { expiresAt: number; data: InspectedVideoLink }>();
const linkFiles = new Map<string, CachedFileEntry>();
const cacheKeyToFileId = new Map<string, string>();
const activeJobs = new Map<string, InternalLinkJob>();

let ytDlpCommandCache: string | null | undefined = undefined;
let ytDlpDownloadCtrl: AbortController | null = null;
let ytDlpDownloadPromise: Promise<string | null> | null = null;
let ytDlpDownloadState: LinkEngineDownloadState = {
  stage: 'idle',
  receivedBytes: 0,
  totalBytes: 0,
  pct: 0,
  updatedAt: Date.now(),
};

function resolveManagedBinDir(): string {
  const base =
    process.env.PAIJO_USER_DATA ||
    process.env.PAIJO_EXE_DIR ||
    process.env.PAIJO_APP_ROOT ||
    process.cwd();
  return path.join(base, 'bin');
}

function resolveYoutubeCookiesPath(): string {
  const base = process.env.VERCEL ? linkDownloadDir : path.dirname(resolveManagedBinDir());
  return path.join(base, 'youtube-cookies.txt');
}

export function getYoutubeCookiesPathIfPresent(): string | null {
  try {
    const p = resolveYoutubeCookiesPath();
    if (fs.existsSync(p) && fs.statSync(p).size > 20) {
      return p;
    }
  } catch {}
  return null;
}

export function getYoutubeCookiesStatus(): { configured: boolean; lineCount: number; updatedAt?: number } {
  try {
    const p = resolveYoutubeCookiesPath();
    if (!fs.existsSync(p)) return { configured: false, lineCount: 0 };
    const stat = fs.statSync(p);
    if (!stat.isFile() || stat.size < 20) return { configured: false, lineCount: 0 };
    const text = fs.readFileSync(p, 'utf8');
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    return {
      configured: lines.length > 0,
      lineCount: lines.length,
      updatedAt: stat.mtimeMs,
    };
  } catch {
    return { configured: false, lineCount: 0 };
  }
}

export async function saveYoutubeCookies(
  rawText: string
): Promise<{ configured: boolean; lineCount: number; updatedAt: number }> {
  const text = String(rawText || '').trim();
  if (!text || text.length > 262144) {
    throw new Error('Isi cookies.txt tidak boleh kosong atau lebih dari 256 KB.');
  }
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const validRows = lines.filter((l) => !l.startsWith('#') && l.split(/\t/).length >= 6);
  if (validRows.length === 0) {
    throw new Error(
      'Format cookies tidak valid. Ekspor file cookies.txt (format Netscape) dari ekstensi browser terlebih dahulu.'
    );
  }
  const normalized = lines[0].startsWith('# Netscape HTTP Cookie File')
    ? text + '\n'
    : `# Netscape HTTP Cookie File\n${text}\n`;
  const target = resolveYoutubeCookiesPath();
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  await fs.promises.writeFile(target, normalized, 'utf8');
  metadataCache.clear();
  return {
    configured: true,
    lineCount: validRows.length,
    updatedAt: Date.now(),
  };
}

export async function clearYoutubeCookies(): Promise<{ configured: boolean; lineCount: number }> {
  try {
    const p = resolveYoutubeCookiesPath();
    if (fs.existsSync(p)) await fs.promises.unlink(p);
  } catch {}
  metadataCache.clear();
  return { configured: false, lineCount: 0 };
}

function getYtDlpDownloadSpec(): { url: string; assetName: string; filename: string } {
  if (process.platform === 'win32') {
    const assetName = process.arch === 'arm64' ? 'yt-dlp_arm64.exe' : 'yt-dlp.exe';
    return {
      url: `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${assetName}`,
      assetName,
      filename: 'yt-dlp.exe',
    };
  }
  if (process.platform === 'darwin') {
    return {
      url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_macos',
      assetName: 'yt-dlp_macos',
      filename: 'yt-dlp',
    };
  }
  const assetName = process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
  return {
    url: `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${assetName}`,
    assetName,
    filename: 'yt-dlp',
  };
}

async function resolveYtDlpCandidateUrls(spec: { url: string; assetName: string }): Promise<string[]> {
  const urls = [spec.url];
  if (spec.assetName === 'yt-dlp_arm64.exe') {
    urls.push('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe');
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    try {
      const res = await fetch('https://api.github.com/repos/yt-dlp/yt-dlp/releases?per_page=4', {
        headers: { 'User-Agent': 'PaijoClip-AddonInstaller' },
        signal: ctrl.signal,
      });
      if (res.ok) {
        const list = (await res.json()) as Array<{
          assets?: Array<{ name?: string; browser_download_url?: string }>;
        }>;
        for (const rel of list || []) {
          const match = (rel.assets || []).find((a) => a.name === spec.assetName && a.browser_download_url);
          if (match?.browser_download_url) {
            urls.push(match.browser_download_url);
          }
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // ignore GitHub API lookup error and rely on direct URL
  }
  return Array.from(new Set(urls));
}

function isPrivateOrBlockedIp(rawIp: string): boolean {
  const ip = rawIp.toLowerCase();
  if (ip === '::1' || ip === '::' || ip === '0.0.0.0') return true;
  if (ip.startsWith('::ffff:')) {
    return isPrivateOrBlockedIp(ip.slice(7));
  }
  if (ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb') || ip.startsWith('ff')) {
    return true;
  }

  const ipv4Parts = ip.split('.').map(Number);
  if (ipv4Parts.length !== 4 || ipv4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return net.isIPv6(ip) ? false : true;
  }

  const [a, b] = ipv4Parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export async function assertSafePublicVideoUrl(rawUrl: string): Promise<URL> {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Link video tidak boleh kosong.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Format link video tidak valid. Pastikan diawali https:// atau http://.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Hanya link https:// atau http:// yang didukung.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Link tidak boleh mengandung kredensial URL.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Host lokal atau privat tidak diizinkan.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error('Alamat IP privat atau lokal tidak diizinkan.');
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (!records.length || records.some((r) => isPrivateOrBlockedIp(r.address))) {
      throw new Error('Host mengarah ke jaringan lokal atau tidak dapat diakses.');
    }
  } catch (err) {
    if (err instanceof Error && /jaringan lokal|tidak diizinkan/i.test(err.message)) {
      throw err;
    }
    throw new Error(`Domain "${host}" tidak dapat ditemukan atau sedang tidak terjangkau.`);
  }

  return parsed;
}

async function safePublicFetch(
  rawUrl: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<{ res: Response; finalUrl: string }> {
  let currentUrl = (await assertSafePublicVideoUrl(rawUrl)).toString();
  const timeoutMs = init.timeoutMs ?? 8000;
  const ctrl = new AbortController();
  const externalSignal = init.signal;
  const onExternalAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) ctrl.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= 4; hop++) {
      const res = await fetch(currentUrl, {
        ...init,
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: '*/*',
          ...(init.headers || {}),
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return { res, finalUrl: currentUrl };
        await res.body?.cancel().catch(() => {});
        const nextResolved = new URL(location, currentUrl).toString();
        currentUrl = (await assertSafePublicVideoUrl(nextResolved)).toString();
        continue;
      }
      return { res, finalUrl: currentUrl };
    }
    throw new Error('Terlalu banyak pengalihan URL.');
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

export async function resolveYtDlpCommand(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh && ytDlpCommandCache !== undefined) return ytDlpCommandCache;
  if (process.env.VERCEL) {
    ytDlpCommandCache = null;
    return null;
  }

  const binDir = resolveManagedBinDir();
  const exeName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const localCandidates = [
    process.env.PAIJO_EXE_DIR ? path.join(process.env.PAIJO_EXE_DIR, exeName) : '',
    process.env.PAIJO_EXE_DIR ? path.join(process.env.PAIJO_EXE_DIR, 'bin', exeName) : '',
    process.env.PAIJO_USER_DATA ? path.join(process.env.PAIJO_USER_DATA, exeName) : '',
    process.env.PAIJO_RESOURCES_DIR ? path.join(process.env.PAIJO_RESOURCES_DIR, 'bin', exeName) : '',
    process.env.PAIJO_APP_ROOT ? path.join(process.env.PAIJO_APP_ROOT, exeName) : '',
    path.join(binDir, exeName),
    path.resolve(process.cwd(), exeName),
  ].filter(Boolean);

  for (const candidate of localCandidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        await execFileAsync(candidate, ['--version'], { timeout: 3000 });
        ytDlpCommandCache = candidate;
        return candidate;
      }
    } catch {
      // try next candidate
    }
  }

  for (const bin of process.platform === 'win32' ? ['yt-dlp.exe', 'yt-dlp'] : ['yt-dlp']) {
    try {
      await execFileAsync(bin, ['--version'], { timeout: 3000 });
      ytDlpCommandCache = bin;
      return bin;
    } catch {
      // not in PATH
    }
  }

  ytDlpCommandCache = null;
  return null;
}

export async function hasYtDlp(): Promise<boolean> {
  return (await resolveYtDlpCommand()) !== null;
}

export function getYtDlpDownloadState(): LinkEngineDownloadState {
  return { ...ytDlpDownloadState };
}

export async function startYtDlpInAppDownload(): Promise<LinkEngineDownloadState> {
  if (process.env.VERCEL) {
    ytDlpDownloadState = {
      stage: 'error',
      receivedBytes: 0,
      totalBytes: 0,
      pct: 0,
      error: 'Instalasi engine otomatis tidak tersedia pada mode serverless read-only.',
      updatedAt: Date.now(),
    };
    return getYtDlpDownloadState();
  }

  const existing = await resolveYtDlpCommand(true);
  if (existing) {
    let ver = '';
    try {
      const { stdout } = await execFileAsync(existing, ['--version'], { timeout: 3000 });
      ver = String(stdout || '').trim();
    } catch {}
    ytDlpDownloadState = {
      stage: 'done',
      receivedBytes: 0,
      totalBytes: 0,
      pct: 100,
      installedPath: existing,
      version: ver || undefined,
      updatedAt: Date.now(),
    };
    return getYtDlpDownloadState();
  }

  if (ytDlpDownloadPromise) {
    return getYtDlpDownloadState();
  }

  const spec = getYtDlpDownloadSpec();
  const binDir = resolveManagedBinDir();
  const targetPath = path.join(binDir, spec.filename);
  const tmpPath = `${targetPath}.part-${Date.now()}`;
  const ctrl = new AbortController();
  ytDlpDownloadCtrl = ctrl;
  ytDlpDownloadState = {
    stage: 'downloading',
    receivedBytes: 0,
    totalBytes: 0,
    pct: 2,
    updatedAt: Date.now(),
  };

  const stagedPath = `${targetPath}.staged-${Date.now()}`;
  ytDlpDownloadPromise = (async () => {
    try {
      await fs.promises.mkdir(binDir, { recursive: true });
      const candidateUrls = await resolveYtDlpCandidateUrls(spec);
      const dlResult = await downloadFastWithFallback(candidateUrls, {
        destPath: stagedPath,
        signal: ctrl.signal,
        headers: { 'User-Agent': 'PaijoClip-LinkEngine-Installer' },
        minBytes: 1_500_000,
        requireExeHeader: process.platform === 'win32',
        maxConnections: 8,
        onProgress: (prog) => {
          ytDlpDownloadState = {
            stage: 'downloading',
            receivedBytes: prog.receivedBytes,
            totalBytes: prog.totalBytes,
            pct: Math.min(92, Math.max(4, prog.pct)),
            speedBytesPerSec: prog.speedBytesPerSec,
            updatedAt: Date.now(),
          };
        },
      });

      const receivedBytes = dlResult.totalBytes;
      const totalBytes = dlResult.totalBytes;
      ytDlpDownloadState = {
        stage: 'verifying',
        receivedBytes,
        totalBytes,
        pct: 95,
        updatedAt: Date.now(),
      };

      if (process.platform !== 'win32') {
        await fs.promises.chmod(stagedPath, 0o755);
      }
      await fs.promises.rm(targetPath, { force: true }).catch(() => {});
      await fs.promises.rename(stagedPath, targetPath);

      const { stdout } = await execFileAsync(targetPath, ['--version'], { timeout: 6000 });
      const version = String(stdout || '').trim();
      ytDlpCommandCache = targetPath;
      ytDlpDownloadState = {
        stage: 'done',
        receivedBytes,
        totalBytes,
        pct: 100,
        installedPath: targetPath,
        version: version || undefined,
        updatedAt: Date.now(),
      };
      return targetPath;
    } catch (err) {
      fs.promises.unlink(stagedPath).catch(() => {});
      fs.promises.unlink(tmpPath).catch(() => {});
      if (ctrl.signal.aborted) {
        ytDlpDownloadState = {
          stage: 'idle',
          receivedBytes: 0,
          totalBytes: 0,
          pct: 0,
          updatedAt: Date.now(),
        };
      } else {
        ytDlpDownloadState = {
          stage: 'error',
          receivedBytes: ytDlpDownloadState.receivedBytes,
          totalBytes: ytDlpDownloadState.totalBytes,
          pct: 0,
          error: err instanceof Error ? err.message : String(err),
          updatedAt: Date.now(),
        };
      }
      return null;
    } finally {
      ytDlpDownloadCtrl = null;
      ytDlpDownloadPromise = null;
    }
  })();

  return getYtDlpDownloadState();
}

async function ensureYtDlpAvailable(onProgress?: (pct: number) => void): Promise<string | null> {
  const existing = await resolveYtDlpCommand();
  if (existing) return existing;
  if (process.env.VERCEL) return null;

  await startYtDlpInAppDownload();
  while (ytDlpDownloadPromise) {
    const st = getYtDlpDownloadState();
    if (onProgress) onProgress(st.pct);
    await Promise.race([
      ytDlpDownloadPromise,
      new Promise((r) => setTimeout(r, 300)),
    ]);
  }
  return resolveYtDlpCommand(true);
}

export function cancelYtDlpInAppDownload(): void {
  ytDlpDownloadCtrl?.abort();
  ytDlpDownloadCtrl = null;
  ytDlpDownloadState = {
    stage: 'idle',
    receivedBytes: 0,
    totalBytes: 0,
    pct: 0,
    updatedAt: Date.now(),
  };
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function inferAspectHint(width?: number, height?: number, fallback: AiAspectRatio = '9:16'): AiAspectRatio {
  if (!width || !height || width <= 0 || height <= 0) return fallback;
  const ratio = width / height;
  if (ratio < 0.72) return '9:16';
  if (ratio < 0.92) return '4:5';
  if (ratio <= 1.15) return '1:1';
  return '16:9';
}

function extractMetaTagsFromHtml(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  const metaRegex = /<meta\s+([^>]{1,600})>/gi;
  let m: RegExpExecArray | null;
  while ((m = metaRegex.exec(html)) !== null) {
    const attrs = m[1];
    const propMatch = /(?:property|name)=["']([^"']+)["']/i.exec(attrs);
    const contentMatch = /content=["']([^"']*)["']/i.exec(attrs);
    if (propMatch && contentMatch) {
      const key = propMatch[1].toLowerCase().trim();
      const val = decodeHtmlEntities(contentMatch[1].trim());
      if (val && !out[key]) out[key] = val;
    }
  }
  const titleMatch = /<title[^>]*>([^<]{1,240})<\/title>/i.exec(html);
  if (titleMatch && !out['title']) {
    out['title'] = decodeHtmlEntities(titleMatch[1].trim());
  }
  return out;
}

async function fetchOembedMetadata(
  platform: VideoLinkPlatformId,
  canonicalUrl: string
): Promise<{ title?: string; author?: string; thumbnail?: string } | null> {
  let endpoint = '';
  if (platform === 'youtube') {
    endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
  } else if (platform === 'tiktok') {
    endpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`;
  } else if (platform === 'vimeo') {
    endpoint = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(canonicalUrl)}`;
  }
  if (!endpoint) return null;

  try {
    const { res } = await safePublicFetch(endpoint, { timeoutMs: 5500 });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    return {
      title: data.title ? String(data.title).trim() : undefined,
      author: data.author_name ? String(data.author_name).trim() : undefined,
      thumbnail: data.thumbnail_url ? String(data.thumbnail_url).trim() : undefined,
    };
  } catch {
    return null;
  }
}

async function sniffHtmlOpenGraph(url: string): Promise<Record<string, string>> {
  try {
    const { res } = await safePublicFetch(url, {
      timeoutMs: 5500,
      headers: {
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) return {};
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (!ctype.includes('text/html') && !ctype.includes('application/xhtml')) {
      return {};
    }
    const reader = res.body?.getReader();
    if (!reader) return {};
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < MAX_HTML_SNIFF_BYTES) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      chunks.push(value);
      total += value.length;
    }
    await reader.cancel().catch(() => {});
    const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    return extractMetaTagsFromHtml(html);
  } catch {
    return {};
  }
}

export async function inspectVideoLink(rawUrl: string): Promise<InspectedVideoLink> {
  const parsed = detectVideoPlatform(rawUrl);
  if (!parsed.valid) {
    throw new Error('Link video tidak valid. Pastikan diawali https:// atau http://.');
  }

  await assertSafePublicVideoUrl(parsed.canonicalUrl);
  const ytDlpBin = await resolveYtDlpCommand();
  const cacheKey = `${parsed.canonicalUrl}|${Boolean(ytDlpBin)}`;
  const cached = metadataCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const ytThumb =
    parsed.platform === 'youtube' && parsed.idHint
      ? `https://i.ytimg.com/vi/${parsed.idHint}/hqdefault.jpg`
      : '';

  if (parsed.isDirectMedia) {
    try {
      const { res, finalUrl } = await safePublicFetch(parsed.canonicalUrl, {
        method: 'HEAD',
        timeoutMs: 5500,
      });
      const ctype = (res.headers.get('content-type') || '').toLowerCase();
      if (res.ok && (ctype.startsWith('video/') || /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(finalUrl))) {
        const result: InspectedVideoLink = {
          id: parsed.idHint,
          url: parsed.rawUrl,
          canonicalUrl: finalUrl,
          platform: 'direct',
          platformLabel: 'Link Video Langsung',
          title: decodeURIComponent(path.basename(new URL(finalUrl).pathname) || 'Video Langsung'),
          channel: new URL(finalUrl).hostname.replace(/^www\./, ''),
          thumbnail: '',
          duration: 0,
          aspectRatioHint: '9:16',
          subtitlesAvailable: false,
          directMedia: true,
          directVideoUrl: finalUrl,
          canDownloadDirect: true,
          ytDlpReady: Boolean(ytDlpBin),
        };
        metadataCache.set(cacheKey, { expiresAt: Date.now() + METADATA_CACHE_TTL_MS, data: result });
        return result;
      }
    } catch {
      // fall through
    }
  }

  const cookiesPath = getYoutubeCookiesPathIfPresent();

  if (ytDlpBin) {
    try {
      const inspectArgs = [
        '--dump-single-json',
        '--no-playlist',
        '--no-warnings',
        '--skip-download',
        '--socket-timeout',
        '10',
        ...(cookiesPath ? ['--cookies', cookiesPath] : []),
        '--',
        parsed.canonicalUrl,
      ];
      const { stdout } = await execFileAsync(
        ytDlpBin,
        inspectArgs,
        { timeout: 16000, maxBuffer: 8 * 1024 * 1024 }
      );
      const info = JSON.parse(stdout) as {
        id?: string;
        title?: string;
        fulltitle?: string;
        uploader?: string;
        channel?: string;
        creator?: string;
        thumbnail?: string;
        duration?: number;
        width?: number;
        height?: number;
        subtitles?: Record<string, unknown>;
        automatic_captions?: Record<string, unknown>;
        heatmap?: Array<{ start_time?: unknown; end_time?: unknown; value?: unknown }>;
      };
      const w = Number(info.width) || undefined;
      const h = Number(info.height) || undefined;
      const subsCount =
        Object.keys(info.subtitles || {}).length +
        Object.keys(info.automatic_captions || {}).length;
      const heatmap: HeatmapPoint[] = [];
      if (Array.isArray(info.heatmap)) {
        for (const pt of info.heatmap) {
          const s = Number(pt?.start_time);
          const e = Number(pt?.end_time);
          const v = Number(pt?.value);
          if (Number.isFinite(s) && Number.isFinite(e) && e > s && Number.isFinite(v)) {
            heatmap.push({
              s: Math.round(s * 100) / 100,
              e: Math.round(e * 100) / 100,
              v: Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000,
            });
          }
        }
      }
      const result: InspectedVideoLink = {
        id: String(info.id || parsed.idHint || parsed.platform),
        url: parsed.rawUrl,
        canonicalUrl: parsed.canonicalUrl,
        platform: parsed.platform,
        platformLabel: parsed.platformLabel,
        title: String(info.title || info.fulltitle || `Video ${parsed.platformLabel}`).slice(0, 180),
        channel: String(info.channel || info.uploader || info.creator || parsed.platformLabel).slice(0, 80),
        thumbnail: String(info.thumbnail || ytThumb || ''),
        duration: Number.isFinite(Number(info.duration)) ? Number(info.duration) : 0,
        width: w,
        height: h,
        aspectRatioHint: inferAspectHint(w, h, parsed.suggestedAspect),
        subtitlesAvailable: subsCount > 0,
        directMedia: false,
        canDownloadDirect: true,
        ytDlpReady: true,
        ...(heatmap.length > 0 ? { heatmap } : {}),
      };
      metadataCache.set(cacheKey, { expiresAt: Date.now() + METADATA_CACHE_TTL_MS, data: result });
      return result;
    } catch {
      // Fallback to oEmbed / OpenGraph if yt-dlp dump fails on auth/rate limit
    }
  }

  const oembed = await fetchOembedMetadata(parsed.platform, parsed.canonicalUrl);
  const og = !oembed ? await sniffHtmlOpenGraph(parsed.canonicalUrl) : {};

  let directVideoUrl = '';
  const ogVideoCandidate = og['og:video:secure_url'] || og['og:video'] || '';
  if (ogVideoCandidate && /\.(mp4|webm|mov)(\?|$)/i.test(ogVideoCandidate)) {
    try {
      await assertSafePublicVideoUrl(ogVideoCandidate);
      directVideoUrl = ogVideoCandidate;
    } catch {
      directVideoUrl = '';
    }
  }

  const title =
    oembed?.title ||
    og['og:title'] ||
    og['twitter:title'] ||
    og['title'] ||
    `Video ${parsed.platformLabel}${parsed.idHint ? ` (${parsed.idHint})` : ''}`;

  const channel =
    oembed?.author ||
    og['og:site_name'] ||
    parsed.platformLabel;

  const thumbnail =
    oembed?.thumbnail ||
    og['og:image'] ||
    og['twitter:image'] ||
    ytThumb ||
    '';

  const result: InspectedVideoLink = {
    id: parsed.idHint || parsed.platform,
    url: parsed.rawUrl,
    canonicalUrl: parsed.canonicalUrl,
    platform: parsed.platform,
    platformLabel: parsed.platformLabel,
    title: title.slice(0, 180),
    channel: channel.slice(0, 80),
    thumbnail,
    duration: 0,
    aspectRatioHint: parsed.suggestedAspect,
    subtitlesAvailable: false,
    directMedia: Boolean(directVideoUrl),
    directVideoUrl: directVideoUrl || undefined,
    canDownloadDirect: Boolean(ytDlpBin) || Boolean(directVideoUrl) || !process.env.VERCEL,
    ytDlpReady: Boolean(ytDlpBin),
  };

  metadataCache.set(cacheKey, { expiresAt: Date.now() + METADATA_CACHE_TTL_MS, data: result });
  return result;
}

export function cleanupExpiredLinkFiles(): void {
  const now = Date.now();
  for (const [id, entry] of linkFiles.entries()) {
    if (now - entry.createdAt > FILE_CACHE_TTL_MS) {
      fs.promises.unlink(entry.path).catch(() => {});
      linkFiles.delete(id);
    }
  }
  for (const [key, fid] of cacheKeyToFileId.entries()) {
    if (!linkFiles.has(fid)) cacheKeyToFileId.delete(key);
  }
  for (const [jid, job] of activeJobs.entries()) {
    if (now - job.createdAt > FILE_CACHE_TTL_MS) {
      activeJobs.delete(jid);
    }
  }
}

export function getLinkFileEntry(fileId: string): CachedFileEntry | null {
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(fileId)) return null;
  const entry = linkFiles.get(fileId);
  if (!entry) return null;
  const resolved = path.resolve(entry.path);
  const basePrefix = path.resolve(linkDownloadDir) + path.sep;
  if (!resolved.startsWith(basePrefix) || !fs.existsSync(resolved)) {
    return null;
  }
  return entry;
}

function sanitizeStem(name: string): string {
  const clean = name
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|\r\n]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return clean || 'video-link';
}

function resolveFfprobeCommand(): string {
  const exeName = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe';
  const dirs = [
    resolveManagedBinDir(),
    process.env.PAIJO_EXE_DIR ? path.join(process.env.PAIJO_EXE_DIR, 'bin') : '',
    process.env.PAIJO_EXE_DIR || '',
    process.env.PAIJO_RESOURCES_DIR ? path.join(process.env.PAIJO_RESOURCES_DIR, 'bin') : '',
    process.env.PAIJO_APP_ROOT ? path.join(process.env.PAIJO_APP_ROOT, 'bin') : '',
  ].filter(Boolean);
  for (const d of dirs) {
    const candidate = path.join(d, exeName);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return 'ffprobe';
}

async function probeMediaDimensions(filePath: string): Promise<{ duration: number; width?: number; height?: number }> {
  try {
    const { stdout } = await execFileAsync(
      resolveFfprobeCommand(),
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height:format=duration',
        '-of',
        'json',
        filePath,
      ],
      { timeout: 6000 }
    );
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ width?: number; height?: number }>;
      format?: { duration?: string | number };
    };
    const st = parsed.streams?.[0];
    const dur = Number(parsed.format?.duration);
    return {
      duration: Number.isFinite(dur) ? dur : 0,
      width: Number(st?.width) || undefined,
      height: Number(st?.height) || undefined,
    };
  } catch {
    return { duration: 0 };
  }
}

async function downloadDirectStream(
  targetUrl: string,
  outPath: string,
  job: InternalLinkJob
): Promise<void> {
  await downloadFastToFile({
    url: targetUrl,
    destPath: outPath,
    signal: job.abortCtrl.signal,
    maxBytes: MAX_LINK_FILE_BYTES,
    maxConnections: 8,
    validateUrl: (u) => assertSafePublicVideoUrl(u),
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    },
    onProgress: (prog) => {
      const speedText = formatSpeedText(prog.speedBytesPerSec);
      const etaText = formatEtaText(prog.etaSeconds);
      job.progressPct =
        prog.totalBytes > 0
          ? Math.min(92, Math.max(8, Math.round((prog.receivedBytes / prog.totalBytes) * 92)))
          : 45;
      job.speedText = speedText || undefined;
      job.etaText = etaText || undefined;
      job.stageLabel = `Mengunduh stream langsung (${(prog.receivedBytes / (1024 * 1024)).toFixed(1)} MB${speedText ? ` · ${speedText}` : ''})…`;
      job.updatedAt = Date.now();
    },
  });
}

export async function startLinkImportJob(opts: {
  url: string;
  quality?: string;
  fetchSubtitles?: boolean;
}): Promise<LinkImportJobState> {
  cleanupExpiredLinkFiles();
  const parsed = detectVideoPlatform(opts.url);
  if (!parsed.valid) {
    throw new Error('Link video tidak valid. Gunakan link YouTube, TikTok, Instagram, Facebook, X, atau link video publik.');
  }

  await assertSafePublicVideoUrl(parsed.canonicalUrl);
  const quality = opts.quality === '1080' ? '1080' : opts.quality === '360' ? '360' : '720';
  const cacheKey = `${parsed.canonicalUrl}|${quality}`;
  const cachedFileId = cacheKeyToFileId.get(cacheKey);
  if (cachedFileId) {
    const cached = getLinkFileEntry(cachedFileId);
    if (cached) {
      const jobId = crypto.randomUUID();
      const job: InternalLinkJob = {
        jobId,
        status: 'done',
        progressPct: 100,
        stageLabel: 'Video dimuat cepat dari cache sesi',
        platform: parsed.platform,
        platformLabel: parsed.platformLabel,
        result: { ...cached.result, fromCache: true },
        updatedAt: Date.now(),
        createdAt: Date.now(),
        abortCtrl: new AbortController(),
      };
      activeJobs.set(jobId, job);
      return getLinkImportJob(jobId)!;
    }
  }

  const jobId = crypto.randomUUID();
  const job: InternalLinkJob = {
    jobId,
    status: 'queued',
    progressPct: 4,
    stageLabel: `Menyiapkan unduhan ${parsed.platformLabel}…`,
    platform: parsed.platform,
    platformLabel: parsed.platformLabel,
    updatedAt: Date.now(),
    createdAt: Date.now(),
    abortCtrl: new AbortController(),
  };
  activeJobs.set(jobId, job);

  void (async () => {
    const fileId = `${parsed.platform}-${crypto.randomUUID().slice(0, 12)}`;
    const jobWorkDir = path.join(linkDownloadDir, fileId);

    try {
      await fs.promises.mkdir(jobWorkDir, { recursive: true });
      job.status = 'fetching_info';
      job.progressPct = 8;
      job.stageLabel = `Memeriksa stream ${parsed.platformLabel}…`;
      job.updatedAt = Date.now();

      const info = await inspectVideoLink(parsed.canonicalUrl);
      if (job.abortCtrl.signal.aborted) throw new Error('Unduhan dibatalkan.');

      if (info.directMedia && info.directVideoUrl) {
        job.status = 'downloading';
        job.progressPct = 12;
        job.stageLabel = 'Mengunduh file video langsung…';
        const outFilename = `${sanitizeStem(info.title)}.mp4`;
        const outPath = path.join(linkDownloadDir, `${fileId}.mp4`);
        await downloadDirectStream(info.directVideoUrl, outPath, job);
        const stat = await fs.promises.stat(outPath);
        const probed = await probeMediaDimensions(outPath);
        const result: LinkImportResult = {
          fileId,
          fileUrl: `/api/links/file/${fileId}`,
          filename: outFilename,
          sizeBytes: stat.size,
          title: info.title,
          channel: info.channel,
          platform: info.platform,
          platformLabel: info.platformLabel,
          duration: probed.duration || info.duration,
          width: probed.width || info.width,
          height: probed.height || info.height,
          aspectRatioHint: inferAspectHint(probed.width || info.width, probed.height || info.height, info.aspectRatioHint),
        };
        linkFiles.set(fileId, {
          fileId,
          path: outPath,
          filename: outFilename,
          sizeBytes: stat.size,
          result,
          createdAt: Date.now(),
        });
        cacheKeyToFileId.set(cacheKey, fileId);
        fs.promises.rm(jobWorkDir, { recursive: true, force: true }).catch(() => {});
        job.status = 'done';
        job.progressPct = 100;
        job.stageLabel = 'Video siap dimuat ke Studio';
        job.result = result;
        job.updatedAt = Date.now();
        return;
      }

      let ytDlpBin = await resolveYtDlpCommand();
      if (!ytDlpBin) {
        if (process.env.VERCEL) {
          throw new Error(
            'Unduhan langsung dari platform eksternal tidak didukung di runtime serverless read-only. Unggah file video lokal atau gunakan Paijo Clip Desktop.'
          );
        }
        job.status = 'installing_engine';
        job.stageLabel = 'Memasang engine link (yt-dlp) otomatis…';
        job.progressPct = 10;
        job.updatedAt = Date.now();
        ytDlpBin = await ensureYtDlpAvailable((pct) => {
          job.progressPct = Math.max(10, Math.min(28, 10 + Math.round(pct * 0.18)));
          job.stageLabel = `Memasang engine link (yt-dlp) · ${pct}%`;
          job.updatedAt = Date.now();
        });
        if (!ytDlpBin) {
          throw new Error(
            'Gagal memasang engine yt-dlp secara otomatis. Periksa koneksi internet server atau unggah video lokal (.mp4).'
          );
        }
      }

      if (job.abortCtrl.signal.aborted) throw new Error('Unduhan dibatalkan.');

      const binaries = await probeSystemAiBinaries();
      const outTemplate = path.join(jobWorkDir, 'media.%(ext)s');
      const args: string[] = [
        '-f',
        `bv*[vcodec^=avc1][height<=${quality}]+ba[acodec^=mp4a]/b[ext=mp4][height<=${quality}]/bv*[height<=${quality}]+ba/b[height<=${quality}]/b`,
        '--merge-output-format',
        'mp4',
        '--concurrent-fragments',
        '8',
        '--http-chunk-size',
        '10M',
        '--buffer-size',
        '64K',
        '--no-playlist',
        '--max-filesize',
        '500M',
        '--socket-timeout',
        '15',
        '--retries',
        '3',
        '--fragment-retries',
        '3',
        '--no-warnings',
        '--newline',
      ];

      if (binaries.ffmpeg.available && binaries.ffmpeg.command) {
        args.push('--ffmpeg-location', path.dirname(binaries.ffmpeg.command));
      }

      const activeCookies = getYoutubeCookiesPathIfPresent();
      if (activeCookies) {
        args.push('--cookies', activeCookies);
      }

      if (opts.fetchSubtitles !== false && parsed.platform === 'youtube') {
        args.push(
          '--write-subs',
          '--write-auto-subs',
          '--sub-langs',
          'id,en,en-US,id-ID',
          '--sub-format',
          'vtt/srt'
        );
      }

      args.push('-o', outTemplate, '--', parsed.canonicalUrl);

      job.status = 'downloading';
      job.progressPct = 30;
      job.stageLabel = `Mengunduh video ${parsed.platformLabel} (${quality}p)…`;
      job.updatedAt = Date.now();

      await new Promise<void>((resolve, reject) => {
        const child = spawn(ytDlpBin!, args, { shell: false });
        job.child = child;
        let stderrTail = '';
        let stdoutBuf = '';

        const timeout = setTimeout(() => {
          child.kill('SIGKILL');
          reject(new Error('Waktu unduhan habis (lebih dari 5 menit).'));
        }, 300000);

        const onAbort = () => {
          clearTimeout(timeout);
          child.kill('SIGTERM');
          reject(new Error('Unduhan dibatalkan oleh pengguna.'));
        };
        if (job.abortCtrl.signal.aborted) {
          onAbort();
          return;
        }
        job.abortCtrl.signal.addEventListener('abort', onAbort, { once: true });

        const parseLine = (line: string) => {
          const dlMatch =
            /\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+[^\s]+)?(?:\s+at\s+([^\s]+))?(?:\s+ETA\s+([^\s]+))?/i.exec(
              line
            );
          if (dlMatch) {
            const pct = Math.max(0, Math.min(100, parseFloat(dlMatch[1]) || 0));
            job.progressPct = Math.min(93, Math.max(30, Math.round(30 + pct * 0.62)));
            job.speedText = dlMatch[2] && dlMatch[2] !== 'Unknown' ? dlMatch[2] : undefined;
            job.etaText = dlMatch[3] && dlMatch[3] !== 'Unknown' ? dlMatch[3] : undefined;
            job.stageLabel = `Mengunduh ${parsed.platformLabel} · ${Math.round(pct)}%${
              job.speedText ? ` · ${job.speedText}` : ''
            }`;
            job.updatedAt = Date.now();
            return;
          }
          if (/\[Merger\]|\[VideoRemuxer\]|Merging formats/i.test(line)) {
            job.status = 'processing';
            job.progressPct = 95;
            job.stageLabel = 'Menggabungkan audio & video ke MP4…';
            job.updatedAt = Date.now();
          }
        };

        child.stdout?.on('data', (chunk: Buffer) => {
          stdoutBuf += chunk.toString('utf8');
          const lines = stdoutBuf.split(/\r?\n/);
          stdoutBuf = lines.pop() || '';
          for (const ln of lines) parseLine(ln);
        });

        child.stderr?.on('data', (chunk: Buffer) => {
          stderrTail = (stderrTail + chunk.toString('utf8')).slice(-1500);
        });

        child.on('error', (err) => {
          clearTimeout(timeout);
          job.abortCtrl.signal.removeEventListener('abort', onAbort);
          reject(err);
        });

        child.on('close', (code) => {
          clearTimeout(timeout);
          job.abortCtrl.signal.removeEventListener('abort', onAbort);
          if (code === 0) {
            resolve();
          } else {
            const cleanedErr = stderrTail
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter((l) => /ERROR:/i.test(l))
              .pop();
            reject(
              new Error(
                cleanedErr
                  ? cleanedErr.replace(/^ERROR:\s*/i, '')
                  : `yt-dlp keluar dengan kode ${code}. Video mungkin privat atau butuh login.`
              )
            );
          }
        });
      });

      const workFiles = await fs.promises.readdir(jobWorkDir);
      const videoFile = workFiles.find((f) => /\.(mp4|webm|mkv|mov)$/i.test(f));
      if (!videoFile) {
        throw new Error('File video hasil unduhan tidak ditemukan.');
      }

      const subFile = workFiles.find((f) => /\.(vtt|srt)$/i.test(f));
      let subtitleText: string | undefined;
      let subtitleLabel: string | undefined;
      if (subFile) {
        try {
          const rawSub = await fs.promises.readFile(path.join(jobWorkDir, subFile), 'utf8');
          if (rawSub.trim().length > 16) {
            subtitleText = rawSub;
            subtitleLabel = `Subtitle ${info.platformLabel}`;
          }
        } catch {
          // non-fatal
        }
      }

      const ext = path.extname(videoFile) || '.mp4';
      const finalPath = path.join(linkDownloadDir, `${fileId}${ext}`);
      await fs.promises.rename(path.join(jobWorkDir, videoFile), finalPath);
      fs.promises.rm(jobWorkDir, { recursive: true, force: true }).catch(() => {});

      const stat = await fs.promises.stat(finalPath);
      const probed = await probeMediaDimensions(finalPath);
      const outFilename = `${sanitizeStem(info.title)}${ext}`;

      const result: LinkImportResult = {
        fileId,
        fileUrl: `/api/links/file/${fileId}`,
        filename: outFilename,
        sizeBytes: stat.size,
        title: info.title,
        channel: info.channel,
        platform: info.platform,
        platformLabel: info.platformLabel,
        duration: probed.duration || info.duration,
        width: probed.width || info.width,
        height: probed.height || info.height,
        aspectRatioHint: inferAspectHint(
          probed.width || info.width,
          probed.height || info.height,
          info.aspectRatioHint
        ),
        subtitleText,
        subtitleLabel,
        ...(info.heatmap && info.heatmap.length > 0 ? { heatmap: info.heatmap } : {}),
      };

      linkFiles.set(fileId, {
        fileId,
        path: finalPath,
        filename: outFilename,
        sizeBytes: stat.size,
        result,
        createdAt: Date.now(),
      });
      cacheKeyToFileId.set(cacheKey, fileId);

      job.status = 'done';
      job.progressPct = 100;
      job.stageLabel = 'Video siap dimuat ke Studio';
      job.result = result;
      job.updatedAt = Date.now();
    } catch (err) {
      fs.promises.rm(jobWorkDir, { recursive: true, force: true }).catch(() => {});
      if (job.abortCtrl.signal.aborted) {
        job.status = 'cancelled';
        job.stageLabel = 'Unduhan dibatalkan';
      } else {
        job.status = 'error';
        job.error = err instanceof Error ? err.message : String(err);
        job.stageLabel = 'Gagal mengunduh link';
      }
      job.updatedAt = Date.now();
    } finally {
      job.child = undefined;
    }
  })();

  return getLinkImportJob(jobId)!;
}

export function getLinkImportJob(jobId: string): LinkImportJobState | null {
  const job = activeJobs.get(jobId);
  if (!job) return null;
  return {
    jobId: job.jobId,
    status: job.status,
    progressPct: job.progressPct,
    stageLabel: job.stageLabel,
    speedText: job.speedText,
    etaText: job.etaText,
    platform: job.platform,
    platformLabel: job.platformLabel,
    result: job.result,
    error: job.error,
    updatedAt: job.updatedAt,
  };
}

export function cancelLinkImportJob(jobId: string): boolean {
  const job = activeJobs.get(jobId);
  if (!job) return false;
  job.abortCtrl.abort();
  job.child?.kill('SIGTERM');
  job.status = 'cancelled';
  job.stageLabel = 'Unduhan dibatalkan';
  job.updatedAt = Date.now();
  return true;
}
