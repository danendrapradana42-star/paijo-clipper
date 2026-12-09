import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { LanguageProvider } from './i18n/LanguageContext.tsx';
import { installCapacitorApiFetchBridge, isCapacitorNativePlatform } from './utils/apiBridge';
import './index.css';

installCapacitorApiFetchBridge();

const isElectronDesktop =
  typeof window !== 'undefined' &&
  Boolean((window as unknown as { paijoDesktop?: { isDesktop?: boolean } }).paijoDesktop?.isDesktop);
const isNativeMobileApk = isCapacitorNativePlatform();

if (!isElectronDesktop && !isNativeMobileApk && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(
  <LanguageProvider>
    <App />
  </LanguageProvider>
);
