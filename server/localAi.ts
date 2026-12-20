import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { AiTheme } from '../src/types/clipper';
import {
  computeResourceBudget,
  getTierAddonProfile,
  scanDesktopHardware,
  type LocalAiTierId,
} from './desktopHardware';
import { getActiveDesktopGeminiKey, getDesktopResourcePolicy } from './desktopVault';
import {
  EMBEDDED_LLAMA_ENDPOINT,
  ensureEmbeddedLlamaServerRunning,
  getEmbeddedLlmStatus,
} from './localLlmRuntime';
import {
  STICKMAN_LOCAL_LLM_RULES,
  buildStructuredStickmanScenePrompt,
  deriveCharacterSheetFromScript,
} from '../src/utils/stickmanPromptKnowledge';

const execFileAsync = promisify(execFile);

export type LocalAiProvider =
  | 'local_auto'
  | 'local_builtin'
  | 'local_ollama'
  | 'local_openai'
  | 'gemini';

export interface GeneratedSceneItem {
  index: number;
  visualTitle: string;
  narration: string;
  captionText: string;
  imagePrompt: string;
  durationSec: number;
  timestampLabel: string;
}

export interface LocalBinaryStatus {
  available: boolean;
  command?: string;
  binaryName?: string;
  version?: string;
  optimized?: boolean;
  accelerators?: string[];
  encoders?: string[];
}

export interface GpuExecutionMetadata {
  usedGpu: boolean;
  backendUsed: string;
  gpuOffloadLayers: number;
  fallbackReason?: string;
}

export interface LocalWhisperModelStatus {
  available: boolean;
  path?: string;
  name?: string;
}

export interface LocalSystemBinaries {
  ffmpeg: LocalBinaryStatus;
  whisper: LocalBinaryStatus;
  whisperModel?: LocalWhisperModelStatus;
}

export interface LocalAiEngineStatus {
  builtinStory: { available: boolean; label: string };
  ollama: { available: boolean; endpoint: string; models: string[] };
  openaiLocal: { available: boolean; endpoint: string; models: string[] };
  cloudGemini: { available: boolean };
  binaries: LocalSystemBinaries;
}

function buildBinaryCandidates(names: string[], customPath?: string): string[] {
  const dirs = [
    process.env.PAIJO_EXE_DIR || '',
    process.env.PAIJO_USER_DATA || '',
    process.env.PAIJO_RESOURCES_DIR || '',
    process.env.PAIJO_APP_ROOT || '',
    process.cwd(),
  ].filter(Boolean);

  const out: string[] = [];
  const seen = new Set<string>();
  const addCandidate = (p: string) => {
    const trimmed = String(p || '').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  };

  const cleanCustom = String(customPath || '').trim().replace(/^["']|["']$/g, '');
  if (cleanCustom) {
    addCandidate(cleanCustom);
    for (const name of names) {
      const exeName = process.platform === 'win32' && !name.endsWith('.exe') ? `${name}.exe` : name;
      addCandidate(path.join(cleanCustom, exeName));
      if (exeName !== name) {
        addCandidate(path.join(cleanCustom, name));
      }
    }
  }

  for (const dir of dirs) {
    for (const name of names) {
      const exeName = process.platform === 'win32' && !name.endsWith('.exe') ? `${name}.exe` : name;
      addCandidate(path.join(dir, exeName));
      addCandidate(path.join(dir, 'bin', exeName));
      addCandidate(path.join(dir, 'bin', 'whisper', exeName));
      addCandidate(path.join(dir, 'bin', 'whisper', 'Release', exeName));
      addCandidate(path.join(dir, 'bin', 'whisper', 'whisper-bin-ubuntu-x64', exeName));
      addCandidate(path.join(dir, 'bin', 'whisper', 'whisper-bin-ubuntu-arm64', exeName));
      addCandidate(path.join(dir, 'whisper', exeName));
    }
  }
  for (const name of names) {
    if (process.platform === 'win32' && !name.endsWith('.exe')) {
      addCandidate(`${name}.exe`);
    }
    addCandidate(name);
  }
  return out;
}

function getWhisperModelSearchDirs(): string[] {
  return [
    process.env.PAIJO_USER_DATA || '',
    process.env.PAIJO_EXE_DIR || '',
    process.env.PAIJO_RESOURCES_DIR || '',
    process.env.PAIJO_APP_ROOT || '',
    process.cwd(),
  ].filter(Boolean);
}

const ALL_WHISPER_MODELS_ORDERED = [
  'ggml-tiny.bin',
  'ggml-base.bin',
  'ggml-small.bin',
  'ggml-medium.bin',
];

export function findExactWhisperCppModelPath(modelFileName: string): string | null {
  const cleanName = path.basename(String(modelFileName || '').trim());
  if (!cleanName) return null;
  for (const dir of getWhisperModelSearchDirs()) {
    for (const candidate of [
      path.join(dir, 'bin', 'models', cleanName),
      path.join(dir, 'models', cleanName),
    ]) {
      try {
        if (
          fs.existsSync(candidate) &&
          fs.statSync(candidate).isFile() &&
          fs.statSync(candidate).size > 1_000_000
        ) {
          return candidate;
        }
      } catch {
        // ignore
      }
    }
  }
  return null;
}

export function listInstalledWhisperCppModels(): string[] {
  const found: string[] = [];
  for (const model of ALL_WHISPER_MODELS_ORDERED) {
    if (findExactWhisperCppModelPath(model)) {
      found.push(model);
    }
  }
  return found;
}

export function findWhisperCppModelPath(preferredModelFile?: string): string | null {
  const envPath = String(process.env.WHISPER_CPP_MODEL || '').trim();
  if (!preferredModelFile && envPath && fs.existsSync(envPath)) {
    try {
      if (fs.statSync(envPath).size > 1_000_000) return envPath;
    } catch {}
  }

  let searchOrder: string[];
  if (preferredModelFile && ALL_WHISPER_MODELS_ORDERED.includes(preferredModelFile)) {
    const idx = ALL_WHISPER_MODELS_ORDERED.indexOf(preferredModelFile);
    const sameOrSmaller = ALL_WHISPER_MODELS_ORDERED.slice(0, idx + 1).reverse();
    const larger = ALL_WHISPER_MODELS_ORDERED.slice(idx + 1);
    searchOrder = [...sameOrSmaller, ...larger];
  } else {
    searchOrder = [...ALL_WHISPER_MODELS_ORDERED].reverse();
  }

  for (const model of searchOrder) {
    const exact = findExactWhisperCppModelPath(model);
    if (exact) return exact;
  }

  if (envPath && fs.existsSync(envPath)) {
    try {
      if (fs.statSync(envPath).size > 1_000_000) return envPath;
    } catch {}
  }
  return null;
}

async function probeFfmpegBinary(customPath?: string): Promise<LocalBinaryStatus> {
  if (process.env.VERCEL) {
    return { available: false, optimized: false, accelerators: [] };
  }
  const candidates = buildBinaryCandidates(['ffmpeg'], customPath);
  for (const cmd of candidates) {
    const isPathCandidate = path.isAbsolute(cmd) || cmd.includes(path.sep) || cmd.includes('/');
    if (isPathCandidate) {
      try {
        if (!fs.existsSync(cmd) || !fs.statSync(cmd).isFile()) continue;
      } catch {
        continue;
      }
    }
    try {
      const { stdout } = await execFileAsync(cmd, ['-version'], { timeout: 1400 });
      const firstLine = String(stdout || '').split(/\r?\n/)[0] || '';
      const verMatch = /ffmpeg version\s+([^\s]+)/i.exec(firstLine);
      const version = verMatch ? verMatch[1] : undefined;

      let accelerators: string[] = [];
      try {
        const hw = await execFileAsync(cmd, ['-hide_banner', '-hwaccels'], { timeout: 1200 });
        accelerators = String(hw.stdout || '')
          .split(/\r?\n/)
          .map((l) => l.trim().toLowerCase())
          .filter((l) => l && !l.includes('hardware acceleration methods'));
      } catch {
        accelerators = [];
      }

      let encoders: string[] = [];
      try {
        const encOut = await execFileAsync(cmd, ['-hide_banner', '-encoders'], { timeout: 1400 });
        const hwEncoderRx =
          /\b(h264_nvenc|hevc_nvenc|h264_amf|hevc_amf|h264_qsv|hevc_qsv|h264_videotoolbox|hevc_videotoolbox|h264_vaapi|hevc_vaapi|h264_v4l2m2m|h264_mf|h264_omx)\b/gi;
        const foundEnc = new Set<string>();
        for (const m of String(encOut.stdout || '').matchAll(hwEncoderRx)) {
          foundEnc.add(m[1].toLowerCase());
        }
        encoders = Array.from(foundEnc);
      } catch {
        encoders = [];
      }

      const hwAccelPriority = [
        'cuda',
        'nvenc',
        'amf',
        'qsv',
        'd3d11va',
        'dxva2',
        'videotoolbox',
        'vaapi',
        'vulkan',
        'rocm',
      ];
      const hasHw = accelerators.some((a) => hwAccelPriority.includes(a)) || encoders.length > 0;
      const hasSimd = /--enable-(avx|sse|libx264|libvpx|gpl)/i.test(stdout || '');

      return {
        available: true,
        binaryName: path.basename(cmd),
        command: cmd,
        version,
        optimized: hasHw || hasSimd,
        accelerators: accelerators.slice(0, 12),
        encoders: encoders.slice(0, 12),
      };
    } catch {
      // try next candidate
    }
  }
  return { available: false, optimized: false, accelerators: [], encoders: [] };
}

function buildBinarySpawnEnv(cmd: string): NodeJS.ProcessEnv {
  if (process.platform !== 'linux') return process.env;
  const cmdDir = path.isAbsolute(cmd) || cmd.includes(path.sep) ? path.dirname(path.resolve(cmd)) : '';
  if (!cmdDir) return process.env;
  const prevLd = process.env.LD_LIBRARY_PATH ? `:${process.env.LD_LIBRARY_PATH}` : '';
  return {
    ...process.env,
    LD_LIBRARY_PATH: `${cmdDir}${prevLd}`,
  };
}

async function probeWhisperBinary(customPath?: string): Promise<LocalBinaryStatus> {
  if (process.env.VERCEL) {
    return { available: false };
  }
  const names = ['whisper-cli', 'whisper-cpp', 'whisper', 'faster-whisper'];
  const candidates = buildBinaryCandidates(names, customPath);
  for (const cmd of candidates) {
    const isPathCandidate = path.isAbsolute(cmd) || cmd.includes(path.sep) || cmd.includes('/');
    if (isPathCandidate) {
      try {
        if (!fs.existsSync(cmd) || !fs.statSync(cmd).isFile()) continue;
      } catch {
        continue;
      }
    }
    const spawnEnv = buildBinarySpawnEnv(cmd);
    for (const flag of ['--version', '-h']) {
      try {
        const { stdout, stderr } = await execFileAsync(cmd, [flag], {
          timeout: 1800,
          env: spawnEnv,
        });
        const output = `${stdout || ''}\n${stderr || ''}`.trim();
        const verMatch = /(\d+\.\d+(?:\.\d+)?)/.exec(output);
        return {
          available: true,
          binaryName: path.basename(cmd),
          command: cmd,
          version: verMatch ? verMatch[1] : undefined,
          optimized: /whisper-cli|whisper-cpp|faster-whisper/i.test(cmd) || /cuda|gpu|cublas|metal|avx/i.test(output),
        };
      } catch {
        // try next flag / candidate
      }
    }
  }
  return { available: false };
}

let binariesCache: { key: string; expiresAt: number; data: LocalSystemBinaries } | null = null;

export async function probeSystemAiBinaries(
  options: boolean | { forceRefresh?: boolean; ffmpegPath?: string; whisperPath?: string } = false
): Promise<LocalSystemBinaries> {
  if (process.env.VERCEL) {
    return {
      ffmpeg: { available: false, optimized: false, accelerators: [] },
      whisper: { available: false },
      whisperModel: { available: false },
    };
  }
  const opts = typeof options === 'boolean' ? { forceRefresh: options } : options;
  const ffmpegPath = String(opts.ffmpegPath || '').trim();
  const whisperPath = String(opts.whisperPath || '').trim();
  const cacheKey = `${ffmpegPath}|${whisperPath}`;

  if (!opts.forceRefresh && binariesCache && binariesCache.key === cacheKey && binariesCache.expiresAt > Date.now()) {
    return binariesCache.data;
  }
  const [ffmpeg, whisper] = await Promise.all([
    probeFfmpegBinary(ffmpegPath || undefined),
    probeWhisperBinary(whisperPath || undefined),
  ]);
  const modelPath = findWhisperCppModelPath();
  const whisperModel: LocalWhisperModelStatus = modelPath
    ? { available: true, path: modelPath, name: path.basename(modelPath) }
    : { available: false };
  const data = { ffmpeg, whisper, whisperModel };
  binariesCache = { key: cacheKey, expiresAt: Date.now() + 60_000, data };
  return data;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<T> {
  if (externalSignal?.aborted) {
    const abortErr = new Error('Permintaan AI dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }
  const ctrl = new AbortController();
  const onExternalAbort = () => ctrl.abort();
  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}${txt ? `: ${txt.slice(0, 140)}` : ''}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function probeLocalAiEngines(
  customOpenAiUrl?: string,
  options: boolean | { forceRefresh?: boolean; ffmpegPath?: string; whisperPath?: string } = false
): Promise<LocalAiEngineStatus> {
  const ollamaEndpoint = (process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const openAiCandidates = [
    customOpenAiUrl ? customOpenAiUrl.replace(/\/+$/, '') : '',
    process.env.LOCAL_OPENAI_URL ? process.env.LOCAL_OPENAI_URL.replace(/\/+$/, '') : '',
    'http://127.0.0.1:1234/v1',
    'http://127.0.0.1:8080/v1',
  ].filter(Boolean);

  const probeOllama = async () => {
    try {
      const data = await fetchJsonWithTimeout<{ models?: Array<{ name?: string; model?: string }> }>(
        `${ollamaEndpoint}/api/tags`,
        { method: 'GET' },
        900
      );
      const models = (data.models || [])
        .map((m) => String(m.name || m.model || '').trim())
        .filter(Boolean);
      return { available: true, models };
    } catch {
      return { available: false, models: [] as string[] };
    }
  };

  const probeOpenAi = async () => {
    for (const ep of openAiCandidates) {
      try {
        const cleanEp = ep.endsWith('/v1') ? ep : `${ep}/v1`;
        const data = await fetchJsonWithTimeout<{ data?: Array<{ id?: string }> }>(
          `${cleanEp}/models`,
          { method: 'GET' },
          900
        );
        const models = (data.data || []).map((m) => String(m.id || '').trim()).filter(Boolean);
        return { available: true, endpoint: cleanEp, models };
      } catch {
        // Try next candidate
      }
    }
    return {
      available: false,
      endpoint: openAiCandidates[0] || 'http://127.0.0.1:1234/v1',
      models: [] as string[],
    };
  };

  const [ollamaRes, openAiRes, binaries] = await Promise.all([
    probeOllama(),
    probeOpenAi(),
    probeSystemAiBinaries(options),
  ]);

  const embeddedLlm = getEmbeddedLlmStatus();
  const effectiveOpenAi =
    openAiRes.available
      ? openAiRes
      : embeddedLlm.available
        ? {
            available: true,
            endpoint: embeddedLlm.running ? embeddedLlm.endpoint : EMBEDDED_LLAMA_ENDPOINT,
            models: embeddedLlm.models.map((m) => m.alias),
          }
        : openAiRes;

  const cloudGemini = Boolean(
    (!process.env.VERCEL && getActiveDesktopGeminiKey()) ||
      (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY')
  );

  return {
    builtinStory: {
      available: true,
      label: 'Paijo Built-in Story AI (Offline)',
    },
    ollama: {
      available: ollamaRes.available,
      endpoint: ollamaEndpoint,
      models: ollamaRes.models,
    },
    openaiLocal: {
      available: effectiveOpenAi.available,
      endpoint: effectiveOpenAi.endpoint,
      models: effectiveOpenAi.models,
    },
    cloudGemini: { available: cloudGemini },
    binaries,
  };
}

async function resolveLiveOpenAiEndpoint(
  rawEndpoint: string,
  opts?: { preferredModel?: string; resourceLimit?: LocalLlmResourceLimit }
): Promise<{
  endpoint: string;
  model?: string;
  usedGpu?: boolean;
  backendUsed?: string;
  gpuOffloadLayers?: number;
  gpuFallbackReason?: string;
}> {
  const trimmed = String(rawEndpoint || '').trim();
  const embeddedStatus = getEmbeddedLlmStatus();
  if (trimmed === EMBEDDED_LLAMA_ENDPOINT || (!trimmed && embeddedStatus.available)) {
    const live = await ensureEmbeddedLlamaServerRunning({
      preferredModel: opts?.preferredModel,
      numCtx: opts?.resourceLimit?.numCtx,
      numThread: opts?.resourceLimit?.numThread,
      numGpu: opts?.resourceLimit?.numGpu,
    });
    return {
      endpoint: live.endpoint,
      model: live.model,
      usedGpu: live.usedGpu,
      backendUsed: live.backendUsed,
      gpuOffloadLayers: live.gpuOffloadLayers,
      gpuFallbackReason: live.gpuFallbackReason,
    };
  }
  const cleanEp = (trimmed || process.env.LOCAL_OPENAI_URL || 'http://127.0.0.1:1234/v1').replace(/\/+$/, '');
  return { endpoint: cleanEp.endsWith('/v1') ? cleanEp : `${cleanEp}/v1` };
}

function extractKeywords(prompt: string, maxWords = 4): string[] {
  const stop = new Set([
    'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'dengan', 'pada', 'adalah', 'atau',
    'dalam', 'secara', 'tentang', 'cara', 'panduan', 'lengkap', 'membuat', 'membangun',
    'the', 'and', 'for', 'with', 'how', 'to', 'guide', 'complete', 'about', 'from',
    'into', 'your', 'that', 'this', 'agar', 'serta', 'beserta', 'oleh',
  ]);
  const words = prompt
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !stop.has(w.toLowerCase()));
  const uniq: string[] = [];
  for (const w of words) {
    if (!uniq.some((u) => u.toLowerCase() === w.toLowerCase())) {
      uniq.push(w);
    }
    if (uniq.length >= maxWords) break;
  }
  return uniq;
}

function capitalizeTitle(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Topik Pilihan';
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

interface SceneBlueprint {
  title: string;
  narration: string;
  visualCue: string;
}

function buildIndonesianStoryActs(
  topic: string,
  shortTopic: string,
  kw: string[],
  videoType: string,
  theme: AiTheme
): SceneBlueprint[] {
  const k1 = kw[0] || shortTopic;
  const k2 = kw[1] || 'strategi inti';
  const k3 = kw[2] || 'konsistensi eksekusi';
  const k4 = kw[3] || 'evaluasi hasil';

  const moodCue =
    theme === 'tech'
      ? 'antarmuka futuristik bernuansa biru neon dan garis data presisi'
      : theme === 'editorial'
        ? 'tipografi majalah modern berlatar gelap kontras tinggi'
        : theme === 'minimal'
          ? 'komposisi minimalis bersih dengan fokus ruang negatif'
          : 'pencahayaan sinematik dramatis dengan kedalaman ruang tajam';

  if (videoType === 'finance') {
    return [
      {
        title: `Realita Pahit Soal ${capitalizeTitle(k1)}`,
        narration: `Banyak orang merasa penghasilan mereka selalu habis tanpa jejak setiap akhir bulan. Padahal masalah utamanya sering kali bukan soal besar kecilnya pemasukan, melainkan cara kita menata ${topic} sejak hari pertama menerima uang.`,
        visualCue: `Grafik arus kas menurun berubah menjadi sorotan angka kunci, ${moodCue}`,
      },
      {
        title: 'Kenapa Kebiasaan Lama Menghambat',
        narration: `Selama pola pikir lama masih dipertahankan, kenaikan gaji hanya akan diikuti kenaikan gaya hidup. Sebelum melangkah lebih jauh ke teknik ${k2}, kita perlu membongkar jebakan pengeluaran impulsif yang terlihat kecil tetapi menggerogoti tabungan.`,
        visualCue: `Ilustrasi kebocoran anggaran harian secara visual, ${moodCue}`,
      },
      {
        title: 'Peta Jalan Finansial Dari Nol',
        narration: `Hari ini kita akan membedah kerangka praktis mengenai ${topic} dalam langkah yang terukur. Tidak perlu modal besar atau rumus rumit, karena yang paling menentukan adalah sistem otomatis yang bekerja bahkan saat Anda sibuk.`,
        visualCue: `Diagram alur 4 pilar pengelolaan dana pribadi, ${moodCue}`,
      },
      {
        title: 'Langkah 1: Audit Arus Kas 7 Hari',
        narration: `Mulailah dengan mencatat setiap rupiah yang keluar selama satu minggu penuh. Anda akan terkejut melihat berapa persen dana yang lari ke pos tidak prioritas dibandingkan kebutuhan pokok dan pengembangan ${k1}.`,
        visualCue: `Tampilan daftar kategori pengeluaran dengan persentase, ${moodCue}`,
      },
      {
        title: 'Rumus Alokasi Yang Realistis',
        narration: `Lupakan rasio kaku yang sulit dijalankan di dunia nyata. Gunakan pembagian fleksibel antara kebutuhan hidup, dana darurat, dan porsi ${k2} yang langsung dipisahkan di rekening berbeda begitu gaji masuk.`,
        visualCue: `Tiga kantong alokasi dana beranimasi rapi, ${moodCue}`,
      },
      {
        title: 'Membangun Benteng Dana Darurat',
        narration: `Sebelum mengejar imbal hasil tinggi, pastikan Anda punya penyangga minimal tiga bulan biaya hidup. Dana darurat menjaga rencana ${topic} Anda tetap aman ketika ada kebutuhan mendadak tanpa harus berutang konsumtif.`,
        visualCue: `Perisai pelindung di atas ilustrasi tabungan stabil, ${moodCue}`,
      },
      {
        title: 'Studi Kasus: Gaji Pas-Pasan',
        narration: `Bayangkan seseorang dengan pendapatan setara upah minimum kota besar. Dengan memangkas langganan pasif dan menerapkan aturan tunggu dua puluh empat jam sebelum belanja, ia berhasil menyisihkan dua belas persen pendapatan secara rutin.`,
        visualCue: `Simulasi pertumbuhan saldo bulanan dari nol, ${moodCue}`,
      },
      {
        title: 'Membedakan Aset Dan Kewajiban',
        narration: `Prinsip terpenting dalam ${k1} adalah memahami apa yang menambah arus kas masuk dan apa yang diam-diam menyedot biaya perawatan. Keputusan pembelian besar selalu dinilai dari dampaknya lima tahun ke depan.`,
        visualCue: `Perbandingan neraca aset produktif vs beban cicilan, ${moodCue}`,
      },
      {
        title: 'Automasi Sebelum Mengeluarkan Uang',
        narration: `Jangan menunggu sisa uang di akhir bulan untuk berinvestasi pada ${k3}. Atur transfer otomatis tepat satu hari setelah tanggal gajian agar disiplin terbentuk oleh sistem, bukan mengandalkan motivasi sesaat.`,
        visualCue: `Roda gigi sistem transfer otomatis terhubung ke portofolio, ${moodCue}`,
      },
      {
        title: 'Mengelola Utang Secara Cerdas',
        narration: `Jika masih ada cicilan berbunga tinggi, prioritaskan metode pelunasan terstruktur dari bunga terbesar atau saldo terkecil. Setiap utang yang lunas langsung membebaskan arus kas untuk mempercepat target ${topic}.`,
        visualCue: `Grafik penurunan beban cicilan berjenjang, ${moodCue}`,
      },
      {
        title: 'Meningkatkan Nilai Keterampilan Diri',
        narration: `Berhemat punya batas bawah, sedangkan meningkatkan kapasitas penghasilan tidak punya batas atas. Sisihkan sebagian anggaran belajar untuk mengasah keahlian yang relevan dengan industri dan memperkuat ${k4}.`,
        visualCue: `Tangga peningkatan kompetensi dan pendapatan, ${moodCue}`,
      },
      {
        title: 'Menghindari Efek FOMO Investasi',
        narration: `Banyak pemula kehilangan hasil kerja keras bertahun-tahun karena tergoda janji keuntungan instan. Selalu pahami instrumen yang Anda pilih, cek profil risikonya, dan sesuaikan dengan jangka waktu tujuan finansial Anda.`,
        visualCue: `Peringatan grafik volatilitas ekstrem vs pertumbuhan stabil, ${moodCue}`,
      },
      {
        title: 'Kekuatan Efek Majemuk Jangka Panjang',
        narration: `Perubahan kecil yang dilakukan konsisten jauh lebih dahsyat daripada langkah besar yang cuma bertahan dua minggu. Ketika imbal hasil ikut menghasilkan nilai baru, kurva pertumbuhan akan menanjak tajam di tahun kelima dan seterusnya.`,
        visualCue: `Kurva eksponensial jangka panjang berwarna kontras, ${moodCue}`,
      },
      {
        title: 'Review Bulanan Dalam 15 Menit',
        narration: `Luangkan waktu singkat di akhir bulan untuk meninjau progres ${topic}. Cek pos mana yang melebihi batas, rayakan target kecil yang tercapai, lalu sesuaikan rencana bulan berikutnya tanpa menyalahkan diri sendiri.`,
        visualCue: `Checklist evaluasi bulanan yang terstruktur, ${moodCue}`,
      },
      {
        title: 'Menjaga Keseimbangan Hidup',
        narration: `Tujuan mengatur keuangan bukanlah hidup serba kekurangan, melainkan membeli ketenangan pikiran dan kebebasan memilih. Sisakan ruang anggaran hiburan yang sehat agar perjalanan ${k1} terasa menyenangkan dan berkelanjutan.`,
        visualCue: `Ilustrasi keseimbangan kerja, tabungan, dan waktu santai, ${moodCue}`,
      },
      {
        title: 'Kesalahan Umum Saat Pendapatan Naik',
        narration: `Saat bonus atau kenaikan gaji datang, tahan keinginan langsung mengganti gaya hidup. Arahkan minimal setengah dari tambahan pendapatan tersebut untuk mempertebal aset agar kebebasan finansial makin cepat tercapai.`,
        visualCue: `Pembagian cerdas dana bonus tahunan, ${moodCue}`,
      },
      {
        title: 'Rencana Aksi Minggu Pertama',
        narration: `Agar materi ini tidak berhenti sebagai wawasan, lakukan tiga hal hari ini: pisahkan rekening tabungan, catat seluruh tagihan rutin, dan tentukan satu target ${k2} yang realistis dalam sembilan puluh hari ke depan.`,
        visualCue: `Tiga kartu aksi langsung untuk minggu pertama, ${moodCue}`,
      },
      {
        title: 'Komitmen Jangka Panjang Anda',
        narration: `Keberhasilan dalam ${topic} dibangun dari keputusan harian yang tampak sederhana. Mulai dari nominal yang sanggup Anda jaga hari ini, evaluasi tiap bulan, dan biarkan waktu bekerja memihak kepada konsistensi Anda.`,
        visualCue: `Penutup inspiratif dengan ringkasan poin utama, ${moodCue}`,
      },
    ];
  }

  if (videoType === 'prehistoric') {
    return [
      {
        title: `Misteri Di Balik ${capitalizeTitle(shortTopic)}`,
        narration: `Pernahkah Anda membayangkan bagaimana peristiwa besar dalam ${topic} mengubah arah sejarah manusia hingga hari ini? Di balik catatan buku pelajaran, tersimpan detail menakjubkan yang jarang diceritakan secara utuh.`,
        visualCue: `Siluet arsip sejarah dengan cahaya dramatis menembus kabut waktu, ${moodCue}`,
      },
      {
        title: 'Jejak Awal Yang Terlupakan',
        narration: `Semua berawal dari kondisi sosial dan geografi yang sangat berbeda dengan zaman modern. Para peneliti menemukan bahwa faktor ${k1} memainkan peran jauh lebih besar daripada yang selama ini diperkirakan.`,
        visualCue: `Peta kuno dan artefak penanda era awal, ${moodCue}`,
      },
      {
        title: 'Titik Balik Sebelum Krisis',
        narration: `Selama puluhan tahun ketegangan terus menumpuk di bawah permukaan. Keputusan kecil para tokoh kunci saat menghadapi kelangkaan dan perubahan ${k2} menjadi pemicu rangkaian peristiwa tak terduga.`,
        visualCue: `Garis waktu kronologis dengan penanda momen kritis, ${moodCue}`,
      },
      {
        title: 'Fakta Lapangan Dan Bukti Nyata',
        narration: `Catatan arsip kontemporer memperlihatkan betapa cepat situasi berubah ketika ${topic} memasuki fase puncaknya. Masyarakat saat itu harus beradaptasi dalam hitungan hari menghadapi tatanan baru.`,
        visualCue: `Rekonstruksi adegan sejarah berlatar arsitektur era tersebut, ${moodCue}`,
      },
      {
        title: 'Peran Tokoh Di Balik Layar',
        narration: `Bukan hanya pemimpin terkenal yang menentukan hasil akhir. Jaringan komunikasi, pengrajin, dan pemikir lokal turut menggerakkan roda perubahan melalui inovasi sederhana pada ${k3}.`,
        visualCue: `Potret siluet tokoh penggerak sejarah yang saling terhubung, ${moodCue}`,
      },
      {
        title: 'Mitos Populer Vs Realita Sejarah',
        narration: `Banyak kisah populer menyederhanakan fakta menjadi hitam dan putih. Padahal bukti arkeologis dan dokumen resmi menunjukkan dinamika negosiasi, kompromi, dan ketahanan luar biasa di tengah keterbatasan.`,
        visualCue: `Layar terbelah membandingkan mitos populer dan bukti dokumen, ${moodCue}`,
      },
      {
        title: 'Dampak Ekonomi Dan Budaya',
        narration: `Gelombang perubahan akibat ${topic} segera merembet ke jalur perdagangan, bahasa, hingga kebiasaan sehari-hari. Tradisi lama bercampur dengan gagasan baru membentuk warisan budaya yang bertahan berabad-abad.`,
        visualCue: `Rute jalur dagang dan pertukaran budaya antarkota, ${moodCue}`,
      },
      {
        title: 'Pelajaran Besar Untuk Era Modern',
        narration: `Ketika kita menengok kembali pola sejarah tersebut, tampak jelas bahwa ketangguhan sebuah peradaban selalu bertumpu pada kemampuan belajar dari krisis dan menjaga ${k4} untuk generasi berikutnya.`,
        visualCue: `Transisi visual dari masa lampau menuju lanskap kota modern, ${moodCue}`,
      },
    ];
  }

  if (videoType === 'pov') {
    return [
      {
        title: `Hari Pertama Memulai ${capitalizeTitle(shortTopic)}`,
        narration: `Bayangkan Anda terbangun di pagi hari dan memutuskan tidak lagi menunda perjalanan ${topic}. Rasanya campur aduk antara ragu dan bersemangat, karena langkah pertama selalu terlihat paling berat sebelum dijalani.`,
        visualCue: `Sudut pandang orang pertama menatap layar kerja di pagi hari, ${moodCue}`,
      },
      {
        title: 'Saat Keraguan Mulai Datang',
        narration: `Di minggu pertama, hampir semua terasa membingungkan. Anda membandingkan progres diri sendiri dengan orang lain yang sudah jauh di depan dalam hal ${k1}, hingga hampir menyerah di tengah jalan.`,
        visualCue: `Suasana ruangan sunyi dengan catatan kecil penuh coretan evaluasi, ${moodCue}`,
      },
      {
        title: 'Momen Mengubah Cara Pandang',
        narration: `Titik baliknya muncul saat Anda berhenti mengejar hasil instan dan mulai fokus membenahi satu kebiasaan harian terkait ${k2}. Dari situ beban terasa jauh lebih ringan dan arah langkah mulai terlihat jelas.`,
        visualCue: `Meja rapi dengan satu target prioritas yang dilingkari terang, ${moodCue}`,
      },
      {
        title: 'Tantangan Tak Terduga Di Minggu Ketiga',
        narration: `Tentu perjalanan ${topic} tidak selalu mulus. Ada hari ketika rencana berantakan dan energi habis. Bedanya, kali ini Anda memilih beristirahat sejenak lalu kembali melanjutkan ${k3} keesokan paginya.`,
        visualCue: `Kalender progres dengan tanda centang yang tetap berlanjut, ${moodCue}`,
      },
      {
        title: 'Hasil Kecil Yang Mengubah Segalanya',
        narration: `Memasuki bulan kedua, perubahan mulai terasa nyata dari hal-hal sederhana. Apa yang dulu terasa rumit kini berjalan otomatis, dan orang-orang terdekat mulai melihat dampak positif dari komitmen Anda pada ${k4}.`,
        visualCue: `Kilas balik perubahan dari hari pertama hingga progres stabil, ${moodCue}`,
      },
      {
        title: 'Pesan Untuk Diri Sendiri Hari Ini',
        narration: `Jika saat ini Anda berada di garis start ${topic}, percayalah bahwa Anda tidak harus sempurna untuk memulai. Cukup jalani satu langkah kecil hari ini, lalu ulangi besok hingga menjadi bagian dari diri Anda.`,
        visualCue: `Langkah kaki menuju cahaya pagi dengan teks pengingat utama, ${moodCue}`,
      },
    ];
  }

  // General Educational / Storytelling high-retention acts
  return [
    {
      title: `Hook: Kenapa ${capitalizeTitle(shortTopic)} Penting`,
      narration: `Pernahkah Anda merasa sudah berusaha keras mempelajari ${topic}, tetapi hasilnya tetap jalan di tempat? Ternyata sembilan dari sepuluh pemula melewatkan satu fondasi penting sebelum mulai praktik.`,
      visualCue: `Visual pembuka kontras tajam menyorot inti topik, ${moodCue}`,
    },
    {
      title: 'Kesalahpahaman Terbesar Pemula',
      narration: `Banyak orang mengira keberhasilan di bidang ${k1} hanya ditentukan oleh bakat atau alat mahal. Faktanya, pemahaman alur kerja yang benar jauh lebih menentukan daripada seberapa canggih perlengkapan yang dipakai.`,
      visualCue: `Perbandingan mitos vs fakta dengan tipografi tegas, ${moodCue}`,
    },
    {
      title: 'Peta Besar Materi Hari Ini',
      narration: `Dalam beberapa menit ke depan kita akan membahas ${topic} secara runtut dari dasar, studi kasus nyata, kesalahan yang sering menjebak, sampai langkah konkret yang bisa langsung Anda tiru hari ini.`,
      visualCue: `Peta jalur belajar 5 tahap yang tersusun vertikal, ${moodCue}`,
    },
    {
      title: `Memahami Akar Konsep ${capitalizeTitle(k1)}`,
      narration: `Sebelum masuk ke teknik lanjutan, pahami dulu prinsip dasar mengapa ${k1} bekerja seperti itu. Begitu Anda paham logikanya, Anda tidak perlu lagi menghafal cara karena bisa menyesuaikan dengan situasi apa pun.`,
      visualCue: `Diagram konsep sederhana dengan panah hubungan sebab akibat, ${moodCue}`,
    },
    {
      title: `Pilar Pertama: Menata ${capitalizeTitle(k2)}`,
      narration: `Langkah awal yang paling berdampak adalah merapikan ${k2}. Buat standar sederhana yang mudah diulang setiap hari, karena sistem yang sederhana akan selalu mengalahkan rencana rumit yang tidak pernah dijalankan.`,
      visualCue: `Blok fondasi bertumpuk stabil dengan ikon checklist, ${moodCue}`,
    },
    {
      title: 'Cara Memulai Tanpa Overthinking',
      narration: `Musuh terbesar saat memulai ${topic} bukanlah kurangnya informasi, melainkan menumpuk teori tanpa eksekusi. Terapkan aturan dua puluh menit pertama: kerjakan versi paling sederhana hari ini juga.`,
      visualCue: `Stopwatch 20 menit dan catatan aksi pertama yang ringkas, ${moodCue}`,
    },
    {
      title: `Pilar Kedua: Strategi ${capitalizeTitle(k3)}`,
      narration: `Setelah fondasi terbentuk, barulah kita optimalkan ${k3}. Di tahap ini fokus utama Anda adalah menjaga kualitas tetap stabil sambil memangkas langkah yang tidak memberi nilai tambah nyata.`,
      visualCue: `Ilustrasi penyaringan langkah efektif vs langkah pemborosan, ${moodCue}`,
    },
    {
      title: 'Studi Kasus Nyata Di Lapangan',
      narration: `Mari lihat contoh penerapan ${topic} di kondisi sehari-hari. Seseorang yang awalnya kewalahan membagi waktu berhasil meraih progres terukur dalam tiga puluh hari hanya dengan mengubah urutan prioritasnya.`,
      visualCue: `Kartu studi kasus sebelum dan sesudah perbaikan alur, ${moodCue}`,
    },
    {
      title: 'Memecah Target Besar Jadi Harian',
      narration: `Target besar sering membuat mental kewalahan di awal. Pecahlah tujuan utama menjadi target harian berdurasi singkat sehingga otak Anda selalu merasakan kemenangan kecil setiap kali satu tugas selesai.`,
      visualCue: `Tangga progres beranak tangga kecil yang mudah didaki, ${moodCue}`,
    },
    {
      title: 'Mengenali Sinyal Penurunan Kualitas',
      narration: `Saat menjalankan ${k1}, perhatikan tanda awal ketika hasil mulai stagnan. Biasanya itu bukan berarti Anda gagal, melainkan sinyal bahwa metode lama perlu disesuaikan dengan tantangan tahap berikutnya.`,
      visualCue: `Indikator radar sinyal evaluasi dan penyesuaian cepat, ${moodCue}`,
    },
    {
      title: 'Jebakan Umum Yang Harus Dihindari',
      narration: `Hindari kebiasaan sering berganti metode sebelum memberi waktu cukup bagi sebuah sistem bekerja. Beri diri Anda minimal empat minggu pengujian jujur sebelum memutuskan mengganti strategi ${topic}.`,
      visualCue: `Tanda rambu peringatan jalur memutar vs jalur fokus lurus, ${moodCue}`,
    },
    {
      title: `Optimasi Berbasis ${capitalizeTitle(k4)}`,
      narration: `Data kecil jauh lebih berharga daripada asumsi besar. Catat apa yang bekerja dan apa yang gagal dalam penerapan ${k4}, lalu gandakan porsi aktivitas yang terbukti memberi dampak paling besar.`,
      visualCue: `Dasbor metrik sederhana menyorot 20% aktivitas paling berdampak, ${moodCue}`,
    },
    {
      title: 'Membangun Lingkungan Yang Mendukung',
      narration: `Disiplin tidak hanya soal kekuatan tekad. Atur lingkungan kerja, alat bantu, serta pengingat rutin di sekitar Anda agar menjalankan kebiasaan baik terkait ${topic} terasa jauh lebih mudah.`,
      visualCue: `Meja kerja teratur bebas gangguan visual, ${moodCue}`,
    },
    {
      title: 'Checklist Implementasi 7 Hari',
      narration: `Untuk seminggu pertama, tetapkan tiga fokus saja: siapkan alat utama, jadwalkan jam eksekusi tetap setiap hari, dan lakukan tinjauan singkat di akhir minggu untuk melihat perkembangan nyata Anda.`,
      visualCue: `Kalender 7 hari dengan target harian yang terisi bertahap, ${moodCue}`,
    },
    {
      title: 'Penutup & Langkah Selanjutnya',
      narration: `Sekarang Anda sudah memiliki gambaran lengkap tentang ${topic}. Jangan tunggu waktu sempurna, ambil langkah pertama hari ini, simpan catatan ini sebagai panduan, dan buktikan progresnya dalam satu bulan ke depan.`,
      visualCue: `Ringkasan 3 poin utama dan ajakan aksi di layar penutup, ${moodCue}`,
    },
  ];
}

function buildEnglishStoryActs(
  topic: string,
  shortTopic: string,
  kw: string[],
  videoType: string,
  theme: AiTheme
): SceneBlueprint[] {
  const k1 = kw[0] || shortTopic;
  const k2 = kw[1] || 'core strategy';
  const k3 = kw[2] || 'daily execution';
  const k4 = kw[3] || 'continuous review';

  const moodCue =
    theme === 'tech'
      ? 'futuristic blue neon interface with crisp data lines'
      : theme === 'editorial'
        ? 'high-contrast editorial typography on dark canvas'
        : theme === 'minimal'
          ? 'clean minimalist composition with focused negative space'
          : 'dramatic cinematic lighting with shallow depth of field';

  const roleNote =
    videoType === 'finance'
      ? 'financial decision and compounding leverage'
      : videoType === 'prehistoric'
        ? 'historical turning point and primary evidence'
        : videoType === 'pov'
          ? 'first-person daily transformation'
          : 'practical mastery and real execution';

  return [
    {
      title: `The Truth About ${capitalizeTitle(shortTopic)}`,
      narration: `Most people spend months consuming advice about ${topic} yet see almost zero real progress. The hidden bottleneck is rarely a lack of effort; it is starting in the wrong order without a clear ${roleNote}.`,
      visualCue: `Sharp opening visual spotlighting the core challenge, ${moodCue}`,
    },
    {
      title: 'Why Common Advice Falls Short',
      narration: `Generic tips sound inspiring for five minutes, then break down under real schedules. Before optimizing ${k1}, you need to spot the hidden friction points that quietly drain momentum in week one.`,
      visualCue: `Split comparison between fragile habits and resilient systems, ${moodCue}`,
    },
    {
      title: 'The Complete Step-By-Step Map',
      narration: `Today we are walking through ${topic} from zero to reliable execution. Every stage builds directly on the previous one so you never feel stuck wondering what to do next.`,
      visualCue: `Vertical roadmap connecting core milestones cleanly, ${moodCue}`,
    },
    {
      title: `Foundation: Mastering ${capitalizeTitle(k1)}`,
      narration: `Everything starts with getting ${k1} right at small scale. Once you understand the underlying cause and effect, you can adapt quickly instead of copying rigid templates blindly.`,
      visualCue: `Clean structural diagram showing core cause and effect, ${moodCue}`,
    },
    {
      title: `Phase One: Simplifying ${capitalizeTitle(k2)}`,
      narration: `Complexity is the enemy of consistency. Strip ${k2} down to a repeatable fifteen-minute routine you can finish even on your busiest days without burning out.`,
      visualCue: `Minimal checklist highlighting one repeatable daily block, ${moodCue}`,
    },
    {
      title: 'Breaking Through Analysis Paralysis',
      narration: `Waiting for perfect tools or perfect timing keeps most people on the sidelines forever. Ship a simple draft version of ${topic} today, gather real feedback, and refine while moving forward.`,
      visualCue: `Timer ticking into focused action on clean workspace, ${moodCue}`,
    },
    {
      title: `Phase Two: Scaling ${capitalizeTitle(k3)}`,
      narration: `Once your baseline habit feels natural, shift focus toward ${k3}. Eliminate low-impact busywork and double down on the specific actions that drive measurable progress.`,
      visualCue: `Filter funnel turning scattered effort into focused output, ${moodCue}`,
    },
    {
      title: 'Real-World Case Study Breakdown',
      narration: `Look at how this plays out in practice. By changing the order of operations around ${topic} and tracking just two weekly numbers, consistent beginners outperform burnt-out perfectionists within thirty days.`,
      visualCue: `Before-and-after timeline chart showing steady compounding gains, ${moodCue}`,
    },
    {
      title: 'Avoiding The Mid-Journey Slump',
      narration: `Around week three, early excitement fades while results are still forming. Expect that dip ahead of time, keep sessions short, and rely on calendar cues rather than willpower alone.`,
      visualCue: `Steady progress line crossing the patience valley, ${moodCue}`,
    },
    {
      title: `Smart Feedback With ${capitalizeTitle(k4)}`,
      narration: `Small weekly reviews prevent months of wasted effort. Spend ten minutes every Sunday checking what worked in ${k4}, cut what stalled, and set one concrete adjustment for Monday.`,
      visualCue: `Clean metric scorecard highlighting top 20% levers, ${moodCue}`,
    },
    {
      title: 'Your 7-Day Action Checklist',
      narration: `Start with three steps this week: pick one daily anchor time, remove your biggest distraction, and track your streak for seven consecutive days. Small daily wins build unstoppable confidence.`,
      visualCue: `Seven-day action grid filling step by step, ${moodCue}`,
    },
    {
      title: 'Closing & Next Step Today',
      narration: `You now have the full blueprint for ${topic}. Do not let this stay another saved idea; take your first concrete step right after watching and watch consistency compound over the next month.`,
      visualCue: `Summary callout card with key takeaways, ${moodCue}`,
    },
  ];
}

function expandBlueprintsToTargetCount(
  base: SceneBlueprint[],
  targetScenes: number,
  topic: string,
  language: string,
  theme: AiTheme
): SceneBlueprint[] {
  if (base.length >= targetScenes) {
    return base.slice(0, targetScenes);
  }
  const isEn = language !== 'id';
  const result: SceneBlueprint[] = [];
  const totalBase = base.length;
  // Distribute base scenes and insert rich contextual deep-dive beats so every scene feels distinct
  let extraNeeded = targetScenes - totalBase;
  const phaseNotesId = [
    (t: string, n: number) => ({
      title: `Pendalaman #${n}: Detail Praktis`,
      narration: `Mari perjelas bagian teknis dari ${t} agar mudah langsung dipraktikkan. Perhatikan urutan pengerjaannya dari langkah ringan terlebih dahulu sebelum meningkatkan intensitas ke level berikutnya.`,
      visualCue: `Ilustrasi editorial 3 langkah berurutan untuk "${t}" dengan kartu checklist bernomor 1-2-3, fokus objek nyata sesuai narasi, pencahayaan ${theme}`,
    }),
    (t: string, n: number) => ({
      title: `Contoh Penerapan #${n}`,
      narration: `Dalam situasi nyata saat mengerjakan ${t}, kendala paling sering muncul ketika waktu terbatas. Kuncinya adalah menyiapkan daftar periksa singkat supaya keputusan penting tidak diambil secara terburu-buru.`,
      visualCue: `Skenario perbandingan sebelum vs sesudah saat menerapkan "${t}" dengan indikator waktu dan poin keputusan utama, gaya ${theme}`,
    }),
    (t: string, n: number) => ({
      title: `Tips Percepatan #${n}`,
      narration: `Satu trik sederhana untuk mempercepat progres ${t} adalah mengevaluasi hambatan kecil setiap tiga hari. Perbaikan lima persen di titik krusial akan terasa jauh lebih ringan dan berdampak jangka panjang.`,
      visualCue: `Infografik grafik tren naik bertahap untuk "${t}" dengan sorotan angka 5% dan penanda evaluasi 3 hari, gaya ${theme}`,
    }),
  ];
  const phaseNotesEn = [
    (t: string, n: number) => ({
      title: `Deep Dive #${n}: Practical Breakdown`,
      narration: `Let us zoom in on the practical mechanics behind ${t}. Focus on sequencing the smallest high-leverage step first so momentum stays steady even when schedules get busy.`,
      visualCue: `Editorial 3-step numbered checklist breakdown directly illustrating "${t}", crisp focal object matching narration, ${theme} lighting`,
    }),
    (t: string, n: number) => ({
      title: `Real Scenario Check #${n}`,
      narration: `In real-world conditions around ${t}, unexpected friction usually hits when energy runs low. Keeping a concise two-minute checklist keeps execution accurate without second-guessing.`,
      visualCue: `Before vs after scenario comparison illustrating "${t}" with a two-minute focus indicator, ${theme} style`,
    }),
    (t: string, n: number) => ({
      title: `Momentum Tip #${n}`,
      narration: `One underrated shortcut in ${t} is fixing minor bottlenecks every few days instead of waiting for a major overhaul. Tiny course corrections save hours and protect long-term consistency.`,
      visualCue: `Rising compounding progress chart depicting "${t}" with highlighted checkpoint markers, ${theme} aesthetic`,
    }),
  ];

  let extraSeq = 1;
  for (let i = 0; i < totalBase; i++) {
    result.push(base[i]);
    if (extraNeeded > 0 && i < totalBase - 1) {
      const remainingSlots = totalBase - 1 - i;
      const insertHere = Math.ceil(extraNeeded / remainingSlots);
      const count = Math.min(extraNeeded, Math.max(1, insertHere));
      for (let k = 0; k < count; k++) {
        const pool = isEn ? phaseNotesEn : phaseNotesId;
        const fn = pool[(extraSeq - 1) % pool.length];
        result.push(fn(topic, extraSeq));
        extraSeq++;
        extraNeeded--;
      }
    }
  }
  return result.slice(0, targetScenes);
}

export function generateBuiltinLocalScript(params: {
  prompt: string;
  targetScenes: number;
  targetTotalSec: number;
  language: string;
  visualTheme: AiTheme;
  videoType: string;
  aspectRatio?: string;
}): {
  title: string;
  summary: string;
  totalDurationSec: number;
  scenes: GeneratedSceneItem[];
  engineUsed: string;
} {
  const cleanPrompt = params.prompt.trim();
  const shortTopic = cleanPrompt.split(/[.,;:!?]/)[0].trim().slice(0, 64) || cleanPrompt.slice(0, 64);
  const kw = extractKeywords(cleanPrompt, 4);
  const lang = String(params.language || 'id').toLowerCase();
  const ratioLabel = params.aspectRatio || '9:16';

  const baseActs =
    lang === 'id'
      ? buildIndonesianStoryActs(cleanPrompt, shortTopic, kw, params.videoType, params.visualTheme)
      : buildEnglishStoryActs(cleanPrompt, shortTopic, kw, params.videoType, params.visualTheme);

  const expanded = expandBlueprintsToTargetCount(
    baseActs,
    params.targetScenes,
    shortTopic,
    lang,
    params.visualTheme
  );

  const perSceneSec = Math.max(11, Math.round((params.targetTotalSec / expanded.length) * 10) / 10);
  let cursor = 0;
  const builtinSheet = deriveCharacterSheetFromScript(
    shortTopic,
    expanded.map((b) => `${b.title} ${b.narration}`).join(' ')
  );
  const scenes: GeneratedSceneItem[] = expanded.map((bp, idx) => {
    const startSec = cursor;
    const isLast = idx === expanded.length - 1;
    const dur = isLast
      ? Math.max(11, Math.ceil((params.targetTotalSec - startSec) * 10) / 10)
      : perSceneSec;
    const endSec = Math.round((startSec + dur) * 10) / 10;
    cursor = endSec;
    return {
      index: idx,
      visualTitle: bp.title.slice(0, 72),
      narration: bp.narration.trim(),
      captionText: bp.narration.trim(),
      imagePrompt: buildStructuredStickmanScenePrompt({
        sceneIndex: idx,
        visualTitle: bp.title,
        narration: bp.narration.trim(),
        rawCue: bp.visualCue,
        aspectRatio: ratioLabel,
        characterSheet: builtinSheet,
      }),
      durationSec: dur,
      timestampLabel: `${formatClock(startSec)} – ${formatClock(endSec)}`,
    };
  });

  const title =
    lang === 'id'
      ? `${capitalizeTitle(shortTopic)}: Panduan Lengkap`
      : `${capitalizeTitle(shortTopic)}: Complete Guide`;
  const summary =
    lang === 'id'
      ? `Video ${ratioLabel} berisi ${scenes.length} adegan yang membahas ${shortTopic} secara terstruktur menggunakan Built-in Local AI.`
      : `${scenes.length}-scene structured ${ratioLabel} video covering ${shortTopic} powered by Built-in Local AI.`;

  return {
    title,
    summary,
    totalDurationSec: Math.round(cursor * 10) / 10,
    scenes,
    engineUsed: 'builtin-local',
  };
}

export interface ParsedLlmSceneDraft {
  visualTitle?: string;
  title?: string;
  heading?: string;
  narration?: string;
  text?: string;
  script?: string;
  voiceover?: string;
  imagePrompt?: string;
  visual?: string;
  visualCue?: string;
  prompt?: string;
  durationSec?: number;
  duration?: number;
}

export interface ParsedLlmScriptPayload {
  title?: string;
  summary?: string;
  scenes?: ParsedLlmSceneDraft[];
}

function tryJsonParseRelaxed<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    try {
      const noTrailingCommas = text.replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(noTrailingCommas) as T;
    } catch {
      return null;
    }
  }
}

export function extractRelaxedJsonObject<T extends object>(rawText: string): T | null {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const direct = tryJsonParseRelaxed<T>(cleaned);
  if (direct && typeof direct === 'object') return direct;
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return tryJsonParseRelaxed<T>(cleaned.slice(firstBrace, lastBrace + 1));
  }
  return null;
}

async function resolveStudioLocalLlmBudget(modelName = ''): Promise<{
  resourceLimit: LocalLlmResourceLimit;
  preFlightBlocked: boolean;
  blockReason?: string;
}> {
  const policy = getDesktopResourcePolicy();
  const hw = await scanDesktopHardware(false);
  const budget = computeResourceBudget(hw, policy.ramCapPct, policy.selectedTierId, modelName);
  return {
    resourceLimit: {
      numCtx: budget.recommendedNumCtx,
      numThread: budget.maxSafeThreads,
      numGpu: budget.recommendedNumGpu,
      maxTokens: budget.recommendedMaxOutputTokens,
      keepAlive: budget.keepAlive,
    },
    preFlightBlocked: budget.preFlightBlocked,
    blockReason: budget.blockReason,
  };
}

export function parseJsonFromLlmText(rawText: string): ParsedLlmScriptPayload {
  const cleaned = String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const slice =
    firstBrace >= 0 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;

  const direct = tryJsonParseRelaxed<ParsedLlmScriptPayload>(slice);
  if (direct && (Array.isArray(direct.scenes) || direct.title)) {
    return direct;
  }

  // Fallback recovery for truncated or chatty small-LLM output: extract title/summary & all complete scene objects
  const titleMatch = /"title"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(cleaned);
  const summaryMatch = /"summary"\s*:\s*"((?:\\.|[^"\\])*)"/.exec(cleaned);
  const decodeJsonStr = (s?: string): string | undefined => {
    if (!s) return undefined;
    try {
      return JSON.parse(`"${s}"`) as string;
    } catch {
      return s;
    }
  };

  const recoveredScenes: ParsedLlmSceneDraft[] = [];
  const scenesKeyIdx = cleaned.search(/"scenes"\s*:\s*\[/i);
  const scanStart = scenesKeyIdx >= 0 ? cleaned.indexOf('[', scenesKeyIdx) + 1 : Math.max(0, firstBrace);
  let depth = 0;
  let objStart = -1;
  let inString = false;
  let escaped = false;

  for (let i = scanStart; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && objStart >= 0) {
          const objSlice = cleaned.slice(objStart, i + 1);
          const parsedObj = tryJsonParseRelaxed<ParsedLlmSceneDraft>(objSlice);
          if (
            parsedObj &&
            (parsedObj.narration ||
              parsedObj.text ||
              parsedObj.script ||
              parsedObj.voiceover ||
              parsedObj.visualTitle ||
              parsedObj.title)
          ) {
            recoveredScenes.push(parsedObj);
          }
          objStart = -1;
        }
      }
    }
  }

  if (recoveredScenes.length > 0) {
    return {
      title: decodeJsonStr(titleMatch?.[1]),
      summary: decodeJsonStr(summaryMatch?.[1]),
      scenes: recoveredScenes,
    };
  }

  throw new Error('Output JSON dari model lokal tidak dapat dibaca.');
}

export function finalizeLocalLlmScenes(
  raw: ParsedLlmScriptPayload,
  fallbackPrompt: string,
  targetScenes: number,
  targetTotalSec: number,
  language: string,
  visualTheme: AiTheme,
  videoType: string,
  engineUsed: string,
  aspectRatio = '9:16'
) {
  const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : [];
  const llmSheet = deriveCharacterSheetFromScript(
    String(raw.title || fallbackPrompt),
    rawScenes
      .map((s) => `${s?.visualTitle || s?.title || ''} ${s?.narration || s?.text || ''}`)
      .join(' ')
  );
  const normalized = rawScenes
    .map((s, idx) => {
      const vt = String(s?.visualTitle || s?.title || s?.heading || `Adegan ${idx + 1}`)
        .replace(/—/g, '-')
        .trim();
      const nar = String(s?.narration || s?.text || s?.script || s?.voiceover || vt)
        .replace(/—/g, '-')
        .trim();
      const rawImgP = String(s?.imagePrompt || s?.visualCue || s?.visual || s?.prompt || vt)
        .replace(/—/g, '-')
        .trim();
      const imgP = buildStructuredStickmanScenePrompt({
        sceneIndex: idx,
        visualTitle: vt,
        narration: nar,
        rawCue: rawImgP,
        aspectRatio,
        characterSheet: llmSheet,
      });
      const dur = Number(s?.durationSec ?? s?.duration) || Math.round(targetTotalSec / targetScenes);
      return {
        visualTitle: vt.slice(0, 76),
        narration: nar,
        imagePrompt: imgP,
        durationSec: dur,
      };
    })
    .filter((s) => Boolean(s.narration));

  if (!normalized.length) {
    throw new Error('Model lokal tidak menghasilkan daftar adegan JSON yang valid.');
  }

  // If local LLM produced fewer scenes than target, expand smoothly BEFORE the final conclusion scene
  let combined = [...normalized];
  if (combined.length < targetScenes) {
    const pad = generateBuiltinLocalScript({
      prompt: fallbackPrompt,
      targetScenes,
      targetTotalSec,
      language,
      visualTheme,
      videoType,
    });
    const extraNeeded = targetScenes - combined.length;
    const fillerPool = pad.scenes.slice(0, -1);
    const extras = fillerPool.slice(-extraNeeded).map((s) => ({
      visualTitle: s.visualTitle,
      narration: s.narration,
      imagePrompt: s.imagePrompt,
      durationSec: s.durationSec,
    }));
    if (combined.length >= 2) {
      const conclusion = combined[combined.length - 1];
      combined = [...combined.slice(0, -1), ...extras, conclusion].slice(0, targetScenes);
    } else {
      combined = [...combined, ...extras].slice(0, targetScenes);
    }
  } else if (combined.length > targetScenes) {
    combined = combined.slice(0, targetScenes);
  }

  const perSceneFallback = Math.max(12, Math.round(targetTotalSec / combined.length));
  const baseDurations = combined.map((sc) =>
    Math.max(11, Math.min(28, Number(sc.durationSec) || perSceneFallback))
  );
  const rawSum = baseDurations.reduce((a, b) => a + b, 0);
  const requiredMinSec = Math.max(300, targetTotalSec);
  const scale = rawSum < requiredMinSec ? requiredMinSec / Math.max(1, rawSum) : 1;

  let cursor = 0;
  const scenes: GeneratedSceneItem[] = combined.map((sc, idx) => {
    const startSec = cursor;
    const isLast = idx === combined.length - 1;
    let dur = Math.round(baseDurations[idx] * scale * 10) / 10;
    if (isLast && startSec + dur < requiredMinSec) {
      dur = Math.ceil((requiredMinSec - startSec) * 10) / 10;
    }
    const endSec = Math.round((startSec + dur) * 10) / 10;
    cursor = endSec;
    return {
      index: idx,
      visualTitle: sc.visualTitle,
      narration: sc.narration,
      captionText: sc.narration,
      imagePrompt: sc.imagePrompt,
      durationSec: dur,
      timestampLabel: `${formatClock(startSec)} – ${formatClock(endSec)}`,
    };
  });

  return {
    title: String(raw.title || fallbackPrompt).replace(/—/g, '-').trim(),
    summary: String(raw.summary || '').replace(/—/g, '-').trim(),
    totalDurationSec: Math.round(cursor * 10) / 10,
    scenes,
    engineUsed,
  };
}

export interface LocalLlmResourceLimit {
  numCtx?: number;
  numThread?: number;
  numGpu?: number;
  maxTokens?: number;
  keepAlive?: string;
}

function pickBestMatchingModel(preferred: string, available: string[]): string {
  const cleanPref = preferred.trim().toLowerCase();
  if (!available.length) return preferred.trim();
  if (!cleanPref) return available[0];
  const exact = available.find((m) => m.toLowerCase() === cleanPref);
  if (exact) return exact;
  const prefix = available.find((m) => m.toLowerCase().startsWith(cleanPref.split(':')[0]));
  if (prefix) return prefix;
  return available[0];
}

function buildCompactLocalScriptPrompts(params: {
  prompt: string;
  aspectRatio?: string;
  langLabel: string;
  videoType: string;
  visualTheme: AiTheme;
  targetScenes: number;
  targetTotalSec: number;
  numCtx?: number;
}) {
  const ratioLabel = params.aspectRatio || '9:16';
  const framingDesc =
    ratioLabel === '16:9'
      ? 'widescreen 16:9'
      : ratioLabel === '1:1'
        ? 'square 1:1'
        : ratioLabel === '4:5'
          ? 'portrait 4:5'
          : 'vertical 9:16';
  const ctxSize = params.numCtx || 2560;
  // Cap local small-LLM scene generation count so compact 3B-4B models produce complete, high-quality JSON fast without token truncation
  const llmSceneGoal = Math.max(8, Math.min(params.targetScenes, ctxSize <= 2560 ? 12 : 16));
  const perSceneTarget = Math.max(12, Math.round(params.targetTotalSec / params.targetScenes));

  const systemPrompt =
    `You are a ${framingDesc} video director, storyboard artist & scriptwriter. Reply with ONE valid JSON object ONLY (no markdown, no explanation): {"title":string,"summary":string,"scenes":[{"visualTitle":string,"narration":string,"imagePrompt":string,"durationSec":number}]}. Avoid em dashes. Every scene's imagePrompt must follow the Google Flow Stickman 6-part blueprint and literally depict that scene's narration.\n\n${STICKMAN_LOCAL_LLM_RULES}`;
  const userPrompt = `Topic: "${params.prompt}"
Language for title/summary/visualTitle/narration: ${params.langLabel}
Language for imagePrompt: English (strictly following the 6-part [SCENE XX] Google Flow Stickman format)
Style: ${params.videoType}, visual mood: ${params.visualTheme}, frame: ${ratioLabel}
Write ${llmSceneGoal} cohesive scenes from Hook to Deep Insights to Strong Conclusion.
Each scene:
- visualTitle: 3-5 crisp words summarizing the scene
- narration: 25-40 natural spoken words (no brackets, no stage directions)
- imagePrompt: exact 6-part prompt starting with "[SCENE 01]" (matching scene number), Setting:, Composition:, Lighting and color:, Style and continuity:, Restrictions: (for ${ratioLabel}, no text/numbers/watermarks, no 3D/realism)
- durationSec: ~${perSceneTarget}
Output strictly valid JSON only.`;

  return { systemPrompt, userPrompt };
}

export async function generateOllamaScript(params: {
  prompt: string;
  targetScenes: number;
  targetTotalSec: number;
  safeMinutes: number;
  language: string;
  langLabel: string;
  visualTheme: AiTheme;
  videoType: string;
  aspectRatio?: string;
  endpoint?: string;
  model?: string;
  resourceLimit?: LocalLlmResourceLimit;
  signal?: AbortSignal;
}) {
  const ep = (params.endpoint || process.env.OLLAMA_HOST || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  let availableModels: string[] = [];
  try {
    const tags = await fetchJsonWithTimeout<{ models?: Array<{ name?: string; model?: string }> }>(
      `${ep}/api/tags`,
      { method: 'GET' },
      2500,
      params.signal
    );
    availableModels = (tags.models || [])
      .map((m) => String(m.name || m.model || '').trim())
      .filter(Boolean);
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') throw err;
    throw new Error('Server Ollama lokal tidak merespons di ' + ep);
  }

  const model = pickBestMatchingModel(params.model || '', availableModels);
  if (!model) {
    throw new Error('Tidak ada model Ollama lokal yang terpasang.');
  }

  const limit = params.resourceLimit;
  const { systemPrompt, userPrompt } = buildCompactLocalScriptPrompts({
    prompt: params.prompt,
    aspectRatio: params.aspectRatio,
    langLabel: params.langLabel,
    videoType: params.videoType,
    visualTheme: params.visualTheme,
    targetScenes: params.targetScenes,
    targetTotalSec: params.targetTotalSec,
    numCtx: limit?.numCtx,
  });

  const requestedGpuLayers =
    limit?.numGpu !== undefined && limit.numGpu > 0 ? Math.round(limit.numGpu) : 0;

  const callOllamaChat = (numGpuOverride?: number, tempOverride?: number, extraReminder?: string) => {
    const ollamaOptions: Record<string, number> = {
      num_predict: Math.max(1800, Math.min(3400, Math.round(limit?.maxTokens || 2400))),
      temperature: tempOverride ?? 0.48,
      repeat_penalty: 1.12,
    };
    if (limit?.numCtx && limit.numCtx > 0) ollamaOptions.num_ctx = Math.round(limit.numCtx);
    if (limit?.numThread && limit.numThread > 0) ollamaOptions.num_thread = Math.round(limit.numThread);
    const effectiveGpu = numGpuOverride !== undefined ? numGpuOverride : limit?.numGpu;
    if (effectiveGpu !== undefined && effectiveGpu >= 0) {
      ollamaOptions.num_gpu = Math.round(effectiveGpu);
    }

    return fetchJsonWithTimeout<{ message?: { content?: string }; response?: string }>(
      `${ep}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          stream: false,
          format: 'json',
          ...(limit?.keepAlive ? { keep_alive: limit.keepAlive } : { keep_alive: '3m' }),
          options: ollamaOptions,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: extraReminder ? `${userPrompt}\n${extraReminder}` : userPrompt },
          ],
        }),
      },
      150_000,
      params.signal
    );
  };

  let data: { message?: { content?: string }; response?: string };
  let usedGpu = requestedGpuLayers > 0;
  let gpuOffloadLayers = requestedGpuLayers;
  let fallbackReason: string | undefined;

  try {
    data = await callOllamaChat();
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError' || params.signal?.aborted) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (requestedGpuLayers > 0) {
      fallbackReason = `Offload GPU Ollama (${requestedGpuLayers} layer) gagal (${msg}); otomatis dialihkan ke CPU (${Math.round(limit?.numThread || 4)} thread).`;
      usedGpu = false;
      gpuOffloadLayers = 0;
      data = await callOllamaChat(0);
    } else {
      throw err;
    }
  }

  let rawText = data.message?.content || data.response || '{}';
  let parsed: ParsedLlmScriptPayload;
  try {
    parsed = parseJsonFromLlmText(rawText);
    if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
      throw new Error('empty scenes');
    }
  } catch {
    // One fast low-temperature retry when compact local models emit truncated/malformed JSON
    const retryData = await callOllamaChat(
      usedGpu ? undefined : 0,
      0.22,
      'IMPORTANT: Return strictly complete, valid JSON object with non-empty scenes array. No extra text.'
    );
    rawText = retryData.message?.content || retryData.response || '{}';
    parsed = parseJsonFromLlmText(rawText);
  }
  const finalized = finalizeLocalLlmScenes(
    parsed,
    params.prompt,
    params.targetScenes,
    params.targetTotalSec,
    params.language,
    params.visualTheme,
    params.videoType,
    `ollama:${model}`,
    params.aspectRatio || '9:16'
  );
  const hardwareOptimization: GpuExecutionMetadata = {
    usedGpu,
    backendUsed: usedGpu ? 'gpu-offload' : 'cpu',
    gpuOffloadLayers,
    ...(fallbackReason ? { fallbackReason } : {}),
  };
  return {
    ...finalized,
    hardwareOptimization,
  };
}

export async function generateOpenAiCompatScript(params: {
  prompt: string;
  targetScenes: number;
  targetTotalSec: number;
  safeMinutes: number;
  language: string;
  langLabel: string;
  visualTheme: AiTheme;
  videoType: string;
  aspectRatio?: string;
  endpoint?: string;
  model?: string;
  resourceLimit?: LocalLlmResourceLimit;
  signal?: AbortSignal;
}) {
  const requestedEp = String(params.endpoint || process.env.LOCAL_OPENAI_URL || '').trim();
  const resolved = await resolveLiveOpenAiEndpoint(requestedEp, {
    preferredModel: params.model,
    resourceLimit: params.resourceLimit,
  });
  const ep = resolved.endpoint;

  if (params.signal?.aborted) {
    const abortErr = new Error('Permintaan AI dibatalkan.');
    abortErr.name = 'AbortError';
    throw abortErr;
  }

  let model = (params.model || resolved.model || '').trim();
  if (!model) {
    try {
      const modelsRes = await fetchJsonWithTimeout<{ data?: Array<{ id?: string }> }>(
        `${ep}/models`,
        { method: 'GET' },
        2000,
        params.signal
      );
      model = String(modelsRes.data?.[0]?.id || '').trim();
    } catch {
      model = 'local-model';
    }
  }
  if (!model) model = 'local-model';

  const { systemPrompt, userPrompt } = buildCompactLocalScriptPrompts({
    prompt: params.prompt,
    aspectRatio: params.aspectRatio,
    langLabel: params.langLabel,
    videoType: params.videoType,
    visualTheme: params.visualTheme,
    targetScenes: params.targetScenes,
    targetTotalSec: params.targetTotalSec,
    numCtx: params.resourceLimit?.numCtx,
  });

  const buildPayload = (tempVal: number, extraReminder?: string) =>
    JSON.stringify({
      model,
      temperature: tempVal,
      repeat_penalty: 1.12,
      max_tokens: Math.max(1800, Math.min(3400, Math.round(params.resourceLimit?.maxTokens || 2400))),
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: extraReminder ? `${userPrompt}\n${extraReminder}` : userPrompt },
      ],
    });
  const payloadBody = buildPayload(0.48);

  let data: { choices?: Array<{ message?: { content?: string } }> };
  try {
    data = await fetchJsonWithTimeout<{ choices?: Array<{ message?: { content?: string } }> }>(
      `${ep}/chat/completions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payloadBody,
      },
      150_000,
      params.signal
    );
  } catch (err) {
    // Embedded llama-server may briefly return HTTP 503 while warming KV cache right after /health
    if ((err as { name?: string })?.name !== 'AbortError' && /HTTP 503/i.test(String(err))) {
      await new Promise((r) => setTimeout(r, 1500));
      data = await fetchJsonWithTimeout<{ choices?: Array<{ message?: { content?: string } }> }>(
        `${ep}/chat/completions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payloadBody,
        },
        150_000,
        params.signal
      );
    } else {
      throw err;
    }
  }

  let rawText = data.choices?.[0]?.message?.content || '{}';
  let parsed: ParsedLlmScriptPayload;
  try {
    parsed = parseJsonFromLlmText(rawText);
    if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
      throw new Error('empty scenes');
    }
  } catch {
    const retryData = await fetchJsonWithTimeout<{ choices?: Array<{ message?: { content?: string } }> }>(
      `${ep}/chat/completions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: buildPayload(
          0.22,
          'IMPORTANT: Return strictly complete, valid JSON object with non-empty scenes array. No extra text.'
        ),
      },
      150_000,
      params.signal
    );
    rawText = retryData.choices?.[0]?.message?.content || '{}';
    parsed = parseJsonFromLlmText(rawText);
  }
  const finalized = finalizeLocalLlmScenes(
    parsed,
    params.prompt,
    params.targetScenes,
    params.targetTotalSec,
    params.language,
    params.visualTheme,
    params.videoType,
    `local-openai:${model}`,
    params.aspectRatio || '9:16'
  );
  const hardwareOptimization: GpuExecutionMetadata = {
    usedGpu: Boolean(resolved.usedGpu),
    backendUsed: resolved.backendUsed || 'cpu',
    gpuOffloadLayers: resolved.gpuOffloadLayers ?? 0,
    ...(resolved.gpuFallbackReason ? { fallbackReason: resolved.gpuFallbackReason } : {}),
  };
  return {
    ...finalized,
    hardwareOptimization,
  };
}

export interface LocalHighlightCueInput {
  idx: number;
  start: number;
  end: number;
  text: string;
}

export interface LocalHeatmapPoint {
  s: number;
  e: number;
  v: number;
}

export interface LocalAudioSignal {
  s: number;
  e: number;
  peakRatio: number;
  isSilenceExplosion: boolean;
}

export function parseClockTokenToSec(token: string): number | null {
  const parts = token.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  return null;
}

export function parseClockRangeFromPrompt(prompt: string): { startSec: number; endSec: number } | null {
  const raw = String(prompt || '').trim();
  if (!raw) return null;
  const rx = /(\d{1,2}:\d{2}(?::\d{2})?)\s*(?:-|–|to|sampai|hingga|sd)\s*(\d{1,2}:\d{2}(?::\d{2})?)/i;
  const m = rx.exec(raw);
  if (!m) return null;
  const s = parseClockTokenToSec(m[1]);
  const e = parseClockTokenToSec(m[2]);
  if (s === null || e === null || e <= s + 1) return null;
  return { startSec: s, endSec: e };
}

export interface LocalHighlightCandidate {
  startCueIndex: number;
  endCueIndex: number;
  title: string;
  hook: string;
  score: number;
  hookScore?: number;
  flowScore?: number;
  valueScore?: number;
  heatScore?: number;
  peakCueIndex?: number;
  peakSec?: number;
  isCompilation?: boolean;
  segments?: Array<{ s: number; e: number; note?: string }>;
  reason: string;
}

function maxHeatInRange(heatmap: LocalHeatmapPoint[] | undefined, s: number, e: number): number {
  if (!heatmap || !heatmap.length) return 0;
  let best = 0;
  for (const h of heatmap) {
    if (h.e > s && h.s < e && h.v > best) best = h.v;
  }
  return best;
}

function maxAudioBurstInRange(
  audioSignals: LocalAudioSignal[] | undefined,
  s: number,
  e: number
): { peakRatio: number; hasSilenceExplosion: boolean } {
  if (!audioSignals || !audioSignals.length) return { peakRatio: 0, hasSilenceExplosion: false };
  let peakRatio = 0;
  let hasSilenceExplosion = false;
  for (const sig of audioSignals) {
    if (sig.e > s && sig.s < e) {
      if (sig.peakRatio > peakRatio) peakRatio = sig.peakRatio;
      if (sig.isSilenceExplosion) hasSilenceExplosion = true;
    }
  }
  return { peakRatio, hasSilenceExplosion };
}

function peakHeatSecInRange(heatmap: LocalHeatmapPoint[] | undefined, s: number, e: number): number | undefined {
  if (!heatmap || !heatmap.length) return undefined;
  let bestPt: LocalHeatmapPoint | null = null;
  for (const h of heatmap) {
    if (h.e > s && h.s < e && (!bestPt || h.v > bestPt.v)) {
      bestPt = h;
    }
  }
  if (!bestPt || bestPt.v < 0.5) return undefined;
  return Math.round(Math.max(s, Math.min(Math.max(s, e - 5), bestPt.s)) * 100) / 100;
}

export function buildExactClockRangeCandidate(
  cues: LocalHighlightCueInput[],
  range: { startSec: number; endSec: number },
  focusPrompt: string,
  heatmap?: LocalHeatmapPoint[],
  audioSignals?: LocalAudioSignal[]
): LocalHighlightCandidate | null {
  if (!cues.length) return null;
  let startCueIndex = cues.findIndex((c) => c.end > range.startSec);
  if (startCueIndex < 0) startCueIndex = Math.max(0, cues.length - 1);
  let endCueIndex = startCueIndex;
  for (let i = startCueIndex; i < cues.length; i++) {
    if (cues[i].start < range.endSec) {
      endCueIndex = i;
    } else {
      break;
    }
  }
  if (endCueIndex < startCueIndex) endCueIndex = startCueIndex;
  const sCue = cues[startCueIndex];
  const eCue = cues[endCueIndex];
  const heat = sCue && eCue ? maxHeatInRange(heatmap, range.startSec, range.endSec) : 0;
  const burst = maxAudioBurstInRange(audioSignals, range.startSec, range.endSec);
  const openingText = sCue?.text || `Segmen ${formatClock(range.startSec)}`;
  const cleanedTopic = focusPrompt
    .replace(/\d{1,2}:\d{2}(?::\d{2})?\s*(?:-|–|to|sampai|hingga|sd)\s*\d{1,2}:\d{2}(?::\d{2})?/gi, '')
    .trim();

  return {
    startCueIndex,
    endCueIndex,
    title: (cleanedTopic || openingText).slice(0, 68),
    hook: openingText.slice(0, 130),
    score: Math.min(99, 92 + (heat >= 0.6 ? 4 : 0) + (burst.hasSilenceExplosion ? 3 : 0)),
    hookScore: 92,
    flowScore: 90,
    valueScore: 92,
    heatScore: Math.round(heat * 100),
    peakSec:
      peakHeatSecInRange(heatmap, range.startSec, range.endSec) ??
      Math.round((range.startSec + (range.endSec - range.startSec) * 0.5) * 100) / 100,
    reason: `Dipilih persis sesuai rentang waktu fokus (${formatClock(range.startSec)} - ${formatClock(range.endSec)}), tanpa dibatasi aturan durasi default.`,
  };
}

function normalizeHighlightSubScores(
  raw: {
    score?: unknown;
    hookScore?: unknown;
    flowScore?: unknown;
    valueScore?: unknown;
    peakCueIndex?: unknown;
    startCueIndex: number;
    endCueIndex: number;
  },
  cues: LocalHighlightCueInput[],
  heatmap?: LocalHeatmapPoint[]
) {
  const sCue = cues[raw.startCueIndex];
  const eCue = cues[raw.endCueIndex];
  const fallbackBase = Math.max(45, Math.min(98, Math.round(Number(raw.score) || 74)));
  const hookScore = Math.max(40, Math.min(100, Math.round(Number(raw.hookScore) || fallbackBase)));
  const flowScore = Math.max(40, Math.min(100, Math.round(Number(raw.flowScore) || Math.round(fallbackBase * 0.96))));
  const valueScore = Math.max(40, Math.min(100, Math.round(Number(raw.valueScore) || fallbackBase)));
  const weighted = hookScore * 0.4 + flowScore * 0.3 + valueScore * 0.3;
  const heat = sCue && eCue ? maxHeatInRange(heatmap, sCue.start, eCue.end) : 0;
  const score =
    heat >= 0.6
      ? Math.min(100, Math.round(weighted * 0.8 + heat * 100 * 0.2))
      : Math.round(weighted);

  let peakSec = sCue && eCue ? peakHeatSecInRange(heatmap, sCue.start, eCue.end) : undefined;
  const pkIdx = Number(raw.peakCueIndex);
  if (peakSec === undefined && Number.isFinite(pkIdx) && pkIdx >= raw.startCueIndex && pkIdx <= raw.endCueIndex && cues[pkIdx]) {
    const startSec = sCue?.start ?? 0;
    const endSec = eCue?.end ?? startSec + 10;
    peakSec = Math.round(Math.max(startSec, Math.min(Math.max(startSec, endSec - 5), cues[pkIdx].start)) * 100) / 100;
  }
  if (peakSec === undefined && sCue && eCue) {
    const span = eCue.end - sCue.start;
    peakSec = Math.round(Math.max(sCue.start, Math.min(Math.max(sCue.start, eCue.end - 5), sCue.start + span * 0.62)) * 100) / 100;
  }

  return {
    hookScore,
    flowScore,
    valueScore,
    heatScore: Math.round(heat * 100),
    score,
    peakSec,
  };
}

function buildCompilationHighlight(
  candidates: LocalHighlightCandidate[],
  cues: LocalHighlightCueInput[],
  targetDur: number,
  focusPrompt?: string
): LocalHighlightCandidate | null {
  if (!candidates.length) return null;
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const picked: Array<{
    s: number;
    e: number;
    startCueIndex: number;
    endCueIndex: number;
    score: number;
    heatScore: number;
    note: string;
    peakSec?: number;
  }> = [];

  let accDur = 0;
  const maxTotal = targetDur * 1.15;
  for (const cand of sorted) {
    const sc = cues[cand.startCueIndex];
    const ec = cues[cand.endCueIndex];
    if (!sc || !ec) continue;
    const s = Math.max(0, sc.start - 0.15);
    const e = Math.max(s + 2, Math.min(ec.end + 0.25, s + 22));
    if (picked.some((p) => !(e <= p.s || s >= p.e))) continue;
    const d = e - s;
    if (picked.length > 0 && accDur >= targetDur && accDur + d > maxTotal) continue;
    picked.push({
      s: Math.round(s * 100) / 100,
      e: Math.round(e * 100) / 100,
      startCueIndex: cand.startCueIndex,
      endCueIndex: cand.endCueIndex,
      score: cand.score,
      heatScore: cand.heatScore || 0,
      note: cand.title.slice(0, 64),
      peakSec: cand.peakSec,
    });
    accDur += d;
    if (picked.length >= 10 || accDur >= targetDur) break;
  }

  if (!picked.length) return null;
  picked.sort((a, b) => a.s - b.s);

  const merged: typeof picked = [];
  for (const item of picked) {
    const prev = merged[merged.length - 1];
    if (prev && item.s - prev.e < 1.2 && item.e - prev.s <= 20) {
      prev.e = item.e;
      prev.endCueIndex = item.endCueIndex;
      prev.score = Math.max(prev.score, item.score);
      prev.heatScore = Math.max(prev.heatScore, item.heatScore);
    } else {
      merged.push({ ...item });
    }
  }

  const best = merged.reduce((a, b) => (b.score > a.score ? b : a), merged[0]);
  const avgScore = Math.max(55, Math.min(100, Math.round(merged.reduce((acc, m) => acc + m.score, 0) / merged.length)));
  const maxHeat = Math.max(...merged.map((m) => m.heatScore));
  const totalSec = Math.round(merged.reduce((acc, m) => acc + (m.e - m.s), 0));

  return {
    startCueIndex: merged[0].startCueIndex,
    endCueIndex: merged[merged.length - 1].endCueIndex,
    title: focusPrompt ? `Kompilasi: ${focusPrompt.slice(0, 52)}` : `Kompilasi ${merged.length} Momen Terbaik`,
    hook: cues[merged[0].startCueIndex]?.text.slice(0, 130) || '',
    score: avgScore,
    hookScore: avgScore,
    flowScore: avgScore,
    valueScore: avgScore,
    heatScore: maxHeat,
    peakSec: best.peakSec ?? best.s,
    isCompilation: true,
    segments: merged.map((m) => ({ s: m.s, e: m.e, note: m.note })),
    reason: `Kompilasi ${merged.length} potongan terbaik (~${totalSec} dtk)${focusPrompt ? ` · Fokus: ${focusPrompt}` : ''}.`,
  };
}

export async function findLocalAiHighlights(params: {
  cues: LocalHighlightCueInput[];
  minDur: number;
  maxDur: number;
  limit: number;
  preferredLang: string;
  outputLanguage?: string;
  focusPrompt?: string;
  compilationMode?: boolean;
  heatmap?: LocalHeatmapPoint[];
  audioSignals?: LocalAudioSignal[];
}): Promise<{ clips: LocalHighlightCandidate[]; engineUsed: string }> {
  const safeCues = params.cues;
  const minDur = Math.max(10, Number(params.minDur) || 30);
  const maxDur = Math.max(minDur + 5, Number(params.maxDur) || 90);
  const limit = Math.max(1, Math.min(15, Number(params.limit) || 8));
  const focusPrompt = String(params.focusPrompt || '').trim().slice(0, 240);
  const compilationMode = Boolean(params.compilationMode);
  const heatmap = Array.isArray(params.heatmap) ? params.heatmap : undefined;
  const audioSignals = Array.isArray(params.audioSignals) ? params.audioSignals : undefined;
  const effectiveOutLang =
    params.outputLanguage && params.outputLanguage !== 'auto'
      ? params.outputLanguage
      : params.preferredLang;

  const exactClockRange = !compilationMode ? parseClockRangeFromPrompt(focusPrompt) : null;
  if (exactClockRange) {
    const exactCandidate = buildExactClockRangeCandidate(
      safeCues,
      exactClockRange,
      focusPrompt,
      heatmap,
      audioSignals
    );
    if (exactCandidate) {
      return { clips: [exactCandidate], engineUsed: 'exact-clock-range' };
    }
  }

  const engines = await probeLocalAiEngines();
  const indexedTranscript = safeCues
    .slice(0, 260)
    .map((c) => {
      const hv = maxHeatInRange(heatmap, c.start, c.end);
      const ab = maxAudioBurstInRange(audioSignals, c.start, c.end);
      const heatTag = hv >= 0.65 ? ` [MOST REPLAYED ${Math.round(hv * 100)}%]` : '';
      const burstTag = ab.hasSilenceExplosion
        ? ' [SILENCE->EXPLOSION]'
        : ab.peakRatio >= 1.8
          ? ` [AUDIO BURST ${Math.round(ab.peakRatio * 100)}%]`
          : '';
      return `[${c.idx} | ${formatClock(c.start)}-${formatClock(c.end)}]${heatTag}${burstTag} ${c.text}`;
    })
    .join('\n');

  const focusClause = focusPrompt
    ? `\nUSER MOMENT FOCUS: "${focusPrompt}". Prioritize moments that directly match this topic or emotion.`
    : '';
  const compileTarget = Math.round((minDur + maxDur) / 2);
  const effectiveMin = compilationMode ? 5 : minDur;
  const effectiveMax = compilationMode ? 22 : maxDur;
  const effectiveLimit = compilationMode ? Math.min(12, Math.max(4, limit)) : limit;

  const prompt = `Pick up to ${effectiveLimit} best standalone short-form viral video clips from this transcript.
Duration per clip: ${effectiveMin}-${effectiveMax}s. Prefer strong opening hooks, clear insight/reversal, [SILENCE->EXPLOSION] reactions, [AUDIO BURST] spikes, and clean endings.${focusClause}
Score each dimension 0-100: hookScore (first 3s curiosity), flowScore (clean start/end pacing), valueScore (payoff/quotability). Also pick peakCueIndex where the climax starts.
Language for title & reason: ${effectiveOutLang}. "hook" must be the opening words at startCueIndex. Avoid em dashes.
Return ONLY valid JSON: { "clips": [{ "startCueIndex": number, "endCueIndex": number, "peakCueIndex": number, "title": string, "hook": string, "hookScore": number, "flowScore": number, "valueScore": number, "score": number, "reason": string }] }.

Transcript:
${indexedTranscript}`;

  const totalTranscriptDur =
    safeCues.length > 0 ? Math.max(0, safeCues[safeCues.length - 1].end - safeCues[0].start) : 0;
  const minAcceptedSpanSec = compilationMode
    ? 2.5
    : Math.min(Math.max(4.5, effectiveMin * 0.45), Math.max(3, totalTranscriptDur * 0.5));

  const mapLlmClips = (rawList: LocalHighlightCandidate[]): LocalHighlightCandidate[] => {
    const mapped = rawList
      .map((c) => {
        const startCueIndex = Math.max(0, Math.min(safeCues.length - 1, Math.round(Number(c.startCueIndex) || 0)));
        const endCueIndex = Math.max(0, Math.min(safeCues.length - 1, Math.round(Number(c.endCueIndex) || 0)));
        const norm = normalizeHighlightSubScores(
          {
            score: c.score,
            hookScore: c.hookScore,
            flowScore: c.flowScore,
            valueScore: c.valueScore,
            peakCueIndex: c.peakCueIndex,
            startCueIndex,
            endCueIndex,
          },
          safeCues,
          heatmap
        );
        return {
          startCueIndex,
          endCueIndex,
          title: String(c.title || '').replace(/—/g, '-').trim().slice(0, 80),
          hook: String(c.hook || '').replace(/—/g, '-').trim().slice(0, 140),
          reason: String(c.reason || '').replace(/—/g, '-').trim().slice(0, 240),
          ...norm,
        };
      })
      .filter((c) => {
        if (c.endCueIndex < c.startCueIndex || !c.title) return false;
        const sCue = safeCues[c.startCueIndex];
        const eCue = safeCues[c.endCueIndex];
        if (!sCue || !eCue) return false;
        return eCue.end - sCue.start >= minAcceptedSpanSec;
      });

    if (compilationMode || mapped.length <= 1) return mapped;

    // Sort by score descending and filter overlapping candidates for clean standalone clips
    const sortedByScore = [...mapped].sort((a, b) => b.score - a.score);
    const nonOverlapping: LocalHighlightCandidate[] = [];
    const usedRanges: Array<{ s: number; e: number }> = [];
    for (const item of sortedByScore) {
      const sSec = safeCues[item.startCueIndex].start;
      const eSec = safeCues[item.endCueIndex].end;
      const overlaps = usedRanges.some((r) => Math.max(r.s, sSec) < Math.min(r.e, eSec) - 2);
      if (overlaps) continue;
      usedRanges.push({ s: sSec, e: eSec });
      nonOverlapping.push(item);
    }
    return nonOverlapping.sort((a, b) => a.startCueIndex - b.startCueIndex);
  };

  if (engines.ollama.available && engines.ollama.models.length > 0) {
    try {
      const model = engines.ollama.models[0];
      const budgetInfo = await resolveStudioLocalLlmBudget(model);
      if (!budgetInfo.preFlightBlocked) {
        const requestedGpuLayers =
          budgetInfo.resourceLimit.numGpu && budgetInfo.resourceLimit.numGpu > 0
            ? Math.round(budgetInfo.resourceLimit.numGpu)
            : 0;
        const runOllamaHighlight = (numGpuOverride?: number) => {
          const ollamaOptions: Record<string, number> = {
            num_predict: Math.min(2200, budgetInfo.resourceLimit.maxTokens || 1800),
            temperature: 0.35,
          };
          if (budgetInfo.resourceLimit.numCtx) ollamaOptions.num_ctx = Math.round(budgetInfo.resourceLimit.numCtx);
          if (budgetInfo.resourceLimit.numThread) ollamaOptions.num_thread = Math.round(budgetInfo.resourceLimit.numThread);
          const effGpu = numGpuOverride !== undefined ? numGpuOverride : budgetInfo.resourceLimit.numGpu;
          if (effGpu !== undefined && effGpu >= 0) ollamaOptions.num_gpu = Math.round(effGpu);

          return fetchJsonWithTimeout<{ message?: { content?: string }; response?: string }>(
            `${engines.ollama.endpoint}/api/chat`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model,
                stream: false,
                format: 'json',
                ...(budgetInfo.resourceLimit.keepAlive ? { keep_alive: budgetInfo.resourceLimit.keepAlive } : {}),
                options: ollamaOptions,
                messages: [
                  { role: 'system', content: 'Output strictly valid JSON matching the clips schema.' },
                  { role: 'user', content: prompt },
                ],
              }),
            },
            45_000
          );
        };

        let data: { message?: { content?: string }; response?: string };
        try {
          data = await runOllamaHighlight();
        } catch (err) {
          if (requestedGpuLayers > 0) {
            data = await runOllamaHighlight(0);
          } else {
            throw err;
          }
        }
        const parsed = extractRelaxedJsonObject<{ clips?: LocalHighlightCandidate[] }>(
          String(data.message?.content || data.response || '{}')
        );
        const valid = mapLlmClips(Array.isArray(parsed?.clips) ? parsed!.clips! : []);
        if (valid.length > 0) {
          if (compilationMode) {
            const compiled = buildCompilationHighlight(valid, safeCues, compileTarget, focusPrompt);
            if (compiled) return { clips: [compiled], engineUsed: `ollama:${model}` };
          }
          return { clips: valid.slice(0, limit), engineUsed: `ollama:${model}` };
        }
      }
    } catch {
      // Fall through cleanly to next local engine
    }
  }

  if (engines.openaiLocal.available) {
    try {
      const budgetInfo = await resolveStudioLocalLlmBudget(engines.openaiLocal.models[0] || '');
      if (!budgetInfo.preFlightBlocked) {
        const resolved = await resolveLiveOpenAiEndpoint(engines.openaiLocal.endpoint, {
          preferredModel: engines.openaiLocal.models[0],
          resourceLimit: budgetInfo.resourceLimit,
        });
        const model = resolved.model || engines.openaiLocal.models[0] || 'local-model';
        const data = await fetchJsonWithTimeout<{ choices?: Array<{ message?: { content?: string } }> }>(
          `${resolved.endpoint}/chat/completions`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model,
              temperature: 0.4,
              max_tokens: 1800,
              messages: [
                { role: 'system', content: 'Return strictly valid JSON.' },
                { role: 'user', content: prompt },
              ],
            }),
          },
          45_000
        );
        const parsed = extractRelaxedJsonObject<{ clips?: LocalHighlightCandidate[] }>(
          String(data.choices?.[0]?.message?.content || '{}')
        );
        const valid = mapLlmClips(Array.isArray(parsed?.clips) ? parsed!.clips! : []);
        if (valid.length > 0) {
          if (compilationMode) {
            const compiled = buildCompilationHighlight(valid, safeCues, compileTarget, focusPrompt);
            if (compiled) return { clips: [compiled], engineUsed: `local-openai:${model}` };
          }
          return { clips: valid.slice(0, limit), engineUsed: `local-openai:${model}` };
        }
      }
    } catch {
      // Fall through cleanly to offline heuristic analyzer
    }
  }

  // Deterministic offline hook + flow + value + focus + heatmap analyzer (0 token, runs on any Desktop hardware)
  const hookPattern = /\b(kenapa|mengapa|rahasia|ternyata|jangan|fakta|cara|tips|why|how|secret|never|mistake|truth|stop|actually|tapi|padahal|however|kaget|parah|gila|lucu|ngakak)\b|\?/i;
  const payoffPattern = /\b(kuncinya|intinya|artinya|solusinya|hasilnya|kesimpulannya|terbukti|therefore|result|key|lesson|takeaway|akhirnya|berhasil)\b/i;
  const focusKeywords = focusPrompt ? extractKeywords(focusPrompt, 8) : [];

  const scored: Array<LocalHighlightCandidate & { startSec: number; endSec: number }> = [];
  for (let i = 0; i < safeCues.length; i++) {
    const startSec = safeCues[i].start;
    let endIdx = i;
    while (endIdx + 1 < safeCues.length && safeCues[endIdx + 1].end - startSec <= effectiveMax) {
      endIdx++;
      if (safeCues[endIdx].end - startSec >= effectiveMin && /[.!?]$/.test(safeCues[endIdx].text)) {
        break;
      }
    }
    const dur = safeCues[endIdx].end - startSec;
    if (dur < Math.min(effectiveMin * 0.7, compilationMode ? 5 : 14)) continue;

    const firstText = safeCues[i].text;
    const windowText = safeCues
      .slice(i, endIdx + 1)
      .map((c) => c.text)
      .join(' ');
    const windowLower = windowText.toLowerCase();

    let hookScore = 60;
    if (hookPattern.test(firstText)) hookScore += 22;
    if (/\d/.test(firstText)) hookScore += 8;
    hookScore = Math.min(98, hookScore);

    let flowScore = 65;
    if (/[.!?]$/.test(safeCues[endIdx].text)) flowScore += 14;
    if (dur >= effectiveMin && dur <= effectiveMax) flowScore += 12;
    flowScore = Math.min(98, flowScore);

    let valueScore = 60;
    if (payoffPattern.test(windowText)) valueScore += 20;
    if (windowText.length > 90) valueScore += 8;

    let focusHits = 0;
    if (focusKeywords.length > 0) {
      for (const kw of focusKeywords) {
        if (windowLower.includes(kw)) focusHits += 1;
      }
      if (focusHits > 0) {
        valueScore = Math.min(99, valueScore + focusHits * 10);
        hookScore = Math.min(99, hookScore + focusHits * 6);
      } else {
        valueScore = Math.max(42, valueScore - 18);
      }
    }
    valueScore = Math.min(98, valueScore);

    const baseScore = Math.round(hookScore * 0.4 + flowScore * 0.3 + valueScore * 0.3);
    const heat = maxHeatInRange(heatmap, startSec, safeCues[endIdx].end);
    const burst = maxAudioBurstInRange(audioSignals, startSec, safeCues[endIdx].end);
    const burstBoost = burst.hasSilenceExplosion ? 10 : burst.peakRatio >= 1.85 ? 6 : 0;
    const totalScore = Math.min(
      99,
      (heat >= 0.6 ? Math.round(baseScore * 0.8 + heat * 100 * 0.2) : baseScore) + burstBoost
    );
    const peakSec =
      peakHeatSecInRange(heatmap, startSec, safeCues[endIdx].end) ??
      Math.round(Math.max(startSec, Math.min(Math.max(startSec, safeCues[endIdx].end - 5), startSec + dur * 0.62)) * 100) / 100;

    const reasons: string[] = [];
    if (focusHits > 0) reasons.push(`Sesuai fokus "${focusPrompt}".`);
    if (heat >= 0.6) reasons.push(`Bagian paling sering diputar ulang (${Math.round(heat * 100)}%).`);
    if (burst.hasSilenceExplosion) reasons.push('Lonjakan emosi dramatis dari hening ke klimaks suara.');
    else if (burst.peakRatio >= 1.85) reasons.push('Lonjakan energi audio/vokal tinggi.');
    if (hookPattern.test(firstText)) reasons.push('Memiliki hook pembuka kuat & alur utuh.');
    if (!reasons.length) reasons.push('Segmen padat dengan penutup kalimat bersih (AI Lokal).');

    scored.push({
      startCueIndex: i,
      endCueIndex: endIdx,
      startSec,
      endSec: safeCues[endIdx].end,
      title: firstText.slice(0, 68),
      hook: firstText.slice(0, 130),
      score: totalScore,
      hookScore,
      flowScore,
      valueScore,
      heatScore: Math.round(heat * 100),
      peakSec,
      reason: reasons.join(' '),
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const picked: LocalHighlightCandidate[] = [];
  const usedRanges: Array<{ s: number; e: number }> = [];
  for (const cand of scored) {
    if (picked.length >= effectiveLimit) break;
    const overlaps = usedRanges.some(
      (r) => Math.max(r.s, cand.startSec) < Math.min(r.e, cand.endSec) - 4
    );
    if (overlaps) continue;
    usedRanges.push({ s: cand.startSec, e: cand.endSec });
    picked.push({
      startCueIndex: cand.startCueIndex,
      endCueIndex: cand.endCueIndex,
      title: cand.title,
      hook: cand.hook,
      score: cand.score,
      hookScore: cand.hookScore,
      flowScore: cand.flowScore,
      valueScore: cand.valueScore,
      heatScore: cand.heatScore,
      peakSec: cand.peakSec,
      reason: cand.reason,
    });
  }

  if (compilationMode && picked.length > 0) {
    const compiled = buildCompilationHighlight(picked, safeCues, compileTarget, focusPrompt);
    if (compiled) {
      return { clips: [compiled], engineUsed: 'builtin-local-highlights' };
    }
  }

  return { clips: picked, engineUsed: 'builtin-local-highlights' };
}

export async function transcribeLocalWhisperWav(params: {
  audioBase64: string;
  language: string;
  customWhisperPath?: string;
  tierId?: LocalAiTierId;
}): Promise<{ cues: Array<{ start: number; end: number; text: string }>; engineUsed: string } | null> {
  if (process.env.VERCEL) return null;
  const engines = await probeLocalAiEngines(undefined, {
    whisperPath: params.customWhisperPath,
  });
  const cmd = engines.binaries.whisper.command;
  if (!engines.binaries.whisper.available || !cmd) {
    return null;
  }

  const policy = getDesktopResourcePolicy();
  const activeTier = params.tierId || policy.selectedTierId;
  const addonProfile = getTierAddonProfile(activeTier);
  const hw = await scanDesktopHardware(false);
  const budget = computeResourceBudget(hw, policy.ramCapPct, activeTier);
  const safeThreads = Math.max(
    1,
    activeTier === 'tier_instant_builtin' ? Math.min(4, budget.maxSafeThreads) : budget.maxSafeThreads
  );

  const workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'paijo-whisper-'));
  const wavPath = path.join(workDir, 'chunk.wav');
  const outJsonPath = path.join(workDir, 'chunk.json');
  try {
    await fs.promises.writeFile(wavPath, Buffer.from(params.audioBase64, 'base64'));
    const isWhisperCpp = /whisper-cli|whisper-cpp/i.test(engines.binaries.whisper.binaryName || cmd);
    const modelPath = findWhisperCppModelPath(addonProfile.whisperModelFile);

    const spawnEnv = buildBinarySpawnEnv(cmd);
    const runWhisperCpp = async () => {
      if (!modelPath) return null;
      await execFileAsync(
        cmd,
        [
          '-m',
          modelPath,
          '-t',
          String(safeThreads),
          '-bs',
          String(addonProfile.whisperBeamSize),
          '-bo',
          String(addonProfile.whisperBestOf),
          '-f',
          wavPath,
          '-oj',
          '-of',
          path.join(workDir, 'chunk'),
          ...(params.language && params.language !== 'auto' ? ['-l', params.language] : []),
        ],
        { timeout: 120_000, env: spawnEnv }
      );
      if (fs.existsSync(outJsonPath)) {
        const parsed = JSON.parse(await fs.promises.readFile(outJsonPath, 'utf8')) as {
          transcription?: Array<{ offsets?: { from?: number; to?: number }; text?: string }>;
        };
        if (Array.isArray(parsed.transcription)) {
          const cues = parsed.transcription
            .map((t) => ({
              start: Math.max(0, (Number(t.offsets?.from) || 0) / 1000),
              end: Math.max(0.2, (Number(t.offsets?.to) || 0) / 1000),
              text: String(t.text || '').trim(),
            }))
            .filter((c) => c.text && c.end > c.start);
          return {
            cues,
            engineUsed: `local-whisper-cpp:${path.basename(modelPath)}`,
          };
        }
      }
      return null;
    };

    if (isWhisperCpp) {
      if (!modelPath) return null;
      try {
        const resCpp = await runWhisperCpp();
        if (resCpp) return resCpp;
      } catch {
        // fall through to standard CLI attempt
      }
    }

    // Try standard Python whisper / faster-whisper CLI JSON output
    const langArgs =
      params.language && params.language !== 'auto' ? ['--language', params.language] : [];
    try {
      await execFileAsync(
        cmd,
        [wavPath, '--output_dir', workDir, '--output_format', 'json', '--fp16', 'False', ...langArgs],
        { timeout: 120_000 }
      );
      if (fs.existsSync(outJsonPath)) {
        const parsed = JSON.parse(await fs.promises.readFile(outJsonPath, 'utf8')) as {
          segments?: Array<{ start?: number; end?: number; text?: string }>;
        };
        if (Array.isArray(parsed.segments)) {
          const cues = parsed.segments
            .map((s) => ({
              start: Math.max(0, Number(s.start) || 0),
              end: Math.max(0.2, Number(s.end) || 0),
              text: String(s.text || '').trim(),
            }))
            .filter((c) => c.text && c.end > c.start);
          return { cues, engineUsed: `local-whisper:${engines.binaries.whisper.binaryName || 'whisper'}` };
        }
      }
    } catch {
      try {
        const resCpp = await runWhisperCpp();
        if (resCpp) return resCpp;
      } catch {
        // ignore whisper.cpp fallback failure
      }
    }
    return null;
  } finally {
    await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function rewriteLocalClipHook(params: {
  transcriptText: string;
  currentTitle?: string;
  focusPrompt?: string;
  preferredLang?: string;
  variationIndex?: number;
}): Promise<{ title: string; hook: string; engineUsed: string }> {
  const transcript = String(params.transcriptText || '').trim().slice(0, 1200);
  const currentTitle = String(params.currentTitle || '').trim();
  const focus = String(params.focusPrompt || '').trim();
  const lang = params.preferredLang || 'Indonesian';
  const variation = Math.max(0, Number(params.variationIndex) || 0);

  if (!process.env.VERCEL) {
    const engines = await probeLocalAiEngines();
    const prompt = `Rewrite a viral short-form video hook title & spoken opening teaser in ${lang}.
Avoid em dashes. Return strict JSON: {"title": "max 58 chars", "hook": "max 110 chars"}
Variation style #${variation + 1}: ${['Curiosity Question', 'Shocking Fact', 'Direct Actionable Payoff', 'Contrarian Warning'][variation % 4]}
${focus ? `Creator focus: ${focus}` : ''}
Current title: ${currentTitle || '(none)'}
Transcript snippet:
${transcript || currentTitle}`;

    try {
      if (engines.ollama.available && engines.ollama.models.length > 0) {
        const model = engines.ollama.models[0];
        const budgetInfo = await resolveStudioLocalLlmBudget(model);
        if (!budgetInfo.preFlightBlocked) {
          const requestedGpu =
            budgetInfo.resourceLimit.numGpu && budgetInfo.resourceLimit.numGpu > 0
              ? Math.round(budgetInfo.resourceLimit.numGpu)
              : 0;
          const runOllamaHook = (numGpuOverride?: number) => {
            const ollamaOptions: Record<string, number> = { num_predict: 220, temperature: 0.7 };
            if (budgetInfo.resourceLimit.numCtx) ollamaOptions.num_ctx = Math.round(budgetInfo.resourceLimit.numCtx);
            if (budgetInfo.resourceLimit.numThread) ollamaOptions.num_thread = Math.round(budgetInfo.resourceLimit.numThread);
            const effGpu = numGpuOverride !== undefined ? numGpuOverride : budgetInfo.resourceLimit.numGpu;
            if (effGpu !== undefined && effGpu >= 0) ollamaOptions.num_gpu = Math.round(effGpu);

            return fetchJsonWithTimeout<{ message?: { content?: string }; response?: string }>(
              `${engines.ollama.endpoint}/api/chat`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  model,
                  stream: false,
                  format: 'json',
                  ...(budgetInfo.resourceLimit.keepAlive ? { keep_alive: budgetInfo.resourceLimit.keepAlive } : {}),
                  options: ollamaOptions,
                  messages: [{ role: 'user', content: prompt }],
                }),
              },
              25_000
            );
          };
          let data: { message?: { content?: string }; response?: string };
          try {
            data = await runOllamaHook();
          } catch (err) {
            if (requestedGpu > 0) {
              data = await runOllamaHook(0);
            } else {
              throw err;
            }
          }
          const parsed = extractRelaxedJsonObject<{ title?: string; hook?: string }>(
            String(data.message?.content || data.response || '{}')
          );
          if (parsed?.title) {
            return {
              title: String(parsed.title).replace(/—/g, '-').trim().slice(0, 68),
              hook: String(parsed.hook || parsed.title).replace(/—/g, '-').trim().slice(0, 130),
              engineUsed: `ollama:${model}`,
            };
          }
        }
      }
      if (engines.openaiLocal.available) {
        const budgetInfo = await resolveStudioLocalLlmBudget(engines.openaiLocal.models[0] || '');
        if (!budgetInfo.preFlightBlocked) {
          const resolved = await resolveLiveOpenAiEndpoint(engines.openaiLocal.endpoint, {
            preferredModel: engines.openaiLocal.models[0],
            resourceLimit: budgetInfo.resourceLimit,
          });
          const model = resolved.model || engines.openaiLocal.models[0] || 'local-model';
          const data = await fetchJsonWithTimeout<{ choices?: Array<{ message?: { content?: string } }> }>(
            `${resolved.endpoint}/chat/completions`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model,
                messages: [{ role: 'user', content: prompt }],
                temperature: 0.7,
                max_tokens: 220,
              }),
            },
            25_000
          );
          const parsed = extractRelaxedJsonObject<{ title?: string; hook?: string }>(
            String(data.choices?.[0]?.message?.content || '')
          );
          if (parsed?.title) {
            return {
              title: String(parsed.title).replace(/—/g, '-').trim().slice(0, 68),
              hook: String(parsed.hook || parsed.title).replace(/—/g, '-').trim().slice(0, 130),
              engineUsed: `local-openai:${model}`,
            };
          }
        }
      }
    } catch {
      // Fall back deterministically below
    }
  }

  const baseCore = (transcript || currentTitle || 'Momen Penting Ini')
    .replace(/—/g, '-')
    .replace(/[.!?]+$/g, '')
    .split(/[.!?]/)[0]
    .trim()
    .slice(0, 44);
  const isIndo = /indones/i.test(lang);
  const templates = isIndo
    ? [
        { title: `Kenapa ${baseCore}?`, hook: `Tunggu sampai bagian akhir: ${baseCore}` },
        { title: `Fakta di balik ${baseCore}`, hook: `Banyak yang belum sadar soal ${baseCore}` },
        { title: `Jangan lewatkan: ${baseCore}`, hook: `Ini alasan utama kenapa ${baseCore}` },
        { title: `Rahasia ${baseCore}!`, hook: `Simak momen paling pecah saat ${baseCore}` },
      ]
    : [
        { title: `Why ${baseCore}?`, hook: `Watch closely right here: ${baseCore}` },
        { title: `The truth about ${baseCore}`, hook: `Most people miss this detail: ${baseCore}` },
        { title: `Don't skip: ${baseCore}`, hook: `Here is why ${baseCore} changes everything` },
        { title: `Don't miss ${baseCore}!`, hook: `Catch the exact moment ${baseCore} happens` },
      ];
  const pick = templates[variation % templates.length];
  return {
    title: pick.title.replace(/—/g, '-').slice(0, 68),
    hook: pick.hook.replace(/—/g, '-').slice(0, 130),
    engineUsed: 'builtin-local-hook-rewriter',
  };
}

export function maskProtectedGlossaryTerms(
  text: string,
  glossary: string[]
): { maskedText: string; tokens: Array<{ placeholder: string; original: string }> } {
  let masked = String(text || '');
  const tokens: Array<{ placeholder: string; original: string }> = [];
  const sorted = [...glossary]
    .map((g) => g.trim())
    .filter((g) => g.length >= 2)
    .sort((a, b) => b.length - a.length);

  sorted.forEach((term, idx) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(`\\b${escaped}\\b`, 'gi');
    if (rx.test(masked)) {
      const placeholder = `__GLOSSARY_${idx}__`;
      tokens.push({ placeholder, original: term });
      masked = masked.replace(rx, placeholder);
    }
  });
  return { maskedText: masked, tokens };
}

export function restoreProtectedGlossaryTerms(
  text: string,
  tokens: Array<{ placeholder: string; original: string }>
): string {
  let out = String(text || '');
  for (const tk of tokens) {
    out = out.split(tk.placeholder).join(tk.original);
  }
  return out.replace(/—/g, '-');
}

export async function translateLocalSubtitles(params: {
  cues: Array<{ start: number; end: number; text: string }>;
  targetLanguage: string;
  glossary: string[];
}): Promise<{
  cues: Array<{ start: number; end: number; text: string }>;
  engineUsed: string;
}> {
  if (process.env.VERCEL) {
    throw new Error('Penerjemahan offline hanya berjalan di Desktop atau memerlukan API Key AI di Web.');
  }
  const engines = await probeLocalAiEngines();
  if (!engines.ollama.available && !engines.openaiLocal.available) {
    throw new Error(
      'Ollama/LLM Mandiri tidak aktif dan API Key AI belum diisi. Aktifkan AI lokal atau isi API Key di Pengaturan AI.'
    );
  }

  const primaryModelName = engines.ollama.available
    ? engines.ollama.models[0] || ''
    : engines.openaiLocal.models[0] || '';
  const budgetInfo = await resolveStudioLocalLlmBudget(primaryModelName);
  if (budgetInfo.preFlightBlocked) {
    throw new Error(budgetInfo.blockReason || 'Pemakaian RAM mencapai batas aman untuk penerjemahan lokal.');
  }

  const protectedCues = params.cues.map((c, idx) => {
    const res = maskProtectedGlossaryTerms(c.text, params.glossary);
    return { idx, start: c.start, end: c.end, ...res };
  });

  const batchSize =
    budgetInfo.resourceLimit.numCtx && budgetInfo.resourceLimit.numCtx <= 2560 ? 25 : 35;
  const byIdx = new Map<number, string>();
  let engineUsed = 'local-llm';

  if (engines.ollama.available && engines.ollama.models.length > 0) {
    const model = engines.ollama.models[0];
    engineUsed = `ollama:${model}`;
    const requestedGpu =
      budgetInfo.resourceLimit.numGpu && budgetInfo.resourceLimit.numGpu > 0
        ? Math.round(budgetInfo.resourceLimit.numGpu)
        : 0;
    let forceCpu = false;

    for (let i = 0; i < protectedCues.length; i += batchSize) {
      const slice = protectedCues.slice(i, i + batchSize);
      const payloadLines = slice.map((c) => `[${c.idx}] ${c.maskedText}`).join('\n');
      const prompt = `Translate each numbered subtitle line naturally into ${params.targetLanguage} suitable for short-form video captions.
CRITICAL RULES:
- Keep every placeholder token matching __GLOSSARY_N__ completely untouched and in natural order.
- Never use em dashes.
- Return strictly valid JSON: { "translations": [{ "idx": number, "text": string }] }.

Lines:
${payloadLines}`;

      const runOllamaBatch = (numGpuOverride?: number) => {
        const ollamaOptions: Record<string, number> = {
          num_predict: Math.min(2400, budgetInfo.resourceLimit.maxTokens || 2000),
          temperature: 0.25,
        };
        if (budgetInfo.resourceLimit.numCtx) ollamaOptions.num_ctx = Math.round(budgetInfo.resourceLimit.numCtx);
        if (budgetInfo.resourceLimit.numThread) ollamaOptions.num_thread = Math.round(budgetInfo.resourceLimit.numThread);
        const effGpu = numGpuOverride !== undefined ? numGpuOverride : budgetInfo.resourceLimit.numGpu;
        if (effGpu !== undefined && effGpu >= 0) ollamaOptions.num_gpu = Math.round(effGpu);

        return fetchJsonWithTimeout<{ message?: { content?: string }; response?: string }>(
          `${engines.ollama.endpoint}/api/chat`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model,
              stream: false,
              format: 'json',
              ...(budgetInfo.resourceLimit.keepAlive ? { keep_alive: budgetInfo.resourceLimit.keepAlive } : {}),
              options: ollamaOptions,
              messages: [{ role: 'user', content: prompt }],
            }),
          },
          60_000
        );
      };

      let data: { message?: { content?: string }; response?: string };
      try {
        data = await runOllamaBatch(forceCpu ? 0 : undefined);
      } catch (err) {
        if (!forceCpu && requestedGpu > 0) {
          forceCpu = true;
          data = await runOllamaBatch(0);
        } else {
          throw err;
        }
      }
      const parsed = extractRelaxedJsonObject<{
        translations?: Array<{ idx: number; text: string }>;
      }>(String(data.message?.content || data.response || '{}'));
      for (const tr of Array.isArray(parsed?.translations) ? parsed!.translations! : []) {
        byIdx.set(Number(tr.idx), String(tr.text || ''));
      }
    }
  } else if (engines.openaiLocal.available) {
    const resolved = await resolveLiveOpenAiEndpoint(engines.openaiLocal.endpoint, {
      preferredModel: engines.openaiLocal.models[0],
      resourceLimit: budgetInfo.resourceLimit,
    });
    const model = resolved.model || engines.openaiLocal.models[0] || 'local-model';
    engineUsed = `local-openai:${model}`;

    for (let i = 0; i < protectedCues.length; i += batchSize) {
      const slice = protectedCues.slice(i, i + batchSize);
      const payloadLines = slice.map((c) => `[${c.idx}] ${c.maskedText}`).join('\n');
      const prompt = `Translate each numbered subtitle line naturally into ${params.targetLanguage} suitable for short-form video captions.
CRITICAL RULES:
- Keep every placeholder token matching __GLOSSARY_N__ completely untouched and in natural order.
- Never use em dashes.
- Return strictly valid JSON: { "translations": [{ "idx": number, "text": string }] }.

Lines:
${payloadLines}`;

      const data = await fetchJsonWithTimeout<{ choices?: Array<{ message?: { content?: string } }> }>(
        `${resolved.endpoint}/chat/completions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            temperature: 0.25,
            max_tokens: Math.min(2400, budgetInfo.resourceLimit.maxTokens || 2000),
            messages: [{ role: 'user', content: prompt }],
          }),
        },
        60_000
      );
      const parsed = extractRelaxedJsonObject<{
        translations?: Array<{ idx: number; text: string }>;
      }>(String(data.choices?.[0]?.message?.content || '{}'));
      for (const tr of Array.isArray(parsed?.translations) ? parsed!.translations! : []) {
        byIdx.set(Number(tr.idx), String(tr.text || ''));
      }
    }
  }

  const finalCues = protectedCues.map((orig) => {
    const translated = byIdx.get(orig.idx) || orig.maskedText;
    return {
      start: orig.start,
      end: orig.end,
      text: restoreProtectedGlossaryTerms(translated, orig.tokens).replace(/—/g, '-').trim() || orig.maskedText,
    };
  });
  return { cues: finalCues, engineUsed };
}

export async function interpretLocalAiEditCommand(params: {
  commandText: string;
  activeClipTitle?: string;
}): Promise<{
  action: string;
  summary: string;
  params: Record<string, unknown>;
  engineUsed: string;
} | null> {
  if (process.env.VERCEL) return null;
  const engines = await probeLocalAiEngines();
  if (!engines.ollama.available && !engines.openaiLocal.available) return null;

  const prompt = `Convert this short-form editor instruction into ONE JSON action for the active clip.
Allowed actions & params:
- "nudge": {"edge":"start"|"end", "deltaSec": number}
- "set_speed": {"playbackRate": number (0.75 to 1.5)}
- "set_gain": {"audioGain": number (0.5 to 2.0)}
- "toggle_fade": {"enabled": boolean}
- "toggle_hook_teaser": {"enabled": boolean}
- "remove_dead_air": {}
- "mute_words": {"words": string[]}
- "replace_word": {"from": string, "to": string}
- "set_framing": {"framingMode": "fit"|"motion"|"manual"|"blur_bg"|"center_black"|"vertical_live"|"gaming_split"|"dual_speaker"}
- "set_title": {"title": string}

Active clip title: "${String(params.activeClipTitle || '').slice(0, 90)}"
User instruction: "${String(params.commandText || '').slice(0, 200)}"
Return strict JSON: {"action": string, "summary": string, "params": object}`;

  try {
    if (engines.ollama.available && engines.ollama.models.length > 0) {
      const model = engines.ollama.models[0];
      const budgetInfo = await resolveStudioLocalLlmBudget(model);
      if (!budgetInfo.preFlightBlocked) {
        const requestedGpu =
          budgetInfo.resourceLimit.numGpu && budgetInfo.resourceLimit.numGpu > 0
            ? Math.round(budgetInfo.resourceLimit.numGpu)
            : 0;
        const runOllamaCmd = (numGpuOverride?: number) => {
          const ollamaOptions: Record<string, number> = { num_predict: 260, temperature: 0.2 };
          if (budgetInfo.resourceLimit.numCtx) ollamaOptions.num_ctx = Math.round(budgetInfo.resourceLimit.numCtx);
          if (budgetInfo.resourceLimit.numThread) ollamaOptions.num_thread = Math.round(budgetInfo.resourceLimit.numThread);
          const effGpu = numGpuOverride !== undefined ? numGpuOverride : budgetInfo.resourceLimit.numGpu;
          if (effGpu !== undefined && effGpu >= 0) ollamaOptions.num_gpu = Math.round(effGpu);

          return fetchJsonWithTimeout<{ message?: { content?: string }; response?: string }>(
            `${engines.ollama.endpoint}/api/chat`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                model,
                stream: false,
                format: 'json',
                ...(budgetInfo.resourceLimit.keepAlive ? { keep_alive: budgetInfo.resourceLimit.keepAlive } : {}),
                options: ollamaOptions,
                messages: [{ role: 'user', content: prompt }],
              }),
            },
            20_000
          );
        };
        let data: { message?: { content?: string }; response?: string };
        try {
          data = await runOllamaCmd();
        } catch (err) {
          if (requestedGpu > 0) {
            data = await runOllamaCmd(0);
          } else {
            throw err;
          }
        }
        const parsed = extractRelaxedJsonObject<{
          action?: string;
          summary?: string;
          params?: Record<string, unknown>;
        }>(String(data.message?.content || data.response || '{}'));
        if (parsed?.action) {
          return {
            action: parsed.action,
            summary: String(parsed.summary || 'Perintah edit diterapkan.').replace(/—/g, '-'),
            params: parsed.params || {},
            engineUsed: `ollama:${model}`,
          };
        }
      }
    }
    if (engines.openaiLocal.available) {
      const budgetInfo = await resolveStudioLocalLlmBudget(engines.openaiLocal.models[0] || '');
      if (!budgetInfo.preFlightBlocked) {
        const resolved = await resolveLiveOpenAiEndpoint(engines.openaiLocal.endpoint, {
          preferredModel: engines.openaiLocal.models[0],
          resourceLimit: budgetInfo.resourceLimit,
        });
        const model = resolved.model || engines.openaiLocal.models[0] || 'local-model';
        const data = await fetchJsonWithTimeout<{ choices?: Array<{ message?: { content?: string } }> }>(
          `${resolved.endpoint}/chat/completions`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model,
              temperature: 0.2,
              max_tokens: 260,
              messages: [{ role: 'user', content: prompt }],
            }),
          },
          20_000
        );
        const parsed = extractRelaxedJsonObject<{
          action?: string;
          summary?: string;
          params?: Record<string, unknown>;
        }>(String(data.choices?.[0]?.message?.content || '{}'));
        if (parsed?.action) {
          return {
            action: parsed.action,
            summary: String(parsed.summary || 'Perintah edit diterapkan.').replace(/—/g, '-'),
            params: parsed.params || {},
            engineUsed: `local-openai:${model}`,
          };
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}


