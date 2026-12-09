import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const BIN_DIR = path.resolve(process.cwd(), 'electron', 'resources', 'bin');
const WHISPER_DIR = path.join(BIN_DIR, 'whisper');
const MODELS_DIR = path.join(BIN_DIR, 'models');

const FFMPEG_MIRRORS = [
  'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
  'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
];
const YTDLP_MIRRORS = [
  'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
];
// Tag v1.9.3–v1.9.6 di whisper.cpp hanya berisi source tarball (0 binary asset); gunakan build tag bNNNN atau release ber-asset
const WHISPER_PINNED_TAGS = ['b5907', 'b5454', 'b5130', 'v1.9.2'];
const WHISPER_MODEL_MIRRORS = [
  'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
  'https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
];

async function resolveWhisperCliMirrors() {
  const urls = [];
  try {
    const res = await fetch('https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=12', {
      headers: { 'User-Agent': 'PaijoClip-Bundle-Preparer', Accept: 'application/vnd.github+json' },
    });
    if (res.ok) {
      const releases = await res.json();
      for (const rel of Array.isArray(releases) ? releases : []) {
        if (rel?.draft || !Array.isArray(rel?.assets) || rel.assets.length === 0) continue;
        const x64 = rel.assets.find((a) => a?.name === 'whisper-bin-x64.zip' && a?.browser_download_url);
        if (x64) urls.push(x64.browser_download_url);
        const blas = rel.assets.find((a) => a?.name === 'whisper-blas-bin-x64.zip' && a?.browser_download_url);
        if (blas) urls.push(blas.browser_download_url);
      }
    }
  } catch {
    // Fallback to pinned tags below
  }
  for (const tag of WHISPER_PINNED_TAGS) {
    urls.push(`https://github.com/ggml-org/whisper.cpp/releases/download/${tag}/whisper-bin-x64.zip`);
    urls.push(`https://github.com/ggml-org/whisper.cpp/releases/download/${tag}/whisper-blas-bin-x64.zip`);
  }
  return Array.from(new Set(urls));
}

async function downloadBufferFromMirrors(urls, label, minBytes = 100_000) {
  let lastError = null;
  for (const url of urls) {
    try {
      console.log(`[addons] Mengunduh ${label} (${url})...`);
      const res = await fetch(url, {
        redirect: 'follow',
        headers: { 'User-Agent': 'PaijoClip-Bundle-Preparer' },
      });
      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status} untuk ${url}`);
        console.warn(`[addons] Mirror dilewati (${res.status}): ${url}`);
        continue;
      }
      const arr = await res.arrayBuffer();
      const buf = Buffer.from(arr);
      if (buf.length < minBytes) {
        lastError = new Error(`Ukuran file terlalu kecil (${buf.length} byte) dari ${url}`);
        continue;
      }
      return buf;
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(
    `Gagal mengunduh ${label} dari semua mirror: ${lastError instanceof Error ? lastError.message : String(lastError)}`
  );
}

async function ensureFfmpeg() {
  const ffmpegOut = path.join(BIN_DIR, 'ffmpeg.exe');
  const ffprobeOut = path.join(BIN_DIR, 'ffprobe.exe');
  if (fs.existsSync(ffmpegOut) && fs.existsSync(ffprobeOut)) {
    console.log('[addons] ffmpeg.exe & ffprobe.exe sudah ada.');
    return;
  }
  const zipBuf = await downloadBufferFromMirrors(FFMPEG_MIRRORS, 'FFmpeg + FFprobe Windows', 15_000_000);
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
  const buf = await downloadBufferFromMirrors(YTDLP_MIRRORS, 'yt-dlp.exe', 2_000_000);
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
  const whisperMirrors = await resolveWhisperCliMirrors();
  const zipBuf = await downloadBufferFromMirrors(whisperMirrors, 'Whisper CLI Windows', 500_000);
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
  const buf = await downloadBufferFromMirrors(
    WHISPER_MODEL_MIRRORS,
    'Whisper Model ggml-tiny.bin',
    65_000_000
  );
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
