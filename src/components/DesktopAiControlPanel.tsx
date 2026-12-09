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
  Zap,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { localizeServerMessage } from '../i18n/serverMessageLocalizer';
import { DesktopAddonsCard } from './DesktopAddonsCard';
import { LocalAiTierModal } from './LocalAiTierModal';
import { saveAndroidLocalPrefs } from '../utils/androidLocalAi';
import {
  cancelQwen3bDirectDownload,
  clearLocalAiRuntimeCache,
  deleteQwen3bWeights,
  getQwen3bManagementStatus,
  installAndVerifyQwen3bGguf,
  isStandaloneQwen3bReady,
  optimizeDesktopHardware,
  startStandaloneQwen3b,
  updateDesktopAiPolicy,
  verifyQwen3bWeights,
  type DesktopCloudConfigSummary,
  type EvaluatedLocalAiTier,
  type HardwareOptimizationReport,
  type LocalAiRuntimeReport,
  type LocalAiTierId,
  type Qwen3bManagementStatus,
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
  isAndroid?: boolean;
}

const RAM_CAP_OPTIONS: RamCapPercent[] = [80, 85, 90, 100];

function tierSlug(id: LocalAiTierId): 'instant' | 'compact' | 'optimal' | 'pro' {
  switch (id) {
    case 'tier_instant_builtin':
      return 'instant';
    case 'tier_compact_3b':
      return 'compact';
    case 'tier_pro_14b':
      return 'pro';
    default:
      return 'optimal';
  }
}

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
  isAndroid = false,
}: DesktopAiControlPanelProps) {
  const { t, locale } = useTranslation();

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
  const [qwenStatus, setQwenStatus] = useState<Qwen3bManagementStatus | null>(null);
  const [qwenBusyAction, setQwenBusyAction] = useState<string | null>(null);
  const [optimizingGpu, setOptimizingGpu] = useState(false);
  const [gpuOptReport, setGpuOptReport] = useState<HardwareOptimizationReport | null>(null);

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

  useEffect(() => {
    if (isAndroid) {
      setQwenStatus(null);
      return;
    }
    let active = true;
    getQwen3bManagementStatus()
      .then((st) => {
        if (active) setQwenStatus(st);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isAndroid, localStatus?.checkedAt]);

  const localizeGpuOptNotice = (report: HardwareOptimizationReport) => {
    const threads = report.maxSafeThreads || budget?.maxSafeThreads || 4;
    const cores = hw?.cpuCores ?? threads;
    if (report.status === 'gpu_optimized') {
      return t('desktopAi.gpuOpt.gpuActive', {
        gpu: report.gpuName || hw?.primaryGpuName || 'GPU',
        backend: report.activeComputeBackend.toUpperCase(),
        layers: report.recommendedNumGpu,
      });
    }
    if (report.status === 'cpu_only_no_gpu' || !report.gpuDetected) {
      return t('desktopAi.gpuOpt.cpuOnlyNoGpu', { threads, cores });
    }
    if (!report.llamaServerInstalled) {
      return t('desktopAi.gpuOpt.missingLlama', {
        gpu: report.gpuName,
        backend: report.activeComputeBackend.toUpperCase(),
        threads,
      });
    }
    if (!report.llamaSupportsGpu) {
      return t('desktopAi.gpuOpt.cpuOnlyBinary', {
        gpu: report.gpuName,
        threads,
      });
    }
    return t('desktopAi.gpuOpt.vramHybrid', {
      gpu: report.gpuName,
      threads,
    });
  };

  const handleDownloadQwen3bStandalone = async () => {
    if (qwenBusyAction) return;
    setQwenBusyAction('download');
    try {
      const finalSt = await installAndVerifyQwen3bGguf({
        includeEngine: true,
        onProgress: (st) => setQwenStatus(st),
      });
      setQwenStatus(finalSt);
      await onRefreshRuntime(true);
      if (isStandaloneQwen3bReady(finalSt)) {
        onChangeLocalModel(finalSt.alias);
        onChangeAiProvider('local_openai');
        onStatusMessage(t('desktopAi.qwenInstalledMsg'));
      }
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setQwenBusyAction(null);
    }
  };

  const handleVerifyQwen3b = async () => {
    if (qwenBusyAction) return;
    setQwenBusyAction('verify');
    try {
      const st = await verifyQwen3bWeights();
      setQwenStatus(st);
      if (st.verification?.valid) {
        onStatusMessage(
          t('desktopAi.qwenVerifyOk', {
            ver: st.verification.version ?? '?',
            tensors: st.verification.tensorCount ?? '?',
            fp: st.verification.fingerprint || '-',
          })
        );
      } else {
        onStatusMessage(
          localizeServerMessage(st.verification?.reason, locale) || t('desktopAi.qwenVerifyFail')
        );
      }
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setQwenBusyAction(null);
    }
  };

  const handleStartQwen3b = async () => {
    if (qwenBusyAction) return;
    setQwenBusyAction('start');
    try {
      const started = await startStandaloneQwen3b();
      const nextSt = await getQwen3bManagementStatus();
      setQwenStatus(nextSt);
      onChangeLocalModel(started.model);
      onChangeAiProvider('local_openai');
      await onRefreshRuntime(true);
      onStatusMessage(
        t('desktopAi.qwenStartedMsg', { model: started.model, endpoint: started.endpoint })
      );
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setQwenBusyAction(null);
    }
  };

  const handleDeleteQwen3b = async () => {
    if (qwenBusyAction) return;
    setQwenBusyAction('delete');
    try {
      const st = await deleteQwen3bWeights();
      setQwenStatus(st);
      await onRefreshRuntime(true);
      onStatusMessage(t('desktopAi.qwenDeletedMsg'));
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setQwenBusyAction(null);
    }
  };

  const handleOptimizeGpu = async () => {
    if (optimizingGpu) return;
    setOptimizingGpu(true);
    try {
      const report = await optimizeDesktopHardware({
        allowBinaryUpgrade: true,
        tierId: selectedTierId,
      });
      setGpuOptReport(report);
      await onRefreshRuntime(true);
      onStatusMessage(localizeGpuOptNotice(report));
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setOptimizingGpu(false);
    }
  };

  const handleSelectRamCap = async (nextCap: RamCapPercent) => {
    setRamCapPct(nextCap);
    setSavingPolicy(true);
    try {
      if (isAndroid) {
        saveAndroidLocalPrefs({
          ramCapPct: nextCap,
          selectedTierId,
          localModel,
          localEndpoint,
        });
      } else {
        await updateDesktopAiPolicy({
          ramCapPct: nextCap,
          selectedTierId,
          localModel,
        });
      }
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
    const slug = tierSlug(tier.id);
    const localizedTierName = t(`tier.${slug}.name`);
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
        onChangeAiProvider(isAndroid ? 'local_ollama' : 'local_auto');
      }
    }

    setSavingPolicy(true);
    try {
      if (isAndroid) {
        saveAndroidLocalPrefs({
          ramCapPct,
          selectedTierId: tier.id,
          localModel: resolvedModel,
          localEndpoint,
        });
      } else {
        await updateDesktopAiPolicy({
          ramCapPct,
          selectedTierId: tier.id,
          localModel: resolvedModel,
        });
      }
      await onRefreshRuntime(true);
      onStatusMessage(
        t('desktopAi.tierChangedMsg', { name: localizedTierName, model: resolvedModel })
      );
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPolicy(false);
    }
  };

  const verdictCopy = (() => {
    if (!verdict || !hw) return { headline: verdict?.headline || '', summary: verdict?.summary || '' };
    if (verdict.level === 'cloud_recommended' && hw.totalRamGb < 7) {
      return {
        headline: t('desktopAi.verdictHeadline.lowRam', { ram: hw.totalRamGb }),
        summary: t('desktopAi.verdictSummary.lowRam'),
      };
    }
    if (budget?.preFlightBlocked || (ramCapPct < 100 && hw.ramUsagePct >= ramCapPct)) {
      return {
        headline: t('desktopAi.verdictHeadline.ramCapReached', {
          pct: hw.ramUsagePct,
          cap: ramCapPct,
        }),
        summary: t('desktopAi.verdictSummary.ramCapReached'),
      };
    }
    if (verdict.recommendedTierId === 'tier_pro_14b') {
      return {
        headline: t('desktopAi.verdictHeadline.proReady', {
          ram: hw.totalRamGb,
          vram: hw.vramGb,
        }),
        summary: t('desktopAi.verdictSummary.proReady', { cap: ramCapPct }),
      };
    }
    if (verdict.recommendedTierId === 'tier_optimal_16g_4g') {
      return {
        headline: t('desktopAi.verdictHeadline.balancedReady', {
          ram: hw.totalRamGb,
          vram: hw.vramGb,
        }),
        summary: t('desktopAi.verdictSummary.balancedReady', { cap: ramCapPct }),
      };
    }
    if (verdict.recommendedTierId === 'tier_compact_3b') {
      return {
        headline: t('desktopAi.verdictHeadline.compactReady', {
          ram: hw.totalRamGb,
          vram: hw.vramGb,
        }),
        summary: t('desktopAi.verdictSummary.compactReady', { cap: ramCapPct }),
      };
    }
    return {
      headline: t('desktopAi.verdictHeadline.headroomTight'),
      summary: t('desktopAi.verdictSummary.headroomTight'),
    };
  })();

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
              {t('desktopAi.scannerSub', { cap: ramCapPct })}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {verdict && (
            <span
              className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold whitespace-nowrap ${verdictTone}`}
            >
              {verdict.level === 'local_llm_optimal'
                ? t('desktopAi.verdictOptimal')
                : verdict.level === 'local_light_only'
                  ? t('desktopAi.verdictLight')
                  : t('desktopAi.verdictCloud')}
            </span>
          )}
          {!isAndroid && (
            <button
              type="button"
              disabled={optimizingGpu || checkingLocal}
              onClick={() => void handleOptimizeGpu()}
              className="px-2.5 py-1.5 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#c7ff55] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Zap className={`w-3 h-3 ${optimizingGpu ? 'animate-pulse' : ''}`} />
              {optimizingGpu ? t('desktopAi.optimizingGpu') : t('desktopAi.optimizeGpu')}
            </button>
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
            {t('desktopAi.scanSpecs')}
          </button>
        </div>
      </div>

      {/* Hardware Telemetry Strip */}
      {hw && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-2.5 space-y-1">
            <div className="flex items-center justify-between text-[10.5px] text-[#93a7cc]">
              <span className="inline-flex items-center gap-1">
                <Cpu className="w-3 h-3 text-[#c7ff55]" /> {t('desktopAi.cpuLabel')}
              </span>
              <span className="font-mono tabular-nums text-[#dce6f7]">
                {t('desktopAi.coreUnit', { count: hw.cpuCores })}
              </span>
            </div>
            <div className="text-[11.5px] font-semibold text-white truncate" title={hw.cpuModel}>
              {hw.cpuModel}
            </div>
          </div>

          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px] text-[#93a7cc]">
              <span className="inline-flex items-center gap-1">
                <MemoryStick className="w-3 h-3 text-[#c7ff55]" /> {t('desktopAi.ramLabel')}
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
                title={t('desktopAi.ramLimitTitle', { cap: ramCapPct })}
              />
            </div>
          </div>

          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-2.5 space-y-1">
            <div className="flex items-center justify-between text-[10.5px] text-[#93a7cc]">
              <span className="inline-flex items-center gap-1">
                <MonitorCheck className="w-3 h-3 text-[#c7ff55]" /> {t('desktopAi.gpuLabel')}
              </span>
              <span className="font-mono tabular-nums text-[#dce6f7] font-semibold">
                {hw.vramGb > 0 ? `${hw.vramGb} GB VRAM` : t('desktopAi.cpuIntegrated')}
                {budget?.preferredGpuBackend
                  ? ` · ${budget.preferredGpuBackend.toUpperCase()}`
                  : ''}
              </span>
            </div>
            <div
              className="text-[11.5px] font-semibold text-white truncate"
              title={`${hw.primaryGpuName} (${hw.primaryGpuArchitecture || 'cpu'})`}
            >
              {hw.primaryGpuName}
            </div>
          </div>

          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-2.5 space-y-1">
            <div className="flex items-center justify-between text-[10.5px] text-[#93a7cc]">
              <span className="inline-flex items-center gap-1">
                <HardDrive className="w-3 h-3 text-[#c7ff55]" /> {t('desktopAi.diskLabel')}
              </span>
              <span className="font-mono tabular-nums text-[#dce6f7] font-semibold">
                {t('desktopAi.diskFree', { gb: hw.freeDiskGb })}
              </span>
            </div>
            <div className="text-[11px] text-[#93a7cc] font-mono tabular-nums truncate">
              {t('desktopAi.safeHeadroom', { gb: budget?.safeHeadroomRamGb ?? hw.freeRamGb })}
            </div>
          </div>
        </div>
      )}

      {gpuOptReport && (
        <div
          className={`rounded-lg border p-3 space-y-1 text-xs ${
            gpuOptReport.status === 'gpu_optimized'
              ? 'border-emerald-700/60 bg-emerald-950/30 text-emerald-200'
              : 'border-amber-600/60 bg-amber-950/35 text-amber-100'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold">
              {gpuOptReport.status === 'gpu_optimized'
                ? t('desktopAi.gpuActiveBanner', {
                    backend: gpuOptReport.activeComputeBackend.toUpperCase(),
                    layers: gpuOptReport.recommendedNumGpu,
                  })
                : gpuOptReport.status === 'cpu_fallback_with_notice'
                  ? t('desktopAi.gpuFallbackBanner')
                  : t('desktopAi.cpuOnlyBanner')}
            </span>
            <span className="font-mono tabular-nums text-[11px] opacity-85">
              {gpuOptReport.platformArch} · {gpuOptReport.gpuArchitecture}
            </span>
          </div>
          <p className="text-[11px] leading-relaxed opacity-95">
            {localizeGpuOptNotice(gpuOptReport)}
          </p>
        </div>
      )}

      {/* RAM & Resource Limiter Control (80-100% Cap) + Dynamic Execution Budget */}
      <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-white">
            <Gauge className="w-3.5 h-3.5 text-[#ff6b00]" />
            {t('desktopAi.ramCapTitle')}
          </div>
          <p className="text-[11px] text-[#93a7cc]">
            {ramCapPct === 100
              ? t('desktopAi.ramCap100Desc')
              : t('desktopAi.ramCapSafeDesc')}{' '}
            <span className="font-mono tabular-nums text-[#dce6f7]">
              {t('desktopAi.ramCapMetrics', {
                threads: budget?.maxSafeThreads ?? 4,
                cores: hw?.cpuCores ?? 4,
                ctx: budget?.recommendedNumCtx ?? 3072,
                layers: budget?.recommendedNumGpu ?? 0,
                keep: budget?.keepAlive ?? '90s',
              })}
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
                  ? t('desktopAi.ramExceededTitle', {
                      pct: hw?.ramUsagePct ?? 0,
                      cap: ramCapPct,
                    })
                  : verdictCopy.headline}
              </div>
              <p className="text-[11px] text-amber-100/80 leading-relaxed">
                {verdictCopy.summary}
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
              {t('desktopAi.useBuiltinLight')}
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeAiProvider('gemini');
                onOpenApiKeyMenu?.();
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#ff6b00] hover:bg-[#ff8224] text-[11px] font-bold text-[#070e20] cursor-pointer whitespace-nowrap"
            >
              {t('desktopAi.setupCloudKey')}
            </button>
          </div>
        </div>
      )}

      {/* Multi-Option Local AI Tier Selector */}
      {tiers.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[#93a7cc]">
              {t('desktopAi.tierListHeading')}
            </span>
            <button
              type="button"
              onClick={() => setTierModalOpen(true)}
              className="px-2.5 py-1 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#c7ff55] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3 h-3" />
              {t('desktopAi.openTierModal')}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {tiers.map((tier) => {
              const isSelected = selectedTierId === tier.id && aiProvider !== 'gemini';
              const slug = tierSlug(tier.id);
              const compatBadge =
                tier.compatibility === 'optimal'
                  ? slug === 'instant'
                    ? t('tier.compat.optimalFull')
                    : slug === 'compact'
                      ? t('tier.compat.optimalCompact')
                      : slug === 'pro'
                        ? t('tier.compat.optimalPro')
                        : t('tier.compat.optimalBalanced')
                  : tier.compatibility === 'limited'
                    ? hw && hw.vramGb < tier.recommendedVramGb
                      ? t('tier.compat.limitedCpu')
                      : t('tier.compat.limitedCap')
                    : hw && hw.totalRamGb < tier.minTotalRamGb
                      ? t('tier.compat.heavyRam')
                      : t('tier.compat.heavyOverCap', { cap: ramCapPct });
              const tierReasonText =
                tier.compatibility === 'optimal'
                  ? t(`tier.${slug}.reason`)
                  : tier.compatibility === 'limited'
                    ? t('tier.sim.balancedLim', {
                        headroom: budget?.safeHeadroomRamGb ?? hw?.freeRamGb ?? 0,
                        vram: hw?.vramGb ?? 0,
                      })
                    : slug === 'pro'
                      ? t('tier.sim.proHeavy')
                      : t('tier.sim.tooHeavyRam', {
                          min: tier.minTotalRamGb,
                          sim: hw?.totalRamGb ?? 0,
                        });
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
                    <span className="text-xs font-bold text-white truncate">
                      {isAndroid ? tier.name : t(`tier.${slug}.name`)}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${badgeClass}`}
                    >
                      {compatBadge}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#93a7cc] leading-snug">
                    {isAndroid ? tier.summary : t(`tier.${slug}.summary`)}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5 text-[10.5px] font-mono tabular-nums text-[#dce6f7]">
                    <span>
                      {t('desktopAi.minSpecs', {
                        ram: tier.minTotalRamGb,
                        vram: tier.recommendedVramGb,
                      })}
                    </span>
                    <span className="text-[#c7ff55]">
                      {tier.installedMatch
                        ? t('desktopAi.installedTag', { model: tier.installedMatch })
                        : tier.recommendedModel}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-[#93a7cc]">{tierReasonText}</div>
                  {tier.addonProfile && (
                    <div className="text-[10px] font-mono text-[#ff8224] truncate pt-0.5">
                      {t('desktopAi.addonPrefix', { summary: t(`tier.${slug}.addonSummary`) })}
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
              ? t('desktopAi.llmStandaloneReady', {
                  model: localStatus.openaiLocal.models[0] || t('desktopAi.readyWord'),
                })
              : t('ai.statusOpenAiReady')
            : t('ai.statusOpenAiOff')}
        </span>
        {!isAndroid && (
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
        )}
        {!isAndroid && localStatus?.binaries && (
          <>
            <span
              className={`px-2 py-0.5 rounded border ${
                localStatus.binaries.ffmpeg.available
                  ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
                  : 'border-[#2a4173] bg-[#070e20] text-[#93a7cc]'
              }`}
            >
              {localStatus.binaries.ffmpeg.available
                ? `FFmpeg${localStatus.binaries.ffmpeg.optimized ? t('desktopAi.optimizedTag') : ''}`
                : t('desktopAi.ffmpegBrowser')}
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
                : t('desktopAi.whisperOpt')}
            </span>
          </>
        )}
        {localStatus?.localTts && (
          <span className="px-2 py-0.5 rounded border border-emerald-700/60 bg-emerald-950/40 text-emerald-300">
            {t('ai.statusSpeechReady', { engine: localStatus.localTts.osEngineName })}
          </span>
        )}
      </div>

      {/* Direct Standalone Qwen2.5:3B GGUF Manager (Desktop Only) */}
      {!isAndroid && qwenStatus && (
        <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="text-xs font-bold text-white truncate">
                {t('desktopAi.qwenTitle')}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#93a7cc] truncate">
                {qwenStatus.fileName} · {t('utils.qwenSizeLabel')}
                {qwenStatus.modelInstalled
                  ? ` · ${(qwenStatus.modelSizeBytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
                  : ''}
                {qwenStatus.verification?.valid
                  ? ` · ${t('desktopAi.qwenVerified', { ver: qwenStatus.verification.version ?? '?' })}`
                  : ''}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {qwenStatus.downloadJob.stage === 'downloading_engine' ||
              qwenStatus.downloadJob.stage === 'downloading_model' ||
              qwenStatus.downloadJob.stage === 'verifying' ? (
                <button
                  type="button"
                  onClick={() => void cancelQwen3bDirectDownload().then(setQwenStatus)}
                  className="px-2.5 py-1.5 rounded-md bg-red-950/50 hover:bg-red-900/60 border border-red-700/60 text-[11px] font-bold text-red-200 cursor-pointer whitespace-nowrap"
                >
                  {t('desktopAi.qwenCancel')}
                </button>
              ) : (
                <>
                  {!isStandaloneQwen3bReady(qwenStatus) && (
                    <button
                      type="button"
                      disabled={Boolean(qwenBusyAction)}
                      onClick={() => void handleDownloadQwen3bStandalone()}
                      className="px-2.5 py-1.5 rounded-md bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-50 text-[11px] font-bold text-[#070e20] cursor-pointer whitespace-nowrap"
                    >
                      {qwenBusyAction === 'download'
                        ? t('desktopAi.qwenDownloading')
                        : t('desktopAi.qwenDownloadBtn')}
                    </button>
                  )}
                  {qwenStatus.modelInstalled && (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(qwenBusyAction)}
                        onClick={() => void handleVerifyQwen3b()}
                        className="px-2.5 py-1.5 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {qwenBusyAction === 'verify'
                          ? t('desktopAi.qwenVerifying')
                          : t('desktopAi.qwenVerifyBtn')}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(qwenBusyAction)}
                        onClick={() => void handleStartQwen3b()}
                        className="px-2.5 py-1.5 rounded-md bg-[#c7ff55] hover:bg-[#d6ff7d] disabled:opacity-50 text-[11px] font-bold text-[#070e20] cursor-pointer whitespace-nowrap"
                      >
                        {qwenStatus.running
                          ? t('desktopAi.qwenRunning')
                          : qwenBusyAction === 'start'
                            ? t('desktopAi.qwenStarting')
                            : t('desktopAi.qwenStartBtn')}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(qwenBusyAction)}
                        onClick={() => void handleDeleteQwen3b()}
                        className="px-2.5 py-1.5 rounded-md bg-[#101d3d] hover:bg-red-950/50 border border-[#2a4173] text-[11px] font-semibold text-[#93a7cc] hover:text-red-200 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {t('desktopAi.qwenDeleteBtn')}
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          {(qwenStatus.downloadJob.stage === 'downloading_engine' ||
            qwenStatus.downloadJob.stage === 'downloading_model' ||
            qwenStatus.downloadJob.stage === 'verifying') && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#dce6f7]">
                <span>
                  {qwenStatus.downloadJob.stage === 'downloading_engine'
                    ? t('desktopAi.qwenStageEngine')
                    : qwenStatus.downloadJob.stage === 'verifying'
                      ? t('desktopAi.qwenStageVerify')
                      : t('desktopAi.qwenStageModel')}
                </span>
                <span className="text-[#c7ff55]">
                  {qwenStatus.downloadJob.pct}%
                  {qwenStatus.downloadJob.speedText ? ` · ${qwenStatus.downloadJob.speedText}` : ''}
                </span>
              </div>
              <div className="h-1.5 bg-[#16264d] rounded-sm overflow-hidden">
                <div
                  className="h-full bg-[#ff6b00] transition-all duration-150"
                  style={{ width: `${Math.max(2, Math.min(100, qwenStatus.downloadJob.pct))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Unified Tier-Scaled Desktop Addons Installer (Desktop Only) */}
      {!isAndroid && (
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
      )}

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
            {!isAndroid && <option value="local_openai">{t('ai.engineLocalOpenAi')}</option>}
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
            {!isAndroid && <option value="local_voicestudio">{t('ai.voiceLocalVoiceStudio')}</option>}
            {!isAndroid && <option value="local_tts">{t('ai.voiceLocalTts')}</option>}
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
                ? t('desktopAi.keyBarActive', {
                    provider: cloudConfig.provider.toUpperCase(),
                    masked: cloudConfig.maskedKey,
                  })
                : t('desktopAi.keyBarLocal')}
            </div>
            <div className="text-[11px] text-[#93a7cc] truncate">
              {cloudConfig?.vaultConfigured
                ? t('desktopAi.keyBarDescActive')
                : t('desktopAi.keyBarDescLocal')}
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
            {t('desktopAi.openApiKeyMenu')}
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
