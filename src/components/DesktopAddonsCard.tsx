import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  PackageCheck,
  RefreshCw,
  X,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import {
  clearLocalAiRuntimeCache,
  loadLocalBinaryPrefs,
  updateDesktopAiPolicy,
  type LocalAiTierId,
  type TierAddonProfile,
} from '../utils/localAiEngine';

export type DesktopAddonId =
  | 'ffmpeg'
  | 'ytdlp'
  | 'whisper_cli'
  | 'whisper_model'
  | 'ollama_model';

export interface DesktopAddonItemStatus {
  id: DesktopAddonId;
  name: string;
  description: string;
  sizeLabel: string;
  installed: boolean;
  supportedAutoInstall: boolean;
  commandOrPath?: string;
  version?: string;
  note?: string;
  tierBadge?: string;
  targetArtifact?: string;
}

export interface DesktopAddonsBundleJobState {
  stage: 'idle' | 'installing' | 'done' | 'error' | 'cancelled';
  tierId?: LocalAiTierId;
  overallPct: number;
  currentAddonId?: DesktopAddonId;
  currentAddonLabel?: string;
  currentPct: number;
  receivedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  speedText?: string;
  completedIds: DesktopAddonId[];
  failedItems: Array<{ id: DesktopAddonId; name: string; error: string }>;
  error?: string;
  updatedAt: number;
}

export interface DesktopAddonsReport {
  platform: string;
  serverless: boolean;
  binDir: string;
  activeTierId: LocalAiTierId;
  activeTierLabel: 'Instant' | 'Tiny' | 'Balanced' | 'Performance';
  activeTierName: string;
  tierAddonSummary: string;
  addonProfile: TierAddonProfile;
  installedWhisperModels: string[];
  ollamaAvailable: boolean;
  ollamaModels: string[];
  items: DesktopAddonItemStatus[];
  installedCount: number;
  totalCount: number;
  allReady: boolean;
  missingIds: DesktopAddonId[];
  job: DesktopAddonsBundleJobState;
}

interface DesktopAddonsCardProps {
  compact?: boolean;
  activeTierId?: LocalAiTierId;
  onSelectTier?: (tierId: LocalAiTierId) => Promise<void> | void;
  onInstalled?: () => void;
  onStatusMessage?: (msg: string) => void;
}

const TIER_KEY_MAP: Record<LocalAiTierId, 'instant' | 'compact' | 'optimal' | 'pro'> = {
  tier_instant_builtin: 'instant',
  tier_compact_3b: 'compact',
  tier_optimal_16g_4g: 'optimal',
  tier_pro_14b: 'pro',
};

const TIER_SWITCH_IDS: LocalAiTierId[] = [
  'tier_instant_builtin',
  'tier_compact_3b',
  'tier_optimal_16g_4g',
  'tier_pro_14b',
];

export function DesktopAddonsCard({
  compact = false,
  activeTierId,
  onSelectTier,
  onInstalled,
  onStatusMessage,
}: DesktopAddonsCardProps) {
  const { t } = useTranslation();
  const [report, setReport] = useState<DesktopAddonsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [switchingTier, setSwitchingTier] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<DesktopAddonId>>(
    () => new Set(['ffmpeg', 'ytdlp', 'whisper_cli', 'whisper_model', 'ollama_model'])
  );
  const [expandedDetails, setExpandedDetails] = useState(false);
  const [localError, setLocalError] = useState('');

  const getTierOptLabel = useCallback(
    (tierId: LocalAiTierId) => {
      const slug = TIER_KEY_MAP[tierId] || 'optimal';
      return t(`addons.opt.${slug}.label` as TranslationKey);
    },
    [t]
  );

  const getTierOptHint = useCallback(
    (tierId: LocalAiTierId) => {
      const slug = TIER_KEY_MAP[tierId] || 'optimal';
      return t(`addons.opt.${slug}.hint` as TranslationKey);
    },
    [t]
  );

  const localizeAddonItem = useCallback(
    (item: DesktopAddonItemStatus, rep: DesktopAddonsReport) => {
      const slug = TIER_KEY_MAP[rep.activeTierId] || 'optimal';
      const tierShort = t(`addons.opt.${slug}.label` as TranslationKey);
      const linkQuality = t(`tier.${slug}.linkQuality` as TranslationKey);

      let name = item.name;
      let description = item.description;
      let note = item.note;
      let sizeLabel = item.sizeLabel === 'Paket OS' ? t('addons.osPackageSize') : item.sizeLabel;

      if (item.id === 'ffmpeg') {
        name = t('addons.item.ffmpeg.name');
        description = t('addons.item.ffmpeg.desc', {
          preset: rep.addonProfile.ffmpegX264Preset,
          crf: rep.addonProfile.ffmpegCrf,
          audio: rep.addonProfile.ffmpegAudioBitrate,
        });
        if (note) note = t('addons.item.ffmpeg.osNote');
      } else if (item.id === 'ytdlp') {
        name = t('addons.item.ytdlp.name');
        description = t('addons.item.ytdlp.desc', { quality: linkQuality });
      } else if (item.id === 'whisper_cli') {
        name = t('addons.item.whisperCli.name');
        description = t('addons.item.whisperCli.desc', {
          beam: rep.addonProfile.whisperBeamSize,
        });
        if (note) note = t('addons.item.whisperCli.macNote');
      } else if (item.id === 'whisper_model') {
        name = t('addons.item.whisperModel.name', {
          tier: tierShort,
          file: rep.addonProfile.whisperModelFile,
        });
        description = t(`tier.${slug}.whisperDesc` as TranslationKey);
        if (!item.installed && rep.installedWhisperModels.length > 0 && note) {
          note = t('addons.item.whisperModel.altNote', {
            models: rep.installedWhisperModels.join(', '),
            file: rep.addonProfile.whisperModelFile,
            tier: tierShort,
          });
        }
      } else if (item.id === 'ollama_model') {
        if (!item.supportedAutoInstall || rep.activeTierId === 'tier_instant_builtin') {
          name = t('addons.item.llmBuiltin.name');
          description = t('addons.item.llmBuiltin.desc');
          sizeLabel = t('tier.instant.llmSize');
        } else {
          const ramNeededGb =
            slug === 'pro' ? 9.5 : slug === 'optimal' ? 5.0 : slug === 'compact' ? 2.6 : 0.2;
          name = t('addons.item.llmStandalone.name', {
            tier: tierShort,
            model: rep.addonProfile.llmAddonModel,
          });
          description = t('addons.item.llmStandalone.desc', {
            ram: ramNeededGb,
            tier: tierShort,
          });
          if (!item.installed && note) {
            note = t('addons.item.llmStandalone.note');
          }
        }
      }

      return { name, description, note, sizeLabel };
    },
    [t]
  );

  const fetchStatus = useCallback(
    async (forceRefresh = false, tierOverride?: LocalAiTierId) => {
      try {
        const prefs = loadLocalBinaryPrefs();
        const qs = new URLSearchParams();
        if (forceRefresh) qs.set('refresh', '1');
        if (prefs.ffmpegPath) qs.set('ffmpegPath', prefs.ffmpegPath);
        if (prefs.whisperPath) qs.set('whisperPath', prefs.whisperPath);
        const effTier = tierOverride || activeTierId;
        if (effTier) qs.set('tierId', effTier);
        const res = await fetch(`/api/desktop/addons/status?${qs.toString()}`, {
          cache: 'no-store',
        });
        if (!res.ok) return null;
        const data = (await res.json()) as DesktopAddonsReport;
        setReport(data);
        return data;
      } catch {
        return null;
      } finally {
        setLoading(false);
      }
    },
    [activeTierId]
  );

  useEffect(() => {
    void fetchStatus(false, activeTierId);
  }, [fetchStatus, activeTierId]);

  const jobStage = report?.job.stage || 'idle';

  useEffect(() => {
    if (jobStage !== 'installing') return;
    let active = true;
    const timer = window.setInterval(async () => {
      if (!active) return;
      const fresh = await fetchStatus(false);
      if (!active || !fresh) return;
      if (fresh.job.stage === 'done' || fresh.job.stage === 'error') {
        clearLocalAiRuntimeCache();
        onInstalled?.();
        if (fresh.job.stage === 'done' && !fresh.job.error) {
          onStatusMessage?.(
            t('addons.tierDoneMsg', { tier: getTierOptLabel(fresh.activeTierId) })
          );
        }
      }
    }, 650);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [fetchStatus, jobStage, onInstalled, onStatusMessage, t, getTierOptLabel]);

  const handleTierSwitch = async (nextTierId: LocalAiTierId) => {
    if (isInstalling || switchingTier) return;
    setSwitchingTier(true);
    setLocalError('');
    try {
      if (onSelectTier) {
        await onSelectTier(nextTierId);
      } else {
        await updateDesktopAiPolicy({ selectedTierId: nextTierId });
        onInstalled?.();
      }
      await fetchStatus(true, nextTierId);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : t('addons.tierChangeErr'));
    } finally {
      setSwitchingTier(false);
    }
  };

  const handleInstallAll = async () => {
    if (!report) return;
    setLocalError('');
    const targets = report.items
      .filter((i) => !i.installed && i.supportedAutoInstall && selectedIds.has(i.id))
      .map((i) => i.id);

    if (targets.length === 0) {
      await fetchStatus(true);
      return;
    }

    try {
      const res = await fetch('/api/desktop/addons/install-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          addons: targets,
          tierId: report.activeTierId,
        }),
      });
      const data = (await res.json()) as DesktopAddonsBundleJobState & { error?: string };
      if (!res.ok) {
        setLocalError(data.error || t('addons.startErr'));
        return;
      }
      setReport((prev) => (prev ? { ...prev, job: data } : prev));
      onStatusMessage?.(
        t('addons.installingMsg', {
          count: targets.length,
          tier: getTierOptLabel(report.activeTierId),
        })
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : t('addons.contactErr'));
    }
  };

  const handleCancel = async () => {
    try {
      const res = await fetch('/api/desktop/addons/cancel', { method: 'POST' });
      if (res.ok) {
        const job = (await res.json()) as DesktopAddonsBundleJobState;
        setReport((prev) => (prev ? { ...prev, job } : prev));
        onStatusMessage?.(t('addons.cancelledMsg'));
      }
    } catch {
      // ignore
    }
  };

  const toggleAddonSelection = (id: DesktopAddonId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  if (loading && !report) {
    return (
      <div className="bg-[#070e20] border border-[#2a4173] rounded-xl p-3.5 text-xs text-[#93a7cc]">
        {t('addons.checking')}
      </div>
    );
  }

  if (!report) return null;

  const isInstalling = report.job.stage === 'installing';
  const pendingInstallable = report.items.filter(
    (i) => !i.installed && i.supportedAutoInstall && selectedIds.has(i.id)
  );
  const missingAutoCount = report.items.filter((i) => !i.installed && i.supportedAutoInstall).length;
  const currentTierId = activeTierId || report.activeTierId;
  const activeTierSlug = TIER_KEY_MAP[report.activeTierId] || 'optimal';
  const activeTierDisplayLabel = getTierOptLabel(report.activeTierId);
  const currentInstallingItem = report.job.currentAddonId
    ? report.items.find((it) => it.id === report.job.currentAddonId)
    : undefined;
  const currentInstallingLabel = currentInstallingItem
    ? localizeAddonItem(currentInstallingItem, report).name
    : report.job.currentAddonLabel || t('addons.defaultBundleName');

  return (
    <section className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 sm:p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="space-y-0.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-white">
            <PackageCheck className="w-4 h-4 text-[#ff6b00] shrink-0" />
            <span>{t('addons.title')}</span>
            <span
              className={`font-mono tabular-nums text-[11px] font-bold ${
                report.allReady ? 'text-[#c7ff55]' : 'text-[#ff8224]'
              }`}
            >
              {t('addons.readyCount', { done: report.installedCount, total: report.totalCount })}
            </span>
          </div>
          <p className="text-[11.5px] text-[#93a7cc] truncate">
            {t('addons.activeTierLine')}{' '}
            <strong className="text-[#dce6f7]">{activeTierDisplayLabel}</strong> ·{' '}
            {t(`tier.${activeTierSlug}.addonSummary` as TranslationKey)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {compact && report.allReady && !isInstalling && (
            <button
              type="button"
              onClick={() => setExpandedDetails((v) => !v)}
              className="min-h-[44px] sm:min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11.5px] font-semibold text-[#dce6f7] inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>{expandedDetails ? t('addons.compactHide') : t('addons.compactShow')}</span>
              {expandedDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            disabled={isInstalling || switchingTier}
            onClick={() => void fetchStatus(true, currentTierId)}
            className="min-h-[44px] sm:min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11.5px] font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${switchingTier ? 'animate-spin' : ''}`} />
            <span>{t('addons.checkBtn')}</span>
          </button>

          {isInstalling ? (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg bg-red-950/60 hover:bg-red-900/70 border border-red-500/45 text-[11.5px] font-bold text-red-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>{t('addons.cancelBtn')}</span>
            </button>
          ) : missingAutoCount > 0 ? (
            <button
              type="button"
              disabled={pendingInstallable.length === 0 || switchingTier}
              onClick={() => void handleInstallAll()}
              className="min-h-[44px] sm:min-h-[34px] px-3.5 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-40 text-[#070e20] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {pendingInstallable.length === missingAutoCount && pendingInstallable.length > 1
                  ? t('addons.installBundleBtn', {
                      tier: activeTierDisplayLabel,
                      count: pendingInstallable.length,
                    })
                  : t('addons.installSomeBtn', { count: pendingInstallable.length })}
              </span>
            </button>
          ) : null}
        </div>
      </div>

      {(!compact || !report.allReady || isInstalling || expandedDetails) && (
        <div className="pt-3 border-t border-[#1e3159] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#dce6f7]">
              <Cpu className="w-3.5 h-3.5 text-[#c7ff55]" />
              <span>{t('addons.tierHardwareLabel')}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 w-full">
              {TIER_SWITCH_IDS.map((tierId) => {
                const active = currentTierId === tierId;
                return (
                  <button
                    key={tierId}
                    type="button"
                    disabled={isInstalling || switchingTier}
                    onClick={() => void handleTierSwitch(tierId)}
                    className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-[#16264d] border-[#ff6b00] text-white'
                        : 'bg-[#0c1733] border-[#1e3159] text-[#b8c7e3] hover:border-[#2a4173]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold">{getTierOptLabel(tierId)}</span>
                      {active && (
                        <span className="text-[10px] font-mono font-bold text-[#ff8224]">
                          {t('addons.activeBadge')}
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] font-mono text-[#93a7cc] truncate">
                      {getTierOptHint(tierId)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {report.items.map((item) => {
              const loc = localizeAddonItem(item, report);
              const isCurrent = isInstalling && report.job.currentAddonId === item.id;
              const selectable = !item.installed && item.supportedAutoInstall && !isInstalling;
              return (
                <div
                  key={item.id}
                  className={`rounded-lg border px-3 py-2 flex items-start gap-2.5 ${
                    item.installed
                      ? 'bg-[#0c1733] border-emerald-500/35'
                      : isCurrent
                        ? 'bg-[#0c1733] border-[#ff6b00]/70'
                        : 'bg-[#0c1733] border-[#1e3159]'
                  }`}
                >
                  {item.installed ? (
                    <CheckCircle2 className="w-4 h-4 text-[#c7ff55] shrink-0 mt-0.5" />
                  ) : selectable ? (
                    <input
                      type="checkbox"
                      aria-label={loc.name}
                      checked={selectedIds.has(item.id)}
                      onChange={() => toggleAddonSelection(item.id)}
                      className="mt-0.5 w-4 h-4 accent-[#ff6b00] cursor-pointer shrink-0"
                    />
                  ) : (
                    <Download className="w-4 h-4 text-[#8ca3cf] shrink-0 mt-0.5" />
                  )}

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">{loc.name}</span>
                      <span className="text-[10.5px] font-mono tabular-nums text-[#93a7cc] shrink-0">
                        {item.installed ? item.version || t('addons.readyTag') : loc.sizeLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#93a7cc] leading-snug">{loc.description}</p>
                    {!item.installed && loc.note && (
                      <div className="text-[10.5px] text-amber-300 leading-snug">{loc.note}</div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {isInstalling && (
        <div className="bg-[#0c1733] border border-[#ff6b00]/55 rounded-lg p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-white truncate">
              {t('addons.installingItem', { label: currentInstallingLabel })}
            </span>
            <span className="font-mono tabular-nums font-bold text-[#c7ff55] shrink-0">
              {Math.round(report.job.overallPct)}%
              {report.job.totalBytes > 0
                ? ` (${Math.round(report.job.receivedBytes / (1024 * 1024))} / ${Math.round(report.job.totalBytes / (1024 * 1024))} MB)`
                : ''}
              {report.job.speedText ? ` · ${report.job.speedText}` : ''}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-sm bg-[#16264d] overflow-hidden">
            <div
              className="h-full bg-[#ff6b00] transition-all duration-200"
              style={{ width: `${Math.max(4, Math.min(100, report.job.overallPct))}%` }}
            />
          </div>
        </div>
      )}

      {(localError || (report.job.stage === 'error' && report.job.error) || (report.job.stage === 'done' && report.job.error)) && (
        <div className="bg-red-950/35 border border-red-500/45 rounded-lg px-3 py-2 text-[11.5px] text-red-200 flex items-start gap-2">
          <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
          <span>{localError || report.job.error}</span>
        </div>
      )}

      {compact && report.allReady && !isInstalling && !expandedDetails && (
        <div className="text-[11px] font-mono text-[#c7ff55] flex flex-wrap items-center gap-3">
          {report.items.map((item) => {
            const loc = localizeAddonItem(item, report);
            return (
              <span key={item.id} className="inline-flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                {item.targetArtifact ? `${item.targetArtifact}` : loc.name.split(' (')[0]}
              </span>
            );
          })}
        </div>
      )}
    </section>
  );
}
