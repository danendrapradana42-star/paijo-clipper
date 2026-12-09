import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Facebook,
  Film,
  FolderPlus,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
  Youtube,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import { APP_LANGUAGES } from '../i18n/translations';
import type {
  AiCaptionTone,
  BatchClipPostItem,
  ExportedClipRecord,
  PublishJobRecord,
  SocialAccountSummary,
  SocialOAuthAppStatus,
  SocialPlatformId,
} from '../types/clipper';
import {
  cancelSocialJobApi,
  clearDesktopOAuthAppApi,
  createBatchClipFromExportRecord,
  disconnectSocialAccountApi,
  fetchSocialJobsApi,
  fetchSocialOAuthUrl,
  fetchSocialSession,
  generateBulkSocialCaptionsApi,
  launchOAuthPopupWithUrl,
  publishSocialBatchApi,
  refreshSocialAccountApi,
  rescheduleSocialJobApi,
  retrySocialJobApi,
  saveDesktopOAuthAppApi,
  selectFacebookPageApi,
} from '../utils/socialApi';

interface AutoPostViewProps {
  exportedRecords: ExportedClipRecord[];
  batchItems: BatchClipPostItem[];
  onChangeBatchItems: React.Dispatch<React.SetStateAction<BatchClipPostItem[]>>;
  onJobsCountChange?: (activeQueueCount: number) => void;
  onStatusMessage?: (msg: string) => void;
  onOpenExportsGallery: () => void;
  onOpenApiKeys: () => void;
}

type AutoPostSubTab = 'composer' | 'queue' | 'accounts';
type StaggerIntervalHours = 0 | 2 | 4 | 6 | 12 | 24;

function toLocalDateTimeInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getPlatformIcon(platform: SocialPlatformId) {
  if (platform === 'youtube') return Youtube;
  if (platform === 'facebook') return Facebook;
  return Video;
}

function getPlatformAccent(platform: SocialPlatformId): string {
  if (platform === 'youtube') return 'text-red-400';
  if (platform === 'facebook') return 'text-sky-400';
  return 'text-[#c7ff55]';
}

function getPlatformName(platform: SocialPlatformId): string {
  if (platform === 'youtube') return 'YouTube';
  if (platform === 'facebook') return 'Facebook';
  return 'TikTok';
}

export function AutoPostView({
  exportedRecords,
  batchItems,
  onChangeBatchItems,
  onJobsCountChange,
  onStatusMessage,
  onOpenExportsGallery,
  onOpenApiKeys,
}: AutoPostViewProps) {
  const { t, locale, bcp47 } = useTranslation();

  const [subTab, setSubTab] = useState<AutoPostSubTab>('composer');
  const [accounts, setAccounts] = useState<SocialAccountSummary[]>([]);
  const [oauthApps, setOauthApps] = useState<SocialOAuthAppStatus[]>([]);
  const [jobs, setJobs] = useState<PublishJobRecord[]>([]);
  const [isDesktop, setIsDesktop] = useState<boolean>(
    typeof window !== 'undefined' && Boolean(window.paijoDesktop?.isDesktop)
  );
  const [ffmpegAvailable, setFfmpegAvailable] = useState<boolean>(false);
  const [loadingSession, setLoadingSession] = useState(true);

  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [editorPlatform, setEditorPlatform] = useState<SocialPlatformId>('youtube');
  const [showExportsPicker, setShowExportsPicker] = useState(false);
  const [pickerSelectedIds, setPickerSelectedIds] = useState<Record<string, boolean>>({});

  // AI Bulk Caption State
  const [aiTone, setAiTone] = useState<AiCaptionTone>('viral');
  const [aiLang, setAiLang] = useState<string>(locale);
  const [aiFocusPrompt, setAiFocusPrompt] = useState('');
  const [aiBusy, setAiBusy] = useState(false);

  // Schedule & Publish State
  const [scheduleMode, setScheduleMode] = useState<'now' | 'schedule'>('now');
  const [baseScheduleLocal, setBaseScheduleLocal] = useState<string>(() =>
    toLocalDateTimeInputValue(Date.now() + 30 * 60 * 1000)
  );
  const [staggerHours, setStaggerHours] = useState<StaggerIntervalHours>(4);
  const [publishing, setPublishing] = useState(false);
  const [transferProgressMap, setTransferProgressMap] = useState<Record<string, number>>({});
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerInfo, setBannerInfo] = useState<string | null>(null);

  // Queue filters & reschedule
  const [jobSearch, setJobSearch] = useState('');
  const [jobPlatformFilter, setJobPlatformFilter] = useState<'all' | SocialPlatformId>('all');
  const [jobStatusFilter, setJobStatusFilter] = useState<'all' | 'active' | 'published' | 'failed'>('all');
  const [rescheduleTargetId, setRescheduleTargetId] = useState<string | null>(null);
  const [rescheduleValue, setRescheduleValue] = useState<string>('');

  // OAuth flow & Desktop vault inputs
  const [oauthLoadingPlat, setOauthLoadingPlat] = useState<SocialPlatformId | null>(null);
  const [blockedOAuthLink, setBlockedOAuthLink] = useState<{ platform: SocialPlatformId; url: string } | null>(null);
  const [copiedCallbackPlat, setCopiedCallbackPlat] = useState<SocialPlatformId | null>(null);
  const [desktopCredDrafts, setDesktopCredDrafts] = useState<
    Record<SocialPlatformId, { clientId: string; clientSecret: string; open: boolean }>
  >({
    youtube: { clientId: '', clientSecret: '', open: false },
    facebook: { clientId: '', clientSecret: '', open: false },
    tiktok: { clientId: '', clientSecret: '', open: false },
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cachedOAuthUrlsRef = useRef<Partial<Record<SocialPlatformId, { url: string; ts: number }>>>({});

  const refreshSessionData = useCallback(async () => {
    try {
      const snap = await fetchSocialSession();
      setAccounts(snap.accounts);
      setOauthApps(snap.oauthApps);
      setJobs(snap.jobs);
      setIsDesktop(snap.isDesktop);
      setFfmpegAvailable(Boolean(snap.ffmpegAvailable));
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : t('autopost.errLoadSession'));
    } finally {
      setLoadingSession(false);
    }
  }, [t]);

  useEffect(() => {
    void refreshSessionData();
  }, [refreshSessionData]);

  // Prefetch direct OAuth URLs for configured platforms so window.open() fires synchronously on click
  useEffect(() => {
    for (const app of oauthApps) {
      if (!app.configured) {
        delete cachedOAuthUrlsRef.current[app.platform];
        continue;
      }
      const cached = cachedOAuthUrlsRef.current[app.platform];
      if (!cached || Date.now() - cached.ts > 4 * 60 * 1000) {
        void fetchSocialOAuthUrl(app.platform)
          .then((res) => {
            cachedOAuthUrlsRef.current[app.platform] = { url: res.authUrl, ts: Date.now() };
          })
          .catch(() => {});
      }
    }
  }, [oauthApps]);

  // Update active queue count badge in sidebar
  useEffect(() => {
    const activeCount = jobs.filter(
      (j) =>
        j.status === 'queued' ||
        j.status === 'converting' ||
        j.status === 'uploading' ||
        j.status === 'scheduled' ||
        j.status === 'missed'
    ).length;
    onJobsCountChange?.(activeCount);
  }, [jobs, onJobsCountChange]);

  // Poll jobs while uploading/converting/queued
  useEffect(() => {
    const hasActive = jobs.some(
      (j) => j.status === 'uploading' || j.status === 'converting' || j.status === 'queued'
    );
    if (!hasActive) return;
    const timer = window.setInterval(() => {
      void fetchSocialJobsApi()
        .then((nextJobs) => setJobs(nextJobs))
        .catch(() => {});
    }, 2800);
    return () => window.clearInterval(timer);
  }, [jobs]);

  // Keep selectedClipId valid
  useEffect(() => {
    if (batchItems.length === 0) {
      if (selectedClipId !== null) setSelectedClipId(null);
      return;
    }
    if (!selectedClipId || !batchItems.some((it) => it.clipId === selectedClipId)) {
      setSelectedClipId(batchItems[0].clipId);
    }
  }, [batchItems, selectedClipId]);

  const activeClip = useMemo(
    () => batchItems.find((it) => it.clipId === selectedClipId) || batchItems[0] || null,
    [batchItems, selectedClipId]
  );

  const accountMap = useMemo(() => {
    const map: Partial<Record<SocialPlatformId, SocialAccountSummary>> = {};
    for (const acc of accounts) map[acc.platform] = acc;
    return map;
  }, [accounts]);

  const oauthAppMap = useMemo(() => {
    const map: Partial<Record<SocialPlatformId, SocialOAuthAppStatus>> = {};
    for (const app of oauthApps) map[app.platform] = app;
    return map;
  }, [oauthApps]);

  const handleApplyStaggerSchedule = useCallback(
    (startLocal: string, hoursStep: StaggerIntervalHours) => {
      const baseMs = Date.parse(startLocal);
      if (!Number.isFinite(baseMs)) return;
      onChangeBatchItems((prev) =>
        prev.map((item, idx) => ({
          ...item,
          scheduledAtLocal: toLocalDateTimeInputValue(
            baseMs + idx * hoursStep * 60 * 60 * 1000
          ),
        }))
      );
      setBannerInfo(t('autopost.scheduleAppliedAll'));
    },
    [onChangeBatchItems, t]
  );

  const updateActiveClip = useCallback(
    (updater: (clip: BatchClipPostItem) => BatchClipPostItem) => {
      if (!activeClip) return;
      onChangeBatchItems((prev) =>
        prev.map((item) => (item.clipId === activeClip.clipId ? updater(item) : item))
      );
    },
    [activeClip, onChangeBatchItems]
  );

  const toggleAllClipsPlatform = (platform: SocialPlatformId, enabled: boolean) => {
    onChangeBatchItems((prev) =>
      prev.map((item) => ({
        ...item,
        platforms: { ...item.platforms, [platform]: enabled },
      }))
    );
  };

  const handleAddLocalFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const tikTokPrivacy = accountMap.tiktok?.creatorInfo?.privacyLevelOptions?.[0] || 'SELF_ONLY';
    const nextItems: BatchClipPostItem[] = [];
    const hasAnyConnected = Boolean(
      accountMap.youtube?.connected ||
        accountMap.facebook?.connected ||
        accountMap.tiktok?.connected
    );
    const defaultPlatforms = hasAnyConnected
      ? {
          youtube: Boolean(accountMap.youtube?.connected),
          facebook: Boolean(accountMap.facebook?.connected),
          tiktok: Boolean(accountMap.tiktok?.connected),
        }
      : {
          youtube: true,
          facebook: false,
          tiktok: false,
        };
    Array.from(files).forEach((file, idx) => {
      if (!/^video\//i.test(file.type) && !/\.(mp4|webm|mov)$/i.test(file.name)) return;
      const url = URL.createObjectURL(file);
      const ext = file.name.toLowerCase().endsWith('.webm') ? 'webm' : 'mp4';
      const baseLabel = file.name.replace(/\.[^.]+$/, '');
      nextItems.push({
        clipId: `local-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        label: baseLabel,
        projectName: t('autopost.localUploadFolder'),
        filename: file.name,
        ext,
        durationSec: 30,
        sizeBytes: file.size,
        aspectRatio: '9:16',
        url,
        localFile: file,
        platforms: { ...defaultPlatforms },
        drafts: {
          youtube: {
            title: baseLabel.slice(0, 88),
            description: baseLabel,
            tags: ['shorts', 'viral'],
            privacyStatus: 'public',
            categoryId: '22',
            includeShortsTag: true,
          },
          facebook: {
            title: baseLabel.slice(0, 80),
            caption: baseLabel,
            hashtags: ['#reels', '#viral'],
            format: 'reels',
          },
          tiktok: {
            title: baseLabel.slice(0, 180),
            hashtags: ['#fyp', '#viral'],
            privacyLevel: tikTokPrivacy,
            disableComment: false,
            disableDuet: false,
            disableStitch: false,
            mode: 'direct',
          },
        },
        scheduledAtLocal: toLocalDateTimeInputValue(
          Date.parse(baseScheduleLocal) + (batchItems.length + idx) * staggerHours * 3600_000
        ),
      });
    });
    if (nextItems.length > 0) {
      onChangeBatchItems((prev) => [...prev, ...nextItems]);
      setSelectedClipId(nextItems[0].clipId);
      setBannerInfo(t('autopost.addedLocalFiles', { count: nextItems.length }));
    }
  };

  const handleConfirmExportsPicker = () => {
    const selectedRecs = exportedRecords.filter((r) => pickerSelectedIds[r.id]);
    if (selectedRecs.length === 0) {
      setShowExportsPicker(false);
      return;
    }
    const existingSourceIds = new Set(batchItems.map((b) => b.sourceRecordId).filter(Boolean));
    const tikTokPrivacy = accountMap.tiktok?.creatorInfo?.privacyLevelOptions?.[0] || 'SELF_ONLY';
    const baseMs = Date.parse(baseScheduleLocal) || Date.now() + 30 * 60 * 1000;

    const hasAnyConnected = Boolean(
      accountMap.youtube?.connected ||
        accountMap.facebook?.connected ||
        accountMap.tiktok?.connected
    );
    const toAdd: BatchClipPostItem[] = [];
    selectedRecs.forEach((rec, i) => {
      if (existingSourceIds.has(rec.id)) return;
      toAdd.push(
        createBatchClipFromExportRecord(rec, {
          platforms: hasAnyConnected
            ? {
                youtube: Boolean(accountMap.youtube?.connected),
                facebook: Boolean(accountMap.facebook?.connected),
                tiktok: Boolean(accountMap.tiktok?.connected),
              }
            : {
                youtube: true,
                facebook: false,
                tiktok: false,
              },
          tikTokPrivacyDefault: tikTokPrivacy,
          scheduledAtLocal: toLocalDateTimeInputValue(
            baseMs + (batchItems.length + i) * staggerHours * 3600_000
          ),
        })
      );
    });

    if (toAdd.length > 0) {
      onChangeBatchItems((prev) => [...prev, ...toAdd]);
      setSelectedClipId(toAdd[0].clipId);
    }
    setPickerSelectedIds({});
    setShowExportsPicker(false);
  };

  const handleGenerateBulkAiCaptions = async () => {
    if (batchItems.length === 0 || aiBusy) return;
    setBannerError(null);
    setBannerInfo(null);
    setAiBusy(true);
    try {
      const resp = await generateBulkSocialCaptionsApi({
        clips: batchItems.map((item) => ({
          clipId: item.clipId,
          label: item.label,
          hook: item.hook,
          captionContext: item.captionContext,
          durationSec: item.durationSec,
          aspectRatio: item.aspectRatio,
        })),
        tone: aiTone,
        language: aiLang,
        focusPrompt: aiFocusPrompt,
      });

      const now = Date.now();
      onChangeBatchItems((prev) =>
        prev.map((item) => {
          const gen = resp.captions[item.clipId];
          if (!gen) return item;
          return {
            ...item,
            captionGeneratedAt: now,
            drafts: {
              youtube: {
                ...item.drafts.youtube,
                title: gen.youtube.title,
                description: gen.youtube.description,
                tags: gen.youtube.tags,
              },
              facebook: {
                ...item.drafts.facebook,
                title: gen.facebook.title,
                caption: gen.facebook.caption,
                hashtags: gen.facebook.hashtags,
              },
              tiktok: {
                ...item.drafts.tiktok,
                title: gen.tiktok.title,
                hashtags: gen.tiktok.hashtags,
              },
            },
          };
        })
      );
      const msg = t('autopost.aiGeneratedSuccess', { count: batchItems.length });
      setBannerInfo(msg);
      onStatusMessage?.(msg);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : t('autopost.aiGenerateError'));
    } finally {
      setAiBusy(false);
    }
  };

  const handleConnectOAuth = async (platform: SocialPlatformId) => {
    setBannerError(null);
    setBannerInfo(null);
    setBlockedOAuthLink(null);
    setOauthLoadingPlat(platform);

    try {
      let authUrl = cachedOAuthUrlsRef.current[platform]?.url || '';
      const cachedTs = cachedOAuthUrlsRef.current[platform]?.ts || 0;
      if (!authUrl || Date.now() - cachedTs > 4 * 60 * 1000) {
        const res = await fetchSocialOAuthUrl(platform);
        authUrl = res.authUrl;
        cachedOAuthUrlsRef.current[platform] = { url: authUrl, ts: Date.now() };
      }

      const launched = launchOAuthPopupWithUrl({
        platform,
        authUrl,
        onComplete: (result) => {
          delete cachedOAuthUrlsRef.current[platform];
          setOauthLoadingPlat(null);
          setBlockedOAuthLink(null);
          void refreshSessionData();
          if (result.ok) {
            const msg = result.message || t('autopost.oauthConnectedOk', { platform: getPlatformName(platform) });
            setBannerInfo(msg);
            onStatusMessage?.(msg);
          } else if (!result.cancelled && result.message) {
            setBannerError(result.message);
          }
        },
      });

      if (!launched.opened) {
        setOauthLoadingPlat(null);
        setBlockedOAuthLink({ platform, url: authUrl });
        setBannerError(t('autopost.popupBlocked'));
      }
    } catch (err) {
      setOauthLoadingPlat(null);
      setBannerError(err instanceof Error ? err.message : t('autopost.oauthStartFail'));
    }
  };

  const handlePublishBatch = async () => {
    if (batchItems.length === 0 || publishing) return;
    setBannerError(null);
    setBannerInfo(null);

    // Pre-validate that every clip has at least 1 selected + connected platform
    const activeTargets = new Set<SocialPlatformId>();
    for (const item of batchItems) {
      (['youtube', 'facebook', 'tiktok'] as SocialPlatformId[]).forEach((p) => {
        if (item.platforms[p]) activeTargets.add(p);
      });
    }
    if (activeTargets.size === 0) {
      setBannerError(t('autopost.errNoPlatformSelected'));
      return;
    }

    for (const p of activeTargets) {
      if (!accountMap[p]?.connected) {
        setBannerError(t('autopost.errPlatformDisconnected', { platform: getPlatformName(p) }));
        setSubTab('accounts');
        return;
      }
    }

    if (scheduleMode === 'schedule') {
      for (const item of batchItems) {
        const ms = item.scheduledAtLocal ? Date.parse(item.scheduledAtLocal) : NaN;
        if (!Number.isFinite(ms) || ms < Date.now() + 60_000) {
          setBannerError(t('autopost.errInvalidScheduleTime', { clip: item.label }));
          return;
        }
      }
    }

    setPublishing(true);
    setTransferProgressMap({});
    try {
      const normalizedItems = batchItems.map((item, idx) => ({
        ...item,
        scheduledAtLocal:
          item.scheduledAtLocal ||
          toLocalDateTimeInputValue(
            (Date.parse(baseScheduleLocal) || Date.now() + 30 * 60 * 1000) +
              idx * staggerHours * 3600_000
          ),
      }));

      const result = await publishSocialBatchApi({
        scheduleMode,
        items: normalizedItems,
        onClipTransferProgress: (clipId, pct) => {
          setTransferProgressMap((prev) => ({ ...prev, [clipId]: pct }));
        },
      });

      setJobs(result.jobs);
      const msg =
        scheduleMode === 'schedule'
          ? t('autopost.batchScheduledOk', { count: normalizedItems.length })
          : t('autopost.batchStartedOk', { count: normalizedItems.length });
      setBannerInfo(msg);
      onStatusMessage?.(msg);
      setSubTab('queue');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : t('autopost.publishError'));
    } finally {
      setPublishing(false);
    }
  };

  const filteredJobs = useMemo(() => {
    const q = jobSearch.trim().toLowerCase();
    return jobs.filter((j) => {
      if (jobPlatformFilter !== 'all' && j.platform !== jobPlatformFilter) return false;
      if (jobStatusFilter === 'active') {
        if (!['queued', 'converting', 'uploading', 'scheduled', 'missed'].includes(j.status)) {
          return false;
        }
      } else if (jobStatusFilter === 'published') {
        if (j.status !== 'published') return false;
      } else if (jobStatusFilter === 'failed') {
        if (j.status !== 'failed' && j.status !== 'cancelled') return false;
      }
      if (!q) return true;
      return (
        j.clipLabel.toLowerCase().includes(q) ||
        j.filename.toLowerCase().includes(q) ||
        (j.draftSnapshot?.title || '').toLowerCase().includes(q)
      );
    });
  }, [jobs, jobSearch, jobPlatformFilter, jobStatusFilter]);

  const connectedCount = useMemo(
    () => accounts.filter((a) => a.connected).length,
    [accounts]
  );

  const activeQueueCount = useMemo(
    () =>
      jobs.filter((j) =>
        ['queued', 'converting', 'uploading', 'scheduled', 'missed'].includes(j.status)
      ).length,
    [jobs]
  );

  return (
    <section className="space-y-4">
      {/* Header & Sub-Navigation */}
      <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-white">{t('autopost.title')}</h2>
          <p className="text-xs text-[#93a7cc]">{t('autopost.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-w-full">
          <div className="inline-flex max-w-full overflow-x-auto bg-[#0a1329] border border-[#1e3159] rounded-lg p-1 gap-1">
            <button
              type="button"
              onClick={() => setSubTab('composer')}
              className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === 'composer'
                  ? 'bg-[#16264d] text-white'
                  : 'text-[#93a7cc] hover:text-white'
              }`}
            >
              {t('autopost.tabComposer')}
              {batchItems.length > 0 && (
                <span className="ml-1.5 font-mono tabular-nums text-[#c7ff55]">
                  {batchItems.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('queue')}
              className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === 'queue'
                  ? 'bg-[#16264d] text-white'
                  : 'text-[#93a7cc] hover:text-white'
              }`}
            >
              {t('autopost.tabQueue')}
              {activeQueueCount > 0 && (
                <span className="ml-1.5 font-mono tabular-nums text-[#c7ff55]">
                  {activeQueueCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('accounts')}
              className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === 'accounts'
                  ? 'bg-[#16264d] text-white'
                  : 'text-[#93a7cc] hover:text-white'
              }`}
            >
              {t('autopost.tabAccounts')}
              <span className="ml-1.5 font-mono tabular-nums text-[#93a7cc]">
                {connectedCount}/3
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Banners */}
      {bannerError && (
        <div className="bg-red-950/50 border border-red-700/60 rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs text-red-200">
          <div className="flex items-start gap-2.5 flex-wrap">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{bannerError}</span>
            {blockedOAuthLink && (
              <a
                href={blockedOAuthLink.url}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded bg-[#ff6b00] text-[#070e20] font-bold inline-flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" />
                {t('autopost.openDirectOAuthBtn')}
              </a>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setBannerError(null);
              setBlockedOAuthLink(null);
            }}
            className="text-red-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {bannerInfo && (
        <div className="bg-emerald-950/40 border border-emerald-700/60 rounded-xl px-4 py-3 flex items-start justify-between gap-3 text-xs text-emerald-200">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#c7ff55] shrink-0 mt-0.5" />
            <span>{bannerInfo}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerInfo(null)}
            className="text-emerald-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* TAB 1: COMPOSER & BULK PREVIEW EDITOR */}
      {subTab === 'composer' && (
        <div className="space-y-4">
          {/* Batch Controls Toolbar */}
          <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Target Platforms for All Clips */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#93a7cc] mr-1">
                  {t('autopost.targetPlatformsLabel')}
                </span>
                {(['youtube', 'facebook', 'tiktok'] as SocialPlatformId[]).map((plat) => {
                  const Icon = getPlatformIcon(plat);
                  const acc = accountMap[plat];
                  const allSelected =
                    batchItems.length > 0 && batchItems.every((it) => it.platforms[plat]);
                  const someSelected = batchItems.some((it) => it.platforms[plat]);
                  return (
                    <button
                      key={plat}
                      type="button"
                      onClick={() => toggleAllClipsPlatform(plat, !allSelected)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                        allSelected
                          ? 'bg-[#16264d] border-[#c7ff55]/70 text-white'
                          : someSelected
                            ? 'bg-[#16264d] border-[#2a4173] text-[#dce6f7]'
                            : 'bg-[#0c1733] border-[#2a4173] text-[#93a7cc] hover:text-white'
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${getPlatformAccent(plat)}`} />
                      <span>{getPlatformName(plat)}</span>
                      <span
                        className={`text-[10.5px] font-mono ${
                          acc?.connected ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {acc?.connected ? t('autopost.connectedShort') : t('autopost.notConnectedShort')}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowExportsPicker(true)}
                  className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-[#c7ff55]" />
                  {t('autopost.addFromExports')}
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#ff8224]" />
                  {t('autopost.addLocalVideo')}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    handleAddLocalFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            {/* AI Auto-Caption Bar */}
            <div className="pt-3 border-t border-[#1e3159] grid grid-cols-1 md:grid-cols-[auto_auto_minmax(0,1fr)_auto] gap-2.5 items-center">
              <div className="flex items-center gap-2">
                <label className="text-[11.5px] text-[#93a7cc] whitespace-nowrap">
                  {t('autopost.aiToneLabel')}
                </label>
                <select
                  value={aiTone}
                  onChange={(e) => setAiTone(e.target.value as AiCaptionTone)}
                  className="bg-[#0c1733] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="viral">{t('autopost.toneViral')}</option>
                  <option value="educational">{t('autopost.toneEducational')}</option>
                  <option value="soft_sell">{t('autopost.toneSoftSell')}</option>
                  <option value="storytelling">{t('autopost.toneStorytelling')}</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-[11.5px] text-[#93a7cc] whitespace-nowrap">
                  {t('autopost.aiLangLabel')}
                </label>
                <select
                  value={aiLang}
                  onChange={(e) => setAiLang(e.target.value)}
                  className="bg-[#0c1733] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs text-white"
                >
                  {APP_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.nativeName}
                    </option>
                  ))}
                </select>
              </div>

              <input
                type="text"
                value={aiFocusPrompt}
                onChange={(e) => setAiFocusPrompt(e.target.value)}
                placeholder={t('autopost.aiFocusPlaceholder')}
                className="bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-white placeholder-[#738ab8]"
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={batchItems.length === 0 || aiBusy}
                  onClick={() => void handleGenerateBulkAiCaptions()}
                  className="px-3.5 py-1.5 rounded-lg bg-[#c7ff55] hover:bg-[#d6ff7d] disabled:opacity-50 text-[#111507] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {aiBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {aiBusy
                    ? t('autopost.aiGenerating')
                    : t('autopost.generateAllCaptions', { count: batchItems.length })}
                </button>
                <button
                  type="button"
                  onClick={onOpenApiKeys}
                  title={t('nav.apiKeys')}
                  className="p-1.5 rounded-lg bg-[#0c1733] hover:bg-[#16264d] border border-[#2a4173] text-[#93a7cc] hover:text-white cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Empty State vs Two-Column Batch Editor */}
          {batchItems.length === 0 ? (
            <div className="bg-[#101d3d] border border-dashed border-[#2a4173] rounded-xl p-10 text-center space-y-3">
              <Film className="w-8 h-8 text-[#8ca3cf] mx-auto" />
              <div className="text-sm font-bold text-white">{t('autopost.emptyBatchTitle')}</div>
              <p className="text-xs text-[#93a7cc] max-w-lg mx-auto">
                {t('autopost.emptyBatchDesc')}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowExportsPicker(true)}
                  className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('autopost.addFromExports')}
                </button>
                <button
                  type="button"
                  onClick={onOpenExportsGallery}
                  className="px-4 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white cursor-pointer"
                >
                  {t('autopost.openExportsGallery')}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[320px_minmax(0,1fr)] gap-4 items-start">
              {/* Left Column: Selected Batch Clips */}
              <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-[#1e3159] flex items-center justify-between">
                  <span className="text-xs font-bold text-white">
                    {t('autopost.batchListTitle', { count: batchItems.length })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      batchItems.forEach((b) => {
                        if (b.localFile && b.url?.startsWith('blob:')) {
                          try { URL.revokeObjectURL(b.url); } catch {}
                        }
                      });
                      onChangeBatchItems([]);
                    }}
                    className="text-[11px] text-[#93a7cc] hover:text-red-300 cursor-pointer"
                  >
                    {t('autopost.clearBatch')}
                  </button>
                </div>

                <div className="divide-y divide-[#1e3159] max-h-[540px] overflow-y-auto">
                  {batchItems.map((item, idx) => {
                    const isSelected = activeClip?.clipId === item.clipId;
                    const transferPct = transferProgressMap[item.clipId];
                    const needsMp4Warn =
                      item.ext.toLowerCase() === 'webm' &&
                      (item.platforms.facebook || item.platforms.tiktok) &&
                      !ffmpegAvailable;

                    return (
                      <div
                        key={item.clipId}
                        onClick={() => setSelectedClipId(item.clipId)}
                        className={`p-3 flex items-start gap-2.5 cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#16264d]' : 'hover:bg-[#0c1733]'
                        }`}
                      >
                        <div className="w-12 h-16 rounded-md bg-[#040915] border border-[#2a4173] overflow-hidden shrink-0 relative">
                          {item.thumbnailDataUrl ? (
                            <img
                              src={item.thumbnailDataUrl}
                              alt={item.label}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full grid place-items-center text-[#738ab8]">
                              <Film className="w-4 h-4" />
                            </div>
                          )}
                          <span className="absolute bottom-0.5 right-0.5 bg-[#040915]/85 text-[10px] font-mono tabular-nums text-white px-1 rounded">
                            #{idx + 1}
                          </span>
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-1">
                            <div className="text-xs font-bold text-white truncate">
                              {item.label}
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (item.localFile && item.url?.startsWith('blob:')) {
                                  try { URL.revokeObjectURL(item.url); } catch {}
                                }
                                onChangeBatchItems((prev) =>
                                  prev.filter((b) => b.clipId !== item.clipId)
                                );
                              }}
                              className="text-[#738ab8] hover:text-red-300 shrink-0 cursor-pointer"
                              aria-label={item.label}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="text-[11px] font-mono tabular-nums text-[#93a7cc]">
                            {(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB · {item.ext.toUpperCase()}
                            {item.aspectRatio ? ` · ${item.aspectRatio}` : ''}
                          </div>

                          <div className="flex items-center gap-2 text-[11px]">
                            {(['youtube', 'facebook', 'tiktok'] as SocialPlatformId[]).map((p) => {
                              const Icon = getPlatformIcon(p);
                              return (
                                <span
                                  key={p}
                                  className={
                                    item.platforms[p]
                                      ? getPlatformAccent(p)
                                      : 'text-[#3d527e]'
                                  }
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                </span>
                              );
                            })}
                            {item.captionGeneratedAt && (
                              <span className="text-[#c7ff55] text-[10.5px] font-semibold">
                                AI OK
                              </span>
                            )}
                          </div>

                          {needsMp4Warn && (
                            <div className="text-[10.5px] text-amber-300">
                              {t('autopost.webmMp4Note')}
                            </div>
                          )}

                          {typeof transferPct === 'number' && transferPct > 0 && transferPct < 100 && (
                            <div className="h-1 bg-[#1e3159] rounded overflow-hidden">
                              <div
                                className="h-full bg-[#ff6b00]"
                                style={{ width: `${transferPct}%` }}
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right Column: Per-Clip Preview & Metadata Editor + Schedule */}
              {activeClip && (
                <div className="space-y-4">
                  <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1e3159]">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">
                          {activeClip.label}
                        </div>
                        <div className="text-[11px] text-[#93a7cc] font-mono tabular-nums">
                          {activeClip.filename}
                        </div>
                      </div>

                      {/* Per-Clip Platform Tabs */}
                      <div className="inline-flex max-w-full overflow-x-auto bg-[#0a1329] border border-[#1e3159] rounded-lg p-1 gap-1">
                        {(['youtube', 'facebook', 'tiktok'] as SocialPlatformId[]).map((plat) => {
                          const Icon = getPlatformIcon(plat);
                          const isEnabled = activeClip.platforms[plat];
                          return (
                            <button
                              key={plat}
                              type="button"
                              onClick={() => setEditorPlatform(plat)}
                              className={`min-h-[38px] sm:min-h-0 px-3 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                                editorPlatform === plat
                                  ? 'bg-[#16264d] text-white'
                                  : 'text-[#93a7cc] hover:text-white'
                              }`}
                            >
                              <Icon className={`w-3.5 h-3.5 ${getPlatformAccent(plat)}`} />
                              <span>{getPlatformName(plat)}</span>
                              {!isEnabled && (
                                <span className="text-[10px] text-[#738ab8]">
                                  ({t('autopost.offShort')})
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Enable / Disable this platform on active clip */}
                    <div className="flex items-center justify-between bg-[#0c1733] border border-[#2a4173] rounded-lg px-3.5 py-2">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeClip.platforms[editorPlatform]}
                          onChange={(e) =>
                            updateActiveClip((clip) => ({
                              ...clip,
                              platforms: {
                                ...clip.platforms,
                                [editorPlatform]: e.target.checked,
                              },
                            }))
                          }
                        />
                        {t('autopost.enableForClip', {
                          platform: getPlatformName(editorPlatform),
                        })}
                      </label>

                      {accountMap[editorPlatform]?.connected ? (
                        <span className="text-[11px] font-mono text-emerald-300">
                          {accountMap[editorPlatform]?.displayName}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSubTab('accounts')}
                          className="text-[11px] font-semibold text-amber-300 hover:underline cursor-pointer"
                        >
                          {t('autopost.connectAccountNow')}
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)] gap-4 items-start">
                      {/* Compact Video Preview */}
                      <div className="space-y-2">
                        <video
                          key={activeClip.clipId}
                          src={activeClip.url}
                          poster={activeClip.thumbnailDataUrl || undefined}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full max-w-[200px] mx-auto aspect-[9/16] bg-[#040915] rounded-lg border border-[#2a4173] object-contain"
                        />
                      </div>

                      {/* Platform Specific Metadata Fields */}
                      <div className="space-y-3">
                        {editorPlatform === 'youtube' && (
                          <>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <label className="font-semibold text-[#dce6f7]">
                                  {t('autopost.ytTitleLabel')}
                                </label>
                                <span className="font-mono tabular-nums text-[11px] text-[#93a7cc]">
                                  {activeClip.drafts.youtube.title.length}/90
                                </span>
                              </div>
                              <input
                                type="text"
                                maxLength={90}
                                value={activeClip.drafts.youtube.title}
                                onChange={(e) =>
                                  updateActiveClip((c) => ({
                                    ...c,
                                    drafts: {
                                      ...c.drafts,
                                      youtube: { ...c.drafts.youtube, title: e.target.value },
                                    },
                                  }))
                                }
                                className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-2 text-xs text-white"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-xs font-semibold text-[#dce6f7]">
                                {t('autopost.ytDescLabel')}
                              </label>
                              <textarea
                                rows={4}
                                value={activeClip.drafts.youtube.description}
                                onChange={(e) =>
                                  updateActiveClip((c) => ({
                                    ...c,
                                    drafts: {
                                      ...c.drafts,
                                      youtube: { ...c.drafts.youtube, description: e.target.value },
                                    },
                                  }))
                                }
                                className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-2 text-xs text-white"
                              />
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-[#dce6f7]">
                                  {t('autopost.tagsLabel')}
                                </label>
                                <input
                                  type="text"
                                  value={activeClip.drafts.youtube.tags.join(', ')}
                                  onChange={(e) =>
                                    updateActiveClip((c) => ({
                                      ...c,
                                      drafts: {
                                        ...c.drafts,
                                        youtube: {
                                          ...c.drafts.youtube,
                                          tags: e.target.value
                                            .split(',')
                                            .map((s) => s.trim())
                                            .filter(Boolean),
                                        },
                                      },
                                    }))
                                  }
                                  className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-white"
                                />
                              </div>

                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-[#dce6f7]">
                                  {t('autopost.privacyLabel')}
                                </label>
                                <select
                                  value={activeClip.drafts.youtube.privacyStatus}
                                  onChange={(e) =>
                                    updateActiveClip((c) => ({
                                      ...c,
                                      drafts: {
                                        ...c.drafts,
                                        youtube: {
                                          ...c.drafts.youtube,
                                          privacyStatus: e.target.value as
                                            | 'public'
                                            | 'unlisted'
                                            | 'private',
                                        },
                                      },
                                    }))
                                  }
                                  className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-white"
                                >
                                  <option value="public">Public</option>
                                  <option value="unlisted">Unlisted</option>
                                  <option value="private">Private</option>
                                </select>
                              </div>
                            </div>

                            <label className="inline-flex items-center gap-2 text-xs text-[#dce6f7] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={activeClip.drafts.youtube.includeShortsTag}
                                onChange={(e) =>
                                  updateActiveClip((c) => ({
                                    ...c,
                                    drafts: {
                                      ...c.drafts,
                                      youtube: {
                                        ...c.drafts.youtube,
                                        includeShortsTag: e.target.checked,
                                      },
                                    },
                                  }))
                                }
                              />
                              {t('autopost.appendShortsTag')}
                            </label>
                          </>
                        )}

                        {editorPlatform === 'facebook' && (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-[#dce6f7]">
                                  {t('autopost.fbFormatLabel')}
                                </label>
                                <select
                                  value={activeClip.drafts.facebook.format}
                                  onChange={(e) =>
                                    updateActiveClip((c) => ({
                                      ...c,
                                      drafts: {
                                        ...c.drafts,
                                        facebook: {
                                          ...c.drafts.facebook,
                                          format: e.target.value as 'reels' | 'video',
                                        },
                                      },
                                    }))
                                  }
                                  className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-white"
                                >
                                  <option value="reels">Facebook Reels (9:16)</option>
                                  <option value="video">Facebook Page Video</option>
                                </select>
                              </div>

                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-[#dce6f7]">
                                  {t('autopost.fbPageActiveLabel')}
                                </label>
                                <div className="bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-[#93a7cc] truncate">
                                  {accountMap.facebook?.pages?.find(
                                    (p) => p.id === accountMap.facebook?.selectedPageId
                                  )?.name || t('autopost.noPageSelected')}
                                </div>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <label className="text-xs font-semibold text-[#dce6f7]">
                                {t('autopost.fbTitleLabel')}
                              </label>
                              <input
                                type="text"
                                value={activeClip.drafts.facebook.title}
                                onChange={(e) =>
                                  updateActiveClip((c) => ({
                                    ...c,
                                    drafts: {
                                      ...c.drafts,
                                      facebook: { ...c.drafts.facebook, title: e.target.value },
                                    },
                                  }))
                                }
                                className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-2 text-xs text-white"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-xs font-semibold text-[#dce6f7]">
                                {t('autopost.captionLabel')}
                              </label>
                              <textarea
                                rows={4}
                                value={activeClip.drafts.facebook.caption}
                                onChange={(e) =>
                                  updateActiveClip((c) => ({
                                    ...c,
                                    drafts: {
                                      ...c.drafts,
                                      facebook: { ...c.drafts.facebook, caption: e.target.value },
                                    },
                                  }))
                                }
                                className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-2 text-xs text-white"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-xs font-semibold text-[#dce6f7]">
                                {t('autopost.hashtagsLabel')}
                              </label>
                              <input
                                type="text"
                                value={activeClip.drafts.facebook.hashtags.join(' ')}
                                onChange={(e) =>
                                  updateActiveClip((c) => ({
                                    ...c,
                                    drafts: {
                                      ...c.drafts,
                                      facebook: {
                                        ...c.drafts.facebook,
                                        hashtags: e.target.value
                                          .split(/\s+/)
                                          .map((s) => s.trim())
                                          .filter(Boolean),
                                      },
                                    },
                                  }))
                                }
                                className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-white"
                              />
                            </div>
                          </>
                        )}

                        {editorPlatform === 'tiktok' && (
                          <>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-[#dce6f7]">
                                  {t('autopost.ttModeLabel')}
                                </label>
                                <select
                                  value={activeClip.drafts.tiktok.mode}
                                  onChange={(e) =>
                                    updateActiveClip((c) => ({
                                      ...c,
                                      drafts: {
                                        ...c.drafts,
                                        tiktok: {
                                          ...c.drafts.tiktok,
                                          mode: e.target.value as 'direct' | 'inbox',
                                        },
                                      },
                                    }))
                                  }
                                  className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-white"
                                >
                                  <option value="direct">{t('autopost.ttModeDirect')}</option>
                                  <option value="inbox">{t('autopost.ttModeInbox')}</option>
                                </select>
                              </div>

                              <div className="space-y-1">
                                <label className="text-xs font-semibold text-[#dce6f7]">
                                  {t('autopost.privacyLabel')}
                                </label>
                                <select
                                  disabled={activeClip.drafts.tiktok.mode === 'inbox'}
                                  value={activeClip.drafts.tiktok.privacyLevel}
                                  onChange={(e) =>
                                    updateActiveClip((c) => ({
                                      ...c,
                                      drafts: {
                                        ...c.drafts,
                                        tiktok: {
                                          ...c.drafts.tiktok,
                                          privacyLevel: e.target.value,
                                        },
                                      },
                                    }))
                                  }
                                  className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-white disabled:opacity-50"
                                >
                                  {(
                                    accountMap.tiktok?.creatorInfo?.privacyLevelOptions || [
                                      'SELF_ONLY',
                                      'PUBLIC_TO_EVERYONE',
                                      'MUTUAL_FOLLOW_FRIENDS',
                                    ]
                                  ).map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <label className="font-semibold text-[#dce6f7]">
                                  {t('autopost.captionLabel')}
                                </label>
                                <span className="font-mono tabular-nums text-[11px] text-[#93a7cc]">
                                  {activeClip.drafts.tiktok.title.length}/2200
                                </span>
                              </div>
                              <textarea
                                rows={3}
                                value={activeClip.drafts.tiktok.title}
                                onChange={(e) =>
                                  updateActiveClip((c) => ({
                                    ...c,
                                    drafts: {
                                      ...c.drafts,
                                      tiktok: { ...c.drafts.tiktok, title: e.target.value },
                                    },
                                  }))
                                }
                                className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-2 text-xs text-white"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-xs font-semibold text-[#dce6f7]">
                                {t('autopost.hashtagsLabel')}
                              </label>
                              <input
                                type="text"
                                value={activeClip.drafts.tiktok.hashtags.join(' ')}
                                onChange={(e) =>
                                  updateActiveClip((c) => ({
                                    ...c,
                                    drafts: {
                                      ...c.drafts,
                                      tiktok: {
                                        ...c.drafts.tiktok,
                                        hashtags: e.target.value
                                          .split(/\s+/)
                                          .map((s) => s.trim())
                                          .filter(Boolean),
                                      },
                                    },
                                  }))
                                }
                                className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-white"
                              />
                            </div>

                            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#dce6f7]">
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!activeClip.drafts.tiktok.disableComment}
                                  onChange={(e) =>
                                    updateActiveClip((c) => ({
                                      ...c,
                                      drafts: {
                                        ...c.drafts,
                                        tiktok: {
                                          ...c.drafts.tiktok,
                                          disableComment: !e.target.checked,
                                        },
                                      },
                                    }))
                                  }
                                />
                                {t('autopost.ttAllowComments')}
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!activeClip.drafts.tiktok.disableDuet}
                                  onChange={(e) =>
                                    updateActiveClip((c) => ({
                                      ...c,
                                      drafts: {
                                        ...c.drafts,
                                        tiktok: {
                                          ...c.drafts.tiktok,
                                          disableDuet: !e.target.checked,
                                        },
                                      },
                                    }))
                                  }
                                />
                                {t('autopost.ttAllowDuet')}
                              </label>
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!activeClip.drafts.tiktok.disableStitch}
                                  onChange={(e) =>
                                    updateActiveClip((c) => ({
                                      ...c,
                                      drafts: {
                                        ...c.drafts,
                                        tiktok: {
                                          ...c.drafts.tiktok,
                                          disableStitch: !e.target.checked,
                                        },
                                      },
                                    }))
                                  }
                                />
                                {t('autopost.ttAllowStitch')}
                              </label>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Schedule & Publish Execution Bar */}
                  <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 sm:p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="inline-flex bg-[#0a1329] border border-[#1e3159] rounded-lg p-1 gap-1">
                        <button
                          type="button"
                          onClick={() => setScheduleMode('now')}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                            scheduleMode === 'now'
                              ? 'bg-[#16264d] text-white'
                              : 'text-[#93a7cc] hover:text-white'
                          }`}
                        >
                          <Send className="w-3.5 h-3.5 text-[#ff6b00]" />
                          {t('autopost.modeNow')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setScheduleMode('schedule')}
                          className={`px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                            scheduleMode === 'schedule'
                              ? 'bg-[#16264d] text-white'
                              : 'text-[#93a7cc] hover:text-white'
                          }`}
                        >
                          <CalendarClock className="w-3.5 h-3.5 text-[#c7ff55]" />
                          {t('autopost.modeSchedule')}
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={publishing || batchItems.length === 0}
                        onClick={() => void handlePublishBatch()}
                        className="px-5 py-2.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-50 text-[#070e20] text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer transition-colors"
                      >
                        {publishing ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : scheduleMode === 'schedule' ? (
                          <CalendarClock className="w-4 h-4" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        {publishing
                          ? t('autopost.uploadingBatch')
                          : scheduleMode === 'schedule'
                            ? t('autopost.ctaScheduleBatch', { count: batchItems.length })
                            : t('autopost.ctaPublishNow', { count: batchItems.length })}
                      </button>
                    </div>

                    {scheduleMode === 'schedule' && (
                      <div className="pt-3 border-t border-[#1e3159] space-y-3">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                          <div className="space-y-1">
                            <label className="text-[11.5px] font-semibold text-[#93a7cc]">
                              {t('autopost.batchStartTimeLabel')}
                            </label>
                            <input
                              type="datetime-local"
                              value={baseScheduleLocal}
                              onChange={(e) => setBaseScheduleLocal(e.target.value)}
                              className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs font-mono tabular-nums text-white"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11.5px] font-semibold text-[#93a7cc]">
                              {t('autopost.staggerIntervalLabel')}
                            </label>
                            <select
                              value={staggerHours}
                              onChange={(e) =>
                                setStaggerHours(Number(e.target.value) as StaggerIntervalHours)
                              }
                              className="w-full bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-white"
                            >
                              <option value={0}>{t('autopost.intervalSimultaneous')}</option>
                              <option value={2}>{t('autopost.interval2h')}</option>
                              <option value={4}>{t('autopost.interval4h')}</option>
                              <option value={6}>{t('autopost.interval6h')}</option>
                              <option value={12}>{t('autopost.interval12h')}</option>
                              <option value={24}>{t('autopost.interval24h')}</option>
                            </select>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              handleApplyStaggerSchedule(baseScheduleLocal, staggerHours)
                            }
                            className="px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white cursor-pointer"
                          >
                            {t('autopost.applyScheduleToBatch')}
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center bg-[#0c1733] border border-[#2a4173] rounded-lg p-3">
                          <div className="space-y-1">
                            <label className="text-[11px] font-semibold text-[#dce6f7]">
                              {t('autopost.thisClipScheduleLabel', { clip: activeClip.label })}
                            </label>
                            <input
                              type="datetime-local"
                              value={activeClip.scheduledAtLocal || baseScheduleLocal}
                              onChange={(e) =>
                                updateActiveClip((c) => ({
                                  ...c,
                                  scheduledAtLocal: e.target.value,
                                }))
                              }
                              className="w-full bg-[#101d3d] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs font-mono tabular-nums text-white"
                            />
                          </div>
                          <p className="text-[11px] text-[#93a7cc] leading-relaxed">
                            {t('autopost.hybridScheduleHint')}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: QUEUE & HISTORY DATA GRID */}
      {subTab === 'queue' && (
        <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl overflow-hidden">
          <div className="p-4 border-b border-[#1e3159] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <input
                type="text"
                value={jobSearch}
                onChange={(e) => setJobSearch(e.target.value)}
                placeholder={t('autopost.searchQueuePlaceholder')}
                className="bg-[#0c1733] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs text-white min-w-[200px]"
              />
              <select
                value={jobPlatformFilter}
                onChange={(e) =>
                  setJobPlatformFilter(e.target.value as 'all' | SocialPlatformId)
                }
                className="bg-[#0c1733] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                <option value="all">{t('autopost.filterAllPlatforms')}</option>
                <option value="youtube">YouTube</option>
                <option value="facebook">Facebook</option>
                <option value="tiktok">TikTok</option>
              </select>
              <select
                value={jobStatusFilter}
                onChange={(e) =>
                  setJobStatusFilter(
                    e.target.value as 'all' | 'active' | 'published' | 'failed'
                  )
                }
                className="bg-[#0c1733] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs text-white"
              >
                <option value="all">{t('autopost.filterAllStatus')}</option>
                <option value="active">{t('autopost.filterActive')}</option>
                <option value="published">{t('autopost.filterPublished')}</option>
                <option value="failed">{t('autopost.filterFailed')}</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => void refreshSessionData()}
              className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('autopost.refreshBtn')}
            </button>
          </div>

          {loadingSession ? (
            <div className="p-6 space-y-2.5">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-11 rounded-lg bg-[#0c1733] animate-pulse border border-[#1e3159]"
                />
              ))}
            </div>
          ) : filteredJobs.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Clock className="w-7 h-7 text-[#8ca3cf] mx-auto" />
              <div className="text-sm font-semibold text-white">{t('autopost.emptyQueueTitle')}</div>
              <p className="text-xs text-[#93a7cc]">{t('autopost.emptyQueueDesc')}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1e3159] bg-[#0a1329] text-[#93a7cc] font-semibold">
                    <th className="py-2.5 px-4">{t('autopost.colClip')}</th>
                    <th className="py-2.5 px-3">{t('autopost.colPlatform')}</th>
                    <th className="py-2.5 px-3">{t('autopost.colMode')}</th>
                    <th className="py-2.5 px-3">{t('autopost.colSchedule')}</th>
                    <th className="py-2.5 px-3">{t('autopost.colStatus')}</th>
                    <th className="py-2.5 px-4 text-right">{t('autopost.colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e3159]">
                  {filteredJobs.map((job) => {
                    const Icon = getPlatformIcon(job.platform);
                    const statusColor =
                      job.status === 'published'
                        ? 'text-emerald-300'
                        : job.status === 'scheduled'
                          ? 'text-[#c7ff55]'
                          : job.status === 'failed' || job.status === 'missed'
                            ? 'text-red-300'
                            : job.status === 'cancelled'
                              ? 'text-[#738ab8]'
                              : 'text-amber-300';

                    return (
                      <tr key={job.id} className="hover:bg-[#0c1733]/70">
                        <td className="py-2.5 px-4 max-w-[260px]">
                          <div className="font-semibold text-white truncate">{job.clipLabel}</div>
                          <div className="text-[11px] text-[#93a7cc] truncate">
                            {job.draftSnapshot?.title || job.filename}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                            <Icon className={`w-3.5 h-3.5 ${getPlatformAccent(job.platform)}`} />
                            {getPlatformName(job.platform)}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-[#b8c7e3]">
                          {job.executionType === 'native_schedule'
                            ? t('autopost.execNative')
                            : job.executionType === 'local_queue'
                              ? t('autopost.execLocalQueue')
                              : t('autopost.execNow')}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono tabular-nums text-[#b8c7e3]">
                          {job.scheduledForMs
                            ? new Date(job.scheduledForMs).toLocaleString(bcp47, {
                                dateStyle: 'short',
                                timeStyle: 'short',
                              })
                            : new Date(job.createdAt).toLocaleTimeString(bcp47, {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                        </td>
                        <td className="py-2.5 px-3 min-w-[180px]">
                          <div className={`font-semibold ${statusColor}`}>{job.stageText}</div>
                          {job.status === 'uploading' && (
                            <div className="mt-1 h-1.5 w-32 bg-[#1a2d59] rounded overflow-hidden">
                              <div
                                className="h-full bg-[#ff6b00]"
                                style={{ width: `${Math.max(5, job.progressPct)}%` }}
                              />
                            </div>
                          )}
                          {job.errorMessage && (
                            <div
                              className="text-[11px] text-red-300 mt-0.5 line-clamp-2 max-w-[280px]"
                              title={job.errorMessage}
                            >
                              {job.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-1.5">
                          {job.publishedUrl && (
                            <a
                              href={job.publishedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#c7ff55] font-semibold"
                            >
                              <ExternalLink className="w-3 h-3" />
                              {t('autopost.openPost')}
                            </a>
                          )}
                          {(job.status === 'failed' || job.status === 'missed') && (
                            <button
                              type="button"
                              onClick={() =>
                                void retrySocialJobApi(job.id)
                                  .then(setJobs)
                                  .catch((e) => setBannerError(String(e.message || e)))
                              }
                              className="px-2.5 py-1 rounded bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] font-bold cursor-pointer"
                            >
                              {job.status === 'missed'
                                ? t('autopost.postNowBtn')
                                : t('autopost.retryBtn')}
                            </button>
                          )}
                          {(job.status === 'queued' || job.status === 'missed') && (
                            <>
                              {rescheduleTargetId === job.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <input
                                    type="datetime-local"
                                    value={rescheduleValue}
                                    onChange={(e) => setRescheduleValue(e.target.value)}
                                    className="bg-[#0c1733] border border-[#2a4173] rounded px-2 py-0.5 text-[11px] font-mono text-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (!rescheduleValue) return;
                                      void rescheduleSocialJobApi(
                                        job.id,
                                        new Date(rescheduleValue).toISOString()
                                      )
                                        .then((next) => {
                                          setJobs(next);
                                          setRescheduleTargetId(null);
                                        })
                                        .catch((e) => setBannerError(String(e.message || e)));
                                    }}
                                    className="px-2 py-1 rounded bg-[#c7ff55] text-[#070e20] font-bold cursor-pointer"
                                  >
                                    OK
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRescheduleTargetId(job.id);
                                    setRescheduleValue(
                                      toLocalDateTimeInputValue(Date.now() + 30 * 60 * 1000)
                                    );
                                  }}
                                  className="px-2.5 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-white cursor-pointer"
                                >
                                  {t('autopost.rescheduleBtn')}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  void cancelSocialJobApi(job.id)
                                    .then(setJobs)
                                    .catch((e) => setBannerError(String(e.message || e)))
                                }
                                className="px-2.5 py-1 rounded bg-[#16264d] hover:bg-red-950/50 border border-[#2a4173] text-red-300 cursor-pointer"
                              >
                                {t('autopost.cancelBtn')}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CONNECTED ACCOUNTS & OFFICIAL OAUTH */}
      {subTab === 'accounts' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {(['youtube', 'facebook', 'tiktok'] as SocialPlatformId[]).map((platform) => {
              const Icon = getPlatformIcon(platform);
              const acc = accountMap[platform];
              const appStatus = oauthAppMap[platform];
              const credDraft = desktopCredDrafts[platform];

              return (
                <div
                  key={platform}
                  className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="w-9 h-9 rounded-lg bg-[#0c1733] border border-[#2a4173] grid place-items-center">
                          <Icon className={`w-4 h-4 ${getPlatformAccent(platform)}`} />
                        </span>
                        <div>
                          <h3 className="text-sm font-bold text-white">
                            {getPlatformName(platform)}
                          </h3>
                          <div
                            className={`text-[11px] font-semibold ${
                              acc?.connected ? 'text-emerald-300' : 'text-[#93a7cc]'
                            }`}
                          >
                            {acc?.connected
                              ? t('autopost.statusConnected')
                              : t('autopost.statusDisconnected')}
                          </div>
                        </div>
                      </div>

                      {acc?.connected && (
                        <button
                          type="button"
                          onClick={() =>
                            void refreshSocialAccountApi(platform)
                              .then(setAccounts)
                              .catch((e) => setBannerError(String(e.message || e)))
                          }
                          title={t('autopost.refreshBtn')}
                          className="p-1.5 rounded-lg bg-[#0c1733] border border-[#2a4173] text-[#93a7cc] hover:text-white cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {acc?.connected ? (
                      <div className="bg-[#0c1733] border border-[#2a4173] rounded-lg p-3 space-y-2">
                        <div className="flex items-center gap-2.5">
                          {acc.avatarUrl && (
                            <img
                              src={acc.avatarUrl}
                              alt={acc.displayName || platform}
                              className="w-8 h-8 rounded-full object-cover border border-[#2a4173]"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {acc.displayName}
                            </div>
                            {acc.handle && (
                              <div className="text-[11px] font-mono text-[#93a7cc] truncate">
                                {acc.handle}
                              </div>
                            )}
                          </div>
                        </div>

                        {platform === 'facebook' && acc.pages && acc.pages.length > 0 && (
                          <div className="pt-2 border-t border-[#1e3159] space-y-1">
                            <label className="text-[11px] font-semibold text-[#93a7cc]">
                              {t('autopost.selectFbPage')}
                            </label>
                            <select
                              value={acc.selectedPageId || acc.pages[0].id}
                              onChange={(e) =>
                                void selectFacebookPageApi(e.target.value)
                                  .then(setAccounts)
                                  .catch((err) => setBannerError(String(err.message || err)))
                              }
                              className="w-full bg-[#101d3d] border border-[#2a4173] rounded px-2.5 py-1.5 text-xs text-white"
                            >
                              {acc.pages.map((pg) => (
                                <option key={pg.id} value={pg.id}>
                                  {pg.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {platform === 'tiktok' && acc.creatorInfo && (
                          <div className="pt-2 border-t border-[#1e3159] text-[11px] text-[#93a7cc] space-y-0.5">
                            <div>
                              {t('autopost.ttAllowedPrivacy')}{' '}
                              <span className="font-mono text-[#dce6f7]">
                                {acc.creatorInfo.privacyLevelOptions.join(', ')}
                              </span>
                            </div>
                            {acc.creatorInfo.privacyLevelOptions.length === 1 &&
                              acc.creatorInfo.privacyLevelOptions[0] === 'SELF_ONLY' && (
                                <div className="text-amber-300">
                                  {t('autopost.ttSandboxNotice')}
                                </div>
                              )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[#93a7cc] leading-relaxed">
                        {platform === 'youtube'
                          ? t('autopost.ytConnectDesc')
                          : platform === 'facebook'
                            ? t('autopost.fbConnectDesc')
                            : t('autopost.ttConnectDesc')}
                      </p>
                    )}

                    {/* OAuth App Callback URL + Setup Box */}
                    {appStatus && (
                      <div className="bg-[#0a1329] border border-[#1e3159] rounded-lg p-3 space-y-2 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#93a7cc] font-semibold">Redirect URI</span>
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(appStatus.callbackUrl);
                              setCopiedCallbackPlat(platform);
                              window.setTimeout(() => setCopiedCallbackPlat(null), 1600);
                            }}
                            className="inline-flex items-center gap-1 text-[#c7ff55] hover:underline cursor-pointer"
                          >
                            {copiedCallbackPlat === platform ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {t('autopost.copyUri')}
                          </button>
                        </div>
                        <div className="font-mono text-[10.5px] text-[#dce6f7] break-all select-all">
                          {appStatus.callbackUrl}
                        </div>

                        {!appStatus.configured && !isDesktop && acc?.missingEnvKeys?.length ? (
                          <div className="text-amber-300 pt-1">
                            {t('autopost.missingEnvVars', {
                              vars: acc.missingEnvKeys.join(', '),
                            })}
                          </div>
                        ) : null}

                        {isDesktop && (
                          <div className="pt-1 border-t border-[#1e3159]">
                            <button
                              type="button"
                              onClick={() =>
                                setDesktopCredDrafts((prev) => ({
                                  ...prev,
                                  [platform]: { ...prev[platform], open: !prev[platform].open },
                                }))
                              }
                              className="text-[#ff8224] hover:underline font-semibold cursor-pointer"
                            >
                              {appStatus.configured
                                ? t('autopost.desktopCredsConfigured', {
                                    id: appStatus.maskedClientId,
                                  })
                                : t('autopost.desktopSetCreds')}
                            </button>

                            {credDraft.open && (
                              <div className="mt-2 space-y-2">
                                <input
                                  type="text"
                                  placeholder="Client ID / App ID / Client Key"
                                  value={credDraft.clientId}
                                  onChange={(e) =>
                                    setDesktopCredDrafts((prev) => ({
                                      ...prev,
                                      [platform]: { ...prev[platform], clientId: e.target.value },
                                    }))
                                  }
                                  className="w-full bg-[#101d3d] border border-[#2a4173] rounded px-2.5 py-1.5 text-xs text-white"
                                />
                                <input
                                  type="password"
                                  placeholder="Client Secret / App Secret"
                                  value={credDraft.clientSecret}
                                  onChange={(e) =>
                                    setDesktopCredDrafts((prev) => ({
                                      ...prev,
                                      [platform]: {
                                        ...prev[platform],
                                        clientSecret: e.target.value,
                                      },
                                    }))
                                  }
                                  className="w-full bg-[#101d3d] border border-[#2a4173] rounded px-2.5 py-1.5 text-xs text-white"
                                />
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void saveDesktopOAuthAppApi({
                                        platform,
                                        clientId: credDraft.clientId,
                                        clientSecret: credDraft.clientSecret,
                                      })
                                        .then((res) => {
                                          setAccounts(res.accounts);
                                          setOauthApps(res.oauthApps);
                                          setDesktopCredDrafts((prev) => ({
                                            ...prev,
                                            [platform]: {
                                              clientId: '',
                                              clientSecret: '',
                                              open: false,
                                            },
                                          }));
                                          setBannerInfo(t('autopost.desktopCredsSaved'));
                                        })
                                        .catch((err) => setBannerError(String(err.message || err)))
                                    }
                                    className="px-3 py-1 rounded bg-[#c7ff55] text-[#070e20] font-bold cursor-pointer"
                                  >
                                    {t('autopost.saveCredsBtn')}
                                  </button>
                                  {appStatus.source === 'vault' && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void clearDesktopOAuthAppApi(platform)
                                          .then((res) => {
                                            setAccounts(res.accounts);
                                            setOauthApps(res.oauthApps);
                                          })
                                          .catch((err) =>
                                            setBannerError(String(err.message || err))
                                          )
                                      }
                                      className="px-3 py-1 rounded bg-[#16264d] text-red-300 cursor-pointer"
                                    >
                                      {t('autopost.clearCredsBtn')}
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!appStatus?.configured || oauthLoadingPlat === platform}
                      onClick={() => void handleConnectOAuth(platform)}
                      className="flex-1 py-2 px-3 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-45 text-[#070e20] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {oauthLoadingPlat === platform ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ExternalLink className="w-3.5 h-3.5" />
                      )}
                      {acc?.connected ? t('autopost.reconnectBtn') : t('autopost.loginOAuthBtn')}
                    </button>

                    {acc?.connected && (
                      <button
                        type="button"
                        onClick={() =>
                          void disconnectSocialAccountApi(platform)
                            .then(setAccounts)
                            .catch((e) => setBannerError(String(e.message || e)))
                        }
                        className="py-2 px-3 rounded-lg bg-[#16264d] hover:bg-red-950/50 border border-[#2a4173] text-xs font-semibold text-red-300 cursor-pointer"
                      >
                        {t('autopost.disconnectBtn')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Exports Picker Modal */}
      {showExportsPicker && (
        <div className="fixed inset-0 z-50 bg-[#040915]/80 flex items-center justify-center p-4">
          <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl w-full max-w-2xl max-h-[85dvh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-[#1e3159] flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">{t('autopost.pickExportsTitle')}</h3>
              <button
                type="button"
                onClick={() => setShowExportsPicker(false)}
                className="text-[#93a7cc] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1 space-y-2">
              {exportedRecords.length === 0 ? (
                <div className="text-center py-8 text-xs text-[#93a7cc]">
                  {t('exports.emptyTitle')}
                </div>
              ) : (
                exportedRecords.map((rec) => {
                  const checked = Boolean(pickerSelectedIds[rec.id]);
                  const alreadyInBatch = batchItems.some((b) => b.sourceRecordId === rec.id);
                  return (
                    <label
                      key={rec.id}
                      className={`flex items-center gap-3 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#16264d] border-[#c7ff55]/70'
                          : 'bg-[#0c1733] border-[#2a4173] hover:border-[#3c5a99]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={alreadyInBatch}
                        checked={alreadyInBatch || checked}
                        onChange={(e) =>
                          setPickerSelectedIds((prev) => ({
                            ...prev,
                            [rec.id]: e.target.checked,
                          }))
                        }
                      />
                      {rec.thumbnailDataUrl ? (
                        <img
                          src={rec.thumbnailDataUrl}
                          alt={rec.label}
                          className="w-10 h-14 object-cover rounded border border-[#2a4173]"
                        />
                      ) : (
                        <div className="w-10 h-14 rounded bg-[#040915] border border-[#2a4173] grid place-items-center text-[#738ab8]">
                          <Film className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">{rec.label}</div>
                        <div className="text-[11px] font-mono tabular-nums text-[#93a7cc]">
                          {rec.projectName} · {(rec.sizeBytes / (1024 * 1024)).toFixed(1)} MB ·{' '}
                          {rec.ext.toUpperCase()}
                        </div>
                      </div>
                      {alreadyInBatch && (
                        <span className="text-[11px] font-semibold text-[#c7ff55]">
                          {t('autopost.alreadyInBatch')}
                        </span>
                      )}
                    </label>
                  );
                })
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[#1e3159] flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const next: Record<string, boolean> = {};
                  exportedRecords.forEach((r) => {
                    next[r.id] = true;
                  });
                  setPickerSelectedIds(next);
                }}
                className="text-xs font-semibold text-[#c7ff55] hover:underline cursor-pointer"
              >
                {t('autopost.selectAllBtn')}
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowExportsPicker(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-[#16264d] text-xs font-semibold text-white cursor-pointer"
                >
                  {t('autopost.cancelBtn')}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmExportsPicker}
                  className="px-4 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold cursor-pointer"
                >
                  {t('autopost.addSelectedBtn')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
