import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Clapperboard,
  Cpu,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Scissors,
  ShieldCheck,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import { getProviderPreset, useByokAiConfig } from '../utils/byokStore';
import {
  DESKTOP_CLOUD_UPDATED_EVENT,
  detectLocalAiRuntime,
  fetchDesktopCloudConfig,
  isDesktopRuntime,
  resetDesktopTokenLedger,
  type DesktopCloudConfigSummary,
  type LocalAiRuntimeReport,
} from '../utils/localAiEngine';
import { isAndroidLocalRuntime } from '../utils/androidLocalAi';
import { AiApiKeyBox } from './AiApiKeyBox';
import { DesktopAddonsCard } from './DesktopAddonsCard';

interface ApiKeysViewProps {
  onStatusMessage: (msg: string) => void;
  onOpenAiVideo: () => void;
  onOpenStudio: () => void;
}

function formatInt(n: number, bcp47: string): string {
  return Math.max(0, Math.round(n)).toLocaleString(bcp47);
}

export function ApiKeysView({
  onStatusMessage,
  onOpenAiVideo,
  onOpenStudio,
}: ApiKeysViewProps) {
  const { t, bcp47 } = useTranslation();
  const isDesktop = isDesktopRuntime();
  const isAndroid = !isDesktop && isAndroidLocalRuntime();
  const hasLocalAi = isDesktop || isAndroid;
  const byokConfig = useByokAiConfig();
  const [localStatus, setLocalStatus] = useState<LocalAiRuntimeReport | null>(null);
  const [cloudConfig, setCloudConfig] = useState<DesktopCloudConfigSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [resettingTokens, setResettingTokens] = useState(false);

  const loadDesktopData = useCallback(
    async (forceRefresh = false) => {
      if (!hasLocalAi) return;
      setRefreshing(true);
      try {
        const [rt, cfg] = await Promise.all([
          detectLocalAiRuntime({ forceRefresh }),
          isDesktop ? fetchDesktopCloudConfig() : Promise.resolve(null),
        ]);
        setLocalStatus(rt);
        if (cfg) setCloudConfig(cfg);
      } catch {
        // Non-fatal
      } finally {
        setRefreshing(false);
      }
    },
    [hasLocalAi, isDesktop]
  );

  useEffect(() => {
    void loadDesktopData(false);
  }, [loadDesktopData]);

  useEffect(() => {
    if (!isDesktop) return;
    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<DesktopCloudConfigSummary>).detail;
      if (detail) setCloudConfig(detail);
    };
    window.addEventListener(DESKTOP_CLOUD_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(DESKTOP_CLOUD_UPDATED_EVENT, onUpdated);
  }, [isDesktop]);

  const hasActiveUserKey = isDesktop
    ? Boolean(
        cloudConfig?.vaultConfigured ||
          (byokConfig.hasUserKey && byokConfig.prefs.provider !== 'server_default')
      )
    : byokConfig.hasUserKey && byokConfig.prefs.provider !== 'server_default';

  const activeProviderId =
    byokConfig.hasUserKey && byokConfig.prefs.provider !== 'server_default'
      ? byokConfig.prefs.provider
      : isDesktop && cloudConfig?.vaultConfigured
        ? cloudConfig.provider
        : 'server_default';
  const activePreset = getProviderPreset(activeProviderId);
  const activePresetLabel = t(`byok.preset.${activePreset.id}.label` as TranslationKey);
  const activePresetShortLabel = t(`byok.preset.${activePreset.id}.shortLabel` as TranslationKey);

  const ledger = cloudConfig?.tokenLedger;

  const optimalLocalSummary = (() => {
    if (!localStatus) return t('apikeys.localModelFallback');
    const scriptLabel =
      localStatus.recommendedScriptEngine === 'local_openai' && localStatus.openaiLocal.models[0]
        ? `${t('ai.localStandaloneLabel')} (${localStatus.openaiLocal.models[0]})`
        : localStatus.recommendedScriptEngine === 'local_ollama' && localStatus.ollama.models[0]
          ? `Ollama (${localStatus.ollama.models[0]})`
          : localStatus.recommendedScriptEngine === 'local_openai'
            ? t('ai.engineLocalOpenAi')
            : t('apikeys.builtinLocal');
    const voiceLabel =
      localStatus.recommendedVoiceEngine === 'local_voicestudio'
        ? t('apikeys.voiceStudioLocal')
        : localStatus.localTts.osSpeechAvailable
          ? t('apikeys.osSpeechLocal')
          : t('apikeys.cadenceNarrator');
    return `${scriptLabel} + ${voiceLabel}`;
  })();

  const handleResetTokens = async () => {
    setResettingTokens(true);
    try {
      const updated = await resetDesktopTokenLedger();
      setCloudConfig(updated);
      onStatusMessage(t('apikeys.tokenResetOk'));
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : t('apikeys.tokenResetFail'));
    } finally {
      setResettingTokens(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      {/* Page Title & Quick Navigation */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#ff6b00]" />
            {t('apikeys.title')}
          </h1>
          <p className="text-xs text-[#93a7cc] mt-1">
            {isDesktop ? t('apikeys.subtitleDesktop') : t('apikeys.subtitleWeb')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasLocalAi && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadDesktopData(true)}
              className="min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              {t('apikeys.refreshStatus')}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenStudio}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5 text-[#c7ff55]" />
            {t('apikeys.studioClip')}
          </button>
          <button
            type="button"
            onClick={onOpenAiVideo}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Clapperboard className="w-3.5 h-3.5" />
            {t('apikeys.videoAi')}
          </button>
        </div>
      </div>

      {/* Live Automatic Routing Status Banner */}
      <section className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {hasActiveUserKey ? (
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            ) : (
              <Cpu className="w-5 h-5 text-[#c7ff55] shrink-0" />
            )}
            <div>
              <div className="text-sm font-bold text-white">
                {hasActiveUserKey
                  ? t('apikeys.modeActiveKey', { label: activePresetLabel })
                  : hasLocalAi
                    ? t('apikeys.modeActiveLocal')
                    : t('apikeys.modeActiveServer')}
              </div>
              <div className="text-xs text-[#93a7cc] mt-0.5">
                {hasActiveUserKey
                  ? t('apikeys.descActiveKey', {
                      stt: activePreset.capabilities.transcribe ? `, ${t('byok.capTranscribe')}` : '',
                      tts: activePreset.capabilities.tts ? `, ${t('byok.capTts')}` : '',
                      provider: activePresetShortLabel,
                    })
                  : hasLocalAi
                    ? t('apikeys.descActiveLocal', { summary: optimalLocalSummary })
                    : t('apikeys.descActiveServer')}
              </div>
            </div>
          </div>

          <div
            className={`text-xs font-semibold whitespace-nowrap ${
              hasActiveUserKey ? 'text-emerald-300' : 'text-[#c7ff55]'
            }`}
          >
            {hasActiveUserKey
              ? t('apikeys.badgeActiveKey', { provider: activePresetShortLabel })
              : hasLocalAi
                ? t('apikeys.badgeLocalOptimal')
                : t('apikeys.badgeNotSet')}
          </div>
        </div>

        {/* Clean Unboxed Routing Matrix */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-[#1e3159]">
          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-[#93a7cc]">{t('apikeys.matrixScript')}</div>
            <div className="text-xs font-bold text-white truncate">
              {hasActiveUserKey
                ? activePresetShortLabel
                : hasLocalAi
                  ? localStatus?.openaiLocal.available && localStatus.openaiLocal.models[0]
                    ? `${t('ai.localStandaloneLabel')} (${localStatus.openaiLocal.models[0]})`
                    : localStatus?.ollama.available && localStatus.ollama.models.length > 0
                      ? `Ollama (${localStatus.ollama.models[0]})`
                      : localStatus?.openaiLocal.available
                        ? t('ai.engineLocalOpenAi')
                        : t('apikeys.builtinLocal')
                  : t('apikeys.defaultServer')}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-[#93a7cc]">{t('apikeys.matrixImage')}</div>
            <div className="text-xs font-bold text-white truncate">
              {hasActiveUserKey
                ? activeProviderId === 'openai' || activeProviderId === 'xai'
                  ? t('apikeys.rasterSuffix', { provider: activePresetShortLabel })
                  : t('apikeys.vectorArtSuffix', { provider: activePresetShortLabel })
                : t('apikeys.localArtSd')}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-[#93a7cc]">{t('apikeys.matrixTts')}</div>
            <div className="text-xs font-bold text-white truncate">
              {hasActiveUserKey && activePreset.capabilities.tts
                ? `${activePresetShortLabel} Cloud TTS`
                : hasLocalAi
                  ? localStatus?.localTts.voiceStudioAvailable
                    ? t('apikeys.voiceStudioLocal')
                    : localStatus?.localTts.osSpeechAvailable
                      ? t('apikeys.osSpeechLocal')
                      : t('apikeys.cadenceNarrator')
                  : t('apikeys.needTtsProvider')}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-[11px] font-medium text-[#93a7cc]">{t('apikeys.matrixStt')}</div>
            <div className="text-xs font-bold text-white truncate">
              {hasActiveUserKey && activePreset.capabilities.transcribe
                ? `${activePresetShortLabel} STT`
                : isDesktop
                  ? localStatus?.binaries.whisper.available
                    ? `Whisper (${localStatus.binaries.whisper.binaryName || 'CLI'})`
                    : t('apikeys.whisperOrSrt')
                  : t('apikeys.needSttProvider')}
            </div>
          </div>
        </div>
      </section>

      {/* Unified Desktop Addons Installer (1-Click Bundle for Desktop Mode) */}
      {isDesktop && (
        <DesktopAddonsCard
          compact
          onInstalled={() => void loadDesktopData(true)}
          onStatusMessage={onStatusMessage}
        />
      )}

      {/* Main Multi-Provider API Key Input Box */}
      <AiApiKeyBox
        defaultOpen
        title={isDesktop ? t('apikeys.boxTitleDesktop') : t('apikeys.boxTitleWeb')}
        subtitle={isDesktop ? t('apikeys.boxSubDesktop') : t('apikeys.boxSubWeb')}
        onStatusMessage={onStatusMessage}
        onDesktopCloudUpdated={(updated) => {
          setCloudConfig(updated);
          void loadDesktopData(true);
        }}
      />

      {/* Desktop Token Monitor */}
      {isDesktop && (
        <section className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#c7ff55]" />
              <h2 className="text-sm font-bold text-white">{t('apikeys.tokenTitle')}</h2>
            </div>
            <button
              type="button"
              disabled={resettingTokens}
              onClick={() => void handleResetTokens()}
              className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('apikeys.tokenResetBtn')}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#1e3159] font-mono tabular-nums text-xs">
            <div className="space-y-1">
              <div className="text-[11px] font-sans font-semibold text-[#93a7cc]">
                {t('apikeys.tokenSession')}
              </div>
              <div className="text-base font-bold text-white">
                {t('apikeys.tokenCount', { count: formatInt(ledger?.session.totalTokens ?? 0, bcp47) })}
              </div>
              <div className="text-[11px] text-[#93a7cc]">
                {t('apikeys.tokenReqCount', {
                  inTok: formatInt(ledger?.session.promptTokens ?? 0, bcp47),
                  outTok: formatInt(ledger?.session.outputTokens ?? 0, bcp47),
                  reqs: ledger?.session.requests ?? 0,
                })}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-[11px] font-sans font-semibold text-[#93a7cc]">
                {t('apikeys.tokenLifetime')}
              </div>
              <div className="text-base font-bold text-[#c7ff55]">
                {t('apikeys.tokenCount', { count: formatInt(ledger?.lifetime.totalTokens ?? 0, bcp47) })}
              </div>
              <div className="text-[11px] text-[#93a7cc]">
                {t('apikeys.tokenReqCount', {
                  inTok: formatInt(ledger?.lifetime.promptTokens ?? 0, bcp47),
                  outTok: formatInt(ledger?.lifetime.outputTokens ?? 0, bcp47),
                  reqs: ledger?.lifetime.requests ?? 0,
                })}
              </div>
            </div>
          </div>

          {ledger && ledger.recent.length > 0 ? (
            <div className="pt-3 border-t border-[#1e3159] space-y-1.5">
              <div className="text-[11px] font-semibold text-[#93a7cc]">
                {t('apikeys.tokenRecent')}
              </div>
              {ledger.recent.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#dce6f7] border-b border-[#142347] pb-1 last:border-0 last:pb-0"
                >
                  <span className="truncate">
                    {item.feature} · {item.model}
                  </span>
                  <span className="shrink-0 text-[#c7ff55] font-semibold">
                    {t('apikeys.tokenTokShort', { count: formatInt(item.totalTokens, bcp47) })}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-[#93a7cc]">{t('apikeys.tokenEmpty')}</div>
          )}
        </section>
      )}
    </div>
  );
}
