import express from 'express';
import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { AiTheme } from '../src/types/clipper';
import {
  buildExactClockRangeCandidate,
  findLocalAiHighlights,
  generateBuiltinLocalScript,
  generateOllamaScript,
  generateOpenAiCompatScript,
  interpretLocalAiEditCommand,
  maskProtectedGlossaryTerms,
  parseClockRangeFromPrompt,
  probeLocalAiEngines,
  restoreProtectedGlossaryTerms,
  rewriteLocalClipHook,
  transcribeLocalWhisperWav,
  translateLocalSubtitles,
  type LocalAiProvider,
} from './localAi';
import {
  cancelQwen3bDirectDownload,
  deleteQwen3bWeights,
  getEmbeddedLlmStatus,
  getQwen3bManagementStatus,
  optimizeDesktopHardwareForAi,
  startAndVerifyQwen3bStandalone,
  startQwen3bDirectDownload,
} from './localLlmRuntime';
import {
  validateAiVideoScriptInput,
  verifyLocalAiVideoPipelinePreflight,
} from './localAiPreflight';
import {
  buildHardwareVerdict,
  computeResourceBudget,
  evaluateHardwareTiers,
  normalizeRamCapPct,
  sampleLiveHardwareTelemetry,
  scanDesktopHardware,
  type LocalAiTierId,
} from './desktopHardware';
import {
  clearDesktopGeminiKey,
  getActiveDesktopCloudCreds,
  getActiveDesktopGeminiKey,
  getDesktopCloudConfigSummary,
  getDesktopResourcePolicy,
  recordCloudTokenUsage,
  resetCloudTokenLedger,
  saveDesktopCloudCreds,
  saveDesktopGeminiKey,
  saveDesktopResourcePolicy,
} from './desktopVault';
import {
  CLOUD_PROVIDER_DEFAULTS,
  assertSafeExternalBaseUrl,
  callExternalChatText,
  extractJsonFromLlmText,
  generateExternalSceneVisual,
  generateExternalSpeech,
  normalizeCloudProvider,
  resolveRequestCloudAi,
  testExternalAiConnection,
  transcribeExternalAudio,
} from './externalAi';
import {
  normalizeTextForNaturalSpeech,
  probeLocalTtsCapability,
  synthesizeLocalSpeechWav,
  type LocalVoiceProvider,
  type TtsEngineQuality,
} from './localTts';
import {
  VOICE_STUDIO_ASSETS,
  ensurePlayableAudioDataUrl,
  fetchVoiceStudioProfiles,
  importAssetToVoiceStudio,
  probeVoiceStudioLocal,
  resolveVoiceStudioAsset,
} from './voiceStudio';
import { buildStickmanArtDirectionPrompt } from './imageStylePrompts';
import {
  STICKMAN_LOCAL_LLM_RULES,
  STICKMAN_NEGATIVE_PROMPT,
  buildStickmanSvgArtPrompt,
  buildStructuredStickmanScenePrompt,
  deriveCharacterSheetFromScript,
} from '../src/utils/stickmanPromptKnowledge';
import {
  FFMPEG_WINDOWS_ESSENTIALS_URL,
  attachFfmpegSessionAudio,
  cancelFfmpegDownload,
  createFfmpegRenderSession,
  disposeFfmpegRenderSession,
  finishFfmpegRenderSession,
  getFfmpegDownloadState,
  getFfmpegRenderSession,
  pushFfmpegSessionFramesBatch,
  startFfmpegInAppDownload,
} from './ffmpegPipeline';
import {
  cancelLinkImportJob,
  cancelYtDlpInAppDownload,
  clearYoutubeCookies,
  getLinkFileEntry,
  getLinkImportJob,
  getYoutubeCookiesStatus,
  getYtDlpDownloadState,
  hasYtDlp,
  inspectVideoLink,
  saveYoutubeCookies,
  startLinkImportJob,
  startYtDlpInAppDownload,
} from './videoLinks';
import {
  cancelDesktopAddonsBundleInstall,
  getDesktopAddonsMirrorRegistry,
  getDesktopAddonsReport,
  startDesktopAddonsBundleInstall,
  type DesktopAddonId,
} from './desktopAddons';
import { registerSocialRoutes } from './socialRoutes';

dotenv.config();

const execFileAsync = promisify(execFile);

function isCloudAiConfigured(useDesktopVault = true): boolean {
  if (!process.env.VERCEL && useDesktopVault && getActiveDesktopCloudCreds()) {
    return true;
  }
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
}

function createGeminiClient(apiKey: string, apiVersion = 'v1beta'): GoogleGenAI {
  if (!apiKey) {
    throw new Error(
      'API Key AI belum diisi. Masukkan API Key Anda pada kotak Pengaturan API AI (Gemini, OpenAI, Claude, Groq, OpenRouter, dll).'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function getAiClient(apiVersion = 'v1beta', useDesktopVault = true): GoogleGenAI {
  const desktopKey = !process.env.VERCEL && useDesktopVault ? getActiveDesktopGeminiKey() : null;
  const envKey = process.env.GEMINI_API_KEY;
  const apiKey =
    desktopKey || (envKey && envKey !== 'MY_GEMINI_API_KEY' ? envKey : '');
  return createGeminiClient(apiKey, apiVersion);
}

async function withRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /429|503|RESOURCE_EXHAUSTED|UNAVAILABLE|timeout/i.test(msg);
      if (!isTransient || attempt === retries) break;
      await new Promise((r) => setTimeout(r, 800 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const LANGUAGE_NAME_MAP: Record<string, string> = {
  id: 'Indonesian (Bahasa Indonesia)',
  en: 'English',
  es: 'Spanish (Español)',
  pt: 'Portuguese (Português)',
  fr: 'French (Français)',
  de: 'German (Deutsch)',
  ja: 'Japanese (日本語)',
  ko: 'Korean (한국어)',
  zh: 'Simplified Chinese (简体中文)',
  ar: 'Arabic (العربية)',
  hi: 'Hindi (हिन्दी)',
};

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32mb' }));

  const serverStartedAt = new Date().toISOString();

  function readAppPackageVersion(): string {
    const candidates = [
      process.env.PAIJO_APP_ROOT ? path.join(process.env.PAIJO_APP_ROOT, 'package.json') : '',
      path.resolve(process.cwd(), 'package.json'),
    ].filter(Boolean);
    for (const pkgPath of candidates) {
      try {
        if (fs.existsSync(pkgPath)) {
          const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
          if (parsed.version) return String(parsed.version);
        }
      } catch {
        // try next candidate
      }
    }
    return '1.7.0';
  }

  function compareSemver(a: string, b: string): number {
    const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
      const da = pa[i] || 0;
      const db = pb[i] || 0;
      if (da > db) return 1;
      if (da < db) return -1;
    }
    return 0;
  }

  app.get('/api/health', async (_req, res) => {
    const ytDlpReady = await hasYtDlp();
    const aiConfigured = isCloudAiConfigured(true);
    res.json({
      ok: true,
      ytDlpReady,
      aiConfigured,
      version: readAppPackageVersion(),
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
    });
  });

  app.get('/api/app/version', async (_req, res) => {
    const ytDlpReady = await hasYtDlp();
    const aiConfigured = isCloudAiConfigured(true);
    res.json({
      name: 'Paijo Clip',
      version: readAppPackageVersion(),
      nodeVersion: process.version,
      serverStartedAt,
      checkedAt: new Date().toISOString(),
      ytDlpReady,
      aiConfigured,
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
    });
  });

  interface DesktopArtifactEntry {
    id: 'setup-exe' | 'portable-exe' | 'android-apk';
    kind: 'installer' | 'portable' | 'android_apk';
    source: 'local' | 'github';
    version: string;
    filename: string;
    sizeBytes: number;
    sha256?: string;
    downloadUrl: string;
    fullPath?: string;
    updatedAtMs: number;
  }

  const localShaCache = new Map<string, { size: number; mtimeMs: number; sha256: string }>();
  async function getLocalFileSha256(fullPath: string, size: number, mtimeMs: number): Promise<string> {
    const cached = localShaCache.get(fullPath);
    if (cached && cached.size === size && cached.mtimeMs === mtimeMs) {
      return cached.sha256;
    }
    const sha256 = await new Promise<string>((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(fullPath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', reject);
    });
    localShaCache.set(fullPath, { size, mtimeMs, sha256 });
    return sha256;
  }

  function extractGithubRepoFromUrl(raw: string): string {
    const clean = String(raw || '').trim();
    if (!clean) return '';
    if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean)) return clean;
    try {
      const u = new URL(clean);
      if (u.hostname.replace(/^www\./, '').toLowerCase() === 'github.com') {
        const parts = u.pathname.split('/').filter(Boolean);
        if (parts.length >= 2) {
          const candidate = `${parts[0]}/${parts[1]}`.replace(/\.git$/i, '');
          if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(candidate)) {
            return candidate;
          }
        }
      }
    } catch {
      // Ignore malformed URLs
    }
    return '';
  }

  const DEFAULT_DESKTOP_GITHUB_REPOS = [
    'danendrapradana42-star/paijo-clipper',
    'danendrapradana42-star/paijo-clip-v2-',
  ];

  function resolveDesktopGithubRepoCandidates(overrideRepo?: string): string[] {
    const rawCandidates = [
      extractGithubRepoFromUrl(overrideRepo || ''),
      process.env.DESKTOP_GITHUB_REPO || '',
      process.env.VITE_DESKTOP_GITHUB_REPO || '',
      process.env.GITHUB_REPOSITORY || '',
      process.env.VERCEL_GIT_REPO_OWNER && process.env.VERCEL_GIT_REPO_SLUG
        ? `${process.env.VERCEL_GIT_REPO_OWNER}/${process.env.VERCEL_GIT_REPO_SLUG}`
        : '',
      ...DEFAULT_DESKTOP_GITHUB_REPOS,
    ];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of rawCandidates) {
      const clean = String(raw || '').trim();
      if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean) && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        out.push(clean);
      }
    }
    return out;
  }

  function resolveDesktopGithubRepo(overrideRepo?: string): string {
    return resolveDesktopGithubRepoCandidates(overrideRepo)[0] || '';
  }

  function scanLocalDesktopArtifacts(): DesktopArtifactEntry[] {
    const appVersion = readAppPackageVersion();
    const rootCandidates = [
      process.env.PAIJO_APP_ROOT || '',
      process.cwd(),
    ].filter(Boolean);
    const searchDirs = new Set<string>();
    for (const root of rootCandidates) {
      searchDirs.add(path.resolve(root, 'release'));
      searchDirs.add(path.resolve(root, 'public', 'downloads'));
      searchDirs.add(path.resolve(root, 'android', 'app', 'build', 'outputs', 'apk', 'release'));
      searchDirs.add(path.resolve(root, 'android', 'app', 'build', 'outputs', 'apk', 'debug'));
    }

    const found: DesktopArtifactEntry[] = [];
    const seenNames = new Set<string>();

    for (const dir of searchDirs) {
      try {
        if (!fs.existsSync(dir)) continue;
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isFile()) continue;
          const isExe = /\.exe$/i.test(entry.name);
          const isApk = /\.apk$/i.test(entry.name);
          if (!isExe && !isApk) continue;
          if (/uninstaller/i.test(entry.name)) continue;
          if (seenNames.has(entry.name.toLowerCase())) continue;

          const fullPath = path.join(dir, entry.name);
          const stat = fs.statSync(fullPath);
          const minSize = isApk ? 3 * 1024 * 1024 : 20 * 1024 * 1024;
          if (!stat.isFile() || stat.size < minSize) continue;

          seenNames.add(entry.name.toLowerCase());
          const kind: 'installer' | 'portable' | 'android_apk' = isApk
            ? 'android_apk'
            : /portable/i.test(entry.name)
              ? 'portable'
              : 'installer';
          const id: 'setup-exe' | 'portable-exe' | 'android-apk' =
            kind === 'android_apk'
              ? 'android-apk'
              : kind === 'portable'
                ? 'portable-exe'
                : 'setup-exe';
          found.push({
            id,
            kind,
            source: 'local',
            version: appVersion,
            filename: entry.name,
            sizeBytes: stat.size,
            downloadUrl: `/api/desktop/download/${id}`,
            fullPath,
            updatedAtMs: Math.round(stat.mtimeMs),
          });
        }
      } catch {
        // ignore unreadable directories
      }
    }

    const rank = { installer: 0, portable: 1, android_apk: 2 };
    return found.sort((a, b) => rank[a.kind] - rank[b.kind]);
  }

  const githubReleaseCache = new Map<
    string,
    {
      expiresAt: number;
      version: string;
      releaseName: string;
      releaseNotes: string;
      releaseUrl: string | null;
      publishedAt: string | null;
      artifacts: DesktopArtifactEntry[];
    }
  >();

  async function fetchGithubDesktopArtifacts(repo: string): Promise<{
    version: string;
    releaseName: string;
    releaseNotes: string;
    releaseUrl: string | null;
    publishedAt: string | null;
    artifacts: DesktopArtifactEntry[];
  }> {
    if (!repo) {
      return {
        version: readAppPackageVersion(),
        releaseName: `Paijo Clip v${readAppPackageVersion()}`,
        releaseNotes: '',
        releaseUrl: null,
        publishedAt: null,
        artifacts: [],
      };
    }
    const cached = githubReleaseCache.get(repo);
    if (cached && cached.expiresAt > Date.now()) {
      return cached;
    }

    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'PaijoClip-Studio',
    };
    const ghToken = process.env.GITHUB_TOKEN || process.env.DESKTOP_GITHUB_TOKEN || '';
    if (ghToken) {
      headers.Authorization = `Bearer ${ghToken}`;
    }

    const extractExeFromRelease = (rel: {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      published_at?: string;
      draft?: boolean;
      assets?: Array<{
        name?: string;
        size?: number;
        browser_download_url?: string;
        updated_at?: string;
      }>;
    }) => {
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const ver =
        String(rel.tag_name || rel.name || readAppPackageVersion())
          .replace(/^v/i, '')
          .trim() || readAppPackageVersion();

      const validExeAssets = assets.filter(
        (a) =>
          a.name &&
          a.browser_download_url &&
          /\.exe$/i.test(a.name) &&
          !/uninstaller/i.test(a.name)
      );
      const validApkAsset =
        assets.find(
          (a) =>
            a.name &&
            a.browser_download_url &&
            /\.apk$/i.test(a.name) &&
            !/unsigned/i.test(a.name)
        ) ||
        assets.find((a) => a.name && a.browser_download_url && /\.apk$/i.test(a.name));

      const portableAsset = validExeAssets.find((a) => /portable/i.test(a.name || ''));
      const setupAsset =
        validExeAssets.find((a) => /setup/i.test(a.name || '') && !/portable/i.test(a.name || '')) ||
        validExeAssets.find((a) => !/portable/i.test(a.name || ''));

      const out: DesktopArtifactEntry[] = [];
      if (setupAsset?.name && setupAsset.browser_download_url) {
        out.push({
          id: 'setup-exe',
          kind: 'installer',
          source: 'github',
          version: ver,
          filename: setupAsset.name,
          sizeBytes: Number(setupAsset.size) || 0,
          downloadUrl: setupAsset.browser_download_url,
          updatedAtMs: Date.parse(setupAsset.updated_at || rel.published_at || '') || Date.now(),
        });
      }
      if (portableAsset?.name && portableAsset.browser_download_url) {
        out.push({
          id: 'portable-exe',
          kind: 'portable',
          source: 'github',
          version: ver,
          filename: portableAsset.name,
          sizeBytes: Number(portableAsset.size) || 0,
          downloadUrl: portableAsset.browser_download_url,
          updatedAtMs: Date.parse(portableAsset.updated_at || rel.published_at || '') || Date.now(),
        });
      }
      if (validApkAsset?.name && validApkAsset.browser_download_url) {
        out.push({
          id: 'android-apk',
          kind: 'android_apk',
          source: 'github',
          version: ver,
          filename: validApkAsset.name,
          sizeBytes: Number(validApkAsset.size) || 0,
          downloadUrl: validApkAsset.browser_download_url,
          updatedAtMs: Date.parse(validApkAsset.updated_at || rel.published_at || '') || Date.now(),
        });
      }
      return {
        version: ver,
        releaseName: rel.name || `v${ver}`,
        releaseNotes: String(rel.body || '').slice(0, 1200),
        releaseUrl: rel.html_url || `https://github.com/${repo}/releases`,
        publishedAt: rel.published_at || null,
        artifacts: out,
      };
    };

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const latestRes = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers,
        signal: controller.signal,
      });
      clearTimeout(timer);

      let parsed = {
        version: readAppPackageVersion(),
        releaseName: `Paijo Clip v${readAppPackageVersion()}`,
        releaseNotes: '',
        releaseUrl: null as string | null,
        publishedAt: null as string | null,
        artifacts: [] as DesktopArtifactEntry[],
      };

      if (latestRes.ok) {
        parsed = extractExeFromRelease(await latestRes.json());
      }

      if (parsed.artifacts.length === 0) {
        const listController = new AbortController();
        const listTimer = setTimeout(() => listController.abort(), 6000);
        const listRes = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=5`, {
          headers,
          signal: listController.signal,
        });
        clearTimeout(listTimer);

        if (listRes.ok) {
          const list = (await listRes.json()) as Array<{
            tag_name?: string;
            name?: string;
            body?: string;
            html_url?: string;
            published_at?: string;
            draft?: boolean;
            assets?: Array<{
              name?: string;
              size?: number;
              browser_download_url?: string;
              updated_at?: string;
            }>;
          }>;
          for (const rel of Array.isArray(list) ? list : []) {
            if (rel.draft) continue;
            const candidate = extractExeFromRelease(rel);
            if (candidate.artifacts.length > 0 || !parsed.releaseUrl) {
              parsed = candidate;
              if (candidate.artifacts.length > 0) break;
            }
          }
        }
      }

      githubReleaseCache.set(repo, {
        expiresAt: Date.now() + (parsed.artifacts.length > 0 ? 5 * 60 * 1000 : 60 * 1000),
        ...parsed,
      });
      return parsed;
    } catch {
      const fallback = {
        version: readAppPackageVersion(),
        releaseName: `Paijo Clip v${readAppPackageVersion()}`,
        releaseNotes: '',
        releaseUrl: null,
        publishedAt: null,
        artifacts: [] as DesktopArtifactEntry[],
      };
      githubReleaseCache.set(repo, {
        expiresAt: Date.now() + 30 * 1000,
        ...fallback,
      });
      return fallback;
    }
  }

  function readEnvExeArtifacts(fallbackVersion: string): DesktopArtifactEntry[] {
    const out: DesktopArtifactEntry[] = [];
    const pairs: Array<{
      urlRaw: string | undefined;
      id: 'setup-exe' | 'portable-exe' | 'android-apk';
      kind: 'installer' | 'portable' | 'android_apk';
      defaultFilename: string;
    }> = [
      {
        urlRaw: process.env.DESKTOP_SETUP_EXE_URL,
        id: 'setup-exe',
        kind: 'installer',
        defaultFilename: `Paijo Clip-${fallbackVersion}-Setup-x64.exe`,
      },
      {
        urlRaw: process.env.DESKTOP_PORTABLE_EXE_URL,
        id: 'portable-exe',
        kind: 'portable',
        defaultFilename: `Paijo Clip-${fallbackVersion}-Portable-x64.exe`,
      },
      {
        urlRaw: process.env.ANDROID_APK_URL || process.env.VITE_ANDROID_APK_URL,
        id: 'android-apk',
        kind: 'android_apk',
        defaultFilename: `Paijo-Clip-${fallbackVersion}-Android.apk`,
      },
    ];
    for (const item of pairs) {
      const clean = String(item.urlRaw || '').trim();
      if (!/^https?:\/\//i.test(clean)) continue;
      let filename = item.defaultFilename;
      try {
        const u = new URL(clean);
        const base = decodeURIComponent(u.pathname.split('/').pop() || '');
        if (/\.(exe|apk)$/i.test(base)) filename = base;
      } catch {
        // use default filename
      }
      out.push({
        id: item.id,
        kind: item.kind,
        source: 'github',
        version: fallbackVersion,
        filename,
        sizeBytes: 0,
        downloadUrl: clean,
        updatedAtMs: Date.now(),
      });
    }
    return out;
  }

  async function resolveMergedDesktopArtifacts(overrideRepo?: string): Promise<{
    version: string;
    githubConfigured: boolean;
    artifacts: DesktopArtifactEntry[];
  }> {
    const pkgVer = readAppPackageVersion();
    const localArtifacts = scanLocalDesktopArtifacts();
    const envUrlArtifacts = readEnvExeArtifacts(pkgVer);
    const repo = resolveDesktopGithubRepo(overrideRepo);
    const ghResult = repo
      ? await fetchGithubDesktopArtifacts(repo)
      : { version: pkgVer, artifacts: [] };

    const mergedByKind = new Map<'installer' | 'portable' | 'android_apk', DesktopArtifactEntry>();
    for (const envItem of envUrlArtifacts) {
      mergedByKind.set(envItem.kind, envItem);
    }
    for (const item of ghResult.artifacts) {
      mergedByKind.set(item.kind, item);
    }
    for (const localItem of localArtifacts) {
      mergedByKind.set(localItem.kind, localItem);
    }

    const rank = { installer: 0, portable: 1, android_apk: 2 };
    const merged = Array.from(mergedByKind.values()).sort(
      (a, b) => rank[a.kind] - rank[b.kind]
    );
    const bestVersion =
      merged.find((m) => m.version)?.version || ghResult.version || pkgVer;

    return {
      version: bestVersion,
      githubConfigured: Boolean(repo || envUrlArtifacts.length > 0),
      artifacts: merged,
    };
  }

  async function serializePublicArtifacts(artifacts: DesktopArtifactEntry[]) {
    return Promise.all(
      artifacts.map(async ({ fullPath, ...pub }) => {
        if (pub.source === 'local' && fullPath && fs.existsSync(fullPath)) {
          try {
            const st = fs.statSync(fullPath);
            const sha256 = await getLocalFileSha256(fullPath, st.size, Math.round(st.mtimeMs));
            return { ...pub, sha256 };
          } catch {
            return pub;
          }
        }
        return pub;
      })
    );
  }

  app.post('/api/app/check-update', async (req, res) => {
    const currentVersion = readAppPackageVersion();
    const clientVersion = String(req.body?.clientVersion || currentVersion).trim();
    const explicitRepo = String(req.body?.githubRepo || '').trim();
    const packageUrlHint = String(req.body?.packageUrl || '').trim();

    if (explicitRepo && !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(explicitRepo)) {
      res.status(400).json({ error: 'Format repositori GitHub harus "pemilik/nama-repo".' });
      return;
    }

    const repoCandidates = explicitRepo
      ? [explicitRepo]
      : resolveDesktopGithubRepoCandidates(packageUrlHint);
    const effectiveRepo = repoCandidates[0] || '';

    for (const repoCandidate of repoCandidates) {
      const gh = await fetchGithubDesktopArtifacts(repoCandidate);
      if (gh.releaseUrl || gh.artifacts.length > 0) {
        const updateAvailable = compareSemver(gh.version, clientVersion) > 0;
        res.json({
          source: 'github',
          repo: repoCandidate,
          clientVersion,
          serverVersion: currentVersion,
          latestVersion: gh.version,
          updateAvailable,
          releaseName: gh.releaseName,
          releaseNotes: gh.releaseNotes,
          releaseUrl: gh.releaseUrl,
          publishedAt: gh.publishedAt,
          artifacts: await serializePublicArtifacts(gh.artifacts),
          checkedAt: new Date().toISOString(),
        });
        return;
      }
    }

    if (explicitRepo) {
      res.status(404).json({
        error: `Rilis resmi tidak ditemukan pada repositori "${explicitRepo}".`,
      });
      return;
    }

    const merged = await resolveMergedDesktopArtifacts(effectiveRepo || undefined);
    let resolvedArtifacts = await serializePublicArtifacts(merged.artifacts);
    let latestServerVer =
      compareSemver(merged.version, currentVersion) > 0 ? merged.version : currentVersion;

    const remoteOriginCandidate = packageUrlHint || process.env.PAIJO_WEB_ORIGIN || '';
    if (
      resolvedArtifacts.length === 0 &&
      remoteOriginCandidate &&
      /^https:\/\//i.test(remoteOriginCandidate) &&
      !/\.(exe|apk)(\?|$)/i.test(remoteOriginCandidate)
    ) {
      try {
        const u = new URL(remoteOriginCandidate);
        const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
        const isLocalOrPrivate =
          host === 'localhost' ||
          host === '0.0.0.0' ||
          host === '::1' ||
          host.endsWith('.local') ||
          host === 'github.com' ||
          host.startsWith('127.') ||
          host.startsWith('10.') ||
          host.startsWith('192.168.') ||
          host.startsWith('169.254.') ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
          /^(fc|fd|fe80:)/i.test(host);
        if (!isLocalOrPrivate) {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 5000);
          const remoteRes = await fetch(`${u.origin}/api/desktop/info`, {
            headers: { Accept: 'application/json', 'User-Agent': 'PaijoClip-Desktop-Updater' },
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          if (remoteRes.ok) {
            const remoteData = (await remoteRes.json()) as {
              version?: string;
              artifacts?: DesktopArtifactEntry[];
            };
            if (Array.isArray(remoteData.artifacts) && remoteData.artifacts.length > 0) {
              resolvedArtifacts = remoteData.artifacts.map((a) => ({
                ...a,
                downloadUrl: a.downloadUrl.startsWith('/') ? `${u.origin}${a.downloadUrl}` : a.downloadUrl,
              }));
            }
            if (remoteData.version && compareSemver(remoteData.version, latestServerVer) > 0) {
              latestServerVer = remoteData.version;
            }
          }
        }
      } catch {
        // Non-fatal; keep local check result
      }
    }

    const serverAhead = compareSemver(latestServerVer, clientVersion) > 0;

    res.json({
      source: 'server',
      clientVersion,
      serverVersion: currentVersion,
      latestVersion: latestServerVer,
      updateAvailable: serverAhead,
      releaseName: `Paijo Clip v${latestServerVer}`,
      releaseNotes: '',
      releaseUrl: null,
      publishedAt: serverStartedAt,
      artifacts: resolvedArtifacts,
      checkedAt: new Date().toISOString(),
    });
  });

  app.get('/api/desktop/info', async (req, res) => {
    const repoOverride = typeof req.query.repo === 'string' ? req.query.repo : undefined;
    const resolved = await resolveMergedDesktopArtifacts(repoOverride);
    const publicArtifacts = await serializePublicArtifacts(resolved.artifacts);
    res.json({
      appName: 'Paijo Clip',
      version: resolved.version,
      platform: 'win32-x64',
      runtime: process.env.VERCEL ? 'vercel-serverless' : 'node-server',
      githubConfigured: resolved.githubConfigured,
      artifacts: publicArtifacts,
    });
  });

  app.get('/api/desktop/download/:artifactId', async (req, res) => {
    const artifactId = String(req.params.artifactId || '').trim();
    if (artifactId !== 'setup-exe' && artifactId !== 'portable-exe' && artifactId !== 'android-apk') {
      res.status(400).json({ error: 'Target unduhan aplikasi tidak valid.' });
      return;
    }

    const repoOverride = typeof req.query.repo === 'string' ? req.query.repo : undefined;
    const resolved = await resolveMergedDesktopArtifacts(repoOverride);
    const match =
      resolved.artifacts.find((a) => a.id === artifactId) ||
      (artifactId === 'android-apk' ? undefined : resolved.artifacts.find((a) => a.kind !== 'android_apk'));

    if (!match) {
      res.status(404).json({
        error:
          artifactId === 'android-apk'
            ? 'Rilis Android (.apk) belum tersedia saat ini.'
            : 'Rilis Windows (.exe) belum tersedia saat ini.',
      });
      return;
    }

    if (match.source === 'local' && match.fullPath && fs.existsSync(match.fullPath)) {
      const stat = fs.statSync(match.fullPath);
      const totalSize = stat.size;
      const sha256 = await getLocalFileSha256(
        match.fullPath,
        totalSize,
        Math.round(stat.mtimeMs)
      ).catch(() => '');

      res.setHeader(
        'Content-Type',
        match.kind === 'android_apk'
          ? 'application/vnd.android.package-archive'
          : 'application/vnd.microsoft.portable-executable'
      );
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${match.filename.replace(/"/g, '')}"`
      );
      if (sha256) {
        res.setHeader('X-Artifact-Sha256', sha256);
      }

      const rangeHeader = String(req.headers.range || '').trim();
      if (rangeHeader) {
        const rangeMatch = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader);
        if (!rangeMatch) {
          res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
          return;
        }
        const start = rangeMatch[1] ? parseInt(rangeMatch[1], 10) : 0;
        const requestedEnd = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : totalSize - 1;
        const end = Math.min(totalSize - 1, requestedEnd);

        if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
          res.status(416).setHeader('Content-Range', `bytes */${totalSize}`).end();
          return;
        }

        const chunkLength = end - start + 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(chunkLength));

        if (req.method === 'HEAD') {
          res.end();
          return;
        }

        const stream = fs.createReadStream(match.fullPath, { start, end });
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).end();
          else res.destroy();
        });
        stream.pipe(res);
        return;
      }

      res.setHeader('Content-Length', String(totalSize));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(match.fullPath).pipe(res);
      return;
    }

    if (/^https?:\/\//i.test(match.downloadUrl)) {
      res.redirect(302, match.downloadUrl);
      return;
    }

    res.status(404).json({
      error:
        artifactId === 'android-apk'
          ? 'Rilis Android (.apk) belum tersedia saat ini.'
          : 'Rilis Windows (.exe) belum tersedia saat ini.',
    });
  });

  app.get('/api/links/engine/status', async (_req, res) => {
    const ready = await hasYtDlp();
    res.json({
      ready,
      serverless: Boolean(process.env.VERCEL),
      download: getYtDlpDownloadState(),
    });
  });

  app.post('/api/links/engine/install', async (_req, res) => {
    const download = await startYtDlpInAppDownload();
    const ready = await hasYtDlp();
    res.json({ ready, serverless: Boolean(process.env.VERCEL), download });
  });

  app.post('/api/links/engine/cancel', (_req, res) => {
    cancelYtDlpInAppDownload();
    res.json({ ok: true, download: getYtDlpDownloadState() });
  });

  app.get('/api/links/cookies', (_req, res) => {
    res.json(getYoutubeCookiesStatus());
  });

  app.post('/api/links/cookies', async (req, res) => {
    try {
      const cookiesText = String(req.body?.cookiesText || '');
      const status = await saveYoutubeCookies(cookiesText);
      res.json(status);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal menyimpan cookies YouTube.',
      });
    }
  });

  app.delete('/api/links/cookies', async (_req, res) => {
    const status = await clearYoutubeCookies();
    res.json(status);
  });

  app.post('/api/links/info', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      const info = await inspectVideoLink(url);
      res.json(info);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Link video tidak valid.',
      });
    }
  });

  app.post('/api/links/import', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      const quality = String(req.body?.quality || '720');
      const fetchSubtitles = req.body?.fetchSubtitles !== false;
      const job = await startLinkImportJob({ url, quality, fetchSubtitles });
      res.json(job);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memulai unduhan link video.',
      });
    }
  });

  app.get('/api/links/jobs/:jobId', (req, res) => {
    const job = getLinkImportJob(String(req.params.jobId || ''));
    if (!job) {
      res.status(404).json({ error: 'Job unduhan tidak ditemukan atau sudah kedaluwarsa.' });
      return;
    }
    res.json(job);
  });

  app.post('/api/links/jobs/:jobId/cancel', (req, res) => {
    const cancelled = cancelLinkImportJob(String(req.params.jobId || ''));
    res.json({ ok: cancelled });
  });

  app.get('/api/links/file/:fileId', (req, res) => {
    const entry = getLinkFileEntry(String(req.params.fileId || ''));
    if (!entry) {
      res.status(404).json({ error: 'File sementara sudah kedaluwarsa atau tidak ditemukan.' });
      return;
    }
    res.sendFile(entry.path);
  });

  // Backwards-compatible YouTube route aliases powered by multi-platform resolver
  app.post('/api/youtube/info', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      const info = await inspectVideoLink(url);
      res.json(info);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Link video tidak valid.',
      });
    }
  });

  app.post('/api/youtube/import', async (req, res) => {
    try {
      const url = String(req.body?.url || '').trim();
      const quality = String(req.body?.quality || '720');
      let job = await startLinkImportJob({ url, quality, fetchSubtitles: true });
      while (
        job.status === 'queued' ||
        job.status === 'installing_engine' ||
        job.status === 'fetching_info' ||
        job.status === 'downloading' ||
        job.status === 'processing'
      ) {
        await new Promise((r) => setTimeout(r, 400));
        const next = getLinkImportJob(job.jobId);
        if (!next) break;
        job = next;
      }
      if (job.status === 'done' && job.result) {
        res.json(job.result);
        return;
      }
      res.status(422).json({
        error: job.error || 'Gagal mengunduh video dari link.',
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal mengunduh link video.',
      });
    }
  });

  app.get('/api/youtube/file/:fileId', (req, res) => {
    const entry = getLinkFileEntry(String(req.params.fileId || ''));
    if (!entry) {
      res.status(404).json({ error: 'File sementara sudah kedaluwarsa atau tidak ditemukan.' });
      return;
    }
    res.sendFile(entry.path);
  });

  // Universal BYOK AI Connection Tester (Web & Desktop)
  app.post('/api/ai/test-connection', async (req, res) => {
    try {
      const isWebMode = Boolean(process.env.VERCEL) || String(req.body?.clientMode || 'web') !== 'desktop';
      const reqProvider = normalizeCloudProvider(
        req.headers['x-paijo-ai-provider'] ?? req.body?.provider
      );
      const reqKey = String(req.headers['x-paijo-ai-key'] || req.body?.apiKey || '').trim();
      const reqModel = String(req.headers['x-paijo-ai-model'] || req.body?.model || '').trim();
      const reqBaseUrl = String(req.headers['x-paijo-ai-base-url'] || req.body?.baseUrl || '').trim();

      let creds =
        reqProvider !== 'server_default' && reqKey
          ? {
              provider: reqProvider,
              apiKey: reqKey,
              model: reqModel,
              imageModel: '',
              ttsModel: '',
              ttsVoice: '',
              baseUrl: reqBaseUrl,
              source: 'request_byok' as const,
            }
          : resolveRequestCloudAi(req, { allowDesktopVault: !isWebMode });

      if (!creds) {
        res.status(400).json({
          ok: false,
          error: 'Masukkan API Key terlebih dahulu untuk menguji koneksi AI.',
        });
        return;
      }

      const result = await testExternalAiConnection(creds, !isWebMode);
      res.json({
        ...result,
        providerLabel: CLOUD_PROVIDER_DEFAULTS[result.provider].label,
        source: creds.source,
      });
    } catch (err: unknown) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  // Opt-in AI Audio Transcription (Gemini 3.5 Transcribe, OpenAI Whisper, Groq Whisper, or Custom)
  app.post('/api/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType, language, durationSec, consentConfirmed, clientMode } =
        req.body ?? {};
      if (!consentConfirmed) {
        res.status(400).json({ error: 'Persetujuan pengguna diperlukan sebelum mengirim audio ke layanan transkripsi.' });
        return;
      }
      if (!audioBase64 || typeof audioBase64 !== 'string') {
        res.status(400).json({ error: 'Data audio tidak ditemukan.' });
        return;
      }

      const isWebMode = Boolean(process.env.VERCEL) || String(clientMode || 'web') !== 'desktop';
      const creds = resolveRequestCloudAi(req, {
        allowDesktopVault: !isWebMode,
        allowServerEnvFallback: isWebMode,
      });
      if (!creds) {
        if (!isWebMode) {
          const activeTier = getDesktopResourcePolicy().selectedTierId;
          const localWhisper = await transcribeLocalWhisperWav({
            audioBase64,
            language: String(language || 'auto').toLowerCase(),
            tierId: activeTier,
          });
          if (localWhisper) {
            res.json({ cues: localWhisper.cues, engineUsed: localWhisper.engineUsed });
            return;
          }
          const engines = await probeLocalAiEngines();
          if (engines.binaries.whisper.available && !engines.binaries.whisperModel?.available) {
            res.status(422).json({
              error:
                'Whisper CLI lokal sudah terpasang, tetapi model bahasa Whisper (ggml-*.bin) belum ditemukan. Unduh model lewat Paket Addon Desktop atau isi API Key AI.',
            });
            return;
          }
          res.status(422).json({
            error:
              'Belum ada API Key AI dan Whisper CLI lokal tidak ditemukan. Isi API Key (Gemini, OpenAI, atau Groq) di menu Kunci API AI atau unggah file subtitle .srt/.vtt.',
          });
          return;
        }
        res.status(400).json({
          error: 'API Key belum diisi. Isi API Key (Gemini, OpenAI, atau Groq) di kotak API AI atau unggah subtitle .srt/.vtt.',
        });
        return;
      }

      const langKey = String(language || 'auto').toLowerCase();

      if (creds.provider !== 'gemini') {
        const extCues = await transcribeExternalAudio({
          creds,
          audioBase64,
          mimeType: String(mimeType || 'audio/wav'),
          language: langKey,
          allowLocalDesktop: !isWebMode,
        });
        const sorted = extCues.sort((a, b) => a.start - b.start);
        const tokenUsage = recordCloudTokenUsage({
          feature: 'transcribe',
          model: `${creds.provider}:whisper`,
          usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0 },
        });
        res.json({ cues: sorted, ...(tokenUsage ? { tokenUsage } : {}) });
        return;
      }

      const ai = createGeminiClient(creds.apiKey);
      const langHint =
        langKey === 'auto'
          ? 'the spoken language'
          : LANGUAGE_NAME_MAP[langKey] || 'Indonesian (Bahasa Indonesia)';
      const durInfo = Number(durationSec) > 0 ? `The audio duration is approximately ${Number(durationSec).toFixed(1)} seconds.` : '';

      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.5-transcribe',
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: String(mimeType || 'audio/wav'),
                  data: audioBase64,
                },
              },
              {
                text: `Transcribe the spoken dialogue accurately in ${langHint}. ${durInfo} Return a JSON array of subtitle cues with start (seconds), end (seconds), and text (short natural sentence or phrase of 4-12 words). Ensure timestamps are monotonic, non-overlapping, and stay within the audio duration.`,
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  start: { type: Type.NUMBER, description: 'Start timestamp in seconds' },
                  end: { type: Type.NUMBER, description: 'End timestamp in seconds' },
                  text: { type: Type.STRING, description: 'Transcribed spoken text' },
                },
                required: ['start', 'end', 'text'],
              },
            },
          },
        })
      );

      const rawText = (response.text ?? '[]').trim();
      const cleanedJson = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      let parsed: Array<{ start: number; end: number; text: string }> = [];
      try {
        const direct = JSON.parse(cleanedJson);
        if (Array.isArray(direct)) parsed = direct;
      } catch {
        const objMatches = cleanedJson.match(/\{[^{}]*"start"\s*:\s*[\d.]+[^{}]*"end"\s*:\s*[\d.]+[^{}]*"text"\s*:\s*"(?:[^"\\]|\\.)*"[^{}]*\}/g);
        if (objMatches) {
          for (const item of objMatches) {
            try {
              parsed.push(JSON.parse(item));
            } catch {
              // skip malformed partial object
            }
          }
        }
      }

      const cues = (Array.isArray(parsed) ? parsed : [])
        .map((c) => ({
          start: Math.max(0, Number(c.start) || 0),
          end: Math.max(0.2, Number(c.end) || 0),
          text: String(c.text || '').trim(),
        }))
        .filter((c) => c.text && c.end > c.start)
        .sort((a, b) => a.start - b.start);

      const tokenUsage = recordCloudTokenUsage({
        feature: 'transcribe',
        model: 'gemini-3.5-transcribe',
        usageMetadata: (response as { usageMetadata?: unknown }).usageMetadata,
      });

      res.json({ cues, ...(tokenUsage ? { tokenUsage } : {}) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Transkripsi AI gagal: ${msg}` });
    }
  });

  // Probe available local AI, device hardware specs, RAM caps, & offline speech engines (Desktop runtime only)
  app.get('/api/ai-video/local-status', async (req, res) => {
    try {
      const modeParam = typeof req.query.mode === 'string' ? req.query.mode.trim() : '';
      const isWeb = Boolean(process.env.VERCEL) || modeParam === 'web';
      const aiConfigured = isCloudAiConfigured(!isWeb);

      if (isWeb) {
        res.json({
          desktopOnly: true,
          builtinStory: { available: false, label: 'Khusus Aplikasi Desktop' },
          ollama: { available: false, endpoint: 'http://127.0.0.1:11434', models: [] },
          openaiLocal: { available: false, endpoint: 'http://127.0.0.1:1234/v1', models: [] },
          cloudGemini: { available: aiConfigured },
          binaries: {
            ffmpeg: { available: false, optimized: false, accelerators: [] },
            whisper: { available: false },
          },
          localTts: {
            osSpeechAvailable: false,
            osEngineName: 'Gemini Cloud TTS + Voice Studio',
            cadenceAvailable: false,
            voiceStudioAvailable: false,
            voiceStudioEndpoint: 'http://127.0.0.1:3900',
            voiceStudioProfilesCount: 0,
          },
        });
        return;
      }

      const customEndpoint =
        typeof req.query.endpoint === 'string' ? req.query.endpoint.trim() : undefined;
      const ffmpegPath =
        typeof req.query.ffmpegPath === 'string' ? req.query.ffmpegPath.trim() : undefined;
      const whisperPath =
        typeof req.query.whisperPath === 'string' ? req.query.whisperPath.trim() : undefined;
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

      const savedPolicy = getDesktopResourcePolicy();
      const ramCapPct =
        req.query.ramCapPct !== undefined
          ? normalizeRamCapPct(req.query.ramCapPct)
          : savedPolicy.ramCapPct;

      const [engines, tts, hardware] = await Promise.all([
        probeLocalAiEngines(customEndpoint, { forceRefresh, ffmpegPath, whisperPath }),
        probeLocalTtsCapability(),
        scanDesktopHardware(forceRefresh),
      ]);

      const installedModels = [...engines.ollama.models, ...engines.openaiLocal.models];
      const tiers = evaluateHardwareTiers(hardware, ramCapPct, installedModels);
      const verdict = buildHardwareVerdict(hardware, tiers, ramCapPct);
      const resourceBudget = computeResourceBudget(
        hardware,
        ramCapPct,
        savedPolicy.selectedTierId,
        installedModels[0] || ''
      );
      const cloudConfig = getDesktopCloudConfigSummary();

      res.json({
        desktopOnly: false,
        ...engines,
        localTts: tts,
        hardware,
        tiers,
        verdict,
        resourceBudget,
        resourcePolicy: {
          ...savedPolicy,
          ramCapPct,
        },
        cloudConfig,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: msg });
    }
  });

  const rejectNonDesktopRequest = (req: express.Request, res: express.Response): boolean => {
    const modeQuery = typeof req.query.mode === 'string' ? req.query.mode.trim() : '';
    const clientMode = String(req.body?.clientMode || '').trim();
    if (Boolean(process.env.VERCEL) || modeQuery === 'web' || clientMode === 'web') {
      res.status(403).json({ error: 'Pengaturan perangkat & vault API lokal hanya tersedia di aplikasi Desktop.' });
      return true;
    }
    return false;
  };

  app.post('/api/desktop/ai-policy', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const { ramCapPct, selectedTierId, localModel } = req.body ?? {};
      const policy = saveDesktopResourcePolicy({ ramCapPct, selectedTierId });
      const hardware = await scanDesktopHardware(false);
      const engines = await probeLocalAiEngines();
      const installedModels = [...engines.ollama.models, ...engines.openaiLocal.models];
      const tiers = evaluateHardwareTiers(hardware, policy.ramCapPct, installedModels);
      const verdict = buildHardwareVerdict(hardware, tiers, policy.ramCapPct);
      const resourceBudget = computeResourceBudget(
        hardware,
        policy.ramCapPct,
        policy.selectedTierId,
        String(localModel || installedModels[0] || '')
      );
      res.json({
        resourcePolicy: policy,
        hardware,
        tiers,
        verdict,
        resourceBudget,
      });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/hardware/live', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const savedPolicy = getDesktopResourcePolicy();
      const ramCapPct =
        req.query.ramCapPct !== undefined
          ? normalizeRamCapPct(req.query.ramCapPct)
          : savedPolicy.ramCapPct;
      const tierRaw = typeof req.query.tierId === 'string' ? req.query.tierId.trim() : '';
      const validTiers = new Set<LocalAiTierId>([
        'tier_instant_builtin',
        'tier_compact_3b',
        'tier_optimal_16g_4g',
        'tier_pro_14b',
      ]);
      const tierId: LocalAiTierId = validTiers.has(tierRaw as LocalAiTierId)
        ? (tierRaw as LocalAiTierId)
        : savedPolicy.selectedTierId;

      const snapshot = await sampleLiveHardwareTelemetry(ramCapPct, tierId);
      res.setHeader('Cache-Control', 'no-store');
      res.json(snapshot);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/desktop/cloud-config', (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    res.json(getDesktopCloudConfigSummary());
  });

  app.post('/api/desktop/cloud-config/key', (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const { apiKey, provider, model, imageModel, ttsModel, ttsVoice, baseUrl } = req.body ?? {};
      const summary =
        provider !== undefined ||
        model !== undefined ||
        imageModel !== undefined ||
        ttsModel !== undefined ||
        ttsVoice !== undefined ||
        baseUrl !== undefined
          ? saveDesktopCloudCreds({
              apiKey: apiKey !== undefined ? String(apiKey) : undefined,
              provider,
              model,
              imageModel,
              ttsModel,
              ttsVoice,
              baseUrl,
            })
          : saveDesktopGeminiKey(String(apiKey || ''));
      res.json(summary);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/desktop/cloud-config/key', (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    res.json(clearDesktopGeminiKey());
  });

  app.post('/api/desktop/cloud-config/test', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const creds = resolveRequestCloudAi(req, {
        allowDesktopVault: true,
        allowServerEnvFallback: false,
      });
      if (!creds) {
        throw new Error('Belum ada API Key yang tersimpan di vault Desktop.');
      }
      const tested = await testExternalAiConnection(creds, true);
      const tokenUsage = recordCloudTokenUsage({
        feature: 'test',
        model: `${tested.provider}:${tested.model}`,
        usageMetadata: {
          promptTokenCount: tested.usage.promptTokens,
          candidatesTokenCount: tested.usage.outputTokens,
          totalTokenCount: tested.usage.totalTokens,
        },
      });
      res.json({
        ok: true,
        provider: tested.provider,
        model: tested.model,
        reply: tested.reply || 'SIAP',
        tokenUsage,
        cloudConfig: getDesktopCloudConfigSummary(),
      });
    } catch (err: unknown) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        cloudConfig: getDesktopCloudConfigSummary(),
      });
    }
  });

  app.post('/api/desktop/tokens/reset', (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    resetCloudTokenLedger();
    res.json(getDesktopCloudConfigSummary());
  });

  // Unified Desktop Addons Bundle (FFmpeg+FFprobe, yt-dlp, Whisper CLI, Tier Whisper Model & Tier LLM Model)
  const parseValidTierId = (raw: unknown): LocalAiTierId | undefined => {
    const val = String(raw || '').trim() as LocalAiTierId;
    if (
      val === 'tier_instant_builtin' ||
      val === 'tier_compact_3b' ||
      val === 'tier_optimal_16g_4g' ||
      val === 'tier_pro_14b'
    ) {
      return val;
    }
    return undefined;
  };

  app.get('/api/desktop/addons/status', async (req, res) => {
    const modeQuery = typeof req.query.mode === 'string' ? req.query.mode.trim() : '';
    if (Boolean(process.env.VERCEL) || modeQuery === 'web') {
      res.status(403).json({ error: 'Paket addon desktop hanya tersedia di aplikasi Desktop.' });
      return;
    }
    try {
      res.setHeader('Cache-Control', 'no-store');
      const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
      const ffmpegPath =
        typeof req.query.ffmpegPath === 'string' ? req.query.ffmpegPath.trim() : undefined;
      const whisperPath =
        typeof req.query.whisperPath === 'string' ? req.query.whisperPath.trim() : undefined;
      const tierId = parseValidTierId(req.query.tierId);
      const report = await getDesktopAddonsReport({ refresh, ffmpegPath, whisperPath, tierId });
      res.json(report);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/desktop/addons/mirrors', async (req, res) => {
    const modeQuery = typeof req.query.mode === 'string' ? req.query.mode.trim() : '';
    if (Boolean(process.env.VERCEL) || modeQuery === 'web') {
      res.status(403).json({ error: 'Mirror addon desktop hanya tersedia di aplikasi Desktop.' });
      return;
    }
    try {
      res.setHeader('Cache-Control', 'no-store');
      const tierId = parseValidTierId(req.query.tierId);
      const registry = await getDesktopAddonsMirrorRegistry({ tierId });
      res.json(registry);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/addons/install-all', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const allowed = new Set<DesktopAddonId>([
        'ffmpeg',
        'ytdlp',
        'whisper_cli',
        'whisper_model',
        'ollama_model',
      ]);
      const rawAddons = Array.isArray(req.body?.addons) ? req.body.addons : [];
      const requestedIds = rawAddons
        .map((id: unknown) => String(id || '').trim() as DesktopAddonId)
        .filter((id: DesktopAddonId) => allowed.has(id));
      const tierId = parseValidTierId(req.body?.tierId);
      const job = await startDesktopAddonsBundleInstall(
        requestedIds.length > 0 ? requestedIds : undefined,
        tierId
      );
      res.json(job);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/addons/cancel', (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    res.json(cancelDesktopAddonsBundleInstall());
  });

  // Direct Standalone Qwen2.5:3B GGUF Download, Verification & Management (Independent of Ollama)
  app.get('/api/desktop/llm/qwen3b/status', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      res.setHeader('Cache-Control', 'no-store');
      const verify = req.query.verify === '1' || req.query.verify === 'true';
      const status = await getQwen3bManagementStatus({ verify });
      res.json(status);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/llm/qwen3b/download', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const includeEngine = req.body?.includeEngine !== false;
      const status = await startQwen3bDirectDownload({ includeEngine });
      res.json(status);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/llm/qwen3b/cancel', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const status = await cancelQwen3bDirectDownload();
      res.json(status);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/llm/qwen3b/verify', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const status = await getQwen3bManagementStatus({ verify: true });
      res.json(status);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/llm/qwen3b/start', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const started = await startAndVerifyQwen3bStandalone();
      res.json(started);
    } catch (err: unknown) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.delete('/api/desktop/llm/qwen3b', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const status = await deleteQwen3bWeights();
      res.json(status);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/hardware/optimize', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const allowBinaryUpgrade = req.body?.allowBinaryUpgrade !== false;
      const tierId = parseValidTierId(req.body?.tierId);
      const report = await optimizeDesktopHardwareForAi({ allowBinaryUpgrade, tierId });
      res.json(report);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/ai-video/preflight', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const tierId = parseValidTierId(req.body?.tierId);
      const customEndpoint =
        typeof req.body?.localEndpoint === 'string' ? req.body.localEndpoint.trim() : undefined;
      const scriptInput = req.body?.scriptInput ?? (req.body?.prompt !== undefined ? req.body : undefined);
      const report = await verifyLocalAiVideoPipelinePreflight({
        scriptInput,
        tierId,
        customEndpoint,
        verifyGguf: req.body?.verifyGguf !== false,
      });
      res.json(report);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  // Desktop FFmpeg In-App Installer & Direct Download Package
  app.get('/api/desktop/ffmpeg/download-status', (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...getFfmpegDownloadState(),
      packageUrl: FFMPEG_WINDOWS_ESSENTIALS_URL,
    });
  });

  app.post('/api/desktop/ffmpeg/download', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const state = await startFfmpegInAppDownload();
      res.json(state);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/ffmpeg/cancel-download', (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    cancelFfmpegDownload();
    res.json(getFfmpegDownloadState());
  });

  // Streaming Off-Realtime Desktop FFmpeg Render Pipeline
  const rawBinaryMiddleware = express.raw({ type: 'application/octet-stream', limit: '48mb' });

  app.post('/api/desktop/ffmpeg/session', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const { width = 720, height = 1280, fps = 30, format = 'mp4', tierId } = req.body ?? {};
      const session = await createFfmpegRenderSession({
        width: Number(width) || 720,
        height: Number(height) || 1280,
        fps: Number(fps) || 30,
        format: format === 'webm' ? 'webm' : 'mp4',
        tierId: parseValidTierId(tierId),
      });
      res.json(session);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/ffmpeg/session/:id/audio', rawBinaryMiddleware, async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      if (!buf.length) {
        res.status(400).json({ error: 'Audio WAV kosong.' });
        return;
      }
      await attachFfmpegSessionAudio(req.params.id, buf);
      res.json({ ok: true, bytes: buf.length });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/ffmpeg/session/:id/frames', rawBinaryMiddleware, async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
      if (!buf.length) {
        res.status(400).json({ error: 'Paket frame kosong.' });
        return;
      }
      const out = await pushFfmpegSessionFramesBatch(req.params.id, buf);
      res.json(out);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.post('/api/desktop/ffmpeg/session/:id/finish', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    try {
      const finished = await finishFfmpegRenderSession(req.params.id);
      res.json(finished);
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/desktop/ffmpeg/session/:id/result', (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    const sess = getFfmpegRenderSession(req.params.id);
    if (!sess || !fs.existsSync(sess.outputPath)) {
      res.status(404).json({ error: 'Hasil render FFmpeg tidak ditemukan.' });
      return;
    }
    res.setHeader('Content-Type', sess.format === 'webm' ? 'video/webm' : 'video/mp4');
    res.setHeader('X-FFmpeg-Codec', sess.codecUsed);
    const stream = fs.createReadStream(sess.outputPath);
    stream.on('close', () => {
      void disposeFfmpegRenderSession(req.params.id);
    });
    stream.on('error', () => {
      void disposeFfmpegRenderSession(req.params.id);
    });
    stream.pipe(res);
  });

  app.delete('/api/desktop/ffmpeg/session/:id', async (req, res) => {
    if (rejectNonDesktopRequest(req, res)) return;
    await disposeFfmpegRenderSession(req.params.id);
    res.json({ ok: true });
  });

  // VoiceStudio local proxy routes (Desktop) + GitHub Voice Studio samples list (Web & Desktop)
  app.get('/api/voice-studio/status', async (req, res) => {
    const modeParam = typeof req.query.mode === 'string' ? req.query.mode.trim() : '';
    const isWeb = Boolean(process.env.VERCEL) || modeParam === 'web';
    const samples = VOICE_STUDIO_ASSETS.map((a) => ({
      id: a.id,
      sampleAlias: a.sampleAlias,
      displayName: a.displayName,
      label: a.label,
      publicUrl: a.publicUrl,
      language: a.language,
    }));
    if (isWeb) {
      res.json({
        available: false,
        desktopOnly: true,
        endpoint: '',
        profiles: [],
        samples,
      });
      return;
    }
    const status = await probeVoiceStudioLocal();
    res.json({
      ...status,
      desktopOnly: false,
      samples,
    });
  });

  app.get('/api/voice-studio/profiles', async (req, res) => {
    const modeParam = typeof req.query.mode === 'string' ? req.query.mode.trim() : '';
    if (Boolean(process.env.VERCEL) || modeParam === 'web') {
      res.status(403).json({ error: 'VoiceStudio lokal hanya tersedia di aplikasi desktop.' });
      return;
    }
    try {
      const status = await probeVoiceStudioLocal();
      if (!status.available) {
        res.status(503).json({ error: 'VoiceStudio lokal (127.0.0.1:3900) belum berjalan.' });
        return;
      }
      const profiles =
        status.profiles.length > 0 ? status.profiles : await fetchVoiceStudioProfiles();
      res.json({ profiles, endpoint: status.endpoint });
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal membaca profil VoiceStudio.',
      });
    }
  });

  app.post('/api/voice-studio/import-sample', async (req, res) => {
    if (Boolean(process.env.VERCEL) || req.body?.clientMode === 'web') {
      res.status(403).json({ error: 'Impor VoiceStudio lokal hanya tersedia di aplikasi desktop.' });
      return;
    }
    try {
      const { sampleId, permissionConfirmed } = req.body ?? {};
      if (!permissionConfirmed) {
        res.status(400).json({
          error: 'Centang pernyataan izin pemilik suara sebelum membuat profil di VoiceStudio.',
        });
        return;
      }
      const created = await importAssetToVoiceStudio(String(sampleId || 'ricky'));
      res.json(created);
    } catch (err: unknown) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Gagal mengimpor sampel ke VoiceStudio.',
      });
    }
  });

  // AI Video Text Generation Agent (Desktop: Local Built-in/Ollama/LM Studio or Gemini; Web: Gemini API Key only)
  app.post('/api/ai-video/text', async (req, res) => {
    const reqAbortCtrl = new AbortController();
    const onResClose = () => {
      if (!res.writableEnded) {
        reqAbortCtrl.abort();
      }
    };
    res.on('close', onResClose);

    try {
      const {
        prompt,
        sceneCount = 22,
        targetDurationMin = 5,
        language = 'id',
        visualTheme = 'cinematic',
        videoType = 'general',
        aspectRatio = '9:16',
        aiProvider = 'local_auto',
        localModel = '',
        localEndpoint = '',
        localTierId,
        ramCapPct,
        clientMode = 'web',
      } = req.body ?? {};

      const validation = validateAiVideoScriptInput({
        prompt,
        sceneCount,
        targetDurationMin,
        language,
        visualTheme,
        videoType,
        aspectRatio,
      });
      if (!validation.valid) {
        res.status(400).json({
          error: validation.errors[0] || 'Format input naskah tidak valid.',
          validationErrors: validation.errors,
        });
        return;
      }

      const cleanPrompt = validation.normalized.prompt;
      const safeMinutes = validation.normalized.targetDurationMin;
      const targetTotalSec = validation.normalized.targetTotalSec;
      const targetScenes = validation.normalized.sceneCount;
      const perSceneTarget = Math.max(12, Math.round(targetTotalSec / targetScenes));
      const langCode = validation.normalized.language;
      const langLabel = LANGUAGE_NAME_MAP[langCode] || 'Indonesian (Bahasa Indonesia)';
      const safeTheme = validation.normalized.visualTheme;
      const safeRatio = validation.normalized.aspectRatio;
      const framingLabel =
        safeRatio === '16:9'
          ? 'widescreen 16:9'
          : safeRatio === '1:1'
            ? 'square 1:1'
            : safeRatio === '4:5'
              ? 'portrait 4:5'
              : 'vertical 9:16';

      const isWebMode = Boolean(process.env.VERCEL) || String(clientMode) !== 'desktop';
      const desktopUserCloudCreds = !isWebMode
        ? resolveRequestCloudAi(req, { allowDesktopVault: true, allowServerEnvFallback: false })
        : null;
      let provider: LocalAiProvider = isWebMode
        ? 'gemini'
        : (String(aiProvider || 'local_auto') as LocalAiProvider);

      if (!isWebMode && provider === 'gemini' && !desktopUserCloudCreds) {
        provider = 'local_auto';
      }

      if (provider === 'local_builtin') {
        const hw = await scanDesktopHardware(false);
        const result = generateBuiltinLocalScript({
          prompt: cleanPrompt,
          targetScenes,
          targetTotalSec,
          language: langCode,
          visualTheme: safeTheme,
          videoType: validation.normalized.videoType,
          aspectRatio: safeRatio,
        });
        const builtinFallbackReason =
          hw.gpus.length > 0
            ? `Mode AI Bawaan (CPU) dipilih; GPU ${hw.primaryGpuName} tidak digunakan untuk naskah ini.`
            : undefined;
        res.json({
          ...result,
          hardwareOptimization: {
            usedGpu: false,
            backendUsed: 'cpu',
            gpuOffloadLayers: 0,
            gpuName: hw.primaryGpuName,
            gpuArchitecture: hw.primaryGpuArchitecture || 'cpu-integrated',
            ...(builtinFallbackReason ? { fallbackReason: builtinFallbackReason } : {}),
          },
          ...(builtinFallbackReason ? { resourceNotice: builtinFallbackReason } : {}),
        });
        return;
      }

      if (provider === 'local_ollama' || provider === 'local_openai' || provider === 'local_auto') {
        const policy = getDesktopResourcePolicy();
        const activeCap = ramCapPct !== undefined ? normalizeRamCapPct(ramCapPct) : policy.ramCapPct;
        const activeTier = (localTierId || policy.selectedTierId) as LocalAiTierId;
        const hw = await scanDesktopHardware(true);
        const budget = computeResourceBudget(hw, activeCap, activeTier, String(localModel || ''));
        const resourceLimit = {
          numCtx: budget.recommendedNumCtx,
          numThread: budget.maxSafeThreads,
          numGpu: budget.recommendedNumGpu,
          maxTokens: budget.recommendedMaxOutputTokens,
          keepAlive: budget.keepAlive,
        };

        const notices: string[] = [];
        if (budget.preFlightBlocked && budget.blockReason) {
          notices.push(budget.blockReason);
        }

        const customEp = String(localEndpoint || '').trim();
        const preferredModel = String(localModel || '').trim();

        const buildHwPayload = (execMeta?: {
          usedGpu: boolean;
          backendUsed: string;
          gpuOffloadLayers: number;
          fallbackReason?: string;
        }) => {
          const usedGpu = Boolean(execMeta?.usedGpu);
          let fallbackReason = execMeta?.fallbackReason;
          if (!usedGpu && hw.gpus.length > 0 && !fallbackReason) {
            fallbackReason =
              budget.recommendedNumGpu <= 0
                ? `GPU ${hw.primaryGpuName} (${hw.vramGb} GB VRAM) tidak mencukupi untuk offload penuh tier ini; berjalan optimal pada ${budget.maxSafeThreads} thread CPU.`
                : `GPU ${hw.primaryGpuName} belum dapat diaktifkan pada runtime LLM; sistem memakai ${budget.maxSafeThreads} thread CPU.`;
          }
          if (fallbackReason) {
            notices.push(fallbackReason);
          }
          return {
            usedGpu,
            backendUsed: execMeta?.backendUsed || (usedGpu ? budget.preferredGpuBackend : 'cpu'),
            gpuOffloadLayers: execMeta?.gpuOffloadLayers ?? 0,
            gpuName: hw.primaryGpuName,
            gpuArchitecture: hw.primaryGpuArchitecture || 'cpu-integrated',
            ...(fallbackReason ? { fallbackReason } : {}),
          };
        };

        if (!budget.preFlightBlocked && activeTier !== 'tier_instant_builtin') {
          const status = await probeLocalAiEngines(customEp || undefined);
          const attemptOrder: Array<'ollama' | 'openai'> =
            provider === 'local_openai'
              ? ['openai', 'ollama']
              : ['ollama', 'openai'];

          for (const candidate of attemptOrder) {
            if (reqAbortCtrl.signal.aborted) return;

            if (candidate === 'ollama') {
              const ollamaCustomEp =
                provider === 'local_ollama' && customEp && !customEp.endsWith('/v1')
                  ? customEp
                  : '';
              const shouldTryOllama =
                provider === 'local_ollama' ||
                (status.ollama.available && status.ollama.models.length > 0);
              if (!shouldTryOllama || (!status.ollama.available && provider !== 'local_ollama')) {
                continue;
              }
              try {
                const ollamaRes = await generateOllamaScript({
                  prompt: cleanPrompt,
                  targetScenes,
                  targetTotalSec,
                  safeMinutes,
                  language: langCode,
                  langLabel,
                  visualTheme: safeTheme,
                  videoType: validation.normalized.videoType,
                  aspectRatio: safeRatio,
                  endpoint: ollamaCustomEp || status.ollama.endpoint || undefined,
                  model: preferredModel || status.ollama.models[0] || undefined,
                  resourceLimit,
                  signal: reqAbortCtrl.signal,
                });
                const hardwareOptimization = buildHwPayload(ollamaRes.hardwareOptimization);
                res.json({
                  ...ollamaRes,
                  hardwareOptimization,
                  resourceBudgetApplied: budget,
                  ...(notices.length ? { resourceNotice: Array.from(new Set(notices)).join(' · ') } : {}),
                });
                return;
              } catch (err) {
                if ((err as { name?: string })?.name === 'AbortError' || reqAbortCtrl.signal.aborted) {
                  return;
                }
                notices.push(
                  `Ollama tidak dapat dipakai (${err instanceof Error ? err.message : String(err)})`
                );
              }
            }

            if (candidate === 'openai') {
              const hasEmbedded = getEmbeddedLlmStatus().available;
              const shouldTryOpenAi =
                provider === 'local_openai' || status.openaiLocal.available || hasEmbedded;
              if (!shouldTryOpenAi) continue;
              try {
                const openAiRes = await generateOpenAiCompatScript({
                  prompt: cleanPrompt,
                  targetScenes,
                  targetTotalSec,
                  safeMinutes,
                  language: langCode,
                  langLabel,
                  visualTheme: safeTheme,
                  videoType: validation.normalized.videoType,
                  aspectRatio: safeRatio,
                  endpoint: customEp || (status.openaiLocal.available ? status.openaiLocal.endpoint : undefined),
                  model: preferredModel || status.openaiLocal.models[0] || undefined,
                  resourceLimit,
                  signal: reqAbortCtrl.signal,
                });
                const hardwareOptimization = buildHwPayload(openAiRes.hardwareOptimization);
                res.json({
                  ...openAiRes,
                  hardwareOptimization,
                  resourceBudgetApplied: budget,
                  ...(notices.length ? { resourceNotice: Array.from(new Set(notices)).join(' · ') } : {}),
                });
                return;
              } catch (err) {
                if ((err as { name?: string })?.name === 'AbortError' || reqAbortCtrl.signal.aborted) {
                  return;
                }
                notices.push(
                  `LLM Mandiri/OpenAI lokal tidak tersedia (${err instanceof Error ? err.message : String(err)})`
                );
              }
            }
          }
        }

        if (reqAbortCtrl.signal.aborted) return;

        // Always succeed cleanly using Paijo Built-in Local Story AI on Desktop if heavy local LLM is unavailable/blocked
        const builtinRes = generateBuiltinLocalScript({
          prompt: cleanPrompt,
          targetScenes,
          targetTotalSec,
          language: langCode,
          visualTheme: safeTheme,
          videoType: validation.normalized.videoType,
          aspectRatio: safeRatio,
        });
        const fallbackHw = buildHwPayload({
          usedGpu: false,
          backendUsed: 'cpu',
          gpuOffloadLayers: 0,
          fallbackReason:
            hw.gpus.length > 0
              ? `GPU ${hw.primaryGpuName} tidak terpakai karena runtime LLM lokal belum siap; sistem mengoptimalkan ${budget.maxSafeThreads} thread CPU.`
              : undefined,
        });
        const uniqueNotices = Array.from(new Set(notices));
        const noticeText = uniqueNotices.length
          ? `${uniqueNotices.join(' · ')}. Dialihkan otomatis ke AI Bawaan Desktop agar pembuatan naskah tetap berjalan.`
          : undefined;
        res.json({
          ...builtinRes,
          hardwareOptimization: fallbackHw,
          resourceBudgetApplied: budget,
          ...(noticeText ? { resourceNotice: noticeText } : {}),
        });
        return;
      }

      const cloudCreds = isWebMode
        ? resolveRequestCloudAi(req, { allowDesktopVault: false, allowServerEnvFallback: true })
        : desktopUserCloudCreds;
      if (!cloudCreds) {
        throw new Error(
          'API Key AI belum diisi. Buka menu Kunci API AI untuk memasukkan API Key Anda (Google Gemini, OpenAI, Claude, OpenRouter, Groq, DeepSeek, xAI, atau Custom).'
        );
      }

      const scriptSystemInstruction =
        `You are an experienced documentary and short/long-form video director, storyboard artist, and scriptwriter. Write substantive, concrete, natural spoken scenes that meet the exact target duration (minimum 5 minutes). Never use em dashes or empty AI clichés like "unlock", "seamless", "elevate", "testament", or "in today's fast-paced world". Output strictly valid JSON matching the requested schema.\n\n${STICKMAN_LOCAL_LLM_RULES}`;
      const scriptUserPrompt = `Create a ${framingLabel} long-form explainer/storytelling video script about: "${cleanPrompt}".
Language for title, summary, visualTitle, and narration: ${langLabel}.
Language for imagePrompt: English (strictly follow the 6-part Google Flow Stickman format).
Style/type: ${videoType}, visual mood: ${visualTheme}, aspect ratio: ${safeRatio}.
Minimum total duration: ${safeMinutes} minutes (${targetTotalSec} seconds).
Generate exactly ${targetScenes} sequential scenes structured clearly from Hook -> Context -> Deep Dive Sections -> Real Examples -> Conclusion & Call-to-Action.
Each scene must be around ${perSceneTarget} seconds long (12-18 seconds), with:
- rich, natural, non-repetitive spoken narration (~30-46 words per scene, properly punctuated for crisp voice-over pacing),
- a concise visualTitle (3-6 words),
- a complete 6-part English imagePrompt strictly following the Google Flow Stickman standard: "[SCENE XX] <action + role-coded stickman characters & emotions>. Setting: <concrete location & props>. Composition: <camera angle + left/right staging>. Lighting and color: <time of day + flat 3-color palette>. Style and continuity: hand-drawn 2D cartoon doodle with clean black outlines and flat colors; every stickman has a round white face with only eyes, eyebrows and a mouth (no nose), no hair, thin line arms and legs. Restrictions: ONE single image, not a collage or multi-panel; ${safeRatio}; no text, letters, numbers, labels, logos or watermarks; no realistic or 3D rendering."
Return valid JSON object with fields:
{
  "title": string,
  "summary": string,
  "scenes": [
    { "visualTitle": string, "narration": string, "imagePrompt": string, "durationSec": number }
  ]
}`;

      let raw: {
        title?: string;
        summary?: string;
        scenes?: Array<{ visualTitle: string; narration: string; imagePrompt: string; durationSec: number }>;
      } = {};
      let engineUsedLabel = `${cloudCreds.provider}-cloud`;
      let usageMetaForLedger: unknown = undefined;

      if (cloudCreds.provider !== 'gemini') {
        const extOut = await callExternalChatText({
          creds: cloudCreds,
          systemInstruction: scriptSystemInstruction,
          userPrompt: scriptUserPrompt,
          jsonMode: true,
          maxTokens: 6000,
          allowLocalDesktop: !isWebMode,
        });
        raw = extractJsonFromLlmText(extOut.rawText) as typeof raw;
        engineUsedLabel = `${CLOUD_PROVIDER_DEFAULTS[cloudCreds.provider].label} (${extOut.model})`;
        usageMetaForLedger = {
          promptTokenCount: extOut.usage.promptTokens,
          candidatesTokenCount: extOut.usage.outputTokens,
          totalTokenCount: extOut.usage.totalTokens,
        };
      } else {
        const ai = createGeminiClient(cloudCreds.apiKey, 'v1beta');
        const geminiModel = cloudCreds.model || 'gemini-4-hydrogen';
        const response = await withRetry(() =>
          ai.models.generateContent({
            model: geminiModel,
            contents: scriptUserPrompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              systemInstruction: scriptSystemInstruction,
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING, description: 'Catchy video title' },
                  summary: { type: Type.STRING, description: 'One-sentence video summary' },
                  scenes: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        visualTitle: { type: Type.STRING, description: 'Short 3-6 word headline shown on the scene' },
                        narration: { type: Type.STRING, description: 'Spoken narration script (~30-46 words for ~14s)' },
                        imagePrompt: { type: Type.STRING, description: `Visual background description for ${safeRatio} frame` },
                        durationSec: { type: Type.NUMBER, description: 'Scene duration in seconds (12-22)' },
                      },
                      required: ['visualTitle', 'narration', 'imagePrompt', 'durationSec'],
                    },
                  },
                },
                required: ['title', 'summary', 'scenes'],
              },
            },
          })
        );
        raw = extractJsonFromLlmText(response.text ?? '{}') as typeof raw;
        engineUsedLabel = `Gemini (${geminiModel})`;
        usageMetaForLedger = (response as { usageMetadata?: unknown }).usageMetadata;
      }

      const rawScenes = Array.isArray(raw.scenes) ? raw.scenes : [];
      if (!rawScenes.length) {
        throw new Error('Model tidak menghasilkan daftar adegan.');
      }

      const baseDurations = rawScenes.map((sc) =>
        Math.max(11, Math.min(28, Number(sc.durationSec) || perSceneTarget))
      );
      const rawSum = baseDurations.reduce((a, b) => a + b, 0);
      const requiredMinSec = Math.max(300, targetTotalSec);
      const scale = rawSum < requiredMinSec ? requiredMinSec / Math.max(1, rawSum) : 1;

      const fullNarrationForSheet = rawScenes
        .map((s) => `${s.visualTitle || ''} ${s.narration || ''}`)
        .join(' ');
      const lockedCharacterSheet = deriveCharacterSheetFromScript(
        String(raw.title || cleanPrompt),
        fullNarrationForSheet
      );

      let cursor = 0;
      const scenes = rawScenes.map((sc, idx) => {
        const dur = Math.round(baseDurations[idx] * scale * 10) / 10;
        const startSec = cursor;
        const endSec = cursor + dur;
        cursor = endSec;
        return {
          index: idx,
          visualTitle: String(sc.visualTitle || `Adegan ${idx + 1}`).trim(),
          narration: String(sc.narration || '').trim(),
          captionText: String(sc.narration || '').trim(),
          imagePrompt: buildStructuredStickmanScenePrompt({
            sceneIndex: idx,
            visualTitle: String(sc.visualTitle || '').trim(),
            narration: String(sc.narration || '').trim(),
            rawCue: String(sc.imagePrompt || sc.visualTitle || '').trim(),
            aspectRatio: safeRatio,
            characterSheet: lockedCharacterSheet,
          }),
          durationSec: dur,
          timestampLabel: `${formatClock(startSec)} – ${formatClock(endSec)}`,
        };
      });

      const tokenUsage = recordCloudTokenUsage({
        feature: 'script',
        model: engineUsedLabel,
        usageMetadata: usageMetaForLedger,
      });

      res.json({
        title: raw.title || cleanPrompt,
        summary: raw.summary || '',
        totalDurationSec: cursor,
        scenes,
        engineUsed: engineUsedLabel,
        ...(tokenUsage ? { tokenUsage } : {}),
      });
    } catch (err: unknown) {
      if (reqAbortCtrl.signal.aborted) {
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Pembuatan naskah AI gagal: ${msg}` });
    } finally {
      res.off('close', onResClose);
    }
  });

  // Automated Scene Image Generation (Local SD/OpenAI Image Endpoint OR Script & Timestamp-Grounded AI Vector SVG)
  app.post('/api/ai-video/scene-image', async (req, res) => {
    try {
      const {
        visualTitle = '',
        imagePrompt = '',
        narration = '',
        timestampLabel = '',
        durationSec = 0,
        sceneIndex = -1,
        totalScenes = 0,
        videoTitle = '',
        prevVisualTitle = '',
        nextVisualTitle = '',
        videoType = 'general',
        aspectRatio = '9:16',
        width = 720,
        height = 1280,
        theme = 'cinematic',
        imageStyle = 'stickman',
        engineMode = 'auto',
        localImageEndpoint = '',
        clientMode = 'web',
      } = req.body ?? {};

      const cleanImageStyle = String(imageStyle || 'stickman').trim().toLowerCase() || 'stickman';
      const cleanNarration = String(narration || '').trim();
      const cleanVisualTitle = String(visualTitle || '').trim();
      const cleanPrompt = String(imagePrompt || cleanNarration || cleanVisualTitle || '').trim();
      if (!cleanPrompt && !cleanNarration) {
        res.status(400).json({ error: 'Prompt dan narasi adegan kosong.' });
        return;
      }

      const cleanTimestamp = String(timestampLabel || '').trim();
      const cleanVideoTitle = String(videoTitle || '').trim();
      const cleanPrevTitle = String(prevVisualTitle || '').trim();
      const cleanNextTitle = String(nextVisualTitle || '').trim();
      const cleanDur = Number(durationSec) > 0 ? Number(durationSec) : undefined;
      const cleanIdx = Number.isInteger(Number(sceneIndex)) && Number(sceneIndex) >= 0 ? Number(sceneIndex) : undefined;
      const cleanTotal = Number.isInteger(Number(totalScenes)) && Number(totalScenes) > 0 ? Number(totalScenes) : undefined;

      // Extract concrete numbers/keywords to surface alignment metadata
      const combinedText = `${cleanVisualTitle} ${cleanNarration} ${cleanPrompt}`;
      const matchedKeywords = Array.from(
        new Set(
          (
            combinedText.match(
              /\b(?:Rp\.?\s?\d[\d.,]*(?:\s?(?:jt|juta|rb|ribu|miliar))?|\d+(?:[.,]\d+)?\s?%|\d+\s?(?:hari|bulan|tahun|langkah|menit|detik|tips|cara|aturan|persen|steps?|days?|months?|years?)|[A-Za-zÀ-ÿ]{5,})\b/gi
            ) || []
          )
            .map((w) => w.trim())
            .filter(
              (w) =>
                !/^(adalah|untuk|dengan|dalam|tidak|yang|bukan|seperti|karena|sudah|bisa|akan|sangat|lebih|harus|kalau|tetapi|namun|hanya|semua|setiap|sebuah|orang|video|adegan|visual|scene|frame|image|prompt|about|which|their|there|these|would|could|should)$/i.test(
                  w
                )
            )
        )
      ).slice(0, 6);

      const groundedVisualSummary = [
        cleanIdx !== undefined && cleanTotal ? `Scene ${cleanIdx + 1}/${cleanTotal}` : '',
        cleanTimestamp ? `@ ${cleanTimestamp}` : '',
        cleanVisualTitle,
      ]
        .filter(Boolean)
        .join(' · ');

      const w = Math.max(360, Math.min(1280, Math.round(Number(width) || 720)));
      const h = Math.max(360, Math.min(1280, Math.round(Number(height) || 1280)));
      const isDesktop = !process.env.VERCEL && String(clientMode) === 'desktop';

      const groundedRasterPrompt =
        cleanImageStyle === 'stickman'
          ? buildStickmanArtDirectionPrompt({
              videoTitle: cleanVideoTitle,
              sceneIndex: cleanIdx,
              totalScenes: cleanTotal,
              timestampLabel: cleanTimestamp,
              visualTitle: cleanVisualTitle,
              narration: cleanNarration,
              imagePrompt: cleanPrompt,
              prevVisualTitle: cleanPrevTitle,
              aspectRatio: String(aspectRatio || '9:16'),
            })
          : [
              cleanVideoTitle ? `Video topic: "${cleanVideoTitle.slice(0, 120)}".` : '',
              cleanIdx !== undefined && cleanTotal ? `Scene ${cleanIdx + 1} of ${cleanTotal}` : '',
              cleanTimestamp ? `timestamp ${cleanTimestamp}` : '',
              cleanVisualTitle ? `headline "${cleanVisualTitle.slice(0, 90)}"` : '',
              cleanNarration ? `illustrating narration: "${cleanNarration.slice(0, 320)}"` : '',
              `visual direction: ${cleanPrompt.slice(0, 360)}`,
              `${theme} style, crisp documentary composition, no watermarks, no garbled text.`,
            ]
              .filter(Boolean)
              .join(', ');

      // Path 1: Local Stable Diffusion / OpenAI-compatible Image Generation Endpoint (Desktop)
      if (isDesktop && (engineMode === 'local_image' || (engineMode === 'auto' && localImageEndpoint))) {
        const safeLocalBase = await assertSafeExternalBaseUrl(
          String(localImageEndpoint || 'http://127.0.0.1:7860'),
          true
        );
        try {
          if (/\/v1(\/images\/generations)?$/i.test(safeLocalBase)) {
            const targetUrl = /\/images\/generations$/i.test(safeLocalBase)
              ? safeLocalBase
              : `${safeLocalBase}/images/generations`;
            const imgRes = await fetch(targetUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                prompt: groundedRasterPrompt,
                size: w > h ? '1024x768' : h > w ? '768x1024' : '1024x1024',
                response_format: 'b64_json',
              }),
            });
            if (imgRes.ok) {
              const payload = (await imgRes.json()) as {
                data?: Array<{ b64_json?: string; url?: string }>;
              };
              const b64 = payload.data?.[0]?.b64_json;
              if (b64) {
                res.json({
                  imageDataUrl: `data:image/png;base64,${b64}`,
                  source: 'local_image',
                  visualSummary: groundedVisualSummary,
                  matchedKeywords,
                  timestampLabel: cleanTimestamp,
                });
                return;
              }
            }
          } else {
            const sdUrl = /\/sdapi\/v1\/txt2img$/i.test(safeLocalBase)
              ? safeLocalBase
              : `${safeLocalBase}/sdapi/v1/txt2img`;
            const sdRatio = String(aspectRatio || '16:9');
            const sdW = sdRatio === '16:9' ? 1024 : sdRatio === '1:1' ? 768 : sdRatio === '4:5' ? 640 : 576;
            const sdH = sdRatio === '16:9' ? 576 : sdRatio === '1:1' ? 768 : sdRatio === '4:5' ? 800 : 1024;
            const sdRes = await fetch(sdUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                prompt: groundedRasterPrompt,
                negative_prompt: STICKMAN_NEGATIVE_PROMPT,
                steps: 28,
                cfg_scale: 7.5,
                sampler_name: 'DPM++ 2M Karras',
                width: sdW,
                height: sdH,
              }),
            });
            if (sdRes.ok) {
              const payload = (await sdRes.json()) as { images?: string[] };
              const b64 = payload.images?.[0];
              if (b64) {
                res.json({
                  imageDataUrl: `data:image/png;base64,${b64}`,
                  source: 'local_image',
                  visualSummary: groundedVisualSummary,
                  matchedKeywords,
                  timestampLabel: cleanTimestamp,
                });
                return;
              }
            }
          }
        } catch {
          if (engineMode === 'local_image') {
            res.status(502).json({ error: 'Endpoint gambar lokal tidak merespons.' });
            return;
          }
        }
      }

      // Path 2: User BYOK Cloud Provider (OpenAI/xAI raster images or Claude/OpenRouter/Groq/DeepSeek/Gemini SVG synthesis)
      // On Desktop without a user key, skip server env fallback so local Studio Art / local SD stays primary.
      const cloudCreds = resolveRequestCloudAi(req, {
        allowDesktopVault: isDesktop,
        allowServerEnvFallback: !isDesktop,
      });
      if ((engineMode === 'ai_vector' || engineMode === 'auto') && cloudCreds) {
        if (cloudCreds.provider !== 'gemini') {
          const generated = await generateExternalSceneVisual({
            creds: cloudCreds,
            visualTitle: cleanVisualTitle,
            imagePrompt: cleanPrompt,
            narration: cleanNarration,
            timestampLabel: cleanTimestamp,
            durationSec: cleanDur,
            sceneIndex: cleanIdx,
            totalScenes: cleanTotal,
            videoTitle: cleanVideoTitle,
            prevVisualTitle: cleanPrevTitle,
            nextVisualTitle: cleanNextTitle,
            width: w,
            height: h,
            aspectRatio: String(aspectRatio || '9:16'),
            theme: String(theme || 'cinematic'),
            imageStyle: cleanImageStyle,
            preferRaster: engineMode === 'auto',
            allowLocalDesktop: isDesktop,
          });
          recordCloudTokenUsage({
            feature: 'script',
            model: `${cloudCreds.provider}:${generated.model}`,
            usageMetadata: { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0 },
          });
          res.json({
            imageDataUrl: generated.imageDataUrl,
            source: generated.source,
            visualSummary: groundedVisualSummary,
            matchedKeywords,
            timestampLabel: cleanTimestamp,
          });
          return;
        }

        // Primary Gemini raster illustration generator (matches Stickman Google Flow comic quality)
        if (engineMode === 'auto') {
          const rasterAi = createGeminiClient(cloudCreds.apiKey, 'v1');
          const allowedRatios = new Set(['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']);
          const safeAspectRatio = allowedRatios.has(String(aspectRatio || '')) ? String(aspectRatio) : '9:16';
          const imageModel =
            cloudCreds.imageModel && /image|nano-banana/i.test(cloudCreds.imageModel)
              ? cloudCreds.imageModel
              : 'gemini-3.1-flash-lite-image';
          try {
            const imgInteraction = await withRetry(() =>
              rasterAi.interactions.create({
                model: imageModel,
                input: groundedRasterPrompt,
                response_format: {
                  type: 'image',
                  aspect_ratio: safeAspectRatio,
                },
                store: false,
              } as never)
            );
            const imgOut = (
              imgInteraction as { output_image?: { data?: string; mime_type?: string } }
            ).output_image;
            if (imgOut?.data) {
              const rawUsage = (
                imgInteraction as {
                  usage?: {
                    total_input_tokens?: number;
                    total_output_tokens?: number;
                    total_tokens?: number;
                  };
                }
              ).usage;
              recordCloudTokenUsage({
                feature: 'script',
                model: imageModel,
                usageMetadata: rawUsage
                  ? {
                      promptTokenCount: Number(rawUsage.total_input_tokens) || 0,
                      candidatesTokenCount: Number(rawUsage.total_output_tokens) || 0,
                      totalTokenCount: Number(rawUsage.total_tokens) || 0,
                    }
                  : { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0 },
              });
              res.json({
                imageDataUrl: `data:${imgOut.mime_type || 'image/png'};base64,${imgOut.data}`,
                source: 'ai_raster',
                modelUsed: imageModel,
                visualSummary: groundedVisualSummary,
                matchedKeywords,
                timestampLabel: cleanTimestamp,
              });
              return;
            }
          } catch {
            // Fall through cleanly to our free-tier 2D Stickman Comic SVG AI director below
          }
        }

        const isStickmanSvg = cleanImageStyle === 'stickman';
        const ai = createGeminiClient(cloudCreds.apiKey, 'v1beta');
        const svgModelCandidates = Array.from(
          new Set(
            [
              'gemini-3.5-flash',
              'gemini-3-flash-preview',
              cloudCreds.model || '',
              'gemini-3.5-flash-lite',
            ].filter(Boolean)
          )
        );

        const validateAndSanitizeGeminiSvg = (raw: string): { svg: string | null; reason?: string } => {
          const m = /<svg[\s\S]*<\/svg>/i.exec(raw);
          if (!m?.[0]) return { svg: null, reason: 'missing <svg>...</svg> root tag' };
          let cleaned = m[0]
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
            .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
            .replace(/https?:\/\/[^\s"'<>]+/gi, '')
            .trim();
          if (isStickmanSvg) {
            // Strictly enforce zero text/letters/numbers inside stickman scene artwork
            cleaned = cleaned.replace(/<text\b[\s\S]*?<\/text>/gi, '');
          }
          if (cleaned.length < (isStickmanSvg ? 1200 : 750)) {
            return { svg: null, reason: 'SVG markup is too sparse/short' };
          }
          const primCount = (
            cleaned.match(/<(path|rect|circle|ellipse|polygon|polyline|line|g)\b/gi) || []
          ).length;
          if (primCount < (isStickmanSvg ? 20 : 10)) {
            return {
              svg: null,
              reason: `only ${primCount} shapes found; need at least ${isStickmanSvg ? 20 : 12} layered shapes`,
            };
          }
          if (!isStickmanSvg && !/<(linearGradient|radialGradient)\b/i.test(cleaned)) {
            return { svg: null, reason: 'missing <linearGradient> or <radialGradient> inside <defs>' };
          }
          const withViewBox = /viewBox\s*=/i.test(cleaned)
            ? cleaned
            : cleaned.replace(/<svg/i, `<svg viewBox="0 0 ${w} ${h}"`);
          return { svg: withViewBox };
        };

        const buildGeminiSvgPrompt = (retryReason?: string) =>
          isStickmanSvg
            ? buildStickmanSvgArtPrompt({
                videoTitle: cleanVideoTitle,
                sceneIndex: cleanIdx,
                totalScenes: cleanTotal,
                timestampLabel: cleanTimestamp,
                visualTitle: cleanVisualTitle,
                narration: cleanNarration,
                imagePrompt: cleanPrompt,
                aspectRatio: String(aspectRatio || '16:9'),
                width: w,
                height: h,
                retryHint: retryReason,
              })
            : `You are an elite editorial documentary art director & vector illustrator.
Design a crisp, story-accurate, layered SVG illustration (25 to 45 clean shapes) that LITERALLY depicts the spoken narration at this exact video timestamp. NO generic abstract circles, NO unrelated filler backgrounds.

Video Topic: "${cleanVideoTitle.slice(0, 120) || cleanVisualTitle.slice(0, 80)}"
Scene Headline: "${cleanVisualTitle.slice(0, 90)}"
Exact Spoken Narration: "${cleanNarration.slice(0, 480) || cleanPrompt.slice(0, 360)}"
Concrete Visual Direction: "${cleanPrompt.slice(0, 380)}"
Canvas: aspect ratio ${aspectRatio}, EXACT viewBox="0 0 ${w} ${h}" width="${w}" height="${h}".
${retryReason ? `\nFix previous issue (${retryReason}): output a complete, valid SVG with 25-45 layered shapes and proper <defs> gradients.` : ''}

Strict rules:
- Output ONLY raw valid <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">...</svg> with zero markdown fences and zero commentary.
- Define 3 to 5 gradients inside <defs>.
- Keep bottom 22% visually calmer for subtitles.
- Never include <script>, <foreignObject>, inline event handlers, or external URLs.`;

        const runSvgWithFallback = async (retryReason?: string) => {
          let lastErr: unknown;
          for (const candidateModel of svgModelCandidates) {
            try {
              const interaction = await ai.interactions.create({
                model: candidateModel,
                input: buildGeminiSvgPrompt(retryReason),
                generation_config: {
                  thinking_level: 'low',
                  max_output_tokens: 4800,
                },
                store: false,
              } as never);
              const outText = String(interaction.output_text || '').trim();
              if (outText) {
                const rawUsage = (
                  interaction as {
                    usage?: {
                      total_input_tokens?: number;
                      total_output_tokens?: number;
                      total_tokens?: number;
                    };
                  }
                ).usage;
                const usageMeta = rawUsage
                  ? {
                      promptTokenCount: Number(rawUsage.total_input_tokens) || 0,
                      candidatesTokenCount: Number(rawUsage.total_output_tokens) || 0,
                      totalTokenCount: Number(rawUsage.total_tokens) || 0,
                    }
                  : undefined;
                return {
                  outText,
                  modelUsed: candidateModel,
                  usage: usageMeta,
                };
              }
            } catch (err: unknown) {
              lastErr = err;
            }
          }
          if (lastErr) throw lastErr;
          return { outText: '', modelUsed: svgModelCandidates[0], usage: undefined };
        };

        let attempt = await runSvgWithFallback();
        let validated = validateAndSanitizeGeminiSvg(attempt.outText);
        if (!validated.svg) {
          attempt = await runSvgWithFallback(validated.reason);
          validated = validateAndSanitizeGeminiSvg(attempt.outText);
        }

        if (validated.svg) {
          recordCloudTokenUsage({
            feature: 'script',
            model: attempt.modelUsed,
            usageMetadata: attempt.usage,
          });

          const b64Svg = Buffer.from(validated.svg, 'utf8').toString('base64');
          res.json({
            imageDataUrl: `data:image/svg+xml;base64,${b64Svg}`,
            source: 'ai_vector',
            modelUsed: attempt.modelUsed,
            visualSummary: groundedVisualSummary,
            matchedKeywords,
            timestampLabel: cleanTimestamp,
          });
          return;
        }
      }

      res.status(422).json({
        fallbackRecommended: true,
        error: 'Gunakan generator Studio Art lokal untuk adegan ini.',
      });
    } catch (err: unknown) {
      res.status(500).json({
        fallbackRecommended: true,
        error: err instanceof Error ? err.message : 'Gagal membuat gambar adegan AI.',
      });
    }
  });

  // Bounded in-memory TTS cache to avoid redundant API calls on retries/re-renders
  type CachedTtsPayload = {
    audioDataUrl: string;
    engineUsed: string;
    engineQuality: TtsEngineQuality;
    isFallbackTone?: boolean;
    tokenUsage?: unknown;
  };
  const ttsAudioCache = new Map<string, CachedTtsPayload>();
  const setCachedTts = (key: string, val: CachedTtsPayload) => {
    if (ttsAudioCache.size >= 80) {
      const firstKey = ttsAudioCache.keys().next().value;
      if (firstKey) ttsAudioCache.delete(firstKey);
    }
    ttsAudioCache.set(key, val);
  };

  const BCP47_TTS_LANG_MAP: Record<string, string> = {
    id: 'id-ID',
    en: 'en-US',
    es: 'es-ES',
    pt: 'pt-BR',
    fr: 'fr-FR',
    de: 'de-DE',
    ja: 'ja-JP',
    ko: 'ko-KR',
    zh: 'zh-CN',
    ar: 'ar-SA',
    hi: 'hi-IN',
  };

  // Voice Preview Database manifest (serves pre-generated instant 0ms style previews)
  const getVoicePreviewDir = () => {
    const root = process.env.PAIJO_APP_ROOT || process.cwd();
    return path.join(root, 'public', 'assets', 'voice-previews');
  };
  const readVoicePreviewManifest = () => {
    const manifestFile = path.join(getVoicePreviewDir(), 'manifest.json');
    try {
      if (fs.existsSync(manifestFile)) {
        return JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as {
          version: number;
          updatedAt: string;
          styles: string[];
          entries: Record<
            string,
            {
              voiceId: string;
              style: string;
              url: string;
              language: string;
              durationSec: number;
              bytes: number;
              engineUsed: string;
            }
          >;
        };
      }
    } catch {
      // return empty manifest fallback
    }
    return { version: 1, updatedAt: new Date().toISOString(), styles: ['original'], entries: {} };
  };
  const persistPreviewToLocalDb = async (params: {
    voiceId: string;
    style: string;
    language: string;
    audioDataUrl: string;
    engineUsed: string;
  }): Promise<string | null> => {
    if (process.env.VERCEL) return null;
    try {
      const m = /^data:audio\/([^;]+);base64,(.+)$/i.exec(params.audioDataUrl);
      if (!m) return null;
      const rawBuf = Buffer.from(m[2], 'base64');
      if (rawBuf.length < 128) return null;
      const dir = getVoicePreviewDir();
      fs.mkdirSync(dir, { recursive: true });
      const slugMap: Record<string, string> = {
        original: 'original',
        'Calm, warm documentary storyteller': 'storytelling',
        'Clear, engaging short-form video narrator': 'shorts',
        'Bright, friendly and engaging host': 'bright',
        'Energetic, fast-paced YouTube creator': 'energetic',
        'Confident professional presenter': 'presenter',
      };
      const safeVoice = params.voiceId.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase();
      const styleSlug =
        slugMap[params.style] ||
        crypto.createHash('sha1').update(params.style).digest('hex').slice(0, 8);
      if (!safeVoice) return null;
      const tmpIn = path.join(os.tmpdir(), `paijo-prev-${crypto.randomUUID()}.raw`);
      const outFile = path.join(dir, `${safeVoice}__${styleSlug}.mp3`);
      let finalFilename = `${safeVoice}__${styleSlug}.mp3`;
      let finalBytes = 0;
      fs.writeFileSync(tmpIn, rawBuf);
      try {
        await execFileAsync(
          'ffmpeg',
          ['-y', '-i', tmpIn, '-ac', '1', '-ar', '24000', '-b:a', '48k', outFile],
          { timeout: 15_000 }
        );
        finalBytes = fs.statSync(outFile).size;
      } catch {
        const ext = /mp3|mpeg/i.test(m[1]) ? 'mp3' : 'wav';
        finalFilename = `${safeVoice}__${styleSlug}.${ext}`;
        const fallbackOut = path.join(dir, finalFilename);
        fs.writeFileSync(fallbackOut, rawBuf);
        finalBytes = rawBuf.length;
      } finally {
        fs.promises.unlink(tmpIn).catch(() => {});
      }
      const manifest = readVoicePreviewManifest();
      const key = `${params.voiceId}|${params.style}`;
      const publicUrl = `/assets/voice-previews/${finalFilename}`;
      manifest.entries[key] = {
        voiceId: params.voiceId,
        style: params.style,
        url: publicUrl,
        language: params.language.slice(0, 2),
        durationSec: 0,
        bytes: finalBytes,
        engineUsed: params.engineUsed,
      };
      manifest.updatedAt = new Date().toISOString();
      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
      return publicUrl;
    } catch {
      return null;
    }
  };

  app.get('/api/voice-studio/previews', (_req, res) => {
    res.json(readVoicePreviewManifest());
  });

  app.post('/api/ai-video/voice', async (req, res) => {
    try {
      const {
        text,
        voiceName = 'ricky',
        style = 'original',
        voiceProvider = 'local_auto',
        language = 'id',
        clientMode = 'web',
        isPreview = false,
      } = req.body ?? {};
      const rawText = String(text || '').trim();
      if (!rawText) {
        res.status(400).json({ error: 'Teks narasi kosong.' });
        return;
      }

      const langCode = String(language || 'id').toLowerCase().slice(0, 2);
      const normalizedText = normalizeTextForNaturalSpeech(rawText, langCode);
      if (!normalizedText) {
        res.status(400).json({ error: 'Teks narasi kosong.' });
        return;
      }

      const requestedVoice = String(voiceName || 'ricky');
      const requestedStyle = String(style || 'original').trim();
      const isOriginalStyle = /^original$/i.test(requestedStyle);
      const effectiveStyleForEngine = isOriginalStyle ? '' : requestedStyle;
      const isWebMode = Boolean(process.env.VERCEL) || String(clientMode) !== 'desktop';
      const desktopUserCloudCreds = !isWebMode
        ? resolveRequestCloudAi(req, { allowDesktopVault: true, allowServerEnvFallback: false })
        : null;
      let vProvider: LocalVoiceProvider = isWebMode
        ? 'gemini'
        : (String(voiceProvider || 'local_auto') as LocalVoiceProvider);

      if (!isWebMode && vProvider === 'gemini' && !desktopUserCloudCreds) {
        vProvider = 'local_auto';
      }

      const cacheKey = `v5|${vProvider}|${requestedVoice}|${requestedStyle}|${langCode}|${normalizedText}`;
      const cached = ttsAudioCache.get(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      if (vProvider !== 'gemini') {
        const localRes = await synthesizeLocalSpeechWav({
          text: normalizedText,
          voiceName: requestedVoice,
          style: requestedStyle,
          language: langCode,
          provider: vProvider,
        });
        if (!localRes.isFallbackTone) {
          setCachedTts(cacheKey, localRes);
        }
        res.json(localRes);
        return;
      }

      const cloudCreds = isWebMode
        ? resolveRequestCloudAi(req, { allowDesktopVault: false, allowServerEnvFallback: true })
        : desktopUserCloudCreds;
      if (!cloudCreds) {
        throw new Error(
          'API Key AI belum diisi. Masukkan API Key Google Gemini atau OpenAI pada menu Kunci API AI untuk membuat suara narasi.'
        );
      }

      const providerCacheKey = `${cloudCreds.provider}|${cloudCreds.ttsModel || ''}|${cloudCreds.ttsVoice || ''}|${cacheKey}`;
      const cloudCached = ttsAudioCache.get(providerCacheKey);
      if (cloudCached) {
        res.json(cloudCached);
        return;
      }

      if (cloudCreds.provider !== 'gemini') {
        if (cloudCreds.provider === 'openai' || cloudCreds.provider === 'custom') {
          const speechRes = await generateExternalSpeech({
            creds: cloudCreds,
            text: normalizedText,
            voiceName: requestedVoice,
            style: effectiveStyleForEngine,
            language: langCode,
            allowLocalDesktop: !isWebMode,
          });
          if (isPreview && !speechRes.isFallbackTone) {
            void persistPreviewToLocalDb({
              voiceId: requestedVoice,
              style: requestedStyle,
              language: langCode,
              audioDataUrl: speechRes.audioDataUrl,
              engineUsed: speechRes.engineUsed,
            });
          }
          setCachedTts(providerCacheKey, speechRes);
          res.json(speechRes);
          return;
        }
        if (!isWebMode) {
          const localRes = await synthesizeLocalSpeechWav({
            text: normalizedText,
            voiceName: requestedVoice,
            style: requestedStyle,
            language: langCode,
            provider: 'local_auto',
          });
          if (!localRes.isFallbackTone) {
            setCachedTts(providerCacheKey, localRes);
          }
          res.json(localRes);
          return;
        }
        throw new Error(
          `Provider ${CLOUD_PROVIDER_DEFAULTS[cloudCreds.provider].label} tidak memiliki API TTS audio bawaan. Pilih Google Gemini atau OpenAI di kotak API AI, atau rekam suara lewat mikrofon.`
        );
      }

      const customProfile = resolveVoiceStudioAsset(requestedVoice);
      const allowedStandardVoices = new Set([
        'Puck',
        'Charon',
        'Kore',
        'Fenrir',
        'Zephyr',
        'Aoede',
        'Orus',
        'Leda',
        'Enceladus',
        'Umbriel',
        'Achird',
        'Vindemiatrix',
        'Sulafat',
        'Autonoe',
        'Callirrhoe',
        'Iapetus',
        'Algieba',
        'Despina',
        'Erinome',
        'Algenib',
        'Rasalgethi',
        'Laomedeia',
        'Achernar',
        'Alnilam',
        'Schedar',
        'Gacrux',
        'Pulcherrima',
        'Zubenelgenubi',
        'Sadachbia',
        'Sadaltager',
      ]);
      const baseVoice = customProfile
        ? customProfile.baseVoice
        : allowedStandardVoices.has(requestedVoice)
          ? requestedVoice
          : 'Kore';

      const bcp47Lang = BCP47_TTS_LANG_MAP[langCode] || 'id-ID';
      const langLabel = LANGUAGE_NAME_MAP[langCode] || 'Indonesian (Bahasa Indonesia)';
      const combinedStyle = customProfile
        ? isOriginalStyle
          ? `${customProfile.personaStyle}. Natural ${langLabel} pronunciation, clear diction, authentic human breathing pauses, zero robotic cadence.`
          : `Keep the core vocal identity and timbre consistent: ${customProfile.personaStyle}. Natural ${langLabel} pronunciation, clear diction, authentic human breathing pauses, zero robotic cadence. Speaking style and pacing direction: ${requestedStyle}.`
        : isOriginalStyle
          ? `Natural ${langLabel} pronunciation, authentic voice timbre, clear diction, steady breathing pauses.`
          : `Natural ${langLabel} pronunciation, warm human intonation, clear diction, steady breathing pauses. Speaking style and pacing direction: ${requestedStyle}`;

      const audioAi = createGeminiClient(cloudCreds.apiKey, 'v1beta');

      const invokeModernGeminiTts = async (
        model: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts'
      ) => {
        const interaction = await withRetry(() =>
          audioAi.interactions.create({
            model,
            input: [
              {
                type: 'text',
                text: normalizedText,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: combinedStyle,
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [
                {
                  language: bcp47Lang,
                  voice: baseVoice,
                },
              ],
            },
            store: false,
          } as never)
        );
        const rawInteraction = interaction as {
          output_audio?: { data?: string; mime_type?: string };
          outputs?: Array<{ type?: string; data?: string; mime_type?: string }>;
          usage?: {
            total_input_tokens?: number;
            total_output_tokens?: number;
            total_tokens?: number;
          };
        };
        const directAudio = rawInteraction.output_audio;
        const outputsAudio = Array.isArray(rawInteraction.outputs)
          ? rawInteraction.outputs.find(
              (o) => o && (o.type === 'audio' || (o.mime_type || '').startsWith('audio/')) && o.data
            )
          : undefined;
        const audioOut = directAudio?.data ? directAudio : outputsAudio;
        if (!audioOut?.data) {
          throw new Error(`Model ${model} tidak mengembalikan output audio.`);
        }
        const usageMeta = rawInteraction.usage
          ? {
              promptTokenCount: Number(rawInteraction.usage.total_input_tokens) || 0,
              candidatesTokenCount: Number(rawInteraction.usage.total_output_tokens) || 0,
              totalTokenCount: Number(rawInteraction.usage.total_tokens) || 0,
            }
          : undefined;
        return {
          data: audioOut.data,
          mimeType: audioOut.mime_type || 'audio/wav',
          usage: usageMeta,
        };
      };

      const primaryModel: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts' = customProfile
        ? 'gemini-3.8-flash-tts'
        : 'gemini-3.8-flash-lite-tts';
      const secondaryModel: 'gemini-3.8-flash-tts' | 'gemini-3.8-flash-lite-tts' =
        primaryModel === 'gemini-3.8-flash-tts'
          ? 'gemini-3.8-flash-lite-tts'
          : 'gemini-3.8-flash-tts';

      let ttsOut: { data: string; mimeType: string; usage: unknown };
      let modelUsed = primaryModel;
      try {
        ttsOut = await invokeModernGeminiTts(primaryModel);
      } catch (primaryErr: unknown) {
        try {
          ttsOut = await invokeModernGeminiTts(secondaryModel);
          modelUsed = secondaryModel;
        } catch (fallbackErr: unknown) {
          const m1 = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
          const m2 = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
          throw new Error(m2 === m1 ? m2 : `${m1} | fallback: ${m2}`);
        }
      }

      const audioDataUrl = ensurePlayableAudioDataUrl(ttsOut.data, ttsOut.mimeType);
      const tokenUsage = recordCloudTokenUsage({
        feature: 'voice',
        model: modelUsed,
        usageMetadata: ttsOut.usage,
      });

      const result: CachedTtsPayload = {
        audioDataUrl,
        engineUsed: customProfile ? `voice-studio:${modelUsed}` : modelUsed,
        engineQuality: 'studio_neural',
        isFallbackTone: false,
        ...(tokenUsage ? { tokenUsage } : {}),
      };
      if (isPreview && !result.isFallbackTone) {
        void persistPreviewToLocalDb({
          voiceId: requestedVoice,
          style: requestedStyle,
          language: langCode,
          audioDataUrl: result.audioDataUrl,
          engineUsed: result.engineUsed,
        });
      }
      setCachedTts(cacheKey, result);
      setCachedTts(providerCacheKey, result);
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Pembuatan suara narasi gagal: ${msg}` });
    }
  });

  // AI Highlight & Viral Hook Detector (supports Gemini, OpenAI, Claude, OpenRouter, Groq, DeepSeek, xAI, Custom)
  app.post('/api/clips/highlights', async (req, res) => {
    try {
      const {
        cues,
        minDur = 30,
        maxDur = 90,
        limit = 8,
        uiLocale,
        outputLanguage: rawOutputLanguage,
        clientMode,
        focusPrompt: rawFocusPrompt,
        compilationMode: rawCompilationMode,
        heatmap: rawHeatmap,
        audioSignals: rawAudioSignals,
      } = req.body ?? {};
      if (!Array.isArray(cues) || cues.length < 3) {
        res.status(400).json({ error: 'Minimal diperlukan 3 baris subtitle untuk deteksi momen viral AI.' });
        return;
      }

      const focusPrompt = String(rawFocusPrompt || '').trim().slice(0, 240);
      const outputLanguage = String(rawOutputLanguage || 'auto').trim().slice(0, 48);
      const compilationMode = Boolean(rawCompilationMode);
      const heatmap = Array.isArray(rawHeatmap)
        ? rawHeatmap
            .slice(0, 600)
            .map((h: { s?: unknown; e?: unknown; v?: unknown; start?: unknown; end?: unknown; value?: unknown }) => ({
              s: Math.max(0, Number(h?.s ?? h?.start) || 0),
              e: Math.max(0, Number(h?.e ?? h?.end) || 0),
              v: Math.max(0, Math.min(1, Number(h?.v ?? h?.value) || 0)),
            }))
            .filter((h) => h.e > h.s)
        : undefined;
      const audioSignals = Array.isArray(rawAudioSignals)
        ? rawAudioSignals
            .slice(0, 160)
            .map((sig: { s?: unknown; e?: unknown; peakRatio?: unknown; isSilenceExplosion?: unknown }) => ({
              s: Math.max(0, Number(sig?.s) || 0),
              e: Math.max(0, Number(sig?.e) || 0),
              peakRatio: Math.max(0, Math.min(5, Number(sig?.peakRatio) || 1)),
              isSilenceExplosion: Boolean(sig?.isSilenceExplosion),
            }))
            .filter((sig) => sig.e > sig.s)
        : undefined;

      const isWebMode = Boolean(process.env.VERCEL) || String(clientMode || 'web') !== 'desktop';
      const safeCues = cues
        .slice(0, 450)
        .map((c: { start?: unknown; end?: unknown; text?: unknown }, idx: number) => ({
          idx,
          start: Math.max(0, Number(c.start) || 0),
          end: Math.max(0.1, Number(c.end) || 0),
          text: String(c.text || '').replace(/\s+/g, ' ').trim(),
        }))
        .filter((c) => c.text && c.end > c.start);

      // Exact clock range steering bypasses minDur/maxDur limits cleanly
      const exactClockRange = !compilationMode ? parseClockRangeFromPrompt(focusPrompt) : null;
      if (exactClockRange) {
        const exact = buildExactClockRangeCandidate(
          safeCues,
          exactClockRange,
          focusPrompt,
          heatmap,
          audioSignals
        );
        if (exact) {
          res.json({ clips: [exact], engineUsed: 'exact-clock-range' });
          return;
        }
      }

      const preferredLang =
        outputLanguage && outputLanguage !== 'auto'
          ? outputLanguage
          : LANGUAGE_NAME_MAP[String(uiLocale || '').toLowerCase()] || 'English or Indonesian';
      const cloudCreds = resolveRequestCloudAi(req, {
        allowDesktopVault: !isWebMode,
        allowServerEnvFallback: isWebMode,
      });
      if (!cloudCreds) {
        if (!isWebMode) {
          const localHighlights = await findLocalAiHighlights({
            cues: safeCues,
            minDur: Number(minDur) || 30,
            maxDur: Number(maxDur) || 90,
            limit: Number(limit) || 8,
            preferredLang,
            outputLanguage,
            focusPrompt: focusPrompt || undefined,
            compilationMode,
            heatmap,
            audioSignals,
          });
          res.json({ clips: localHighlights.clips, engineUsed: localHighlights.engineUsed });
          return;
        }
        res.status(400).json({
          error: 'API Key AI belum diisi. Buka Pengaturan API AI untuk memasukkan API Key Anda.',
        });
        return;
      }

      const maxHeatRange = (s: number, e: number) => {
        if (!heatmap || !heatmap.length) return 0;
        let best = 0;
        for (const h of heatmap) {
          if (h.e > s && h.s < e && h.v > best) best = h.v;
        }
        return best;
      };
      const maxAudioRange = (s: number, e: number) => {
        if (!audioSignals || !audioSignals.length) return { peakRatio: 0, isSilenceExplosion: false };
        let peakRatio = 0;
        let isSilenceExplosion = false;
        for (const sig of audioSignals) {
          if (sig.e > s && sig.s < e) {
            if (sig.peakRatio > peakRatio) peakRatio = sig.peakRatio;
            if (sig.isSilenceExplosion) isSilenceExplosion = true;
          }
        }
        return { peakRatio, isSilenceExplosion };
      };
      const peakHeatRange = (s: number, e: number): number | undefined => {
        if (!heatmap || !heatmap.length) return undefined;
        let bestPt: { s: number; e: number; v: number } | null = null;
        for (const h of heatmap) {
          if (h.e > s && h.s < e && (!bestPt || h.v > bestPt.v)) bestPt = h;
        }
        if (!bestPt || bestPt.v < 0.5) return undefined;
        return Math.round(Math.max(s, Math.min(Math.max(s, e - 5), bestPt.s)) * 100) / 100;
      };

      const indexedTranscript = safeCues
        .map((c) => {
          const hv = maxHeatRange(c.start, c.end);
          const ab = maxAudioRange(c.start, c.end);
          const tag = hv >= 0.65 ? ` [MOST REPLAYED ${Math.round(hv * 100)}%]` : '';
          const burstTag = ab.isSilenceExplosion
            ? ' [SILENCE->EXPLOSION]'
            : ab.peakRatio >= 1.8
              ? ` [AUDIO BURST ${Math.round(ab.peakRatio * 100)}%]`
              : '';
          return `[${c.idx} | ${formatClock(c.start)}-${formatClock(c.end)}]${tag}${burstTag} ${c.text}`;
        })
        .join('\n');

      const effMin = compilationMode ? 5 : Number(minDur) || 30;
      const effMax = compilationMode ? 22 : Number(maxDur) || 90;
      const effLimit = compilationMode ? Math.min(12, Math.max(4, Number(limit) || 8)) : Math.min(15, Number(limit) || 8);

      const focusInstruction = focusPrompt
        ? `\nUSER MOMENT FOCUS (HIGH PRIORITY): "${focusPrompt}". Prioritize and select moments directly matching this focus request.`
        : '';
      const compileInstruction = compilationMode
        ? `\nCOMPILATION MODE: Return short punchy segments (5-22s each) that work together into one high-energy highlight compilation video.`
        : '';

      const highlightPrompt = `You are a short-form video editor finding standalone viral moments for TikTok, Instagram Reels, and YouTube Shorts.
Judge every candidate on three explicit 0-100 sub-scores:
1. hookScore (0-100): First 3 seconds spark curiosity, contrast, question, or tension (avoid filler openings like "um", "nah jadi").
2. flowScore (0-100): Clean narrative self-containment and natural start/end phrasing.
3. valueScore (0-100): Delivers a real insight, climax, reversal, emotional punch, [SILENCE->EXPLOSION] reaction, [AUDIO BURST] spike, or quotable takeaway.
Also identify "peakCueIndex" (integer index inside startCueIndex..endCueIndex where the sharpest climax/payoff begins, used for a 5-second Hook Teaser at the start).${focusInstruction}${compileInstruction}

Target duration per segment: between ${effMin} and ${effMax} seconds. Return up to ${effLimit} highest-scoring non-overlapping clips (overall score 0-100, skip anything below 55).
Write "title" and "reason" in ${preferredLang} without using em dashes. "hook" must quote the verbatim opening words from startCueIndex.
Return valid JSON: { "clips": [{ "startCueIndex": number, "endCueIndex": number, "peakCueIndex": number, "title": string, "hook": string, "hookScore": number, "flowScore": number, "valueScore": number, "score": number, "reason": string }] }.

Indexed Transcript:
${indexedTranscript}`;

      let parsed: {
        clips?: Array<{
          startCueIndex: number;
          endCueIndex: number;
          peakCueIndex?: number;
          title: string;
          hook: string;
          hookScore?: number;
          flowScore?: number;
          valueScore?: number;
          score: number;
          reason: string;
        }>;
      } = {};
      let modelUsedLabel = 'gemini-4-hydrogen';
      let usageMeta: unknown = undefined;

      if (cloudCreds.provider !== 'gemini') {
        const extRes = await callExternalChatText({
          creds: cloudCreds,
          systemInstruction: 'You are a viral short-form video editor. Respond strictly in JSON.',
          userPrompt: highlightPrompt,
          jsonMode: true,
          maxTokens: 2500,
          allowLocalDesktop: !isWebMode,
        });
        parsed = extractJsonFromLlmText(extRes.rawText) as typeof parsed;
        modelUsedLabel = `${cloudCreds.provider}:${extRes.model}`;
        usageMeta = {
          promptTokenCount: extRes.usage.promptTokens,
          candidatesTokenCount: extRes.usage.outputTokens,
          totalTokenCount: extRes.usage.totalTokens,
        };
      } else {
        const ai = createGeminiClient(cloudCreds.apiKey);
        modelUsedLabel = cloudCreds.model || 'gemini-4-hydrogen';
        const response = await withRetry(() =>
          ai.models.generateContent({
            model: modelUsedLabel,
            contents: highlightPrompt,
            config: {
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  clips: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        startCueIndex: { type: Type.INTEGER },
                        endCueIndex: { type: Type.INTEGER },
                        peakCueIndex: { type: Type.INTEGER },
                        title: { type: Type.STRING },
                        hook: { type: Type.STRING },
                        hookScore: { type: Type.NUMBER },
                        flowScore: { type: Type.NUMBER },
                        valueScore: { type: Type.NUMBER },
                        score: { type: Type.NUMBER },
                        reason: { type: Type.STRING },
                      },
                      required: ['startCueIndex', 'endCueIndex', 'title', 'hook', 'score', 'reason'],
                    },
                  },
                },
                required: ['clips'],
              },
            },
          })
        );
        parsed = extractJsonFromLlmText(response.text ?? '{}') as typeof parsed;
        usageMeta = (response as { usageMetadata?: unknown }).usageMetadata;
      }

      const rawValid = (Array.isArray(parsed.clips) ? parsed.clips : [])
        .map((c) => {
          const startCueIndex = Math.max(0, Math.min(safeCues.length - 1, Math.round(Number(c.startCueIndex) || 0)));
          const endCueIndex = Math.max(0, Math.min(safeCues.length - 1, Math.round(Number(c.endCueIndex) || 0)));
          const sCue = safeCues[startCueIndex];
          const eCue = safeCues[endCueIndex];
          const baseScore = Math.max(45, Math.min(100, Math.round(Number(c.score) || 72)));
          const hookScore = Math.max(40, Math.min(100, Math.round(Number(c.hookScore) || baseScore)));
          const flowScore = Math.max(40, Math.min(100, Math.round(Number(c.flowScore) || Math.round(baseScore * 0.96))));
          const valueScore = Math.max(40, Math.min(100, Math.round(Number(c.valueScore) || baseScore)));
          const weighted = hookScore * 0.4 + flowScore * 0.3 + valueScore * 0.3;
          const heat = sCue && eCue ? maxHeatRange(sCue.start, eCue.end) : 0;
          const blended = heat >= 0.6 ? Math.min(100, Math.round(weighted * 0.8 + heat * 100 * 0.2)) : Math.round(weighted);

          let peakSec = sCue && eCue ? peakHeatRange(sCue.start, eCue.end) : undefined;
          const pkIdx = Number(c.peakCueIndex);
          if (peakSec === undefined && Number.isFinite(pkIdx) && pkIdx >= startCueIndex && pkIdx <= endCueIndex && safeCues[pkIdx] && sCue && eCue) {
            peakSec = Math.round(Math.max(sCue.start, Math.min(Math.max(sCue.start, eCue.end - 5), safeCues[pkIdx].start)) * 100) / 100;
          }
          if (peakSec === undefined && sCue && eCue) {
            peakSec = Math.round(Math.max(sCue.start, Math.min(Math.max(sCue.start, eCue.end - 5), sCue.start + (eCue.end - sCue.start) * 0.62)) * 100) / 100;
          }

          return {
            startCueIndex,
            endCueIndex,
            title: String(c.title || '').trim().slice(0, 80),
            hook: String(c.hook || '').trim().slice(0, 140),
            score: blended,
            hookScore,
            flowScore,
            valueScore,
            heatScore: Math.round(heat * 100),
            peakSec,
            reason: String(c.reason || '').trim().slice(0, 240),
          };
        })
        .filter((c) => c.endCueIndex >= c.startCueIndex && c.title);

      let validClips: Array<{
        startCueIndex: number;
        endCueIndex: number;
        title: string;
        hook: string;
        score: number;
        hookScore: number;
        flowScore: number;
        valueScore: number;
        heatScore: number;
        peakSec?: number;
        isCompilation?: boolean;
        segments?: Array<{ s: number; e: number; note?: string }>;
        reason: string;
      }> = rawValid;

      if (compilationMode && rawValid.length > 0) {
        const targetDur = Math.round(((Number(minDur) || 30) + (Number(maxDur) || 90)) / 2);
        const sorted = [...rawValid].sort((a, b) => b.score - a.score);
        const picked: Array<{
          s: number;
          e: number;
          startCueIndex: number;
          endCueIndex: number;
          score: number;
          heatScore: number;
          note: string;
          peakSec?: number;
        }> = [];
        let accDur = 0;
        for (const item of sorted) {
          const sc = safeCues[item.startCueIndex];
          const ec = safeCues[item.endCueIndex];
          if (!sc || !ec) continue;
          const s = Math.max(0, Math.round((sc.start - 0.15) * 100) / 100);
          const e = Math.max(s + 1.5, Math.round((ec.end + 0.25) * 100) / 100);
          if (picked.some((p) => !(e <= p.s || s >= p.e))) continue;
          const d = e - s;
          if (picked.length > 0 && accDur >= targetDur && accDur + d > targetDur * 1.18) continue;
          picked.push({
            s,
            e,
            startCueIndex: item.startCueIndex,
            endCueIndex: item.endCueIndex,
            score: item.score,
            heatScore: item.heatScore,
            note: item.title.slice(0, 64),
            peakSec: item.peakSec,
          });
          accDur += d;
          if (picked.length >= 10 || accDur >= targetDur) break;
        }
        if (picked.length > 0) {
          picked.sort((a, b) => a.s - b.s);
          const best = picked.reduce((a, b) => (b.score > a.score ? b : a), picked[0]);
          const avg = Math.round(picked.reduce((acc, p) => acc + p.score, 0) / picked.length);
          const maxH = Math.max(...picked.map((p) => p.heatScore));
          const sumSec = Math.round(picked.reduce((acc, p) => acc + (p.e - p.s), 0));
          validClips = [
            {
              startCueIndex: picked[0].startCueIndex,
              endCueIndex: picked[picked.length - 1].endCueIndex,
              title: focusPrompt ? `Kompilasi: ${focusPrompt.slice(0, 52)}` : `Kompilasi ${picked.length} Momen Terbaik`,
              hook: safeCues[picked[0].startCueIndex]?.text.slice(0, 140) || picked[0].note,
              score: avg,
              hookScore: avg,
              flowScore: avg,
              valueScore: avg,
              heatScore: maxH,
              peakSec: best.peakSec ?? best.s,
              isCompilation: true,
              segments: picked.map((p) => ({ s: p.s, e: p.e, note: p.note })),
              reason: `Kompilasi ${picked.length} potongan terpilih (~${sumSec} dtk)${focusPrompt ? ` · Fokus: ${focusPrompt}` : ''}.`,
            },
          ];
        }
      }

      const tokenUsage = recordCloudTokenUsage({
        feature: 'highlights',
        model: modelUsedLabel,
        usageMetadata: usageMeta,
      });

      res.json({ clips: validClips, ...(tokenUsage ? { tokenUsage } : {}) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Deteksi momen viral AI gagal: ${msg}` });
    }
  });

  app.post('/api/clips/rewrite-hook', async (req, res) => {
    try {
      const {
        transcriptText = '',
        currentTitle = '',
        focusPrompt = '',
        uiLocale,
        clientMode,
        variationIndex = 0,
      } = req.body ?? {};
      const snippet = String(transcriptText || currentTitle || '').trim().slice(0, 1500);
      if (!snippet) {
        res.status(400).json({ error: 'Diperlukan teks transkrip atau judul klip untuk membuat hook AI.' });
        return;
      }

      const isWebMode = Boolean(process.env.VERCEL) || String(clientMode || 'web') !== 'desktop';
      const preferredLang = LANGUAGE_NAME_MAP[String(uiLocale || '').toLowerCase()] || 'Indonesian';
      const cloudCreds = resolveRequestCloudAi(req, {
        allowDesktopVault: !isWebMode,
        allowServerEnvFallback: isWebMode,
      });

      if (!cloudCreds) {
        if (!isWebMode) {
          const localRes = await rewriteLocalClipHook({
            transcriptText: snippet,
            currentTitle: String(currentTitle || ''),
            focusPrompt: String(focusPrompt || ''),
            preferredLang,
            variationIndex: Number(variationIndex) || 0,
          });
          res.json(localRes);
          return;
        }
        res.status(400).json({
          error: 'API Key AI belum diisi. Buka Pengaturan API AI untuk memasukkan API Key Anda.',
        });
        return;
      }

      const angle = [
        'Pertanyaan pemicu rasa penasaran',
        'Pernyataan kontras atau fakta mengejutkan',
        'Janji manfaat atau solusi langsung',
        'Peringatan agar penonton tidak melewatkan detail penting',
      ][Math.abs(Number(variationIndex) || 0) % 4];

      const prompt = `Kamu adalah editor video pendek (TikTok/Reels/Shorts).
Buat 1 judul hook pembuka yang jauh lebih menarik dan berhenti-scroll dalam bahasa ${preferredLang}.
Gaya sudut pandang: ${angle}
Aturan ketat:
- DILARANG menggunakan tanda em dash (—).
- Kembalikan JSON valid persis format: {"title": "maks 58 karakter padat", "hook": "kalimat teaser maks 115 karakter"}
${focusPrompt ? `Fokus kreator: ${String(focusPrompt).slice(0, 160)}` : ''}
Judul lama: ${String(currentTitle || '').slice(0, 120)}
Kutipan segmen: ${snippet}`;

      let rawText = '';
      if (cloudCreds.provider === 'gemini') {
        const ai = new GoogleGenAI({ apiKey: cloudCreds.apiKey });
        const model = cloudCreds.model || 'gemini-2.5-flash';
        const resp = await ai.models.generateContent({
          model,
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                hook: { type: Type.STRING },
              },
              required: ['title', 'hook'],
            },
          },
        });
        rawText = resp.text || '{}';
      } else {
        const ext = await callExternalChatText({
          creds: cloudCreds,
          systemInstruction: 'Respond with valid JSON object {"title":"...","hook":"..."} only.',
          userPrompt: prompt,
          jsonMode: true,
          maxTokens: 400,
          allowLocalDesktop: !isWebMode,
        });
        rawText = ext.rawText;
      }

      const parsed = extractJsonFromLlmText(rawText) as { title?: string; hook?: string };
      const nextTitle = String(parsed.title || currentTitle || snippet)
        .replace(/—/g, '-')
        .trim()
        .slice(0, 68);
      const nextHook = String(parsed.hook || nextTitle)
        .replace(/—/g, '-')
        .trim()
        .slice(0, 130);

      res.json({ title: nextTitle, hook: nextHook, engineUsed: cloudCreds.provider });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Gagal menulis ulang judul hook AI: ${msg}` });
    }
  });

  app.post('/api/clips/translate-subtitles', async (req, res) => {
    try {
      const {
        cues: rawCues,
        targetLanguage = 'Indonesian',
        glossary: rawGlossary,
        clientMode,
      } = req.body ?? {};
      if (!Array.isArray(rawCues) || rawCues.length === 0) {
        res.status(400).json({ error: 'Tidak ada baris subtitle yang dapat diterjemahkan.' });
        return;
      }

      const glossary = Array.isArray(rawGlossary)
        ? rawGlossary.map((g) => String(g || '').trim()).filter(Boolean).slice(0, 40)
        : String(rawGlossary || '')
            .split(/[,;\n]+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 40);

      const safeCues = rawCues
        .slice(0, 320)
        .map((c: { start?: unknown; end?: unknown; text?: unknown }) => ({
          start: Math.max(0, Number(c?.start) || 0),
          end: Math.max(0.1, Number(c?.end) || 0),
          text: String(c?.text || '').replace(/\s+/g, ' ').trim(),
        }))
        .filter((c) => c.text && c.end > c.start);

      const targetLang = String(targetLanguage || 'Indonesian').trim().slice(0, 48);
      const isWebMode = Boolean(process.env.VERCEL) || String(clientMode || 'web') !== 'desktop';
      const cloudCreds = resolveRequestCloudAi(req, {
        allowDesktopVault: !isWebMode,
        allowServerEnvFallback: isWebMode,
      });

      if (!cloudCreds) {
        if (!isWebMode) {
          try {
            const localRes = await translateLocalSubtitles({
              cues: safeCues,
              targetLanguage: targetLang,
              glossary,
            });
            res.json(localRes);
          } catch (localErr: unknown) {
            const localMsg = localErr instanceof Error ? localErr.message : String(localErr);
            res.status(422).json({ error: localMsg });
          }
          return;
        }
        res.status(400).json({
          error: 'API Key AI belum diisi. Buka Pengaturan API AI untuk menerjemahkan subtitle.',
        });
        return;
      }

      const protectedCues = safeCues.map((c, idx) => {
        const resMask = maskProtectedGlossaryTerms(c.text, glossary);
        return { idx, start: c.start, end: c.end, ...resMask };
      });

      const batchSize = 75;
      const translatedMap = new Map<number, string>();
      for (let i = 0; i < protectedCues.length; i += batchSize) {
        const slice = protectedCues.slice(i, i + batchSize);
        const linesText = slice.map((s) => `[${s.idx}] ${s.maskedText}`).join('\n');
        const prompt = `Translate every numbered subtitle line naturally into ${targetLang} for short-form social video captions.
Rules:
- Preserve any placeholder matching __GLOSSARY_N__ completely untouched.
- Never use em dashes.
- Return strictly valid JSON: { "translations": [{ "idx": number, "text": string }] }.

Subtitles:
${linesText}`;

        let rawText = '{}';
        if (cloudCreds.provider === 'gemini') {
          const ai = createGeminiClient(cloudCreds.apiKey);
          const model = cloudCreds.model || 'gemini-2.5-flash';
          const resp = await withRetry(() =>
            ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                responseMimeType: 'application/json',
                responseSchema: {
                  type: Type.OBJECT,
                  properties: {
                    translations: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          idx: { type: Type.INTEGER },
                          text: { type: Type.STRING },
                        },
                        required: ['idx', 'text'],
                      },
                    },
                  },
                  required: ['translations'],
                },
              },
            })
          );
          rawText = resp.text || '{}';
        } else {
          const ext = await callExternalChatText({
            creds: cloudCreds,
            systemInstruction: 'Return strictly valid JSON matching { "translations": [{ "idx": number, "text": string }] }.',
            userPrompt: prompt,
            jsonMode: true,
            maxTokens: 3200,
            allowLocalDesktop: !isWebMode,
          });
          rawText = ext.rawText;
        }

        const parsed = extractJsonFromLlmText(rawText) as {
          translations?: Array<{ idx: number; text: string }>;
        };
        for (const tr of Array.isArray(parsed.translations) ? parsed.translations : []) {
          translatedMap.set(Number(tr.idx), String(tr.text || ''));
        }
      }

      const finalCues = protectedCues.map((orig) => {
        const tr = translatedMap.get(orig.idx) || orig.maskedText;
        return {
          start: orig.start,
          end: orig.end,
          text: restoreProtectedGlossaryTerms(tr, orig.tokens).trim() || orig.maskedText,
        };
      });

      res.json({ cues: finalCues, engineUsed: cloudCreds.provider });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Penerjemahan subtitle gagal: ${msg}` });
    }
  });

  app.post('/api/clips/ai-edit-command', async (req, res) => {
    try {
      const { commandText = '', activeClipTitle = '', clientMode } = req.body ?? {};
      const cleanCmd = String(commandText || '').trim().slice(0, 240);
      if (!cleanCmd) {
        res.status(400).json({ error: 'Masukkan perintah edit terlebih dahulu.' });
        return;
      }

      const isWebMode = Boolean(process.env.VERCEL) || String(clientMode || 'web') !== 'desktop';
      const cloudCreds = resolveRequestCloudAi(req, {
        allowDesktopVault: !isWebMode,
        allowServerEnvFallback: isWebMode,
      });

      if (!cloudCreds) {
        if (!isWebMode) {
          const localCmd = await interpretLocalAiEditCommand({
            commandText: cleanCmd,
            activeClipTitle: String(activeClipTitle || ''),
          });
          if (localCmd) {
            res.json(localCmd);
            return;
          }
        }
        res.status(400).json({
          error: 'Perintah tidak dikenali secara instan dan API Key AI belum diisi. Gunakan format seperti "perpanjang 5 detik", "kecepatan 1.25x", atau "hapus hening".',
        });
        return;
      }

      const prompt = `Convert this short-form video editor instruction into ONE structured JSON action for the active clip.
Allowed actions & params:
- "nudge": {"edge":"start"|"end", "deltaSec": number}
- "set_speed": {"playbackRate": number (0.75 to 1.5)}
- "set_gain": {"audioGain": number (0.5 to 2.0)}
- "toggle_fade": {"enabled": boolean}
- "toggle_hook_teaser": {"enabled": boolean}
- "remove_dead_air": {}
- "mute_words": {"words": string[]}
- "replace_word": {"from": string, "to": string}
- "set_framing": {"framingMode": "fit"|"motion"|"manual"|"blur_bg"|"center_black"|"vertical_live"|"gaming_split"|"dual_speaker"}
- "set_title": {"title": string}

Active clip title: "${String(activeClipTitle || '').slice(0, 90)}"
User instruction: "${cleanCmd}"
Write "summary" in concise Indonesian without em dashes.
Return valid JSON: {"action": string, "summary": string, "params": object}`;

      let rawText = '{}';
      if (cloudCreds.provider === 'gemini') {
        const ai = createGeminiClient(cloudCreds.apiKey);
        const model = cloudCreds.model || 'gemini-2.5-flash';
        const resp = await withRetry(() =>
          ai.models.generateContent({
            model,
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
            },
          })
        );
        rawText = resp.text || '{}';
      } else {
        const ext = await callExternalChatText({
          creds: cloudCreds,
          systemInstruction: 'Return strictly valid JSON {"action": string, "summary": string, "params": object}.',
          userPrompt: prompt,
          jsonMode: true,
          maxTokens: 350,
          allowLocalDesktop: !isWebMode,
        });
        rawText = ext.rawText;
      }

      const parsed = extractJsonFromLlmText(rawText) as {
        action?: string;
        summary?: string;
        params?: Record<string, unknown>;
      };
      if (!parsed.action) {
        res.status(422).json({ error: 'AI tidak dapat menerjemahkan instruksi menjadi aksi editor.' });
        return;
      }
      res.json({
        action: parsed.action,
        summary: String(parsed.summary || 'Perintah edit diterapkan.').replace(/—/g, '-'),
        params: parsed.params || {},
        engineUsed: cloudCreds.provider,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ error: `Gagal memproses perintah edit AI: ${msg}` });
    }
  });

  registerSocialRoutes(app);

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan pada server API.';
      if (!res.headersSent) {
        res.status(500).json({ error: msg });
      }
    }
  );

  return app;
}
