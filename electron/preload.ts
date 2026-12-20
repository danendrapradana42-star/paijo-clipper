import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('paijoDesktop', {
  isDesktop: true,
  platform: process.platform,
  setRenderActive: (active: boolean) => {
    ipcRenderer.send('paijo:set-render-active', Boolean(active));
  },
  downloadUpdate: (payload: { url: string; fallbackUrls?: string[]; filename?: string; sha256?: string }) =>
    ipcRenderer.invoke('paijo:download-update', payload),
  cancelUpdateDownload: () => {
    ipcRenderer.send('paijo:cancel-update-download');
  },
  onUpdateDownloadProgress: (cb: (progress: unknown) => void) => {
    const handler = (_event: unknown, data: unknown) => cb(data);
    ipcRenderer.on('paijo:download-update-progress', handler);
    return () => {
      ipcRenderer.removeListener('paijo:download-update-progress', handler);
    };
  },
  openDownloadedUpdate: (filePath: string) =>
    ipcRenderer.invoke('paijo:open-downloaded-update', filePath),
  launchInstallerAndQuit: (filePath: string) =>
    ipcRenderer.invoke('paijo:launch-installer-and-quit', filePath),
  installUpdateSilently: (filePath: string) =>
    ipcRenderer.invoke('paijo:install-update-silently', filePath),
  showItemInFolder: (filePath: string) =>
    ipcRenderer.invoke('paijo:show-item-in-folder', filePath),
  getInstallVariant: () => ipcRenderer.invoke('paijo:get-install-variant'),
  getOtaState: () => ipcRenderer.invoke('paijo:ota-get-state'),
  setOtaSourceOrigin: (origin: string) => ipcRenderer.invoke('paijo:ota-set-source', origin),
  checkDirectAppUpdate: (payload?: { origin?: string }) =>
    ipcRenderer.invoke('paijo:ota-check', payload),
  applyDirectAppUpdate: (payload?: { origin?: string }) =>
    ipcRenderer.invoke('paijo:ota-apply', payload),
  cancelDirectAppUpdate: () => {
    ipcRenderer.send('paijo:ota-cancel');
  },
  onOtaUpdateProgress: (cb: (progress: unknown) => void) => {
    const handler = (_event: unknown, data: unknown) => cb(data);
    ipcRenderer.on('paijo:ota-update-progress', handler);
    return () => {
      ipcRenderer.removeListener('paijo:ota-update-progress', handler);
    };
  },
  rollbackDirectAppUpdate: () => ipcRenderer.invoke('paijo:ota-rollback'),
  reloadApp: () => ipcRenderer.invoke('paijo:reload-app'),
  relaunchApp: () => ipcRenderer.invoke('paijo:relaunch-app'),
});
