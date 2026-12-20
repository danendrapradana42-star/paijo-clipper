import {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  powerSaveBlocker,
  safeStorage,
  session,
  shell,
} from 'electron';
import dotenv from 'dotenv';
import express from 'express';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApiApp } from '../server/apiApp';
import { registerDesktopCryptoBridge } from '../server/desktopVault';
import {
  downloadFastToFile,
  downloadFastWithFallback,
  SlidingSpeedTracker,
} from '../server/fastDownload';
import { stopEmbeddedLlamaServer } from '../server/localLlmRuntime';

let mainWindow: BrowserWindow | null = null;
let localServer: http.Server | null = null;
let localServerOrigin = 'http://127.0.0.1:3000';
let renderBlockerId: number | null = null;
let activeUpdateDownloadCtrl: AbortController | null = null;
let activeOtaCtrl: AbortController | null = null;

interface OtaManifestFileEntry {
  path: string;
  sha256: string;
  size: number;
}

interface OtaManifestPayload {
  version: string;
  builtAt?: string;
  fileCount?: number;
  totalBytes?: number;
  files: OtaManifestFileEntry[];
}

interface OtaMetaRecord {
  version: string;
  builtAt?: string;
  sourceOrigin: string;
  appliedAt: string;
  fileCount: number;
  totalBytes: number;
}

let packagedDistDir = '';
let packagedVersion = '1.7.0';
let activeDistDir = '';
let activeOtaMeta: OtaMetaRecord | null = null;
let otaRootDir = '';
let otaCurrentDir = '';
let otaStagingDir = '';
let otaPreviousDir = '';
let otaConfigPath = '';

// Prevent Chromium from throttling 30fps canvas/WebCodecs video renders in background
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Give 64-bit desktop renderer ample heap headroom for long video rendering without OOM crashes
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=4096');

function detectDesktopInstallVariant(): 'installer' | 'portable' {
  if (process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR) {
    return 'portable';
  }
  try {
    const exePath = app.getPath('exe') || '';
    const exeName = path.basename(exePath).toLowerCase();
    const exeDir = path.dirname(exePath);
    if (exeName.includes('portable')) {
      return 'portable';
    }
    if (exeDir && fs.existsSync(path.join(exeDir, 'Uninstall Paijo Clip.exe'))) {
      return 'installer';
    }
    const tmpRoot = path.resolve(os.tmpdir()).toLowerCase();
    if (exeDir && path.resolve(exeDir).toLowerCase().startsWith(tmpRoot + path.sep)) {
      return 'portable';
    }
  } catch {
    // ignore detection errors
  }
  return 'installer';
}

function loadDesktopEnv(appRoot: string): void {
  const userDataDir = app.getPath('userData');
  const exeDir = path.dirname(app.getPath('exe'));
  process.env.PAIJO_APP_ROOT = appRoot;
  process.env.PAIJO_USER_DATA = userDataDir;
  process.env.PAIJO_EXE_DIR = exeDir;
  process.env.PAIJO_RESOURCES_DIR = process.resourcesPath;

  registerDesktopCryptoBridge({
    isAvailable: () => {
      try {
        return safeStorage.isEncryptionAvailable();
      } catch {
        return false;
      }
    },
    encrypt: (plainText: string) => safeStorage.encryptString(plainText).toString('base64'),
    decrypt: (cipherBase64: string) =>
      safeStorage.decryptString(Buffer.from(cipherBase64, 'base64')),
  });

  const envCandidates = [
    path.join(userDataDir, '.env'),
    path.join(exeDir, '.env'),
    path.join(appRoot, '.env'),
  ];

  for (const envPath of envCandidates) {
    try {
      if (fs.existsSync(envPath)) {
        dotenv.config({ path: envPath, override: false });
      }
    } catch {
      // Ignore unreadable optional .env locations
    }
  }
}

function compareSemver(a: string, b: string): number {
  const pa = String(a || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function normalizeOtaOrigin(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean || clean === 'MY_APP_URL') return '';
  try {
    const u = new URL(clean);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (
      u.protocol === 'http:' &&
      u.hostname !== 'localhost' &&
      u.hostname !== '127.0.0.1'
    ) {
      return '';
    }
    return u.origin;
  } catch {
    return '';
  }
}

function getSavedOtaSourceOrigin(): string {
  const cfg = otaConfigPath ? readJsonSafe<{ sourceOrigin?: string }>(otaConfigPath) : null;
  const fromConfig = normalizeOtaOrigin(cfg?.sourceOrigin || '');
  if (fromConfig) return fromConfig;
  const fromEnv = normalizeOtaOrigin(
    process.env.PAIJO_WEB_ORIGIN || process.env.VITE_APP_WEB_ORIGIN || process.env.APP_URL || ''
  );
  if (fromEnv) return fromEnv;
  if (activeOtaMeta?.sourceOrigin) {
    return normalizeOtaOrigin(activeOtaMeta.sourceOrigin);
  }
  return '';
}

function saveOtaSourceOrigin(origin: string): void {
  if (!otaRootDir || !otaConfigPath) return;
  fs.mkdirSync(otaRootDir, { recursive: true });
  fs.writeFileSync(
    otaConfigPath,
    JSON.stringify({ sourceOrigin: origin, updatedAt: new Date().toISOString() }, null, 2),
    'utf8'
  );
}

function initOtaPaths(appRoot: string): void {
  const userDataDir = app.getPath('userData');
  packagedDistDir = path.join(appRoot, 'dist');
  const pkg = readJsonSafe<{ version?: string }>(path.join(appRoot, 'package.json'));
  packagedVersion = String(pkg?.version || '1.7.0').trim() || '1.7.0';

  otaRootDir = path.join(userDataDir, 'ota-app');
  otaCurrentDir = path.join(otaRootDir, 'current');
  otaStagingDir = path.join(otaRootDir, 'staging');
  otaPreviousDir = path.join(otaRootDir, 'previous');
  otaConfigPath = path.join(otaRootDir, 'config.json');

  activeDistDir = packagedDistDir;
  activeOtaMeta = null;

  const currentIndex = path.join(otaCurrentDir, 'index.html');
  const currentMeta = readJsonSafe<OtaMetaRecord>(path.join(otaCurrentDir, 'ota-meta.json'));
  if (
    currentMeta &&
    fs.existsSync(currentIndex) &&
    compareSemver(currentMeta.version, packagedVersion) >= 0
  ) {
    activeDistDir = otaCurrentDir;
    activeOtaMeta = currentMeta;
  }
}

function resolveDistAssetFile(urlPath: string): { fullPath: string; isHtml: boolean } | null {
  const cleanPath = String(urlPath || '/').split('?')[0].replace(/^\/+/, '');
  const rel = cleanPath || 'index.html';
  if (rel.includes('\0') || rel.split('/').some((seg) => seg === '..')) {
    return null;
  }
  const candidates =
    activeDistDir && activeDistDir !== packagedDistDir
      ? [activeDistDir, packagedDistDir]
      : [packagedDistDir];

  for (const base of candidates) {
    if (!base) continue;
    const resolvedBase = path.resolve(base);
    const candidate = path.resolve(resolvedBase, rel);
    if (!candidate.startsWith(resolvedBase + path.sep) && candidate !== resolvedBase) {
      continue;
    }
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return {
          fullPath: candidate,
          isHtml: candidate.toLowerCase().endsWith('.html'),
        };
      }
    } catch {
      // Try next base directory
    }
  }
  return null;
}

async function startEmbeddedServer(appRoot: string): Promise<string> {
  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    localServerOrigin = devUrl;
    return devUrl;
  }

  const expressApp = createApiApp();

  expressApp.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    const found = resolveDistAssetFile(req.path);
    if (found) {
      res.setHeader(
        'Cache-Control',
        found.isHtml || req.path.endsWith('ota-manifest.json') ? 'no-store' : 'public, max-age=3600'
      );
      res.sendFile(found.fullPath);
      return;
    }
    next();
  });

  expressApp.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
      return;
    }
    const indexFound = resolveDistAssetFile('/index.html');
    if (indexFound) {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(indexFound.fullPath);
      return;
    }
    res.status(404).send('Paijo Clip UI tidak ditemukan.');
  });

  localServer = http.createServer(expressApp);

  const tryListen = (port: number) =>
    new Promise<void>((resolve, reject) => {
      const onErr = (err: NodeJS.ErrnoException) => {
        localServer?.removeListener('listening', onOk);
        reject(err);
      };
      const onOk = () => {
        localServer?.removeListener('error', onErr);
        resolve();
      };
      localServer!.once('error', onErr);
      localServer!.once('listening', onOk);
      localServer!.listen(port, '127.0.0.1');
    });

  try {
    await tryListen(47832);
  } catch {
    await tryListen(0);
  }

  const addr = localServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 47832;
  localServerOrigin = `http://localhost:${port}`;
  return localServerOrigin;
}

function configureSessionPermissions(): void {
  const allowedPermissions = new Set([
    'media',
    'mediaKeySystem',
    'clipboard-read',
    'clipboard-sanitized-write',
    'fullscreen',
  ]);

  session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
    return allowedPermissions.has(permission);
  });

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(allowedPermissions.has(permission));
  });

  session.defaultSession.on('will-download', (_event, item) => {
    const rawName = item.getFilename() || 'paijoclip-export';
    const safeName = rawName.replace(/[\\/:*?"<>|]/g, '-');
    if (!item.getSavePath()) {
      const targetPath = path.join(app.getPath('downloads'), safeName);
      if (!fs.existsSync(targetPath)) {
        item.setSavePath(targetPath);
      }
    }
  });
}

function isAuthPopupUrl(url: string): boolean {
  try {
    const u = new URL(url);
    const localHost = new URL(localServerOrigin).host;
    return (
      u.hostname === 'accounts.google.com' ||
      u.hostname === 'facebook.com' ||
      u.hostname.endsWith('.facebook.com') ||
      u.hostname === 'tiktok.com' ||
      u.hostname.endsWith('.tiktok.com') ||
      u.hostname.endsWith('.firebaseapp.com') ||
      u.hostname.endsWith('.web.app') ||
      u.pathname.includes('/__/auth/') ||
      u.host === localHost ||
      u.hostname === 'localhost' ||
      u.hostname === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

async function createMainWindow(): Promise<void> {
  const appRoot = app.getAppPath();
  loadDesktopEnv(appRoot);
  initOtaPaths(appRoot);
  configureSessionPermissions();

  const targetUrl = await startEmbeddedServer(appRoot);
  const iconPath = path.join(appRoot, 'electron', 'resources', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    title: 'Paijo Clip',
    backgroundColor: '#070e20',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  Menu.setApplicationMenu(null);

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  // Allow F12 / Ctrl+Shift+I DevTools shortcut when needed for diagnostics
  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (
      input.type === 'keyDown' &&
      (input.key === 'F12' || (input.control && input.shift && input.key.toUpperCase() === 'I'))
    ) {
      mainWindow?.webContents.toggleDevTools();
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (errorCode === -3) return; // Aborted navigation
    console.error('Paijo Clip failed load:', errorCode, errorDescription, validatedURL);
    if (mainWindow && !mainWindow.isDestroyed()) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(targetUrl).catch(() => {});
        }
      }, 600);
    }
  });

  mainWindow.webContents.on('render-process-gone', async (_event, details) => {
    if (details.reason === 'clean-exit') return;
    const choice = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['Muat Ulang Paijo Clip', 'Tutup'],
      defaultId: 0,
      title: 'Paijo Clip',
      message: 'Proses rendering mengalami gangguan memori atau GPU.',
      detail: `Alasan: ${details.reason}. Klik Muat Ulang untuk memulihkan studio.`,
    });
    if (choice.response === 0 && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(targetUrl).catch(() => {});
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          backgroundColor: '#070e20',
          autoHideMenuBar: true,
          parent: mainWindow || undefined,
        },
      };
    }

    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(targetUrl);
}

ipcMain.on('paijo:set-render-active', (_event, active: boolean) => {
  if (active) {
    if (renderBlockerId === null) {
      renderBlockerId = powerSaveBlocker.start('prevent-app-suspension');
    }
  } else if (renderBlockerId !== null) {
    if (powerSaveBlocker.isStarted(renderBlockerId)) {
      powerSaveBlocker.stop(renderBlockerId);
    }
    renderBlockerId = null;
  }
});

function emitUpdateProgress(payload: {
  stage: 'downloading' | 'verifying' | 'done' | 'error' | 'cancelled';
  receivedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  filename?: string;
  filePath?: string;
  error?: string;
}) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('paijo:download-update-progress', payload);
  }
}

ipcMain.on('paijo:cancel-update-download', () => {
  activeUpdateDownloadCtrl?.abort();
});

function resolveSafeDownloadedUpdatePath(filePath: string): string | null {
  const clean = String(filePath || '').trim();
  if (!clean) return null;
  const downloadsDir = path.resolve(app.getPath('downloads'));
  const resolved = path.resolve(clean);
  if (!resolved.startsWith(downloadsDir + path.sep)) {
    return null;
  }
  return resolved;
}

function isBlockedPrivateDownloadUrl(u: URL): boolean {
  const localParsed = new URL(localServerOrigin);
  if (u.origin === localParsed.origin) return false;
  if (u.protocol !== 'https:') return true;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^(fc|fd|fe80:)/i.test(host)
  ) {
    return true;
  }
  return false;
}

ipcMain.handle('paijo:open-downloaded-update', async (_event, filePath: string) => {
  const safePath = resolveSafeDownloadedUpdatePath(filePath);
  if (!safePath || !/\.exe$/i.test(safePath) || !fs.existsSync(safePath)) {
    return 'File update tidak ditemukan.';
  }
  return shell.openPath(safePath);
});

function escapePsSingleQuote(value: string): string {
  return String(value || '').replace(/'/g, "''");
}

function isDirWritableByCurrentUser(dirPath: string): boolean {
  try {
    const probe = path.join(dirPath, `.paijo-write-test-${process.pid}-${Date.now()}.tmp`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function cleanupStaleUpdaterScripts(): void {
  try {
    const tmp = os.tmpdir();
    for (const entry of fs.readdirSync(tmp)) {
      if (/^paijo-clip-auto-update-\d+-\d+\.ps1$/i.test(entry)) {
        fs.unlink(path.join(tmp, entry), () => {});
      }
    }
  } catch {
    // Non-fatal cleanup
  }
}

async function startSilentUpdateAndAutoRelaunch(
  installerPath: string
): Promise<{ ok: boolean; mode?: 'silent_nsis' | 'portable_swap'; error?: string }> {
  const safePath = resolveSafeDownloadedUpdatePath(installerPath);
  if (!safePath || !/\.exe$/i.test(safePath) || !fs.existsSync(safePath)) {
    return { ok: false, error: 'File update tidak ditemukan.' };
  }

  // Non-Windows fallback: launch package directly and quit
  if (process.platform !== 'win32') {
    const openErr = await shell.openPath(safePath);
    if (openErr) return { ok: false, error: openErr };
    setTimeout(() => app.quit(), 500);
    return { ok: true, mode: 'silent_nsis' };
  }

  const exePath = app.getPath('exe');
  const installDir = path.dirname(exePath);
  const variant = detectDesktopInstallVariant();
  const isPortableTarget = variant === 'portable' || /portable/i.test(path.basename(safePath));
  const portableEnvPath = process.env.PORTABLE_EXECUTABLE_FILE || '';
  const targetExePath = isPortableTarget && portableEnvPath ? portableEnvPath : exePath;
  const needsElevation = !isPortableTarget && !isDirWritableByCurrentUser(installDir);

  const scriptPath = path.join(os.tmpdir(), `paijo-clip-auto-update-${process.pid}-${Date.now()}.ps1`);
  const mode: 'silent_nsis' | 'portable_swap' = isPortableTarget ? 'portable_swap' : 'silent_nsis';

  const psLines: string[] = [
    '$ErrorActionPreference = "SilentlyContinue"',
    `$oldPid = ${process.pid}`,
    `$installer = '${escapePsSingleQuote(safePath)}'`,
    `$installDir = '${escapePsSingleQuote(installDir)}'`,
    `$targetExe = '${escapePsSingleQuote(targetExePath)}'`,
    `$scriptSelf = '${escapePsSingleQuote(scriptPath)}'`,
    // Wait until the running app fully exits and releases file locks & single-instance lock
    'for ($i = 0; $i -lt 120; $i++) {',
    '  $p = Get-Process -Id $oldPid -ErrorAction SilentlyContinue',
    '  if (-not $p) { break }',
    '  Start-Sleep -Milliseconds 250',
    '}',
    'Start-Sleep -Milliseconds 400',
  ];

  if (mode === 'portable_swap') {
    psLines.push(
      '$copied = $false',
      'for ($retry = 0; $retry -lt 20; $retry++) {',
      '  try {',
      '    Copy-Item -LiteralPath $installer -Destination $targetExe -Force -ErrorAction Stop',
      '    $copied = $true',
      '    break',
      '  } catch {',
      '    Start-Sleep -Milliseconds 350',
      '  }',
      '}',
      'if ($copied) {',
      '  Start-Process -FilePath $targetExe -ArgumentList "--updated-relaunch" | Out-Null',
      '} else {',
      '  Start-Process -FilePath $installer -ArgumentList "--updated-relaunch" | Out-Null',
      '}'
    );
  } else {
    // NSIS requires /D=<path> to be the LAST unquoted argument so silent install targets the exact existing folder
    psLines.push(
      `$silentArgs = "/S /D=" + $installDir`,
      needsElevation
        ? 'Start-Process -FilePath $installer -ArgumentList $silentArgs -Verb RunAs -Wait | Out-Null'
        : 'Start-Process -FilePath $installer -ArgumentList $silentArgs -Wait | Out-Null',
      'Start-Sleep -Milliseconds 500',
      '$relaunchExe = $targetExe',
      'if (-not (Test-Path -LiteralPath $relaunchExe)) {',
      '  $cand = Join-Path $installDir "Paijo Clip.exe"',
      '  if (Test-Path -LiteralPath $cand) { $relaunchExe = $cand }',
      '}',
      'if (Test-Path -LiteralPath $relaunchExe) {',
      '  Start-Process -FilePath $relaunchExe -ArgumentList "--updated-relaunch" | Out-Null',
      '}'
    );
  }

  psLines.push(
    'Remove-Item -LiteralPath $scriptSelf -Force -ErrorAction SilentlyContinue'
  );

  try {
    await fs.promises.writeFile(scriptPath, psLines.join('\r\n'), 'utf8');
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-WindowStyle',
        'Hidden',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
      ],
      {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }
    );
    child.unref();

    setTimeout(() => {
      app.exit(0);
    }, 350);

    return { ok: true, mode };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

ipcMain.handle('paijo:install-update-silently', async (_event, filePath: string) => {
  return startSilentUpdateAndAutoRelaunch(filePath);
});

ipcMain.handle(
  'paijo:launch-installer-and-quit',
  async (_event, filePath: string): Promise<{ ok: boolean; error?: string }> => {
    const res = await startSilentUpdateAndAutoRelaunch(filePath);
    return { ok: res.ok, error: res.error };
  }
);

ipcMain.handle('paijo:show-item-in-folder', async (_event, filePath: string) => {
  const safePath = resolveSafeDownloadedUpdatePath(filePath);
  if (safePath && fs.existsSync(safePath)) {
    shell.showItemInFolder(safePath);
    return true;
  }
  return false;
});

ipcMain.handle(
  'paijo:download-update',
  async (
    _event,
    payload: { url: string; fallbackUrls?: string[]; filename?: string; sha256?: string }
  ): Promise<{ ok: boolean; filePath?: string; filename?: string; bytes?: number; error?: string }> => {
    if (activeUpdateDownloadCtrl) {
      return { ok: false, error: 'Unduhan pembaruan lain sedang berlangsung.' };
    }

    const ctrl = new AbortController();
    activeUpdateDownloadCtrl = ctrl;

    try {
      const rawUrl = String(payload?.url || '').trim();
      const targetUrl = rawUrl.startsWith('/') ? new URL(rawUrl, localServerOrigin).toString() : rawUrl;
      const parsed = new URL(targetUrl);
      if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || isBlockedPrivateDownloadUrl(parsed)) {
        throw new Error('URL unduhan update tidak valid.');
      }

      const fallbackUrls = Array.isArray(payload?.fallbackUrls)
        ? payload.fallbackUrls
            .map((u) => {
              const s = String(u || '').trim();
              if (!s) return '';
              return s.startsWith('/') ? new URL(s, localServerOrigin).toString() : s;
            })
            .filter((u) => {
              try {
                const fu = new URL(u);
                return (fu.protocol === 'https:' || fu.protocol === 'http:') && !isBlockedPrivateDownloadUrl(fu);
              } catch {
                return false;
              }
            })
        : [];
      const urlList = Array.from(new Set([targetUrl, ...fallbackUrls]));

      const rawName =
        payload?.filename ||
        decodeURIComponent(path.basename(parsed.pathname) || 'Paijo-Clip-Update.exe');
      const safeFilename = (rawName.replace(/[\\/:*?"<>|]/g, '-') || 'Paijo-Clip-Update.exe').slice(0, 120);
      const downloadsDir = path.resolve(app.getPath('downloads'));
      await fs.promises.mkdir(downloadsDir, { recursive: true });
      const finalPath = path.resolve(downloadsDir, safeFilename);
      if (!finalPath.startsWith(downloadsDir + path.sep)) {
        throw new Error('Nama file update tidak valid.');
      }
      const serverSha256 = String(payload?.sha256 || '').trim().toLowerCase() || undefined;

      const dlResult =
        urlList.length > 1
          ? await downloadFastWithFallback(urlList, {
              destPath: finalPath,
              signal: ctrl.signal,
              headers: { 'User-Agent': 'PaijoClip-Desktop-Updater' },
              expectedSha256: serverSha256,
              requireExeHeader: /\.exe$/i.test(safeFilename),
              maxConnections: 8,
              chunkSizeBytes: 4 * 1024 * 1024,
              onProgress: (prog) => {
                emitUpdateProgress({
                  stage: prog.pct >= 98 && serverSha256 ? 'verifying' : 'downloading',
                  receivedBytes: prog.receivedBytes,
                  totalBytes: prog.totalBytes,
                  speedBytesPerSec: prog.speedBytesPerSec,
                  filename: safeFilename,
                });
              },
            })
          : await downloadFastToFile({
              url: targetUrl,
              destPath: finalPath,
              signal: ctrl.signal,
              headers: { 'User-Agent': 'PaijoClip-Desktop-Updater' },
              expectedSha256: serverSha256,
              requireExeHeader: /\.exe$/i.test(safeFilename),
              maxConnections: 8,
              chunkSizeBytes: 4 * 1024 * 1024,
              onProgress: (prog) => {
                emitUpdateProgress({
                  stage: prog.pct >= 98 && serverSha256 ? 'verifying' : 'downloading',
                  receivedBytes: prog.receivedBytes,
                  totalBytes: prog.totalBytes,
                  speedBytesPerSec: prog.speedBytesPerSec,
                  filename: safeFilename,
                });
              },
            });

      emitUpdateProgress({
        stage: 'done',
        receivedBytes: dlResult.totalBytes,
        totalBytes: dlResult.totalBytes,
        filename: safeFilename,
        filePath: finalPath,
      });

      return { ok: true, filePath: finalPath, filename: safeFilename, bytes: dlResult.totalBytes };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const cancelled = ctrl.signal.aborted || /dibatalkan/i.test(msg);
      emitUpdateProgress({
        stage: cancelled ? 'cancelled' : 'error',
        receivedBytes: 0,
        totalBytes: 0,
        error: cancelled ? undefined : msg,
      });
      return { ok: false, error: msg };
    } finally {
      if (activeUpdateDownloadCtrl === ctrl) {
        activeUpdateDownloadCtrl = null;
      }
    }
  }
);

function emitOtaProgress(payload: {
  stage: 'checking' | 'downloading' | 'verifying' | 'applying' | 'done' | 'error' | 'cancelled';
  receivedBytes: number;
  totalBytes: number;
  filesDone: number;
  filesTotal: number;
  speedBytesPerSec?: number;
  currentFile?: string;
  newVersion?: string;
  error?: string;
}) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('paijo:ota-update-progress', payload);
  }
}

async function fetchRemoteOtaManifest(
  origin: string,
  signal?: AbortSignal
): Promise<OtaManifestPayload> {
  const urls = [
    `${origin}/ota-manifest.json?t=${Date.now()}`,
    `${origin}/assets/ota-manifest.json?t=${Date.now()}`,
  ];
  let lastError = 'Manifest update aplikasi tidak ditemukan di server tersebut.';
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'Cache-Control': 'no-store' },
        signal,
      });
      if (!res.ok) {
        lastError = `Server mengembalikan HTTP ${res.status}`;
        continue;
      }
      const ct = res.headers.get('content-type') || '';
      const rawText = await res.text();
      if (/text\/html/i.test(ct) || /^\s*<!doctype/i.test(rawText)) {
        lastError = 'Server mengembalikan halaman HTML, bukan ota-manifest.json.';
        continue;
      }
      const parsed = JSON.parse(rawText) as Partial<OtaManifestPayload>;
      if (!parsed.version || !Array.isArray(parsed.files) || parsed.files.length === 0) {
        lastError = 'Format ota-manifest.json tidak valid.';
        continue;
      }
      const validFiles: OtaManifestFileEntry[] = [];
      let totalSize = 0;
      for (const f of parsed.files.slice(0, 600)) {
        const rel = String(f?.path || '').replace(/^\/+/, '').replace(/\\/g, '/');
        if (!rel || rel.includes('\0') || rel.split('/').some((seg) => seg === '..')) {
          throw new Error(`Path file tidak valid dalam manifest: ${rel}`);
        }
        const sz = Math.max(0, Number(f?.size) || 0);
        totalSize += sz;
        validFiles.push({
          path: rel,
          sha256: String(f?.sha256 || '').trim().toLowerCase(),
          size: sz,
        });
      }
      if (!validFiles.some((f) => f.path === 'index.html')) {
        throw new Error('Manifest update tidak menyertakan index.html.');
      }
      if (totalSize > 120 * 1024 * 1024) {
        throw new Error('Ukuran paket data update melebihi batas aman (120 MB).');
      }
      return {
        version: String(parsed.version).trim(),
        builtAt: parsed.builtAt ? String(parsed.builtAt) : undefined,
        fileCount: validFiles.length,
        totalBytes: totalSize,
        files: validFiles,
      };
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(lastError);
}

async function tryFindIdenticalLocalFileAsync(
  relPath: string,
  expectedSha256: string
): Promise<string | null> {
  if (!expectedSha256) return null;
  const bases =
    activeDistDir && activeDistDir !== packagedDistDir
      ? [activeDistDir, packagedDistDir]
      : [packagedDistDir];
  for (const base of bases) {
    if (!base) continue;
    const resolvedBase = path.resolve(base);
    const candidate = path.resolve(resolvedBase, relPath);
    if (!candidate.startsWith(resolvedBase + path.sep)) continue;
    try {
      const st = await fs.promises.stat(candidate);
      if (!st.isFile()) continue;
      const data = await fs.promises.readFile(candidate);
      const hash = crypto
        .createHash('sha256')
        .update(data)
        .digest('hex')
        .toLowerCase();
      if (hash === expectedSha256) return candidate;
    } catch {
      // ignore missing/unreadable files
    }
  }
  return null;
}

ipcMain.handle('paijo:get-install-variant', () => {
  return detectDesktopInstallVariant();
});

ipcMain.handle('paijo:ota-get-state', () => {
  const activeVersion = activeOtaMeta?.version || packagedVersion;
  const canRollback = Boolean(
    activeOtaMeta &&
      (fs.existsSync(path.join(otaPreviousDir, 'index.html')) ||
        fs.existsSync(path.join(packagedDistDir, 'index.html')))
  );
  return {
    packagedVersion,
    activeVersion,
    installVariant: detectDesktopInstallVariant(),
    otaActive: Boolean(activeOtaMeta && activeDistDir === otaCurrentDir),
    sourceOrigin: getSavedOtaSourceOrigin(),
    appliedAt: activeOtaMeta?.appliedAt,
    fileCount: activeOtaMeta?.fileCount,
    totalBytes: activeOtaMeta?.totalBytes,
    canRollback,
  };
});

ipcMain.handle('paijo:ota-set-source', (_event, rawOrigin: string) => {
  const norm = normalizeOtaOrigin(rawOrigin);
  if (!norm) {
    return {
      ok: false,
      error: 'URL server aplikasi harus diawali https:// (atau http://localhost).',
    };
  }
  saveOtaSourceOrigin(norm);
  return { ok: true, origin: norm };
});

ipcMain.handle('paijo:ota-check', async (_event, payload?: { origin?: string }) => {
  const activeVersion = activeOtaMeta?.version || packagedVersion;
  const origin = normalizeOtaOrigin(payload?.origin || '') || getSavedOtaSourceOrigin();
  if (!origin) {
    return {
      ok: false,
      activeVersion,
      updateAvailable: false,
      error: 'URL Server Aplikasi belum diatur.',
    };
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    const manifest = await fetchRemoteOtaManifest(origin, ctrl.signal).finally(() =>
      clearTimeout(timer)
    );
    saveOtaSourceOrigin(origin);
    const cmp = compareSemver(manifest.version, activeVersion);
    const localPackagedManifest = readJsonSafe<OtaManifestPayload>(
      path.join(packagedDistDir, 'ota-manifest.json')
    );
    const activeBuiltAt = activeOtaMeta?.builtAt || localPackagedManifest?.builtAt;
    const sameVersionChanged = (() => {
      if (cmp !== 0) return false;
      if (activeBuiltAt && manifest.builtAt) {
        if (manifest.builtAt === activeBuiltAt) return false;
      }
      if (localPackagedManifest?.files && !activeOtaMeta) {
        const localHashes = new Map(localPackagedManifest.files.map((f) => [f.path, f.sha256]));
        const hasDiff =
          manifest.files.length !== localPackagedManifest.files.length ||
          manifest.files.some((f) => localHashes.get(f.path) !== f.sha256);
        return hasDiff;
      }
      return Boolean(manifest.builtAt && activeBuiltAt && manifest.builtAt !== activeBuiltAt);
    })();
    return {
      ok: true,
      origin,
      activeVersion,
      latestVersion: manifest.version,
      updateAvailable: cmp > 0 || sameVersionChanged,
      sameVersionRebuild: sameVersionChanged,
      builtAt: manifest.builtAt,
      fileCount: manifest.files.length,
      totalBytes: manifest.totalBytes || 0,
    };
  } catch (err) {
    return {
      ok: false,
      origin,
      activeVersion,
      updateAvailable: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

ipcMain.on('paijo:ota-cancel', () => {
  activeOtaCtrl?.abort();
});

ipcMain.handle('paijo:ota-apply', async (_event, payload?: { origin?: string }) => {
  if (activeOtaCtrl) {
    return { ok: false, error: 'Pembaruan langsung sedang berjalan.' };
  }
  const origin = normalizeOtaOrigin(payload?.origin || '') || getSavedOtaSourceOrigin();
  if (!origin) {
    return { ok: false, error: 'Masukkan URL Server Aplikasi (https://...) terlebih dahulu.' };
  }

  const ctrl = new AbortController();
  activeOtaCtrl = ctrl;

  try {
    emitOtaProgress({
      stage: 'checking',
      receivedBytes: 0,
      totalBytes: 0,
      filesDone: 0,
      filesTotal: 0,
    });

    const manifest = await fetchRemoteOtaManifest(origin, ctrl.signal);
    const filesTotal = manifest.files.length;
    const totalBytes = manifest.files.reduce((acc, f) => acc + Math.max(1, f.size), 0);

    await fs.promises.rm(otaStagingDir, { recursive: true, force: true }).catch(() => {});
    await fs.promises.mkdir(otaStagingDir, { recursive: true });

    let receivedBytes = 0;
    let filesDone = 0;
    const resolvedStaging = path.resolve(otaStagingDir);
    const tracker = new SlidingSpeedTracker(2500);
    let lastProgressAt = 0;

    const pushProgress = (currentFile: string, force = false) => {
      const now = Date.now();
      if (!force && now - lastProgressAt < 120) return;
      lastProgressAt = now;
      emitOtaProgress({
        stage: 'downloading',
        receivedBytes: Math.min(totalBytes, receivedBytes),
        totalBytes,
        filesDone,
        filesTotal,
        speedBytesPerSec: tracker.getSpeedBps(),
        currentFile,
        newVersion: manifest.version,
      });
    };

    const remoteQueue: Array<{ entry: OtaManifestFileEntry; destPath: string }> = [];

    // Validate paths & resolve local identical file reuses concurrently first
    let localScanIdx = 0;
    const scanWorkerCount = Math.min(8, manifest.files.length);
    await Promise.all(
      Array.from({ length: scanWorkerCount }, async () => {
        while (true) {
          if (ctrl.signal.aborted) throw new Error('Pembaruan dibatalkan.');
          const i = localScanIdx++;
          if (i >= manifest.files.length) return;
          const entry = manifest.files[i];
          const destPath = path.resolve(resolvedStaging, entry.path);
          if (!destPath.startsWith(resolvedStaging + path.sep)) {
            throw new Error(`Path file tidak aman: ${entry.path}`);
          }
          await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
          const localReuse = await tryFindIdenticalLocalFileAsync(entry.path, entry.sha256);
          if (localReuse) {
            await fs.promises.copyFile(localReuse, destPath);
            receivedBytes += Math.max(1, entry.size);
            filesDone += 1;
            pushProgress(entry.path, false);
          } else {
            remoteQueue.push({ entry, destPath });
          }
        }
      })
    );

    if (filesDone > 0) {
      pushProgress(manifest.files[manifest.files.length - 1]?.path || 'index.html', true);
    }

    // Download remaining/changed files in parallel (up to 8 concurrent HTTP streams over keep-alive)
    if (remoteQueue.length > 0) {
      let qIdx = 0;
      const netWorkers = Math.min(8, remoteQueue.length);
      await Promise.all(
        Array.from({ length: netWorkers }, async () => {
          while (true) {
            if (ctrl.signal.aborted) throw new Error('Pembaruan dibatalkan.');
            const i = qIdx++;
            if (i >= remoteQueue.length) return;
            const { entry, destPath } = remoteQueue[i];
            const encodedPath = entry.path
              .split('/')
              .map((seg) => encodeURIComponent(seg))
              .join('/');
            const fileUrl = `${origin}/${encodedPath}`;

            let lastErr: unknown = null;
            let fileDone = false;
            for (let attempt = 0; attempt < 3; attempt++) {
              let attemptReceived = 0;
              try {
                const res = await fetch(fileUrl, {
                  headers: { 'Cache-Control': 'no-store' },
                  signal: ctrl.signal,
                });
                if (!res.ok) {
                  await res.body?.cancel().catch(() => {});
                  throw new Error(`Gagal mengunduh ${entry.path} (HTTP ${res.status})`);
                }
                const hash = crypto.createHash('sha256');
                const chunks: Buffer[] = [];
                if (!res.body) {
                  const buf = Buffer.from(await res.arrayBuffer());
                  chunks.push(buf);
                  hash.update(buf);
                  attemptReceived += buf.length;
                  receivedBytes += buf.length;
                  tracker.add(buf.length);
                  pushProgress(entry.path, false);
                } else {
                  const reader = res.body.getReader();
                  while (true) {
                    if (ctrl.signal.aborted) {
                      await reader.cancel().catch(() => {});
                      throw new Error('Pembaruan dibatalkan.');
                    }
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (value && value.length > 0) {
                      const b = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
                      chunks.push(b);
                      hash.update(b);
                      attemptReceived += b.length;
                      receivedBytes += b.length;
                      tracker.add(b.length);
                      pushProgress(entry.path, false);
                    }
                  }
                }
                if (entry.sha256) {
                  const actualSha = hash.digest('hex').toLowerCase();
                  if (actualSha !== entry.sha256) {
                    throw new Error(`Verifikasi SHA-256 gagal untuk ${entry.path}`);
                  }
                }
                await fs.promises.writeFile(destPath, Buffer.concat(chunks));
                if (entry.size > attemptReceived) {
                  receivedBytes += entry.size - attemptReceived;
                }
                filesDone += 1;
                pushProgress(entry.path, filesDone === filesTotal);
                fileDone = true;
                break;
              } catch (err) {
                receivedBytes = Math.max(0, receivedBytes - attemptReceived);
                tracker.subtract(attemptReceived);
                if (ctrl.signal.aborted) throw err;
                lastErr = err;
                await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
              }
            }
            if (!fileDone) {
              throw lastErr instanceof Error ? lastErr : new Error(`Gagal mengunduh ${entry.path}`);
            }
          }
        })
      );
    }

    emitOtaProgress({
      stage: 'verifying',
      receivedBytes: totalBytes,
      totalBytes,
      filesDone,
      filesTotal,
      newVersion: manifest.version,
    });

    const stagedIndex = path.join(otaStagingDir, 'index.html');
    if (!fs.existsSync(stagedIndex) || fs.statSync(stagedIndex).size < 100) {
      throw new Error('Paket pembaruan tidak memiliki index.html yang valid.');
    }

    const meta: OtaMetaRecord = {
      version: manifest.version,
      builtAt: manifest.builtAt,
      sourceOrigin: origin,
      appliedAt: new Date().toISOString(),
      fileCount: manifest.files.length,
      totalBytes: manifest.totalBytes || totalBytes,
    };
    await fs.promises.writeFile(
      path.join(otaStagingDir, 'ota-meta.json'),
      JSON.stringify(meta, null, 2),
      'utf8'
    );

    emitOtaProgress({
      stage: 'applying',
      receivedBytes: totalBytes,
      totalBytes,
      filesDone,
      filesTotal,
      newVersion: manifest.version,
    });

    await fs.promises.rm(otaPreviousDir, { recursive: true, force: true }).catch(() => {});
    if (fs.existsSync(otaCurrentDir)) {
      await fs.promises.rename(otaCurrentDir, otaPreviousDir);
    }
    await fs.promises.rename(otaStagingDir, otaCurrentDir);

    activeDistDir = otaCurrentDir;
    activeOtaMeta = meta;
    saveOtaSourceOrigin(origin);
    await session.defaultSession.clearCache().catch(() => {});

    emitOtaProgress({
      stage: 'done',
      receivedBytes: totalBytes,
      totalBytes,
      filesDone,
      filesTotal,
      newVersion: manifest.version,
    });

    return {
      ok: true,
      newVersion: manifest.version,
      fileCount: meta.fileCount,
      totalBytes: meta.totalBytes,
    };
  } catch (err) {
    await fs.promises.rm(otaStagingDir, { recursive: true, force: true }).catch(() => {});
    const msg = err instanceof Error ? err.message : String(err);
    const cancelled = ctrl.signal.aborted || /dibatalkan/i.test(msg);
    emitOtaProgress({
      stage: cancelled ? 'cancelled' : 'error',
      receivedBytes: 0,
      totalBytes: 0,
      filesDone: 0,
      filesTotal: 0,
      error: cancelled ? undefined : msg,
    });
    return { ok: false, error: msg };
  } finally {
    if (activeOtaCtrl === ctrl) {
      activeOtaCtrl = null;
    }
  }
});

ipcMain.handle('paijo:ota-rollback', async () => {
  try {
    await fs.promises.rm(otaCurrentDir, { recursive: true, force: true }).catch(() => {});
    const prevMeta = readJsonSafe<OtaMetaRecord>(path.join(otaPreviousDir, 'ota-meta.json'));
    if (
      prevMeta &&
      fs.existsSync(path.join(otaPreviousDir, 'index.html')) &&
      compareSemver(prevMeta.version, packagedVersion) >= 0
    ) {
      await fs.promises.rename(otaPreviousDir, otaCurrentDir);
      activeDistDir = otaCurrentDir;
      activeOtaMeta = prevMeta;
    } else {
      await fs.promises.rm(otaPreviousDir, { recursive: true, force: true }).catch(() => {});
      activeDistDir = packagedDistDir;
      activeOtaMeta = null;
    }
    await session.defaultSession.clearCache().catch(() => {});
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(localServerOrigin);
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('paijo:reload-app', async () => {
  await session.defaultSession.clearCache().catch(() => {});
  if (mainWindow && !mainWindow.isDestroyed()) {
    await mainWindow.loadURL(localServerOrigin);
  }
});

ipcMain.handle('paijo:relaunch-app', async () => {
  await session.defaultSession.clearCache().catch(() => {});
  const nextArgs = process.argv
    .slice(1)
    .filter((arg) => arg !== '--updated-relaunch')
    .concat(['--updated-relaunch']);
  app.relaunch({ args: nextArgs });
  setTimeout(() => {
    app.exit(0);
  }, 150);
  return { ok: true };
});

process.on('uncaughtException', (err) => {
  console.error('Paijo Clip uncaught exception:', err);
});

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    cleanupStaleUpdaterScripts();
    try {
      await createMainWindow();
    } catch (err) {
      dialog.showErrorBox(
        'Gagal Memulai Paijo Clip',
        err instanceof Error ? err.message : String(err)
      );
      app.quit();
      return;
    }

    app.on('activate', async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        await createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('will-quit', () => {
    void stopEmbeddedLlamaServer();
    if (renderBlockerId !== null && powerSaveBlocker.isStarted(renderBlockerId)) {
      powerSaveBlocker.stop(renderBlockerId);
      renderBlockerId = null;
    }
    if (localServer) {
      try {
        localServer.close();
      } catch {
        // ignore close errors during exit
      }
      localServer = null;
    }
  });
}
