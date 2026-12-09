import { getByokFetchHeaders, getByokStateSnapshot } from './byokStore';
import {
  generateAndroidLocalSocialCaptions,
  isAndroidLocalRuntime,
} from './androidLocalAi';
import type {
  AiCaptionTone,
  BatchClipPostItem,
  ExportedClipRecord,
  PublishJobRecord,
  SocialAccountSummary,
  SocialOAuthAppStatus,
  SocialPlatformId,
} from '../types/clipper';

let inMemorySocialSessionToken = '';

function isDesktopEnv(): boolean {
  return typeof window !== 'undefined' && Boolean(window.paijoDesktop?.isDesktop);
}

function getSocialHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'X-Paijo-Client-Mode': isDesktopEnv() ? 'desktop' : 'web',
    ...(inMemorySocialSessionToken
      ? { 'X-Paijo-Social-Session': inMemorySocialSessionToken }
      : {}),
    ...extra,
  };
}

async function readJsonSafe<T>(res: Response, fallbackMsg: string): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || fallbackMsg);
  }
  return data;
}

export interface SocialSessionSnapshot {
  sessionToken: string;
  accounts: SocialAccountSummary[];
  oauthApps: SocialOAuthAppStatus[];
  jobs: PublishJobRecord[];
  isDesktop: boolean;
  ffmpegAvailable?: boolean;
}

export async function fetchSocialSession(): Promise<SocialSessionSnapshot> {
  const res = await fetch('/api/social/session', {
    credentials: 'include',
    headers: getSocialHeaders(),
  });
  const data = await readJsonSafe<SocialSessionSnapshot>(
    res,
    'Gagal memuat sesi Auto-Post.'
  );
  if (data.sessionToken) {
    inMemorySocialSessionToken = data.sessionToken;
  }
  return data;
}

export async function fetchSocialOAuthUrl(platform: SocialPlatformId): Promise<{
  platform: SocialPlatformId;
  authUrl: string;
  callbackUrl: string;
  sessionToken: string;
}> {
  const res = await fetch(`/api/social/oauth/url/${platform}`, {
    credentials: 'include',
    headers: getSocialHeaders(),
  });
  const data = await readJsonSafe<{
    platform: SocialPlatformId;
    authUrl: string;
    callbackUrl: string;
    sessionToken: string;
  }>(res, 'Gagal menyiapkan URL OAuth.');
  if (data.sessionToken) {
    inMemorySocialSessionToken = data.sessionToken;
  }
  return data;
}

export function launchOAuthPopupWithUrl(params: {
  platform: SocialPlatformId;
  authUrl: string;
  onComplete: (result: { ok: boolean; cancelled?: boolean; message: string }) => void;
}): { opened: boolean; closePopup: () => void } {
  const popup = window.open(
    params.authUrl,
    `paijo_oauth_${params.platform}`,
    'width=540,height=700,resizable=yes,scrollbars=yes'
  );
  if (!popup) {
    return { opened: false, closePopup: () => {} };
  }

  let finished = false;
  const cleanup = () => {
    window.removeEventListener('message', onMessage);
    window.clearInterval(pollTimer);
  };

  const onMessage = (event: MessageEvent) => {
    const isSameOrLocalhost =
      event.origin === window.location.origin ||
      (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(event.origin) &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(window.location.origin));
    if (!isSameOrLocalhost) return;
    const payload = event.data as
      | {
          type?: string;
          platform?: SocialPlatformId;
          ok?: boolean;
          sessionToken?: string;
          message?: string;
        }
      | undefined;
    if (!payload || payload.type !== 'PAIJO_SOCIAL_OAUTH_COMPLETE') return;
    if (payload.platform && payload.platform !== params.platform) return;
    finished = true;
    cleanup();
    if (payload.sessionToken) {
      inMemorySocialSessionToken = payload.sessionToken;
    }
    params.onComplete({
      ok: Boolean(payload.ok),
      message: String(payload.message || ''),
    });
  };

  window.addEventListener('message', onMessage);

  const pollTimer = window.setInterval(() => {
    if (finished) return;
    if (popup.closed) {
      finished = true;
      cleanup();
      params.onComplete({
        ok: false,
        cancelled: true,
        message: '',
      });
    }
  }, 500);

  return {
    opened: true,
    closePopup: () => {
      cleanup();
      try {
        if (!popup.closed) popup.close();
      } catch {}
    },
  };
}

export async function selectFacebookPageApi(pageId: string): Promise<SocialAccountSummary[]> {
  const res = await fetch('/api/social/accounts/facebook/select-page', {
    method: 'POST',
    credentials: 'include',
    headers: getSocialHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ pageId }),
  });
  const data = await readJsonSafe<{ accounts: SocialAccountSummary[] }>(
    res,
    'Gagal memilih Facebook Page.'
  );
  return data.accounts;
}

export async function refreshSocialAccountApi(
  platform: SocialPlatformId
): Promise<SocialAccountSummary[]> {
  const res = await fetch(`/api/social/accounts/${platform}/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: getSocialHeaders(),
  });
  const data = await readJsonSafe<{ accounts: SocialAccountSummary[] }>(
    res,
    'Gagal menyegarkan sesi akun.'
  );
  return data.accounts;
}

export async function disconnectSocialAccountApi(
  platform: SocialPlatformId
): Promise<SocialAccountSummary[]> {
  const res = await fetch(`/api/social/accounts/${platform}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getSocialHeaders(),
  });
  const data = await readJsonSafe<{ accounts: SocialAccountSummary[] }>(
    res,
    'Gagal memutuskan akun.'
  );
  return data.accounts;
}

export async function saveDesktopOAuthAppApi(params: {
  platform: SocialPlatformId;
  clientId: string;
  clientSecret: string;
}): Promise<{ accounts: SocialAccountSummary[]; oauthApps: SocialOAuthAppStatus[] }> {
  const res = await fetch('/api/social/oauth-apps', {
    method: 'POST',
    credentials: 'include',
    headers: getSocialHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  return readJsonSafe(res, 'Gagal menyimpan kredensial OAuth Desktop.');
}

export async function clearDesktopOAuthAppApi(
  platform: SocialPlatformId
): Promise<{ accounts: SocialAccountSummary[]; oauthApps: SocialOAuthAppStatus[] }> {
  const res = await fetch(`/api/social/oauth-apps/${platform}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: getSocialHeaders(),
  });
  return readJsonSafe(res, 'Gagal menghapus kredensial OAuth Desktop.');
}

export interface GeneratedCaptionPerPlatform {
  youtube: { title: string; description: string; tags: string[] };
  facebook: { title: string; caption: string; hashtags: string[] };
  tiktok: { title: string; hashtags: string[] };
}

export async function generateBulkSocialCaptionsApi(params: {
  clips: Array<{
    clipId: string;
    label: string;
    hook?: string;
    captionContext?: string;
    durationSec: number;
    aspectRatio?: string;
  }>;
  tone: AiCaptionTone;
  language: string;
  focusPrompt?: string;
}): Promise<{
  captions: Record<string, GeneratedCaptionPerPlatform>;
  engineUsed: string;
}> {
  const clientMode = isDesktopEnv() ? 'desktop' : 'web';
  const snap = getByokStateSnapshot();
  const hasUserByok = Boolean(snap.apiKey.trim() && snap.prefs.provider !== 'server_default');

  if (isAndroidLocalRuntime() && !hasUserByok) {
    return generateAndroidLocalSocialCaptions(params);
  }

  try {
    const res = await fetch('/api/social/generate-captions', {
      method: 'POST',
      credentials: 'include',
      headers: getByokFetchHeaders(
        getSocialHeaders({ 'Content-Type': 'application/json' })
      ),
      body: JSON.stringify({
        ...params,
        clientMode,
      }),
    });
    return await readJsonSafe(res, 'Gagal membuat caption AI massal.');
  } catch (err) {
    if (isAndroidLocalRuntime()) {
      return generateAndroidLocalSocialCaptions(params);
    }
    throw err;
  }
}

async function resolveClipBlob(item: BatchClipPostItem): Promise<Blob> {
  if (item.localFile) return item.localFile;
  if (item.url) {
    const res = await fetch(item.url);
    if (res.ok) return await res.blob();
  }
  throw new Error(`Video untuk klip "${item.label}" tidak dapat diakses.`);
}

function uploadBlobWithProgress(params: {
  url: string;
  blob: Blob;
  contentType: string;
  onProgress: (pct: number) => void;
}): Promise<PublishJobRecord[]> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', params.url, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Paijo-Client-Mode', isDesktopEnv() ? 'desktop' : 'web');
    if (inMemorySocialSessionToken) {
      xhr.setRequestHeader('X-Paijo-Social-Session', inMemorySocialSessionToken);
    }
    xhr.setRequestHeader('Content-Type', params.contentType || 'application/octet-stream');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        params.onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          jobs?: PublishJobRecord[];
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed.jobs || []);
        } else {
          reject(new Error(parsed.error || `Gagal mengirim video (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Respon server unggah tidak valid (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Koneksi terputus saat mengunggah video ke server.'));
    xhr.send(params.blob);
  });
}

export async function publishSocialBatchApi(params: {
  scheduleMode: 'now' | 'schedule';
  items: BatchClipPostItem[];
  onClipTransferProgress?: (clipId: string, pct: number) => void;
}): Promise<{ batchId: string; jobs: PublishJobRecord[] }> {
  const payloadItems = params.items.map((item) => ({
    clipId: item.clipId,
    label: item.label,
    filename: item.filename,
    ext: item.ext,
    thumbnailDataUrl: item.thumbnailDataUrl,
    platforms: item.platforms,
    drafts: item.drafts,
    scheduledAtIso:
      params.scheduleMode === 'schedule' && item.scheduledAtLocal
        ? new Date(item.scheduledAtLocal).toISOString()
        : undefined,
  }));

  const initRes = await fetch('/api/social/publish/batch', {
    method: 'POST',
    credentials: 'include',
    headers: getSocialHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      scheduleMode: params.scheduleMode,
      items: payloadItems,
    }),
  });

  const initData = await readJsonSafe<{
    batchId: string;
    uploadTargets: Array<{ clipId: string; uploadToken: string; jobIds: string[] }>;
    jobs: PublishJobRecord[];
  }>(initRes, 'Gagal memulai antrean Auto-Post.');

  let latestJobs = initData.jobs;

  for (const target of initData.uploadTargets) {
    const clip = params.items.find((it) => it.clipId === target.clipId);
    if (!clip) continue;
    const blob = await resolveClipBlob(clip);
    const mime = clip.ext.toLowerCase() === 'webm' ? 'video/webm' : 'video/mp4';
    latestJobs = await uploadBlobWithProgress({
      url: `/api/social/publish/media/${target.uploadToken}`,
      blob,
      contentType: mime,
      onProgress: (pct) => params.onClipTransferProgress?.(clip.clipId, pct),
    });
  }

  return { batchId: initData.batchId, jobs: latestJobs };
}

export async function fetchSocialJobsApi(): Promise<PublishJobRecord[]> {
  const res = await fetch('/api/social/jobs', {
    credentials: 'include',
    headers: getSocialHeaders(),
  });
  const data = await readJsonSafe<{ jobs: PublishJobRecord[] }>(
    res,
    'Gagal memuat riwayat Auto-Post.'
  );
  return data.jobs;
}

export async function retrySocialJobApi(jobId: string): Promise<PublishJobRecord[]> {
  const res = await fetch(`/api/social/jobs/${jobId}/retry`, {
    method: 'POST',
    credentials: 'include',
    headers: getSocialHeaders(),
  });
  const data = await readJsonSafe<{ jobs: PublishJobRecord[] }>(
    res,
    'Gagal mengulang unggahan.'
  );
  return data.jobs;
}

export async function rescheduleSocialJobApi(
  jobId: string,
  scheduledAtIso: string
): Promise<PublishJobRecord[]> {
  const res = await fetch(`/api/social/jobs/${jobId}/reschedule`, {
    method: 'POST',
    credentials: 'include',
    headers: getSocialHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ scheduledAtIso }),
  });
  const data = await readJsonSafe<{ jobs: PublishJobRecord[] }>(
    res,
    'Gagal menjadwalkan ulang antrean.'
  );
  return data.jobs;
}

export async function cancelSocialJobApi(jobId: string): Promise<PublishJobRecord[]> {
  const res = await fetch(`/api/social/jobs/${jobId}/cancel`, {
    method: 'POST',
    credentials: 'include',
    headers: getSocialHeaders(),
  });
  const data = await readJsonSafe<{ jobs: PublishJobRecord[] }>(
    res,
    'Gagal membatalkan antrean.'
  );
  return data.jobs;
}

export function createBatchClipFromExportRecord(
  rec: ExportedClipRecord,
  defaults?: {
    platforms?: Record<SocialPlatformId, boolean>;
    tikTokPrivacyDefault?: string;
    scheduledAtLocal?: string;
  }
): BatchClipPostItem {
  const cleanTitle = (rec.hook || rec.label || 'Paijo Clip').replace(/—/g, '-').trim();
  const baseCaption = (rec.captionText || rec.hook || rec.label || '').replace(/—/g, '-').trim();
  return {
    clipId: rec.id,
    sourceRecordId: rec.id,
    label: rec.label,
    projectName: rec.projectName,
    filename: rec.filename,
    ext: rec.ext || 'mp4',
    durationSec: rec.durationSec,
    sizeBytes: rec.sizeBytes,
    aspectRatio: rec.aspectRatio || '9:16',
    url: rec.url,
    thumbnailDataUrl: rec.thumbnailDataUrl,
    hook: rec.hook,
    captionContext: rec.captionText,
    platforms: defaults?.platforms || {
      youtube: true,
      facebook: false,
      tiktok: false,
    },
    drafts: {
      youtube: {
        title: cleanTitle.slice(0, 88),
        description: baseCaption,
        tags: ['shorts', 'viral'],
        privacyStatus: 'public',
        categoryId: '22',
        includeShortsTag: true,
      },
      facebook: {
        title: cleanTitle.slice(0, 80),
        caption: baseCaption,
        hashtags: ['#reels', '#viral'],
        format: 'reels',
      },
      tiktok: {
        title: cleanTitle.slice(0, 180),
        hashtags: ['#fyp', '#viral'],
        privacyLevel: defaults?.tikTokPrivacyDefault || 'SELF_ONLY',
        disableComment: false,
        disableDuet: false,
        disableStitch: false,
        mode: 'direct',
      },
    },
    scheduledAtLocal: defaults?.scheduledAtLocal,
  };
}
