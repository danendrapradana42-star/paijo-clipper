import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import {
  getTierAddonProfile,
  LOCAL_AI_TIER_CATALOG,
  type LocalAiTierId,
  type TierAddonProfile,
} from './desktopHardware';
import { getDesktopResourcePolicy } from './desktopVault';
import {
  downloadFastWithFallback,
  formatSpeedText,
} from './fastDownload';
import { getFfmpegDownloadUrls } from './ffmpegPipeline';
import {
  findExactWhisperCppModelPath,
  listInstalledWhisperCppModels,
  probeLocalAiEngines,
  probeSystemAiBinaries,
} from './localAi';
import {
  findExactGgufModelPath,
  getEmbeddedLlmStatus,
  getGgufSpecForTier,
  installEmbeddedLlamaEngine,
  resolveLlamaServerCandidateUrls,
  resolveLlamaServerCommand,
} from './localLlmRuntime';
import {
  cancelYtDlpInAppDownload,
  getYtDlpDownloadState,
  resolveYtDlpCommand,
  startYtDlpInAppDownload,
} from './videoLinks';

const execFileAsync = promisify(execFile);

export type DesktopAddonId =
  | 'ffmpeg'
  | 'ytdlp'
  | 'whisper_cli'
  | 'whisper_model'
  | 'ollama_model';

export interface DesktopAddonItemStatus {
  id: DesktopAddonId;
  name: string;
  description: string;
  sizeLabel: string;
  installed: boolean;
  supportedAutoInstall: boolean;
  commandOrPath?: string;
  version?: string;
  note?: string;
  tierBadge?: string;
  targetArtifact?: string;
}

export interface DesktopAddonsBundleJobState {
  stage: 'idle' | 'installing' | 'done' | 'error' | 'cancelled';
  tierId?: LocalAiTierId;
  overallPct: number;
  currentAddonId?: DesktopAddonId;
  currentAddonLabel?: string;
  currentPct: number;
  receivedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  speedText?: string;
  completedIds: DesktopAddonId[];
  failedItems: Array<{ id: DesktopAddonId; name: string; error: string }>;
  error?: string;
  updatedAt: number;
}

export interface DesktopAddonsReport {
  platform: string;
  serverless: boolean;
  binDir: string;
  activeTierId: LocalAiTierId;
  activeTierLabel: 'Instant' | 'Tiny' | 'Balanced' | 'Performance';
  activeTierName: string;
  tierAddonSummary: string;
  addonProfile: TierAddonProfile;
  installedWhisperModels: string[];
  ollamaAvailable: boolean;
  ollamaModels: string[];
  items: DesktopAddonItemStatus[];
  installedCount: number;
  totalCount: number;
  allReady: boolean;
  missingIds: DesktopAddonId[];
  job: DesktopAddonsBundleJobState;
}

const WHISPER_PINNED_FALLBACK_TAGS = ['b5907', 'b5454', 'b5130', 'v1.9.2'] as const;

let whisperReleaseAssetsCache: {
  expiresAt: number;
  releases: Array<{ tag: string; assets: Array<{ name: string; url: string }> }>;
} | null = null;

function getWhisperCliAssetNames(): string[] {
  if (process.platform === 'win32') {
    if (process.arch === 'arm64') return ['whisper-bin-win-cpu-arm64.zip'];
    if (process.arch === 'ia32') return ['whisper-bin-Win32.zip', 'whisper-blas-bin-Win32.zip'];
    return ['whisper-bin-x64.zip', 'whisper-blas-bin-x64.zip'];
  }
  if (process.platform === 'linux') {
    return process.arch === 'arm64'
      ? ['whisper-bin-ubuntu-arm64.tar.gz']
      : ['whisper-bin-ubuntu-x64.tar.gz'];
  }
  return [];
}

async function fetchRecentWhisperReleases(): Promise<
  Array<{ tag: string; assets: Array<{ name: string; url: string }> }>
> {
  if (whisperReleaseAssetsCache && whisperReleaseAssetsCache.expiresAt > Date.now()) {
    return whisperReleaseAssetsCache.releases;
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    try {
      const res = await fetch('https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=12', {
        headers: { 'User-Agent': 'PaijoClip-AddonBundle-Installer' },
        signal: ctrl.signal,
      });
      if (!res.ok) return whisperReleaseAssetsCache?.releases || [];
      const raw = (await res.json()) as Array<{
        tag_name?: string;
        draft?: boolean;
        prerelease?: boolean;
        assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
      }>;
      const releases = (Array.isArray(raw) ? raw : [])
        .filter((r) => !r.draft && Array.isArray(r.assets) && r.assets.length > 0)
        .map((r) => ({
          tag: String(r.tag_name || ''),
          assets: (r.assets || [])
            .filter((a) => a.name && a.browser_download_url && (a.size || 0) > 200_000)
            .map((a) => ({
              name: String(a.name),
              url: String(a.browser_download_url),
            })),
        }))
        .filter((r) => r.assets.length > 0);
      whisperReleaseAssetsCache = {
        expiresAt: Date.now() + 30 * 60 * 1000,
        releases,
      };
      return releases;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return whisperReleaseAssetsCache?.releases || [];
  }
}

export async function resolveWhisperCliCandidateUrls(): Promise<string[]> {
  const assetNames = getWhisperCliAssetNames();
  if (assetNames.length === 0) return [];

  const urls: string[] = [];
  const releases = await fetchRecentWhisperReleases();
  for (const assetName of assetNames) {
    for (const rel of releases) {
      const match = rel.assets.find((a) => a.name === assetName);
      if (match?.url) urls.push(match.url);
    }
  }
  // Always append verified pinned releases (note: v1.9.x source tags lack binary assets; bNNNN builds hold them)
  for (const tag of WHISPER_PINNED_FALLBACK_TAGS) {
    for (const assetName of assetNames) {
      urls.push(`https://github.com/ggml-org/whisper.cpp/releases/download/${tag}/${assetName}`);
    }
  }
  return Array.from(new Set(urls));
}

const WHISPER_MODEL_SPECS: Record<
  TierAddonProfile['whisperModelFile'],
  { urls: string[]; minBytes: number; label: string }
> = {
  'ggml-tiny.bin': {
    urls: [
      'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
      'https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
    ],
    minBytes: 65_000_000,
    label: 'Tiny Multibahasa',
  },
  'ggml-base.bin': {
    urls: [
      'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin',
      'https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-base.bin',
    ],
    minBytes: 125_000_000,
    label: 'Base Ringan Akurat',
  },
  'ggml-small.bin': {
    urls: [
      'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin',
      'https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-small.bin',
    ],
    minBytes: 420_000_000,
    label: 'Small Seimbang Pro',
  },
  'ggml-medium.bin': {
    urls: [
      'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin',
      'https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin',
    ],
    minBytes: 1_300_000_000,
    label: 'Medium Studio Presisi',
  },
};

let bundleJobState: DesktopAddonsBundleJobState = {
  stage: 'idle',
  overallPct: 0,
  currentPct: 0,
  receivedBytes: 0,
  totalBytes: 0,
  completedIds: [],
  failedItems: [],
  updatedAt: Date.now(),
};
let bundleAbortCtrl: AbortController | null = null;

export function resolveManagedBinDir(): string {
  const base =
    process.env.PAIJO_USER_DATA ||
    process.env.PAIJO_EXE_DIR ||
    process.env.PAIJO_APP_ROOT ||
    process.cwd();
  return path.join(base, 'bin');
}

const TRUSTED_ADDON_HOST_SUFFIXES = [
  'github.com',
  'githubusercontent.com',
  'gyan.dev',
  'huggingface.co',
  'hf.co',
  'hf-mirror.com',
  'cloudflarestorage.com',
  'r2.cloudflarestorage.com',
];

function assertOfficialHttpsUrl(rawUrl: string): void {
  const u = new URL(rawUrl);
  if (u.protocol !== 'https:') {
    throw new Error('Sumber paket addon harus menggunakan HTTPS resmi.');
  }
  const host = u.hostname.toLowerCase();
  const allowed = TRUSTED_ADDON_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  if (!allowed) {
    throw new Error(`Host unduhan addon tidak diizinkan: ${host}`);
  }
}

function isOllamaModelInstalledForTier(tierId: LocalAiTierId, installedModels: string[]): string | null {
  if (tierId === 'tier_instant_builtin') return 'paijo-story-builtin';
  if (!installedModels.length) return null;
  const spec = LOCAL_AI_TIER_CATALOG.find((t) => t.id === tierId);
  const candidates = spec ? [spec.addonProfile.llmAddonModel, ...spec.exampleModels] : [];
  const lowerList = installedModels.map((m) => ({ raw: m, low: m.toLowerCase() }));
  for (const target of candidates) {
    const clean = target.toLowerCase();
    const exact = lowerList.find((m) => m.low === clean);
    if (exact) return exact.raw;
    const [family, tagPart] = clean.split(':');
    const sizeHint = (tagPart || '').replace(/-.*/, '');
    const match = lowerList.find(
      (m) => m.low.includes(family) && (!sizeHint || m.low.includes(sizeHint))
    );
    if (match) return match.raw;
  }
  return null;
}

async function downloadZipToBufferFast(
  urls: string | string[],
  minBytes: number,
  maxConnections: number,
  signal: AbortSignal,
  onProgress: (receivedBytes: number, totalBytes: number, pct: number, speedBps: number) => void
): Promise<Buffer> {
  const urlList = Array.isArray(urls) ? urls : [urls];
  urlList.forEach(assertOfficialHttpsUrl);
  const tmpZip = path.join(os.tmpdir(), `paijo-addon-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.zip`);
  try {
    await downloadFastWithFallback(urlList, {
      destPath: tmpZip,
      signal,
      headers: { 'User-Agent': 'PaijoClip-AddonBundle-Installer' },
      minBytes,
      maxConnections,
      validateUrl: (u) => assertOfficialHttpsUrl(u),
      onProgress: (prog) => {
        onProgress(
          prog.receivedBytes,
          prog.totalBytes,
          Math.min(92, prog.pct),
          prog.speedBytesPerSec
        );
      },
    });
    return await fs.promises.readFile(tmpZip);
  } finally {
    await fs.promises.rm(tmpZip, { force: true }).catch(() => {});
  }
}

async function downloadToFileWithProgress(
  urls: string | string[],
  destPath: string,
  minBytes: number,
  maxConnections: number,
  signal: AbortSignal,
  onProgress: (receivedBytes: number, totalBytes: number, pct: number, speedBps: number) => void
): Promise<void> {
  const urlList = Array.isArray(urls) ? urls : [urls];
  urlList.forEach(assertOfficialHttpsUrl);
  await downloadFastWithFallback(urlList, {
    destPath,
    signal,
    headers: { 'User-Agent': 'PaijoClip-AddonBundle-Installer' },
    minBytes,
    maxConnections,
    validateUrl: (u) => assertOfficialHttpsUrl(u),
    onProgress: (prog) => {
      onProgress(
        prog.receivedBytes,
        prog.totalBytes,
        Math.min(98, prog.pct),
        prog.speedBytesPerSec
      );
    },
  });
}

export async function getDesktopAddonsReport(opts?: {
  refresh?: boolean;
  ffmpegPath?: string;
  whisperPath?: string;
  tierId?: LocalAiTierId;
}): Promise<DesktopAddonsReport> {
  const serverless = Boolean(process.env.VERCEL);
  const binDir = resolveManagedBinDir();
  const savedPolicy = getDesktopResourcePolicy();
  const activeTierId = opts?.tierId || savedPolicy.selectedTierId;
  const tierSpec =
    LOCAL_AI_TIER_CATALOG.find((t) => t.id === activeTierId) || LOCAL_AI_TIER_CATALOG[2];
  const addonProfile = getTierAddonProfile(activeTierId);

  const [engines, ytDlpCmd] = await Promise.all([
    probeLocalAiEngines(undefined, {
      forceRefresh: Boolean(opts?.refresh),
      ffmpegPath: opts?.ffmpegPath,
      whisperPath: opts?.whisperPath,
    }),
    resolveYtDlpCommand(Boolean(opts?.refresh)),
  ]);
  const binaries = engines.binaries;
  const installedWhisperModels = listInstalledWhisperCppModels();
  const exactModelPath = findExactWhisperCppModelPath(addonProfile.whisperModelFile);
  const whisperSpec = WHISPER_MODEL_SPECS[addonProfile.whisperModelFile];

  const matchedOllamaModel = isOllamaModelInstalledForTier(activeTierId, engines.ollama.models);
  const ollamaReady = engines.ollama.available;
  const embeddedLlm = getEmbeddedLlmStatus();
  const tierGgufSpec = getGgufSpecForTier(activeTierId);
  const exactGgufPath = tierGgufSpec ? findExactGgufModelPath(tierGgufSpec.fileName) : null;
  const standaloneLlmReady = Boolean(embeddedLlm.enginePath && exactGgufPath);

  const isWin = process.platform === 'win32';
  const isLinux = process.platform === 'linux';

  const items: DesktopAddonItemStatus[] = [
    {
      id: 'ffmpeg',
      name: 'FFmpeg + FFprobe (Render Sesuai Tier)',
      description: `Render video akselerasi GPU/CPU dengan preset ${addonProfile.ffmpegX264Preset.toUpperCase()} (CRF ${addonProfile.ffmpegCrf}, audio ${addonProfile.ffmpegAudioBitrate}).`,
      sizeLabel: isWin ? '~85 MB' : 'Paket OS',
      installed: Boolean(binaries.ffmpeg.available),
      supportedAutoInstall: !serverless && isWin,
      commandOrPath: binaries.ffmpeg.command,
      version: binaries.ffmpeg.version,
      tierBadge: addonProfile.ffmpegProfileLabel,
      note:
        !binaries.ffmpeg.available && !isWin
          ? 'Pasang lewat manajer paket OS (apt install ffmpeg / brew install ffmpeg).'
          : undefined,
    },
    {
      id: 'ytdlp',
      name: 'Engine Link Video (yt-dlp)',
      description: `Impor YouTube, TikTok, Instagram Reels, Facebook, X, Vimeo dengan target kualitas ${addonProfile.linkQualityLabel}.`,
      sizeLabel: '~18 MB',
      installed: Boolean(ytDlpCmd),
      supportedAutoInstall: !serverless,
      commandOrPath: ytDlpCmd || undefined,
      tierBadge: addonProfile.linkQualityLabel,
    },
    {
      id: 'whisper_cli',
      name: 'Whisper Lokal CLI (Subtitle Offline)',
      description: `Mesin transkripsi ucapan-ke-teks offline dengan decoding Beam ${addonProfile.whisperBeamSize} & batas thread aman.`,
      sizeLabel: isWin || isLinux ? '~12 MB' : 'Paket OS',
      installed: Boolean(binaries.whisper.available),
      supportedAutoInstall: !serverless && (isWin || isLinux),
      commandOrPath: binaries.whisper.command,
      version: binaries.whisper.version,
      tierBadge: `Beam ${addonProfile.whisperBeamSize} · Best-Of ${addonProfile.whisperBestOf}`,
      note:
        !binaries.whisper.available && !isWin && !isLinux
          ? 'Pasang via Homebrew: brew install whisper-cpp'
          : undefined,
    },
    {
      id: 'whisper_model',
      name: `Model Whisper ${tierSpec.shortTierLabel} (${addonProfile.whisperModelFile})`,
      description: addonProfile.whisperDesc,
      sizeLabel: addonProfile.whisperModelSizeLabel,
      installed: Boolean(exactModelPath),
      supportedAutoInstall: !serverless,
      commandOrPath: exactModelPath || undefined,
      version: exactModelPath ? addonProfile.whisperModelFile : undefined,
      tierBadge: `${whisperSpec.label} · ~${addonProfile.whisperRamGb} GB RAM`,
      targetArtifact: addonProfile.whisperModelFile,
      note:
        !exactModelPath && installedWhisperModels.length > 0
          ? `Model lain sudah ada (${installedWhisperModels.join(', ')}). Pasang ${addonProfile.whisperModelFile} untuk optimasi penuh tier ${tierSpec.shortTierLabel}.`
          : undefined,
    },
    {
      id: 'ollama_model',
      name:
        activeTierId === 'tier_instant_builtin'
          ? 'Model Naskah AI Bawaan CPU'
          : `Model LLM ${tierSpec.shortTierLabel} (${addonProfile.llmAddonModel} · Mandiri)`,
      description:
        activeTierId === 'tier_instant_builtin'
          ? 'Mesin naskah bawaan berjalan langsung di CPU tanpa unduhan model eksternal.'
          : `Model LLM lokal mandiri (~${tierSpec.estimatedRamGb} GB RAM) dengan mesin llama.cpp bawaan untuk naskah dokumenter & analisis highlight tier ${tierSpec.shortTierLabel}, tanpa perlu aplikasi lain.`,
      sizeLabel: addonProfile.llmAddonSizeLabel,
      installed:
        activeTierId === 'tier_instant_builtin'
          ? true
          : Boolean(standaloneLlmReady || matchedOllamaModel),
      supportedAutoInstall: !serverless && activeTierId !== 'tier_instant_builtin',
      commandOrPath: exactGgufPath || matchedOllamaModel || undefined,
      version: standaloneLlmReady ? addonProfile.llmAddonModel : matchedOllamaModel || undefined,
      tierBadge:
        activeTierId === 'tier_instant_builtin'
          ? 'Built-in CPU'
          : `Konteks ${tierSpec.baseNumCtx} · ~${tierSpec.estimatedRamGb} GB RAM · Tanpa Aplikasi Lain`,
      targetArtifact: addonProfile.llmAddonModel,
      note:
        activeTierId !== 'tier_instant_builtin' && !standaloneLlmReady && !matchedOllamaModel
          ? 'Dipasang mandiri langsung ke folder aplikasi beserta mesin LLM bawaan (tanpa perlu instal Ollama).'
          : undefined,
    },
  ];

  const installedCount = items.filter((i) => i.installed).length;
  const missingIds = items.filter((i) => !i.installed).map((i) => i.id);

  return {
    platform: process.platform,
    serverless,
    binDir,
    activeTierId,
    activeTierLabel: tierSpec.shortTierLabel,
    activeTierName: tierSpec.name,
    tierAddonSummary: addonProfile.addonSummary,
    addonProfile,
    installedWhisperModels,
    ollamaAvailable: ollamaReady,
    ollamaModels: engines.ollama.models,
    items,
    installedCount,
    totalCount: items.length,
    allReady: missingIds.length === 0,
    missingIds,
    job: { ...bundleJobState },
  };
}

export interface AddonMirrorSourceSpec {
  id: 'ffmpeg' | 'ytdlp' | 'whisper_cli' | 'whisper_model' | 'llm_engine' | 'gguf_model';
  targetArtifact: string;
  urls: string[];
  minBytes: number;
  notes?: string;
}

export interface DesktopAddonsMirrorRegistry {
  resolvedAt: number;
  platform: string;
  arch: string;
  tierId: LocalAiTierId;
  whisperPinnedTags: string[];
  sources: AddonMirrorSourceSpec[];
}

export async function getDesktopAddonsMirrorRegistry(opts?: {
  tierId?: LocalAiTierId;
}): Promise<DesktopAddonsMirrorRegistry> {
  const savedPolicy = getDesktopResourcePolicy();
  const activeTierId = opts?.tierId || savedPolicy.selectedTierId;
  const addonProfile = getTierAddonProfile(activeTierId);
  const whisperModelSpec = WHISPER_MODEL_SPECS[addonProfile.whisperModelFile];
  const ggufSpec = getGgufSpecForTier(activeTierId);

  const [whisperUrls, llamaUrls] = await Promise.all([
    resolveWhisperCliCandidateUrls(),
    resolveLlamaServerCandidateUrls(),
  ]);

  const ytAsset =
    process.platform === 'win32'
      ? process.arch === 'arm64'
        ? 'yt-dlp_arm64.exe'
        : 'yt-dlp.exe'
      : process.platform === 'darwin'
        ? 'yt-dlp_macos'
        : process.arch === 'arm64'
          ? 'yt-dlp_linux_aarch64'
          : 'yt-dlp_linux';

  const sources: AddonMirrorSourceSpec[] = [
    {
      id: 'whisper_cli',
      targetArtifact: getWhisperCliAssetNames()[0] || 'whisper-cli',
      urls: whisperUrls,
      minBytes: 500_000,
      notes: 'Mengabaikan tag v1.9.3–v1.9.6 yang kosong asset; fallback otomatis ke build tag terverifikasi.',
    },
    {
      id: 'ffmpeg',
      targetArtifact: process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg',
      urls: getFfmpegDownloadUrls(),
      minBytes: 15_000_000,
    },
    {
      id: 'ytdlp',
      targetArtifact: ytAsset,
      urls: [`https://github.com/yt-dlp/yt-dlp/releases/latest/download/${ytAsset}`],
      minBytes: 2_000_000,
    },
    {
      id: 'whisper_model',
      targetArtifact: addonProfile.whisperModelFile,
      urls: [...whisperModelSpec.urls],
      minBytes: whisperModelSpec.minBytes,
    },
    {
      id: 'llm_engine',
      targetArtifact: process.platform === 'win32' ? 'llama-server.exe' : 'llama-server',
      urls: llamaUrls,
      minBytes: 2_000_000,
    },
  ];

  if (ggufSpec) {
    sources.push({
      id: 'gguf_model',
      targetArtifact: ggufSpec.fileName,
      urls: [...ggufSpec.urls],
      minBytes: ggufSpec.minBytes,
    });
  }

  return {
    resolvedAt: Date.now(),
    platform: process.platform,
    arch: process.arch,
    tierId: activeTierId,
    whisperPinnedTags: [...WHISPER_PINNED_FALLBACK_TAGS],
    sources,
  };
}

export function getDesktopAddonsJobState(): DesktopAddonsBundleJobState {
  return { ...bundleJobState };
}

export function cancelDesktopAddonsBundleInstall(): DesktopAddonsBundleJobState {
  bundleAbortCtrl?.abort();
  bundleAbortCtrl = null;
  cancelYtDlpInAppDownload();
  bundleJobState = {
    ...bundleJobState,
    stage: 'cancelled',
    error: undefined,
    updatedAt: Date.now(),
  };
  return getDesktopAddonsJobState();
}

async function installSingleAddon(
  id: DesktopAddonId,
  tierId: LocalAiTierId,
  maxConnections: number,
  signal: AbortSignal,
  onAddonProgress: (receivedBytes: number, totalBytes: number, pct: number, speedBps: number) => void
): Promise<void> {
  const binDir = path.resolve(resolveManagedBinDir());
  await fs.promises.mkdir(binDir, { recursive: true });
  const addonProfile = getTierAddonProfile(tierId);

  if (id === 'ffmpeg') {
    if (process.platform !== 'win32') {
      const probe = await probeSystemAiBinaries({ forceRefresh: true });
      if (probe.ffmpeg.available) return;
      throw new Error('Pada sistem non-Windows, pasang ffmpeg melalui apt/brew.');
    }
    const zipBuf = await downloadZipToBufferFast(
      getFfmpegDownloadUrls(),
      15_000_000,
      maxConnections,
      signal,
      onAddonProgress
    );
    onAddonProgress(zipBuf.length, zipBuf.length, 94, 0);
    const zip = await JSZip.loadAsync(zipBuf);
    const ffmpegEntry = Object.keys(zip.files).find((n) => /(^|\/)ffmpeg\.exe$/i.test(n));
    if (!ffmpegEntry) {
      throw new Error('ffmpeg.exe tidak ditemukan di arsip resmi.');
    }
    const ffmpegOut = path.resolve(binDir, 'ffmpeg.exe');
    if (!ffmpegOut.startsWith(binDir + path.sep)) {
      throw new Error('Lokasi FFmpeg tidak valid.');
    }
    await fs.promises.writeFile(ffmpegOut, await zip.files[ffmpegEntry].async('nodebuffer'));

    const ffprobeEntry = Object.keys(zip.files).find((n) => /(^|\/)ffprobe\.exe$/i.test(n));
    if (ffprobeEntry) {
      const ffprobeOut = path.resolve(binDir, 'ffprobe.exe');
      if (ffprobeOut.startsWith(binDir + path.sep)) {
        await fs.promises.writeFile(ffprobeOut, await zip.files[ffprobeEntry].async('nodebuffer'));
      }
    }
    const probe = await probeSystemAiBinaries({ forceRefresh: true, ffmpegPath: ffmpegOut });
    if (!probe.ffmpeg.available) {
      throw new Error('FFmpeg selesai diekstrak tetapi gagal dijalankan.');
    }
    onAddonProgress(zipBuf.length, zipBuf.length, 100, 0);
    return;
  }

  if (id === 'ytdlp') {
    await startYtDlpInAppDownload();
    while (true) {
      if (signal.aborted) {
        cancelYtDlpInAppDownload();
        throw new Error('Pemasangan addon dibatalkan.');
      }
      const st = getYtDlpDownloadState();
      onAddonProgress(st.receivedBytes, st.totalBytes, st.pct || 20, st.speedBytesPerSec || 0);
      if (st.stage === 'done') {
        await resolveYtDlpCommand(true);
        return;
      }
      if (st.stage === 'error') {
        throw new Error(st.error || 'Gagal memasang yt-dlp.');
      }
      if (st.stage === 'idle') {
        throw new Error('Pemasangan yt-dlp dibatalkan.');
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  if (id === 'whisper_cli') {
    const whisperDir = path.resolve(binDir, 'whisper');
    await fs.promises.mkdir(whisperDir, { recursive: true });
    const candidateUrls = await resolveWhisperCliCandidateUrls();
    if (candidateUrls.length === 0) {
      throw new Error('Gunakan Homebrew (brew install whisper-cpp) di macOS.');
    }

    if (process.platform === 'win32') {
      const zipBuf = await downloadZipToBufferFast(
        candidateUrls,
        500_000,
        maxConnections,
        signal,
        onAddonProgress
      );
      onAddonProgress(zipBuf.length, zipBuf.length, 94, 0);
      const zip = await JSZip.loadAsync(zipBuf);
      const hasWhisperCli = Object.keys(zip.files).some((n) =>
        /^whisper-cli\.exe$/i.test(path.basename(n))
      );
      for (const name of Object.keys(zip.files)) {
        const entry = zip.files[name];
        if (entry.dir) continue;
        const base = path.basename(name);
        const lower = base.toLowerCase();
        const isRuntimeDll = lower.endsWith('.dll');
        const isRequiredExe =
          lower === 'whisper-cli.exe' || (!hasWhisperCli && lower === 'main.exe');
        if (!isRuntimeDll && !isRequiredExe) continue;
        const dest = path.resolve(whisperDir, base);
        if (!dest.startsWith(whisperDir + path.sep)) continue;
        await fs.promises.writeFile(dest, await entry.async('nodebuffer'));
      }
      const cliExe = path.join(whisperDir, 'whisper-cli.exe');
      const legacyMainExe = path.join(whisperDir, 'main.exe');
      if (!fs.existsSync(cliExe) && fs.existsSync(legacyMainExe)) {
        await fs.promises.copyFile(legacyMainExe, cliExe);
      }
      if (!fs.existsSync(cliExe)) {
        throw new Error('whisper-cli.exe tidak ditemukan di paket unduhan.');
      }
      const probe = await probeSystemAiBinaries({ forceRefresh: true, whisperPath: cliExe });
      if (!probe.whisper.available) {
        throw new Error('whisper-cli.exe tidak dapat dijalankan di sistem ini.');
      }
      onAddonProgress(zipBuf.length, zipBuf.length, 100, 0);
      return;
    }

    if (process.platform === 'linux') {
      const tmpTar = path.join(os.tmpdir(), `paijo-whisper-${Date.now()}.tar.gz`);
      try {
        await downloadToFileWithProgress(
          candidateUrls,
          tmpTar,
          500_000,
          maxConnections,
          signal,
          onAddonProgress
        );
        const { stdout: listing } = await execFileAsync('tar', ['-tzf', tmpTar], { timeout: 15_000 });
        const entries = String(listing || '')
          .split(/\r?\n/)
          .map((s) => s.trim().replace(/^\.\//, ''))
          .filter(Boolean);
        if (entries.some((e) => e.startsWith('/') || e.includes('..'))) {
          throw new Error('Arsip Whisper berisi path tidak aman.');
        }
        const topDirs = new Set(entries.map((e) => e.split('/')[0]).filter(Boolean));
        const stripSingleRoot = topDirs.size === 1 && entries.some((e) => e.includes('/'));
        const tarArgs = stripSingleRoot
          ? ['-xzf', tmpTar, '--strip-components=1', '-C', whisperDir]
          : ['-xzf', tmpTar, '-C', whisperDir];
        await execFileAsync('tar', tarArgs, { timeout: 30_000 });

        const cliBin = path.join(whisperDir, 'whisper-cli');
        if (fs.existsSync(cliBin)) {
          await fs.promises.chmod(cliBin, 0o755).catch(() => {});
        }
        const probe = await probeSystemAiBinaries({
          forceRefresh: true,
          whisperPath: fs.existsSync(cliBin) ? cliBin : undefined,
        });
        if (!probe.whisper.available) {
          throw new Error('Binary whisper-cli Linux selesai diekstrak tetapi gagal diverifikasi.');
        }
        const tarStat = await fs.promises.stat(tmpTar).catch(() => null);
        onAddonProgress(tarStat?.size || 0, tarStat?.size || 0, 100, 0);
      } finally {
        await fs.promises.rm(tmpTar, { force: true }).catch(() => {});
      }
      return;
    }

    throw new Error('Gunakan Homebrew (brew install whisper-cpp) di macOS.');
  }

  if (id === 'whisper_model') {
    const modelsDir = path.resolve(binDir, 'models');
    const modelFile = addonProfile.whisperModelFile;
    const spec = WHISPER_MODEL_SPECS[modelFile];
    const modelDest = path.resolve(modelsDir, modelFile);
    await downloadToFileWithProgress(
      spec.urls,
      modelDest,
      spec.minBytes,
      maxConnections,
      signal,
      onAddonProgress
    );
    await probeSystemAiBinaries({ forceRefresh: true });
    return;
  }

  if (id === 'ollama_model') {
    if (tierId === 'tier_instant_builtin') return;
    const ggufSpec = getGgufSpecForTier(tierId);
    if (!ggufSpec) {
      throw new Error(`Profil model GGUF untuk tier ${tierId} tidak tersedia.`);
    }

    const needsEngine = !resolveLlamaServerCommand();
    if (needsEngine) {
      await installEmbeddedLlamaEngine({
        maxConnections,
        signal,
        validateUrl: (u) => assertOfficialHttpsUrl(u),
        onProgress: (rec, tot, pct, speedBps) => {
          onAddonProgress(rec, tot, Math.min(10, Math.max(1, Math.round(pct * 0.1))), speedBps);
        },
      });
    }

    const modelsDir = path.resolve(binDir, 'models');
    const modelDest = path.resolve(modelsDir, ggufSpec.fileName);
    if (!findExactGgufModelPath(ggufSpec.fileName)) {
      await downloadToFileWithProgress(
        ggufSpec.urls,
        modelDest,
        ggufSpec.minBytes,
        maxConnections,
        signal,
        (rec, tot, pct, speedBps) => {
          const scaledPct = needsEngine
            ? Math.min(99, 10 + Math.round(pct * 0.89))
            : Math.min(99, pct);
          onAddonProgress(rec, tot, scaledPct, speedBps);
        }
      );
    }

    if (!resolveLlamaServerCommand() || !findExactGgufModelPath(ggufSpec.fileName)) {
      throw new Error('Model LLM lokal selesai diunduh tetapi gagal diverifikasi.');
    }
    onAddonProgress(1, 1, 100, 0);
    return;
  }
}

export async function startDesktopAddonsBundleInstall(
  requestedIds?: DesktopAddonId[],
  tierId?: LocalAiTierId
): Promise<DesktopAddonsBundleJobState> {
  if (process.env.VERCEL) {
    bundleJobState = {
      stage: 'error',
      overallPct: 0,
      currentPct: 0,
      receivedBytes: 0,
      totalBytes: 0,
      completedIds: [],
      failedItems: [],
      error: 'Paket addon desktop hanya tersedia pada runtime Desktop / server lokal.',
      updatedAt: Date.now(),
    };
    return getDesktopAddonsJobState();
  }

  if (bundleAbortCtrl && bundleJobState.stage === 'installing') {
    return getDesktopAddonsJobState();
  }

  const activeTierId = tierId || getDesktopResourcePolicy().selectedTierId;
  const report = await getDesktopAddonsReport({ refresh: true, tierId: activeTierId });
  const wantedSet =
    Array.isArray(requestedIds) && requestedIds.length > 0 ? new Set(requestedIds) : null;
  const targets = report.items.filter(
    (item) => !item.installed && item.supportedAutoInstall && (!wantedSet || wantedSet.has(item.id))
  );

  if (targets.length === 0) {
    bundleJobState = {
      stage: 'done',
      tierId: activeTierId,
      overallPct: 100,
      currentPct: 100,
      receivedBytes: 0,
      totalBytes: 0,
      completedIds: report.items.filter((i) => i.installed).map((i) => i.id),
      failedItems: [],
      updatedAt: Date.now(),
    };
    return getDesktopAddonsJobState();
  }

  const ctrl = new AbortController();
  bundleAbortCtrl = ctrl;
  const completedIds: DesktopAddonId[] = report.items.filter((i) => i.installed).map((i) => i.id);
  const failedItems: Array<{ id: DesktopAddonId; name: string; error: string }> = [];

  bundleJobState = {
    stage: 'installing',
    tierId: activeTierId,
    overallPct: 2,
    currentAddonId: targets[0].id,
    currentAddonLabel: targets[0].name,
    currentPct: 0,
    receivedBytes: 0,
    totalBytes: 0,
    completedIds: [...completedIds],
    failedItems: [],
    updatedAt: Date.now(),
  };

  void (async () => {
    try {
      const progressByAddon = new Map<
        DesktopAddonId,
        { label: string; received: number; total: number; pct: number; speedBps: number; done: boolean }
      >();
      for (const t of targets) {
        progressByAddon.set(t.id, {
          label: t.name,
          received: 0,
          total: 0,
          pct: 0,
          speedBps: 0,
          done: false,
        });
      }

      const recomputeAggregate = (activeId?: DesktopAddonId) => {
        let sumReceived = 0;
        let sumTotal = 0;
        let sumPct = 0;
        let sumSpeedBps = 0;
        let activeLabels: string[] = [];
        let primaryPct = 0;

        for (const [aid, st] of progressByAddon.entries()) {
          sumReceived += st.received;
          sumTotal += st.total;
          sumPct += st.done ? 100 : st.pct;
          if (!st.done && (st.pct > 0 || st.received > 0)) {
            sumSpeedBps += st.speedBps;
            activeLabels.push(st.label.split(' (')[0]);
          }
          if (aid === activeId) {
            primaryPct = st.pct;
          }
        }

        const overallPct = Math.min(99, Math.max(2, Math.round(sumPct / targets.length)));
        bundleJobState = {
          ...bundleJobState,
          currentAddonId: activeId || bundleJobState.currentAddonId,
          currentAddonLabel:
            activeLabels.length > 0 ? activeLabels.join(' + ') : bundleJobState.currentAddonLabel,
          currentPct: primaryPct,
          receivedBytes: sumReceived,
          totalBytes: sumTotal,
          speedBytesPerSec: sumSpeedBps,
          speedText: formatSpeedText(sumSpeedBps) || undefined,
          overallPct,
          updatedAt: Date.now(),
        };
      };

      const addonConcurrency = Math.min(3, targets.length);
      const perAddonRangeConnections =
        addonConcurrency === 1 ? 10 : addonConcurrency === 2 ? 6 : 4;
      let nextIdx = 0;

      await Promise.all(
        Array.from({ length: addonConcurrency }, async () => {
          while (true) {
            if (ctrl.signal.aborted) return;
            const i = nextIdx++;
            if (i >= targets.length) return;
            const item = targets[i];
            recomputeAggregate(item.id);
            try {
              await installSingleAddon(
                item.id,
                activeTierId,
                perAddonRangeConnections,
                ctrl.signal,
                (receivedBytes, totalBytes, pct, speedBps) => {
                  const st = progressByAddon.get(item.id);
                  if (st) {
                    st.received = receivedBytes;
                    st.total = totalBytes;
                    st.pct = pct;
                    st.speedBps = speedBps;
                  }
                  recomputeAggregate(item.id);
                }
              );
              const st = progressByAddon.get(item.id);
              if (st) {
                st.pct = 100;
                st.speedBps = 0;
                st.done = true;
              }
              if (!completedIds.includes(item.id)) completedIds.push(item.id);
              recomputeAggregate(item.id);
            } catch (err) {
              if (ctrl.signal.aborted) return;
              const st = progressByAddon.get(item.id);
              if (st) {
                st.speedBps = 0;
                st.done = true;
              }
              const msg = err instanceof Error ? err.message : String(err);
              failedItems.push({ id: item.id, name: item.name, error: msg });
              recomputeAggregate(item.id);
            }
          }
        })
      );

      if (ctrl.signal.aborted) {
        bundleJobState = {
          ...bundleJobState,
          stage: 'cancelled',
          completedIds: [...completedIds],
          failedItems: [...failedItems],
          updatedAt: Date.now(),
        };
        return;
      }

      await probeSystemAiBinaries({ forceRefresh: true });
      await resolveYtDlpCommand(true);

      bundleJobState = {
        stage: failedItems.length > 0 && failedItems.length === targets.length ? 'error' : 'done',
        tierId: activeTierId,
        overallPct: 100,
        currentPct: 100,
        receivedBytes: 0,
        totalBytes: 0,
        completedIds: [...completedIds],
        failedItems: [...failedItems],
        error:
          failedItems.length > 0
            ? `${failedItems.length} addon gagal dipasang: ${failedItems.map((f) => `${f.name} (${f.error})`).join('; ')}`
            : undefined,
        updatedAt: Date.now(),
      };
    } finally {
      if (bundleAbortCtrl === ctrl) {
        bundleAbortCtrl = null;
      }
    }
  })();

  return getDesktopAddonsJobState();
}
