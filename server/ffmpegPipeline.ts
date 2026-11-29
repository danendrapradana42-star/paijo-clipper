import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { getTierAddonProfile, type LocalAiTierId } from './desktopHardware';
import { getDesktopResourcePolicy } from './desktopVault';
import { probeSystemAiBinaries } from './localAi';

export const FFMPEG_WINDOWS_ESSENTIALS_URL =
  'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';

export interface FfmpegDownloadState {
  stage: 'idle' | 'downloading' | 'extracting' | 'done' | 'error';
  receivedBytes: number;
  totalBytes: number;
  pct: number;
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
      const res = await fetch(FFMPEG_WINDOWS_ESSENTIALS_URL, {
        redirect: 'follow',
        headers: { 'User-Agent': 'PaijoClip-FFmpeg-Installer' },
        signal: ctrl.signal,
      });
      if (!res.ok) {
        throw new Error(`Server unduhan FFmpeg mengembalikan HTTP ${res.status}`);
      }
      const totalBytes = Number(res.headers.get('content-length') || '0') || 0;
      ffmpegDownloadState = {
        stage: 'downloading',
        receivedBytes: 0,
        totalBytes,
        pct: 0,
        updatedAt: Date.now(),
      };

      const chunks: Buffer[] = [];
      let receivedBytes = 0;
      if (!res.body) {
        const buf = Buffer.from(await res.arrayBuffer());
        chunks.push(buf);
        receivedBytes = buf.length;
      } else {
        const reader = res.body.getReader();
        while (true) {
          if (ctrl.signal.aborted) {
            await reader.cancel().catch(() => {});
            throw new Error('Unduhan FFmpeg dibatalkan.');
          }
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.length > 0) {
            const b = Buffer.from(value);
            chunks.push(b);
            receivedBytes += b.length;
            const pct = totalBytes > 0 ? Math.min(92, Math.round((receivedBytes / totalBytes) * 92)) : 35;
            ffmpegDownloadState = {
              stage: 'downloading',
              receivedBytes,
              totalBytes,
              pct,
              updatedAt: Date.now(),
            };
          }
        }
      }

      if (ctrl.signal.aborted) throw new Error('Unduhan FFmpeg dibatalkan.');
      ffmpegDownloadState = {
        stage: 'extracting',
        receivedBytes,
        totalBytes: totalBytes || receivedBytes,
        pct: 94,
        updatedAt: Date.now(),
      };

      const zipBuf = Buffer.concat(chunks);
      await fs.promises.writeFile(tmpZipPath, zipBuf);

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

function selectHardwareOrFastCodec(
  format: 'mp4' | 'webm',
  accelerators: string[],
  tierId: LocalAiTierId = 'tier_optimal_16g_4g'
): { videoArgs: string[]; audioArgs: string[]; codecLabel: string } {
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
    };
  }

  const acc = new Set(accelerators.map((a) => a.toLowerCase()));
  if (acc.has('cuda') || acc.has('nvenc')) {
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
      codecLabel: `FFmpeg NVENC ${profile.ffmpegNvencPreset.toUpperCase()} (${tierName})`,
    };
  }
  if (acc.has('qsv')) {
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
  const bins = await probeSystemAiBinaries();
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
    activeTier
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
  const bins = await probeSystemAiBinaries();
  const { videoArgs, audioArgs } = selectHardwareOrFastCodec(
    sess.format,
    bins.ffmpeg.accelerators || [],
    sess.tierId
  );

  const args: string[] = [
    '-y',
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
  args.push('-vf', `scale=${sess.width}:${sess.height}:flags=lanczos`);
  args.push(...videoArgs);
  if (sess.audioPath && fs.existsSync(sess.audioPath)) {
    args.push(...audioArgs, '-shortest');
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
