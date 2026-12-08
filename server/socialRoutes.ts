import crypto from 'node:crypto';
import fs from 'node:fs';
import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import { CLOUD_PROVIDER_DEFAULTS, callExternalChatText, extractJsonFromLlmText, resolveRequestCloudAi } from './externalAi';
import { probeLocalAiEngines, probeSystemAiBinaries } from './localAi';
import { ensureEmbeddedLlamaServerRunning, getEmbeddedLlmStatus } from './localLlmRuntime';
import {
  clearDesktopOAuthAppCredentials,
  deleteStoredStagedFile,
  getDueQueuedJobs,
  getPlatformOAuthCallbackUrl,
  getPlatformOAuthCredentials,
  getSocialAccountsSummary,
  getSocialOAuthAppsStatus,
  getStoredPublishJob,
  getStoredSocialAccount,
  isDesktopClientRequest,
  isValidSocialPlatform,
  listSessionPublishJobs,
  removeStoredSocialAccount,
  resolveOrCreateSocialSession,
  resolveSafeQueueFilePath,
  saveDesktopOAuthAppCredentials,
  saveStoredSocialAccount,
  setSocialSessionCookie,
  setStoredFacebookSelectedPage,
  toPublicPublishJob,
  upsertStoredPublishJob,
  type StoredPublishJob,
} from './socialVault';
import {
  buildOAuthAuthorizationUrl,
  consumeOAuthPendingState,
  createOAuthPendingState,
  ensureFreshSocialAccount,
  ensureMp4VideoFile,
  exchangeOAuthCodeForAccount,
  renderOAuthCallbackHtml,
  uploadToFacebookPage,
  uploadToTikTok,
  uploadToYouTubeShorts,
} from './socialMedia';
import type {
  AiCaptionTone,
  ClipPlatformDrafts,
  SocialPlatformId,
} from '../src/types/clipper';

const LANGUAGE_LABEL_MAP: Record<string, string> = {
  id: 'Indonesian (Bahasa Indonesia)',
  en: 'English',
  es: 'Spanish (Español)',
  pt: 'Portuguese (Português)',
  fr: 'French (Français)',
  ja: 'Japanese (日本語)',
  ko: 'Korean (한국어)',
  zh: 'Simplified Chinese (简体中文)',
};

interface PendingUploadBatch {
  token: string;
  sessionId: string;
  allowDesktopVault: boolean;
  filename: string;
  ext: string;
  jobIds: string[];
  createdAt: number;
}

const pendingUploadBatches = new Map<string, PendingUploadBatch>();
const runningJobIds = new Set<string>();
let schedulerTimer: ReturnType<typeof setInterval> | null = null;

function pruneStalePendingUploads(): void {
  const cutoff = Date.now() - 20 * 60 * 1000;
  for (const [k, v] of pendingUploadBatches.entries()) {
    if (v.createdAt < cutoff) pendingUploadBatches.delete(k);
  }
}

function verifyMutationOrigin(req: express.Request, res: express.Response): boolean {
  const originHeader = String(req.headers.origin || '').trim();
  if (!originHeader) return true;
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const expectedHosts = new Set<string>();
    const hostHeader = String(req.get('host') || '').toLowerCase();
    const fwdHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (hostHeader) expectedHosts.add(hostHeader);
    if (fwdHost) expectedHosts.add(fwdHost);
    if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
      try {
        expectedHosts.add(new URL(process.env.APP_URL).host.toLowerCase());
      } catch {
        // ignore invalid APP_URL
      }
    }
    if (expectedHosts.size === 0 || expectedHosts.has(originHost)) {
      return true;
    }
  } catch {
    // malformed Origin header
  }
  res.status(403).json({ error: 'Origin permintaan tidak diizinkan.' });
  return false;
}

async function executeSinglePublishJob(
  jobId: string,
  allowDesktopVault: boolean
): Promise<void> {
  if (runningJobIds.has(jobId)) return;
  const job = getStoredPublishJob(jobId);
  if (!job || !job.stagedFilePath || !fs.existsSync(job.stagedFilePath)) {
    if (job) {
      upsertStoredPublishJob({
        ...job,
        status: 'failed',
        progressPct: 0,
        stageText: 'File video tidak ditemukan',
        errorMessage: 'Berkas video antrean tidak tersedia di server. Silakan unggah ulang dari Auto-Post.',
      });
    }
    return;
  }

  runningJobIds.add(jobId);
  try {
    const payload = job.stagedPayloadJson
      ? (JSON.parse(job.stagedPayloadJson) as {
          drafts: ClipPlatformDrafts;
          scheduledForMs?: number;
        })
      : { drafts: {} as ClipPlatformDrafts };

    const updateProgress = (pct: number, stageText: string, status: StoredPublishJob['status'] = 'uploading') => {
      const latest = getStoredPublishJob(jobId);
      if (!latest || latest.status === 'cancelled') return;
      upsertStoredPublishJob({
        ...latest,
        status,
        progressPct: pct,
        stageText,
        errorMessage: undefined,
      });
    };

    updateProgress(3, 'Memeriksa sesi akun OAuth…', 'uploading');
    const account = await ensureFreshSocialAccount(job.sessionId, job.platform, allowDesktopVault);
    const mimeType = job.stagedMimeType || (job.filename.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4');

    if (job.platform === 'youtube') {
      const yt = payload.drafts.youtube;
      const isNativeScheduled =
        job.executionType === 'native_schedule' && typeof job.scheduledForMs === 'number';
      const scheduledIso = isNativeScheduled
        ? new Date(job.scheduledForMs!).toISOString()
        : undefined;

      const titleWithShorts =
        yt.includeShortsTag && !/#shorts\b/i.test(yt.title)
          ? `${yt.title.trim()} #Shorts`.slice(0, 100)
          : yt.title;

      const res = await uploadToYouTubeShorts({
        account,
        filePath: job.stagedFilePath,
        mimeType,
        title: titleWithShorts,
        description: yt.description || '',
        tags: yt.tags || [],
        privacyStatus: yt.privacyStatus || 'public',
        categoryId: yt.categoryId || '22',
        scheduledIso,
        onProgress: (pct, text) => updateProgress(pct, text, 'uploading'),
      });

      const latest = getStoredPublishJob(jobId)!;
      upsertStoredPublishJob({
        ...latest,
        status: isNativeScheduled ? 'scheduled' : 'published',
        progressPct: 100,
        stageText: isNativeScheduled
          ? 'Terjadwal native di YouTube'
          : 'Tayang di YouTube Shorts',
        publishedVideoId: res.videoId,
        publishedUrl: res.url,
        errorMessage: undefined,
      });
    } else if (job.platform === 'facebook') {
      const fb = payload.drafts.facebook;
      const isNativeScheduled =
        job.executionType === 'native_schedule' && typeof job.scheduledForMs === 'number';
      const scheduledUnixSec = isNativeScheduled
        ? Math.floor(job.scheduledForMs! / 1000)
        : undefined;
      const tagsLine = (fb.hashtags || []).map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ');
      const fullCaption = [fb.caption, tagsLine].filter(Boolean).join('\n\n');

      const res = await uploadToFacebookPage({
        account,
        filePath: job.stagedFilePath,
        mimeType,
        format: fb.format || 'reels',
        title: fb.title || job.clipLabel,
        caption: fullCaption,
        scheduledUnixSec,
        onProgress: (pct, text) => updateProgress(pct, text, 'uploading'),
      });

      const latest = getStoredPublishJob(jobId)!;
      upsertStoredPublishJob({
        ...latest,
        status: isNativeScheduled ? 'scheduled' : 'published',
        progressPct: 100,
        stageText: isNativeScheduled
          ? `Terjadwal native di Facebook ${fb.format === 'video' ? 'Page' : 'Reels'}`
          : `Tayang di Facebook ${fb.format === 'video' ? 'Page' : 'Reels'}`,
        publishedVideoId: res.videoId,
        publishedUrl: res.url,
        errorMessage: undefined,
      });
    } else {
      const tt = payload.drafts.tiktok;
      const tagsLine = (tt.hashtags || []).map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ');
      const fullTitle = [tt.title, tagsLine].filter(Boolean).join(' ').slice(0, 2200);

      const res = await uploadToTikTok({
        account,
        filePath: job.stagedFilePath,
        mimeType,
        title: fullTitle,
        privacyLevel: tt.privacyLevel || 'SELF_ONLY',
        disableComment: Boolean(tt.disableComment),
        disableDuet: Boolean(tt.disableDuet),
        disableStitch: Boolean(tt.disableStitch),
        mode: tt.mode || 'direct',
        onProgress: (pct, text) => updateProgress(pct, text, 'uploading'),
      });

      const latest = getStoredPublishJob(jobId)!;
      upsertStoredPublishJob({
        ...latest,
        status: 'published',
        progressPct: 100,
        stageText:
          tt.mode === 'inbox'
            ? 'Terkirim ke Kotak Draf TikTok'
            : 'Tayang di TikTok',
        publishedVideoId: res.videoId,
        publishedUrl: res.url,
        errorMessage: undefined,
      });
    }
  } catch (err: unknown) {
    const latest = getStoredPublishJob(jobId);
    if (latest) {
      upsertStoredPublishJob({
        ...latest,
        status: 'failed',
        stageText: 'Gagal mengunggah',
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  } finally {
    runningJobIds.delete(jobId);
    cleanupStagedMediaIfUnused(job.sessionId, job.stagedFilePath);
  }
}

function cleanupStagedMediaIfUnused(sessionId: string, filePath?: string): void {
  if (!filePath) return;
  const jobs = listSessionPublishJobs(sessionId);
  const stillReferenced = jobs.some((j) => {
    const full = getStoredPublishJob(j.id);
    if (!full || full.stagedFilePath !== filePath) return false;
    return (
      full.status === 'queued' ||
      full.status === 'converting' ||
      full.status === 'uploading' ||
      full.status === 'missed'
    );
  });
  if (!stillReferenced) {
    deleteStoredStagedFile({ stagedFilePath: filePath } as StoredPublishJob);
  }
}

export function ensureSocialQueueSchedulerStarted(): void {
  if (schedulerTimer || process.env.VERCEL) return;
  schedulerTimer = setInterval(() => {
    const dueJobs = getDueQueuedJobs(Date.now());
    for (const job of dueJobs) {
      if (!runningJobIds.has(job.id)) {
        const allowVault = job.sessionId === 'desktop_primary';
        void executeSinglePublishJob(job.id, allowVault);
      }
    }
  }, 15000);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
}

function buildBuiltinFallbackCaptions(params: {
  clips: Array<{
    clipId: string;
    label: string;
    hook?: string;
    captionContext?: string;
  }>;
  tone: AiCaptionTone;
  language: string;
}): Record<
  string,
  {
    youtube: { title: string; description: string; tags: string[] };
    facebook: { title: string; caption: string; hashtags: string[] };
    tiktok: { title: string; hashtags: string[] };
  }
> {
  const lang = params.language || 'en';
  const copyByLang: Record<
    string,
    {
      edu: string;
      soft: string;
      story: (n: number) => string;
      cta: string;
      ytTags: string[];
      fbTags: string[];
      ttTags: string[];
    }
  > = {
    id: {
      edu: 'Pelajaran Penting:',
      soft: 'Wajib Tahu:',
      story: (n) => `Cerita Bagian ${n}:`,
      cta: 'Tonton sampai akhir dan tulis pendapat kamu di kolom komentar.',
      ytTags: ['shorts', 'viral', 'fyp', 'edukasi', 'kontenkreator'],
      fbTags: ['#reels', '#videoviral', '#trending'],
      ttTags: ['#fyp', '#viralindonesia', '#tiktokvideo'],
    },
    en: {
      edu: 'Key Takeaway:',
      soft: 'Must Watch:',
      story: (n) => `Part ${n} Story:`,
      cta: 'Watch till the end and share your thoughts in the comments.',
      ytTags: ['shorts', 'viral', 'fyp', 'trending', 'reels'],
      fbTags: ['#reels', '#viral', '#trending'],
      ttTags: ['#fyp', '#viral', '#trending'],
    },
    es: {
      edu: 'Punto Clave:',
      soft: 'No Te Lo Pierdas:',
      story: (n) => `Historia Parte ${n}:`,
      cta: 'Mira hasta el final y deja tu opinion en los comentarios.',
      ytTags: ['shorts', 'viral', 'parati', 'tendencias', 'reels'],
      fbTags: ['#reels', '#viral', '#tendencias'],
      ttTags: ['#parati', '#fyp', '#viral'],
    },
    pt: {
      edu: 'Ponto Chave:',
      soft: 'Vale Conferir:',
      story: (n) => `Historia Parte ${n}:`,
      cta: 'Assista ate o final e comente o que achou.',
      ytTags: ['shorts', 'viral', 'fyp', 'emalta', 'reels'],
      fbTags: ['#reels', '#viral', '#emalta'],
      ttTags: ['#fyp', '#viral', '#paravoce'],
    },
    fr: {
      edu: 'Point Cle:',
      soft: 'A Voir:',
      story: (n) => `Histoire Partie ${n}:`,
      cta: 'Regardez jusqu a la fin et donnez votre avis en commentaire.',
      ytTags: ['shorts', 'viral', 'pourtoi', 'tendance', 'reels'],
      fbTags: ['#reels', '#viral', '#tendance'],
      ttTags: ['#pourtoi', '#fyp', '#viral'],
    },
    ja: {
      edu: '重要なポイント:',
      soft: '必見:',
      story: (n) => `ストーリー第${n}話:`,
      cta: '最後まで見てコメントで感想を教えてください。',
      ytTags: ['shorts', 'おすすめ', 'バズる', 'ショート', 'トレンド'],
      fbTags: ['#reels', '#おすすめ', '#トレンド'],
      ttTags: ['#おすすめ', '#fyp', '#バズりたい'],
    },
    ko: {
      edu: '핵심 포인트:',
      soft: '꼭 보세요:',
      story: (n) => `스토리 ${n}편:`,
      cta: '끝까지 보고 댓글로 의견을 남겨주세요.',
      ytTags: ['shorts', '쇼츠', '추천', '인기', '트렌드'],
      fbTags: ['#릴스', '#추천', '#인기'],
      ttTags: ['#추천', '#fyp', '#틱톡'],
    },
    zh: {
      edu: '重点解析:',
      soft: '必看亮点:',
      story: (n) => `第${n}部分故事:`,
      cta: '看到最后并在评论区分享你的看法。',
      ytTags: ['shorts', '热门', '推荐', '短视频', '趋势'],
      fbTags: ['#reels', '#热门', '#推荐'],
      ttTags: ['#推荐', '#fyp', '#热门'],
    },
  };
  const copy = copyByLang[lang] || copyByLang.en;

  const out: Record<
    string,
    {
      youtube: { title: string; description: string; tags: string[] };
      facebook: { title: string; caption: string; hashtags: string[] };
      tiktok: { title: string; hashtags: string[] };
    }
  > = {};

  params.clips.forEach((clip, idx) => {
    const cleanLabel = String(clip.label || `Clip ${idx + 1}`).replace(/—/g, '-').trim();
    const hook = String(clip.hook || '').replace(/—/g, '-').trim();
    const ctx = String(clip.captionContext || '').replace(/—/g, '-').trim();
    const anglePrefix =
      params.tone === 'educational'
        ? copy.edu
        : params.tone === 'soft_sell'
          ? copy.soft
          : params.tone === 'storytelling'
            ? copy.story(idx + 1)
            : '';

    const ytTitle = [anglePrefix, hook || cleanLabel]
      .filter(Boolean)
      .join(' ')
      .slice(0, 88);

    const ytDesc = [
      hook || cleanLabel,
      ctx ? ctx.slice(0, 260) : '',
      copy.cta,
    ]
      .filter(Boolean)
      .join('\n\n');

    out[clip.clipId] = {
      youtube: {
        title: ytTitle,
        description: ytDesc,
        tags: copy.ytTags,
      },
      facebook: {
        title: ytTitle,
        caption: `${hook || cleanLabel}${ctx ? `\n\n${ctx.slice(0, 220)}` : ''}`,
        hashtags: copy.fbTags,
      },
      tiktok: {
        title: `${hook || cleanLabel}${ctx ? ` - ${ctx.slice(0, 120)}` : ''}`.slice(0, 220),
        hashtags: copy.ttTags,
      },
    };
  });

  return out;
}

export function registerSocialRoutes(app: express.Express): void {
  ensureSocialQueueSchedulerStarted();

  app.get('/api/social/session', async (req, res) => {
    const allowVault = isDesktopClientRequest(req);
    const sess = resolveOrCreateSocialSession(req, res);
    let ffmpegAvailable = false;
    try {
      const bins = await probeSystemAiBinaries();
      ffmpegAvailable = Boolean(bins.ffmpeg.available);
    } catch {
      ffmpegAvailable = false;
    }
    res.json({
      sessionToken: sess.signedToken,
      accounts: getSocialAccountsSummary(sess.sessionId, allowVault),
      oauthApps: getSocialOAuthAppsStatus(req, allowVault),
      jobs: listSessionPublishJobs(sess.sessionId),
      isDesktop: allowVault,
      ffmpegAvailable,
    });
  });

  app.get('/api/social/accounts', (req, res) => {
    const allowVault = isDesktopClientRequest(req);
    const sess = resolveOrCreateSocialSession(req, res);
    res.json({
      sessionToken: sess.signedToken,
      accounts: getSocialAccountsSummary(sess.sessionId, allowVault),
      oauthApps: getSocialOAuthAppsStatus(req, allowVault),
    });
  });

  app.post('/api/social/oauth-apps', (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    if (!isDesktopClientRequest(req)) {
      res.status(403).json({
        error:
          'Untuk keamanan Web/Cloud, atur OAuth Client ID & Secret melalui Environment Variables server (.env).',
      });
      return;
    }
    try {
      const { platform, clientId, clientSecret } = req.body ?? {};
      const plat = String(platform || '').toLowerCase();
      if (!isValidSocialPlatform(plat)) {
        res.status(400).json({ error: 'Platform tidak valid.' });
        return;
      }
      saveDesktopOAuthAppCredentials(plat, String(clientId || ''), String(clientSecret || ''));
      const sess = resolveOrCreateSocialSession(req, res);
      res.json({
        ok: true,
        accounts: getSocialAccountsSummary(sess.sessionId, true),
        oauthApps: getSocialOAuthAppsStatus(req, true),
      });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/social/oauth-apps/:platform', (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    if (!isDesktopClientRequest(req)) {
      res.status(403).json({ error: 'Hanya tersedia pada Desktop Vault.' });
      return;
    }
    const plat = String(req.params.platform || '').toLowerCase();
    if (!isValidSocialPlatform(plat)) {
      res.status(400).json({ error: 'Platform tidak valid.' });
      return;
    }
    clearDesktopOAuthAppCredentials(plat);
    const sess = resolveOrCreateSocialSession(req, res);
    res.json({
      ok: true,
      accounts: getSocialAccountsSummary(sess.sessionId, true),
      oauthApps: getSocialOAuthAppsStatus(req, true),
    });
  });

  app.get('/api/social/oauth/url/:platform', (req, res) => {
    const plat = String(req.params.platform || '').toLowerCase();
    if (!isValidSocialPlatform(plat)) {
      res.status(400).json({ error: 'Platform OAuth tidak dikenal.' });
      return;
    }

    const allowVault = isDesktopClientRequest(req);
    const creds = getPlatformOAuthCredentials(plat, allowVault);
    if (!creds.clientId || !creds.clientSecret) {
      res.status(400).json({
        error: `Kredensial OAuth untuk ${plat.toUpperCase()} belum dikonfigurasi.`,
      });
      return;
    }

    const sess = resolveOrCreateSocialSession(req, res);
    const redirectUri = getPlatformOAuthCallbackUrl(req, plat);
    const { state, codeChallenge } = createOAuthPendingState({
      platform: plat,
      sessionId: sess.sessionId,
      signedSessionToken: sess.signedToken,
      redirectUri,
    });
    const authUrl = buildOAuthAuthorizationUrl({
      platform: plat,
      clientId: creds.clientId,
      redirectUri,
      state,
      codeChallenge,
    });

    res.json({
      platform: plat,
      authUrl,
      callbackUrl: redirectUri,
      sessionToken: sess.signedToken,
    });
  });

  const handleOAuthCallback = async (req: express.Request, res: express.Response) => {
    const platRaw = String(req.params.platform || '').toLowerCase();
    if (!isValidSocialPlatform(platRaw)) {
      res.status(400).send('Platform OAuth tidak valid.');
      return;
    }

    const errParam = String(req.query.error_description || req.query.error || '').trim();
    const stateParam = String(req.query.state || '').trim();
    const codeParam = String(req.query.code || '').trim();

    if (errParam) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml({
            ok: false,
            platform: platRaw,
            message: `Otorisasi dibatalkan atau ditolak: ${errParam}`,
          })
        );
      return;
    }

    const pending = consumeOAuthPendingState(stateParam, platRaw);
    if (!pending || !codeParam) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml({
            ok: false,
            platform: platRaw,
            message: 'Sesi OAuth kedaluwarsa atau parameter state tidak valid. Silakan ulangi login.',
          })
        );
      return;
    }

    try {
      const allowVault = pending.sessionId === 'desktop_primary' || isDesktopClientRequest(req);
      const account = await exchangeOAuthCodeForAccount({
        platform: platRaw,
        code: codeParam,
        redirectUri: pending.redirectUri,
        codeVerifier: pending.codeVerifier,
        allowDesktopVault: allowVault,
      });

      saveStoredSocialAccount(pending.sessionId, account);
      setSocialSessionCookie(res, pending.signedSessionToken, req);

      res
        .status(200)
        .type('html')
        .send(
          renderOAuthCallbackHtml({
            ok: true,
            platform: platRaw,
            sessionToken: pending.signedSessionToken,
            message: `Akun ${account.displayName} berhasil terhubung ke Paijo Clip.`,
          })
        );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res
        .status(500)
        .type('html')
        .send(
          renderOAuthCallbackHtml({
            ok: false,
            platform: platRaw,
            message: msg,
          })
        );
    }
  };

  app.get('/api/social/oauth/callback/:platform', handleOAuthCallback);
  app.get('/api/social/oauth/callback/:platform/', handleOAuthCallback);

  app.post('/api/social/accounts/:platform/select-page', (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    const plat = String(req.params.platform || '').toLowerCase();
    if (plat !== 'facebook') {
      res.status(400).json({ error: 'Pemilihan Page hanya berlaku untuk Facebook.' });
      return;
    }
    const sess = resolveOrCreateSocialSession(req, res);
    try {
      setStoredFacebookSelectedPage(sess.sessionId, String(req.body?.pageId || ''));
      res.json({
        ok: true,
        accounts: getSocialAccountsSummary(sess.sessionId, isDesktopClientRequest(req)),
      });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/social/accounts/:platform/refresh', async (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    const plat = String(req.params.platform || '').toLowerCase();
    if (!isValidSocialPlatform(plat)) {
      res.status(400).json({ error: 'Platform tidak valid.' });
      return;
    }
    const allowVault = isDesktopClientRequest(req);
    const sess = resolveOrCreateSocialSession(req, res);
    try {
      await ensureFreshSocialAccount(sess.sessionId, plat, allowVault);
      res.json({
        ok: true,
        accounts: getSocialAccountsSummary(sess.sessionId, allowVault),
      });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/social/accounts/:platform', (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    const plat = String(req.params.platform || '').toLowerCase();
    if (!isValidSocialPlatform(plat)) {
      res.status(400).json({ error: 'Platform tidak valid.' });
      return;
    }
    const allowVault = isDesktopClientRequest(req);
    const sess = resolveOrCreateSocialSession(req, res);
    removeStoredSocialAccount(sess.sessionId, plat);
    res.json({
      ok: true,
      accounts: getSocialAccountsSummary(sess.sessionId, allowVault),
    });
  });

  // ---------- AI Unique Per-Clip Bulk Caption Generator ----------

  app.post('/api/social/generate-captions', async (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    try {
      const {
        clips = [],
        tone = 'viral',
        language = 'id',
        focusPrompt = '',
        clientMode = 'web',
      } = req.body ?? {};

      const clipList = Array.isArray(clips)
        ? clips.slice(0, 20).map((c: Record<string, unknown>, idx: number) => ({
            clipId: String(c?.clipId || `clip-${idx}`),
            label: String(c?.label || `Klip ${idx + 1}`).slice(0, 120),
            hook: String(c?.hook || '').slice(0, 220),
            captionContext: String(c?.captionContext || '').slice(0, 800),
            durationSec: Number(c?.durationSec) || 30,
            aspectRatio: String(c?.aspectRatio || '9:16'),
          }))
        : [];

      if (clipList.length === 0) {
        res.status(400).json({ error: 'Pilih minimal 1 klip untuk dibuatkan caption AI.' });
        return;
      }

      const safeLang = LANGUAGE_LABEL_MAP[String(language).toLowerCase()]
        ? String(language).toLowerCase()
        : 'id';
      const langName = LANGUAGE_LABEL_MAP[safeLang] || 'Indonesian (Bahasa Indonesia)';
      const safeTone: AiCaptionTone =
        tone === 'educational' || tone === 'soft_sell' || tone === 'storytelling'
          ? tone
          : 'viral';

      const isWebMode = Boolean(process.env.VERCEL) || String(clientMode) !== 'desktop';
      const cloudCreds = resolveRequestCloudAi(req, {
        allowDesktopVault: !isWebMode,
        allowServerEnvFallback: isWebMode,
      });

      let effectiveCreds = cloudCreds;
      if (!effectiveCreds && !isWebMode) {
        try {
          const localEngines = await probeLocalAiEngines();
          if (localEngines.ollama.available && localEngines.ollama.models.length > 0) {
            const ep = localEngines.ollama.endpoint.replace(/\/+$/, '');
            effectiveCreds = {
              provider: 'custom',
              apiKey: 'ollama',
              model: localEngines.ollama.models[0],
              imageModel: '',
              ttsModel: '',
              ttsVoice: '',
              baseUrl: ep.endsWith('/v1') ? ep : `${ep}/v1`,
              source: 'desktop_vault',
            };
          } else if (localEngines.openaiLocal.available && localEngines.openaiLocal.models.length > 0) {
            const ep = localEngines.openaiLocal.endpoint.replace(/\/+$/, '');
            effectiveCreds = {
              provider: 'custom',
              apiKey: 'local',
              model: localEngines.openaiLocal.models[0],
              imageModel: '',
              ttsModel: '',
              ttsVoice: '',
              baseUrl: ep.endsWith('/v1') ? ep : `${ep}/v1`,
              source: 'desktop_vault',
            };
          } else if (getEmbeddedLlmStatus().available) {
            const embedded = await ensureEmbeddedLlamaServerRunning();
            const ep = embedded.endpoint.replace(/\/+$/, '');
            effectiveCreds = {
              provider: 'custom',
              apiKey: 'local',
              model: embedded.model || 'qwen2.5-3b',
              imageModel: '',
              ttsModel: '',
              ttsVoice: '',
              baseUrl: ep.endsWith('/v1') ? ep : `${ep}/v1`,
              source: 'desktop_vault',
            };
          }
        } catch {
          effectiveCreds = null;
        }
      }

      if (!effectiveCreds) {
        if (!isWebMode) {
          res.json({
            captions: buildBuiltinFallbackCaptions({
              clips: clipList,
              tone: safeTone,
              language: safeLang,
            }),
            engineUsed: 'local_builtin',
          });
          return;
        }
        res.status(400).json({
          error:
            'API Key AI belum dikonfigurasi. Masukkan API Key di menu Kunci API AI untuk membuat caption otomatis.',
        });
        return;
      }

      const toneGuide =
        safeTone === 'educational'
          ? 'Informatif, padat wawasan, memicu penonton menyimpan video'
          : safeTone === 'soft_sell'
            ? 'Persuasif halus, menonjolkan manfaat/nilai tambah tanpa terkesan memaksa'
            : safeTone === 'storytelling'
              ? 'Naratif penuh rasa ingin tahu, membangun alur cerita tiap klip'
              : 'Hook berhenti-scroll, emosional/penasaran, memicu diskusi komentar';

      const prompt = `Kamu adalah ahli strategi media sosial video pendek (YouTube Shorts, Facebook Reels, TikTok).
Tugas: Buatkan paket metadata UNIK DAN BERBEDA untuk MASING-MASING dari ${clipList.length} klip di bawah ini dalam bahasa ${langName}.
Nada penulisan: ${toneGuide}.
${focusPrompt ? `Catatan kreator: ${String(focusPrompt).slice(0, 240)}` : ''}

Aturan ketat:
1. Setiap clipId WAJIB punya sudut pandang judul dan caption yang UNIK (jangan menyalin kalimat yang sama antarklip).
2. DILARANG memakai tanda em dash (—).
3. Batas panjang:
   - youtube.title: maksimal 85 karakter yang kuat (tanpa #Shorts, sistem menambahkan jika perlu).
   - youtube.description: 2 paragraf ringkas + ajakan diskusi.
   - youtube.tags: 4-6 kata kunci tanpa tanda #.
   - facebook.title: maks 80 karakter.
   - facebook.caption: 1-3 kalimat menarik cocok untuk Reels/Page.
   - facebook.hashtags: 3-5 hashtag diawali #.
   - tiktok.title: caption singkat punchy (maks 180 karakter) sebelum hashtag.
   - tiktok.hashtags: 3-5 hashtag relevan diawali # (mis. #fyp).
4. Kembalikan JSON valid persis berbentuk:
{"items": [{"clipId": "...", "youtube": {"title": "...", "description": "...", "tags": ["..."]}, "facebook": {"title": "...", "caption": "...", "hashtags": ["#..."]}, "tiktok": {"title": "...", "hashtags": ["#..."]}}]}

Daftar klip:
${JSON.stringify(clipList)}`;

      let rawJsonText = '{}';
      if (effectiveCreds.provider === 'gemini') {
        const ai = new GoogleGenAI({
          apiKey: effectiveCreds.apiKey,
          apiVersion: 'v1beta',
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const model = effectiveCreds.model || CLOUD_PROVIDER_DEFAULTS.gemini.textModel;
        const resp = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                items: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      clipId: { type: Type.STRING },
                      youtube: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          description: { type: Type.STRING },
                          tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['title', 'description', 'tags'],
                      },
                      facebook: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          caption: { type: Type.STRING },
                          hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['title', 'caption', 'hashtags'],
                      },
                      tiktok: {
                        type: Type.OBJECT,
                        properties: {
                          title: { type: Type.STRING },
                          hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
                        },
                        required: ['title', 'hashtags'],
                      },
                    },
                    required: ['clipId', 'youtube', 'facebook', 'tiktok'],
                  },
                },
              },
              required: ['items'],
            },
          },
        });
        rawJsonText = resp.text || '{}';
      } else {
        try {
          const ext = await callExternalChatText({
            creds: effectiveCreds,
            systemInstruction:
              'Return strictly valid JSON {"items":[{"clipId":"...","youtube":{...},"facebook":{...},"tiktok":{...}}]} without markdown.',
            userPrompt: prompt,
            jsonMode: true,
            maxTokens: 2400,
            allowLocalDesktop: !isWebMode,
          });
          rawJsonText = ext.rawText;
        } catch (extErr) {
          if (!isWebMode && effectiveCreds.baseUrl.includes('localhost')) {
            res.json({
              captions: buildBuiltinFallbackCaptions({
                clips: clipList,
                tone: safeTone,
                language: safeLang,
              }),
              engineUsed: 'local_builtin',
            });
            return;
          }
          throw extErr;
        }
      }

      const parsed = extractJsonFromLlmText(rawJsonText) as {
        items?: Array<{
          clipId?: string;
          youtube?: { title?: string; description?: string; tags?: string[] };
          facebook?: { title?: string; caption?: string; hashtags?: string[] };
          tiktok?: { title?: string; hashtags?: string[] };
        }>;
      };

      const fallbackMap = buildBuiltinFallbackCaptions({
        clips: clipList,
        tone: safeTone,
        language: safeLang,
      });

      const captions: Record<string, (typeof fallbackMap)[string]> = {};
      for (const clip of clipList) {
        const found = parsed.items?.find((it) => it.clipId === clip.clipId);
        const fbDefault = fallbackMap[clip.clipId];
        if (!found) {
          captions[clip.clipId] = fbDefault;
          continue;
        }
        captions[clip.clipId] = {
          youtube: {
            title: String(found.youtube?.title || fbDefault.youtube.title)
              .replace(/—/g, '-')
              .trim()
              .slice(0, 92),
            description: String(found.youtube?.description || fbDefault.youtube.description)
              .replace(/—/g, '-')
              .trim()
              .slice(0, 4500),
            tags: Array.isArray(found.youtube?.tags)
              ? found.youtube!.tags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 12)
              : fbDefault.youtube.tags,
          },
          facebook: {
            title: String(found.facebook?.title || fbDefault.facebook.title)
              .replace(/—/g, '-')
              .trim()
              .slice(0, 120),
            caption: String(found.facebook?.caption || fbDefault.facebook.caption)
              .replace(/—/g, '-')
              .trim()
              .slice(0, 2000),
            hashtags: Array.isArray(found.facebook?.hashtags)
              ? found.facebook!.hashtags
                  .map((h) => {
                    const s = String(h).trim();
                    return s.startsWith('#') ? s : `#${s}`;
                  })
                  .filter((h) => h.length > 1)
                  .slice(0, 8)
              : fbDefault.facebook.hashtags,
          },
          tiktok: {
            title: String(found.tiktok?.title || fbDefault.tiktok.title)
              .replace(/—/g, '-')
              .trim()
              .slice(0, 300),
            hashtags: Array.isArray(found.tiktok?.hashtags)
              ? found.tiktok!.hashtags
                  .map((h) => {
                    const s = String(h).trim();
                    return s.startsWith('#') ? s : `#${s}`;
                  })
                  .filter((h) => h.length > 1)
                  .slice(0, 8)
              : fbDefault.tiktok.hashtags,
          },
        };
      }

      res.json({ captions, engineUsed: effectiveCreds.provider });
    } catch (err: unknown) {
      res.status(500).json({
        error: `Gagal membuat caption AI massal: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });

  // ---------- Two-Step Batch Publish & Hybrid Scheduler ----------

  app.post('/api/social/publish/batch', (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    pruneStalePendingUploads();

    const allowVault = isDesktopClientRequest(req);
    const sess = resolveOrCreateSocialSession(req, res);

    try {
      const {
        scheduleMode = 'now',
        items = [],
      } = req.body ?? {};

      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Pilih minimal 1 klip untuk dipublikasikan.' });
        return;
      }

      const batchId = `batch-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const uploadTargets: Array<{ clipId: string; uploadToken: string; jobIds: string[] }> = [];
      const createdJobs: StoredPublishJob[] = [];

      for (const rawItem of items.slice(0, 25)) {
        const clipId = String(rawItem?.clipId || '').trim();
        const clipLabel = String(rawItem?.label || 'Klip').slice(0, 140);
        const filename = String(rawItem?.filename || `${clipId}.mp4`).slice(0, 160);
        const ext = String(rawItem?.ext || 'mp4').toLowerCase() === 'webm' ? 'webm' : 'mp4';
        const thumbnailDataUrl =
          typeof rawItem?.thumbnailDataUrl === 'string' &&
          rawItem.thumbnailDataUrl.startsWith('data:image/')
            ? rawItem.thumbnailDataUrl.slice(0, 120_000)
            : undefined;

        const selectedPlatforms = (['youtube', 'facebook', 'tiktok'] as SocialPlatformId[]).filter(
          (p) => Boolean(rawItem?.platforms?.[p])
        );
        if (selectedPlatforms.length === 0) continue;

        const scheduledForMs =
          scheduleMode === 'schedule' && rawItem?.scheduledAtIso
            ? Date.parse(String(rawItem.scheduledAtIso))
            : undefined;

        if (
          scheduleMode === 'schedule' &&
          (!scheduledForMs || !Number.isFinite(scheduledForMs) || scheduledForMs < Date.now() + 60_000)
        ) {
          res.status(400).json({
            error: `Waktu jadwal untuk "${clipLabel}" harus minimal 1 menit ke depan.`,
          });
          return;
        }

        if (
          scheduleMode === 'schedule' &&
          selectedPlatforms.includes('facebook') &&
          scheduledForMs &&
          scheduledForMs < Date.now() + 10 * 60_000
        ) {
          res.status(400).json({
            error: `Penjadwalan native Facebook untuk "${clipLabel}" mensyaratkan minimal 10 menit ke depan.`,
          });
          return;
        }

        // Verify connected accounts for selected platforms
        for (const p of selectedPlatforms) {
          if (!getStoredSocialAccount(sess.sessionId, p)) {
            res.status(400).json({
              error: `Akun ${p.toUpperCase()} belum terhubung. Hubungkan terlebih dahulu di tab Akun Terhubung.`,
            });
            return;
          }
        }

        const drafts = (rawItem?.drafts || {}) as ClipPlatformDrafts;
        const jobIdsForClip: string[] = [];

        for (const platform of selectedPlatforms) {
          const isScheduled = scheduleMode === 'schedule' && Boolean(scheduledForMs);
          const executionType = !isScheduled
            ? 'now'
            : platform === 'tiktok'
              ? 'local_queue'
              : 'native_schedule';

          const jobId = `job-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
          jobIdsForClip.push(jobId);

          const snapshot =
            platform === 'youtube'
              ? {
                  title: drafts.youtube?.title,
                  caption: drafts.youtube?.description,
                  hashtags: drafts.youtube?.tags,
                  privacy: drafts.youtube?.privacyStatus,
                }
              : platform === 'facebook'
                ? {
                    title: drafts.facebook?.title,
                    caption: drafts.facebook?.caption,
                    hashtags: drafts.facebook?.hashtags,
                    format: drafts.facebook?.format || 'reels',
                  }
                : {
                    title: drafts.tiktok?.title,
                    hashtags: drafts.tiktok?.hashtags,
                    privacy: drafts.tiktok?.privacyLevel,
                    mode: drafts.tiktok?.mode || 'direct',
                  };

          const job: StoredPublishJob = {
            id: jobId,
            batchId,
            clipId,
            clipLabel,
            filename,
            thumbnailDataUrl,
            platform,
            executionType,
            status: 'queued',
            progressPct: 0,
            stageText: 'Menunggu unggahan berkas video…',
            scheduledForMs,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            retryCount: 0,
            sessionId: sess.sessionId,
            stagedMimeType: ext === 'webm' ? 'video/webm' : 'video/mp4',
            stagedPayloadJson: JSON.stringify({ drafts, scheduledForMs }),
            draftSnapshot: snapshot,
          };

          upsertStoredPublishJob(job);
          createdJobs.push(job);
        }

        const uploadToken = crypto.randomBytes(20).toString('hex');
        pendingUploadBatches.set(uploadToken, {
          token: uploadToken,
          sessionId: sess.sessionId,
          allowDesktopVault: allowVault,
          filename,
          ext,
          jobIds: jobIdsForClip,
          createdAt: Date.now(),
        });
        uploadTargets.push({ clipId, uploadToken, jobIds: jobIdsForClip });
      }

      if (uploadTargets.length === 0) {
        res.status(400).json({ error: 'Tidak ada klip dan platform tujuan yang aktif.' });
        return;
      }

      res.json({
        batchId,
        uploadTargets,
        jobs: createdJobs.map(toPublicPublishJob),
      });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  const mediaUploadMiddleware = express.raw({
    type: ['application/octet-stream', 'video/mp4', 'video/webm'],
    limit: '512mb',
  });

  app.post('/api/social/publish/media/:uploadToken', mediaUploadMiddleware, async (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    const uploadToken = String(req.params.uploadToken || '').trim();
    const pending = pendingUploadBatches.get(uploadToken);
    if (!pending) {
      res.status(404).json({ error: 'Token unggahan batch tidak ditemukan atau sudah kedaluwarsa.' });
      return;
    }

    const sess = resolveOrCreateSocialSession(req, res);
    if (sess.sessionId !== pending.sessionId) {
      res.status(403).json({ error: 'Sesi pengguna tidak cocok dengan batch unggahan.' });
      return;
    }

    pendingUploadBatches.delete(uploadToken);

    const rawBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    if (!rawBuf.length) {
      res.status(400).json({ error: 'Berkas video kosong.' });
      return;
    }

    try {
      const safeExt = pending.ext === 'webm' ? '.webm' : '.mp4';
      const uniqueName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`;
      const stagedPath = resolveSafeQueueFilePath(uniqueName);
      fs.writeFileSync(stagedPath, rawBuf);

      // If WebM and a scheduled TikTok job needs MP4 later, convert up-front when FFmpeg is ready
      // Otherwise execute immediate & native-schedule jobs now!
      const immediateJobIds: string[] = [];
      for (const jobId of pending.jobIds) {
        const job = getStoredPublishJob(jobId);
        if (!job) continue;

        let finalPath = stagedPath;
        let finalMime = safeExt === '.webm' ? 'video/webm' : 'video/mp4';

        if (job.executionType === 'local_queue' && safeExt === '.webm') {
          try {
            const converted = await ensureMp4VideoFile(stagedPath, finalMime);
            finalPath = converted.filePath;
            finalMime = 'video/mp4';
          } catch (convErr) {
            upsertStoredPublishJob({
              ...job,
              status: 'failed',
              stageText: 'Format WebM perlu MP4',
              errorMessage: convErr instanceof Error ? convErr.message : String(convErr),
            });
            continue;
          }
        }

        upsertStoredPublishJob({
          ...job,
          stagedFilePath: finalPath,
          stagedMimeType: finalMime,
          stageText:
            job.executionType === 'local_queue'
              ? 'Masuk antrean terjadwal TikTok'
              : 'Menyiapkan unggahan ke platform…',
        });

        if (job.executionType !== 'local_queue') {
          immediateJobIds.push(jobId);
        }
      }

      // Trigger immediate & native-schedule uploads asynchronously without blocking HTTP response
      for (const jid of immediateJobIds) {
        void executeSinglePublishJob(jid, pending.allowDesktopVault);
      }

      res.json({
        ok: true,
        jobs: listSessionPublishJobs(pending.sessionId),
      });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/social/jobs', (req, res) => {
    const sess = resolveOrCreateSocialSession(req, res);
    res.json({
      jobs: listSessionPublishJobs(sess.sessionId),
    });
  });

  app.post('/api/social/jobs/:jobId/retry', (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    const sess = resolveOrCreateSocialSession(req, res);
    const job = getStoredPublishJob(req.params.jobId);
    if (!job || job.sessionId !== sess.sessionId) {
      res.status(404).json({ error: 'Pekerjaan publikasi tidak ditemukan.' });
      return;
    }
    if (!job.stagedFilePath || !fs.existsSync(job.stagedFilePath)) {
      res.status(400).json({
        error: 'File video antrean sudah dihapus atau kedaluwarsa. Kirim ulang klip dari Composer.',
      });
      return;
    }

    const minLeadMs = job.platform === 'facebook' ? 10 * 60_000 : 60_000;
    const isStaleNativeSchedule =
      job.executionType === 'native_schedule' &&
      (!job.scheduledForMs || job.scheduledForMs < Date.now() + minLeadMs);
    const nextExecutionType =
      job.executionType === 'local_queue' || isStaleNativeSchedule ? 'now' : job.executionType;

    upsertStoredPublishJob({
      ...job,
      status: 'queued',
      executionType: nextExecutionType,
      ...(nextExecutionType === 'now' ? { scheduledForMs: undefined } : {}),
      progressPct: 0,
      stageText: 'Mengulang unggahan…',
      errorMessage: undefined,
      retryCount: job.retryCount + 1,
    });
    void executeSinglePublishJob(job.id, isDesktopClientRequest(req));
    res.json({ ok: true, jobs: listSessionPublishJobs(sess.sessionId) });
  });

  app.post('/api/social/jobs/:jobId/reschedule', (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    const sess = resolveOrCreateSocialSession(req, res);
    const job = getStoredPublishJob(req.params.jobId);
    if (!job || job.sessionId !== sess.sessionId) {
      res.status(404).json({ error: 'Pekerjaan publikasi tidak ditemukan.' });
      return;
    }
    const nextMs = Date.parse(String(req.body?.scheduledAtIso || ''));
    if (!Number.isFinite(nextMs) || nextMs < Date.now() + 60_000) {
      res.status(400).json({ error: 'Jadwal baru harus minimal 1 menit ke depan.' });
      return;
    }
    if (!job.stagedFilePath || !fs.existsSync(job.stagedFilePath)) {
      res.status(400).json({ error: 'Berkas media antrean tidak tersedia lagi.' });
      return;
    }
    upsertStoredPublishJob({
      ...job,
      status: 'queued',
      executionType: 'local_queue',
      scheduledForMs: nextMs,
      stageText: 'Dijadwalkan ulang di antrean TikTok',
      errorMessage: undefined,
    });
    res.json({ ok: true, jobs: listSessionPublishJobs(sess.sessionId) });
  });

  app.post('/api/social/jobs/:jobId/cancel', (req, res) => {
    if (!verifyMutationOrigin(req, res)) return;
    const sess = resolveOrCreateSocialSession(req, res);
    const job = getStoredPublishJob(req.params.jobId);
    if (!job || job.sessionId !== sess.sessionId) {
      res.status(404).json({ error: 'Pekerjaan publikasi tidak ditemukan.' });
      return;
    }
    upsertStoredPublishJob({
      ...job,
      status: 'cancelled',
      stageText: 'Dibatalkan oleh pengguna',
    });
    cleanupStagedMediaIfUnused(sess.sessionId, job.stagedFilePath);
    res.json({ ok: true, jobs: listSessionPublishJobs(sess.sessionId) });
  });
}
