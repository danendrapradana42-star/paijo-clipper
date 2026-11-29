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

const TIER_SWITCH_OPTIONS: Array<{
  id: LocalAiTierId;
  label: string;
  hint: string;
}> = [
  { id: 'tier_instant_builtin', label: 'Instant', hint: 'Tiny + CPU' },
  { id: 'tier_compact_3b', label: 'Ringan', hint: 'Base + 3B' },
  { id: 'tier_optimal_16g_4g', label: 'Seimbang', hint: 'Small + 4B' },
  { id: 'tier_pro_14b', label: 'Performa', hint: 'Medium + 14B' },
];

export function DesktopAddonsCard({
  compact = false,
  activeTierId,
  onSelectTier,
  onInstalled,
  onStatusMessage,
}: DesktopAddonsCardProps) {
  const [report, setReport] = useState<DesktopAddonsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [switchingTier, setSwitchingTier] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<DesktopAddonId>>(
    () => new Set(['ffmpeg', 'ytdlp', 'whisper_cli', 'whisper_model', 'ollama_model'])
  );
  const [expandedDetails, setExpandedDetails] = useState(false);
  const [localError, setLocalError] = useState('');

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
            `Paket addon tier ${fresh.activeTierLabel} berhasil dipasang dan dioptimalkan.`
          );
        }
      }
    }, 650);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [fetchStatus, jobStage, onInstalled, onStatusMessage]);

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
      setLocalError(err instanceof Error ? err.message : 'Gagal mengganti profil addon tier.');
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
        setLocalError(data.error || 'Gagal memulai pemasangan paket addon.');
        return;
      }
      setReport((prev) => (prev ? { ...prev, job: data } : prev));
      onStatusMessage?.(
        `Memasang ${targets.length} addon tier ${report.activeTierLabel} secara paralel berkecepatan tinggi…`
      );
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Gagal menghubungi installer addon.');
    }
  };

  const handleCancel = async () => {
    try {
      const res = await fetch('/api/desktop/addons/cancel', { method: 'POST' });
      if (res.ok) {
        const job = (await res.json()) as DesktopAddonsBundleJobState;
        setReport((prev) => (prev ? { ...prev, job } : prev));
        onStatusMessage?.('Pemasangan addon desktop dibatalkan.');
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
        Memeriksa kelengkapan addon desktop sesuai tier perangkat…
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

  return (
    <section className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 sm:p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="space-y-0.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-white">
            <PackageCheck className="w-4 h-4 text-[#ff6b00] shrink-0" />
            <span>Paket Addon Desktop</span>
            <span
              className={`font-mono tabular-nums text-[11px] font-bold ${
                report.allReady ? 'text-[#c7ff55]' : 'text-[#ff8224]'
              }`}
            >
              {report.installedCount}/{report.totalCount} Siap
            </span>
          </div>
          <p className="text-[11.5px] text-[#93a7cc] truncate">
            Tier aktif: <strong className="text-[#dce6f7]">{report.activeTierLabel}</strong> · {report.tierAddonSummary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {compact && report.allReady && !isInstalling && (
            <button
              type="button"
              onClick={() => setExpandedDetails((v) => !v)}
              className="min-h-[44px] sm:min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11.5px] font-semibold text-[#dce6f7] inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>{expandedDetails ? 'Ringkas' : 'Atur Addon'}</span>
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
            <span>Cek</span>
          </button>

          {isInstalling ? (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg bg-red-950/60 hover:bg-red-900/70 border border-red-500/45 text-[11.5px] font-bold text-red-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>Batalkan</span>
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
                  ? `Pasang Paket ${report.activeTierLabel} (${pendingInstallable.length})`
                  : `Pasang ${pendingInstallable.length} Addon`}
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
              <span>Profil Tier Hardware:</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 w-full">
              {TIER_SWITCH_OPTIONS.map((opt) => {
                const active = currentTierId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isInstalling || switchingTier}
                    onClick={() => void handleTierSwitch(opt.id)}
                    className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-[#16264d] border-[#ff6b00] text-white'
                        : 'bg-[#0c1733] border-[#1e3159] text-[#b8c7e3] hover:border-[#2a4173]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold">{opt.label}</span>
                      {active && (
                        <span className="text-[10px] font-mono font-bold text-[#ff8224]">AKTIF</span>
                      )}
                    </div>
                    <div className="text-[10.5px] font-mono text-[#93a7cc] truncate">{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {report.items.map((item) => {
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
                      aria-label={item.name}
                      checked={selectedIds.has(item.id)}
                      onChange={() => toggleAddonSelection(item.id)}
                      className="mt-0.5 w-4 h-4 accent-[#ff6b00] cursor-pointer shrink-0"
                    />
                  ) : (
                    <Download className="w-4 h-4 text-[#8ca3cf] shrink-0 mt-0.5" />
                  )}

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">{item.name}</span>
                      <span className="text-[10.5px] font-mono tabular-nums text-[#93a7cc] shrink-0">
                        {item.installed ? item.version || 'Siap' : item.sizeLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#93a7cc] leading-snug">{item.description}</p>
                    {!item.installed && item.note && (
                      <div className="text-[10.5px] text-amber-300 leading-snug">{item.note}</div>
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
              Memasang: {report.job.currentAddonLabel || 'Paket Addon Desktop'}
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
          {report.items.map((item) => (
            <span key={item.id} className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" />
              {item.targetArtifact ? `${item.targetArtifact}` : item.name.split(' (')[0]}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
