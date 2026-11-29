import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const BIN_DIR = path.resolve(process.cwd(), 'electron', 'resources', 'bin');
const WHISPER_DIR = path.join(BIN_DIR, 'whisper');
const MODELS_DIR = path.join(BIN_DIR, 'models');

const FFMPEG_URL = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
const WHISPER_CLI_URL = 'https://github.com/ggml-org/whisper.cpp/releases/latest/download/whisper-bin-x64.zip';
const WHISPER_MODEL_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin';

async function downloadBuffer(url, label) {
  console.log(`[addons] Mengunduh ${label}...`);
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'PaijoClip-Bundle-Preparer' },
  });
  if (!res.ok) {
    throw new Error(`Gagal mengunduh ${label} (HTTP ${res.status})`);
  }
  const arr = await res.arrayBuffer();
  return Buffer.from(arr);
}

async function ensureFfmpeg() {
  const ffmpegOut = path.join(BIN_DIR, 'ffmpeg.exe');
  const ffprobeOut = path.join(BIN_DIR, 'ffprobe.exe');
  if (fs.existsSync(ffmpegOut) && fs.existsSync(ffprobeOut)) {
    console.log('[addons] ffmpeg.exe & ffprobe.exe sudah ada.');
    return;
  }
  const zipBuf = await downloadBuffer(FFMPEG_URL, 'FFmpeg + FFprobe Windows');
  const zip = await JSZip.loadAsync(zipBuf);
  const ffmpegEntry = Object.keys(zip.files).find((n) => /(^|\/)ffmpeg\.exe$/i.test(n));
  const ffprobeEntry = Object.keys(zip.files).find((n) => /(^|\/)ffprobe\.exe$/i.test(n));
  if (!ffmpegEntry) throw new Error('ffmpeg.exe tidak ditemukan di arsip.');
  await fs.promises.writeFile(ffmpegOut, await zip.files[ffmpegEntry].async('nodebuffer'));
  if (ffprobeEntry) {
    await fs.promises.writeFile(ffprobeOut, await zip.files[ffprobeEntry].async('nodebuffer'));
  }
  console.log('[addons] ffmpeg.exe & ffprobe.exe siap.');
}

async function ensureYtDlp() {
  const out = path.join(BIN_DIR, 'yt-dlp.exe');
  if (fs.existsSync(out)) {
    console.log('[addons] yt-dlp.exe sudah ada.');
    return;
  }
  const buf = await downloadBuffer(YTDLP_URL, 'yt-dlp.exe');
  await fs.promises.writeFile(out, buf);
  console.log('[addons] yt-dlp.exe siap.');
}

async function ensureWhisperCli() {
  const outExe = path.join(WHISPER_DIR, 'whisper-cli.exe');
  if (fs.existsSync(outExe)) {
    console.log('[addons] whisper-cli.exe sudah ada.');
    return;
  }
  await fs.promises.mkdir(WHISPER_DIR, { recursive: true });
  const zipBuf = await downloadBuffer(WHISPER_CLI_URL, 'Whisper CLI Windows');
  const zip = await JSZip.loadAsync(zipBuf);
  let count = 0;
  for (const name of Object.keys(zip.files)) {
    const entry = zip.files[name];
    if (entry.dir) continue;
    const base = path.basename(name);
    if (!/\.(exe|dll)$/i.test(base)) continue;
    const target = path.resolve(WHISPER_DIR, base);
    if (!target.startsWith(WHISPER_DIR + path.sep)) continue;
    await fs.promises.writeFile(target, await entry.async('nodebuffer'));
    count += 1;
  }
  if (!fs.existsSync(outExe)) {
    throw new Error('whisper-cli.exe tidak ditemukan di arsip.');
  }
  console.log(`[addons] Whisper CLI siap (${count} file).`);
}

async function ensureWhisperModel() {
  const out = path.join(MODELS_DIR, 'ggml-tiny.bin');
  if (fs.existsSync(out)) {
    console.log('[addons] ggml-tiny.bin sudah ada.');
    return;
  }
  await fs.promises.mkdir(MODELS_DIR, { recursive: true });
  const buf = await downloadBuffer(WHISPER_MODEL_URL, 'Whisper Model ggml-tiny.bin');
  await fs.promises.writeFile(out, buf);
  console.log('[addons] ggml-tiny.bin siap.');
}

async function main() {
  await fs.promises.mkdir(BIN_DIR, { recursive: true });
  await ensureFfmpeg();
  await ensureYtDlp();
  await ensureWhisperCli();
  await ensureWhisperModel();
  console.log('[addons] Semua addon desktop Windows berhasil disiapkan di electron/resources/bin');
}

main().catch((err) => {
  console.error('[addons] Gagal menyiapkan addon desktop:', err);
  process.exit(1);
});
