import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { getTierAddonProfile, scanDesktopHardware, type DesktopHardwareProfile, type LocalAiTierId } from './desktopHardware';
import { getDesktopResourcePolicy } from './desktopVault';
import { downloadFastWithFallback } from './fastDownload';
import { probeSystemAiBinaries } from './localAi';

export const FFMPEG_WINDOWS_ESSENTIALS_URL =
  'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
export const FFMPEG_WINDOWS_FALLBACK_URL =
  'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip';

export function getFfmpegDownloadUrls(): string[] {
  if (process.platform === 'win32' && process.arch === 'arm64') {
    return [
      'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-winarm64-gpl.zip',
      FFMPEG_WINDOWS_ESSENTIALS_URL,
    ];
  }
  return [FFMPEG_WINDOWS_ESSENTIALS_URL, FFMPEG_WINDOWS_FALLBACK_URL];
}

export interface FfmpegDownloadState {
  stage: 'idle' | 'downloading' | 'extracting' | 'done' | 'error';
  receivedBytes: number;
  totalBytes: number;
  pct: number;
  speedBytesPerSec?: number;
  installedPath?: string;
  error?: string;
  updatedAt: number;
}

let ffmpegDownloadState: FfmpegDownloadState = {
  stage: 'idle',
  receivedBytes: 0,
  totalBytes: 0,
  pct: 0,
  updatedAt: Date.now(),
};
let ffmpegDownloadCtrl: AbortController | null = null;

export function getFfmpegDownloadState(): FfmpegDownloadState {
  return { ...ffmpegDownloadState };
}

export function cancelFfmpegDownload(): void {
  ffmpegDownloadCtrl?.abort();
  ffmpegDownloadCtrl = null;
  ffmpegDownloadState = {
    stage: 'idle',
    receivedBytes: 0,
    totalBytes: 0,
    pct: 0,
    updatedAt: Date.now(),
  };
}

function resolveManagedBinDir(): string {
  const base =
    process.env.PAIJO_USER_DATA ||
    process.env.PAIJO_EXE_DIR ||
    process.env.PAIJO_APP_ROOT ||
    process.cwd();
  return path.join(base, 'bin');
}

export async function startFfmpegInAppDownload(): Promise<FfmpegDownloadState> {
  if (ffmpegDownloadCtrl && (ffmpegDownloadState.stage === 'downloading' || ffmpegDownloadState.stage === 'extracting')) {
    return getFfmpegDownloadState();
  }

  const binDir = resolveManagedBinDir();
  const targetExeName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const targetPath = path.join(binDir, targetExeName);

  const existing = await probeSystemAiBinaries({ forceRefresh: true });
  if (existing.ffmpeg.available && existing.ffmpeg.command) {
    ffmpegDownloadState = {
      stage: 'done',
      receivedBytes: 0,
      totalBytes: 0,
      pct: 100,
      installedPath: existing.ffmpeg.command,
      updatedAt: Date.now(),
    };
    return getFfmpegDownloadState();
  }

  const ctrl = new AbortController();
  ffmpegDownloadCtrl = ctrl;
  ffmpegDownloadState = {
    stage: 'downloading',
    receivedBytes: 0,
    totalBytes: 0,
    pct: 0,
    updatedAt: Date.now(),
  };

  void (async () => {
    const tmpZipPath = path.join(os.tmpdir(), `paijo-ffmpeg-${Date.now()}.zip`);
    try {
      await fs.promises.mkdir(binDir, { recursive: true });
      const dlResult = await downloadFastWithFallback(getFfmpegDownloadUrls(), {
        destPath: tmpZipPath,
        signal: ctrl.signal,
        headers: { 'User-Agent': 'PaijoClip-FFmpeg-Installer' },
        minBytes: 15_000_000,
        maxConnections: 10,
        onProgress: (prog) => {
          ffmpegDownloadState = {
            stage: 'downloading',
            receivedBytes: prog.receivedBytes,
            totalBytes: prog.totalBytes,
            pct: Math.min(92, prog.pct),
            speedBytesPerSec: prog.speedBytesPerSec,
            updatedAt: Date.now(),
          };
        },
      });

      if (ctrl.signal.aborted) throw new Error('Unduhan FFmpeg dibatalkan.');
      const receivedBytes = dlResult.totalBytes;
      const totalBytes = dlResult.totalBytes;
      ffmpegDownloadState = {
        stage: 'extracting',
        receivedBytes,
        totalBytes,
        pct: 94,
        updatedAt: Date.now(),
      };

      const zipBuf = await fs.promises.readFile(tmpZipPath);
      const zip = await JSZip.loadAsync(zipBuf);
      const ffmpegEntryName = Object.keys(zip.files).find((name) =>
        /(^|\/)ffmpeg\.exe$/i.test(name)
      );
      if (!ffmpegEntryName) {
        throw new Error('File ffmpeg.exe tidak ditemukan di dalam arsip.');
      }
      const resolvedBinDir = path.resolve(binDir);
      const safeTarget = path.resolve(resolvedBinDir, path.basename(targetPath));
      if (!safeTarget.startsWith(resolvedBinDir + path.sep)) {
        throw new Error('Lokasi pemasangan FFmpeg tidak valid.');
      }
      const exeData = await zip.files[ffmpegEntryName].async('nodebuffer');
      await fs.promises.writeFile(safeTarget, exeData);

      const ffprobeEntryName = Object.keys(zip.files).find((name) =>
        /(^|\/)ffprobe\.exe$/i.test(name)
      );
      if (ffprobeEntryName) {
        const probeTarget = path.resolve(resolvedBinDir, 'ffprobe.exe');
        if (probeTarget.startsWith(resolvedBinDir + path.sep)) {
          const probeData = await zip.files[ffprobeEntryName].async('nodebuffer');
          await fs.promises.writeFile(probeTarget, probeData);
        }
      }

      if (process.platform !== 'win32') {
        await fs.promises.chmod(safeTarget, 0o755).catch(() => {});
      }

      await probeSystemAiBinaries({ forceRefresh: true, ffmpegPath: safeTarget });

      ffmpegDownloadState = {
        stage: 'done',
        receivedBytes,
        totalBytes: totalBytes || receivedBytes,
        pct: 100,
        installedPath: targetPath,
        updatedAt: Date.now(),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/dibatalkan/i.test(msg) || ctrl.signal.aborted) {
        ffmpegDownloadState = {
          stage: 'idle',
          receivedBytes: 0,
          totalBytes: 0,
          pct: 0,
          updatedAt: Date.now(),
        };
      } else {
        ffmpegDownloadState = {
          stage: 'error',
          receivedBytes: ffmpegDownloadState.receivedBytes,
          totalBytes: ffmpegDownloadState.totalBytes,
          pct: 0,
          error: msg,
          updatedAt: Date.now(),
        };
      }
    } finally {
      await fs.promises.rm(tmpZipPath, { force: true }).catch(() => {});
      if (ffmpegDownloadCtrl === ctrl) {
        ffmpegDownloadCtrl = null;
      }
    }
  })();

  return getFfmpegDownloadState();
}

interface FfmpegRenderSession {
  id: string;
  ffmpegCmd: string;
  workDir: string;
  outputPath: string;
  audioPath: string | null;
  width: number;
  height: number;
  fps: number;
  format: 'mp4' | 'webm';
  tierId: LocalAiTierId;
  codecUsed: string;
  proc: ChildProcess | null;
  stderrTail: string;
  exitPromise: Promise<number> | null;
  createdAt: number;
}

const activeSessions = new Map<string, FfmpegRenderSession>();

function cleanupExpiredFfmpegSessions() {
  const now = Date.now();
  for (const [id, sess] of activeSessions.entries()) {
    if (now - sess.createdAt > 30 * 60 * 1000) {
      try {
        sess.proc?.kill('SIGKILL');
      } catch {}
      fs.promises.rm(sess.workDir, { recursive: true, force: true }).catch(() => {});
      activeSessions.delete(id);
    }
  }
}

export function selectHardwareOrFastCodec(
  format: 'mp4' | 'webm',
  accelerators: string[],
  tierId: LocalAiTierId = 'tier_optimal_16g_4g',
  encoders: string[] = [],
  hardware?: Pick<DesktopHardwareProfile, 'gpus' | 'platform'>
): {
  videoArgs: string[];
  audioArgs: string[];
  codecLabel: string;
  isHardwareAccelerated: boolean;
  hardwareVendor?: 'nvidia' | 'amd' | 'intel' | 'apple' | 'vaapi';
  preInputArgs?: string[];
  vfSuffix?: string;
} {
  const profile = getTierAddonProfile(tierId);
  const tierName =
    tierId === 'tier_instant_builtin'
      ? 'Instant'
      : tierId === 'tier_compact_3b'
        ? 'Ringan'
        : tierId === 'tier_pro_14b'
          ? 'Performa'
          : 'Seimbang';

  if (format === 'webm') {
    const cpuUsed =
      tierId === 'tier_pro_14b'
        ? '2'
        : tierId === 'tier_optimal_16g_4g'
          ? '4'
          : tierId === 'tier_compact_3b'
            ? '6'
            : '8';
    const deadline = tierId === 'tier_pro_14b' || tierId === 'tier_optimal_16g_4g' ? 'good' : 'realtime';
    const vpxBitrate = tierId === 'tier_pro_14b' ? '9M' : tierId === 'tier_optimal_16g_4g' ? '7M' : '5M';
    return {
      videoArgs: ['-c:v', 'libvpx', '-deadline', deadline, '-cpu-used', cpuUsed, '-b:v', vpxBitrate],
      audioArgs: ['-c:a', 'libopus', '-b:a', profile.ffmpegAudioBitrate],
      codecLabel: `FFmpeg VP8 (${tierName})`,
      isHardwareAccelerated: false,
    };
  }

  const acc = new Set(accelerators.map((a) => a.toLowerCase()));
  const enc = new Set(encoders.map((e) => e.toLowerCase()));

  const hasHwInfo = Boolean(hardware);
  const gpus = hardware?.gpus || [];
  const plat = hardware?.platform || process.platform;
  const hasNvidiaGpu = !hasHwInfo || gpus.some((g) => g.vendor === 'nvidia');
  const hasAmdGpu = !hasHwInfo || gpus.some((g) => g.vendor === 'amd');
  const hasIntelGpu = !hasHwInfo || gpus.some((g) => g.vendor === 'intel');
  const hasAppleGpu = !hasHwInfo || gpus.some((g) => g.vendor === 'apple') || plat === 'darwin';
  const hasAnyLinuxGpu =
    !hasHwInfo || (gpus.length > 0 && fs.existsSync('/dev/dri/renderD128'));

  if (hasNvidiaGpu && (enc.has('h264_nvenc') || acc.has('cuda') || acc.has('nvenc'))) {
    return {
      videoArgs: [
        '-c:v',
        'h264_nvenc',
        '-preset',
        profile.ffmpegNvencPreset,
        '-b:v',
        profile.ffmpegVideoBitrate,
        '-pix_fmt',
        'yuv420p',
      ],
      audioArgs: ['-c:a', 'aac', '-b:a', profile.ffmpegAudioBitrate],
      codecLabel: `FFmpeg NVIDIA NVENC ${profile.ffmpegNvencPreset.toUpperCase()} (${tierName})`,
      isHardwareAccelerated: true,
      hardwareVendor: 'nvidia',
    };
  }

  if (hasAmdGpu && (enc.has('h264_amf') || acc.has('amf'))) {
    const amfUsage =
      profile.ffmpegX264Preset === 'ultrafast' ? 'speed' : profile.ffmpegX264Preset === 'slow' ? 'quality' : 'balanced';
    return {
      videoArgs: [
        '-c:v',
        'h264_amf',
        '-quality',
        amfUsage,
        '-b:v',
        profile.ffmpegVideoBitrate,
        '-pix_fmt',
        'yuv420p',
      ],
      audioArgs: ['-c:a', 'aac', '-b:a', profile.ffmpegAudioBitrate],
      codecLabel: `FFmpeg AMD AMF (${tierName})`,
      isHardwareAccelerated: true,
      hardwareVendor: 'amd',
    };
  }

  if (hasIntelGpu && (enc.has('h264_qsv') || acc.has('qsv'))) {
    const qsvPreset =
      profile.ffmpegX264Preset === 'ultrafast' ? 'veryfast' : profile.ffmpegX264Preset;
    return {
      videoArgs: [
        '-c:v',
        'h264_qsv',
        '-preset',
        qsvPreset,
        '-b:v',
        profile.ffmpegVideoBitrate,
        '-pix_fmt',
        'yuv420p',
      ],
      audioArgs: ['-c:a', 'aac', '-b:a', profile.ffmpegAudioBitrate],
      codecLabel: `FFmpeg Intel QSV (${tierName})`,
      isHardwareAccelerated: true,
      hardwareVendor: 'intel',
    };
  }

  if (hasAppleGpu && (enc.has('h264_videotoolbox') || acc.has('videotoolbox'))) {
    return {
      videoArgs: [
        '-c:v',
        'h264_videotoolbox',
        '-b:v',
        profile.ffmpegVideoBitrate,
        '-pix_fmt',
        'yuv420p',
      ],
      audioArgs: ['-c:a', 'aac', '-b:a', profile.ffmpegAudioBitrate],
      codecLabel: `FFmpeg Apple VideoToolbox (${tierName})`,
      isHardwareAccelerated: true,
      hardwareVendor: 'apple',
    };
  }

  if (hasAnyLinuxGpu && (enc.has('h264_vaapi') || acc.has('vaapi'))) {
    return {
      preInputArgs: ['-vaapi_device', '/dev/dri/renderD128'],
      vfSuffix: ',format=nv12,hwupload',
      videoArgs: [
        '-c:v',
        'h264_vaapi',
        '-b:v',
        profile.ffmpegVideoBitrate,
      ],
      audioArgs: ['-c:a', 'aac', '-b:a', profile.ffmpegAudioBitrate],
      codecLabel: `FFmpeg Linux VA-API GPU (${tierName})`,
      isHardwareAccelerated: true,
      hardwareVendor: 'vaapi',
    };
  }

  return {
    videoArgs: [
      '-c:v',
      'libx264',
      '-preset',
      profile.ffmpegX264Preset,
      '-crf',
      String(profile.ffmpegCrf),
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
    ],
    audioArgs: ['-c:a', 'aac', '-b:a', profile.ffmpegAudioBitrate],
    codecLabel: `FFmpeg x264 ${profile.ffmpegX264Preset} · CRF ${profile.ffmpegCrf} (${tierName})`,
    isHardwareAccelerated: false,
  };
}

export async function createFfmpegRenderSession(params: {
  width: number;
  height: number;
  fps: number;
  format: 'mp4' | 'webm';
  tierId?: LocalAiTierId;
}): Promise<{ sessionId: string; codecLabel: string }> {
  cleanupExpiredFfmpegSessions();
  const [bins, hw] = await Promise.all([probeSystemAiBinaries(), scanDesktopHardware(false)]);
  if (!bins.ffmpeg.available || !bins.ffmpeg.command) {
    throw new Error('FFmpeg lokal belum terpasang di sistem.');
  }

  const id = crypto.randomBytes(10).toString('hex');
  const workDir = path.join(os.tmpdir(), `paijo-ffrender-${id}`);
  await fs.promises.mkdir(workDir, { recursive: true });

  const format = params.format === 'webm' ? 'webm' : 'mp4';
  const activeTier = params.tierId || getDesktopResourcePolicy().selectedTierId;
  const outputPath = path.join(workDir, `output.${format}`);
  const { codecLabel } = selectHardwareOrFastCodec(
    format,
    bins.ffmpeg.accelerators || [],
    activeTier,
    bins.ffmpeg.encoders || [],
    hw
  );

  activeSessions.set(id, {
    id,
    ffmpegCmd: bins.ffmpeg.command,
    workDir,
    outputPath,
    audioPath: null,
    width: Math.max(240, Math.min(2160, Math.round(params.width || 720))),
    height: Math.max(240, Math.min(2160, Math.round(params.height || 1280))),
    fps: Math.max(15, Math.min(60, Math.round(params.fps || 30))),
    format,
    tierId: activeTier,
    codecUsed: codecLabel,
    proc: null,
    stderrTail: '',
    exitPromise: null,
    createdAt: Date.now(),
  });

  return { sessionId: id, codecLabel };
}

export async function attachFfmpegSessionAudio(sessionId: string, wavBuffer: Buffer): Promise<void> {
  const sess = activeSessions.get(sessionId);
  if (!sess) throw new Error('Sesi render FFmpeg tidak ditemukan.');
  const audioPath = path.join(sess.workDir, 'audio.wav');
  await fs.promises.writeFile(audioPath, wavBuffer);
  sess.audioPath = audioPath;
}

async function ensureSessionProcessStarted(sess: FfmpegRenderSession): Promise<ChildProcess> {
  if (sess.proc) return sess.proc;
  const [bins, hw] = await Promise.all([probeSystemAiBinaries(), scanDesktopHardware(false)]);
  const codec = selectHardwareOrFastCodec(
    sess.format,
    bins.ffmpeg.accelerators || [],
    sess.tierId,
    bins.ffmpeg.encoders || [],
    hw
  );

  const args: string[] = [
    '-y',
    ...(codec.preInputArgs || []),
    '-f',
    'image2pipe',
    '-vcodec',
    'mjpeg',
    '-framerate',
    String(sess.fps),
    '-i',
    'pipe:0',
  ];
  if (sess.audioPath && fs.existsSync(sess.audioPath)) {
    args.push('-i', sess.audioPath);
  }
  args.push('-vf', `scale=${sess.width}:${sess.height}:flags=lanczos${codec.vfSuffix || ''}`);
  args.push(...codec.videoArgs);
  if (sess.audioPath && fs.existsSync(sess.audioPath)) {
    args.push(...codec.audioArgs, '-shortest');
  }
  args.push(sess.outputPath);

  const proc = spawn(sess.ffmpegCmd, args, {
    stdio: ['pipe', 'ignore', 'pipe'],
  });
  sess.proc = proc;
  proc.stderr?.on('data', (chunk: Buffer) => {
    sess.stderrTail = (sess.stderrTail + chunk.toString('utf8')).slice(-1800);
  });
  sess.exitPromise = new Promise<number>((resolve, reject) => {
    proc.on('error', reject);
    proc.on('close', (code) => resolve(code ?? 1));
  });
  return proc;
}

export async function pushFfmpegSessionFramesBatch(
  sessionId: string,
  packedFrames: Buffer
): Promise<{ framesWritten: number }> {
  const sess = activeSessions.get(sessionId);
  if (!sess) throw new Error('Sesi render FFmpeg tidak ditemukan.');
  const proc = await ensureSessionProcessStarted(sess);
  if (!proc.stdin || proc.stdin.destroyed) {
    throw new Error('Aliran input FFmpeg telah berhenti.');
  }

  let offset = 0;
  let framesWritten = 0;
  while (offset + 4 <= packedFrames.length) {
    const frameLen = packedFrames.readUInt32LE(offset);
    offset += 4;
    if (frameLen <= 0 || offset + frameLen > packedFrames.length) {
      throw new Error('Paket frame JPEG tidak valid.');
    }
    const frameBuf = packedFrames.subarray(offset, offset + frameLen);
    offset += frameLen;
    if (!proc.stdin.write(frameBuf)) {
      await new Promise<void>((resolve, reject) => {
        proc.stdin!.once('drain', resolve);
        proc.stdin!.once('error', reject);
      });
    }
    framesWritten++;
  }
  return { framesWritten };
}

export async function finishFfmpegRenderSession(
  sessionId: string
): Promise<{ outputPath: string; sizeBytes: number; ext: 'mp4' | 'webm'; codecUsed: string }> {
  const sess = activeSessions.get(sessionId);
  if (!sess) throw new Error('Sesi render FFmpeg tidak ditemukan.');
  const proc = await ensureSessionProcessStarted(sess);
  if (proc.stdin && !proc.stdin.destroyed) {
    proc.stdin.end();
  }
  const code = sess.exitPromise ? await sess.exitPromise : 1;
  if (code !== 0 || !fs.existsSync(sess.outputPath)) {
    throw new Error(`FFmpeg gagal menyelesaikan render (kode ${code}): ${sess.stderrTail.slice(-280)}`);
  }
  const stat = await fs.promises.stat(sess.outputPath);
  return {
    outputPath: sess.outputPath,
    sizeBytes: stat.size,
    ext: sess.format,
    codecUsed: sess.codecUsed,
  };
}

export function getFfmpegRenderSession(sessionId: string): FfmpegRenderSession | undefined {
  return activeSessions.get(sessionId);
}

export async function disposeFfmpegRenderSession(sessionId: string): Promise<void> {
  const sess = activeSessions.get(sessionId);
  if (!sess) return;
  activeSessions.delete(sessionId);
  try {
    if (sess.proc && !sess.proc.killed) {
      sess.proc.kill('SIGKILL');
    }
  } catch {}
  await fs.promises.rm(sess.workDir, { recursive: true, force: true }).catch(() => {});
}
