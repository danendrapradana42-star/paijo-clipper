import type { AiTheme } from '../src/types/clipper';
import { scanDesktopHardware, type LocalAiTierId } from './desktopHardware';
import { probeLocalAiEngines, type GeneratedSceneItem } from './localAi';
import {
  EMBEDDED_GGUF_SPECS,
  findExactGgufModelPath,
  optimizeDesktopHardwareForAi,
  resolveLlamaServerCommand,
  verifyGgufFileIntegrity,
  type GgufVerificationResult,
  type HardwareOptimizationReport,
} from './localLlmRuntime';

export type ValidAspectRatio = '9:16' | '16:9' | '1:1' | '4:5';

export interface AiVideoScriptInputDraft {
  prompt?: unknown;
  targetDurationMin?: unknown;
  sceneCount?: unknown;
  aspectRatio?: unknown;
  language?: unknown;
  videoType?: unknown;
  visualTheme?: unknown;
}

export interface NormalizedAiVideoScriptInput {
  prompt: string;
  targetDurationMin: number;
  targetTotalSec: number;
  sceneCount: number;
  aspectRatio: ValidAspectRatio;
  language: string;
  videoType: string;
  visualTheme: AiTheme;
}

export interface ScriptValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  normalized: NormalizedAiVideoScriptInput;
}

const VALID_RATIOS = new Set<ValidAspectRatio>(['9:16', '16:9', '1:1', '4:5']);
const VALID_THEMES = new Set<AiTheme>(['cinematic', 'editorial', 'tech', 'minimal']);
const VALID_VIDEO_TYPES = new Set(['general', 'finance', 'prehistoric', 'pov']);

export function validateAiVideoScriptInput(
  input: AiVideoScriptInputDraft
): ScriptValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const rawPrompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (!rawPrompt) {
    errors.push('Topik atau prompt video AI tidak boleh kosong.');
  } else if (rawPrompt.length < 3) {
    errors.push('Prompt terlalu pendek (minimal 3 karakter).');
  } else if (rawPrompt.length > 1200) {
    errors.push('Prompt terlalu panjang (maksimal 1200 karakter).');
  }

  let targetDurationMin = 5;
  if (input.targetDurationMin !== undefined && input.targetDurationMin !== null && input.targetDurationMin !== '') {
    const parsedDur = Number(input.targetDurationMin);
    if (!Number.isFinite(parsedDur)) {
      errors.push('Durasi target video harus berupa angka valid (5 sampai 10 menit).');
    } else if (parsedDur < 5 || parsedDur > 10) {
      errors.push(`Durasi target (${parsedDur} menit) di luar batas 5-10 menit.`);
    } else {
      targetDurationMin = parsedDur;
    }
  } else {
    warnings.push('Durasi target tidak diisi; menggunakan default 5 menit.');
  }

  const targetTotalSec = Math.round(targetDurationMin * 60);

  let sceneCount = Math.max(15, Math.min(45, Math.round(targetDurationMin * 4.2)));
  if (input.sceneCount !== undefined && input.sceneCount !== null && input.sceneCount !== '') {
    const parsedScenes = Number(input.sceneCount);
    if (!Number.isFinite(parsedScenes) || !Number.isInteger(parsedScenes)) {
      errors.push('Jumlah adegan (sceneCount) harus berupa bilangan bulat valid.');
    } else if (parsedScenes < 15 || parsedScenes > 45) {
      errors.push(`Jumlah adegan (${parsedScenes}) di luar rentang 15-45 adegan.`);
    } else {
      sceneCount = parsedScenes;
    }
  }

  let aspectRatio: ValidAspectRatio = '9:16';
  if (input.aspectRatio !== undefined && input.aspectRatio !== null && String(input.aspectRatio).trim() !== '') {
    const ratioStr = String(input.aspectRatio).trim() as ValidAspectRatio;
    if (!VALID_RATIOS.has(ratioStr)) {
      errors.push(`Rasio aspek "${ratioStr}" tidak valid. Gunakan 9:16, 16:9, 1:1, atau 4:5.`);
    } else {
      aspectRatio = ratioStr;
    }
  }

  const rawLang = String(input.language ?? 'id').trim().toLowerCase();
  const language = rawLang || 'id';
  if (rawLang && !/^[a-z]{2}(-[a-z0-9]+)?$/i.test(rawLang)) {
    errors.push(`Kode bahasa "${rawLang}" tidak valid (contoh valid: id, en).`);
  }

  let visualTheme: AiTheme = 'cinematic';
  if (input.visualTheme !== undefined && input.visualTheme !== null && String(input.visualTheme).trim() !== '') {
    const themeStr = String(input.visualTheme).trim().toLowerCase() as AiTheme;
    if (!VALID_THEMES.has(themeStr)) {
      errors.push(`Tema visual "${themeStr}" tidak dikenali (pilih cinematic, editorial, tech, atau minimal).`);
    } else {
      visualTheme = themeStr;
    }
  }

  let videoType = 'general';
  if (input.videoType !== undefined && input.videoType !== null && String(input.videoType).trim() !== '') {
    const typeStr = String(input.videoType).trim().toLowerCase();
    if (!VALID_VIDEO_TYPES.has(typeStr)) {
      warnings.push(`Tipe video "${typeStr}" tidak standar; tetap diproses sebagai narasi kustom.`);
    }
    videoType = typeStr;
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    normalized: {
      prompt: rawPrompt,
      targetDurationMin,
      targetTotalSec,
      sceneCount,
      aspectRatio,
      language,
      videoType,
      visualTheme,
    },
  };
}

export interface GeneratedScriptOutputValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  totalDurationSec: number;
  sceneCount: number;
}

export function validateGeneratedScriptOutput(payload: {
  title?: unknown;
  summary?: unknown;
  totalDurationSec?: unknown;
  scenes?: unknown;
  engineUsed?: unknown;
}): GeneratedScriptOutputValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  if (!title) {
    errors.push('Judul naskah yang dihasilkan kosong.');
  }
  if (/—/.test(title)) {
    errors.push('Judul naskah mengandung em dash (—) yang tidak diizinkan.');
  }

  const summary = typeof payload.summary === 'string' ? payload.summary.trim() : '';
  if (/—/.test(summary)) {
    errors.push('Ringkasan naskah mengandung em dash (—) yang tidak diizinkan.');
  }

  const rawScenes = Array.isArray(payload.scenes) ? (payload.scenes as Array<Partial<GeneratedSceneItem>>) : null;
  if (!rawScenes) {
    errors.push('Field scenes pada output naskah harus berupa array.');
    return { valid: false, errors, warnings, totalDurationSec: 0, sceneCount: 0 };
  }

  if (rawScenes.length < 15) {
    errors.push(`Jumlah adegan hasil (${rawScenes.length}) kurang dari batas minimum 15 adegan.`);
  }

  let sumDuration = 0;
  for (let i = 0; i < rawScenes.length; i++) {
    const sc = rawScenes[i] || {};
    const vt = typeof sc.visualTitle === 'string' ? sc.visualTitle.trim() : '';
    const nar = typeof sc.narration === 'string' ? sc.narration.trim() : '';
    const imgP = typeof sc.imagePrompt === 'string' ? sc.imagePrompt.trim() : '';
    const dur = Number(sc.durationSec);

    if (!vt) errors.push(`Adegan #${i + 1} tidak memiliki visualTitle.`);
    if (!nar) errors.push(`Adegan #${i + 1} tidak memiliki narration.`);
    if (!imgP) errors.push(`Adegan #${i + 1} tidak memiliki imagePrompt.`);
    if (!Number.isFinite(dur) || dur <= 0) {
      errors.push(`Adegan #${i + 1} memiliki durationSec tidak valid (${sc.durationSec}).`);
    } else {
      sumDuration += dur;
    }

    if (/—/.test(vt) || /—/.test(nar) || /—/.test(imgP)) {
      errors.push(`Adegan #${i + 1} mengandung em dash (—) yang dilarang.`);
    }
  }

  if (sumDuration < 290 && rawScenes.length >= 15) {
    warnings.push(`Total durasi (${Math.round(sumDuration)}s) sedikit di bawah 300s target minimal.`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    totalDurationSec: Math.round(sumDuration * 10) / 10,
    sceneCount: rawScenes.length,
  };
}

export interface LocalAiVideoPreflightReport {
  checkedAt: number;
  serverless: boolean;
  readyForQwen25: boolean;
  readyForAnyLocalAi: boolean;
  activeEnginePrediction: string;
  qwen25ModelsDetected: string[];
  embeddedQwen3b: {
    engineInstalled: boolean;
    enginePath?: string;
    modelInstalled: boolean;
    modelPath?: string;
    verification: GgufVerificationResult | null;
  };
  ollama: {
    available: boolean;
    endpoint: string;
    models: string[];
    hasQwen25: boolean;
  };
  openaiLocal: {
    available: boolean;
    endpoint: string;
    models: string[];
  };
  builtinStoryAvailable: boolean;
  hardwareOptimization: HardwareOptimizationReport;
  ffmpeg: {
    available: boolean;
    optimized: boolean;
    accelerators: string[];
    encoders: string[];
  };
  inputValidation?: ScriptValidationResult;
  recommendations: string[];
}

export async function verifyLocalAiVideoPipelinePreflight(params?: {
  scriptInput?: AiVideoScriptInputDraft;
  tierId?: LocalAiTierId;
  customEndpoint?: string;
  verifyGguf?: boolean;
}): Promise<LocalAiVideoPreflightReport> {
  const inputValidation = params?.scriptInput
    ? validateAiVideoScriptInput(params.scriptInput)
    : undefined;

  if (process.env.VERCEL) {
    const hw = await scanDesktopHardware(false);
    return {
      checkedAt: Date.now(),
      serverless: true,
      readyForQwen25: false,
      readyForAnyLocalAi: false,
      activeEnginePrediction: 'cloud-only',
      qwen25ModelsDetected: [],
      embeddedQwen3b: {
        engineInstalled: false,
        modelInstalled: false,
        verification: null,
      },
      ollama: {
        available: false,
        endpoint: 'http://127.0.0.1:11434',
        models: [],
        hasQwen25: false,
      },
      openaiLocal: {
        available: false,
        endpoint: 'http://127.0.0.1:1234/v1',
        models: [],
      },
      builtinStoryAvailable: false,
      hardwareOptimization: {
        status: 'cpu_only_no_gpu',
        platformArch: `${hw.platform}/${hw.arch}`,
        gpuDetected: false,
        gpuName: hw.primaryGpuName,
        gpuVendor: hw.primaryGpuVendor,
        gpuArchitecture: hw.primaryGpuArchitecture || 'cpu-integrated',
        vramGb: 0,
        activeComputeBackend: 'cpu',
        availableGpuBackends: ['cpu'],
        recommendedNumGpu: 0,
        maxSafeThreads: 2,
        recommendedNumCtx: 2560,
        llamaServerInstalled: false,
        llamaSupportsGpu: false,
        attemptedSteps: ['Lingkungan serverless Web: AI lokal hanya tersedia di aplikasi Desktop.'],
        userNotice: 'Mode Web Serverless hanya mendukung Cloud AI.',
      },
      ffmpeg: { available: false, optimized: false, accelerators: [], encoders: [] },
      inputValidation,
      recommendations: ['Jalankan di aplikasi Desktop untuk memverifikasi runtime Qwen2.5 lokal.'],
    };
  }

  const [engines, hwOptimization] = await Promise.all([
    probeLocalAiEngines(params?.customEndpoint, { forceRefresh: true }),
    optimizeDesktopHardwareForAi({ allowBinaryUpgrade: false, tierId: params?.tierId }),
  ]);

  const qwen3bSpec = EMBEDDED_GGUF_SPECS.tier_compact_3b;
  const qwen14bSpec = EMBEDDED_GGUF_SPECS.tier_pro_14b;
  const qwen3bPath = findExactGgufModelPath(qwen3bSpec.fileName) || undefined;
  const qwen14bPath = findExactGgufModelPath(qwen14bSpec.fileName) || undefined;
  const llamaCmd = resolveLlamaServerCommand() || undefined;

  let qwen3bVerification: GgufVerificationResult | null = null;
  if (qwen3bPath && params?.verifyGguf !== false) {
    qwen3bVerification = await verifyGgufFileIntegrity(qwen3bPath, qwen3bSpec.minBytes);
  }

  const qwenModelsSet = new Set<string>();
  for (const m of engines.ollama.models) {
    if (/qwen\s*2\.5|qwen2\.5/i.test(m)) qwenModelsSet.add(`ollama:${m}`);
  }
  for (const m of engines.openaiLocal.models) {
    if (/qwen\s*2\.5|qwen2\.5/i.test(m)) qwenModelsSet.add(`openai-local:${m}`);
  }
  if (qwen3bPath && (!qwen3bVerification || qwen3bVerification.valid)) {
    qwenModelsSet.add(`embedded:${qwen3bSpec.alias}`);
  }
  if (qwen14bPath) {
    qwenModelsSet.add(`embedded:${qwen14bSpec.alias}`);
  }

  const qwen25ModelsDetected = Array.from(qwenModelsSet);
  const ollamaHasQwen25 = engines.ollama.models.some((m) => /qwen\s*2\.5|qwen2\.5/i.test(m));
  const embeddedReady = Boolean(llamaCmd && qwen3bPath && (!qwen3bVerification || qwen3bVerification.valid));
  const openaiHasQwen25 = engines.openaiLocal.available && engines.openaiLocal.models.some((m) => /qwen\s*2\.5|qwen2\.5/i.test(m));

  const readyForQwen25 = embeddedReady || ollamaHasQwen25 || openaiHasQwen25;
  const readyForAnyLocalAi = readyForQwen25 || engines.ollama.available || engines.openaiLocal.available || engines.builtinStory.available;

  let activeEnginePrediction = 'local_builtin';
  if (engines.ollama.available && engines.ollama.models.length > 0) {
    activeEnginePrediction = `local_ollama:${engines.ollama.models[0]}`;
  } else if (engines.openaiLocal.available) {
    activeEnginePrediction = `local_openai:${engines.openaiLocal.models[0] || 'embedded'}`;
  }

  const recommendations: string[] = [];
  if (!readyForQwen25) {
    if (!qwen3bPath) {
      recommendations.push(
        `Bobot ${qwen3bSpec.fileName} belum terpasang. Unduh langsung lewat Kelengkapan Addon (Mandiri tanpa Ollama) atau jalankan Ollama: ollama pull qwen2.5:3b.`
      );
    } else if (!llamaCmd) {
      recommendations.push(
        'Bobot GGUF Qwen2.5 sudah ada namun binary llama-server belum terpasang. Jalankan Optimalkan GPU & Hardware atau unduh mesin mandiri.'
      );
    } else if (qwen3bVerification && !qwen3bVerification.valid) {
      recommendations.push(`Berkas GGUF Qwen2.5 tidak valid: ${qwen3bVerification.reason}`);
    }
  }
  if (hwOptimization.status === 'cpu_fallback_with_notice') {
    recommendations.push(hwOptimization.userNotice);
  }
  if (inputValidation && !inputValidation.valid) {
    recommendations.push(...inputValidation.errors);
  }

  return {
    checkedAt: Date.now(),
    serverless: false,
    readyForQwen25,
    readyForAnyLocalAi,
    activeEnginePrediction,
    qwen25ModelsDetected,
    embeddedQwen3b: {
      engineInstalled: Boolean(llamaCmd),
      enginePath: llamaCmd,
      modelInstalled: Boolean(qwen3bPath && (!qwen3bVerification || qwen3bVerification.valid)),
      modelPath: qwen3bPath,
      verification: qwen3bVerification,
    },
    ollama: {
      available: engines.ollama.available,
      endpoint: engines.ollama.endpoint,
      models: engines.ollama.models,
      hasQwen25: ollamaHasQwen25,
    },
    openaiLocal: {
      available: engines.openaiLocal.available,
      endpoint: engines.openaiLocal.endpoint,
      models: engines.openaiLocal.models,
    },
    builtinStoryAvailable: engines.builtinStory.available,
    hardwareOptimization: hwOptimization,
    ffmpeg: {
      available: engines.binaries.ffmpeg.available,
      optimized: Boolean(engines.binaries.ffmpeg.optimized),
      accelerators: engines.binaries.ffmpeg.accelerators || [],
      encoders: engines.binaries.ffmpeg.encoders || [],
    },
    inputValidation,
    recommendations,
  };
}
