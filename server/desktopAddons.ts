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
import { FFMPEG_WINDOWS_ESSENTIALS_URL } from './ffmpegPipeline';
import {
  findExactWhisperCppModelPath,
  listInstalledWhisperCppModels,
  probeLocalAiEngines,
  probeSystemAiBinaries,
} from './localAi';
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

const WHISPER_CLI_WIN_URL =
  'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip';
const WHISPER_CLI_LINUX_X64_URL =
  'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-ubuntu-x64.tar.gz';
const WHISPER_CLI_LINUX_ARM64_URL =
  'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-ubuntu-arm64.tar.gz';

const WHISPER_MODEL_SPECS: Record<
  TierAddonProfile['whisperModelFile'],
  { url: string; minBytes: number; label: string }
> = {
  'ggml-tiny.bin': {
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
    minBytes: 30_000_000,
    label: 'Tiny Multibahasa',
  },
  'ggml-base.bin': {
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin',
    minBytes: 70_000_000,
    label: 'Base Ringan Akurat',
  },
  'ggml-small.bin': {
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin',
    minBytes: 240_000_000,
    label: 'Small Seimbang Pro',
  },
  'ggml-medium.bin': {
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin',
    minBytes: 750_000_000,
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

function assertOfficialHttpsUrl(rawUrl: string): void {
  const u = new URL(rawUrl);
  if (u.protocol !== 'https:') {
    throw new Error('Sumber paket addon harus menggunakan HTTPS resmi.');
  }
}

function assertSafeOllamaEndpoint(rawUrl: string): URL {
  const u = new URL(rawUrl);
  const host = u.hostname.toLowerCase();
  const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (!isLoopback && u.protocol !== 'https:') {
    throw new Error('Endpoint Ollama non-lokal harus memakai HTTPS.');
  }
  return u;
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

async function downloadToBufferWithProgress(
  url: string,
  signal: AbortSignal,
  onProgress: (receivedBytes: number, totalBytes: number, pct: number) => void
): Promise<Buffer> {
  assertOfficialHttpsUrl(url);
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'PaijoClip-AddonBundle-Installer' },
    signal,
  });
  if (!res.ok) {
    throw new Error(`Server unduhan mengembalikan HTTP ${res.status}`);
  }
  const totalBytes = Number(res.headers.get('content-length') || '0') || 0;
  const chunks: Buffer[] = [];
  let receivedBytes = 0;

  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    receivedBytes = buf.length;
    onProgress(receivedBytes, totalBytes || receivedBytes, 95);
    return buf;
  }

  const reader = res.body.getReader();
  while (true) {
    if (signal.aborted) {
      await reader.cancel().catch(() => {});
      throw new Error('Pemasangan addon dibatalkan.');
    }
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.length > 0) {
      const b = Buffer.from(value);
      chunks.push(b);
      receivedBytes += b.length;
      const pct =
        totalBytes > 0
          ? Math.min(92, Math.max(3, Math.round((receivedBytes / totalBytes) * 92)))
          : 45;
      onProgress(receivedBytes, totalBytes, pct);
    }
  }
  return Buffer.concat(chunks);
}

async function downloadToFileWithProgress(
  url: string,
  destPath: string,
  minBytes: number,
  signal: AbortSignal,
  onProgress: (receivedBytes: number, totalBytes: number, pct: number) => void
): Promise<void> {
  assertOfficialHttpsUrl(url);
  const resolvedDir = path.resolve(path.dirname(destPath));
  const resolvedDest = path.resolve(resolvedDir, path.basename(destPath));
  if (!resolvedDest.startsWith(resolvedDir + path.sep)) {
    throw new Error('Lokasi penyimpanan addon tidak valid.');
  }
  await fs.promises.mkdir(resolvedDir, { recursive: true });
  const partPath = `${resolvedDest}.part-${Date.now()}`;
  const ws = fs.createWriteStream(partPath);

  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'PaijoClip-AddonBundle-Installer' },
      signal,
    });
    if (!res.ok) {
      throw new Error(`Server unduhan mengembalikan HTTP ${res.status}`);
    }
    const totalBytes = Number(res.headers.get('content-length') || '0') || 0;
    let receivedBytes = 0;

    if (!res.body) {
      const buf = Buffer.from(await res.arrayBuffer());
      ws.write(buf);
      receivedBytes = buf.length;
      onProgress(receivedBytes, totalBytes || receivedBytes, 95);
    } else {
      const reader = res.body.getReader();
      while (true) {
        if (signal.aborted) {
          await reader.cancel().catch(() => {});
          throw new Error('Pemasangan addon dibatalkan.');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.length > 0) {
          const b = Buffer.from(value);
          if (!ws.write(b)) {
            await new Promise<void>((resolve, reject) => {
              ws.once('drain', resolve);
              ws.once('error', reject);
            });
          }
          receivedBytes += b.length;
          const pct =
            totalBytes > 0
              ? Math.min(98, Math.max(3, Math.round((receivedBytes / totalBytes) * 98)))
              : 45;
          onProgress(receivedBytes, totalBytes, pct);
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      ws.once('error', reject);
      ws.end(() => resolve());
    });

    if (receivedBytes < minBytes) {
      throw new Error(`File addon tidak lengkap (${receivedBytes} byte).`);
    }
    if (totalBytes > 0 && receivedBytes !== totalBytes) {
      throw new Error(`Ukuran unduhan tidak cocok (${receivedBytes}/${totalBytes} byte).`);
    }

    await fs.promises.rm(resolvedDest, { force: true }).catch(() => {});
    await fs.promises.rename(partPath, resolvedDest);
  } catch (err) {
    try {
      ws.destroy();
    } catch {}
    await fs.promises.rm(partPath, { force: true }).catch(() => {});
    throw err;
  }
}

async function pullOllamaModelWithProgress(
  endpoint: string,
  modelName: string,
  signal: AbortSignal,
  onProgress: (receivedBytes: number, totalBytes: number, pct: number) => void
): Promise<void> {
  const safeEndpoint = assertSafeOllamaEndpoint(endpoint.replace(/\/+$/, ''));
  const res = await fetch(`${safeEndpoint.toString().replace(/\/+$/, '')}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: modelName, stream: true }),
    signal,
  });
  if (!res.ok) {
    throw new Error(`Ollama mengembalikan HTTP ${res.status}`);
  }
  if (!res.body) {
    throw new Error('Respons streaming Ollama kosong.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let lastPct = 4;

  while (true) {
    if (signal.aborted) {
      await reader.cancel().catch(() => {});
      throw new Error('Pengunduhan model Ollama dibatalkan.');
    }
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const line of lines) {
      const clean = line.trim();
      if (!clean) continue;
      try {
        const msg = JSON.parse(clean) as {
          status?: string;
          total?: number;
          completed?: number;
          error?: string;
        };
        if (msg.error) {
          throw new Error(msg.error);
        }
        const total = Number(msg.total) || 0;
        const completed = Number(msg.completed) || 0;
        if (total > 0) {
          lastPct = Math.min(99, Math.max(lastPct, Math.round((completed / total) * 99)));
          onProgress(completed, total, lastPct);
        } else if (msg.status === 'success') {
          onProgress(1, 1, 100);
        }
      } catch (parseErr) {
        if (parseErr instanceof Error && !/JSON/i.test(parseErr.message)) {
          throw parseErr;
        }
      }
    }
  }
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
          : `Model LLM ${tierSpec.shortTierLabel} (${addonProfile.llmAddonModel})`,
      description:
        activeTierId === 'tier_instant_builtin'
          ? 'Mesin naskah bawaan berjalan langsung di CPU tanpa unduhan model eksternal.'
          : `Model LLM lokal via Ollama (~${tierSpec.estimatedRamGb} GB RAM) untuk naskah dokumenter & analisis highlight sesuai tier ${tierSpec.shortTierLabel}.`,
      sizeLabel: addonProfile.llmAddonSizeLabel,
      installed:
        activeTierId === 'tier_instant_builtin' ? true : Boolean(matchedOllamaModel),
      supportedAutoInstall:
        !serverless && activeTierId !== 'tier_instant_builtin' && ollamaReady,
      commandOrPath: matchedOllamaModel || undefined,
      version: matchedOllamaModel || undefined,
      tierBadge:
        activeTierId === 'tier_instant_builtin'
          ? 'Built-in CPU'
          : `Konteks ${tierSpec.baseNumCtx} · ~${tierSpec.estimatedRamGb} GB RAM`,
      targetArtifact: addonProfile.llmAddonModel,
      note:
        activeTierId !== 'tier_instant_builtin' && !matchedOllamaModel && !ollamaReady
          ? `Jalankan aplikasi Ollama terlebih dahulu untuk auto-unduh ${addonProfile.llmAddonModel}, atau gunakan AI Bawaan / API Key.`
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
  signal: AbortSignal,
  onAddonProgress: (receivedBytes: number, totalBytes: number, pct: number) => void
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
    const zipBuf = await downloadToBufferWithProgress(
      FFMPEG_WINDOWS_ESSENTIALS_URL,
      signal,
      onAddonProgress
    );
    onAddonProgress(zipBuf.length, zipBuf.length, 94);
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
    await probeSystemAiBinaries({ forceRefresh: true, ffmpegPath: ffmpegOut });
    onAddonProgress(zipBuf.length, zipBuf.length, 100);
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
      onAddonProgress(st.receivedBytes, st.totalBytes, st.pct || 20);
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
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  if (id === 'whisper_cli') {
    const whisperDir = path.resolve(binDir, 'whisper');
    await fs.promises.mkdir(whisperDir, { recursive: true });

    if (process.platform === 'win32') {
      const zipBuf = await downloadToBufferWithProgress(
        WHISPER_CLI_WIN_URL,
        signal,
        onAddonProgress
      );
      onAddonProgress(zipBuf.length, zipBuf.length, 94);
      const zip = await JSZip.loadAsync(zipBuf);
      for (const name of Object.keys(zip.files)) {
        const entry = zip.files[name];
        if (entry.dir) continue;
        const base = path.basename(name);
        if (!/\.(exe|dll)$/i.test(base)) continue;
        const dest = path.resolve(whisperDir, base);
        if (!dest.startsWith(whisperDir + path.sep)) continue;
        await fs.promises.writeFile(dest, await entry.async('nodebuffer'));
      }
      const cliExe = path.join(whisperDir, 'whisper-cli.exe');
      if (!fs.existsSync(cliExe)) {
        throw new Error('whisper-cli.exe tidak ditemukan di paket unduhan.');
      }
      await probeSystemAiBinaries({ forceRefresh: true, whisperPath: cliExe });
      onAddonProgress(zipBuf.length, zipBuf.length, 100);
      return;
    }

    if (process.platform === 'linux') {
      const tarUrl =
        process.arch === 'arm64' ? WHISPER_CLI_LINUX_ARM64_URL : WHISPER_CLI_LINUX_X64_URL;
      const tmpTar = path.join(os.tmpdir(), `paijo-whisper-${Date.now()}.tar.gz`);
      try {
        await downloadToFileWithProgress(tarUrl, tmpTar, 500_000, signal, onAddonProgress);
        const { stdout: listing } = await execFileAsync('tar', ['-tzf', tmpTar], { timeout: 15_000 });
        const entries = String(listing || '')
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (entries.some((e) => e.startsWith('/') || e.includes('..'))) {
          throw new Error('Arsip Whisper berisi path tidak aman.');
        }
        await execFileAsync('tar', ['-xzf', tmpTar, '-C', whisperDir], { timeout: 30_000 });
        await probeSystemAiBinaries({ forceRefresh: true });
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
    await downloadToFileWithProgress(spec.url, modelDest, spec.minBytes, signal, onAddonProgress);
    await probeSystemAiBinaries({ forceRefresh: true });
    return;
  }

  if (id === 'ollama_model') {
    if (tierId === 'tier_instant_builtin') return;
    const engines = await probeLocalAiEngines();
    if (!engines.ollama.available) {
      throw new Error('Layanan Ollama tidak aktif di PC.');
    }
    await pullOllamaModelWithProgress(
      engines.ollama.endpoint,
      addonProfile.llmAddonModel,
      signal,
      onAddonProgress
    );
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
      for (let idx = 0; idx < targets.length; idx++) {
        if (ctrl.signal.aborted) break;
        const item = targets[idx];
        bundleJobState = {
          ...bundleJobState,
          currentAddonId: item.id,
          currentAddonLabel: item.name,
          currentPct: 0,
          receivedBytes: 0,
          totalBytes: 0,
          overallPct: Math.max(2, Math.round((idx / targets.length) * 100)),
          updatedAt: Date.now(),
        };

        try {
          await installSingleAddon(
            item.id,
            activeTierId,
            ctrl.signal,
            (receivedBytes, totalBytes, pct) => {
              const overallPct = Math.min(
                99,
                Math.round(((idx + pct / 100) / targets.length) * 100)
              );
              bundleJobState = {
                ...bundleJobState,
                currentAddonId: item.id,
                currentAddonLabel: item.name,
                currentPct: pct,
                receivedBytes,
                totalBytes,
                overallPct,
                updatedAt: Date.now(),
              };
            }
          );
          if (!completedIds.includes(item.id)) completedIds.push(item.id);
        } catch (err) {
          if (ctrl.signal.aborted) break;
          const msg = err instanceof Error ? err.message : String(err);
          failedItems.push({ id: item.id, name: item.name, error: msg });
        }
      }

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
