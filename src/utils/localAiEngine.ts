import { readApiJson } from './safeApiJson';
import type { CloudAiProviderId } from '../types/clipper';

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

export type RamCapPercent = 80 | 85 | 90;

export type LocalAiTierId =
  | 'tier_instant_builtin'
  | 'tier_compact_3b'
  | 'tier_optimal_16g_4g'
  | 'tier_pro_14b';

export type TierCompatibilityStatus = 'optimal' | 'limited' | 'heavy';

export interface GpuDeviceInfo {
  name: string;
  vramMb: number;
  vramGb: number;
  vendor: 'nvidia' | 'amd' | 'intel' | 'apple' | 'other';
  dedicated: boolean;
  driverVersion?: string;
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
  executionMode: 'local' | 'cloud';
  checkedAt: number;
  binaries: LocalSystemBinaries;
  voiceStudioProfiles: VoiceStudioProfileItem[];
  hasOptimizedMediaRuntime: boolean;
  recommendedScriptEngine: ScriptEngineId;
  recommendedVoiceEngine: VoiceEngineId;
};

export interface VideoAiExecutionDecision {
  clientMode: 'desktop' | 'web';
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
    builtinStory: { available: false, label: 'Khusus Aplikasi Desktop' },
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
  const savedPrefs = loadLocalBinaryPrefs();
  const endpoint = String(options?.endpoint || '').trim();
  const ffmpegPath = String(options?.ffmpegPath ?? savedPrefs.ffmpegPath ?? '').trim();
  const whisperPath = String(options?.whisperPath ?? savedPrefs.whisperPath ?? '').trim();
  const forceRefresh = Boolean(options?.forceRefresh);
  const ttlMs = Math.max(2_000, options?.cacheTtlMs ?? 20_000);
  const cacheKey = `${isDesktop ? 'desktop' : 'web'}|${endpoint}|${ffmpegPath}|${whisperPath}`;

  if (!forceRefresh && runtimeCache && runtimeCache.key === cacheKey && runtimeCache.expiresAt > Date.now()) {
    return runtimeCache.report;
  }

  if (!isDesktop) {
    let cloudAvailable = false;
    try {
      const res = await fetch('/api/health');
      const health = await readApiJson<{ aiConfigured?: boolean }>(
        res,
        'Gagal memeriksa status server.'
      );
      cloudAvailable = Boolean(health.aiConfigured);
    } catch {
      cloudAvailable = false;
    }
    const report = buildCloudOnlyReport(cloudAvailable);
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
    'Gagal memeriksa mesin AI lokal.'
  );

  let vsProfiles: VoiceStudioProfileItem[] = [];
  if (vsRes.ok) {
    try {
      const vsData = await readApiJson<{ profiles?: VoiceStudioProfileItem[] }>(
        vsRes,
        'Gagal membaca profil VoiceStudio.'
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
  runtime?: LocalAiRuntimeReport | null;
  requestedScriptEngine?: ScriptEngineId;
  requestedVoiceEngine?: VoiceEngineId;
  hasActiveCloudKey?: boolean;
  cloudProviderSupportsTts?: boolean;
}): VideoAiExecutionDecision {
  const desktop = params.isRunningDesktop ?? isDesktopRuntime();
  if (!desktop) {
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

  const recommendedLocalScript: ScriptEngineId = runtime?.recommendedScriptEngine || 'local_auto';
  const recommendedLocalVoice: VoiceEngineId = runtime?.recommendedVoiceEngine || 'local_auto';

  let scriptProvider: ScriptEngineId = reqScript;
  if (!hasKey) {
    // No API key set on Desktop: keep script on optimal local AI even if previously left on 'gemini'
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
    // No API key set on Desktop: keep voice on optimal local speech engine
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
    clientMode: 'desktop',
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
  }>(res, 'Gagal menyimpan kebijakan batas RAM AI Lokal.');
  clearLocalAiRuntimeCache();
  return data;
}

export async function fetchDesktopCloudConfig(): Promise<DesktopCloudConfigSummary> {
  const res = await fetch('/api/desktop/cloud-config?mode=desktop');
  return readApiJson<DesktopCloudConfigSummary>(
    res,
    'Gagal memuat konfigurasi Cloud AI Desktop.'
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
    'Gagal menyimpan API Key Desktop.'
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
    'Gagal menghapus API Key Desktop.'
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
  }>(res, 'Uji koneksi AI Cloud gagal.');
}

export async function resetDesktopTokenLedger(): Promise<DesktopCloudConfigSummary> {
  const res = await fetch('/api/desktop/tokens/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientMode: 'desktop' }),
  });
  const data = await readApiJson<DesktopCloudConfigSummary>(res, 'Gagal mereset penghitung token.');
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
    sensorSource: 'nvidia-smi' | 'windows-counter' | 'none';
  };
  budget: {
    maxSafeThreads: number;
    recommendedNumCtx: number;
    recommendedNumGpu: number;
    keepAlive: string;
    preFlightBlocked: boolean;
  };
};

export async function fetchLiveHardwareTelemetry(options?: {
  ramCapPct?: RamCapPercent;
  tierId?: LocalAiTierId;
}): Promise<LiveHardwareTelemetry> {
  if (!isDesktopRuntime()) {
    throw new Error('Hardware monitor hanya tersedia di aplikasi Desktop.');
  }
  const params = new URLSearchParams();
  params.set('mode', 'desktop');
  if (options?.ramCapPct) params.set('ramCapPct', String(options.ramCapPct));
  if (options?.tierId) params.set('tierId', options.tierId);
  const qs = params.toString();
  const res = await fetch(`/api/hardware/live${qs ? `?${qs}` : ''}`, { cache: 'no-store' });
  return readApiJson<LiveHardwareTelemetry>(res, 'Gagal membaca telemetri hardware real-time.');
}

