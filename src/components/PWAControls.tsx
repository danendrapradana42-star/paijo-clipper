import { useEffect, useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { isCapacitorNativePlatform } from '../utils/apiBridge';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export function PWAInstallButton({ compact = false }: PWAInstallButtonProps) {
  const { t } = useTranslation();
  const isRunningDesktop = typeof window !== 'undefined' && Boolean(window.paijoDesktop?.isDesktop);
  const isRunningNativeApk = isCapacitorNativePlatform();
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showGuide]);

  if (isRunningDesktop || isRunningNativeApk || isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap'
            : 'w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{t('pwa.installWebApp')}</span>
      </button>
    );
  }

  if (isIOS || isAndroid) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className={
            compact
              ? 'min-h-[44px] sm:min-h-0 px-2.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#dce6f7] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap'
              : 'w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#dce6f7] text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors'
          }
        >
          <Smartphone className="w-3.5 h-3.5 text-[#ff8224] shrink-0" />
          <span>{isAndroid ? t('pwa.installAndroid') : t('pwa.installIos')}</span>
        </button>

        {showGuide && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-mobile-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-xl bg-[#101d3d] border border-[#2a4173] p-5 space-y-3 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 id="pwa-mobile-title" className="text-sm font-bold text-[#f1f5fc]">
                  {isAndroid ? t('pwa.androidTitle') : t('pwa.iosTitle')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label={t('pwa.closeGuide')}
                  className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-1.5 rounded-md bg-[#16264d] text-[#dce6f7] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {isAndroid ? (
                <ol className="space-y-2 text-xs text-[#dce6f7] leading-relaxed list-decimal list-inside">
                  <li>{t('pwa.androidStep1')}</li>
                  <li>{t('pwa.androidStep2')}</li>
                  <li>{t('pwa.androidStep3')}</li>
                </ol>
              ) : (
                <ol className="space-y-2 text-xs text-[#dce6f7] leading-relaxed list-decimal list-inside">
                  <li>
                    {t('pwa.iosStep1Pre')}{' '}
                    <strong className="text-[#c7ff55] inline-flex items-center gap-1">
                      <Share className="w-3 h-3" /> {t('pwa.iosStep1Bold')}
                    </strong>{' '}
                    {t('pwa.iosStep1Post')}
                  </li>
                  <li>
                    {t('pwa.iosStep2Pre')} <strong className="text-white">{t('pwa.iosStep2Bold')}</strong>.
                  </li>
                  <li>
                    {t('pwa.iosStep3Pre')} <strong className="text-[#ff8224]">{t('pwa.iosStep3Bold')}</strong>{' '}
                    {t('pwa.iosStep3Post')}
                  </li>
                </ol>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full min-h-[44px] py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-extrabold cursor-pointer"
              >
                {t('pwa.gotIt')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const { t } = useTranslation();
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-[#101d3d] border border-[#ff8224] px-3 py-2 text-xs font-semibold text-[#f1f5fc] shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#ff8224] shrink-0" />
      <span>{t('pwa.offlineNotice')}</span>
    </div>
  );
}
