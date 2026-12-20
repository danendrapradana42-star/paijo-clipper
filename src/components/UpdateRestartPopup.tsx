import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Rocket, X } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';

export interface UpdateRestartPopupProps {
  open: boolean;
  mode: 'installer' | 'ota';
  version?: string;
  filename?: string;
  onConfirmRestart: () => Promise<{ ok: boolean; error?: string } | void> | void;
  onDismiss?: () => void;
}

export function UpdateRestartPopup({
  open,
  mode,
  version,
  filename,
  onConfirmRestart,
  onDismiss,
}: UpdateRestartPopupProps) {
  const { locale } = useTranslation();
  const isId = locale === 'id';

  const [restarting, setRestarting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!open) return null;

  const displayVersion = version ? `v${version.replace(/^v/i, '')}` : isId ? 'terbaru' : 'latest';

  const title =
    mode === 'installer'
      ? isId
        ? 'Pembaruan Siap Dipasang Otomatis'
        : 'Update Ready to Install Automatically'
      : isId
        ? 'Restart untuk Menerapkan Update'
        : 'Restart to Apply Update';

  const badge =
    mode === 'installer'
      ? isId
        ? 'Pasang Tanpa Pilih Folder'
        : 'One-Click Silent Install'
      : isId
        ? 'Restart Otomatis'
        : 'Auto Relaunch';

  const description =
    mode === 'installer'
      ? isId
        ? `Pembaruan ${displayVersion} sudah selesai diunduh dan diverifikasi. Klik Restart sekarang — aplikasi akan langsung memasang otomatis ke folder instalasi saat ini tanpa pilih folder atau klik Next, lalu langsung terbuka kembali sendiri.`
        : `Update ${displayVersion} has finished downloading and passed verification. Click Restart now — the app will silently update your existing folder with no manual wizard steps, then reopen automatically.`
      : isId
        ? `Pembaruan ${displayVersion} selesai dipasang. Restart Paijo Clip sekarang — aplikasi akan langsung terbuka kembali secara otomatis tanpa perlu klik shortcut.`
        : `Update ${displayVersion} has been installed. Restart Paijo Clip now — the app will reopen automatically without clicking the shortcut.`;

  const confirmLabel =
    mode === 'installer'
      ? isId
        ? 'Restart & Pasang Otomatis'
        : 'Restart & Install Now'
      : isId
        ? 'Restart Sekarang'
        : 'Restart Now';

  const busyLabel =
    mode === 'installer'
      ? isId
        ? 'Memasang & Merestart...'
        : 'Installing & Restarting...'
      : isId
        ? 'Merestart Aplikasi...'
        : 'Restarting App...';

  const handleConfirm = async () => {
    if (restarting) return;
    setErrorMsg('');
    setRestarting(true);
    try {
      const res = await onConfirmRestart();
      if (res && typeof res === 'object' && res.ok === false) {
        setRestarting(false);
        setErrorMsg(
          res.error ||
            (isId
              ? 'Gagal menjalankan pembaruan otomatis.'
              : 'Failed to launch automatic updater.')
        );
      }
    } catch (err) {
      setRestarting(false);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isId
            ? 'Gagal merestart aplikasi.'
            : 'Failed to restart application.'
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-[#040915]/85 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-restart-popup-title"
    >
      <div className="w-full max-w-md bg-[#0d1936] border border-[#c7ff55]/60 rounded-2xl shadow-2xl overflow-hidden text-[#f1f5fc]">
        <div className="px-5 py-4 bg-gradient-to-r from-[#13244b] via-[#101d3d] to-[#172318] border-b border-[#1e3159] flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#c7ff55]/15 border border-[#c7ff55]/45 flex items-center justify-center shrink-0 text-[#c7ff55]">
              {mode === 'installer' ? (
                <Rocket className="w-5 h-5" />
              ) : (
                <RefreshCw className={`w-5 h-5 ${restarting ? 'animate-spin' : ''}`} />
              )}
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#c7ff55] mb-0.5">
                <CheckCircle2 className="w-3 h-3" />
                <span>{badge}</span>
              </div>
              <h2
                id="update-restart-popup-title"
                className="text-base font-extrabold text-white leading-snug"
              >
                {title}
              </h2>
            </div>
          </div>

          {onDismiss && (
            <button
              type="button"
              disabled={restarting}
              onClick={onDismiss}
              className="p-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#93a7cc] hover:text-white cursor-pointer disabled:opacity-40"
              aria-label={isId ? 'Nanti' : 'Later'}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="px-5 py-4 space-y-3">
          <p className="text-xs text-[#dce6f7] leading-relaxed">{description}</p>

          {(filename || version) && (
            <div className="bg-[#070e20] border border-[#1e3159] rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
              <span className="font-mono text-[#93a7cc] truncate">
                {filename || 'Paijo Clip Desktop'}
              </span>
              {version && (
                <span className="font-mono font-bold text-[#c7ff55] shrink-0">
                  {displayVersion}
                </span>
              )}
            </div>
          )}

          {restarting && (
            <div className="bg-[#171d12] border border-[#c7ff55]/45 rounded-lg px-3 py-2.5 flex items-center gap-2 text-xs text-[#c7ff55] font-semibold">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>
                {mode === 'installer'
                  ? isId
                    ? 'Menutup aplikasi, memasang update di latar belakang, lalu membuka kembali...'
                    : 'Closing app, installing silently in the background, and reopening...'
                  : isId
                    ? 'Menutup dan membuka kembali Paijo Clip secara otomatis...'
                    : 'Closing and reopening Paijo Clip automatically...'}
              </span>
            </div>
          )}

          {errorMsg && (
            <div className="bg-red-950/35 border border-red-500/50 rounded-lg p-3 flex items-start gap-2 text-xs text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-[#0a1329] border-t border-[#1e3159] flex items-center justify-end gap-2">
          {onDismiss && (
            <button
              type="button"
              disabled={restarting}
              onClick={onDismiss}
              className="px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
            >
              {isId ? 'Nanti' : 'Later'}
            </button>
          )}
          <button
            type="button"
            disabled={restarting}
            onClick={handleConfirm}
            className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-55 text-[#070e20] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
          >
            {restarting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            <span>{restarting ? busyLabel : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
