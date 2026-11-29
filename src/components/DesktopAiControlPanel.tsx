import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Gauge,
  HardDrive,
  KeyRound,
  MemoryStick,
  MonitorCheck,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { DesktopAddonsCard } from './DesktopAddonsCard';
import { LocalAiTierModal } from './LocalAiTierModal';
import {
  clearLocalAiRuntimeCache,
  updateDesktopAiPolicy,
  type DesktopCloudConfigSummary,
  type EvaluatedLocalAiTier,
  type LocalAiRuntimeReport,
  type LocalAiTierId,
  type RamCapPercent,
  type ScriptEngineId,
  type VoiceEngineId,
} from '../utils/localAiEngine';

interface DesktopAiControlPanelProps {
  localStatus: LocalAiRuntimeReport | null;
  checkingLocal: boolean;
  aiProvider: ScriptEngineId;
  voiceProvider: VoiceEngineId;
  localModel: string;
  localEndpoint: string;
  onChangeAiProvider: (next: ScriptEngineId) => void;
  onChangeVoiceProvider: (next: VoiceEngineId) => void;
  onChangeLocalModel: (next: string) => void;
  onChangeLocalEndpoint: (next: string) => void;
  onRefreshRuntime: (forceRefresh?: boolean) => Promise<void>;
  onStatusMessage: (msg: string) => void;
  externalCloudConfig?: DesktopCloudConfigSummary | null;
  externalOpenTierTick?: number;
  onOpenApiKeyMenu?: () => void;
}

const RAM_CAP_OPTIONS: RamCapPercent[] = [80, 85, 90, 100];

export function DesktopAiControlPanel({
  localStatus,
  checkingLocal,
  aiProvider,
  voiceProvider,
  localModel,
  localEndpoint,
  onChangeAiProvider,
  onChangeVoiceProvider,
  onChangeLocalModel,
  onChangeLocalEndpoint,
  onRefreshRuntime,
  onStatusMessage,
  externalCloudConfig,
  externalOpenTierTick,
  onOpenApiKeyMenu,
}: DesktopAiControlPanelProps) {
  const { t } = useTranslation();

  const hw = localStatus?.hardware;
  const tiers = localStatus?.tiers || [];
  const verdict = localStatus?.verdict;
  const budget = localStatus?.resourceBudget;
  const policy = localStatus?.resourcePolicy;

  const [ramCapPct, setRamCapPct] = useState<RamCapPercent>(policy?.ramCapPct || 85);
  const [selectedTierId, setSelectedTierId] = useState<LocalAiTierId>(
    policy?.selectedTierId || 'tier_optimal_16g_4g'
  );
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [tierModalOpen, setTierModalOpen] = useState(false);

  const [cloudConfig, setCloudConfig] = useState<DesktopCloudConfigSummary | null>(
    localStatus?.cloudConfig || null
  );

  useEffect(() => {
    if (policy?.ramCapPct) setRamCapPct(policy.ramCapPct);
    if (policy?.selectedTierId) setSelectedTierId(policy.selectedTierId);
  }, [policy?.ramCapPct, policy?.selectedTierId]);

  useEffect(() => {
    if (localStatus?.cloudConfig) {
      setCloudConfig(localStatus.cloudConfig);
    }
  }, [localStatus?.cloudConfig]);

  useEffect(() => {
    if (externalCloudConfig) {
      setCloudConfig(externalCloudConfig);
    }
  }, [externalCloudConfig]);

  useEffect(() => {
    if (externalOpenTierTick && externalOpenTierTick > 0) {
      setTierModalOpen(true);
    }
  }, [externalOpenTierTick]);

  const handleSelectRamCap = async (nextCap: RamCapPercent) => {
    setRamCapPct(nextCap);
    setSavingPolicy(true);
    try {
      await updateDesktopAiPolicy({
        ramCapPct: nextCap,
        selectedTierId,
        localModel,
      });
      await onRefreshRuntime(true);
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleSelectTier = async (tier: EvaluatedLocalAiTier, modelOverride?: string) => {
    const resolvedModel =
      String(modelOverride || '').trim() || tier.installedMatch || tier.recommendedModel;
    setSelectedTierId(tier.id);
    if (tier.id === 'tier_instant_builtin') {
      onChangeAiProvider('local_builtin');
    } else {
      onChangeLocalModel(resolvedModel);
      if (localStatus?.openaiLocal.available) {
        onChangeAiProvider('local_openai');
      } else if (localStatus?.ollama.available && localStatus.ollama.models.length > 0) {
        onChangeAiProvider('local_ollama');
      } else {
        onChangeAiProvider('local_auto');
      }
    }

    setSavingPolicy(true);
    try {
      await updateDesktopAiPolicy({
        ramCapPct,
        selectedTierId: tier.id,
        localModel: resolvedModel,
      });
      await onRefreshRuntime(true);
      onStatusMessage(`Profil AI Lokal diatur ke: ${tier.name} (${resolvedModel})`);
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPolicy(false);
    }
  };

  const verdictTone =
    verdict?.level === 'local_llm_optimal'
      ? 'border-emerald-700/60 bg-emerald-950/35 text-emerald-300'
      : verdict?.level === 'local_light_only'
        ? 'border-amber-700/60 bg-amber-950/35 text-amber-200'
        : 'border-red-700/60 bg-red-950/35 text-red-200';

  const ramBarTone =
    hw && hw.ramUsagePct >= ramCapPct
      ? 'bg-red-400'
      : hw && hw.ramUsagePct >= ramCapPct - 10
        ? 'bg-amber-400'
        : 'bg-[#c7ff55]';

  return (
    <div className="bg-[#0c1733] border border-[#1e3159] rounded-xl p-4 space-y-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1e3159]">
        <div className="flex items-center gap-2.5 min-w-0">
          <Cpu className="w-4 h-4 text-[#c7ff55] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">
              {t('ai.localEngineTitle')}
            </div>
            <div className="text-[11px] text-[#93a7cc] truncate">
              Scanner Spek Perangkat · Pembatas RAM {ramCapPct}% · Patokan 16 GB RAM + 4 GB VRAM
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {verdict && (
            <span
              className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap ${verdictTone}`}
            >
              {verdict.level === 'local_llm_optimal'
                ? 'Siap AI Lokal Optimal'
                : verdict.level === 'local_light_only'
                  ? 'Mode AI Lokal Ringan'
                  : 'Disarankan AI Cloud / Bawaan'}
            </span>
          )}
          <button
            type="button"
            disabled={checkingLocal}
            onClick={() => {
              clearLocalAiRuntimeCache();
              void onRefreshRuntime(true);
            }}
            className="px-2.5 py-1.5 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3 h-3 ${checkingLocal ? 'animate-spin' : ''}`} />
            Pindai Spek
          </button>
        </div>
      </div>

      {/* Hardware Telemetry Strip */}
      {hw && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-2.5 space-y-1">
            <div className="flex items-center justify-between text-[10.5px] text-[#93a7cc]">
              <span className="inline-flex items-center gap-1">
                <Cpu className="w-3 h-3 text-[#c7ff55]" /> Prosesor (CPU)
              </span>
              <span className="font-mono tabular-nums text-[#dce6f7]">{hw.cpuCores} Core</span>
            </div>
            <div className="text-[11.5px] font-semibold text-white truncate" title={hw.cpuModel}>
              {hw.cpuModel}
            </div>
          </div>

          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px] text-[#93a7cc]">
              <span className="inline-flex items-center gap-1">
                <MemoryStick className="w-3 h-3 text-[#c7ff55]" /> RAM Sistem
              </span>
              <span className="font-mono tabular-nums text-white font-semibold">
                {hw.usedRamGb}/{hw.totalRamGb} GB ({hw.ramUsagePct}%)
              </span>
            </div>
            <div className="relative h-1.5 w-full rounded-full bg-[#16264d] overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${ramBarTone}`}
                style={{ width: `${Math.min(100, hw.ramUsagePct)}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-white/90"
                style={{ left: `min(${ramCapPct}%, calc(100% - 2px))` }}
                title={`Batas Maksimal ${ramCapPct}%`}
              />
            </div>
          </div>

          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-2.5 space-y-1">
            <div className="flex items-center justify-between text-[10.5px] text-[#93a7cc]">
              <span className="inline-flex items-center gap-1">
                <MonitorCheck className="w-3 h-3 text-[#c7ff55]" /> GPU / VRAM
              </span>
              <span className="font-mono tabular-nums text-[#dce6f7] font-semibold">
                {hw.vramGb > 0 ? `${hw.vramGb} GB VRAM` : 'CPU / Terintegrasi'}
              </span>
            </div>
            <div
              className="text-[11.5px] font-semibold text-white truncate"
              title={hw.primaryGpuName}
            >
              {hw.primaryGpuName}
            </div>
          </div>

          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-2.5 space-y-1">
            <div className="flex items-center justify-between text-[10.5px] text-[#93a7cc]">
              <span className="inline-flex items-center gap-1">
                <HardDrive className="w-3 h-3 text-[#c7ff55]" /> Ruang Disk
              </span>
              <span className="font-mono tabular-nums text-[#dce6f7] font-semibold">
                {hw.freeDiskGb} GB Bebas
              </span>
            </div>
            <div className="text-[11px] text-[#93a7cc] font-mono tabular-nums truncate">
              Sisa aman RAM AI: {budget?.safeHeadroomRamGb ?? hw.freeRamGb} GB
            </div>
          </div>
        </div>
      )}

      {/* RAM & Resource Limiter Control (80-100% Cap) + Dynamic Execution Budget */}
      <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <Gauge className="w-3.5 h-3.5 text-[#ff6b00]" />
            Batas Maksimal Pemakaian RAM &amp; Resource (80–100%)
          </div>
          <p className="text-[11px] text-[#93a7cc]">
            {ramCapPct === 100
              ? 'Mode Performa Penuh 100% aktif: seluruh core CPU & kapasitas RAM diizinkan untuk AI lokal:'
              : 'Model AI lokal dibatasi agar OS tetap lancar:'}{' '}
            <span className="font-mono tabular-nums text-[#dce6f7]">
              Thread max {budget?.maxSafeThreads ?? 4}/{hw?.cpuCores ?? 4} · Konteks{' '}
              {budget?.recommendedNumCtx ?? 3072} · GPU {budget?.recommendedNumGpu ?? 0} layer ·
              Auto-unload {budget?.keepAlive ?? '90s'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {RAM_CAP_OPTIONS.map((pct) => {
            const active = ramCapPct === pct;
            return (
              <button
                key={pct}
                type="button"
                disabled={savingPolicy}
                onClick={() => void handleSelectRamCap(pct)}
                className={`px-3 py-1.5 rounded-md border text-xs font-mono tabular-nums font-bold cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#ff6b00] border-[#ff6b00] text-[#070e20]'
                    : 'bg-[#101d3d] border-[#2a4173] text-[#dce6f7] hover:bg-[#16264d]'
                }`}
              >
                {pct}%
              </button>
            );
          })}
        </div>
      </div>

      {/* Warning Banner when Device Unsupported or Near/Over 80-90% RAM Cap */}
      {(verdict?.shouldRecommendCloud || budget?.preFlightBlocked) && (
        <div className="border border-amber-600/60 bg-amber-950/35 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="text-xs font-bold text-amber-200">
                {budget?.preFlightBlocked
                  ? `RAM Sistem Mencapai ${hw?.ramUsagePct}% (Plafon ${ramCapPct}%)`
                  : verdict?.headline}
              </div>
              <p className="text-[11px] text-amber-100/80 leading-relaxed">
                {budget?.blockReason || verdict?.summary}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const builtinTier = tiers.find((x) => x.id === 'tier_instant_builtin');
                if (builtinTier) void handleSelectTier(builtinTier);
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap"
            >
              Pakai Bawaan Ringan
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeAiProvider('gemini');
                onOpenApiKeyMenu?.();
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#ff6b00] hover:bg-[#ff8224] text-[11px] font-bold text-[#070e20] cursor-pointer whitespace-nowrap"
            >
              Atur API Key Cloud
            </button>
          </div>
        </div>
      )}

      {/* Multi-Option Local AI Tier Selector */}
      {tiers.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[#93a7cc]">
              Pilihan Model &amp; Opsi AI Lokal (Tiny · Balanced · Performance)
            </span>
            <button
              type="button"
              onClick={() => setTierModalOpen(true)}
              className="px-2.5 py-1 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#c7ff55] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3 h-3" />
              Buka Local AI Tier Selector
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {tiers.map((tier) => {
              const isSelected = selectedTierId === tier.id && aiProvider !== 'gemini';
              const badgeClass =
                tier.compatibility === 'optimal'
                  ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
                  : tier.compatibility === 'limited'
                    ? 'border-amber-700/60 bg-amber-950/40 text-amber-200'
                    : 'border-red-700/60 bg-red-950/40 text-red-200';
              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => void handleSelectTier(tier)}
                  className={`text-left rounded-lg border p-2.5 transition-colors cursor-pointer space-y-1 ${
                    isSelected
                      ? 'bg-[#132550] border-[#c7ff55]'
                      : 'bg-[#070e20] border-[#1e3159] hover:border-[#2a4173]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white truncate">{tier.name}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${badgeClass}`}
                    >
                      {tier.compatibilityLabel}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#93a7cc] leading-snug">{tier.summary}</p>
                  <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5 text-[10.5px] font-mono tabular-nums text-[#dce6f7]">
                    <span>
                      Min: {tier.minTotalRamGb}GB RAM · {tier.recommendedVramGb}GB VRAM
                    </span>
                    <span className="text-[#c7ff55]">
                      {tier.installedMatch
                        ? `Terpasang: ${tier.installedMatch}`
                        : tier.recommendedModel}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-[#93a7cc]">{tier.reason}</div>
                  {tier.addonProfile && (
                    <div className="text-[10px] font-mono text-[#ff8224] truncate pt-0.5">
                      Addon: {tier.addonProfile.addonSummary}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Runtime Capabilities */}
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        <span className="px-2 py-0.5 rounded border border-emerald-700/60 bg-emerald-950/40 text-emerald-300 inline-flex items-center gap-1">
          <CheckCircle2 className="w-3 h-3" /> {t('ai.statusBuiltinReady')}
        </span>
        <span
          className={`px-2 py-0.5 rounded border inline-flex items-center gap-1 ${
            localStatus?.ollama.available
              ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
              : 'border-[#2a4173] bg-[#070e20] text-[#93a7cc]'
          }`}
        >
          <CheckCircle2 className="w-3 h-3 opacity-80" />
          {localStatus?.ollama.available
            ? t('ai.statusOllamaReady', { count: localStatus.ollama.models.length })
            : t('ai.statusOllamaOff')}
        </span>
        <span
          className={`px-2 py-0.5 rounded border inline-flex items-center gap-1 ${
            localStatus?.openaiLocal.available
              ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
              : 'border-[#2a4173] bg-[#070e20] text-[#93a7cc]'
          }`}
        >
          <CheckCircle2 className="w-3 h-3 opacity-80" />
          {localStatus?.openaiLocal.available
            ? localStatus.openaiLocal.endpoint === 'embedded://paijo-llama'
              ? `LLM Mandiri (${localStatus.openaiLocal.models[0] || 'Siap'})`
              : t('ai.statusOpenAiReady')
            : t('ai.statusOpenAiOff')}
        </span>
        <span
          className={`px-2 py-0.5 rounded border inline-flex items-center gap-1 ${
            localStatus?.localTts.voiceStudioAvailable
              ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
              : 'border-[#2a4173] bg-[#070e20] text-[#93a7cc]'
          }`}
        >
          <CheckCircle2 className="w-3 h-3 opacity-80" />
          {localStatus?.localTts.voiceStudioAvailable
            ? t('ai.statusVoiceStudioReady', {
                count: localStatus.localTts.voiceStudioProfilesCount || 0,
              })
            : t('ai.statusVoiceStudioOff')}
        </span>
        {localStatus?.binaries && (
          <>
            <span
              className={`px-2 py-0.5 rounded border ${
                localStatus.binaries.ffmpeg.available
                  ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
                  : 'border-[#2a4173] bg-[#070e20] text-[#93a7cc]'
              }`}
            >
              {localStatus.binaries.ffmpeg.available
                ? `FFmpeg${localStatus.binaries.ffmpeg.optimized ? ' (Optimized)' : ''}`
                : 'FFmpeg (Browser WebCodecs)'}
            </span>
            <span
              className={`px-2 py-0.5 rounded border ${
                localStatus.binaries.whisper.available
                  ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
                  : 'border-[#2a4173] bg-[#070e20] text-[#93a7cc]'
              }`}
            >
              {localStatus.binaries.whisper.available
                ? `Whisper (${localStatus.binaries.whisper.binaryName || 'CLI'})`
                : 'Whisper CLI (Opsional)'}
            </span>
          </>
        )}
        {localStatus?.localTts && (
          <span className="px-2 py-0.5 rounded border border-emerald-700/60 bg-emerald-950/40 text-emerald-300">
            {t('ai.statusSpeechReady', { engine: localStatus.localTts.osEngineName })}
          </span>
        )}
      </div>

      {/* Unified Tier-Scaled Desktop Addons Installer */}
      <DesktopAddonsCard
        compact
        activeTierId={selectedTierId}
        onSelectTier={async (tierId) => {
          const found = tiers.find((x) => x.id === tierId);
          if (found) {
            await handleSelectTier(found);
          } else {
            setSelectedTierId(tierId);
            await updateDesktopAiPolicy({ ramCapPct, selectedTierId: tierId, localModel });
            await onRefreshRuntime(true);
          }
        }}
        onInstalled={() => void onRefreshRuntime(true)}
        onStatusMessage={onStatusMessage}
      />

      {/* Engine Selectors */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label className="block text-[11px] text-[#b8c7e3] mb-1">
            {t('ai.scriptEngineLabel')}
          </label>
          <select
            value={aiProvider}
            onChange={(e) => onChangeAiProvider(e.target.value as ScriptEngineId)}
            className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
          >
            <option value="local_auto">{t('ai.engineLocalAuto')}</option>
            <option value="local_builtin">{t('ai.engineLocalBuiltin')}</option>
            <option value="local_ollama">{t('ai.engineLocalOllama')}</option>
            <option value="local_openai">{t('ai.engineLocalOpenAi')}</option>
            <option value="gemini">{t('ai.engineGeminiCloud')}</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] text-[#b8c7e3] mb-1">
            {t('ai.voiceEngineLabel')}
          </label>
          <select
            value={voiceProvider}
            onChange={(e) => onChangeVoiceProvider(e.target.value as VoiceEngineId)}
            className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
          >
            <option value="local_auto">{t('ai.voiceLocalAuto')}</option>
            <option value="local_voicestudio">{t('ai.voiceLocalVoiceStudio')}</option>
            <option value="local_tts">{t('ai.voiceLocalTts')}</option>
            <option value="local_cadence">{t('ai.voiceLocalCadence')}</option>
            <option value="gemini">{t('ai.voiceGeminiCloud')}</option>
          </select>
        </div>
      </div>

      {(aiProvider === 'local_ollama' || aiProvider === 'local_openai') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] text-[#b8c7e3] mb-1">
              {t('ai.localModelLabel')}
            </label>
            <input
              type="text"
              list="paijo-local-models"
              value={localModel}
              onChange={(e) => onChangeLocalModel(e.target.value)}
              placeholder={
                aiProvider === 'local_ollama'
                  ? localStatus?.ollama.models[0] || 'gemma3:4b / qwen2.5:3b'
                  : localStatus?.openaiLocal.models[0] || 'local-model'
              }
              className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
            />
            <datalist id="paijo-local-models">
              {(aiProvider === 'local_ollama'
                ? localStatus?.ollama.models || []
                : localStatus?.openaiLocal.models || []
              ).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="block text-[11px] text-[#b8c7e3] mb-1">
              {t('ai.localEndpointLabel')}
            </label>
            <input
              type="text"
              value={localEndpoint}
              onChange={(e) => onChangeLocalEndpoint(e.target.value)}
              placeholder={
                aiProvider === 'local_ollama'
                  ? localStatus?.ollama.endpoint || 'http://127.0.0.1:11434'
                  : localStatus?.openaiLocal.endpoint || 'http://127.0.0.1:1234/v1'
              }
              className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
            />
          </div>
        </div>
      )}

      {/* Dedicated API Key Menu Status Strip */}
      <div className="border-t border-[#1e3159] pt-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <KeyRound className="w-4 h-4 text-[#ff6b00] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">
              {cloudConfig?.vaultConfigured
                ? `Platform API Key Aktif (${cloudConfig.provider.toUpperCase()} · ${cloudConfig.maskedKey})`
                : 'Tanpa API Key: Otomatis Memakai AI Lokal Optimal (0 Token)'}
            </div>
            <div className="text-[11px] text-[#93a7cc] truncate">
              {cloudConfig?.vaultConfigured
                ? 'Pemrosesan Video AI memakai platform API Key yang Anda atur di Vault.'
                : 'Isi API Key hanya jika ingin beralih memproses lewat platform API Key pilihan Anda.'}
            </div>
          </div>
        </div>
        {onOpenApiKeyMenu && (
          <button
            type="button"
            onClick={onOpenApiKeyMenu}
            className="min-h-[40px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#c7ff55] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#ff8224]" />
            Buka Menu Kunci API AI
          </button>
        )}
      </div>

      <LocalAiTierModal
        open={tierModalOpen}
        onClose={() => setTierModalOpen(false)}
        isDesktop={true}
        tiers={tiers}
        hardware={hw}
        ramCapPct={ramCapPct}
        activeTierId={selectedTierId}
        activeModel={localModel}
        onApplyTier={handleSelectTier}
        onSwitchToCloud={() => {
          onChangeAiProvider('gemini');
          onOpenApiKeyMenu?.();
        }}
      />
    </div>
  );
}
