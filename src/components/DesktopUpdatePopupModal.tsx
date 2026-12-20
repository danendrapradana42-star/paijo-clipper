import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  GitBranch,
  Play,
  Rocket,
  Square,
  X,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { formatFileSize, formatTransferSpeed, type DesktopArtifactInfo } from '../utils/desktopDownloader';
import {
  pickPreferredDesktopArtifact,
  sanitizeExternalHttpUrl,
  type AppUpdateCheckResult,
} from '../utils/desktopUpdater';
import { localizeServerMessage } from '../i18n/serverMessageLocalizer';
import type { DesktopInstallVariant } from '../types/clipper';
import { UpdateRestartPopup } from './UpdateRestartPopup';

interface DesktopUpdatePopupModalProps {
  open: boolean;
  currentVersion: string;
  latestVersion: string;
  installedVariant?: DesktopInstallVariant;
  githubCheck: AppUpdateCheckResult | null;
  otaAvailable: boolean;
  otaLatestVersion?: string;
  onDismissLater: () => void;
  onSkipVersion: (version: string) => void;
  onOpenUpdatesView: () => void;
  onApplyOta?: () => Promise<void> | void;
}

export function DesktopUpdatePopupModal({
  open,
  currentVersion,
  latestVersion,
  installedVariant = 'installer',
  githubCheck,
  otaAvailable,
  otaLatestVersion,
  onDismissLater,
  onSkipVersion,
  onOpenUpdatesView,
  onApplyOta,
}: DesktopUpdatePopupModalProps) {
  const { t, locale, bcp47 } = useTranslation();

  const [dlStage, setDlStage] = useState<'idle' | 'downloading' | 'verifying' | 'done' | 'error'>(
    'idle'
  );
  const [receivedBytes, setReceivedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(0);
  const [speedBps, setSpeedBps] = useState(0);
  const [dlFilename, setDlFilename] = useState('');
  const [dlFilePath, setDlFilePath] = useState('');
  const [dlError, setDlError] = useState('');
  const [restartPopupDismissed, setRestartPopupDismissed] = useState(false);

  const artifacts = useMemo(() => githubCheck?.artifacts || [], [githubCheck]);
  const activeArtifact: DesktopArtifactInfo | null = useMemo(
    () => pickPreferredDesktopArtifact(artifacts, installedVariant),
    [artifacts, installedVariant]
  );

  const safeReleaseUrl = sanitizeExternalHttpUrl(githubCheck?.releaseUrl);

  useEffect(() => {
    if (!open) return;
    const unsub = window.paijoDesktop?.onUpdateDownloadProgress?.((prog) => {
      if (prog.filename) setDlFilename(prog.filename);
      if (prog.stage === 'downloading') {
        setDlStage('downloading');
        setReceivedBytes(prog.receivedBytes || 0);
        setTotalBytes(prog.totalBytes || 0);
        setSpeedBps(prog.speedBytesPerSec || 0);
      } else if (prog.stage === 'verifying') {
        setDlStage('verifying');
        setReceivedBytes(prog.receivedBytes || 0);
        setTotalBytes(prog.totalBytes || 0);
        setSpeedBps(0);
      } else if (prog.stage === 'done') {
        setDlStage('done');
        setSpeedBps(0);
        if (prog.filePath) setDlFilePath(prog.filePath);
      } else if (prog.stage === 'cancelled') {
        setDlStage('idle');
        setSpeedBps(0);
      } else if (prog.stage === 'error') {
        setDlStage('error');
        setSpeedBps(0);
        setDlError(
          localizeServerMessage(prog.error, locale) || t('updates.dlUpdateFailed')
        );
      }
    });
    return () => {
      if (unsub) unsub();
    };
  }, [open, locale, t]);

  useEffect(() => {
    setDlStage('idle');
    setDlError('');
    setDlFilePath('');
    setReceivedBytes(0);
    setTotalBytes(0);
    setSpeedBps(0);
    setRestartPopupDismissed(false);
  }, [latestVersion]);

  if (!open) return null;

  const progressPct =
    totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : 0;

  const formattedPublishedAt = (() => {
    if (!githubCheck?.publishedAt) return '';
    try {
      return new Date(githubCheck.publishedAt).toLocaleString(bcp47, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return githubCheck.publishedAt;
    }
  })();

  const handleStartUpgradeDownload = async (artifact: DesktopArtifactInfo) => {
    if (dlStage === 'downloading' || dlStage === 'verifying') return;
    setDlError('');
    setDlFilePath('');
    setDlFilename(artifact.filename);
    setReceivedBytes(0);
    setTotalBytes(artifact.sizeBytes || 0);
    setSpeedBps(0);
    setDlStage('downloading');
    setRestartPopupDismissed(false);

    if (window.paijoDesktop?.downloadUpdate) {
      const res = await window.paijoDesktop.downloadUpdate({
        url: artifact.downloadUrl,
        filename: artifact.filename,
        sha256: artifact.sha256,
      });
      if (!res.ok) {
        if (!/dibatalkan|cancel/i.test(res.error || '')) {
          setDlStage('error');
          setDlError(localizeServerMessage(res.error, locale) || t('updates.dlUpdateFailed'));
        } else {
          setDlStage('idle');
        }
      } else {
        setDlStage('done');
        if (res.filePath) setDlFilePath(res.filePath);
      }
      return;
    }

    if (safeReleaseUrl) {
      window.open(safeReleaseUrl, '_blank', 'noopener,noreferrer');
    }
    setDlStage('idle');
  };

  const handleRunAndQuit = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!dlFilePath) return { ok: false, error: 'File update belum ditemukan.' };
    if (window.paijoDesktop?.installUpdateSilently) {
      const res = await window.paijoDesktop.installUpdateSilently(dlFilePath);
      if (!res.ok && res.error) {
        const msg = localizeServerMessage(res.error, locale);
        setDlStage('error');
        setDlError(msg);
        return { ok: false, error: msg };
      }
      return res;
    }
    if (window.paijoDesktop?.launchInstallerAndQuit) {
      const res = await window.paijoDesktop.launchInstallerAndQuit(dlFilePath);
      if (!res.ok && res.error) {
        const msg = localizeServerMessage(res.error, locale);
        setDlStage('error');
        setDlError(msg);
        return { ok: false, error: msg };
      }
      return res;
    }
    const openErr = await window.paijoDesktop?.openDownloadedUpdate?.(dlFilePath);
    if (openErr) {
      return { ok: false, error: localizeServerMessage(openErr, locale) };
    }
    return { ok: true };
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#040915]/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="desktop-update-popup-title"
    >
      <div className="w-full max-w-lg bg-[#0d1936] border border-[#ff6b00]/65 rounded-2xl shadow-2xl overflow-hidden text-[#f1f5fc]">
        {/* Top Accent Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#13244b] via-[#101d3d] to-[#1a1c2e] border-b border-[#1e3159] flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#ff6b00]/15 border border-[#ff6b00]/45 flex items-center justify-center shrink-0 text-[#ff8224]">
              <Rocket className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#c7ff55] mb-0.5">
                <GitBranch className="w-3 h-3" />
                <span>
                  {githubCheck?.source === 'github'
                    ? t('updatePopup.badgeGithub')
                    : t('updatePopup.badgeOta')}
                </span>
              </div>
              <h2 id="desktop-update-popup-title" className="text-base font-extrabold text-white leading-snug">
                {t('updatePopup.title')}
              </h2>
              <p className="text-xs text-[#93a7cc] mt-0.5">
                {t('updatePopup.subtitle')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismissLater}
            disabled={dlStage === 'downloading' || dlStage === 'verifying'}
            className="p-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#93a7cc] hover:text-white cursor-pointer disabled:opacity-40"
            aria-label={t('updatePopup.remindLater')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Version Comparison Bar */}
        <div className="px-5 py-3.5 space-y-3.5">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 bg-[#070e20] border border-[#1e3159] rounded-xl px-3.5 py-2.5">
            <div>
              <div className="text-[10.5px] font-semibold text-[#93a7cc]">
                {t('updatePopup.currentVer')}
              </div>
              <div className="text-sm font-extrabold font-mono text-[#dce6f7] tabular-nums">
                v{currentVersion}
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#ff6b00]" />
            <div className="text-right">
              <div className="text-[10.5px] font-semibold text-[#c7ff55]">
                {t('updatePopup.latestVer')}
              </div>
              <div className="text-sm font-extrabold font-mono text-[#c7ff55] tabular-nums">
                v{latestVersion}
              </div>
            </div>
          </div>

          {(githubCheck?.repo || formattedPublishedAt) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#93a7cc]">
              {githubCheck?.repo && (
                <span className="font-mono truncate">
                  {t('updatePopup.repoLabel')}{' '}
                  <strong className="text-[#dce6f7]">{githubCheck.repo}</strong>
                </span>
              )}
              {formattedPublishedAt && (
                <span className="font-mono tabular-nums">
                  {t('updatePopup.publishedLabel')} {formattedPublishedAt}
                </span>
              )}
            </div>
          )}

          {/* Release Notes */}
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#b8c7e3]">
              {t('updatePopup.notesTitle')}
              {githubCheck?.releaseName ? ` · ${githubCheck.releaseName}` : ''}
            </div>
            <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-3 max-h-36 overflow-y-auto">
              <pre className="text-xs text-[#dce6f7] whitespace-pre-wrap font-sans leading-relaxed">
                {githubCheck?.releaseNotes?.trim() || t('updatePopup.noNotes')}
              </pre>
            </div>
          </div>

          {/* Automatically matched package indicator */}
          {activeArtifact && dlStage === 'idle' && (
            <div className="bg-[#070e20] border border-[#1e3159] rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#dce6f7] font-semibold">
                {activeArtifact.kind === 'portable'
                  ? t('updatePopup.autoMatchedPortable')
                  : t('updatePopup.autoMatchedSetup')}
              </span>
              <span className="font-mono text-[11px] text-[#c7ff55] truncate max-w-full">
                {activeArtifact.filename}
                {activeArtifact.sizeBytes > 0 ? ` · ${formatFileSize(activeArtifact.sizeBytes)}` : ''}
              </span>
            </div>
          )}

          {/* Download Progress / Verification / Ready / Error */}
          {(dlStage === 'downloading' || dlStage === 'verifying') && (
            <div className="bg-[#070e20] border border-[#ff6b00]/55 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">
                  {dlStage === 'verifying'
                    ? t('updatePopup.verifyingSha')
                    : t('updatePopup.downloadingPct', { pct: progressPct })}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono tabular-nums text-[#c7ff55]">
                    {totalBytes > 0
                      ? `${formatFileSize(receivedBytes)} / ${formatFileSize(totalBytes)}`
                      : formatFileSize(receivedBytes)}
                    {dlStage === 'downloading' && speedBps > 0
                      ? ` · ${formatTransferSpeed(speedBps)}`
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => window.paijoDesktop?.cancelUpdateDownload?.()}
                    className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-red-950/60 border border-[#2a4173] text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Square className="w-2.5 h-2.5 fill-current text-[#ff6b00]" />
                    {t('updates.cancelBtn')}
                  </button>
                </div>
              </div>
              <div className="h-2 bg-[#1a2d59] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#ff6b00] transition-all duration-150"
                  style={{ width: `${totalBytes > 0 ? progressPct : 40}%` }}
                />
              </div>
              {dlFilename && (
                <div className="text-[10.5px] font-mono text-[#93a7cc] truncate">{dlFilename}</div>
              )}
            </div>
          )}

          {dlStage === 'done' && (
            <div className="bg-[#171d12] border border-[#c7ff55]/50 rounded-lg p-3 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#c7ff55]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{t('updatePopup.readyToInstall', { filename: dlFilename || 'Paijo-Clip-Setup.exe' })}</span>
              </div>
              <p className="text-[11px] text-[#dce6f7] leading-relaxed">
                {t('updatePopup.restartHint')}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleRunAndQuit}
                  className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{t('updatePopup.runAndCloseBtn')}</span>
                </button>
                {dlFilePath && (
                  <button
                    type="button"
                    onClick={() => window.paijoDesktop?.showItemInFolder?.(dlFilePath)}
                    className="px-3 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>{t('updates.openFolderBtn')}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {dlStage === 'error' && dlError && (
            <div className="bg-red-950/35 border border-red-500/50 rounded-lg p-3 flex items-start gap-2 text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{dlError}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-[#0a1329] border-t border-[#1e3159] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={dlStage === 'downloading' || dlStage === 'verifying'}
              onClick={() => onSkipVersion(latestVersion)}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#93a7cc] hover:text-white hover:bg-[#101d3d] cursor-pointer disabled:opacity-40"
            >
              {t('updatePopup.skipVersion', { ver: latestVersion })}
            </button>
            <button
              type="button"
              onClick={onOpenUpdatesView}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#93a7cc] hover:text-white hover:bg-[#101d3d] cursor-pointer"
            >
              {t('updatePopup.openUpdatesMenu')}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={dlStage === 'downloading' || dlStage === 'verifying'}
              onClick={onDismissLater}
              className="px-3 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
            >
              {t('updatePopup.remindLater')}
            </button>

            {otaAvailable && onApplyOta && (!activeArtifact || (otaLatestVersion && otaLatestVersion === latestVersion)) && (
              <button
                type="button"
                onClick={onApplyOta}
                className="px-3.5 py-2 rounded-lg bg-[#c7ff55] hover:bg-[#d6ff7d] text-[#111507] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowUpCircle className="w-3.5 h-3.5" />
                <span>{t('updatePopup.applyOtaBtn')}</span>
              </button>
            )}

            {activeArtifact && dlStage !== 'done' && (
              <button
                type="button"
                disabled={dlStage === 'downloading' || dlStage === 'verifying'}
                onClick={() => handleStartUpgradeDownload(activeArtifact)}
                className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-45 text-[#070e20] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {t('updatePopup.upgradeNowBtn', {
                    label: activeArtifact.kind === 'portable' ? 'Portable' : 'Setup .exe',
                  })}
                </span>
              </button>
            )}

            {!activeArtifact && safeReleaseUrl && (
              <a
                href={safeReleaseUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t('updatePopup.openReleasePage')}</span>
              </a>
            )}
          </div>
        </div>
      </div>
      <UpdateRestartPopup
        open={dlStage === 'done' && Boolean(dlFilePath) && !restartPopupDismissed}
        mode="installer"
        version={latestVersion}
        filename={dlFilename || activeArtifact?.filename}
        onConfirmRestart={handleRunAndQuit}
        onDismiss={() => setRestartPopupDismissed(true)}
      />
    </div>
  );
}
