import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type express from 'express';
import {
  decryptSecret,
  encryptSecret,
  ensureDir,
  getVaultBaseDir,
  maskApiKey,
} from './desktopVault';
import type {
  PublishJobRecord,
  SocialAccountSummary,
  SocialOAuthAppStatus,
  SocialPlatformId,
  TikTokCreatorInfo,
} from '../src/types/clipper';

export interface StoredFacebookPage {
  id: string;
  name: string;
  accessToken: string;
  pictureUrl?: string;
}

export interface StoredSocialAccount {
  platform: SocialPlatformId;
  accountId: string;
  displayName: string;
  handle?: string;
  avatarUrl?: string;
  accessToken: string;
  refreshToken?: string;
  tokenExpiresAt?: number;
  scopes: string[];
  pages?: StoredFacebookPage[];
  selectedPageId?: string;
  creatorInfo?: TikTokCreatorInfo;
  connectedAt: number;
  updatedAt: number;
}

export interface SocialOAuthAppCredentials {
  platform: SocialPlatformId;
  clientId: string;
  clientSecret: string;
  updatedAt: number;
}

export interface StoredPublishJob extends PublishJobRecord {
  sessionId: string;
  stagedFilePath?: string;
  stagedMimeType?: string;
  stagedPayloadJson?: string;
}

const RUNTIME_SESSION_SECRET =
  process.env.PAIJO_SOCIAL_SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const VALID_PLATFORMS = new Set<SocialPlatformId>(['youtube', 'facebook', 'tiktok']);

export function isValidSocialPlatform(raw: string): raw is SocialPlatformId {
  return VALID_PLATFORMS.has(raw as SocialPlatformId);
}

// ---------- Signed Session IDs (Web iframe cookie + memory header) ----------

function signSessionId(sid: string): string {
  const mac = crypto
    .createHmac('sha256', RUNTIME_SESSION_SECRET)
    .update(sid)
    .digest('base64url');
  return `${sid}.${mac}`;
}

function verifySignedSessionToken(token: string): string | null {
  const trimmed = String(token || '').trim();
  const dot = trimmed.indexOf('.');
  if (dot <= 0) return null;
  const sid = trimmed.slice(0, dot);
  const sig = trimmed.slice(dot + 1);
  if (!/^[a-zA-Z0-9_-]{12,64}$/.test(sid)) return null;
  const expected = crypto
    .createHmac('sha256', RUNTIME_SESSION_SECRET)
    .update(sid)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return null;
  if (!crypto.timingSafeEqual(a, b)) return null;
  return sid;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function isDesktopClientRequest(req: express.Request): boolean {
  if (process.env.VERCEL) return false;
  const modeHeader = String(req.headers['x-paijo-client-mode'] || '').toLowerCase();
  if (modeHeader === 'desktop') return true;
  if (modeHeader === 'web') return false;
  return Boolean(process.env.PAIJO_USER_DATA || process.env.PAIJO_EXE_DIR);
}

export function resolveOrCreateSocialSession(
  req: express.Request,
  res?: express.Response
): { sessionId: string; signedToken: string } {
  if (isDesktopClientRequest(req)) {
    const desktopSid = 'desktop_primary';
    return { sessionId: desktopSid, signedToken: signSessionId(desktopSid) };
  }

  const headerTok = String(req.headers['x-paijo-social-session'] || '').trim();
  const cookies = parseCookies(req.headers.cookie);
  const cookieTok = cookies['paijo_social_sid'] || '';

  const verifiedSid =
    verifySignedSessionToken(headerTok) || verifySignedSessionToken(cookieTok);

  if (verifiedSid) {
    return {
      sessionId: verifiedSid,
      signedToken: headerTok || cookieTok,
    };
  }

  const newSid = `web_${crypto.randomBytes(16).toString('hex')}`;
  const signedToken = signSessionId(newSid);
  if (res) {
    setSocialSessionCookie(res, signedToken, req);
  }
  return { sessionId: newSid, signedToken };
}

export function setSocialSessionCookie(
  res: express.Response,
  signedToken: string,
  req?: express.Request
): void {
  const isHttps =
    Boolean(req?.secure) ||
    String(req?.headers['x-forwarded-proto'] || '').includes('https') ||
    Boolean(process.env.APP_URL?.startsWith('https://'));

  const parts = [
    `paijo_social_sid=${encodeURIComponent(signedToken)}`,
    'Path=/',
    'HttpOnly',
    'Max-Age=2592000',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

// ---------- OAuth App Credentials (Env + Desktop Vault) ----------

interface EncryptedVaultFile {
  mode: 'os-safeStorage' | 'machine-aes256';
  cipher: string;
  updatedAt: number;
}

function getOAuthAppsVaultPath(): string {
  return path.join(getVaultBaseDir(), 'paijo-social-oauth-apps.json');
}

function getAccountsVaultPath(): string {
  return path.join(getVaultBaseDir(), 'paijo-social-accounts.json');
}

function getJobsStorePath(): string {
  return path.join(getVaultBaseDir(), 'paijo-social-jobs.json');
}

export function getSocialQueueMediaDir(): string {
  const dir = path.join(getVaultBaseDir(), 'social-queue');
  ensureDir(dir);
  return dir;
}

export function resolveSafeQueueFilePath(filename: string): string {
  const baseDir = path.resolve(getSocialQueueMediaDir());
  const cleanName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Path media antrean tidak valid.');
  }
  return resolved;
}

function readEncryptedJsonVault<T>(filePath: string): T | null {
  if (process.env.VERCEL) return null;
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<EncryptedVaultFile>;
    if (!raw.mode || !raw.cipher) return null;
    const plain = decryptSecret(raw.mode, raw.cipher);
    if (!plain) return null;
    return JSON.parse(plain) as T;
  } catch {
    return null;
  }
}

function writeEncryptedJsonVault<T>(filePath: string, data: T): void {
  if (process.env.VERCEL) return;
  const dir = getVaultBaseDir();
  ensureDir(dir);
  const enc = encryptSecret(JSON.stringify(data));
  const payload: EncryptedVaultFile = {
    mode: enc.mode,
    cipher: enc.cipher,
    updatedAt: Date.now(),
  };
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), { mode: 0o600 });
}

let inMemoryDesktopOAuthApps: Partial<Record<SocialPlatformId, SocialOAuthAppCredentials>> | null =
  null;

function loadDesktopOAuthApps(): Partial<Record<SocialPlatformId, SocialOAuthAppCredentials>> {
  if (process.env.VERCEL) return {};
  if (inMemoryDesktopOAuthApps) return inMemoryDesktopOAuthApps;
  const loaded = readEncryptedJsonVault<Partial<Record<SocialPlatformId, SocialOAuthAppCredentials>>>(
    getOAuthAppsVaultPath()
  );
  inMemoryDesktopOAuthApps = loaded || {};
  return inMemoryDesktopOAuthApps;
}

export function getMissingEnvKeysForPlatform(platform: SocialPlatformId): string[] {
  if (platform === 'youtube') {
    const missing: string[] = [];
    if (!process.env.YOUTUBE_OAUTH_CLIENT_ID?.trim()) missing.push('YOUTUBE_OAUTH_CLIENT_ID');
    if (!process.env.YOUTUBE_OAUTH_CLIENT_SECRET?.trim()) missing.push('YOUTUBE_OAUTH_CLIENT_SECRET');
    return missing;
  }
  if (platform === 'facebook') {
    const missing: string[] = [];
    if (!process.env.FACEBOOK_APP_ID?.trim()) missing.push('FACEBOOK_APP_ID');
    if (!process.env.FACEBOOK_APP_SECRET?.trim()) missing.push('FACEBOOK_APP_SECRET');
    return missing;
  }
  const missing: string[] = [];
  if (!process.env.TIKTOK_CLIENT_KEY?.trim()) missing.push('TIKTOK_CLIENT_KEY');
  if (!process.env.TIKTOK_CLIENT_SECRET?.trim()) missing.push('TIKTOK_CLIENT_SECRET');
  return missing;
}

export function getPlatformOAuthCredentials(
  platform: SocialPlatformId,
  allowDesktopVault: boolean
): { clientId: string; clientSecret: string; source: 'env' | 'vault' | 'none' } {
  const envPair =
    platform === 'youtube'
      ? {
          clientId: String(process.env.YOUTUBE_OAUTH_CLIENT_ID || '').trim(),
          clientSecret: String(process.env.YOUTUBE_OAUTH_CLIENT_SECRET || '').trim(),
        }
      : platform === 'facebook'
        ? {
            clientId: String(process.env.FACEBOOK_APP_ID || '').trim(),
            clientSecret: String(process.env.FACEBOOK_APP_SECRET || '').trim(),
          }
        : {
            clientId: String(process.env.TIKTOK_CLIENT_KEY || '').trim(),
            clientSecret: String(process.env.TIKTOK_CLIENT_SECRET || '').trim(),
          };

  if (envPair.clientId && envPair.clientSecret) {
    return { ...envPair, source: 'env' };
  }

  if (allowDesktopVault && !process.env.VERCEL) {
    const vaultEntry = loadDesktopOAuthApps()[platform];
    if (vaultEntry?.clientId && vaultEntry?.clientSecret) {
      return {
        clientId: vaultEntry.clientId,
        clientSecret: vaultEntry.clientSecret,
        source: 'vault',
      };
    }
  }

  return { clientId: '', clientSecret: '', source: 'none' };
}

export function saveDesktopOAuthAppCredentials(
  platform: SocialPlatformId,
  clientId: string,
  clientSecret: string
): void {
  if (process.env.VERCEL) {
    throw new Error('Di mode Web/Vercel, atur kredensial OAuth melalui Environment Variables server.');
  }
  const idClean = String(clientId || '').trim();
  const secretClean = String(clientSecret || '').trim();
  if (idClean.length < 6 || secretClean.length < 6) {
    throw new Error('Client ID / App ID dan Client Secret tidak valid.');
  }
  const current = { ...loadDesktopOAuthApps() };
  current[platform] = {
    platform,
    clientId: idClean,
    clientSecret: secretClean,
    updatedAt: Date.now(),
  };
  inMemoryDesktopOAuthApps = current;
  writeEncryptedJsonVault(getOAuthAppsVaultPath(), current);
}

export function clearDesktopOAuthAppCredentials(platform: SocialPlatformId): void {
  if (process.env.VERCEL) return;
  const current = { ...loadDesktopOAuthApps() };
  delete current[platform];
  inMemoryDesktopOAuthApps = current;
  writeEncryptedJsonVault(getOAuthAppsVaultPath(), current);
}

export function resolvePublicOrigin(req: express.Request): string {
  if (isDesktopClientRequest(req)) {
    const host = req.get('host') || '127.0.0.1:3000';
    return `${req.protocol || 'http'}://${host}`.replace(/\/+$/, '');
  }
  const envUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return envUrl;
  }
  const fwdProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const fwdHost = String(req.headers['x-forwarded-host'] || req.get('host') || '')
    .split(',')[0]
    .trim();
  if (fwdHost) {
    return `${fwdProto}://${fwdHost}`.replace(/\/+$/, '');
  }
  return 'http://localhost:3000';
}

export function getPlatformOAuthCallbackUrl(
  req: express.Request,
  platform: SocialPlatformId
): string {
  return `${resolvePublicOrigin(req)}/api/social/oauth/callback/${platform}`;
}

export function getSocialOAuthAppsStatus(
  req: express.Request,
  allowDesktopVault: boolean
): SocialOAuthAppStatus[] {
  const platforms: SocialPlatformId[] = ['youtube', 'facebook', 'tiktok'];
  return platforms.map((platform) => {
    const creds = getPlatformOAuthCredentials(platform, allowDesktopVault);
    return {
      platform,
      configured: creds.source !== 'none',
      source: creds.source,
      maskedClientId: creds.clientId ? maskApiKey(creds.clientId) : '',
      callbackUrl: getPlatformOAuthCallbackUrl(req, platform),
    };
  });
}

// ---------- Social Account Token Store (Per Session + Encrypted Desktop Vault) ----------

type SessionAccountBucket = Partial<Record<SocialPlatformId, StoredSocialAccount>>;
const sessionAccountsMap = new Map<string, SessionAccountBucket>();
let desktopAccountsLoaded = false;

function ensureDesktopAccountsLoaded(): void {
  if (desktopAccountsLoaded || process.env.VERCEL) return;
  desktopAccountsLoaded = true;
  const loaded = readEncryptedJsonVault<SessionAccountBucket>(getAccountsVaultPath());
  if (loaded) {
    sessionAccountsMap.set('desktop_primary', loaded);
  }
}

function persistDesktopAccountsIfNeeded(sessionId: string): void {
  if (process.env.VERCEL || sessionId !== 'desktop_primary') return;
  const bucket = sessionAccountsMap.get('desktop_primary') || {};
  writeEncryptedJsonVault(getAccountsVaultPath(), bucket);
}

export function getStoredSocialAccount(
  sessionId: string,
  platform: SocialPlatformId
): StoredSocialAccount | null {
  if (sessionId === 'desktop_primary') ensureDesktopAccountsLoaded();
  const bucket = sessionAccountsMap.get(sessionId);
  return bucket?.[platform] ? { ...bucket[platform]! } : null;
}

export function saveStoredSocialAccount(
  sessionId: string,
  account: StoredSocialAccount
): void {
  if (sessionId === 'desktop_primary') ensureDesktopAccountsLoaded();
  const current = sessionAccountsMap.get(sessionId) || {};
  current[account.platform] = { ...account };
  sessionAccountsMap.set(sessionId, current);
  persistDesktopAccountsIfNeeded(sessionId);
}

export function removeStoredSocialAccount(
  sessionId: string,
  platform: SocialPlatformId
): void {
  if (sessionId === 'desktop_primary') ensureDesktopAccountsLoaded();
  const current = sessionAccountsMap.get(sessionId);
  if (current) {
    delete current[platform];
    sessionAccountsMap.set(sessionId, current);
    persistDesktopAccountsIfNeeded(sessionId);
  }
}

export function setStoredFacebookSelectedPage(
  sessionId: string,
  pageId: string
): StoredSocialAccount | null {
  const acc = getStoredSocialAccount(sessionId, 'facebook');
  if (!acc) return null;
  const exists = acc.pages?.some((p) => p.id === pageId);
  if (!exists) {
    throw new Error('Facebook Page tidak ditemukan di akun ini.');
  }
  acc.selectedPageId = pageId;
  acc.updatedAt = Date.now();
  saveStoredSocialAccount(sessionId, acc);
  return acc;
}

export function getSocialAccountsSummary(
  sessionId: string,
  allowDesktopVault: boolean
): SocialAccountSummary[] {
  const platforms: SocialPlatformId[] = ['youtube', 'facebook', 'tiktok'];
  return platforms.map((platform) => {
    const creds = getPlatformOAuthCredentials(platform, allowDesktopVault);
    const missingEnvKeys = creds.source === 'none' ? getMissingEnvKeysForPlatform(platform) : [];
    const acc = getStoredSocialAccount(sessionId, platform);
    if (!acc) {
      return {
        platform,
        connected: false,
        oauthAppConfigured: creds.source !== 'none',
        missingEnvKeys,
      };
    }
    return {
      platform,
      connected: true,
      oauthAppConfigured: creds.source !== 'none',
      missingEnvKeys,
      accountId: acc.accountId,
      displayName: acc.displayName,
      handle: acc.handle,
      avatarUrl: acc.avatarUrl,
      scopes: acc.scopes,
      tokenExpiresAt: acc.tokenExpiresAt,
      pages: acc.pages?.map((p) => ({
        id: p.id,
        name: p.name,
        pictureUrl: p.pictureUrl,
      })),
      selectedPageId: acc.selectedPageId,
      creatorInfo: acc.creatorInfo,
      connectedAt: acc.connectedAt,
    };
  });
}

// ---------- Persistent Publish Jobs & TikTok Queue ----------

const jobsById = new Map<string, StoredPublishJob>();
let jobsLoadedFromDisk = false;

function ensureJobsLoaded(): void {
  if (jobsLoadedFromDisk || process.env.VERCEL) return;
  jobsLoadedFromDisk = true;
  try {
    const filePath = getJobsStorePath();
    if (!fs.existsSync(filePath)) return;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as StoredPublishJob[];
    if (!Array.isArray(raw)) return;
    const now = Date.now();
    let changed = false;
    for (const item of raw) {
      if (!item?.id) continue;
      // If a queued local job was missed by >15 minutes while app was closed, mark it 'missed'
      if (
        item.status === 'queued' &&
        item.executionType === 'local_queue' &&
        typeof item.scheduledForMs === 'number' &&
        item.scheduledForMs < now - 15 * 60 * 1000
      ) {
        item.status = 'missed';
        item.stageText = 'Jadwal terlewat saat aplikasi nonaktif';
        item.updatedAt = now;
        changed = true;
      } else if (item.status === 'uploading' || item.status === 'converting') {
        item.status = 'failed';
        item.errorMessage = 'Proses terhenti karena aplikasi ditutup sebelum selesai.';
        item.stageText = 'Terhenti saat restart';
        item.updatedAt = now;
        changed = true;
      }
      jobsById.set(item.id, item);
    }
    if (changed) persistJobsToDisk();
  } catch {
    // start with clean job list if file unreadable
  }
}

function persistJobsToDisk(): void {
  if (process.env.VERCEL) return;
  try {
    const dir = getVaultBaseDir();
    ensureDir(dir);
    const list = Array.from(jobsById.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 200);
    fs.writeFileSync(getJobsStorePath(), JSON.stringify(list, null, 2));
  } catch {
    // non-fatal
  }
}

export function toPublicPublishJob(job: StoredPublishJob): PublishJobRecord {
  return {
    id: job.id,
    batchId: job.batchId,
    clipId: job.clipId,
    clipLabel: job.clipLabel,
    filename: job.filename,
    thumbnailDataUrl: job.thumbnailDataUrl,
    platform: job.platform,
    executionType: job.executionType,
    status: job.status,
    progressPct: job.progressPct,
    stageText: job.stageText,
    scheduledForMs: job.scheduledForMs,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    publishedVideoId: job.publishedVideoId,
    publishedUrl: job.publishedUrl,
    errorMessage: job.errorMessage,
    retryCount: job.retryCount,
    draftSnapshot: job.draftSnapshot,
  };
}

export function listSessionPublishJobs(sessionId: string): PublishJobRecord[] {
  ensureJobsLoaded();
  return Array.from(jobsById.values())
    .filter((j) => j.sessionId === sessionId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(toPublicPublishJob);
}

export function getStoredPublishJob(jobId: string): StoredPublishJob | null {
  ensureJobsLoaded();
  return jobsById.get(jobId) || null;
}

export function upsertStoredPublishJob(job: StoredPublishJob): void {
  ensureJobsLoaded();
  jobsById.set(job.id, { ...job, updatedAt: Date.now() });
  persistJobsToDisk();
}

export function getDueQueuedJobs(nowMs: number): StoredPublishJob[] {
  ensureJobsLoaded();
  const due: StoredPublishJob[] = [];
  for (const job of jobsById.values()) {
    if (
      job.status === 'queued' &&
      job.executionType === 'local_queue' &&
      typeof job.scheduledForMs === 'number' &&
      job.scheduledForMs <= nowMs
    ) {
      due.push({ ...job });
    }
  }
  return due.sort((a, b) => (a.scheduledForMs || 0) - (b.scheduledForMs || 0));
}

export function deleteStoredStagedFile(job: StoredPublishJob): void {
  if (!job.stagedFilePath) return;
  try {
    const baseDir = path.resolve(getSocialQueueMediaDir());
    const resolved = path.resolve(job.stagedFilePath);
    if (resolved.startsWith(baseDir + path.sep) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // ignore cleanup failure
  }
}
