import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { probeSystemAiBinaries } from './localAi';
import {
  getPlatformOAuthCredentials,
  getStoredSocialAccount,
  saveStoredSocialAccount,
  type StoredFacebookPage,
  type StoredSocialAccount,
} from './socialVault';
import type { SocialPlatformId, TikTokCreatorInfo } from '../src/types/clipper';

const execFileAsync = promisify(execFile);

function assertHttpsUploadUrl(rawUrl: string, label: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      throw new Error(`${label} tidak menggunakan protokol HTTPS yang aman.`);
    }
    return parsed.toString();
  } catch (err) {
    if (err instanceof Error && err.message.includes('HTTPS')) throw err;
    throw new Error(`${label} tidak valid.`);
  }
}

export interface OAuthPendingState {
  state: string;
  platform: SocialPlatformId;
  sessionId: string;
  signedSessionToken: string;
  redirectUri: string;
  codeVerifier?: string;
  createdAt: number;
}

const pendingOAuthStates = new Map<string, OAuthPendingState>();

function pruneExpiredOAuthStates(): void {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [k, v] of pendingOAuthStates.entries()) {
    if (v.createdAt < cutoff) {
      pendingOAuthStates.delete(k);
    }
  }
}

export function createOAuthPendingState(params: {
  platform: SocialPlatformId;
  sessionId: string;
  signedSessionToken: string;
  redirectUri: string;
}): { state: string; codeChallenge?: string } {
  pruneExpiredOAuthStates();
  const state = crypto.randomBytes(24).toString('base64url');
  let codeVerifier: string | undefined;
  let codeChallenge: string | undefined;
  if (params.platform === 'tiktok') {
    codeVerifier = crypto.randomBytes(32).toString('base64url');
    codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  }
  pendingOAuthStates.set(state, {
    state,
    platform: params.platform,
    sessionId: params.sessionId,
    signedSessionToken: params.signedSessionToken,
    redirectUri: params.redirectUri,
    codeVerifier,
    createdAt: Date.now(),
  });
  return { state, codeChallenge };
}

export function consumeOAuthPendingState(
  state: string,
  platform: SocialPlatformId
): OAuthPendingState | null {
  pruneExpiredOAuthStates();
  const clean = String(state || '').trim();
  if (!clean) return null;
  const entry = pendingOAuthStates.get(clean);
  if (!entry || entry.platform !== platform) return null;
  pendingOAuthStates.delete(clean);
  return entry;
}

export function buildOAuthAuthorizationUrl(params: {
  platform: SocialPlatformId;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge?: string;
}): string {
  const { platform, clientId, redirectUri, state, codeChallenge } = params;

  if (platform === 'youtube') {
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    u.searchParams.set('client_id', clientId);
    u.searchParams.set('redirect_uri', redirectUri);
    u.searchParams.set('response_type', 'code');
    u.searchParams.set(
      'scope',
      'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly'
    );
    u.searchParams.set('access_type', 'offline');
    u.searchParams.set('prompt', 'consent');
    u.searchParams.set('include_granted_scopes', 'true');
    u.searchParams.set('state', state);
    return u.toString();
  }

  if (platform === 'facebook') {
    const u = new URL('https://www.facebook.com/v21.0/dialog/oauth');
    u.searchParams.set('client_id', clientId);
    u.searchParams.set('redirect_uri', redirectUri);
    u.searchParams.set('response_type', 'code');
    u.searchParams.set(
      'scope',
      'pages_show_list,pages_read_engagement,pages_manage_posts,publish_video'
    );
    u.searchParams.set('state', state);
    return u.toString();
  }

  const u = new URL('https://www.tiktok.com/v2/auth/authorize/');
  u.searchParams.set('client_key', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'user.info.basic,video.publish,video.upload');
  u.searchParams.set('state', state);
  if (codeChallenge) {
    u.searchParams.set('code_challenge', codeChallenge);
    u.searchParams.set('code_challenge_method', 'S256');
  }
  return u.toString();
}

async function fetchTikTokCreatorInfo(accessToken: string): Promise<TikTokCreatorInfo | undefined> {
  try {
    const res = await fetch('https://open.tiktokapis.com/v2/post/publish/creator_info/query/', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({}),
    });
    const json = (await res.json()) as {
      data?: {
        creator_nickname?: string;
        creator_username?: string;
        privacy_level_options?: string[];
        comment_disabled?: boolean;
        duet_disabled?: boolean;
        stitch_disabled?: boolean;
        max_video_post_duration_sec?: number;
      };
    };
    if (!res.ok || !json.data) return undefined;
    return {
      creatorNickname: json.data.creator_nickname,
      creatorUsername: json.data.creator_username,
      privacyLevelOptions: Array.isArray(json.data.privacy_level_options)
        ? json.data.privacy_level_options
        : ['SELF_ONLY'],
      commentDisabled: Boolean(json.data.comment_disabled),
      duetDisabled: Boolean(json.data.duet_disabled),
      stitchDisabled: Boolean(json.data.stitch_disabled),
      maxVideoPostDurationSec: Number(json.data.max_video_post_duration_sec) || 180,
    };
  } catch {
    return undefined;
  }
}

export async function exchangeOAuthCodeForAccount(params: {
  platform: SocialPlatformId;
  code: string;
  redirectUri: string;
  codeVerifier?: string;
  allowDesktopVault: boolean;
}): Promise<StoredSocialAccount> {
  const { platform, code, redirectUri, codeVerifier, allowDesktopVault } = params;
  const creds = getPlatformOAuthCredentials(platform, allowDesktopVault);
  if (!creds.clientId || !creds.clientSecret) {
    throw new Error(`Kredensial OAuth ${platform} belum dikonfigurasi.`);
  }

  const now = Date.now();

  if (platform === 'youtube') {
    const body = new URLSearchParams({
      code,
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
    const tokRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const tokJson = (await tokRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokRes.ok || !tokJson.access_token) {
      throw new Error(tokJson.error_description || tokJson.error || 'Gagal menukar token Google OAuth.');
    }

    const chRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      {
        headers: { Authorization: `Bearer ${tokJson.access_token}` },
      }
    );
    const chJson = (await chRes.json()) as {
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          customUrl?: string;
          thumbnails?: { default?: { url?: string }; medium?: { url?: string } };
        };
      }>;
    };
    const ch = chJson.items?.[0];
    return {
      platform: 'youtube',
      accountId: ch?.id || 'youtube-channel',
      displayName: ch?.snippet?.title || 'YouTube Channel',
      handle: ch?.snippet?.customUrl || undefined,
      avatarUrl: ch?.snippet?.thumbnails?.medium?.url || ch?.snippet?.thumbnails?.default?.url,
      accessToken: tokJson.access_token,
      refreshToken: tokJson.refresh_token,
      tokenExpiresAt: now + (Number(tokJson.expires_in) || 3600) * 1000,
      scopes: String(tokJson.scope || '')
        .split(/\s+/)
        .filter(Boolean),
      connectedAt: now,
      updatedAt: now,
    };
  }

  if (platform === 'facebook') {
    const tokUrl = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
    tokUrl.searchParams.set('client_id', creds.clientId);
    tokUrl.searchParams.set('redirect_uri', redirectUri);
    tokUrl.searchParams.set('client_secret', creds.clientSecret);
    tokUrl.searchParams.set('code', code);

    const tokRes = await fetch(tokUrl.toString());
    const tokJson = (await tokRes.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: { message?: string };
    };
    if (!tokRes.ok || !tokJson.access_token) {
      throw new Error(tokJson.error?.message || 'Gagal menukar token Facebook OAuth.');
    }

    // Exchange for long-lived user token (60 days)
    let userToken = tokJson.access_token;
    let expiresIn = Number(tokJson.expires_in) || 3600;
    try {
      const llUrl = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
      llUrl.searchParams.set('grant_type', 'fb_exchange_token');
      llUrl.searchParams.set('client_id', creds.clientId);
      llUrl.searchParams.set('client_secret', creds.clientSecret);
      llUrl.searchParams.set('fb_exchange_token', userToken);
      const llRes = await fetch(llUrl.toString());
      const llJson = (await llRes.json()) as { access_token?: string; expires_in?: number };
      if (llRes.ok && llJson.access_token) {
        userToken = llJson.access_token;
        if (llJson.expires_in) expiresIn = Number(llJson.expires_in);
      }
    } catch {
      // Keep short-lived token if exchange unavailable
    }

    const meRes = await fetch(
      `https://graph.facebook.com/v21.0/me?fields=id,name,picture.type(normal)&access_token=${encodeURIComponent(userToken)}`
    );
    const meJson = (await meRes.json()) as {
      id?: string;
      name?: string;
      picture?: { data?: { url?: string } };
    };

    const pagesRes = await fetch(
      `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,picture.type(normal)&access_token=${encodeURIComponent(userToken)}`
    );
    const pagesJson = (await pagesRes.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        access_token?: string;
        picture?: { data?: { url?: string } };
      }>;
    };
    const pages: StoredFacebookPage[] = (pagesJson.data || [])
      .filter((p) => p.id && p.name && p.access_token)
      .map((p) => ({
        id: String(p.id),
        name: String(p.name),
        accessToken: String(p.access_token),
        pictureUrl: p.picture?.data?.url,
      }));

    if (pages.length === 0) {
      throw new Error(
        'Akun Facebook tidak memiliki Facebook Page dengan izin kelola posting. Buat/pilih minimal 1 Facebook Page saat login.'
      );
    }

    return {
      platform: 'facebook',
      accountId: meJson.id || pages[0].id,
      displayName: meJson.name || pages[0].name,
      avatarUrl: meJson.picture?.data?.url || pages[0].pictureUrl,
      accessToken: userToken,
      tokenExpiresAt: now + expiresIn * 1000,
      scopes: ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'publish_video'],
      pages,
      selectedPageId: pages[0].id,
      connectedAt: now,
      updatedAt: now,
    };
  }

  // TikTok OAuth v2
  const formBody = new URLSearchParams({
    client_key: creds.clientId,
    client_secret: creds.clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
  });
  const tokRes = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
  });
  const tokJson = (await tokRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    open_id?: string;
    scope?: string;
    error_description?: string;
    error?: string;
  };
  if (!tokRes.ok || !tokJson.access_token) {
    throw new Error(tokJson.error_description || tokJson.error || 'Gagal menukar token TikTok OAuth.');
  }

  let displayName = 'TikTok Creator';
  let handle: string | undefined;
  let avatarUrl: string | undefined;
  try {
    const infoRes = await fetch(
      'https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,avatar_url,username',
      {
        headers: { Authorization: `Bearer ${tokJson.access_token}` },
      }
    );
    const infoJson = (await infoRes.json()) as {
      data?: { user?: { display_name?: string; username?: string; avatar_url?: string } };
    };
    const u = infoJson.data?.user;
    if (u?.display_name) displayName = u.display_name;
    if (u?.username) handle = `@${u.username.replace(/^@/, '')}`;
    if (u?.avatar_url) avatarUrl = u.avatar_url;
  } catch {
    // Fallback to creator_info below
  }

  const creatorInfo = await fetchTikTokCreatorInfo(tokJson.access_token);
  if (creatorInfo?.creatorNickname && displayName === 'TikTok Creator') {
    displayName = creatorInfo.creatorNickname;
  }
  if (!handle && creatorInfo?.creatorUsername) {
    handle = `@${creatorInfo.creatorUsername.replace(/^@/, '')}`;
  }

  return {
    platform: 'tiktok',
    accountId: tokJson.open_id || 'tiktok-user',
    displayName,
    handle,
    avatarUrl,
    accessToken: tokJson.access_token,
    refreshToken: tokJson.refresh_token,
    tokenExpiresAt: now + (Number(tokJson.expires_in) || 86400) * 1000,
    scopes: String(tokJson.scope || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    creatorInfo,
    connectedAt: now,
    updatedAt: now,
  };
}

export async function ensureFreshSocialAccount(
  sessionId: string,
  platform: SocialPlatformId,
  allowDesktopVault: boolean
): Promise<StoredSocialAccount> {
  const acc = getStoredSocialAccount(sessionId, platform);
  if (!acc) {
    throw new Error(`Akun ${platform.toUpperCase()} belum terhubung. Hubungkan via OAuth terlebih dahulu.`);
  }

  const expiresSoon =
    typeof acc.tokenExpiresAt === 'number' && acc.tokenExpiresAt - Date.now() < 5 * 60 * 1000;

  if (!expiresSoon) {
    return acc;
  }

  const creds = getPlatformOAuthCredentials(platform, allowDesktopVault);
  if (!creds.clientId || !creds.clientSecret || !acc.refreshToken) {
    return acc;
  }

  if (platform === 'youtube') {
    const body = new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: acc.refreshToken,
      grant_type: 'refresh_token',
    });
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json = (await res.json()) as { access_token?: string; expires_in?: number };
    if (res.ok && json.access_token) {
      acc.accessToken = json.access_token;
      acc.tokenExpiresAt = Date.now() + (Number(json.expires_in) || 3600) * 1000;
      acc.updatedAt = Date.now();
      saveStoredSocialAccount(sessionId, acc);
    }
  } else if (platform === 'tiktok') {
    const body = new URLSearchParams({
      client_key: creds.clientId,
      client_secret: creds.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: acc.refreshToken,
    });
    const res = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (res.ok && json.access_token) {
      acc.accessToken = json.access_token;
      if (json.refresh_token) acc.refreshToken = json.refresh_token;
      acc.tokenExpiresAt = Date.now() + (Number(json.expires_in) || 86400) * 1000;
      acc.updatedAt = Date.now();
      saveStoredSocialAccount(sessionId, acc);
    }
  }

  return acc;
}

// ---------- Format Helper: Convert WebM -> MP4 when needed ----------

export async function ensureMp4VideoFile(
  inputPath: string,
  mimeType: string
): Promise<{ filePath: string; cleanupTemp: boolean }> {
  const ext = path.extname(inputPath).toLowerCase();
  const isMp4 = ext === '.mp4' || /video\/mp4/i.test(mimeType);
  if (isMp4) {
    return { filePath: inputPath, cleanupTemp: false };
  }

  const bins = await probeSystemAiBinaries();
  const ffmpegCmd = bins.ffmpeg.available ? bins.ffmpeg.command : undefined;
  if (!ffmpegCmd) {
    throw new Error(
      'Facebook Reels dan TikTok mewajibkan format MP4 (H.264/AAC), tetapi file ini berformat WebM dan FFmpeg belum terpasang. Pilih format ekspor MP4 di Studio atau pasang FFmpeg di Pengaturan Add-on Desktop.'
    );
  }

  const outPath = `${inputPath}.converted.mp4`;
  await execFileAsync(
    ffmpegCmd,
    [
      '-y',
      '-i',
      inputPath,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-movflags',
      '+faststart',
      outPath,
    ],
    { maxBuffer: 8 * 1024 * 1024 }
  );

  if (!fs.existsSync(outPath)) {
    throw new Error('Konversi video WebM ke MP4 gagal menghasilkan file keluaran.');
  }

  return { filePath: outPath, cleanupTemp: true };
}

// ---------- Platform Uploaders ----------

export async function uploadToYouTubeShorts(params: {
  account: StoredSocialAccount;
  filePath: string;
  mimeType: string;
  title: string;
  description: string;
  tags: string[];
  privacyStatus: 'public' | 'unlisted' | 'private';
  categoryId: string;
  scheduledIso?: string;
  onProgress?: (pct: number, stageText: string) => void;
}): Promise<{ videoId: string; url: string }> {
  const {
    account,
    filePath,
    mimeType,
    title,
    description,
    tags,
    privacyStatus,
    categoryId,
    scheduledIso,
    onProgress,
  } = params;

  const stat = fs.statSync(filePath);
  const totalBytes = stat.size;
  if (totalBytes <= 0) {
    throw new Error('File video kosong.');
  }

  const isScheduled = Boolean(scheduledIso);
  const bodyPayload = {
    snippet: {
      title: String(title || 'Paijo Clip Short').slice(0, 100),
      description: String(description || '').slice(0, 4800),
      tags: (tags || []).slice(0, 15).map((t) => String(t).replace(/^#/, '').slice(0, 40)),
      categoryId: String(categoryId || '22'),
    },
    status: {
      privacyStatus: isScheduled ? 'private' : privacyStatus,
      ...(isScheduled ? { publishAt: scheduledIso } : {}),
      selfDeclaredMadeForKids: false,
    },
  };

  onProgress?.(5, 'Menginisiasi sesi unggah YouTube…');

  const initRes = await fetch(
    'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${account.accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(totalBytes),
        'X-Upload-Content-Type': mimeType || 'video/mp4',
      },
      body: JSON.stringify(bodyPayload),
    }
  );

  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => '');
    throw new Error(`YouTube init error (${initRes.status}): ${errText.slice(0, 240)}`);
  }

  const rawUploadUrl = initRes.headers.get('location');
  if (!rawUploadUrl) {
    throw new Error('YouTube tidak mengembalikan URL unggahan resumable.');
  }
  const uploadUrl = assertHttpsUploadUrl(rawUploadUrl, 'URL unggahan YouTube');

  const chunkSize = 8 * 1024 * 1024;
  const fd = fs.openSync(filePath, 'r');
  let offset = 0;
  let uploadedResult: { id?: string } = {};

  try {
    while (offset < totalBytes) {
      const len = Math.min(chunkSize, totalBytes - offset);
      const buf = Buffer.allocUnsafe(len);
      fs.readSync(fd, buf, 0, len, offset);
      const end = offset + len - 1;

      const putRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Length': String(len),
          'Content-Range': `bytes ${offset}-${end}/${totalBytes}`,
          'Content-Type': mimeType || 'video/mp4',
        },
        body: new Uint8Array(buf),
      });

      if (putRes.status === 308) {
        offset += len;
        const pct = Math.min(95, Math.round((offset / totalBytes) * 90) + 5);
        onProgress?.(pct, `Mengunggah ke YouTube (${pct}%)…`);
        continue;
      }

      if (!putRes.ok) {
        const errText = await putRes.text().catch(() => '');
        throw new Error(`YouTube chunk upload error (${putRes.status}): ${errText.slice(0, 240)}`);
      }

      uploadedResult = (await putRes.json()) as { id?: string };
      offset = totalBytes;
    }
  } finally {
    fs.closeSync(fd);
  }

  const videoId = String(uploadedResult.id || '');
  if (!videoId) {
    throw new Error('Unggahan selesai tetapi ID video YouTube tidak diterima.');
  }

  onProgress?.(100, isScheduled ? 'Terjadwal native di YouTube' : 'Berhasil terbit di YouTube');
  return {
    videoId,
    url: `https://youtube.com/shorts/${videoId}`,
  };
}

export async function uploadToFacebookPage(params: {
  account: StoredSocialAccount;
  filePath: string;
  mimeType: string;
  format: 'reels' | 'video';
  title: string;
  caption: string;
  scheduledUnixSec?: number;
  onProgress?: (pct: number, stageText: string) => void;
}): Promise<{ videoId: string; url: string }> {
  const { account, filePath, mimeType, format, title, caption, scheduledUnixSec, onProgress } =
    params;

  const page =
    account.pages?.find((p) => p.id === account.selectedPageId) || account.pages?.[0];
  if (!page) {
    throw new Error('Tidak ada Facebook Page aktif. Pilih Page tujuan pada panel Akun Terhubung.');
  }

  onProgress?.(8, 'Menyiapkan video MP4 untuk Facebook…');
  const prepared = await ensureMp4VideoFile(filePath, mimeType);

  try {
    const stat = fs.statSync(prepared.filePath);
    const videoBuffer = fs.readFileSync(prepared.filePath);
    const isScheduled = Boolean(scheduledUnixSec);

    if (format === 'reels') {
      onProgress?.(20, 'Menginisiasi sesi Facebook Reels…');
      const startForm = new URLSearchParams({
        upload_phase: 'start',
        access_token: page.accessToken,
      });
      const startRes = await fetch(`https://graph.facebook.com/v21.0/${page.id}/video_reels`, {
        method: 'POST',
        body: startForm,
      });
      const startJson = (await startRes.json()) as {
        video_id?: string;
        upload_url?: string;
        error?: { message?: string };
      };
      if (!startRes.ok || !startJson.video_id || !startJson.upload_url) {
        throw new Error(startJson.error?.message || 'Gagal menginisiasi Facebook Reels.');
      }

      const safeFbUploadUrl = assertHttpsUploadUrl(
        startJson.upload_url,
        'URL unggahan Facebook Reels'
      );
      onProgress?.(45, 'Mengunggah video ke Facebook Reels…');
      const upRes = await fetch(safeFbUploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `OAuth ${page.accessToken}`,
          offset: '0',
          file_size: String(stat.size),
          'Content-Type': 'application/octet-stream',
        },
        body: new Uint8Array(videoBuffer),
      });
      const upJson = (await upRes.json().catch(() => ({}))) as {
        success?: boolean;
        error?: { message?: string };
      };
      if (!upRes.ok || upJson.error) {
        throw new Error(upJson.error?.message || `Facebook Reels transfer error (${upRes.status}).`);
      }

      onProgress?.(85, isScheduled ? 'Menjadwalkan Facebook Reels…' : 'Mempublikasikan Facebook Reels…');
      const finishParams = new URLSearchParams({
        access_token: page.accessToken,
        upload_phase: 'finish',
        video_id: startJson.video_id,
        description: caption.slice(0, 2200),
        video_state: isScheduled ? 'SCHEDULED' : 'PUBLISHED',
        ...(isScheduled && scheduledUnixSec
          ? { scheduled_publish_time: String(scheduledUnixSec) }
          : {}),
      });
      const finishRes = await fetch(
        `https://graph.facebook.com/v21.0/${page.id}/video_reels?${finishParams.toString()}`,
        { method: 'POST' }
      );
      const finishJson = (await finishRes.json()) as {
        success?: boolean;
        error?: { message?: string };
      };
      if (!finishRes.ok || finishJson.error) {
        throw new Error(
          finishJson.error?.message || 'Gagal menyelesaikan publikasi Facebook Reels.'
        );
      }

      onProgress?.(
        100,
        isScheduled ? 'Terjadwal native di Facebook Reels' : 'Berhasil terbit di Facebook Reels'
      );
      return {
        videoId: startJson.video_id,
        url: `https://www.facebook.com/reel/${startJson.video_id}`,
      };
    }

    // Standard Facebook Page Video (full native scheduled_publish_time support)
    onProgress?.(35, 'Mengunggah Video Facebook Page…');
    const fd = new FormData();
    fd.append('access_token', page.accessToken);
    if (title) fd.append('title', title.slice(0, 255));
    if (caption) fd.append('description', caption.slice(0, 5000));
    if (isScheduled && scheduledUnixSec) {
      fd.append('published', 'false');
      fd.append('scheduled_publish_time', String(scheduledUnixSec));
    } else {
      fd.append('published', 'true');
    }
    fd.append(
      'source',
      new Blob([new Uint8Array(videoBuffer)], { type: 'video/mp4' }),
      path.basename(prepared.filePath)
    );

    const vidRes = await fetch(`https://graph-video.facebook.com/v21.0/${page.id}/videos`, {
      method: 'POST',
      body: fd,
    });
    const vidJson = (await vidRes.json()) as {
      id?: string;
      error?: { message?: string };
    };
    if (!vidRes.ok || !vidJson.id) {
      throw new Error(vidJson.error?.message || 'Gagal mengunggah Video Facebook Page.');
    }

    onProgress?.(
      100,
      isScheduled ? 'Terjadwal native di Facebook Page' : 'Berhasil terbit di Facebook Page'
    );
    return {
      videoId: vidJson.id,
      url: `https://www.facebook.com/${page.id}/videos/${vidJson.id}`,
    };
  } finally {
    if (prepared.cleanupTemp && fs.existsSync(prepared.filePath)) {
      try {
        fs.unlinkSync(prepared.filePath);
      } catch {
        // ignore temp cleanup
      }
    }
  }
}

export async function uploadToTikTok(params: {
  account: StoredSocialAccount;
  filePath: string;
  mimeType: string;
  title: string;
  privacyLevel: string;
  disableComment: boolean;
  disableDuet: boolean;
  disableStitch: boolean;
  mode: 'direct' | 'inbox';
  onProgress?: (pct: number, stageText: string) => void;
}): Promise<{ videoId: string; url: string }> {
  const {
    account,
    filePath,
    mimeType,
    title,
    privacyLevel,
    disableComment,
    disableDuet,
    disableStitch,
    mode,
    onProgress,
  } = params;

  onProgress?.(8, 'Menyiapkan video MP4 untuk TikTok…');
  const prepared = await ensureMp4VideoFile(filePath, mimeType);

  try {
    const stat = fs.statSync(prepared.filePath);
    const totalBytes = stat.size;
    if (totalBytes <= 0) throw new Error('File video TikTok kosong.');

    // Strict TikTok FILE_UPLOAD chunk rules (min 5MB, max 64MB, final absorbs remainder up to 128MB)
    const TEN_MB = 10 * 1024 * 1024;
    const FIVE_MB = 5 * 1024 * 1024;
    const chunkSize = totalBytes < FIVE_MB ? totalBytes : TEN_MB;
    const totalChunkCount = totalBytes < FIVE_MB ? 1 : Math.floor(totalBytes / chunkSize);

    const allowedPrivacy = account.creatorInfo?.privacyLevelOptions || ['SELF_ONLY'];
    const safePrivacy = allowedPrivacy.includes(privacyLevel)
      ? privacyLevel
      : allowedPrivacy[0] || 'SELF_ONLY';

    onProgress?.(15, 'Menginisiasi unggahan TikTok API v2…');
    const endpoint =
      mode === 'inbox'
        ? 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/'
        : 'https://open.tiktokapis.com/v2/post/publish/video/init/';

    const initBody =
      mode === 'inbox'
        ? {
            source_info: {
              source: 'FILE_UPLOAD',
              video_size: totalBytes,
              chunk_size: chunkSize,
              total_chunk_count: totalChunkCount,
            },
          }
        : {
            post_info: {
              title: String(title || '').slice(0, 2200),
              privacy_level: safePrivacy,
              disable_comment: Boolean(disableComment),
              disable_duet: Boolean(disableDuet),
              disable_stitch: Boolean(disableStitch),
            },
            source_info: {
              source: 'FILE_UPLOAD',
              video_size: totalBytes,
              chunk_size: chunkSize,
              total_chunk_count: totalChunkCount,
            },
          };

    const initRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${account.accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify(initBody),
    });
    const initJson = (await initRes.json()) as {
      data?: { publish_id?: string; upload_url?: string };
      error?: { code?: string; message?: string };
    };

    if (!initRes.ok || !initJson.data?.upload_url || !initJson.data?.publish_id) {
      const code = initJson.error?.code || String(initRes.status);
      const msg = initJson.error?.message || 'TikTok menolak inisiasi unggahan.';
      throw new Error(`TikTok init (${code}): ${msg}`);
    }

    const { publish_id: publishId, upload_url: rawTikTokUploadUrl } = initJson.data;
    const uploadUrl = assertHttpsUploadUrl(rawTikTokUploadUrl, 'URL unggahan TikTok');
    const fd = fs.openSync(prepared.filePath, 'r');

    try {
      for (let i = 0; i < totalChunkCount; i++) {
        const startByte = i * chunkSize;
        const isLast = i === totalChunkCount - 1;
        const endByte = isLast ? totalBytes - 1 : startByte + chunkSize - 1;
        const len = endByte - startByte + 1;
        const buf = Buffer.allocUnsafe(len);
        fs.readSync(fd, buf, 0, len, startByte);

        const putRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: {
            'Content-Type': 'video/mp4',
            'Content-Length': String(len),
            'Content-Range': `bytes ${startByte}-${endByte}/${totalBytes}`,
          },
          body: new Uint8Array(buf),
        });

        if (!putRes.ok && putRes.status !== 201 && putRes.status !== 206) {
          const errText = await putRes.text().catch(() => '');
          throw new Error(`TikTok chunk #${i + 1} gagal (${putRes.status}): ${errText.slice(0, 200)}`);
        }

        const pct = Math.min(88, 20 + Math.round(((i + 1) / totalChunkCount) * 68));
        onProgress?.(pct, `Mengunggah bagian ${i + 1}/${totalChunkCount} ke TikTok…`);
      }
    } finally {
      fs.closeSync(fd);
    }

    onProgress?.(92, 'Memeriksa status pemrosesan TikTok…');
    for (let poll = 0; poll < 8; poll++) {
      await new Promise((r) => setTimeout(r, 1500));
      const stRes = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${account.accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify({ publish_id: publishId }),
      });
      const stJson = (await stRes.json()) as {
        data?: { status?: string; fail_reason?: string; publicaly_available_post_id?: string[] };
      };
      const status = stJson.data?.status;
      if (status === 'FAILED') {
        throw new Error(stJson.data?.fail_reason || 'TikTok gagal memproses video.');
      }
      if (status === 'PUBLISH_COMPLETE' || status === 'SEND_TO_USER_INBOX') {
        const publicPostId = stJson.data?.publicaly_available_post_id?.[0];
        const profileUrl = account.handle
          ? `https://www.tiktok.com/${account.handle}`
          : 'https://www.tiktok.com/';
        onProgress?.(
          100,
          mode === 'inbox' ? 'Terkirim ke Kotak Draf TikTok' : 'Berhasil terbit di TikTok'
        );
        return {
          videoId: publicPostId || publishId,
          url: publicPostId && account.handle ? `${profileUrl}/video/${publicPostId}` : profileUrl,
        };
      }
    }

    onProgress?.(100, 'Video diterima oleh server TikTok');
    return {
      videoId: publishId,
      url: account.handle ? `https://www.tiktok.com/${account.handle}` : 'https://www.tiktok.com/',
    };
  } finally {
    if (prepared.cleanupTemp && fs.existsSync(prepared.filePath)) {
      try {
        fs.unlinkSync(prepared.filePath);
      } catch {
        // ignore temp cleanup
      }
    }
  }
}

export function renderOAuthCallbackHtml(payload: {
  ok: boolean;
  platform: SocialPlatformId;
  sessionToken?: string;
  message: string;
}): string {
  const safeDataJson = JSON.stringify({
    type: 'PAIJO_SOCIAL_OAUTH_COMPLETE',
    ok: payload.ok,
    platform: payload.platform,
    sessionToken: payload.sessionToken || '',
    message: payload.message,
  });

  const safeTitle = payload.ok ? 'Koneksi Berhasil' : 'Koneksi Gagal';
  const safeColor = payload.ok ? '#c7ff55' : '#f87171';

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Paijo Clip OAuth — ${safeTitle}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #070e20;
      color: #f1f5fc;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .card {
      max-width: 420px;
      padding: 24px;
      border-radius: 14px;
      background: #101d3d;
      border: 1px solid #1e3159;
      text-align: center;
    }
    h1 { font-size: 18px; margin: 0 0 8px; color: ${safeColor}; }
    p { font-size: 13px; color: #b8c7e3; line-height: 1.5; margin: 0 0 18px; }
    button {
      padding: 10px 18px;
      border: 0;
      border-radius: 8px;
      background: #ff6b00;
      color: #070e20;
      font-weight: 700;
      cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1 id="statusTitle">${safeTitle}</h1>
    <p id="statusMsg"></p>
    <button type="button" onclick="window.close()">Tutup Jendela</button>
  </div>
  <script>
    (function () {
      var data = ${safeDataJson};
      var msgEl = document.getElementById('statusMsg');
      if (msgEl) msgEl.textContent = data.message || '';
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, window.location.origin);
        }
      } catch (e) {}
      if (data.ok) {
        setTimeout(function () {
          try { window.close(); } catch (e) {}
        }, 700);
      }
    })();
  </script>
</body>
</html>`;
}
