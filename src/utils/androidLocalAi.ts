import type {
  AiAspectRatio,
  AiCaptionTone,
  AiScene,
  AiTheme,
  AudioBurstSignal,
  HeatmapPoint,
  SubtitleCue,
} from '../types/clipper';
import { formatClock } from './subtitles';
import { isAndroidDevice } from './mobilePlatform';
import { isCapacitorNativePlatform } from './apiBridge';
import type {
  DesktopHardwareProfile,
  EvaluatedLocalAiTier,
  HardwareCompatibilityVerdict,
  LocalAiRuntimeReport,
  LocalAiTierId,
  RamCapPercent,
  ResourceBudget,
  ScriptEngineId,
} from './localAiEngine';
import type { GeneratedCaptionPerPlatform } from './socialApi';
import {
  STICKMAN_LOCAL_LLM_RULES,
  buildStructuredStickmanScenePrompt,
  deriveCharacterSheetFromScript,
} from './stickmanPromptKnowledge';

export const ANDROID_LOCAL_PREFS_KEY = 'paijo.android.localPrefs.v1';

export interface AndroidLocalPrefs {
  ramCapPct: RamCapPercent;
  selectedTierId: LocalAiTierId;
  localModel: string;
  localEndpoint: string;
  openaiEndpoint: string;
  aiProvider: ScriptEngineId;
}

const DEFAULT_ANDROID_PREFS: AndroidLocalPrefs = {
  ramCapPct: 85,
  selectedTierId: 'tier_instant_builtin',
  localModel: 'qwen2.5:1.5b',
  localEndpoint: 'http://127.0.0.1:11434',
  openaiEndpoint: 'http://127.0.0.1:8080/v1',
  aiProvider: 'local_auto',
};

export function isAndroidLocalRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (Boolean(window.paijoDesktop?.isDesktop)) return false;
  return isAndroidDevice() || isCapacitorNativePlatform();
}

export function loadAndroidLocalPrefs(): AndroidLocalPrefs {
  try {
    const raw = localStorage.getItem(ANDROID_LOCAL_PREFS_KEY);
    if (!raw) return { ...DEFAULT_ANDROID_PREFS };
    const parsed = JSON.parse(raw) as Partial<AndroidLocalPrefs>;
    const ram = parsed.ramCapPct;
    const safeRam: RamCapPercent =
      ram === 80 || ram === 85 || ram === 90 || ram === 100 ? ram : 85;
    const tier = parsed.selectedTierId;
    const safeTier: LocalAiTierId =
      tier === 'tier_instant_builtin' ||
      tier === 'tier_compact_3b' ||
      tier === 'tier_optimal_16g_4g' ||
      tier === 'tier_pro_14b'
        ? tier
        : 'tier_instant_builtin';
    return {
      ramCapPct: safeRam,
      selectedTierId: safeTier,
      localModel: String(parsed.localModel || DEFAULT_ANDROID_PREFS.localModel).trim(),
      localEndpoint: String(parsed.localEndpoint || DEFAULT_ANDROID_PREFS.localEndpoint).trim(),
      openaiEndpoint: String(parsed.openaiEndpoint || DEFAULT_ANDROID_PREFS.openaiEndpoint).trim(),
      aiProvider: parsed.aiProvider || 'local_auto',
    };
  } catch {
    return { ...DEFAULT_ANDROID_PREFS };
  }
}

export function saveAndroidLocalPrefs(patch: Partial<AndroidLocalPrefs>): AndroidLocalPrefs {
  const current = loadAndroidLocalPrefs();
  const next: AndroidLocalPrefs = {
    ...current,
    ...patch,
    localModel:
      patch.localModel !== undefined
        ? String(patch.localModel || '').trim() || DEFAULT_ANDROID_PREFS.localModel
        : current.localModel,
    localEndpoint:
      patch.localEndpoint !== undefined
        ? String(patch.localEndpoint || '').trim() || DEFAULT_ANDROID_PREFS.localEndpoint
        : current.localEndpoint,
    openaiEndpoint:
      patch.openaiEndpoint !== undefined
        ? String(patch.openaiEndpoint || '').trim() || DEFAULT_ANDROID_PREFS.openaiEndpoint
        : current.openaiEndpoint,
  };
  try {
    localStorage.setItem(ANDROID_LOCAL_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}

function detectWebGlGpuName(): string {
  if (typeof document === 'undefined') return 'Mobile GPU (Adreno / Mali)';
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return 'Mobile GPU (Integrated)';
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '').trim();
      if (renderer) return renderer.slice(0, 72);
    }
    const base = String(gl.getParameter(gl.RENDERER) || '').trim();
    return base ? base.slice(0, 72) : 'Mobile GPU (Vulkan/WebGL)';
  } catch {
    return 'Mobile GPU (Adreno / Mali)';
  }
}

/**
 * Returns a battery/thermal-safe worker count for Android WebViews & browsers
 * to avoid multi-canvas OOM crashes during batch scene/voice generation.
 */
export function getAndroidSafeWorkerConcurrency(): number {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const memGb = typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : 6;
  return memGb <= 4 ? 1 : 2;
}

export function scanAndroidHardwareProfile(ramCapPct: RamCapPercent = 85): {
  hardware: DesktopHardwareProfile;
  budget: ResourceBudget;
} {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {
          deviceMemory?: number;
          gpu?: unknown;
        })
      : undefined;

  const cores = Math.max(2, Math.min(16, Number(nav?.hardwareConcurrency) || 8));
  const totalRamGb = Math.max(2, Math.min(24, Number(nav?.deviceMemory) || 6));
  const totalRamMb = Math.round(totalRamGb * 1024);

  // Estimate Android OS + WebView baseline ~42% usage for safe thermal budgeting
  const estimatedUsedPct = totalRamGb <= 4 ? 58 : totalRamGb <= 6 ? 48 : 40;
  const usedRamGb = Math.round(totalRamGb * (estimatedUsedPct / 100) * 10) / 10;
  const freeRamGb = Math.max(0.8, Math.round((totalRamGb - usedRamGb) * 10) / 10);
  const usedRamMb = Math.round(usedRamGb * 1024);
  const freeRamMb = Math.round(freeRamGb * 1024);

  const gpuName = detectWebGlGpuName();
  const hasWebGpu = Boolean(nav?.gpu);
  const isArmMaliOrAdreno = /adreno|mali|immortalis|xclipse|powervr/i.test(gpuName);

  // big.LITTLE CPU cap: protect efficiency cores and avoid mobile thermal throttling
  const maxSafeThreads = Math.max(2, Math.min(4, Math.floor(cores / 2) || 2));
  const maxAllowedRamGb = Math.round(totalRamGb * (ramCapPct / 100) * 10) / 10;
  const safeHeadroomRamGb = Math.max(0.5, Math.round((maxAllowedRamGb - usedRamGb) * 10) / 10);

  const hardware: DesktopHardwareProfile = {
    scannedAt: Date.now(),
    platform: isCapacitorNativePlatform() ? 'android-apk' : 'android-web',
    arch: 'arm64',
    cpuModel: `Android SoC (${cores} Cores · Big.LITTLE Safe)`,
    cpuCores: cores,
    totalRamMb,
    freeRamMb,
    usedRamMb,
    totalRamGb,
    freeRamGb,
    usedRamGb,
    ramUsagePct: estimatedUsedPct,
    gpus: [
      {
        name: gpuName,
        vramMb: Math.round(totalRamMb * 0.25),
        vramGb: Math.round(totalRamGb * 0.25 * 10) / 10,
        vendor: 'other',
        dedicated: false,
        architecture: isArmMaliOrAdreno ? 'arm-adreno-mali' : 'generic-vulkan',
        supportedBackends: hasWebGpu ? ['vulkan', 'cpu'] : ['cpu'],
        unifiedMemory: true,
      },
    ],
    primaryGpuName: gpuName,
    primaryGpuVendor: 'other',
    primaryGpuArchitecture: isArmMaliOrAdreno ? 'arm-adreno-mali' : 'generic-vulkan',
    supportedGpuBackends: hasWebGpu ? ['vulkan', 'cpu'] : ['cpu'],
    vramMb: 0,
    vramGb: 0,
    hasDedicatedGpu: false,
    freeDiskGb: 16,
    totalDiskGb: 64,
  };

  const budget: ResourceBudget = {
    ramCapPct,
    maxAllowedRamGb,
    currentRamUsagePct: estimatedUsedPct,
    currentUsedRamGb: usedRamGb,
    safeHeadroomRamGb,
    maxSafeThreads,
    recommendedNumCtx: totalRamGb >= 8 ? 2560 : 2048,
    recommendedNumGpu: 0,
    preferredGpuBackend: hasWebGpu ? 'vulkan' : 'cpu',
    gpuExecutionMode: 'cpu_only',
    recommendedMaxOutputTokens: 1400,
    keepAlive: '45s',
    isOverRamCap: estimatedUsedPct >= ramCapPct,
    preFlightBlocked: false,
  };

  return { hardware, budget };
}

async function fetchJsonFast<T>(
  url: string,
  init: RequestInit,
  timeoutMs = 900
): Promise<T> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

async function probeAndroidLocalServers(prefs: AndroidLocalPrefs): Promise<{
  ollama: { available: boolean; endpoint: string; models: string[] };
  openaiLocal: { available: boolean; endpoint: string; models: string[] };
}> {
  const ollamaEp = (prefs.localEndpoint || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const openAiBase = (prefs.openaiEndpoint || 'http://127.0.0.1:8080/v1').replace(/\/+$/, '');
  const openAiEp = openAiBase.endsWith('/v1') ? openAiBase : `${openAiBase}/v1`;

  const probeOllama = async () => {
    try {
      const data = await fetchJsonFast<{ models?: Array<{ name?: string }> }>(
        `${ollamaEp}/api/tags`,
        { method: 'GET' },
        850
      );
      const models = Array.isArray(data.models)
        ? data.models.map((m) => String(m.name || '').trim()).filter(Boolean)
        : [];
      return { available: true, endpoint: ollamaEp, models };
    } catch {
      return { available: false, endpoint: ollamaEp, models: [] as string[] };
    }
  };

  const probeOpenAi = async () => {
    try {
      const data = await fetchJsonFast<{ data?: Array<{ id?: string }> }>(
        `${openAiEp}/models`,
        { method: 'GET' },
        850
      );
      const models = Array.isArray(data.data)
        ? data.data.map((m) => String(m.id || '').trim()).filter(Boolean)
        : [];
      return { available: true, endpoint: openAiEp, models };
    } catch {
      return { available: false, endpoint: openAiEp, models: [] as string[] };
    }
  };

  const [ollama, openaiLocal] = await Promise.all([probeOllama(), probeOpenAi()]);
  return { ollama, openaiLocal };
}

function buildAndroidTiers(hardware: DesktopHardwareProfile): EvaluatedLocalAiTier[] {
  const ramGb = hardware.totalRamGb;
  const compactCompat = ramGb >= 8 ? 'optimal' : ramGb >= 6 ? 'limited' : 'heavy';
  return [
    {
      id: 'tier_instant_builtin',
      shortTierLabel: 'Instant',
      name: 'Android Instant · Built-in Offline AI',
      badge: 'Android Optimal · Zero Kuota',
      engineProvider: 'local_builtin',
      recommendedModel: 'paijo-android-offline',
      exampleModels: ['Paijo Android Built-in AI'],
      minTotalRamGb: 2,
      minFreeRamGb: 0.2,
      recommendedVramGb: 0,
      estimatedRamGb: 0.1,
      estimatedVramGb: 0,
      baseNumCtx: 2048,
      speedRating: 'Instan (< 0.5 detik)',
      qualityRating: 'Struktur Story & Hook',
      ramImpact: 'Super ringan (~80 MB), aman di HP Android RAM 3–12 GB tanpa panas berlebih.',
      gpuImpact: 'Canvas & WebCodecs hardware-accelerated untuk preview + ekspor MP4/WebM.',
      systemImpact: 'Baterai hemat, nol unduhan model raksasa, 100% bisa dipakai offline di APK.',
      summary: 'Mesin utama paling stabil di Android: Naskah, Highlight, Hook, Voice & Caption jalan langsung di HP.',
      compatibility: 'optimal',
      compatibilityLabel: 'Optimal · Siap Offline',
      reason: 'Dirancang khusus untuk arsitektur ARM Android tanpa membebani RAM.',
    },
    {
      id: 'tier_compact_3b',
      shortTierLabel: 'Tiny',
      name: 'Termux / LAN Ollama · Model 1.5B–3B',
      badge: 'Opsional Termux / Wi-Fi LAN',
      engineProvider: 'local_ollama',
      recommendedModel: 'qwen2.5:1.5b',
      exampleModels: ['qwen2.5:1.5b', 'qwen2.5:3b', 'gemma3:1b'],
      minTotalRamGb: 6,
      minFreeRamGb: 2.0,
      recommendedVramGb: 0,
      estimatedRamGb: 2.1,
      estimatedVramGb: 0,
      baseNumCtx: 2048,
      speedRating: 'Cepat via Termux / LAN PC',
      qualityRating: 'LLM Lokal Penuh',
      ramImpact: 'Menggunakan ~1.6–2.4 GB RAM (otomatis dibatasi ctx 2048 & thread big.LITTLE aman).',
      gpuImpact: 'Mengandalkan CPU ARM64 atau GPU PC jika disambungkan lewat IP LAN Ollama.',
      systemImpact: 'Cocok untuk HP RAM 8 GB+ (Termux Ollama / PocketPal) atau terhubung ke Ollama PC di Wi-Fi sama.',
      summary: 'Hubungkan ke Ollama/llama.cpp lokal Android (127.0.0.1:11434) atau alamat IP Ollama di jaringan Wi-Fi.',
      compatibility: compactCompat,
      compatibilityLabel:
        compactCompat === 'optimal'
          ? 'Optimal · RAM 8GB+'
          : compactCompat === 'limited'
            ? 'Terbatas · Lebih Halus via LAN'
            : 'Berat di HP RAM <=4GB',
      reason:
        compactCompat === 'heavy'
          ? 'HP <=4 GB RAM disarankan memakai Instant Offline atau server Ollama PC lewat Wi-Fi LAN.'
          : 'Kompatibel dengan Ollama Termux atau koneksi Wi-Fi LAN.',
    },
  ];
}

export async function buildAndroidLocalRuntimeReport(options?: {
  endpoint?: string;
  cloudGeminiAvailable?: boolean;
}): Promise<LocalAiRuntimeReport> {
  const prefs = loadAndroidLocalPrefs();
  const effectivePrefs: AndroidLocalPrefs = options?.endpoint
    ? { ...prefs, localEndpoint: options.endpoint.trim() }
    : prefs;

  const { hardware, budget } = scanAndroidHardwareProfile(effectivePrefs.ramCapPct);
  const [servers] = await Promise.all([probeAndroidLocalServers(effectivePrefs)]);
  const tiers = buildAndroidTiers(hardware);

  const recommendedScriptEngine: ScriptEngineId =
    servers.ollama.available && servers.ollama.models.length > 0
      ? 'local_ollama'
      : servers.openaiLocal.available
        ? 'local_openai'
        : 'local_builtin';

  const verdict: HardwareCompatibilityVerdict = {
    level: servers.ollama.available || servers.openaiLocal.available
      ? 'local_llm_optimal'
      : 'local_light_only',
    llmSupported: true,
    shouldRecommendCloud: false,
    recommendedTierId:
      servers.ollama.available && hardware.totalRamGb >= 6
        ? 'tier_compact_3b'
        : 'tier_instant_builtin',
    headline: `Android Local AI Siap (${hardware.totalRamGb} GB RAM · ${budget.maxSafeThreads} Thread Aman)`,
    summary:
      servers.ollama.available
        ? `Terhubung ke Ollama lokal/LAN (${servers.ollama.models[0] || servers.ollama.endpoint}). Fallback otomatis ke Built-in Offline AI aktif.`
        : 'Built-in Android Story, Highlight, Voice & Caption AI aktif 100% offline dengan hemat baterai & RAM.',
  };

  return {
    isDesktop: false,
    isAndroid: true,
    runtimeKind: 'android',
    executionMode: 'local',
    desktopOnly: false,
    checkedAt: Date.now(),
    builtinStory: {
      available: true,
      label: 'Paijo Android Built-in AI (Offline & Hemat RAM)',
    },
    ollama: servers.ollama,
    openaiLocal: servers.openaiLocal,
    cloudGemini: { available: Boolean(options?.cloudGeminiAvailable) },
    binaries: {
      ffmpeg: { available: false, optimized: false, accelerators: [] },
      whisper: { available: false },
    },
    localTts: {
      osSpeechAvailable: true,
      osEngineName: 'Android On-Device Voice Synth (16kHz WAV)',
      cadenceAvailable: true,
      voiceStudioAvailable: false,
      voiceStudioEndpoint: 'http://127.0.0.1:3900',
      voiceStudioProfilesCount: 0,
    },
    hardware,
    tiers,
    verdict,
    resourceBudget: budget,
    resourcePolicy: {
      ramCapPct: effectivePrefs.ramCapPct,
      selectedTierId: effectivePrefs.selectedTierId,
    },
    voiceStudioProfiles: [],
    hasOptimizedMediaRuntime: true,
    recommendedScriptEngine,
    recommendedVoiceEngine: 'local_cadence',
  };
}

// =========================================================================
// 1. Android On-Device Story & Scene Planner (0 API Keys, 100% Offline)
// =========================================================================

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
    if (!uniq.some((u) => u.toLowerCase() === w.toLowerCase())) uniq.push(w);
    if (uniq.length >= maxWords) break;
  }
  return uniq;
}

function capFirst(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Topik Pilihan';
}

interface AndroidBlueprint {
  title: string;
  narration: string;
  visualCue: string;
}

function buildAndroidActs(
  topic: string,
  shortTopic: string,
  kw: string[],
  videoType: string,
  theme: AiTheme,
  language: string
): AndroidBlueprint[] {
  const isId = language.toLowerCase() === 'id';
  const k1 = kw[0] || shortTopic;
  const k2 = kw[1] || (isId ? 'strategi inti' : 'core strategy');
  const k3 = kw[2] || (isId ? 'eksekusi harian' : 'daily execution');
  const k4 = kw[3] || (isId ? 'evaluasi rutin' : 'smart review');

  const moodCue =
    theme === 'tech'
      ? isId
        ? 'antarmuka biru neon futuristik berdata presisi'
        : 'futuristic blue neon interface with crisp data lines'
      : theme === 'editorial'
        ? isId
          ? 'tipografi editorial modern berlatar gelap tajam'
          : 'high-contrast editorial typography on dark canvas'
        : theme === 'minimal'
          ? isId
            ? 'komposisi minimalis bersih dengan ruang lega'
            : 'clean minimalist layout with focused negative space'
          : isId
            ? 'pencahayaan sinematik dramatis berfokus tajam'
            : 'dramatic cinematic lighting with shallow depth of field';

  if (isId && videoType === 'finance') {
    return [
      {
        title: `Realita Soal ${capFirst(k1)}`,
        narration: `Banyak orang merasa penghasilan mereka habis tanpa jejak tiap akhir bulan. Padahal akar masalahnya sering bukan pada kecilnya gaji, melainkan cara menata ${topic} sejak hari pertama gajian.`,
        visualCue: `Grafik arus kas menyorot angka kunci, ${moodCue}`,
      },
      {
        title: 'Bocor Halus Pengeluaran Harian',
        narration: `Kebocoran terbesar jarang datang dari belanja besar, melainkan transaksi kecil berulang yang luput dicatat. Sebelum mengejar teknik ${k2}, hentikan dulu pos impulsif yang menggerogoti tabungan.`,
        visualCue: `Ilustrasi kebocoran anggaran harian secara visual, ${moodCue}`,
      },
      {
        title: 'Peta Finansial Anti Rumit',
        narration: `Kita bahas kerangka ${topic} dalam langkah yang sangat praktis. Kamu tidak butuh aplikasi rumit, cukup sistem pemisahan dana otomatis sejak uang masuk.`,
        visualCue: `Diagram 4 pilar pengelolaan dana pribadi, ${moodCue}`,
      },
      {
        title: 'Audit Arus Kas 7 Hari',
        narration: `Catat seluruh pengeluaran selama tujuh hari penuh tanpa menghakimi diri sendiri. Dari situ terlihat jelas porsi mana yang bisa dialihkan untuk memperkuat ${k1}.`,
        visualCue: `Daftar kategori pengeluaran dengan persentase, ${moodCue}`,
      },
      {
        title: 'Aturan Gajian Hari Pertama',
        narration: `Begitu gaji masuk, langsung pisahkan dana darurat dan pos ${k2} ke rekening berbeda. Jangan menunggu sisa akhir bulan karena sisa itu hampir tidak pernah ada.`,
        visualCue: `Tiga pos alokasi otomatis yang rapi, ${moodCue}`,
      },
      {
        title: 'Membangun Benteng Darurat',
        narration: `Pastikan tersedia penyangga minimal tiga bulan biaya hidup. Dana darurat menjaga rencana ${topic} tetap aman saat ada kebutuhan mendadak.`,
        visualCue: `Perisai pelindung tabungan stabil, ${moodCue}`,
      },
      {
        title: 'Aset Vs Beban Konsumtif',
        narration: `Setiap keputusan besar dalam ${k1} diukur dari dua hal: menambah arus kas masa depan atau sekadar menambah biaya perawatan bulanan.`,
        visualCue: `Perbandingan aset produktif vs beban cicilan, ${moodCue}`,
      },
      {
        title: 'Efek Majemuk Konsistensi',
        narration: `Nominal kecil yang dijaga konsisten tiap bulan selalu mengalahkan niat besar yang berhenti di minggu kedua. Waktu adalah pengungkit terbaik untuk ${k3}.`,
        visualCue: `Kurva eksponensial pertumbuhan jangka panjang, ${moodCue}`,
      },
      {
        title: 'Aksi Minggu Ini',
        narration: `Mulai dari satu langkah malam ini: pisahkan rekening tabungan dan tentukan satu target ${k4} untuk tiga puluh hari ke depan.`,
        visualCue: `Kartu aksi 3 langkah cepat minggu pertama, ${moodCue}`,
      },
    ];
  }

  if (isId && videoType === 'prehistoric') {
    return [
      {
        title: `Misteri Di Balik ${capFirst(shortTopic)}`,
        narration: `Pernahkah kamu membayangkan bagaimana peristiwa besar dalam ${topic} mengubah arah sejarah manusia? Di balik catatan singkat buku sejarah, tersimpan detail menakjubkan.`,
        visualCue: `Siluet arsip sejarah menembus kabut waktu, ${moodCue}`,
      },
      {
        title: 'Jejak Awal Yang Terlupakan',
        narration: `Semua bermula dari kondisi geografis dan sosial yang sangat berbeda. Peneliti modern menemukan bahwa faktor ${k1} memegang peran kunci sejak awal era itu.`,
        visualCue: `Peta kuno dan artefak penanda era awal, ${moodCue}`,
      },
      {
        title: 'Titik Balik Krusial',
        narration: `Ketegangan menumpuk perlahan hingga keputusan penting seputar ${k2} memicu perubahan besar yang tidak pernah diduga sebelumnya.`,
        visualCue: `Garis waktu kronologis dengan penanda momen kritis, ${moodCue}`,
      },
      {
        title: 'Fakta Arsip Vs Mitos',
        narration: `Kisah populer sering menyederhanakan cerita menjadi hitam putih. Dokumen sejarah justru memperlihatkan ketahanan luar biasa dan negosiasi di tengah krisis ${topic}.`,
        visualCue: `Perbandingan dokumen asli dan kisah populer, ${moodCue}`,
      },
      {
        title: 'Dampak Hingga Zaman Modern',
        narration: `Gelombang perubahan dari ${topic} ikut membentuk jalur dagang, budaya, serta cara kita memandang ${k3} hingga hari ini.`,
        visualCue: `Transisi masa lampau menuju lanskap kota modern, ${moodCue}`,
      },
    ];
  }

  if (isId && videoType === 'pov') {
    return [
      {
        title: `Hari Pertama Memulai ${capFirst(shortTopic)}`,
        narration: `Bayangkan kamu bangun pagi ini dan memutuskan berhenti menunda ${topic}. Campur aduk antara ragu dan semangat, karena langkah pertama selalu terasa paling berat.`,
        visualCue: `Sudut pandang orang pertama menatap layar kerja pagi hari, ${moodCue}`,
      },
      {
        title: 'Minggu Pertama Penuh Ragu',
        narration: `Di awal perjalanan, kamu sempat membandingkan progresmu dengan orang yang sudah mahir di ${k1}. Padahal setiap ahli juga pernah melewati fase kikuk ini.`,
        visualCue: `Meja sunyi dengan catatan kecil penuh coretan evaluasi, ${moodCue}`,
      },
      {
        title: 'Titik Balik Kebiasaan Kecil',
        narration: `Semuanya mulai berubah saat kamu berhenti mengejar sempurna dan fokus menyelesaikan satu target ${k2} selama dua puluh menit setiap hari.`,
        visualCue: `Satu target prioritas dilingkari terang di agenda harian, ${moodCue}`,
      },
      {
        title: 'Hasil Nyata Konsistensi',
        narration: `Sebulan berlalu, hal yang dulu terasa berat kini menjadi rutinitas otomatis. Teruskan satu langkah kecil hari ini agar ${k3} berbuah nyata.`,
        visualCue: `Kilas balik progres hari pertama hingga stabil, ${moodCue}`,
      },
    ];
  }

  if (!isId) {
    return [
      {
        title: `The Truth About ${capFirst(shortTopic)}`,
        narration: `Most people consume endless tips about ${topic} yet see zero real traction. The missing piece is rarely effort; it is starting in the right sequence around ${k1}.`,
        visualCue: `Bold opening spotlighting the core challenge, ${moodCue}`,
      },
      {
        title: 'Why Generic Advice Fails',
        narration: `Generic checklists fall apart during busy weeks. Before scaling ${k2}, remove the hidden daily friction draining momentum early on.`,
        visualCue: `Side-by-side comparison of fragile habits vs resilient systems, ${moodCue}`,
      },
      {
        title: `Mastering ${capFirst(k1)} First`,
        narration: `Focus on getting ${k1} right at small scale. Once the cause-and-effect clicks, every decision around ${topic} becomes obvious.`,
        visualCue: `Clean structural diagram showing cause and effect, ${moodCue}`,
      },
      {
        title: `Simplifying ${capFirst(k2)}`,
        narration: `Complexity kills consistency. Shrink ${k2} into a repeatable fifteen-minute daily routine you can complete even on tired evenings.`,
        visualCue: `Minimal daily routine block highlighted sharply, ${moodCue}`,
      },
      {
        title: `Scaling With ${capFirst(k3)}`,
        narration: `Once your baseline habit locks in, double down on ${k3}. Track one honest weekly metric and eliminate low-impact busywork.`,
        visualCue: `Upward progress curve highlighting high-leverage actions, ${moodCue}`,
      },
      {
        title: `Your 7-Day Action Step`,
        narration: `Keep ${k4} practical: pick one anchor hour today, block distractions for twenty minutes, and keep your streak unbroken all week.`,
        visualCue: `Seven-day checklist filling cleanly, ${moodCue}`,
      },
    ];
  }

  // Indonesian general high-retention blueprint
  return [
    {
      title: `Hook: Kenapa ${capFirst(shortTopic)} Penting`,
      narration: `Pernahkah kamu merasa sudah belajar keras soal ${topic}, tetapi hasilnya tetap jalan di tempat? Ternyata sembilan dari sepuluh pemula melewatkan satu fondasi penting sebelum praktik.`,
      visualCue: `Visual pembuka kontras tajam menyorot inti topik, ${moodCue}`,
    },
    {
      title: 'Mitos Yang Sering Menjebak',
      narration: `Banyak orang mengira hasil di bidang ${k1} hanya soal alat mahal atau bakat bawaan. Faktanya, urutan kerja yang tepat jauh lebih menentukan daripada modal awal.`,
      visualCue: `Perbandingan mitos vs fakta bertipografi tegas, ${moodCue}`,
    },
    {
      title: 'Peta Besar Langkah Praktis',
      narration: `Hari ini kita urai ${topic} secara runtut dari dasar, studi kasus lapangan, sampai checklist harian yang langsung bisa kamu jalankan dari HP atau laptop.`,
      visualCue: `Peta jalur 4 tahap yang tersusun vertikal, ${moodCue}`,
    },
    {
      title: `Memahami Akar ${capFirst(k1)}`,
      narration: `Sebelum masuk teknik lanjutan, pahami dulu logika dasar di balik ${k1}. Saat paham prinsipnya, kamu bisa menyesuaikan strategi di situasi apa pun.`,
      visualCue: `Diagram alur sebab-akibat sederhana, ${moodCue}`,
    },
    {
      title: `Pilar Pertama: ${capFirst(k2)}`,
      narration: `Langkah tercepat untuk mulai adalah merapikan ${k2}. Sistem sederhana yang diulang tiap hari selalu mengalahkan rencana rumit yang berhenti di tengah jalan.`,
      visualCue: `Blok fondasi bertumpuk stabil dengan checklist, ${moodCue}`,
    },
    {
      title: 'Eksekusi 20 Menit Pertama',
      narration: `Jangan tunggu kondisi sempurna untuk menjalankan ${topic}. Gunakan aturan dua puluh menit hari ini: selesaikan versi paling ringkas agar momentum langsung bergerak.`,
      visualCue: `Stopwatch 20 menit dan kartu aksi cepat, ${moodCue}`,
    },
    {
      title: `Optimasi ${capFirst(k3)}`,
      narration: `Setelah ritme terbentuk, tingkatkan kualitas lewat ${k3}. Pangkas langkah bertele-tele dan fokus ke dua aktivitas yang memberi dampak terbesar.`,
      visualCue: `Corong penyaringan aktivitas efektif vs pemborosan, ${moodCue}`,
    },
    {
      title: `Evaluasi Berbasis ${capFirst(k4)}`,
      narration: `Catat progres nyata setiap akhir minggu menggunakan indikator ${k4}. Dari evaluasi singkat inilah kualitas hasil terus naik secara konsisten.`,
      visualCue: `Dasbor metrik progres mingguan kontras tinggi, ${moodCue}`,
    },
    {
      title: 'Penutup & Langkah Hari Ini',
      narration: `Sekarang kamu sudah memegang panduan utuh tentang ${topic}. Ambil langkah pertama hari ini, simpan draf ini, dan lihat perubahannya dalam tiga puluh hari ke depan.`,
      visualCue: `Ringkasan 3 poin utama di layar penutup, ${moodCue}`,
    },
  ];
}

function expandAndroidScenes(
  acts: AndroidBlueprint[],
  targetScenes: number,
  shortTopic: string,
  language: string,
  theme: AiTheme
): AndroidBlueprint[] {
  if (acts.length >= targetScenes) return acts.slice(0, targetScenes);
  const isId = language.toLowerCase() === 'id';
  const extrasId = [
    (t: string, n: number): AndroidBlueprint => ({
      title: `Pendalaman #${n}: Detail Praktis`,
      narration: `Mari perjelas teknis di balik ${t}. Awali dari langkah ringan selama sepuluh menit pertama agar alur kerja terasa natural sebelum menambah intensitas.`,
      visualCue: `Sorotan langkah bernomor urut bergaya ${theme}`,
    }),
    (t: string, n: number): AndroidBlueprint => ({
      title: `Simulasi Kasus #${n}`,
      narration: `Saat menghadapi kendala waktu di lapangan soal ${t}, siapkan daftar periksa tiga poin supaya eksekusi tetap rapi tanpa panik.`,
      visualCue: `Kartu simulasi kasus dengan poin keputusan utama`,
    }),
    (t: string, n: number): AndroidBlueprint => ({
      title: `Trik Percepatan #${n}`,
      narration: `Perbaikan lima persen pada titik krusial ${t} jauh lebih efektif daripada mengulang semuanya dari nol setiap minggu.`,
      visualCue: `Grafik peningkatan bertahap +5% di layar`,
    }),
  ];
  const extrasEn = [
    (t: string, n: number): AndroidBlueprint => ({
      title: `Deep Dive #${n}: Key Mechanics`,
      narration: `Zoom in on the core workflow behind ${t}. Sequence the smallest high-leverage action first so momentum holds steady on busy days.`,
      visualCue: `Close-up numbered step layout in ${theme} style`,
    }),
    (t: string, n: number): AndroidBlueprint => ({
      title: `Field Example #${n}`,
      narration: `Under tight real-world schedules around ${t}, a three-line pre-check keeps execution crisp without second-guessing.`,
      visualCue: `Scenario card with clear decision cues`,
    }),
  ];

  const out: AndroidBlueprint[] = [];
  let extraNeeded = targetScenes - acts.length;
  let seq = 1;
  for (let i = 0; i < acts.length; i++) {
    out.push(acts[i]);
    if (extraNeeded > 0 && i < acts.length - 1) {
      const slots = acts.length - 1 - i;
      const take = Math.min(extraNeeded, Math.max(1, Math.ceil(extraNeeded / slots)));
      for (let k = 0; k < take; k++) {
        const pool = isId ? extrasId : extrasEn;
        out.push(pool[(seq - 1) % pool.length](shortTopic, seq));
        seq++;
        extraNeeded--;
      }
    }
  }
  return out.slice(0, targetScenes);
}

function tryParseJsonLoose<T>(rawText: string): T | null {
  try {
    const cleaned = rawText
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/i, '')
      .trim();
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first < 0 || last <= first) return null;
    return JSON.parse(cleaned.slice(first, last + 1)) as T;
  } catch {
    return null;
  }
}

export async function generateAndroidLocalScript(params: {
  prompt: string;
  sceneCount: number;
  targetDurationMin: number;
  language: string;
  visualTheme: AiTheme;
  videoType: string;
  aspectRatio: AiAspectRatio;
  aiProvider: ScriptEngineId;
  localModel?: string;
  localEndpoint?: string;
}): Promise<{
  title: string;
  summary: string;
  totalDurationSec: number;
  scenes: AiScene[];
  engineUsed: string;
  resourceNotice: string;
}> {
  const cleanPrompt = params.prompt.trim();
  const targetTotalSec = Math.max(180, Math.round((params.targetDurationMin || 5) * 60));
  const targetScenes = Math.max(12, Math.min(45, Number(params.sceneCount) || 22));
  const prefs = loadAndroidLocalPrefs();
  const { budget } = scanAndroidHardwareProfile(prefs.ramCapPct);

  const normalizeScenes = (
    rawScenes: Array<{
      visualTitle?: string;
      narration?: string;
      imagePrompt?: string;
      durationSec?: number;
    }>,
    rawTitle: string,
    engineUsed: string,
    resourceNotice: string
  ) => {
    const usable = rawScenes.slice(0, targetScenes);
    const perScene = Math.max(10, Math.round((targetTotalSec / Math.max(1, usable.length)) * 10) / 10);
    let cursor = 0;
    const scenes: AiScene[] = usable.map((item, idx) => {
      const startSec = cursor;
      const isLast = idx === usable.length - 1;
      const dur = isLast
        ? Math.max(10, Math.round(Math.max(10, targetTotalSec - startSec) * 10) / 10)
        : Math.max(8, Number(item.durationSec) || perScene);
      const endSec = startSec + dur;
      cursor = endSec;
      const nar = String(item.narration || '').replace(/—/g, '-').trim();
      return {
        index: idx + 1,
        visualTitle: String(item.visualTitle || `Adegan ${idx + 1}`).replace(/—/g, '-').trim(),
        narration: nar,
        captionText: nar,
        imagePrompt:
          String(item.imagePrompt || '').trim() ||
          `Visual ${params.aspectRatio} bertema ${params.visualTheme} untuk "${String(item.visualTitle || `Adegan ${idx + 1}`).trim()}": ${nar.split(/[.!?]/)[0]?.slice(0, 90) || ''}`,
        durationSec: dur,
        timestampLabel: `${formatClock(startSec)}-${formatClock(endSec)}`,
      };
    });
    const actualTotal = Math.round(scenes.reduce((a, b) => a + b.durationSec, 0));
    return {
      title: String(rawTitle || cleanPrompt.slice(0, 64)).replace(/—/g, '-').trim(),
      summary: cleanPrompt.slice(0, 140),
      totalDurationSec: actualTotal,
      scenes,
      engineUsed,
      resourceNotice,
    };
  };

  // Try Termux / LAN Ollama if explicitly requested or local_auto discovers it live
  if (params.aiProvider === 'local_ollama' || params.aiProvider === 'local_auto') {
    const ep = (params.localEndpoint || prefs.localEndpoint || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const model = params.localModel || prefs.localModel || 'qwen2.5:1.5b';
    try {
      const tags = await fetchJsonFast<{ models?: Array<{ name?: string }> }>(
        `${ep}/api/tags`,
        { method: 'GET' },
        750
      );
      const availModels = (tags.models || []).map((m) => String(m.name || '').trim()).filter(Boolean);
      const pickedModel = availModels.includes(model) ? model : availModels[0] || model;
      if (availModels.length > 0) {
        const llmPrompt = `Buat naskah video ${params.aspectRatio} durasi ${params.targetDurationMin} menit (${targetScenes} adegan) dalam bahasa ${params.language} bergaya ${params.videoType} & visual ${params.visualTheme}.
Topik: "${cleanPrompt}"
Aturan wajib imagePrompt (tulis dalam bahasa Inggris dengan format 6 bagian Google Flow Stickman):
${STICKMAN_LOCAL_LLM_RULES}
Jawab HANYA JSON valid:
{"title":"judul singkat","scenes":[{"visualTitle":"judul adegan 3-5 kata","narration":"2-3 kalimat padat natural","imagePrompt":"[SCENE 01] ... Setting: ... Composition: ... Lighting and color: ... Style and continuity: ... Restrictions: ..."}]}`;

        const data = await fetchJsonFast<{ message?: { content?: string }; response?: string }>(
          `${ep}/api/chat`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: pickedModel,
              stream: false,
              format: 'json',
              keep_alive: '90s',
              options: {
                num_ctx: budget.recommendedNumCtx,
                num_thread: budget.maxSafeThreads,
                num_predict: budget.recommendedMaxOutputTokens,
                temperature: 0.48,
                repeat_penalty: 1.12,
              },
              messages: [
                {
                  role: 'system',
                  content:
                    'Output strictly valid JSON matching the scenes schema. Every imagePrompt MUST follow the 6-part Google Flow Stickman blueprint in English ([SCENE XX], Setting:, Composition:, Lighting and color:, Style and continuity:, Restrictions:).',
                },
                { role: 'user', content: llmPrompt },
              ],
            }),
          },
          35_000
        );
        const parsed = tryParseJsonLoose<{
          title?: string;
          scenes?: Array<{ visualTitle?: string; narration?: string; imagePrompt?: string }>;
        }>(String(data.message?.content || data.response || '{}'));
        if (Array.isArray(parsed?.scenes) && parsed!.scenes!.length >= 6) {
          const expanded = expandAndroidScenes(
            parsed!.scenes!.map((s, idx) => ({
              title: String(s.visualTitle || `Adegan ${idx + 1}`),
              narration: String(s.narration || ''),
              visualCue: String(s.imagePrompt || ''),
            })),
            targetScenes,
            cleanPrompt.slice(0, 56),
            params.language,
            params.visualTheme
          );
          const androidLlmSheet = deriveCharacterSheetFromScript(
            parsed!.title || cleanPrompt,
            expanded.map((e) => `${e.title} ${e.narration}`).join(' ')
          );
          return normalizeScenes(
            expanded.map((e, idx) => ({
              visualTitle: e.title,
              narration: e.narration,
              imagePrompt: buildStructuredStickmanScenePrompt({
                sceneIndex: idx,
                visualTitle: e.title,
                narration: e.narration,
                rawCue: e.visualCue,
                aspectRatio: params.aspectRatio,
                characterSheet: androidLlmSheet,
              }),
            })),
            parsed!.title || cleanPrompt.slice(0, 64),
            `Android Ollama (${pickedModel})`,
            `Big.LITTLE safe (${budget.maxSafeThreads} threads · ctx ${budget.recommendedNumCtx})`
          );
        }
      }
    } catch {
      // Seamless offline fallback to Built-in Android Story AI below
    }
  }

  // Deterministic Built-in Android Story AI (< 5ms, 0 API key, 100% offline in APK)
  const shortTopic =
    cleanPrompt.split(/[.,;:!?]/)[0].trim().slice(0, 64) || cleanPrompt.slice(0, 64);
  const kw = extractKeywords(cleanPrompt, 4);
  const baseActs = buildAndroidActs(
    cleanPrompt,
    shortTopic,
    kw,
    params.videoType,
    params.visualTheme,
    params.language
  );
  const expanded = expandAndroidScenes(
    baseActs,
    targetScenes,
    shortTopic,
    params.language,
    params.visualTheme
  );

  const offlineSheet = deriveCharacterSheetFromScript(
    shortTopic,
    expanded.map((bp) => `${bp.title} ${bp.narration}`).join(' ')
  );
  return normalizeScenes(
    expanded.map((bp, idx) => ({
      visualTitle: bp.title,
      narration: bp.narration,
      imagePrompt: buildStructuredStickmanScenePrompt({
        sceneIndex: idx,
        visualTitle: bp.title,
        narration: bp.narration,
        rawCue: bp.visualCue,
        aspectRatio: params.aspectRatio,
        characterSheet: offlineSheet,
      }),
    })),
    capFirst(shortTopic),
    'Android Built-in AI (Offline)',
    `Optimal Android · 100% Offline (${budget.maxSafeThreads} thread aman)`
  );
}

// =========================================================================
// 2. Android On-Device Speech Cadence Audio Synth (16kHz Mono PCM WAV)
// =========================================================================

const FEMALE_VOICE_IDS = new Set([
  'sikedewo',
  'sari',
  'maya',
  'nadia',
  'nichalia',
  'kore',
  'aoede',
  'zephyr',
  'leda',
  'sulafat',
]);

function encodeInt16MonoWavToDataUrl(samples: Int16Array, sampleRate: number): string {
  const dataBytes = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, samples[i], true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

/**
 * Generates an on-device PCM16 16kHz mono `.wav` audio track paced to the exact reading cadence
 * of `text` so Android APK preview and Canvas/WebCodecs export succeed 100% offline.
 */
export function synthesizeAndroidLocalSpeechWav(params: {
  text: string;
  voiceName?: string;
  style?: string;
}): {
  audioDataUrl: string;
  engineUsed: string;
  durationSec: number;
  engineQuality: 'fallback_tone';
  isFallbackTone: true;
} {
  const cleanText = String(params.text || '').trim();
  const words = cleanText.split(/\s+/).filter(Boolean);
  const wordCount = Math.max(4, words.length);
  const styleText = String(params.style || '');
  const wordsPerSec = /energetic|fast/i.test(styleText)
    ? 3.1
    : /bright|friendly/i.test(styleText)
      ? 2.85
      : /calm|warm|storyteller|documentary|tender|soft/i.test(styleText)
        ? 2.35
        : 2.65;
  const durationSec = Math.max(4.5, Math.min(35, wordCount / wordsPerSec));
  const sampleRate = 16000;
  const totalSamples = Math.floor(durationSec * sampleRate);
  const pcm = new Int16Array(totalSamples);

  const voiceKey = String(params.voiceName || 'ricky').toLowerCase();
  const isFemale = FEMALE_VOICE_IDS.has(voiceKey);
  const baseFreq =
    voiceKey === 'ricky'
      ? 120
      : voiceKey === 'sikedewo'
        ? 202
        : voiceKey === 'todd'
          ? 151
          : voiceKey === 'nichalia'
            ? 232
            : isFemale
              ? 212
              : 142;
  const formant2 = isFemale ? 540 : 390;

  // Compute deterministic syllable cadence gates across words
  const slotSamples = Math.max(1200, Math.floor(totalSamples / wordCount));
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const wordIdx = Math.min(wordCount - 1, Math.floor(i / slotSamples));
    const localPos = (i % slotSamples) / slotSamples;

    // Gentle pause between phrases / end of word
    const syllablePulse = Math.sin(localPos * Math.PI);
    const wordLenBias = Math.min(1, 0.55 + ((words[wordIdx]?.length || 4) % 5) * 0.09);
    const pitchDrop = 1 - 0.04 * (i / totalSamples) + 0.025 * Math.sin(2 * Math.PI * 1.4 * t);

    const fund = Math.sin(2 * Math.PI * baseFreq * pitchDrop * t);
    const overtone = 0.28 * Math.sin(2 * Math.PI * formant2 * pitchDrop * t);
    const warmth = 0.16 * Math.sin(2 * Math.PI * (baseFreq * 1.5) * t);

    const fadeIn = Math.min(1, i / (sampleRate * 0.1));
    const fadeOut = Math.min(1, (totalSamples - 1 - i) / (sampleRate * 0.15));
    const env = Math.max(0, syllablePulse) * wordLenBias * fadeIn * fadeOut;

    const val = (fund + overtone + warmth) * 0.09 * env;
    pcm[i] = Math.max(-32767, Math.min(32767, Math.round(val * 32767)));
  }

  return {
    audioDataUrl: encodeInt16MonoWavToDataUrl(pcm, sampleRate),
    engineUsed: `android-cadence-wav:${params.voiceName || 'ricky'}`,
    durationSec: Math.round(durationSec * 100) / 100,
    engineQuality: 'fallback_tone',
    isFallbackTone: true,
  };
}

// =========================================================================
// 3. Android On-Device Viral Highlight Finder, Hook Rewriter & Translator
// =========================================================================

export interface AndroidHighlightClipResult {
  startCueIndex: number;
  endCueIndex: number;
  title: string;
  hook: string;
  score: number;
  hookScore: number;
  flowScore: number;
  valueScore: number;
  heatScore: number;
  peakSec?: number;
  reason: string;
  isCompilation?: boolean;
  segments?: Array<{ s: number; e: number; note?: string }>;
}

function parseClockToSec(raw: string): number | null {
  const parts = raw.trim().split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function parseClockRange(focusPrompt: string): { startSec: number; endSec: number } | null {
  const m = focusPrompt.match(
    /(\d{1,2}:\d{2}(?::\d{2})?)\s*(?:-|–|to|sampai|hingga|sd)\s*(\d{1,2}:\d{2}(?::\d{2})?)/i
  );
  if (!m) return null;
  const s = parseClockToSec(m[1]);
  const e = parseClockToSec(m[2]);
  if (s === null || e === null || e <= s + 2) return null;
  return { startSec: s, endSec: e };
}

function maxHeat(heatmap: HeatmapPoint[] | undefined, s: number, e: number): number {
  if (!heatmap?.length) return 0;
  let best = 0;
  for (const pt of heatmap) {
    if (pt.e >= s && pt.s <= e && pt.v > best) best = pt.v;
  }
  return best;
}

function maxAudioBurst(
  signals: AudioBurstSignal[] | undefined,
  s: number,
  e: number
): { peakRatio: number; hasSilenceExplosion: boolean } {
  if (!signals?.length) return { peakRatio: 0, hasSilenceExplosion: false };
  let peakRatio = 0;
  let hasSilenceExplosion = false;
  for (const sig of signals) {
    if (sig.e >= s && sig.s <= e) {
      if (sig.peakRatio > peakRatio) peakRatio = sig.peakRatio;
      if (sig.isSilenceExplosion) hasSilenceExplosion = true;
    }
  }
  return { peakRatio, hasSilenceExplosion };
}

export async function findAndroidLocalHighlights(params: {
  cues: SubtitleCue[];
  minDur: number;
  maxDur: number;
  limit: number;
  uiLocale: string;
  focusPrompt?: string;
  compilationMode?: boolean;
  heatmap?: HeatmapPoint[];
  audioSignals?: AudioBurstSignal[];
}): Promise<{ clips: AndroidHighlightClipResult[]; engineUsed: string }> {
  const cues = params.cues;
  const minDur = Math.max(10, Number(params.minDur) || 30);
  const maxDur = Math.max(minDur + 5, Number(params.maxDur) || 90);
  const limit = Math.max(1, Math.min(15, Number(params.limit) || 8));
  const focus = String(params.focusPrompt || '').trim().slice(0, 240);
  const compilation = Boolean(params.compilationMode);

  if (!compilation && focus) {
    const exact = parseClockRange(focus);
    if (exact && cues.length > 0) {
      let sIdx = cues.findIndex((c) => c.end > exact.startSec);
      if (sIdx < 0) sIdx = Math.max(0, cues.length - 1);
      let eIdx = sIdx;
      for (let i = sIdx; i < cues.length; i++) {
        if (cues[i].start < exact.endSec) eIdx = i;
        else break;
      }
      const heat = maxHeat(params.heatmap, exact.startSec, exact.endSec);
      return {
        engineUsed: 'android-exact-clock-range',
        clips: [
          {
            startCueIndex: sIdx,
            endCueIndex: Math.max(sIdx, eIdx),
            title: cues[sIdx]?.text.slice(0, 68) || `Segmen ${formatClock(exact.startSec)}`,
            hook: cues[sIdx]?.text.slice(0, 120) || '',
            score: Math.min(99, 92 + (heat >= 0.6 ? 5 : 0)),
            hookScore: 92,
            flowScore: 90,
            valueScore: 92,
            heatScore: Math.round(heat * 100),
            peakSec: Math.round(((exact.startSec + exact.endSec) / 2) * 100) / 100,
            reason: `Dipilih persis sesuai rentang waktu (${formatClock(exact.startSec)} - ${formatClock(exact.endSec)}).`,
          },
        ],
      };
    }
  }

  const effMin = compilation ? 5 : minDur;
  const effMax = compilation ? 22 : maxDur;
  const effLimit = compilation ? Math.min(10, Math.max(4, limit)) : limit;
  const hookRx =
    /\b(kenapa|mengapa|rahasia|ternyata|jangan|fakta|cara|tips|why|how|secret|never|mistake|truth|stop|actually|tapi|padahal|however|kaget|parah|gila|lucu)\b|\?/i;
  const payoffRx =
    /\b(kuncinya|intinya|artinya|solusinya|hasilnya|kesimpulannya|terbukti|therefore|result|key|lesson|takeaway|akhirnya|berhasil)\b/i;
  const focusKw = focus ? extractKeywords(focus, 8).map((k) => k.toLowerCase()) : [];

  const scored: Array<AndroidHighlightClipResult & { sSec: number; eSec: number }> = [];
  for (let i = 0; i < cues.length; i++) {
    const startSec = cues[i].start;
    let endIdx = i;
    while (endIdx + 1 < cues.length && cues[endIdx + 1].end - startSec <= effMax) {
      endIdx++;
      if (cues[endIdx].end - startSec >= effMin && /[.!?]$/.test(cues[endIdx].text)) break;
    }
    const dur = cues[endIdx].end - startSec;
    if (dur < Math.min(effMin * 0.65, compilation ? 4.5 : 12)) continue;

    const firstText = cues[i].text;
    const windowText = cues
      .slice(i, endIdx + 1)
      .map((c) => c.text)
      .join(' ');
    const lower = windowText.toLowerCase();

    let hookScore = 62;
    if (hookRx.test(firstText)) hookScore += 20;
    if (/\d/.test(firstText)) hookScore += 8;
    hookScore = Math.min(98, hookScore);

    let flowScore = 66;
    if (/[.!?]$/.test(cues[endIdx].text)) flowScore += 14;
    if (dur >= effMin && dur <= effMax) flowScore += 12;
    flowScore = Math.min(98, flowScore);

    let valueScore = 62;
    if (payoffRx.test(windowText)) valueScore += 18;
    if (windowText.length > 90) valueScore += 8;

    let focusHits = 0;
    for (const kw of focusKw) {
      if (lower.includes(kw)) focusHits++;
    }
    if (focusKw.length > 0) {
      valueScore = focusHits > 0 ? Math.min(99, valueScore + focusHits * 10) : Math.max(40, valueScore - 16);
    }
    valueScore = Math.min(98, valueScore);

    const heat = maxHeat(params.heatmap, startSec, cues[endIdx].end);
    const burst = maxAudioBurst(params.audioSignals, startSec, cues[endIdx].end);
    const base = Math.round(hookScore * 0.4 + flowScore * 0.3 + valueScore * 0.3);
    const boost = (burst.hasSilenceExplosion ? 9 : burst.peakRatio >= 1.85 ? 5 : 0);
    const total = Math.min(
      99,
      (heat >= 0.6 ? Math.round(base * 0.8 + heat * 100 * 0.2) : base) + boost
    );

    const reasons: string[] = [];
    if (focusHits > 0) reasons.push(`Cocok fokus "${focus}".`);
    if (heat >= 0.6) reasons.push(`Replay tinggi (${Math.round(heat * 100)}%).`);
    if (burst.hasSilenceExplosion) reasons.push('Klimaks audio dramatis.');
    if (hookRx.test(firstText)) reasons.push('Hook pembuka kuat.');
    if (!reasons.length) reasons.push('Segmen padat (Android Offline AI).');

    scored.push({
      startCueIndex: i,
      endCueIndex: endIdx,
      sSec: startSec,
      eSec: cues[endIdx].end,
      title: firstText.slice(0, 68),
      hook: firstText.slice(0, 125),
      score: total,
      hookScore,
      flowScore,
      valueScore,
      heatScore: Math.round(heat * 100),
      peakSec: Math.round((startSec + dur * 0.6) * 100) / 100,
      reason: reasons.join(' '),
    });
  }

  scored.sort((a, b) => b.score - a.score);
  const picked: AndroidHighlightClipResult[] = [];
  const used: Array<{ s: number; e: number }> = [];
  for (const item of scored) {
    if (picked.length >= effLimit) break;
    if (used.some((r) => Math.max(r.s, item.sSec) < Math.min(r.e, item.eSec) - 4)) continue;
    used.push({ s: item.sSec, e: item.eSec });
    picked.push({
      startCueIndex: item.startCueIndex,
      endCueIndex: item.endCueIndex,
      title: item.title,
      hook: item.hook,
      score: item.score,
      hookScore: item.hookScore,
      flowScore: item.flowScore,
      valueScore: item.valueScore,
      heatScore: item.heatScore,
      peakSec: item.peakSec,
      reason: item.reason,
    });
  }

  if (compilation && picked.length > 0) {
    const segs = picked.slice(0, 6).map((p) => {
      const sc = cues[p.startCueIndex];
      const ec = cues[p.endCueIndex];
      return {
        s: Math.round((sc?.start ?? 0) * 100) / 100,
        e: Math.round((ec?.end ?? 10) * 100) / 100,
        note: p.title,
      };
    });
    segs.sort((a, b) => a.s - b.s);
    const avgScore = Math.round(picked.reduce((a, b) => a + b.score, 0) / picked.length);
    return {
      engineUsed: 'android-builtin-highlights',
      clips: [
        {
          startCueIndex: picked[0].startCueIndex,
          endCueIndex: picked[picked.length - 1].endCueIndex,
          title: focus ? `Kompilasi: ${focus.slice(0, 50)}` : `Kompilasi ${segs.length} Momen Terbaik`,
          hook: picked[0].hook,
          score: avgScore,
          hookScore: avgScore,
          flowScore: avgScore,
          valueScore: avgScore,
          heatScore: Math.max(...picked.map((p) => p.heatScore)),
          peakSec: segs[0]?.s,
          isCompilation: true,
          segments: segs,
          reason: `Kompilasi ${segs.length} momen puncak terbaik (Android Offline AI).`,
        },
      ],
    };
  }

  return { clips: picked, engineUsed: 'android-builtin-highlights' };
}

export function rewriteAndroidLocalHook(params: {
  transcriptText: string;
  currentTitle?: string;
  uiLocale?: string;
  variationIndex?: number;
}): { title: string; hook: string; engineUsed: string } {
  const core = (params.transcriptText || params.currentTitle || 'Momen Penting Ini')
    .replace(/—/g, '-')
    .replace(/[.!?]+$/g, '')
    .split(/[.!?]/)[0]
    .trim()
    .slice(0, 44);
  const v = Math.max(0, Number(params.variationIndex) || 0);
  const isId = (params.uiLocale || 'id').toLowerCase().startsWith('id');
  const pool = isId
    ? [
        { title: `Kenapa ${core}?`, hook: `Tunggu sampai akhir: ${core}` },
        { title: `Fakta Di Balik ${core}`, hook: `Banyak yang belum sadar soal ${core}` },
        { title: `Jangan Lewatkan: ${core}`, hook: `Ini alasan utama kenapa ${core}` },
        { title: `Rahasia ${core}!`, hook: `Simak momen paling pecah: ${core}` },
      ]
    : [
        { title: `Why ${core}?`, hook: `Watch closely right here: ${core}` },
        { title: `The Truth About ${core}`, hook: `Most people miss this detail: ${core}` },
        { title: `Do Not Skip: ${core}`, hook: `Here is what actually changes: ${core}` },
        { title: `Secret Behind ${core}`, hook: `Wait for the payoff on ${core}` },
      ];
  const pick = pool[v % pool.length];
  return {
    title: pick.title.slice(0, 68),
    hook: pick.hook.slice(0, 125),
    engineUsed: 'android-builtin-hook',
  };
}

export function translateAndroidLocalSubtitles(params: {
  cues: SubtitleCue[];
  targetLanguage: string;
  glossary?: string;
}): { cues: SubtitleCue[]; engineUsed: string } {
  const rules: Array<[RegExp, string]> = [];
  for (const rawLine of String(params.glossary || '').split('\n')) {
    const clean = rawLine.trim();
    if (!clean) continue;
    const m = clean.match(/^(.+?)\s*(?:=>|->|=|:)\s*(.+)$/);
    if (m) {
      const from = m[1].trim();
      const to = m[2].trim();
      if (from && to) {
        const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        rules.push([new RegExp(escaped, 'gi'), to]);
      }
    }
  }

  const toEn = /english|inggris|\ben\b/i.test(params.targetLanguage);
  const toId = /indones|\bid\b/i.test(params.targetLanguage);
  const commonDict: Array<[RegExp, string]> = toEn
    ? [
        [/\bsebenarnya\b/gi, 'actually'],
        [/\bternyata\b/gi, 'turns out'],
        [/\bkenapa\b/gi, 'why'],
        [/\bcaranya\b/gi, 'how to'],
        [/\brahasia\b/gi, 'secret'],
        [/\bpenting\b/gi, 'important'],
        [/\bjangan lupa\b/gi, "don't forget"],
        [/\bhari ini\b/gi, 'today'],
      ]
    : toId
      ? [
          [/\bactually\b/gi, 'sebenarnya'],
          [/\bturns out\b/gi, 'ternyata'],
          [/\bsecret\b/gi, 'rahasia'],
          [/\bimportant\b/gi, 'penting'],
          [/\btoday\b/gi, 'hari ini'],
          [/\bbecause\b/gi, 'karena'],
        ]
      : [];

  const nextCues = params.cues.map((c) => {
    let text = String(c.text || '').trim();
    for (const [rx, rep] of rules) text = text.replace(rx, rep);
    for (const [rx, rep] of commonDict) text = text.replace(rx, rep);
    return { start: c.start, end: c.end, text };
  });

  return {
    cues: nextCues,
    engineUsed: 'android-builtin-glossary-translate',
  };
}

export function generateAndroidLocalSocialCaptions(params: {
  clips: Array<{
    clipId: string;
    label: string;
    hook?: string;
    captionContext?: string;
    durationSec: number;
    aspectRatio?: string;
  }>;
  tone: AiCaptionTone;
  language: string;
  focusPrompt?: string;
}): {
  captions: Record<string, GeneratedCaptionPerPlatform>;
  engineUsed: string;
} {
  const isId = !/english|\ben\b/i.test(params.language || 'id');
  const captions: Record<string, GeneratedCaptionPerPlatform> = {};

  for (const clip of params.clips) {
    const cleanTopic = String(clip.hook || clip.label || 'Klip Video')
      .replace(/—/g, '-')
      .replace(/\s+/g, ' ')
      .trim();
    const kws = extractKeywords(`${cleanTopic} ${clip.captionContext || ''} ${params.focusPrompt || ''}`, 4);
    const shortTitle = cleanTopic.slice(0, 62);
    const ctxSnippet = String(clip.captionContext || '').trim().slice(0, 140);
    const baseTags = Array.from(
      new Set([
        ...kws.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean),
        'shorts',
        'reels',
        'tiktok',
        'viral',
      ])
    ).slice(0, 8);

    const toneIntro =
      params.tone === 'educational'
        ? isId
          ? 'Poin inti dalam 1 menit:'
          : 'Key takeaway in 60s:'
        : params.tone === 'soft_sell'
          ? isId
            ? 'Jangan lewatkan tips ini:'
            : 'Do not miss this insight:'
          : params.tone === 'storytelling'
            ? isId
              ? 'Kisah lengkap di balik momen ini:'
              : 'The story behind this moment:'
            : isId
              ? 'Tonton sampai detik terakhir!'
              : 'Watch till the end!';

    const ytTitle =
      clip.aspectRatio === '9:16' && shortTitle.length < 52
        ? `${shortTitle} #Shorts`
        : shortTitle;

    const ytDesc = [
      toneIntro,
      ctxSnippet || shortTitle,
      params.focusPrompt ? `Fokus: ${params.focusPrompt}` : '',
      baseTags.map((t) => `#${t}`).join(' '),
    ]
      .filter(Boolean)
      .join('\n\n');

    captions[clip.clipId] = {
      youtube: {
        title: ytTitle.slice(0, 95),
        description: ytDesc.slice(0, 900),
        tags: baseTags,
      },
      facebook: {
        title: shortTitle.slice(0, 75),
        caption: `${toneIntro} ${ctxSnippet || shortTitle}\n\n${baseTags.slice(0, 5).map((t) => `#${t}`).join(' ')}`,
        hashtags: baseTags.slice(0, 5),
      },
      tiktok: {
        title: `${toneIntro} ${shortTitle}`.slice(0, 120),
        hashtags: baseTags.slice(0, 5),
      },
    };
  }

  return {
    captions,
    engineUsed: 'android-builtin-social-captions',
  };
}
