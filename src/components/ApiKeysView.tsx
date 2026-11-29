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
import { AiApiKeyBox } from './AiApiKeyBox';
import { DesktopAddonsCard } from './DesktopAddonsCard';

interface ApiKeysViewProps {
  onStatusMessage: (msg: string) => void;
  onOpenAiVideo: () => void;
  onOpenStudio: () => void;
}

function formatInt(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString('id-ID');
}

export function ApiKeysView({
  onStatusMessage,
  onOpenAiVideo,
  onOpenStudio,
}: ApiKeysViewProps) {
  const isDesktop = isDesktopRuntime();
  const byokConfig = useByokAiConfig();
  const [localStatus, setLocalStatus] = useState<LocalAiRuntimeReport | null>(null);
  const [cloudConfig, setCloudConfig] = useState<DesktopCloudConfigSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [resettingTokens, setResettingTokens] = useState(false);

  const loadDesktopData = useCallback(
    async (forceRefresh = false) => {
      if (!isDesktop) return;
      setRefreshing(true);
      try {
        const [rt, cfg] = await Promise.all([
          detectLocalAiRuntime({ forceRefresh }),
          fetchDesktopCloudConfig(),
        ]);
        setLocalStatus(rt);
        setCloudConfig(cfg);
      } catch {
        // Non-fatal
      } finally {
        setRefreshing(false);
      }
    },
    [isDesktop]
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

  const ledger = cloudConfig?.tokenLedger;

  const optimalLocalSummary = (() => {
    if (!localStatus) return 'Ollama / LM Studio / Built-in AI + VoiceStudio / OS Speech';
    const scriptLabel =
      localStatus.recommendedScriptEngine === 'local_ollama' && localStatus.ollama.models[0]
        ? `Ollama (${localStatus.ollama.models[0]})`
        : localStatus.recommendedScriptEngine === 'local_openai'
          ? 'LM Studio / OpenAI Lokal'
          : 'Built-in Story AI Desktop';
    const voiceLabel =
      localStatus.recommendedVoiceEngine === 'local_voicestudio'
        ? 'VoiceStudio Lokal'
        : localStatus.localTts.osSpeechAvailable
          ? 'OS Speech Lokal'
          : 'Cadence Narator Lokal';
    return `${scriptLabel} + ${voiceLabel}`;
  })();

  const handleResetTokens = async () => {
    setResettingTokens(true);
    try {
      const updated = await resetDesktopTokenLedger();
      setCloudConfig(updated);
      onStatusMessage('Monitor token AI Cloud berhasil direset.');
    } catch (err) {
      onStatusMessage(err instanceof Error ? err.message : 'Gagal mereset token.');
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
            Kunci API AI &amp; Mode Eksekusi
          </h1>
          <p className="text-xs text-[#93a7cc] mt-1">
            {isDesktop
              ? 'Tanpa API Key, Desktop otomatis memakai AI Lokal Optimal (offline, 0 token). Jika Anda mengisi API Key, pemrosesan langsung memakai platform API Key pilihan Anda.'
              : 'Isi API Key pribadi untuk memilih platform AI pilihan Anda (Gemini, OpenAI, Claude, OpenRouter, Groq, DeepSeek, xAI, atau Custom).'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDesktop && (
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadDesktopData(true)}
              className="min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Segarkan Status
            </button>
          )}
          <button
            type="button"
            onClick={onOpenAiVideo}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Clapperboard className="w-3.5 h-3.5" />
            Buka Video AI
          </button>
          <button
            type="button"
            onClick={onOpenStudio}
            className="min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5 text-[#c7ff55]" />
            Buka Studio Klip
          </button>
        </div>
      </div>

      {/* Live Automatic Routing Status Banner */}
      <section className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 sm:p-5 space-y-3">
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
                  ? `Mode Aktif: Platform API Key (${activePreset.label})`
                  : isDesktop
                    ? 'Mode Aktif: AI Lokal Optimal (Tanpa API Key)'
                    : 'Mode Aktif: Default Server (Belum Ada Key Pribadi)'}
              </div>
              <div className="text-xs text-[#93a7cc] mt-0.5">
                {hasActiveUserKey
                  ? `Pemrosesan Naskah, Gambar Adegan, Sorotan Viral${activePreset.capabilities.transcribe ? ', Transkrip Audio' : ''}${activePreset.capabilities.tts ? ', dan Suara TTS' : ''} otomatis berjalan memakai kunci ${activePreset.shortLabel}.`
                  : isDesktop
                    ? `Mesin terpilih otomatis: ${optimalLocalSummary} · gratis 0 token & berjalan di perangkat Anda.`
                    : 'Masukkan API Key pribadi pada kotak di bawah untuk memproses dengan akun AI Anda sendiri.'}
              </div>
            </div>
          </div>

          <div
            className={`text-xs font-semibold whitespace-nowrap ${
              hasActiveUserKey ? 'text-emerald-300' : 'text-[#c7ff55]'
            }`}
          >
            {hasActiveUserKey
              ? `${activePreset.shortLabel} Aktif`
              : isDesktop
                ? 'Lokal Optimal · 0 Token'
                : 'Belum Diatur'}
          </div>
        </div>

        {/* Per-Feature Routing Matrix */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 space-y-1">
            <div className="text-[11px] font-semibold text-[#93a7cc]">Naskah Video &amp; Sorotan</div>
            <div className="text-xs font-bold text-white">
              {hasActiveUserKey
                ? activePreset.shortLabel
                : isDesktop
                  ? localStatus?.ollama.available && localStatus.ollama.models.length > 0
                    ? `Ollama (${localStatus.ollama.models[0]})`
                    : localStatus?.openaiLocal.available
                      ? 'LM Studio / Lokal'
                      : 'Built-in Local AI'
                  : 'Default Server'}
            </div>
          </div>

          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 space-y-1">
            <div className="text-[11px] font-semibold text-[#93a7cc]">Gambar Adegan AI</div>
            <div className="text-xs font-bold text-white">
              {hasActiveUserKey
                ? activeProviderId === 'openai' || activeProviderId === 'xai'
                  ? `${activePreset.shortLabel} Raster`
                  : `${activePreset.shortLabel} Vector + Studio Art`
                : 'Studio Art / SD Lokal'}
            </div>
          </div>

          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 space-y-1">
            <div className="text-[11px] font-semibold text-[#93a7cc]">Suara Narasi (TTS)</div>
            <div className="text-xs font-bold text-white">
              {hasActiveUserKey && activePreset.capabilities.tts
                ? `${activePreset.shortLabel} Cloud TTS`
                : isDesktop
                  ? localStatus?.localTts.voiceStudioAvailable
                    ? 'VoiceStudio Lokal'
                    : localStatus?.localTts.osSpeechAvailable
                      ? 'OS Speech Lokal'
                      : 'Cadence Narator'
                  : 'Butuh Gemini / OpenAI'}
            </div>
          </div>

          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 space-y-1">
            <div className="text-[11px] font-semibold text-[#93a7cc]">Transkrip Audio (STT)</div>
            <div className="text-xs font-bold text-white">
              {hasActiveUserKey && activePreset.capabilities.transcribe
                ? `${activePreset.shortLabel} STT`
                : isDesktop
                  ? localStatus?.binaries.whisper.available
                    ? `Whisper Lokal (${localStatus.binaries.whisper.binaryName || 'CLI'})`
                    : 'Whisper Lokal / Import SRT'
                  : 'Butuh Gemini / OpenAI / Groq'}
            </div>
          </div>
        </div>
      </section>

      {/* Unified Desktop Addons Installer (1-Click Bundle for Desktop Mode) */}
      {isDesktop && (
        <DesktopAddonsCard
          onInstalled={() => void loadDesktopData(true)}
          onStatusMessage={onStatusMessage}
        />
      )}

      {/* Main Multi-Provider API Key Input Box */}
      <AiApiKeyBox
        defaultOpen
        title={
          isDesktop
            ? 'Box API Key AI Desktop (Opsional · Terenkripsi OS Vault)'
            : 'Box API Key AI Pribadi (Multi-Provider)'
        }
        subtitle={
          isDesktop
            ? 'Isi API Key hanya jika Anda ingin memproses dengan platform Cloud pilihan Anda (Gemini, OpenAI, Claude, OpenRouter, Groq, DeepSeek, xAI, atau Custom). Hapus key kapan saja untuk kembali ke AI Lokal Optimal.'
            : 'Masukkan API Key platform AI pilihan Anda. Kunci di Web hanya disimpan di memori tab aktif dan dikirim via proxy HTTPS.'
        }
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
              <h2 className="text-sm font-bold text-white">
                Monitor Pemakaian Token API Key (Perangkat Ini)
              </h2>
            </div>
            <button
              type="button"
              disabled={resettingTokens}
              onClick={() => void handleResetTokens()}
              className="px-3 py-1.5 rounded-lg bg-[#070e20] hover:bg-[#16264d] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Hitungan
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono tabular-nums text-xs">
            <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 space-y-1">
              <div className="text-[11px] font-sans font-semibold text-[#93a7cc]">Sesi Aktif</div>
              <div className="text-base font-bold text-white">
                {formatInt(ledger?.session.totalTokens ?? 0)} token
              </div>
              <div className="text-[11px] text-[#93a7cc]">
                In {formatInt(ledger?.session.promptTokens ?? 0)} · Out{' '}
                {formatInt(ledger?.session.outputTokens ?? 0)} · {ledger?.session.requests ?? 0} permintaan
              </div>
            </div>
            <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 space-y-1">
              <div className="text-[11px] font-sans font-semibold text-[#93a7cc]">
                Akumulasi Perangkat
              </div>
              <div className="text-base font-bold text-[#c7ff55]">
                {formatInt(ledger?.lifetime.totalTokens ?? 0)} token
              </div>
              <div className="text-[11px] text-[#93a7cc]">
                In {formatInt(ledger?.lifetime.promptTokens ?? 0)} · Out{' '}
                {formatInt(ledger?.lifetime.outputTokens ?? 0)} · {ledger?.lifetime.requests ?? 0} permintaan
              </div>
            </div>
          </div>

          {ledger && ledger.recent.length > 0 ? (
            <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 space-y-1.5">
              <div className="text-[11px] font-semibold text-[#93a7cc]">Riwayat Terbaru</div>
              {ledger.recent.slice(0, 5).map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#dce6f7] border-b border-[#142347] pb-1 last:border-0 last:pb-0"
                >
                  <span className="truncate">
                    {item.feature} · {item.model}
                  </span>
                  <span className="shrink-0 text-[#c7ff55] font-semibold">
                    +{formatInt(item.totalTokens)} tok
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-[#93a7cc]">
              Belum ada pemakaian token API Cloud. Saat memakai AI Lokal Optimal, pemakaian tetap 0 token.
            </div>
          )}
        </section>
      )}
    </div>
  );
}
