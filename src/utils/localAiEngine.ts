import { readApiJson } from './safeApiJson';
import { localizeServerMessage } from '../i18n/serverMessageLocalizer';
import { tActive } from '../i18n/translations';
import type { CloudAiProviderId } from '../types/clipper';
import {
  buildAndroidLocalRuntimeReport,
  isAndroidLocalRuntime,
  loadAndroidLocalPrefs,
} from './androidLocalAi';

export type ScriptEngineId =
  | 'local_auto'
  | 'local_builtin'
  | 'local_ollama'
  | 'local_openai'
  | 'gemini';

export type VoiceEngineId =
  | 'local_auto'
  | 'local_voicestudio'
  | 'local_tts'
  | 'local_cadence'
  | 'gemini';

export interface LocalBinaryProbe {
  available: boolean;
  command?: string;
  binaryName?: string;
  version?: string;
  optimized?: boolean;
  accelerators?: string[];
}

export interface LocalSystemBinaries {
  ffmpeg: LocalBinaryProbe;
  whisper: LocalBinaryProbe;
}

export interface VoiceStudioProfileItem {
  id: string;
  name: string;
  language?: string;
}

export type RamCapPercent = 80 | 85 | 90 | 100;

export type LocalAiTierId =
  | 'tier_instant_builtin'
  | 'tier_compact_3b'
  | 'tier_optimal_16g_4g'
  | 'tier_pro_14b';

export type TierCompatibilityStatus = 'optimal' | 'limited' | 'heavy';

export type GpuComputeBackend = 'cuda' | 'vulkan' | 'rocm' | 'metal' | 'opencl' | 'cpu';

export type GpuArchitecture =
  | 'nvidia-cuda'
  | 'amd-rdna-rocm'
  | 'intel-arc-xe'
  | 'apple-metal'
  | 'arm-adreno-mali'
  | 'generic-vulkan'
  | 'cpu-integrated';

export interface GpuDeviceInfo {
  name: string;
  vramMb: number;
  vramGb: number;
  vendor: 'nvidia' | 'amd' | 'intel' | 'apple' | 'other';
  dedicated: boolean;
  driverVersion?: string;
  architecture?: GpuArchitecture;
  supportedBackends?: GpuComputeBackend[];
  unifiedMemory?: boolean;
}

export interface DesktopHardwareProfile {
  scannedAt: number;
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  totalRamMb: number;
  freeRamMb: number;
  usedRamMb: number;
  totalRamGb: number;
  freeRamGb: number;
  usedRamGb: number;
  ramUsagePct: number;
  gpus: GpuDeviceInfo[];
  primaryGpuName: string;
  primaryGpuVendor: GpuDeviceInfo['vendor'];
  primaryGpuArchitecture?: GpuArchitecture;
  supportedGpuBackends?: GpuComputeBackend[];
  vramMb: number;
  vramGb: number;
  hasDedicatedGpu: boolean;
  freeDiskGb: number;
  totalDiskGb: number;
}

export interface TierAddonProfile {
  whisperModelFile: 'ggml-tiny.bin' | 'ggml-base.bin' | 'ggml-small.bin' | 'ggml-medium.bin';
  whisperModelSizeLabel: string;
  whisperBeamSize: number;
  whisperBestOf: number;
  whisperRamGb: number;
  whisperDesc: string;
  ffmpegX264Preset: 'ultrafast' | 'veryfast' | 'medium' | 'slow';
  ffmpegNvencPreset: 'p2' | 'p3' | 'p4' | 'p6';
  ffmpegCrf: number;
  ffmpegVideoBitrate: string;
  ffmpegAudioBitrate: string;
  ffmpegJpegQuality: number;
  ffmpegProfileLabel: string;
  llmAddonModel: string;
  llmAddonSizeLabel: string;
  linkMaxQuality: '360' | '720' | '1080';
  linkQualityLabel: string;
  addonSummary: string;
}

export interface EvaluatedLocalAiTier {
  id: LocalAiTierId;
  shortTierLabel: 'Instant' | 'Tiny' | 'Balanced' | 'Performance';
  name: string;
  badge: string;
  engineProvider: 'local_builtin' | 'local_ollama';
  recommendedModel: string;
  exampleModels: string[];
  minTotalRamGb: number;
  minFreeRamGb: number;
  recommendedVramGb: number;
  estimatedRamGb: number;
  estimatedVramGb: number;
  baseNumCtx: number;
  speedRating: string;
  qualityRating: string;
  ramImpact: string;
  gpuImpact: string;
  systemImpact: string;
  summary: string;
  isReferenceProfile?: boolean;
  addonProfile?: TierAddonProfile;
  compatibility: TierCompatibilityStatus;
  compatibilityLabel: string;
  reason: string;
  installedMatch?: string;
}

export interface ResourceBudget {
  ramCapPct: RamCapPercent;
  maxAllowedRamGb: number;
  currentRamUsagePct: number;
  currentUsedRamGb: number;
  safeHeadroomRamGb: number;
  maxSafeThreads: number;
  recommendedNumCtx: number;
  recommendedNumGpu: number;
  preferredGpuBackend?: GpuComputeBackend;
  gpuExecutionMode?: 'gpu_full' | 'gpu_hybrid' | 'cpu_only';
  recommendedMaxOutputTokens: number;
  keepAlive: string;
  isOverRamCap: boolean;
  preFlightBlocked: boolean;
  blockReason?: string;
}

export interface HardwareCompatibilityVerdict {
  level: 'local_llm_optimal' | 'local_light_only' | 'cloud_recommended';
  llmSupported: boolean;
  shouldRecommendCloud: boolean;
  recommendedTierId: LocalAiTierId;
  headline: string;
  summary: string;
}

export interface TokenUsageBucket {
  requests: number;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export type CloudTokenFeature = 'script' | 'voice' | 'transcribe' | 'highlights' | 'test';

export interface TokenUsageLogItem {
  id: string;
  feature: CloudTokenFeature;
  model: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  timestamp: number;
}

export interface DesktopTokenLedger {
  session: TokenUsageBucket;
  lifetime: TokenUsageBucket & { sinceIso: string };
  byFeature: Record<CloudTokenFeature, TokenUsageBucket>;
  recent: TokenUsageLogItem[];
}

export type DesktopCloudConfigSummary = {
  configured: boolean;
  source: 'vault' | 'env' | 'none';
  provider: CloudAiProviderId;
  model: string;
  imageModel: string;
  ttsModel: string;
  ttsVoice: string;
  baseUrl: string;
  maskedKey: string;
  vaultConfigured: boolean;
  envFallbackConfigured: boolean;
  storageMode: 'os-safeStorage' | 'machine-aes256';
  tokenLedger: DesktopTokenLedger;
};

export interface DesktopResourcePolicy {
  ramCapPct: RamCapPercent;
  selectedTierId: LocalAiTierId;
}

export type LocalStatusPayload = {
  desktopOnly?: boolean;
  builtinStory: { available: boolean; label: string };
  ollama: { available: boolean; endpoint: string; models: string[] };
  openaiLocal: { available: boolean; endpoint: string; models: string[] };
  cloudGemini: { available: boolean };
  binaries?: LocalSystemBinaries;
  localTts: {
    osSpeechAvailable: boolean;
    osEngineName: string;
    cadenceAvailable: boolean;
    voiceStudioAvailable?: boolean;
    voiceStudioEndpoint?: string;
    voiceStudioProfilesCount?: number;
  };
  hardware?: DesktopHardwareProfile;
  tiers?: EvaluatedLocalAiTier[];
  verdict?: HardwareCompatibilityVerdict;
  resourceBudget?: ResourceBudget;
  resourcePolicy?: DesktopResourcePolicy;
  cloudConfig?: DesktopCloudConfigSummary;
};

export type LocalAiRuntimeReport = LocalStatusPayload & {
  isDesktop: boolean;
  isAndroid?: boolean;
  runtimeKind?: 'desktop' | 'android' | 'web';
  executionMode: 'local' | 'cloud';
  checkedAt: number;
  binaries: LocalSystemBinaries;
  voiceStudioProfiles: VoiceStudioProfileItem[];
  hasOptimizedMediaRuntime: boolean;
  recommendedScriptEngine: ScriptEngineId;
  recommendedVoiceEngine: VoiceEngineId;
};

export interface VideoAiExecutionDecision {
  clientMode: 'desktop' | 'android' | 'web';
  useLocalProcess: boolean;
  scriptProvider: ScriptEngineId;
  voiceProvider: VoiceEngineId;
}

export const LOCAL_BINARY_PREFS_KEY = 'autoclipper.local.binaries.v1';

export type LocalBinaryPathPrefs = {
  ffmpegPath: string;
  whisperPath: string;
};

export function loadLocalBinaryPrefs(): LocalBinaryPathPrefs {
  try {
    const raw = localStorage.getItem(LOCAL_BINARY_PREFS_KEY);
    if (!raw) return { ffmpegPath: '', whisperPath: '' };
    const parsed = JSON.parse(raw) as Partial<LocalBinaryPathPrefs>;
    return {
      ffmpegPath: String(parsed.ffmpegPath || '').trim(),
      whisperPath: String(parsed.whisperPath || '').trim(),
    };
  } catch {
    return { ffmpegPath: '', whisperPath: '' };
  }
}

export function saveLocalBinaryPrefs(prefs: Partial<LocalBinaryPathPrefs>): LocalBinaryPathPrefs {
  const current = loadLocalBinaryPrefs();
  const next: LocalBinaryPathPrefs = {
    ffmpegPath:
      prefs.ffmpegPath !== undefined ? String(prefs.ffmpegPath || '').trim() : current.ffmpegPath,
    whisperPath:
      prefs.whisperPath !== undefined ? String(prefs.whisperPath || '').trim() : current.whisperPath,
  };
  try {
    if (!next.ffmpegPath && !next.whisperPath) {
      localStorage.removeItem(LOCAL_BINARY_PREFS_KEY);
    } else {
      localStorage.setItem(LOCAL_BINARY_PREFS_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota / sandbox errors
  }
  clearLocalAiRuntimeCache();
  return next;
}

const DEFAULT_BINARIES: LocalSystemBinaries = {
  ffmpeg: { available: false, optimized: false, accelerators: [] },
  whisper: { available: false },
};

let runtimeCache: {
  key: string;
  expiresAt: number;
  report: LocalAiRuntimeReport;
} | null = null;

/**
 * Checks whether the app is currently executing inside the Electron Desktop runtime.
 * Web browsers (even on localhost) return false so local AI remains Desktop-only.
 */
export function isDesktopRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.paijoDesktop?.isDesktop);
}

export function clearLocalAiRuntimeCache(): void {
  runtimeCache = null;
}

function buildCloudOnlyReport(cloudGeminiAvailable: boolean): LocalAiRuntimeReport {
  return {
    isDesktop: false,
    executionMode: 'cloud',
    desktopOnly: true,
    checkedAt: Date.now(),
    builtinStory: { available: false, label: tActive('utils.localDesktopOnlyBuiltin') },
    ollama: { available: false, endpoint: 'http://127.0.0.1:11434', models: [] },
    openaiLocal: { available: false, endpoint: 'http://127.0.0.1:1234/v1', models: [] },
    cloudGemini: { available: cloudGeminiAvailable },
    binaries: {
      ffmpeg: { available: false, optimized: false, accelerators: [] },
      whisper: { available: false },
    },
    localTts: {
      osSpeechAvailable: false,
      osEngineName: 'Gemini Cloud TTS + Voice Studio',
      cadenceAvailable: false,
      voiceStudioAvailable: false,
      voiceStudioEndpoint: 'http://127.0.0.1:3900',
      voiceStudioProfilesCount: 0,
    },
    voiceStudioProfiles: [],
    hasOptimizedMediaRuntime: false,
    recommendedScriptEngine: 'gemini',
    recommendedVoiceEngine: 'gemini',
  };
}

/**
 * Detects local AI runtimes (Built-in Story AI, Ollama, LM Studio/OpenAI-compat,
 * VoiceStudio, OS Speech) and native optimized binaries (`ffmpeg`, `whisper`)
 * on the Desktop app. On Web browsers, returns a cloud-only status report.
 */
export async function detectLocalAiRuntime(options?: {
  endpoint?: string;
  ffmpegPath?: string;
  whisperPath?: string;
  forceRefresh?: boolean;
  cacheTtlMs?: number;
}): Promise<LocalAiRuntimeReport> {
  const isDesktop = isDesktopRuntime();
  const isAndroid = !isDesktop && isAndroidLocalRuntime();
  const savedPrefs = loadLocalBinaryPrefs();
  const androidPrefs = isAndroid ? loadAndroidLocalPrefs() : null;
  const endpoint = String(options?.endpoint || androidPrefs?.localEndpoint || '').trim();
  const ffmpegPath = String(options?.ffmpegPath ?? savedPrefs.ffmpegPath ?? '').trim();
  const whisperPath = String(options?.whisperPath ?? savedPrefs.whisperPath ?? '').trim();
  const forceRefresh = Boolean(options?.forceRefresh);
  const ttlMs = Math.max(2_000, options?.cacheTtlMs ?? 20_000);
  const cacheKey = `${isDesktop ? 'desktop' : isAndroid ? 'android' : 'web'}|${endpoint}|${ffmpegPath}|${whisperPath}`;

  if (!forceRefresh && runtimeCache && runtimeCache.key === cacheKey && runtimeCache.expiresAt > Date.now()) {
    return runtimeCache.report;
  }

  if (!isDesktop) {
    let cloudAvailable = false;
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 1800);
      try {
        const res = await fetch('/api/health', { signal: ctrl.signal });
        const health = await readApiJson<{ aiConfigured?: boolean }>(
          res,
          tActive('utils.localErrHealth')
        );
        cloudAvailable = Boolean(health.aiConfigured);
      } finally {
        window.clearTimeout(timer);
      }
    } catch {
      cloudAvailable = false;
    }
    const report = isAndroid
      ? await buildAndroidLocalRuntimeReport({
          endpoint: endpoint || undefined,
          cloudGeminiAvailable: cloudAvailable,
        })
      : buildCloudOnlyReport(cloudAvailable);
    runtimeCache = { key: cacheKey, expiresAt: Date.now() + ttlMs, report };
    return report;
  }

  const params = new URLSearchParams({ mode: 'desktop' });
  if (endpoint) params.set('endpoint', endpoint);
  if (ffmpegPath) params.set('ffmpegPath', ffmpegPath);
  if (whisperPath) params.set('whisperPath', whisperPath);
  if (forceRefresh) params.set('refresh', '1');

  const [localRes, vsRes] = await Promise.all([
    fetch(`/api/ai-video/local-status?${params.toString()}`),
    fetch('/api/voice-studio/status?mode=desktop'),
  ]);

  const data = await readApiJson<LocalStatusPayload>(
    localRes,
    tActive('utils.localErrStatus')
  );

  let vsProfiles: VoiceStudioProfileItem[] = [];
  if (vsRes.ok) {
    try {
      const vsData = await readApiJson<{ profiles?: VoiceStudioProfileItem[] }>(
        vsRes,
        tActive('utils.localErrVoiceProfiles')
      );
      vsProfiles = Array.isArray(vsData.profiles) ? vsData.profiles : [];
    } catch {
      vsProfiles = [];
    }
  }

  const binaries: LocalSystemBinaries = data.binaries || DEFAULT_BINARIES;

  const recommendedScriptEngine: ScriptEngineId =
    data.ollama?.available && data.ollama.models.length > 0
      ? 'local_ollama'
      : data.openaiLocal?.available
        ? 'local_openai'
        : data.builtinStory?.available
          ? 'local_builtin'
          : 'local_auto';

  const recommendedVoiceEngine: VoiceEngineId = data.localTts?.voiceStudioAvailable
    ? 'local_voicestudio'
    : data.localTts?.osSpeechAvailable || data.localTts?.cadenceAvailable
      ? 'local_auto'
      : 'gemini';

  const hasOptimizedMediaRuntime = Boolean(
    binaries.ffmpeg?.available ||
      binaries.whisper?.available ||
      data.localTts?.voiceStudioAvailable ||
      data.localTts?.osSpeechAvailable
  );

  const report: LocalAiRuntimeReport = {
    ...data,
    isDesktop: true,
    executionMode: 'local',
    checkedAt: Date.now(),
    binaries,
    voiceStudioProfiles: vsProfiles,
    hasOptimizedMediaRuntime,
    recommendedScriptEngine,
    recommendedVoiceEngine,
  };

  runtimeCache = { key: cacheKey, expiresAt: Date.now() + ttlMs, report };
  return report;
}

export const DESKTOP_CLOUD_UPDATED_EVENT = 'paijo:desktop-cloud-updated';

function emitDesktopCloudUpdated(summary: DesktopCloudConfigSummary): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(DESKTOP_CLOUD_UPDATED_EVENT, { detail: summary }));
  } catch {
    // Ignore event dispatch failure
  }
}

/**
 * Resolves whether Video AI script & voice generation should execute locally or via Cloud API.
 * On Desktop:
 *  - When NO user API key is active: stays on optimal Local AI (Ollama -> LM Studio -> Built-in / VoiceStudio -> OS Speech -> Cadence).
 *  - When user configures a Cloud API key: automatic 'local_auto' switches to the user's API key platform
 *    (and falls back to optimal Local Voice automatically if the chosen text platform does not provide Cloud TTS).
 * On Web: executes via Cloud API.
 */
export function resolveVideoAiExecution(params: {
  isRunningDesktop?: boolean;
  isRunningAndroid?: boolean;
  runtime?: LocalAiRuntimeReport | null;
  requestedScriptEngine?: ScriptEngineId;
  requestedVoiceEngine?: VoiceEngineId;
  hasActiveCloudKey?: boolean;
  cloudProviderSupportsTts?: boolean;
}): VideoAiExecutionDecision {
  const desktop = params.isRunningDesktop ?? isDesktopRuntime();
  const android = !desktop && (params.isRunningAndroid ?? isAndroidLocalRuntime());
  if (!desktop && !android) {
    return {
      clientMode: 'web',
      useLocalProcess: false,
      scriptProvider: 'gemini',
      voiceProvider: 'gemini',
    };
  }

  const reqScript = params.requestedScriptEngine || 'local_auto';
  const reqVoice = params.requestedVoiceEngine || 'local_auto';
  const runtime = params.runtime;
  const hasKey = Boolean(params.hasActiveCloudKey);
  const ttsSupported = params.cloudProviderSupportsTts !== false;

  const recommendedLocalScript: ScriptEngineId =
    runtime?.recommendedScriptEngine || (android ? 'local_builtin' : 'local_auto');
  const recommendedLocalVoice: VoiceEngineId =
    runtime?.recommendedVoiceEngine || (android ? 'local_cadence' : 'local_auto');

  let scriptProvider: ScriptEngineId = reqScript;
  if (!hasKey) {
    // No API key set on Desktop or Android: keep script on optimal local AI even if previously left on 'gemini'
    if (reqScript === 'local_auto' || reqScript === 'gemini') {
      scriptProvider = recommendedLocalScript;
    }
  } else {
    // User provided an API key: auto mode processes via the configured API key platform
    if (reqScript === 'local_auto') {
      scriptProvider = 'gemini';
    }
  }

  let voiceProvider: VoiceEngineId = reqVoice;
  if (!hasKey) {
    // No API key set on Desktop or Android: keep voice on optimal local speech engine
    if (reqVoice === 'local_auto' || reqVoice === 'gemini') {
      voiceProvider = recommendedLocalVoice;
    }
  } else {
    // User provided an API key: use Cloud TTS if the chosen platform supports it, else optimal local voice
    if (reqVoice === 'local_auto' || reqVoice === 'gemini') {
      voiceProvider = ttsSupported ? 'gemini' : recommendedLocalVoice;
    }
  }

  return {
    clientMode: desktop ? 'desktop' : 'android',
    useLocalProcess: scriptProvider !== 'gemini' || voiceProvider !== 'gemini',
    scriptProvider,
    voiceProvider,
  };
}

export async function updateDesktopAiPolicy(payload: {
  ramCapPct?: RamCapPercent;
  selectedTierId?: LocalAiTierId;
  localModel?: string;
}): Promise<{
  resourcePolicy: DesktopResourcePolicy;
  hardware: DesktopHardwareProfile;
  tiers: EvaluatedLocalAiTier[];
  verdict: HardwareCompatibilityVerdict;
  resourceBudget: ResourceBudget;
}> {
  const res = await fetch('/api/desktop/ai-policy', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, clientMode: 'desktop' }),
  });
  const data = await readApiJson<{
    resourcePolicy: DesktopResourcePolicy;
    hardware: DesktopHardwareProfile;
    tiers: EvaluatedLocalAiTier[];
    verdict: HardwareCompatibilityVerdict;
    resourceBudget: ResourceBudget;
  }>(res, tActive('utils.localErrPolicy'));
  clearLocalAiRuntimeCache();
  return data;
}

export async function fetchDesktopCloudConfig(): Promise<DesktopCloudConfigSummary> {
  const res = await fetch('/api/desktop/cloud-config?mode=desktop');
  return readApiJson<DesktopCloudConfigSummary>(
    res,
    tActive('utils.localErrCloudCfg')
  );
}

export async function saveDesktopCloudApiKey(
  input:
    | string
    | {
        apiKey?: string;
        provider?: CloudAiProviderId;
        model?: string;
        imageModel?: string;
        ttsModel?: string;
        ttsVoice?: string;
        baseUrl?: string;
      }
): Promise<DesktopCloudConfigSummary> {
  const payload =
    typeof input === 'string'
      ? { apiKey: input, clientMode: 'desktop' }
      : { ...input, clientMode: 'desktop' };
  const res = await fetch('/api/desktop/cloud-config/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await readApiJson<DesktopCloudConfigSummary>(
    res,
    tActive('utils.localErrSaveKey')
  );
  clearLocalAiRuntimeCache();
  emitDesktopCloudUpdated(data);
  return data;
}

export async function deleteDesktopCloudApiKey(): Promise<DesktopCloudConfigSummary> {
  const res = await fetch('/api/desktop/cloud-config/key?mode=desktop', {
    method: 'DELETE',
  });
  const data = await readApiJson<DesktopCloudConfigSummary>(
    res,
    tActive('utils.localErrDeleteKey')
  );
  clearLocalAiRuntimeCache();
  emitDesktopCloudUpdated(data);
  return data;
}

export async function testDesktopCloudConnection(): Promise<{
  ok: boolean;
  provider?: CloudAiProviderId;
  model?: string;
  reply?: string;
  tokenUsage?: { promptTokens: number; outputTokens: number; totalTokens: number; model: string };
  cloudConfig: DesktopCloudConfigSummary;
}> {
  const res = await fetch('/api/desktop/cloud-config/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientMode: 'desktop' }),
  });
  return readApiJson<{
    ok: boolean;
    provider?: CloudAiProviderId;
    model?: string;
    reply?: string;
    tokenUsage?: { promptTokens: number; outputTokens: number; totalTokens: number; model: string };
    cloudConfig: DesktopCloudConfigSummary;
  }>(res, tActive('utils.localErrTestCloud'));
}

export async function resetDesktopTokenLedger(): Promise<DesktopCloudConfigSummary> {
  const res = await fetch('/api/desktop/tokens/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientMode: 'desktop' }),
  });
  const data = await readApiJson<DesktopCloudConfigSummary>(res, tActive('utils.localErrResetTokens'));
  emitDesktopCloudUpdated(data);
  return data;
}

export type LiveHardwareTelemetry = {
  timestamp: number;
  serverless: boolean;
  cpu: {
    usagePct: number;
    cores: number;
    model: string;
    loadAvg1m: number;
    processCpuPct: number;
  };
  ram: {
    usagePct: number;
    usedGb: number;
    totalGb: number;
    freeGb: number;
    processRssMb: number;
    ramCapPct: RamCapPercent;
    maxAllowedGb: number;
    safeHeadroomGb: number;
    isOverCap: boolean;
  };
  gpu: {
    name: string;
    vendor: GpuDeviceInfo['vendor'];
    dedicated: boolean;
    vramTotalGb: number;
    vramTotalMb: number;
    vramUsedMb: number | null;
    vramUsagePct: number | null;
    usagePct: number | null;
    temperatureC: number | null;
    sensorAvailable: boolean;
    sensorSource: 'nvidia-smi' | 'linux-drm' | 'windows-counter' | 'none';
  };
  budget: {
    maxSafeThreads: number;
    recommendedNumCtx: number;
    recommendedNumGpu: number;
    preferredGpuBackend?: GpuComputeBackend;
    gpuExecutionMode?: 'gpu_full' | 'gpu_hybrid' | 'cpu_only';
    keepAlive: string;
    preFlightBlocked: boolean;
  };
};

export async function fetchLiveHardwareTelemetry(options?: {
  ramCapPct?: RamCapPercent;
  tierId?: LocalAiTierId;
}): Promise<LiveHardwareTelemetry> {
  if (!isDesktopRuntime()) {
    throw new Error(tActive('utils.localDesktopOnlyHwMon'));
  }
  const params = new URLSearchParams();
  params.set('mode', 'desktop');
  if (options?.ramCapPct) params.set('ramCapPct', String(options.ramCapPct));
  if (options?.tierId) params.set('tierId', options.tierId);
  const qs = params.toString();
  const res = await fetch(`/api/hardware/live${qs ? `?${qs}` : ''}`, { cache: 'no-store' });
  return readApiJson<LiveHardwareTelemetry>(res, tActive('utils.localErrHwLive'));
}

// ---------- Fallback Addon Registry & Multi-Source Mirror Lookup ----------

export type AddonBinaryKey =
  | 'whisper_cli'
  | 'ffmpeg'
  | 'ytdlp'
  | 'whisper_model'
  | 'llm_engine'
  | 'gguf_model';

export interface AddonMirrorSource {
  provider: string;
  url: string;
  tag?: string;
  priority: number;
}

export interface AddonMirrorEntry {
  id: AddonBinaryKey;
  targetArtifact: string;
  minBytes: number;
  urls: string[];
  notes?: string;
}

export type DesktopAddonMirrorRegistryResponse = {
  resolvedAt: number;
  platform: string;
  arch: string;
  tierId: LocalAiTierId;
  whisperPinnedTags: string[];
  sources: AddonMirrorEntry[];
};

export const WHISPER_CLI_PINNED_BUILD_TAGS = ['b5907', 'b5454', 'b5130', 'v1.9.2'] as const;

export const LOCAL_ADDON_MIRROR_REGISTRY: Record<
  AddonBinaryKey,
  {
    githubRepo?: string;
    skipEmptyAssetReleases?: boolean;
    windowsX64Asset?: string;
    windowsArm64Asset?: string;
    linuxX64Asset?: string;
    linuxArm64Asset?: string;
    minBytes: number;
    mirrors: AddonMirrorSource[];
  }
> = {
  whisper_cli: {
    githubRepo: 'ggml-org/whisper.cpp',
    skipEmptyAssetReleases: true,
    windowsX64Asset: 'whisper-bin-x64.zip',
    windowsArm64Asset: 'whisper-bin-win-cpu-arm64.zip',
    linuxX64Asset: 'whisper-bin-ubuntu-x64.tar.gz',
    linuxArm64Asset: 'whisper-bin-ubuntu-arm64.tar.gz',
    minBytes: 500_000,
    mirrors: [
      {
        provider: 'github-pinned-b5907',
        tag: 'b5907',
        url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
        priority: 1,
      },
      {
        provider: 'github-pinned-b5907-blas',
        tag: 'b5907',
        url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-blas-bin-x64.zip',
        priority: 2,
      },
      {
        provider: 'github-pinned-b5454',
        tag: 'b5454',
        url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip',
        priority: 3,
      },
      {
        provider: 'github-pinned-b5130',
        tag: 'b5130',
        url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5130/whisper-bin-x64.zip',
        priority: 4,
      },
      {
        provider: 'github-pinned-v1.9.2',
        tag: 'v1.9.2',
        url: 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.2/whisper-bin-x64.zip',
        priority: 5,
      },
    ],
  },
  ffmpeg: {
    minBytes: 15_000_000,
    mirrors: [
      {
        provider: 'gyan-dev',
        url: 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip',
        priority: 1,
      },
      {
        provider: 'github-btbn',
        url: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-gpl.zip',
        priority: 2,
      },
    ],
  },
  ytdlp: {
    githubRepo: 'yt-dlp/yt-dlp',
    minBytes: 2_000_000,
    mirrors: [
      {
        provider: 'github-latest',
        url: 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe',
        priority: 1,
      },
    ],
  },
  whisper_model: {
    minBytes: 65_000_000,
    mirrors: [
      {
        provider: 'huggingface',
        url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
        priority: 1,
      },
      {
        provider: 'hf-mirror',
        url: 'https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin',
        priority: 2,
      },
    ],
  },
  llm_engine: {
    githubRepo: 'ggml-org/llama.cpp',
    skipEmptyAssetReleases: true,
    minBytes: 2_000_000,
    mirrors: [
      {
        provider: 'github-pinned-b12843',
        tag: 'b12843',
        url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12843/llama-b12843-bin-win-cpu-x64.zip',
        priority: 1,
      },
      {
        provider: 'github-pinned-b12842',
        tag: 'b12842',
        url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12842/llama-b12842-bin-win-cpu-x64.zip',
        priority: 2,
      },
    ],
  },
  gguf_model: {
    minBytes: 1_750_000_000,
    mirrors: [
      {
        provider: 'huggingface-bartowski',
        url: 'https://huggingface.co/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q4_K_M.gguf',
        priority: 1,
      },
      {
        provider: 'hf-mirror-bartowski',
        url: 'https://hf-mirror.com/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q4_K_M.gguf',
        priority: 2,
      },
    ],
  },
};

export function lookupAddonMirrorSources(
  key: AddonBinaryKey,
  platform: string = typeof window !== 'undefined' && window.paijoDesktop?.platform
    ? window.paijoDesktop.platform
    : 'win32'
): string[] {
  if (key === 'whisper_cli') {
    const assetNames =
      platform === 'linux'
        ? ['whisper-bin-ubuntu-x64.tar.gz']
        : platform === 'win32'
          ? ['whisper-bin-x64.zip', 'whisper-blas-bin-x64.zip']
          : [];
    const urls: string[] = [];
    for (const tag of WHISPER_CLI_PINNED_BUILD_TAGS) {
      for (const asset of assetNames) {
        urls.push(`https://github.com/ggml-org/whisper.cpp/releases/download/${tag}/${asset}`);
      }
    }
    return urls;
  }

  const entry = LOCAL_ADDON_MIRROR_REGISTRY[key];
  if (!entry) return [];
  return [...entry.mirrors]
    .sort((a, b) => a.priority - b.priority)
    .map((m) => m.url);
}

export async function resolveWhisperCliMirrorCandidates(options?: {
  platform?: string;
  includeLiveGithubLookup?: boolean;
  timeoutMs?: number;
}): Promise<string[]> {
  const platform =
    options?.platform ||
    (typeof window !== 'undefined' && window.paijoDesktop?.platform) ||
    'win32';
  const fallbackUrls = lookupAddonMirrorSources('whisper_cli', platform);
  if (fallbackUrls.length === 0) return [];

  if (options?.includeLiveGithubLookup === false) {
    return fallbackUrls;
  }

  const targetAsset =
    platform === 'linux' ? 'whisper-bin-ubuntu-x64.tar.gz' : 'whisper-bin-x64.zip';
  const altAsset = platform === 'win32' ? 'whisper-blas-bin-x64.zip' : '';
  const liveUrls: string[] = [];

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), options?.timeoutMs ?? 4500);
    try {
      const res = await fetch(
        'https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=12',
        {
          headers: { Accept: 'application/vnd.github+json' },
          signal: ctrl.signal,
        }
      );
      if (res.ok) {
        const list = (await res.json()) as Array<{
          draft?: boolean;
          assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
        }>;
        for (const rel of Array.isArray(list) ? list : []) {
          if (rel.draft || !Array.isArray(rel.assets) || rel.assets.length === 0) continue;
          const primary = rel.assets.find(
            (a) => a.name === targetAsset && a.browser_download_url && (a.size || 0) > 200_000
          );
          if (primary?.browser_download_url) liveUrls.push(primary.browser_download_url);
          if (altAsset) {
            const blas = rel.assets.find(
              (a) => a.name === altAsset && a.browser_download_url && (a.size || 0) > 200_000
            );
            if (blas?.browser_download_url) liveUrls.push(blas.browser_download_url);
          }
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Offline or GitHub rate-limit: seamlessly fall back to pinned release tags
  }

  return Array.from(new Set([...liveUrls, ...fallbackUrls]));
}

export async function fetchAddonMirrorRegistry(
  tierId?: LocalAiTierId
): Promise<DesktopAddonMirrorRegistryResponse | null> {
  if (!isDesktopRuntime()) return null;
  const qs = new URLSearchParams({ mode: 'desktop' });
  if (tierId) qs.set('tierId', tierId);
  const res = await fetch(`/api/desktop/addons/mirrors?${qs.toString()}`, {
    cache: 'no-store',
  });
  if (!res.ok) return null;
  return readApiJson<DesktopAddonMirrorRegistryResponse>(
    res,
    tActive('utils.localErrMirrors')
  );
}

export function inspectWindowPaijoDesktopBridge(): {
  available: boolean;
  platform: string | null;
  missingMethods: string[];
  otaReady: boolean;
} {
  if (typeof window === 'undefined' || !window.paijoDesktop?.isDesktop) {
    return {
      available: false,
      platform: null,
      missingMethods: [],
      otaReady: false,
    };
  }
  const bridge = window.paijoDesktop;
  const requiredMethods = [
    'setRenderActive',
    'downloadUpdate',
    'cancelUpdateDownload',
    'onUpdateDownloadProgress',
    'openDownloadedUpdate',
    'showItemInFolder',
    'getOtaState',
    'setOtaSourceOrigin',
    'checkDirectAppUpdate',
    'applyDirectAppUpdate',
    'cancelDirectAppUpdate',
    'onOtaUpdateProgress',
    'rollbackDirectAppUpdate',
    'reloadApp',
  ] as const;

  const missingMethods = requiredMethods.filter(
    (name) => typeof bridge[name] !== 'function'
  );
  const otaReady =
    typeof bridge.getOtaState === 'function' &&
    typeof bridge.checkDirectAppUpdate === 'function' &&
    typeof bridge.applyDirectAppUpdate === 'function';

  return {
    available: true,
    platform: bridge.platform || null,
    missingMethods: [...missingMethods],
    otaReady,
  };
}

// ---------- Direct Qwen2.5:3B GGUF Download, Verification & Management Utility ----------

export const QWEN_3B_GGUF_SPEC = {
  alias: 'qwen2.5:3b',
  tierId: 'tier_compact_3b' as LocalAiTierId,
  fileName: 'Qwen2.5-3B-Instruct-Q4_K_M.gguf',
  minBytes: 1_750_000_000,
  sizeLabel: '~1.9 GB (Mandiri GGUF)',
  mirrors: [
    'https://huggingface.co/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q4_K_M.gguf',
    'https://hf-mirror.com/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q4_K_M.gguf',
    'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
  ],
} as const;

export type Qwen3bGgufVerification = {
  valid: boolean;
  reason?: string;
  filePath?: string;
  fileName: string;
  sizeBytes: number;
  minBytes: number;
  version?: number;
  tensorCount?: number;
  kvCount?: number;
  fingerprint?: string;
  checkedAt: number;
};

export type Qwen3bDownloadProgress = {
  stage:
    | 'idle'
    | 'downloading_engine'
    | 'downloading_model'
    | 'verifying'
    | 'done'
    | 'error'
    | 'cancelled';
  pct: number;
  receivedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  speedText?: string;
  activeMirror?: string;
  error?: string;
  updatedAt: number;
};

export type Qwen3bManagementStatus = {
  alias: string;
  fileName: string;
  sizeLabel: string;
  minBytes: number;
  engineReady: boolean;
  enginePath?: string;
  modelInstalled: boolean;
  modelPath?: string;
  modelSizeBytes: number;
  running: boolean;
  endpoint: string;
  independentOfOllama: boolean;
  mirrors: string[];
  verification: Qwen3bGgufVerification | null;
  downloadJob: Qwen3bDownloadProgress;
};

export type Qwen3bStartResult = {
  ok: boolean;
  endpoint: string;
  model: string;
  verification: Qwen3bGgufVerification;
};

export function resolveQwen3bGgufMirrors(): string[] {
  const fromRegistry = lookupAddonMirrorSources('gguf_model');
  return Array.from(new Set([...fromRegistry, ...QWEN_3B_GGUF_SPEC.mirrors]));
}

export function verifyQwen3bFileFormatBytes(
  headerBytes: Uint8Array,
  totalSizeBytes?: number
): { valid: boolean; version?: number; tensorCount?: number; kvCount?: number; reason?: string } {
  if (!headerBytes || headerBytes.byteLength < 24) {
    return { valid: false, reason: tActive('utils.ggufShortHeader') };
  }
  const magic = String.fromCharCode(
    headerBytes[0],
    headerBytes[1],
    headerBytes[2],
    headerBytes[3]
  );
  if (magic !== 'GGUF') {
    return { valid: false, reason: tActive('utils.ggufBadMagic') };
  }
  const view = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength);
  const version = view.getUint32(4, true);
  if (version < 1 || version > 10) {
    return { valid: false, version, reason: tActive('utils.ggufBadVer', { ver: version }) };
  }
  const tensorCount = Number(view.getBigUint64(8, true));
  const kvCount = Number(view.getBigUint64(16, true));
  if (!Number.isFinite(tensorCount) || tensorCount <= 0 || tensorCount > 500_000 || kvCount > 500_000) {
    return { valid: false, version, reason: tActive('utils.ggufBadMeta') };
  }
  if (typeof totalSizeBytes === 'number' && totalSizeBytes < QWEN_3B_GGUF_SPEC.minBytes) {
    return {
      valid: false,
      version,
      tensorCount,
      kvCount,
      reason: tActive('utils.ggufTooSmall', { mb: (totalSizeBytes / (1024 * 1024)).toFixed(1) }),
    };
  }
  return { valid: true, version, tensorCount, kvCount };
}

export async function getQwen3bManagementStatus(options?: {
  verify?: boolean;
}): Promise<Qwen3bManagementStatus> {
  if (!isDesktopRuntime()) {
    throw new Error(tActive('utils.qwenDesktopOnlyStatus'));
  }
  const qs = new URLSearchParams({ mode: 'desktop' });
  if (options?.verify) qs.set('verify', '1');
  const res = await fetch(`/api/desktop/llm/qwen3b/status?${qs.toString()}`, {
    cache: 'no-store',
  });
  return readApiJson<Qwen3bManagementStatus>(
    res,
    tActive('utils.qwenErrStatus')
  );
}

export async function startQwen3bDirectDownload(options?: {
  includeEngine?: boolean;
}): Promise<Qwen3bManagementStatus> {
  if (!isDesktopRuntime()) {
    throw new Error(tActive('utils.qwenDesktopOnlyDl'));
  }
  const res = await fetch('/api/desktop/llm/qwen3b/download', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientMode: 'desktop',
      includeEngine: options?.includeEngine !== false,
    }),
  });
  return readApiJson<Qwen3bManagementStatus>(
    res,
    tActive('utils.qwenErrStartDl')
  );
}

export async function cancelQwen3bDirectDownload(): Promise<Qwen3bManagementStatus> {
  if (!isDesktopRuntime()) {
    throw new Error(tActive('utils.qwenDesktopOnlyCancel'));
  }
  const res = await fetch('/api/desktop/llm/qwen3b/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientMode: 'desktop' }),
  });
  return readApiJson<Qwen3bManagementStatus>(
    res,
    tActive('utils.qwenErrCancel')
  );
}

export async function verifyQwen3bWeights(): Promise<Qwen3bManagementStatus> {
  if (!isDesktopRuntime()) {
    throw new Error(tActive('utils.qwenDesktopOnlyVerify'));
  }
  const res = await fetch('/api/desktop/llm/qwen3b/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientMode: 'desktop' }),
  });
  clearLocalAiRuntimeCache();
  return readApiJson<Qwen3bManagementStatus>(
    res,
    tActive('utils.qwenErrVerify')
  );
}

export async function deleteQwen3bWeights(): Promise<Qwen3bManagementStatus> {
  if (!isDesktopRuntime()) {
    throw new Error(tActive('utils.qwenDesktopOnlyDelete'));
  }
  const res = await fetch('/api/desktop/llm/qwen3b?mode=desktop', {
    method: 'DELETE',
  });
  clearLocalAiRuntimeCache();
  return readApiJson<Qwen3bManagementStatus>(
    res,
    tActive('utils.qwenErrDelete')
  );
}

export async function startStandaloneQwen3b(): Promise<Qwen3bStartResult> {
  if (!isDesktopRuntime()) {
    throw new Error(tActive('utils.qwenDesktopOnlyStart'));
  }
  const res = await fetch('/api/desktop/llm/qwen3b/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientMode: 'desktop' }),
  });
  clearLocalAiRuntimeCache();
  return readApiJson<Qwen3bStartResult>(
    res,
    tActive('utils.qwenErrStart')
  );
}

export function isStandaloneQwen3bReady(status: Qwen3bManagementStatus | null | undefined): boolean {
  if (!status) return false;
  return Boolean(
    status.engineReady &&
      status.modelInstalled &&
      (!status.verification || status.verification.valid)
  );
}

/**
 * Fetches, verifies, and prepares Qwen2.5:3B GGUF weights + embedded llama-server
 * so the Desktop application executes LLM tasks completely independently of Ollama.
 */
export async function installAndVerifyQwen3bGguf(options?: {
  includeEngine?: boolean;
  pollIntervalMs?: number;
  signal?: AbortSignal;
  onProgress?: (status: Qwen3bManagementStatus) => void;
}): Promise<Qwen3bManagementStatus> {
  const pollMs = Math.max(350, options?.pollIntervalMs ?? 650);
  let status = await startQwen3bDirectDownload({
    includeEngine: options?.includeEngine !== false,
  });
  options?.onProgress?.(status);

  while (
    status.downloadJob.stage === 'downloading_engine' ||
    status.downloadJob.stage === 'downloading_model' ||
    status.downloadJob.stage === 'verifying'
  ) {
    if (options?.signal?.aborted) {
      status = await cancelQwen3bDirectDownload();
      options?.onProgress?.(status);
      return status;
    }
    await new Promise((r) => setTimeout(r, pollMs));
    status = await getQwen3bManagementStatus();
    options?.onProgress?.(status);
  }

  if (status.downloadJob.stage === 'error') {
    throw new Error(
      status.downloadJob.error
        ? localizeServerMessage(status.downloadJob.error)
        : tActive('utils.qwenErrDlJob')
    );
  }

  if (status.modelInstalled && !status.verification) {
    status = await verifyQwen3bWeights();
    options?.onProgress?.(status);
  }

  clearLocalAiRuntimeCache();
  return status;
}

export type HardwareOptimizationReport = {
  status: 'gpu_optimized' | 'cpu_fallback_with_notice' | 'cpu_only_no_gpu';
  platformArch: string;
  gpuDetected: boolean;
  gpuName: string;
  gpuVendor: string;
  gpuArchitecture: string;
  vramGb: number;
  activeComputeBackend: GpuComputeBackend;
  availableGpuBackends: GpuComputeBackend[];
  recommendedNumGpu: number;
  maxSafeThreads: number;
  recommendedNumCtx: number;
  llamaServerInstalled: boolean;
  llamaSupportsGpu: boolean;
  attemptedSteps: string[];
  userNotice: string;
};

export type LocalAiPreflightReport = {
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
    verification: Qwen3bGgufVerification | null;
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
  inputValidation?: {
    valid: boolean;
    errors: string[];
    warnings: string[];
  };
  recommendations: string[];
};

export function validateAiVideoScriptDraft(input: {
  prompt: string;
  targetDurationMin: number;
  sceneCount: number;
  aspectRatio: string;
}): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const trimmed = String(input.prompt || '').trim();
  if (!trimmed) {
    errors.push(tActive('utils.valNeedPrompt'));
  } else if (trimmed.length < 3) {
    errors.push(tActive('utils.valMinPrompt'));
  } else if (trimmed.length > 1200) {
    errors.push(tActive('utils.valMaxPrompt'));
  }
  if (!Number.isFinite(input.targetDurationMin) || input.targetDurationMin < 5 || input.targetDurationMin > 10) {
    errors.push(tActive('utils.valDurationRange'));
  }
  if (!Number.isFinite(input.sceneCount) || input.sceneCount < 15 || input.sceneCount > 45) {
    errors.push(tActive('utils.valSceneRange'));
  }
  if (!['9:16', '16:9', '1:1', '4:5'].includes(input.aspectRatio)) {
    errors.push(tActive('utils.valInvalidAspect'));
  }
  return { valid: errors.length === 0, errors };
}

export async function optimizeDesktopHardware(options?: {
  allowBinaryUpgrade?: boolean;
  tierId?: LocalAiTierId;
}): Promise<HardwareOptimizationReport> {
  if (!isDesktopRuntime()) {
    throw new Error(tActive('utils.localDesktopOnlyGpuOpt'));
  }
  const res = await fetch('/api/desktop/hardware/optimize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientMode: 'desktop',
      allowBinaryUpgrade: options?.allowBinaryUpgrade !== false,
      ...(options?.tierId ? { tierId: options.tierId } : {}),
    }),
  });
  clearLocalAiRuntimeCache();
  return readApiJson<HardwareOptimizationReport>(
    res,
    tActive('utils.localErrGpuOpt')
  );
}

export async function runLocalAiVideoPreflight(options?: {
  tierId?: LocalAiTierId;
  localEndpoint?: string;
  verifyGguf?: boolean;
  scriptInput?: {
    prompt: string;
    targetDurationMin: number;
    sceneCount: number;
    aspectRatio: string;
    language: string;
    videoType: string;
    visualTheme: string;
  };
}): Promise<LocalAiPreflightReport> {
  if (!isDesktopRuntime()) {
    throw new Error(tActive('utils.localDesktopOnlyPreflight'));
  }
  const res = await fetch('/api/desktop/ai-video/preflight', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientMode: 'desktop',
      ...(options?.tierId ? { tierId: options.tierId } : {}),
      ...(options?.localEndpoint ? { localEndpoint: options.localEndpoint } : {}),
      ...(options?.scriptInput ? { scriptInput: options.scriptInput } : {}),
      verifyGguf: options?.verifyGguf !== false,
    }),
  });
  return readApiJson<LocalAiPreflightReport>(
    res,
    tActive('utils.localErrPreflight')
  );
}




