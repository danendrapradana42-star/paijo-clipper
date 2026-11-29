import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Clapperboard,
  Download,
  Film,
  KeyRound,
  LayoutGrid,
  Menu,
  MonitorDown,
  RefreshCw,
  Sliders,
  Type as TypeIcon,
  UserCheck,
  X,
} from 'lucide-react';
import { AiApiKeyModal } from './components/AiApiKeyBox';
import { AiVideoView } from './components/AiVideoView';
import { ApiKeysView } from './components/ApiKeysView';
import { DesktopDownloadView } from './components/DesktopDownloadView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExportsView } from './components/ExportsView';
import { HomeView } from './components/HomeView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { StudioView } from './components/StudioView';
import { CLIENT_APP_VERSION, UpdatesView } from './components/UpdatesView';
import { LanguageSelector, useTranslation } from './i18n/LanguageContext';
import type {
  AiAspectRatio,
  AppView,
  AudioEnvelopeData,
  BatchQueueItem,
  CaptionSettings,
  ClipCandidate,
  ClipSegment,
  ExportFormat,
  ExportResolution,
  ExportedClipRecord,
  FramingMode,
  GamingSplitConfig,
  HeatmapPoint,
  HookOverlaySettings,
  LinkImportProgressState,
  StudioTab,
  SubtitleCue,
  SubtitleMode,
  WatermarkSettings,
  YoutubeCookiesStatus,
  YoutubePreviewInfo,
} from './types/clipper';
import {
  DEFAULT_GAMING_SPLIT_CONFIG,
  DEFAULT_HOOK_OVERLAY_SETTINGS,
  DEFAULT_WATERMARK_SETTINGS,
  buildDeadAirTrimmedSegments,
  resolveClipTimelineSegments,
  totalTimelineDuration,
} from './utils/clipTimeline';
import { detectVideoPlatform, extractMultipleVideoUrls } from './utils/videoLinks';
import {
  buildAudioBurstSignals,
  decodeVideoAudioEnvelope,
  extractWavChunksForTranscription,
  findGap,
} from './utils/audioAnalyzer';
import { parseLocalStudioEditCommand } from './utils/aiEditCommands';
import { analyzeCues, buildAudioEnvelopeClips } from './utils/clipSelector';
import {
  clearAllExportsFromDb,
  deleteExportRecordFromDb,
  deleteProjectFromDb,
  loadAllExportRecordsFromDb,
  saveExportRecordToDb,
} from './utils/exportsDb';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  auth,
  signInWithGoogle,
  signOutFirebase,
  testFirestoreConnection,
} from './utils/firebase';
import { compareVersions, subscribePublishedReleases } from './utils/firestoreSync';
import {
  cleanCues,
  cuesToPreviewText,
  cuesToSrt,
  formatClock,
  parseEditedTranscript,
  parseSubs,
  retimeCues,
} from './utils/subtitles';
import { exportSingleClip, supportedExportMime } from './utils/videoExporter';
import { readApiJson } from './utils/safeApiJson';
import { getByokFetchHeaders, getProviderPreset, useByokAiConfig } from './utils/byokStore';
import {
  DESKTOP_CLOUD_UPDATED_EVENT,
  fetchDesktopCloudConfig,
  type DesktopCloudConfigSummary,
} from './utils/localAiEngine';

const PREFS_KEY = 'autoclipper.studio.prefs.v2';

const DEFAULT_CAPTION_SETTINGS: CaptionSettings = {
  showCaptions: true,
  fontFamily: '"Montserrat", "Plus Jakarta Sans", sans-serif',
  style: 'capcut',
  fontSize: 43,
  position: 'bottom',
  highlightColor: '#c7ff55',
  caps: false,
  italic: false,
  fontWeight: '800',
};

function loadSavedPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<{
      captionSettings: CaptionSettings;
      clipLengthRange: string;
      clipLimit: number;
      studioAspectRatio: AiAspectRatio;
      framingMode: FramingMode;
      exportFormat: ExportFormat;
      exportResolution: ExportResolution;
      gamingSplitConfig: GamingSplitConfig;
      hookOverlay: HookOverlaySettings;
      watermark: WatermarkSettings;
    }>;
  } catch {
    return null;
  }
}

function isSupportedVideoFile(file: File): boolean {
  return Boolean(
    file &&
      (file.type.startsWith('video/') ||
        /\.(mp4|webm|mov|m4v|mkv|avi|mpeg|mpg|mts|m2ts|ts|3gp)$/i.test(file.name))
  );
}

function parseClipLengthRange(val: string): { minDur: number; maxDur: number } {
  const parts = val.split('-').map(Number);
  return {
    minDur: parts[0] || 60,
    maxDur: parts[1] || 90,
  };
}

export default function App() {
  const { locale, t } = useTranslation();
  const saved = loadSavedPrefs();
  const videoRef = useRef<HTMLVideoElement>(null);
  const objectUrlRef = useRef<string | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const transcribeTimerRef = useRef<number>(0);
  const hookVariationRef = useRef<Record<string, number>>({});
  const batchStopRef = useRef(false);
  const ytInspectTimerRef = useRef<number>(0);
  const lastInspectKeyRef = useRef('');
  const linkImportCancelRef = useRef(false);
  const activeLinkJobIdRef = useRef<string | null>(null);

  const isRunningDesktop = typeof window !== 'undefined' && Boolean(window.paijoDesktop?.isDesktop);

  const [view, setView] = useState<AppView>('home');
  const [studioTab, setStudioTab] = useState<StudioTab>('clips');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [apiKeyModalOpen, setApiKeyModalOpen] = useState(false);
  const [availableUpdateVer, setAvailableUpdateVer] = useState<string | null>(null);
  const byokConfig = useByokAiConfig();
  const [desktopCloudConfig, setDesktopCloudConfig] = useState<DesktopCloudConfigSummary | null>(null);

  useEffect(() => {
    if (!isRunningDesktop) return;
    let active = true;
    fetchDesktopCloudConfig()
      .then((cfg) => {
        if (active) setDesktopCloudConfig(cfg);
      })
      .catch(() => {});

    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<DesktopCloudConfigSummary | undefined>).detail;
      if (detail) {
        setDesktopCloudConfig(detail);
      } else {
        fetchDesktopCloudConfig()
          .then((cfg) => {
            if (active) setDesktopCloudConfig(cfg);
          })
          .catch(() => {});
      }
    };
    window.addEventListener(DESKTOP_CLOUD_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(DESKTOP_CLOUD_UPDATED_EVENT, onUpdated);
    };
  }, [isRunningDesktop]);

  const hasActiveByokKey = Boolean(
    byokConfig.hasUserKey && byokConfig.prefs.provider !== 'server_default'
  );
  const hasActiveUserApiKey = isRunningDesktop
    ? Boolean(desktopCloudConfig?.vaultConfigured || hasActiveByokKey)
    : hasActiveByokKey;
  const activeApiProviderLabel = hasActiveByokKey
    ? byokConfig.activePreset.shortLabel
    : desktopCloudConfig?.vaultConfigured
      ? getProviderPreset(desktopCloudConfig.provider).shortLabel
      : '';

  // Media & Analysis State
  const [activeFile, setActiveFile] = useState<File | null>(null);
  const [activeLabel, setActiveLabel] = useState('');
  const [videoReady, setVideoReady] = useState(false);
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoDims, setVideoDims] = useState({ w: 0, h: 0 });
  const [audioEnv, setAudioEnv] = useState<AudioEnvelopeData | null>(null);

  // Subtitle & Transcription State
  const [subtitleMode, setSubtitleMode] = useState<SubtitleMode>('auto');
  const [importedSubName, setImportedSubName] = useState('');
  const [cues, setCues] = useState<SubtitleCue[]>([]);
  const [transcriptEditorText, setTranscriptEditorText] = useState('');
  const [aiTranscribeConsent, setAiTranscribeConsent] = useState(false);
  const [aiTranscribeLang, setAiTranscribeLang] = useState<string>(() => locale);
  const [aiTranscribing, setAiTranscribing] = useState(false);
  const [transcribeProgressPct, setTranscribeProgressPct] = useState(0);
  const [transcribeElapsedSec, setTranscribeElapsedSec] = useState(0);
  const [transcribeEstimatedSec, setTranscribeEstimatedSec] = useState(0);
  const [transcribeStageLabel, setTranscribeStageLabel] = useState('');
  const [transcribeError, setTranscribeError] = useState('');

  // Clip Selection State
  const [clipLengthRange, setClipLengthRange] = useState(saved?.clipLengthRange || '60-90');
  const [clipLimit, setClipLimit] = useState(saved?.clipLimit || 10);
  const [focusPrompt, setFocusPrompt] = useState('');
  const [highlightOutputLang, setHighlightOutputLang] = useState('auto');
  const [compilationMode, setCompilationMode] = useState(false);
  const [videoHeatmap, setVideoHeatmap] = useState<HeatmapPoint[]>([]);
  const [clips, setClips] = useState<ClipCandidate[]>([]);
  const [aiFindingHighlights, setAiFindingHighlights] = useState(false);
  const [rewritingClipHookId, setRewritingClipHookId] = useState<string | null>(null);
  const [translatingSubtitles, setTranslatingSubtitles] = useState(false);
  const [runningAiEditCmd, setRunningAiEditCmd] = useState(false);

  // Styling & Framing State
  const [captionSettings, setCaptionSettings] = useState<CaptionSettings>(
    saved?.captionSettings ? { ...DEFAULT_CAPTION_SETTINGS, ...saved.captionSettings } : DEFAULT_CAPTION_SETTINGS
  );
  const [hookOverlay, setHookOverlay] = useState<HookOverlaySettings>(
    saved?.hookOverlay ? { ...DEFAULT_HOOK_OVERLAY_SETTINGS, ...saved.hookOverlay } : DEFAULT_HOOK_OVERLAY_SETTINGS
  );
  const [watermark, setWatermark] = useState<WatermarkSettings>(
    saved?.watermark ? { ...DEFAULT_WATERMARK_SETTINGS, ...saved.watermark } : DEFAULT_WATERMARK_SETTINGS
  );
  const [studioAspectRatio, setStudioAspectRatio] = useState<AiAspectRatio>(saved?.studioAspectRatio || '9:16');
  const [exportResolution, setExportResolution] = useState<ExportResolution>(saved?.exportResolution || '1080p');
  const [framingMode, setFramingMode] = useState<FramingMode>(saved?.framingMode || 'fit');
  const [gamingSplitConfig, setGamingSplitConfig] = useState<GamingSplitConfig>(
    saved?.gamingSplitConfig
      ? { ...DEFAULT_GAMING_SPLIT_CONFIG, ...saved.gamingSplitConfig }
      : DEFAULT_GAMING_SPLIT_CONFIG
  );
  const [manualPanX, setManualPanX] = useState(0.5);
  const [exportFormat, setExportFormat] = useState<ExportFormat>(saved?.exportFormat || 'webm');

  // Export & Gallery State
  const [activeProjectId, setActiveProjectId] = useState(() => `proj-${Date.now()}`);
  const [exporting, setExporting] = useState(false);
  const [exportProgressPct, setExportProgressPct] = useState(0);
  const [exportProgressLabel, setExportProgressLabel] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [latestDownloads, setLatestDownloads] = useState<
    Array<{ url: string; filename: string; rangeText: string; ext: string }>
  >([]);
  const [latestExportRecords, setLatestExportRecords] = useState<ExportedClipRecord[]>([]);
  const [exportedRecords, setExportedRecords] = useState<ExportedClipRecord[]>([]);

  // Multi-platform Video Link State
  const [ytPreview, setYtPreview] = useState<YoutubePreviewInfo | null>(null);
  const [ytStatusMsg, setYtStatusMsg] = useState('');
  const [ytStatusTone, setYtStatusTone] = useState<'idle' | 'ok' | 'error'>('idle');
  const [ytImporting, setYtImporting] = useState(false);
  const [linkImportProgress, setLinkImportProgress] = useState<LinkImportProgressState>({
    active: false,
    pct: 0,
    stage: '',
  });
  const [linkEngineState, setLinkEngineState] = useState<{
    checked: boolean;
    ready: boolean;
    serverless: boolean;
    installing: boolean;
  }>({ checked: false, ready: false, serverless: false, installing: false });
  const [youtubeCookiesStatus, setYoutubeCookiesStatus] = useState<YoutubeCookiesStatus>({
    configured: false,
    lineCount: 0,
  });

  // Batch Processing Queue State
  const [batchQueue, setBatchQueue] = useState<BatchQueueItem[]>([]);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchGoal, setBatchGoal] = useState<'auto-export' | 'analyze-only'>('auto-export');
  const [batchBannerText, setBatchBannerText] = useState('');
  const [batchGlobalPct, setBatchGlobalPct] = useState(0);

  // Firebase Auth & Firestore Connection Status (dedicated to App Updates)
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [firestoreStatus, setFirestoreStatus] = useState<{
    reachable: boolean;
    offline: boolean;
    message: string;
  }>({ reachable: false, offline: false, message: 'Memeriksa koneksi Firestore…' });

  // Test Firestore connection on startup & listen to Firebase Auth state
  useEffect(() => {
    testFirestoreConnection().then(setFirestoreStatus);
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setFbUser(user);
      setAuthReady(true);
      if (user && !user.emailVerified) {
        setAuthError('Email akun Google belum terverifikasi untuk akses Firestore.');
      } else {
        setAuthError('');
      }
    });

    const unsubReleases = subscribePublishedReleases((list) => {
      const latest = list[0];
      if (latest && compareVersions(latest.version, CLIENT_APP_VERSION) > 0) {
        setAvailableUpdateVer(latest.version);
      } else {
        setAvailableUpdateVer(null);
      }
    });

    const savedRepo = (() => {
      try {
        return localStorage.getItem('autoclipper.update.githubRepo') || '';
      } catch {
        return '';
      }
    })().trim();
    const autoRepo =
      String(
        import.meta.env.VITE_AUTO_GITHUB_REPO || import.meta.env.VITE_DESKTOP_GITHUB_REPO || ''
      ).trim() || savedRepo;

    fetch('/api/app/check-update', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        clientVersion: CLIENT_APP_VERSION,
        githubRepo: autoRepo || undefined,
      }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { updateAvailable?: boolean; latestVersion?: string } | null) => {
        if (data?.updateAvailable && data.latestVersion) {
          setAvailableUpdateVer((prev) =>
            prev && compareVersions(prev, data.latestVersion!) >= 0 ? prev : data.latestVersion!
          );
        }
      })
      .catch(() => {});

    return () => {
      unsubAuth();
      unsubReleases();
    };
  }, []);

  // Desktop (.exe) must never stay on web-only Download App view
  useEffect(() => {
    if (isRunningDesktop && view === 'download') {
      setView('home');
    }
  }, [isRunningDesktop, view]);

  // Persist Studio Preferences locally
  useEffect(() => {
    try {
      const safeWatermark: WatermarkSettings =
        watermark.imageDataUrl && watermark.imageDataUrl.length > 260_000
          ? { ...watermark, imageDataUrl: '' }
          : watermark;
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          captionSettings,
          clipLengthRange,
          clipLimit,
          studioAspectRatio,
          framingMode,
          exportFormat,
          exportResolution,
          gamingSplitConfig,
          hookOverlay,
          watermark: safeWatermark,
        })
      );
    } catch {}
  }, [
    captionSettings,
    clipLengthRange,
    clipLimit,
    studioAspectRatio,
    framingMode,
    exportFormat,
    exportResolution,
    gamingSplitConfig,
    hookOverlay,
    watermark,
  ]);

  // Hydrate persisted exported videos from IndexedDB on startup
  useEffect(() => {
    let cancelled = false;
    loadAllExportRecordsFromDb()
      .then((loaded) => {
        if (cancelled || !loaded.length) return;
        setExportedRecords((prev) => {
          if (!prev.length) return loaded;
          const seen = new Set(prev.map((r) => r.id));
          return [...prev, ...loaded.filter((r) => !seen.has(r.id))];
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep Windows desktop awake during active clip/batch exports
  useEffect(() => {
    window.paijoDesktop?.setRenderActive?.(exporting || batchRunning);
    return () => {
      window.paijoDesktop?.setRenderActive?.(false);
    };
  }, [exporting, batchRunning]);

  const handleChangeCaptionSettings = useCallback((patch: Partial<CaptionSettings>) => {
    setCaptionSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleChangeHookOverlay = useCallback((patch: Partial<HookOverlaySettings>) => {
    setHookOverlay((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleChangeWatermark = useCallback((patch: Partial<WatermarkSettings>) => {
    setWatermark((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleRegisterExport = useCallback((rec: ExportedClipRecord) => {
    setExportedRecords((prev) => [rec, ...prev]);
    void saveExportRecordToDb(rec);
  }, []);

  // Clean up object URL & timers on unmount
  useEffect(() => {
    return () => {
      window.clearInterval(transcribeTimerRef.current);
      window.clearTimeout(ytInspectTimerRef.current);
      if (objectUrlRef.current) {
        try {
          URL.revokeObjectURL(objectUrlRef.current);
        } catch {}
        objectUrlRef.current = null;
      }
    };
  }, []);

  const handleSignInGoogle = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Login Google dibatalkan.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup login diblokir browser. Izinkan popup untuk situs ini.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Gagal masuk dengan Google.');
      }
    }
  };

  const handleSignOutGoogle = async () => {
    setAuthError('');
    try {
      await signOutFirebase();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal keluar dari akun.');
    }
  };

  // Clean up object URLs and active subtitle timers/requests on unmount
  useEffect(() => {
    return () => {
      window.clearInterval(transcribeTimerRef.current);
      transcribeAbortRef.current?.abort();
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  const recomputeClips = useCallback(
    (params: {
      duration: number;
      currentCues: SubtitleCue[];
      subMode: SubtitleMode;
      env: AudioEnvelopeData | null;
      lenRange: string;
      limit: number;
    }) => {
      const { minDur, maxDur } = parseClipLengthRange(params.lenRange);
      if (params.subMode !== 'none' && params.currentCues.length > 0) {
        const found = analyzeCues(params.currentCues, {
          minDur,
          maxDur,
          limit: params.limit,
          videoDuration: params.duration,
          audioEnv: params.env,
        });
        if (found.length > 0) return found;
      }
      return buildAudioEnvelopeClips(params.duration, {
        minDur,
        maxDur,
        limit: params.limit,
        audioEnv: params.env,
      });
    },
    []
  );

  const loadVideoIntoStudio = useCallback(
    async (
      file: File,
      opts?: {
        label?: string;
        stayInHome?: boolean;
        initialCues?: SubtitleCue[];
        heatmap?: HeatmapPoint[];
      }
    ): Promise<{ ok: boolean; duration: number; env: AudioEnvelopeData | null; clips: ClipCandidate[]; error?: string }> => {
      const vid = videoRef.current;
      if (!vid) return { ok: false, duration: 0, env: null, clips: [], error: 'Elemen video belum siap.' };

      vid.pause();
      window.clearInterval(transcribeTimerRef.current);
      transcribeAbortRef.current?.abort();
      transcribeAbortRef.current = null;
      setAiTranscribing(false);
      setTranscribeProgressPct(0);
      setTranscribeElapsedSec(0);
      setTranscribeStageLabel('');
      setTranscribeError('');
      setVideoReady(false);
      setVideoHeatmap(Array.isArray(opts?.heatmap) ? opts!.heatmap : []);
      setActiveFile(file);
      const nextLabel = opts?.label || file.name;
      setActiveLabel(nextLabel);
      setActiveProjectId(`proj-${nextLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${Date.now()}`);
      setLatestDownloads([]);
      setLatestExportRecords([]);
      setExportProgressPct(0);
      setStatusMessage('Memuat metadata video…');

      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
      const nextUrl = URL.createObjectURL(file);
      objectUrlRef.current = nextUrl;

      const metaRes = await new Promise<{ ok: boolean; duration: number; w: number; h: number; error?: string }>(
        (resolve) => {
          let done = false;
          const finish = (res: { ok: boolean; duration: number; w: number; h: number; error?: string }) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            vid.removeEventListener('loadedmetadata', onLoaded);
            vid.removeEventListener('error', onError);
            resolve(res);
          };
          const onLoaded = () => {
            finish({
              ok: true,
              duration: Number.isFinite(vid.duration) ? vid.duration : 0,
              w: vid.videoWidth || 1280,
              h: vid.videoHeight || 720,
            });
          };
          const onError = () => {
            finish({
              ok: false,
              duration: 0,
              w: 0,
              h: 0,
              error: 'Browser gagal membuka format video ini. Gunakan MP4 H.264 atau WebM.',
            });
          };
          const timer = window.setTimeout(
            () => finish({ ok: false, duration: 0, w: 0, h: 0, error: 'Timeout memuat metadata video.' }),
            25000
          );
          vid.addEventListener('loadedmetadata', onLoaded, { once: true });
          vid.addEventListener('error', onError, { once: true });
          vid.src = nextUrl;
          vid.load();
        }
      );

      if (!metaRes.ok) {
        setStatusMessage(metaRes.error || 'Video gagal dibuka.');
        return { ok: false, duration: 0, env: null, clips: [], error: metaRes.error };
      }

      setVideoReady(true);
      setVideoDuration(metaRes.duration);
      setVideoDims({ w: metaRes.w, h: metaRes.h });
      if (!opts?.stayInHome) {
        setView('studio');
        setStudioTab('clips');
      }

      setStatusMessage('Menganalisis gelombang audio & jeda alami…');
      const env = await decodeVideoAudioEnvelope(file);
      setAudioEnv(env);

      const usedCues = opts?.initialCues ?? cues;
      if (opts?.initialCues) {
        setCues(usedCues);
        setTranscriptEditorText(cuesToPreviewText(usedCues));
      }

      const generatedClips = recomputeClips({
        duration: metaRes.duration,
        currentCues: usedCues,
        subMode: subtitleMode,
        env,
        lenRange: clipLengthRange,
        limit: clipLimit,
      });
      setClips(generatedClips);

      if (generatedClips.length > 0) {
        vid.currentTime = generatedClips[0].start;
        setStatusMessage(`${generatedClips.length} kandidat klip siap. Tekan Putar untuk pratinjau atau langsung ekspor.`);
      } else {
        setStatusMessage('Video dimuat. Sesuaikan durasi klip jika belum ada potongan yang cocok.');
      }

      return { ok: true, duration: metaRes.duration, env, clips: generatedClips };
    },
    [cues, subtitleMode, clipLengthRange, clipLimit, recomputeClips]
  );

  const handleEnqueueFiles = (fileList: FileList | File[], opts?: { enqueueOnly?: boolean }) => {
    const valid = Array.from(fileList).filter(isSupportedVideoFile);
    if (!valid.length) {
      setStatusMessage('Pilih minimal satu file video yang didukung (MP4, WebM, MOV, MKV).');
      return;
    }

    const hadQueue = batchQueue.length > 0;
    const added: BatchQueueItem[] = [];
    for (const f of valid) {
      const dup = batchQueue.find(
        (it) => it.name === f.name && it.size === f.size && it.status !== 'done'
      );
      if (dup) continue;
      added.push({
        id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file: f,
        name: f.name,
        size: f.size,
        status: 'queued',
        statusText: 'Menunggu antrean',
        progress: 0,
        clipsCount: 0,
        exportedCount: 0,
      });
    }

    if (!added.length) return;
    setBatchQueue((prev) => [...prev, ...added]);

    if (!opts?.enqueueOnly && added.length === 1 && !hadQueue && !batchRunning) {
      loadVideoIntoStudio(added[0].file);
    }
  };

  const handlePickSubtitleFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = retimeCues(cleanCues(parseSubs(text)), audioEnv);
      if (!parsed.length) {
        setStatusMessage('File subtitle tidak berisi baris timecode yang terbaca.');
        return;
      }
      setImportedSubName(file.name);
      setCues(parsed);
      setTranscriptEditorText(cuesToPreviewText(parsed));
      if (subtitleMode === 'none') setSubtitleMode('external');

      if (videoReady && videoDuration > 0) {
        const nextClips = recomputeClips({
          duration: videoDuration,
          currentCues: parsed,
          subMode: 'external',
          env: audioEnv,
          lenRange: clipLengthRange,
          limit: clipLimit,
        });
        setClips(nextClips);
        setStatusMessage(`Subtitle ${file.name} (${parsed.length} baris) diterapkan · ${nextClips.length} klip siap.`);
      } else {
        setStatusMessage(`Subtitle ${file.name} (${parsed.length} baris) siap dipakai.`);
      }
    } catch (err) {
      setStatusMessage(`Gagal membaca file subtitle: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleCancelAiTranscribe = () => {
    window.clearInterval(transcribeTimerRef.current);
    transcribeTimerRef.current = 0;
    if (transcribeAbortRef.current) {
      transcribeAbortRef.current.abort();
      transcribeAbortRef.current = null;
    }
    setAiTranscribing(false);
    setTranscribeProgressPct(0);
    setTranscribeElapsedSec(0);
    setTranscribeStageLabel('');
    setTranscribeError('');
    setStatusMessage('Pembuatan subtitle dibatalkan. Klik Buat Subtitle Otomatis / Buat Ulang kapan saja.');
  };

  const handleRunAiTranscribe = async () => {
    if (!activeFile || !aiTranscribeConsent || aiTranscribing) return;

    window.clearInterval(transcribeTimerRef.current);
    transcribeAbortRef.current?.abort();

    const ctrl = new AbortController();
    transcribeAbortRef.current = ctrl;

    const est = Math.max(8, Math.round((videoDuration || 60) * 0.16));
    setTranscribeError('');
    setTranscribeElapsedSec(0);
    setTranscribeEstimatedSec(est);
    setTranscribeProgressPct(8);
    setTranscribeStageLabel('Mengekstrak audio lokal…');
    setAiTranscribing(true);
    setStatusMessage('Mengekstrak audio 16kHz untuk transkripsi AI…');

    let elapsed = 0;
    let phase: 'extract' | 'upload' = 'extract';
    transcribeTimerRef.current = window.setInterval(() => {
      elapsed += 1;
      setTranscribeElapsedSec(elapsed);
      setTranscribeProgressPct((prev) => {
        const cap = phase === 'extract' ? 34 : 94;
        if (prev >= cap) return prev;
        const step = phase === 'extract' ? 4 : Math.max(1.2, (cap - prev) / Math.max(3, est - elapsed));
        return Math.min(cap, prev + step);
      });
    }, 1000);

    try {
      const { chunks } = await extractWavChunksForTranscription(activeFile, ctrl.signal, 60);
      if (ctrl.signal.aborted) {
        throw new DOMException('Pembuatan subtitle dibatalkan.', 'AbortError');
      }

      phase = 'upload';
      const combinedCues: SubtitleCue[] = [];
      for (let i = 0; i < chunks.length; i++) {
        if (ctrl.signal.aborted) {
          throw new DOMException('Pembuatan subtitle dibatalkan.', 'AbortError');
        }
        const chunk = chunks[i];
        const partProgress = 36 + Math.round((i / Math.max(1, chunks.length)) * 56);
        setTranscribeProgressPct((prev) => Math.max(prev, partProgress));
        const sttModeLabel =
          isRunningDesktop && !hasActiveUserApiKey
            ? 'Whisper Lokal'
            : activeApiProviderLabel
              ? `AI (${activeApiProviderLabel})`
              : 'AI';
        setTranscribeStageLabel(
          chunks.length > 1
            ? `Mentranskrip bagian ${i + 1}/${chunks.length} (${sttModeLabel})…`
            : `Mentranskrip ucapan (${sttModeLabel})…`
        );
        setStatusMessage(
          chunks.length > 1
            ? `Memproses bagian audio ${i + 1} dari ${chunks.length} via ${sttModeLabel}…`
            : `Memproses transkrip audio via ${sttModeLabel}…`
        );

        const res = await fetch('/api/transcribe', {
          method: 'POST',
          headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            audioBase64: chunk.base64,
            mimeType: chunk.mimeType,
            language: aiTranscribeLang,
            durationSec: chunk.durationSec,
            consentConfirmed: true,
            clientMode: isRunningDesktop ? 'desktop' : 'web',
          }),
          signal: ctrl.signal,
        });

        const rawText = await res.text();
        let data: { cues?: SubtitleCue[]; error?: string } = {};
        try {
          data = JSON.parse(rawText);
        } catch {
          throw new Error(
            res.ok
              ? 'Respons server tidak valid saat membaca hasil subtitle.'
              : `Server mengembalikan error (${res.status}). Silakan coba buat ulang.`
          );
        }
        if (!res.ok) throw new Error(data.error || 'Transkripsi AI gagal.');

        for (const cue of data.cues || []) {
          combinedCues.push({
            start: Math.max(0, Number(cue.start) || 0) + chunk.offsetSec,
            end: Math.max(0.2, Number(cue.end) || 0) + chunk.offsetSec,
            text: String(cue.text || '').trim(),
          });
        }
      }

      const cleaned = retimeCues(cleanCues(combinedCues), audioEnv);
      if (!cleaned.length) {
        throw new Error('Tidak ada ucapan yang terdeteksi dari audio. Coba ulangi atau unggah .srt/.vtt.');
      }

      setTranscribeProgressPct(100);
      setTranscribeError('');
      setImportedSubName('Transkripsi AI (Gemini)');
      setCues(cleaned);
      setTranscriptEditorText(cuesToPreviewText(cleaned));
      const nextClips = recomputeClips({
        duration: videoDuration,
        currentCues: cleaned,
        subMode: 'auto',
        env: audioEnv,
        lenRange: clipLengthRange,
        limit: clipLimit,
      });
      setClips(nextClips);
      setStatusMessage(`Transkripsi AI selesai (${cleaned.length} baris) · ${nextClips.length} klip ditemukan.`);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted) {
        setTranscribeError('');
        setStatusMessage('Pembuatan subtitle dibatalkan.');
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        setTranscribeError(msg);
        setStatusMessage(msg);
      }
    } finally {
      window.clearInterval(transcribeTimerRef.current);
      transcribeTimerRef.current = 0;
      if (transcribeAbortRef.current === ctrl) {
        transcribeAbortRef.current = null;
      }
      setAiTranscribing(false);
    }
  };

  const refreshLinkEngineStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/links/engine/status');
      if (!res.ok) return;
      const data = (await res.json()) as { ready?: boolean; serverless?: boolean };
      setLinkEngineState((prev) => ({
        ...prev,
        checked: true,
        ready: Boolean(data.ready),
        serverless: Boolean(data.serverless),
      }));
    } catch {
      // ignore background status check errors
    }
  }, []);

  const refreshYoutubeCookiesStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/links/cookies');
      if (!res.ok) return;
      const data = (await res.json()) as YoutubeCookiesStatus;
      setYoutubeCookiesStatus({
        configured: Boolean(data.configured),
        lineCount: Number(data.lineCount) || 0,
        updatedAt: data.updatedAt,
      });
    } catch {
      // ignore background cookies check errors
    }
  }, []);

  useEffect(() => {
    refreshLinkEngineStatus();
    refreshYoutubeCookiesStatus();
  }, [refreshLinkEngineStatus, refreshYoutubeCookiesStatus]);

  const handleSaveYoutubeCookies = async (cookiesText: string) => {
    const res = await fetch('/api/links/cookies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cookiesText }),
    });
    const data = await readApiJson<{
      configured?: boolean;
      lineCount?: number;
      updatedAt?: number;
    }>(res, 'Gagal menyimpan cookies YouTube.');
    setYoutubeCookiesStatus({
      configured: Boolean(data.configured),
      lineCount: Number(data.lineCount) || 0,
      updatedAt: data.updatedAt,
    });
    setYtStatusMsg(
      `Cookies YouTube aktif (${Number(data.lineCount) || 0} baris) untuk unduhan yt-dlp.`
    );
    setYtStatusTone('ok');
  };

  const handleClearYoutubeCookies = async () => {
    const res = await fetch('/api/links/cookies', { method: 'DELETE' });
    const data = await readApiJson<{
      configured?: boolean;
      lineCount?: number;
      updatedAt?: number;
    }>(res, 'Gagal menghapus cookies YouTube.');
    setYoutubeCookiesStatus({
      configured: Boolean(data.configured),
      lineCount: Number(data.lineCount) || 0,
      updatedAt: data.updatedAt,
    });
    setYtStatusMsg('Cookies YouTube dihapus.');
    setYtStatusTone('idle');
  };

  const handleInstallLinkEngine = async () => {
    setLinkEngineState((prev) => ({ ...prev, installing: true }));
    setYtStatusMsg('Memasang Engine Link (yt-dlp) untuk TikTok, Instagram, YouTube & platform lain…');
    setYtStatusTone('idle');
    try {
      const res = await fetch('/api/links/engine/install', { method: 'POST' });
      const data = await readApiJson<{
        ready?: boolean;
        serverless?: boolean;
        download?: { error?: string };
      }>(res, 'Gagal memasang Engine Link.');
      setLinkEngineState({
        checked: true,
        ready: Boolean(data.ready),
        serverless: Boolean(data.serverless),
        installing: false,
      });
      if (data.ready) {
        setYtStatusMsg('Engine Link (yt-dlp) siap digunakan untuk YouTube, TikTok, Instagram, Facebook, X & lainnya.');
        setYtStatusTone('ok');
      } else {
        setYtStatusMsg(
          data.download?.error || 'Serverless web tidak mendukung pemasangan yt-dlp permanen.'
        );
        setYtStatusTone('error');
      }
    } catch (err) {
      setLinkEngineState((prev) => ({ ...prev, installing: false }));
      setYtStatusMsg(err instanceof Error ? err.message : String(err));
      setYtStatusTone('error');
    }
  };

  const handleInspectYoutube = (rawUrl: string) => {
    window.clearTimeout(ytInspectTimerRef.current);
    const urls = extractMultipleVideoUrls(rawUrl);
    if (!urls.length) {
      lastInspectKeyRef.current = '';
      setYtPreview(null);
      if (rawUrl.trim().length > 8) {
        setYtStatusMsg(
          'Pastikan link diawali https:// atau http:// (YouTube, TikTok, Instagram Reels, Facebook, X, Vimeo, atau URL .mp4).'
        );
        setYtStatusTone('error');
      } else {
        setYtStatusMsg('');
        setYtStatusTone('idle');
      }
      return;
    }

    if (urls.length > 1) {
      lastInspectKeyRef.current = `batch:${urls.length}`;
      const platforms = Array.from(
        new Set(urls.map((u) => detectVideoPlatform(u).platformLabel))
      );
      setYtPreview({
        id: `batch-${urls.length}`,
        url: urls[0],
        platform: 'other',
        platformLabel: `${urls.length} Link Batch`,
        title: `${urls.length} link video siap diimpor ke Antrean Batch`,
        channel: platforms.join(' · '),
        thumbnail: '',
        duration: 0,
        canDownloadDirect: true,
        state: 'ready',
      });
      setYtStatusMsg(
        `${urls.length} link video terdeteksi (${platforms.join(', ')}). Klik + Antrean Batch untuk mengunduh berurutan.`
      );
      setYtStatusTone('ok');
      return;
    }

    const singleUrl = urls[0];
    const parsed = detectVideoPlatform(singleUrl);
    const inspectKey = parsed.canonicalUrl || singleUrl;
    lastInspectKeyRef.current = inspectKey;

    setYtPreview({
      id: parsed.idHint || parsed.platform,
      url: singleUrl,
      canonicalUrl: parsed.canonicalUrl,
      platform: parsed.platform,
      platformLabel: parsed.platformLabel,
      title: `Memeriksa link ${parsed.platformLabel}…`,
      channel: parsed.platformLabel,
      thumbnail:
        parsed.platform === 'youtube' && parsed.idHint
          ? `https://i.ytimg.com/vi/${parsed.idHint}/hqdefault.jpg`
          : '',
      duration: 0,
      aspectRatioHint: parsed.suggestedAspect,
      directMedia: parsed.isDirectMedia,
      canDownloadDirect: false,
      state: 'loading',
    });
    setYtStatusMsg(`Memeriksa metadata ${parsed.platformLabel}…`);
    setYtStatusTone('idle');

    ytInspectTimerRef.current = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/links/info', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: inspectKey }),
        });
        const data = await readApiJson<{
          id: string;
          url: string;
          canonicalUrl?: string;
          platform?: YoutubePreviewInfo['platform'];
          platformLabel?: string;
          title: string;
          channel: string;
          thumbnail: string;
          duration: number;
          width?: number;
          height?: number;
          aspectRatioHint?: AiAspectRatio;
          subtitlesAvailable?: boolean;
          directMedia?: boolean;
          ytDlpReady?: boolean;
          canDownloadDirect: boolean;
          heatmap?: HeatmapPoint[];
        }>(res, `Gagal memeriksa link ${parsed.platformLabel}.`);

        if (lastInspectKeyRef.current !== inspectKey) return;

        if (typeof data.ytDlpReady === 'boolean') {
          setLinkEngineState((prev) => ({
            ...prev,
            checked: true,
            ready: Boolean(data.ytDlpReady),
          }));
        }

        const pLabel = data.platformLabel || parsed.platformLabel;
        const parsedHeatmap = Array.isArray(data.heatmap) ? data.heatmap : [];
        setVideoHeatmap(parsedHeatmap);
        setYtPreview({
          id: data.id,
          url: singleUrl,
          canonicalUrl: data.canonicalUrl || inspectKey,
          platform: data.platform || parsed.platform,
          platformLabel: pLabel,
          title: data.title,
          channel: data.channel,
          thumbnail: data.thumbnail,
          duration: Number(data.duration) || 0,
          width: data.width,
          height: data.height,
          aspectRatioHint: data.aspectRatioHint || parsed.suggestedAspect,
          subtitlesAvailable: Boolean(data.subtitlesAvailable),
          directMedia: Boolean(data.directMedia),
          ytDlpReady: Boolean(data.ytDlpReady),
          canDownloadDirect: Boolean(data.canDownloadDirect),
          heatmap: parsedHeatmap,
          state: 'ready',
        });

        if (data.canDownloadDirect) {
          setYtStatusMsg(
            `${pLabel} siap diunduh${data.subtitlesAvailable ? ' (subtitle otomatis tersedia)' : ''}. Klik Import ke Studio atau + Antrean Batch.`
          );
          setYtStatusTone('ok');
        } else if (linkEngineState.serverless) {
          setYtStatusMsg(
            `Metadata ${pLabel} terbaca. Unduhan link multi-platform membutuhkan aplikasi Desktop atau server Node lokal.`
          );
          setYtStatusTone('idle');
        } else {
          setYtStatusMsg(
            `Metadata ${pLabel} terbaca. Engine Link (yt-dlp) akan dipasang otomatis saat Anda klik Import.`
          );
          setYtStatusTone('idle');
        }
      } catch (err) {
        if (lastInspectKeyRef.current !== inspectKey) return;
        setYtPreview((prev) => (prev ? { ...prev, state: 'error' } : null));
        setYtStatusMsg(err instanceof Error ? err.message : String(err));
        setYtStatusTone('error');
      }
    }, 320);
  };

  const handleCancelLinkImport = () => {
    linkImportCancelRef.current = true;
    const jobId = activeLinkJobIdRef.current;
    if (jobId) {
      fetch(`/api/links/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' }).catch(() => {});
    }
    activeLinkJobIdRef.current = null;
    setYtImporting(false);
    setLinkImportProgress({ active: false, pct: 0, stage: '' });
    setYtStatusMsg('Impor link video dibatalkan.');
    setYtStatusTone('idle');
  };

  const handleImportYoutube = async (
    rawUrl: string,
    quality: string,
    mode: 'studio' | 'batch' = 'studio'
  ) => {
    const urls = extractMultipleVideoUrls(rawUrl);
    if (!urls.length) {
      setYtStatusMsg(
        'Link video tidak valid. Tempel link YouTube, TikTok, Instagram Reels, Facebook, X, Vimeo, atau URL .mp4.'
      );
      setYtStatusTone('error');
      return;
    }

    linkImportCancelRef.current = false;
    setYtImporting(true);
    setYtStatusTone('idle');

    const effectiveMode: 'studio' | 'batch' = urls.length > 1 ? 'batch' : mode;
    let addedCount = 0;

    try {
      for (let i = 0; i < urls.length; i++) {
        if (linkImportCancelRef.current) break;

        const targetUrl = urls[i];
        const parsed = detectVideoPlatform(targetUrl);
        const prefix = urls.length > 1 ? `[${i + 1}/${urls.length}] ` : '';

        setYtStatusMsg(`${prefix}Menyiapkan unduhan ${parsed.platformLabel}…`);
        setLinkImportProgress({
          active: true,
          pct: 4,
          stage: `${prefix}Menyiapkan ${parsed.platformLabel}…`,
        });

        const startRes = await fetch('/api/links/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: parsed.canonicalUrl || targetUrl,
            quality,
            fetchSubtitles: subtitleMode !== 'none',
          }),
        });
        let job = await readApiJson<{
          jobId: string;
          status: string;
          progressPct: number;
          stageLabel: string;
          speedText?: string;
          etaText?: string;
          error?: string;
          result?: {
            fileUrl: string;
            filename: string;
            title: string;
            platformLabel: string;
            subtitleText?: string;
            subtitleLabel?: string;
            heatmap?: HeatmapPoint[];
          };
        }>(startRes, `Gagal memulai unduhan ${parsed.platformLabel}.`);

        activeLinkJobIdRef.current = job.jobId;

        while (
          !linkImportCancelRef.current &&
          (job.status === 'queued' ||
            job.status === 'installing_engine' ||
            job.status === 'fetching_info' ||
            job.status === 'downloading' ||
            job.status === 'processing')
        ) {
          setLinkImportProgress({
            active: true,
            pct: Number(job.progressPct) || 5,
            stage: `${prefix}${job.stageLabel || 'Mengunduh video…'}`,
            speedText: job.speedText,
            etaText: job.etaText,
            jobId: job.jobId,
          });
          setYtStatusMsg(`${prefix}${job.stageLabel || 'Mengunduh video…'}`);

          await new Promise((r) => setTimeout(r, 450));
          if (linkImportCancelRef.current) break;

          const pollRes = await fetch(`/api/links/jobs/${encodeURIComponent(job.jobId)}`);
          if (!pollRes.ok) {
            throw new Error('Status unduhan tidak ditemukan.');
          }
          job = await pollRes.json();
        }

        activeLinkJobIdRef.current = null;
        if (linkImportCancelRef.current || job.status === 'cancelled') {
          break;
        }
        if (job.status === 'error' || !job.result?.fileUrl) {
          throw new Error(job.error || `Gagal mengunduh video ${parsed.platformLabel}.`);
        }

        setLinkImportProgress({
          active: true,
          pct: 96,
          stage: `${prefix}Memuat file ke sesi lokal…`,
        });

        const fileRes = await fetch(job.result.fileUrl);
        if (!fileRes.ok) throw new Error('Gagal membaca file hasil unduhan.');
        const blob = await fileRes.blob();
        const videoFile = new File(
          [blob],
          job.result.filename || `${parsed.platform}-video.mp4`,
          { type: blob.type || 'video/mp4' }
        );

        const parsedSubs =
          job.result.subtitleText && subtitleMode !== 'none'
            ? cleanCues(parseSubs(job.result.subtitleText))
            : [];

        addedCount += 1;

        if (effectiveMode === 'batch') {
          handleEnqueueFiles([videoFile], { enqueueOnly: true });
          setYtStatusMsg(
            `${job.result.platformLabel} ditambahkan ke Antrean Batch (${addedCount}/${urls.length}).`
          );
          setYtStatusTone('ok');
        } else {
          if (parsedSubs.length > 0) {
            setImportedSubName(job.result.subtitleLabel || `${job.result.platformLabel} Sub`);
            setCues(parsedSubs);
            setTranscriptEditorText(cuesToPreviewText(parsedSubs));
          }
          setYtStatusMsg(
            `${job.result.platformLabel} dimuat ke Studio${
              parsedSubs.length > 0 ? ` (${parsedSubs.length} baris subtitle)` : ''
            }!`
          );
          setYtStatusTone('ok');
          refreshLinkEngineStatus();
          await loadVideoIntoStudio(videoFile, {
            label: job.result.title || videoFile.name,
            initialCues: parsedSubs.length > 0 ? parsedSubs : undefined,
            heatmap: Array.isArray(job.result.heatmap) ? job.result.heatmap : videoHeatmap,
          });
        }
      }

      if (effectiveMode === 'batch' && addedCount > 0 && !linkImportCancelRef.current) {
        refreshLinkEngineStatus();
        setYtStatusMsg(
          `${addedCount} video dari link berhasil masuk ke Antrean Batch. Klik Proses Berurutan di bawah.`
        );
        setYtStatusTone('ok');
      }
    } catch (err) {
      if (!linkImportCancelRef.current) {
        setYtStatusMsg(err instanceof Error ? err.message : String(err));
        setYtStatusTone('error');
      }
    } finally {
      activeLinkJobIdRef.current = null;
      setYtImporting(false);
      setLinkImportProgress({ active: false, pct: 0, stage: '' });
    }
  };

  const handleFindAiHighlights = async () => {
    if (!videoReady || cues.length < 3 || aiFindingHighlights) return;
    const { minDur, maxDur } = parseClipLengthRange(clipLengthRange);
    setAiFindingHighlights(true);
    setStatusMessage(
      compilationMode
        ? 'Merangkai beberapa momen puncak menjadi 1 klip kompilasi AI…'
        : 'Menganalisis momen viral, skor Hook/Flow/Value & heatmap dengan AI…'
    );
    try {
      const audioSignals = buildAudioBurstSignals(cues, audioEnv);
      const res = await fetch('/api/clips/highlights', {
        method: 'POST',
        headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          cues,
          minDur,
          maxDur,
          limit: clipLimit,
          uiLocale: locale,
          outputLanguage: highlightOutputLang,
          clientMode: isRunningDesktop ? 'desktop' : 'web',
          focusPrompt: focusPrompt.trim() || undefined,
          compilationMode,
          heatmap: videoHeatmap.length > 0 ? videoHeatmap : undefined,
          audioSignals: audioSignals.length > 0 ? audioSignals : undefined,
        }),
      });
      const data = await readApiJson<{ clips?: unknown[] }>(
        res,
        'Deteksi momen viral AI gagal.'
      );
      const rawClips = Array.isArray(data.clips) ? data.clips : [];
      if (!rawClips.length) {
        setStatusMessage('AI tidak menemukan segmen viral baru di transkrip ini. Coba ubah rentang durasi.');
        return;
      }

      const maxVideoDur = videoDuration > 0 ? videoDuration : Infinity;
      const mapped: ClipCandidate[] = [];
      for (let i = 0; i < rawClips.length; i++) {
        const item = rawClips[i] as {
          startCueIndex: number;
          endCueIndex: number;
          title: string;
          hook: string;
          score: number;
          hookScore?: number;
          flowScore?: number;
          valueScore?: number;
          heatScore?: number;
          peakSec?: number;
          reason: string;
          isCompilation?: boolean;
          segments?: Array<{
            s?: number;
            e?: number;
            note?: string;
            startCueIndex?: number;
            endCueIndex?: number;
          }>;
        };

        if (item.isCompilation && Array.isArray(item.segments) && item.segments.length > 0) {
          const resolvedSegs: ClipSegment[] = [];
          const quotes: string[] = [];
          for (const rawSeg of item.segments) {
            if (typeof rawSeg.s === 'number' && typeof rawSeg.e === 'number') {
              const s = Math.max(0, Math.min(maxVideoDur, rawSeg.s));
              const e = Math.max(s, Math.min(maxVideoDur, rawSeg.e));
              if (e - s >= 2.5) {
                resolvedSegs.push({
                  s: Math.round(s * 100) / 100,
                  e: Math.round(e * 100) / 100,
                  note: rawSeg.note,
                });
                const overlappingText = cues
                  .filter((c) => c.end > s && c.start < e)
                  .map((c) => c.text)
                  .join(' ');
                if (overlappingText) quotes.push(overlappingText);
                else if (rawSeg.note) quotes.push(rawSeg.note);
              }
              continue;
            }
            if (typeof rawSeg.startCueIndex === 'number' && typeof rawSeg.endCueIndex === 'number') {
              const sc = cues[rawSeg.startCueIndex];
              const ec = cues[rawSeg.endCueIndex];
              if (!sc || !ec) continue;
              const leadGap = findGap(audioEnv, Math.max(0, sc.start - 0.5), sc.start);
              const tailGap = findGap(audioEnv, ec.end, ec.end + 0.5);
              const s = Math.max(
                0,
                leadGap ? Math.max(leadGap.a + 0.04, leadGap.b - 0.12) : sc.start - 0.12
              );
              const e = Math.min(
                maxVideoDur,
                tailGap ? Math.min(tailGap.b - 0.04, tailGap.a + 0.28) : ec.end + 0.28
              );
              if (e - s >= 2.5) {
                resolvedSegs.push({
                  s: Math.round(s * 100) / 100,
                  e: Math.round(e * 100) / 100,
                  note: rawSeg.note,
                });
                quotes.push(
                  cues
                    .slice(rawSeg.startCueIndex, rawSeg.endCueIndex + 1)
                    .map((c) => c.text)
                    .join(' ')
                );
              }
            }
          }
          const totalCompDur = resolvedSegs.reduce((acc, sg) => acc + Math.max(0, sg.e - sg.s), 0);
          if (!resolvedSegs.length || totalCompDur < 5) continue;
          const compStart = resolvedSegs[0].s;
          const compEnd = resolvedSegs[resolvedSegs.length - 1].e;
          mapped.push({
            id: `ai-comp-${i + 1}-${Math.round(compStart * 10)}`,
            start: compStart,
            end: compEnd,
            title: item.title,
            hook: item.hook,
            reasons: [item.reason],
            quote: quotes.join(' / ').slice(0, 220),
            score: item.score,
            hookScore: item.hookScore,
            flowScore: item.flowScore,
            valueScore: item.valueScore,
            heatScore: item.heatScore,
            peakSec: typeof item.peakSec === 'number' ? item.peakSec : compStart + 5,
            isCompilation: true,
            segments: resolvedSegs,
            aiScored: true,
            selected: true,
          });
          continue;
        }

        const sc = cues[item.startCueIndex];
        const ec = cues[item.endCueIndex];
        if (!sc || !ec) continue;

        const leadGap = findGap(audioEnv, Math.max(0, sc.start - 0.6), sc.start);
        const tailGap = findGap(audioEnv, ec.end, ec.end + 0.7);
        const start = Math.max(
          0,
          leadGap ? Math.max(leadGap.a + 0.04, leadGap.b - 0.12) : sc.start - 0.12
        );
        const end = Math.min(
          maxVideoDur,
          tailGap ? Math.min(tailGap.b - 0.04, tailGap.a + 0.28) : ec.end + 0.28
        );
        if (end - start < 5) continue;

        const quote = cues
          .slice(item.startCueIndex, item.endCueIndex + 1)
          .map((c) => c.text)
          .join(' ')
          .slice(0, 180);

        mapped.push({
          id: `ai-clip-${i + 1}-${Math.round(start * 10)}`,
          start: Math.round(start * 100) / 100,
          end: Math.round(end * 100) / 100,
          title: item.title,
          hook: item.hook,
          reasons: [item.reason],
          quote,
          score: item.score,
          hookScore: item.hookScore,
          flowScore: item.flowScore,
          valueScore: item.valueScore,
          heatScore: item.heatScore,
          peakSec: typeof item.peakSec === 'number' ? item.peakSec : Math.round(((start + end) / 2) * 100) / 100,
          aiScored: true,
          selected: true,
        });
      }

      if (mapped.length) {
        mapped.sort((a, b) => a.start - b.start);
        setClips(mapped);
        setStatusMessage(
          compilationMode
            ? `1 klip kompilasi (${mapped[0].segments?.length || 1} segmen) siap diputar & diekspor.`
            : `${mapped.length} momen viral terbaik ditemukan & diselaraskan dengan jeda napas.`
        );
      } else {
        setStatusMessage('Hasil momen viral AI terlalu pendek; daftar klip sebelumnya tetap dipertahankan.');
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setAiFindingHighlights(false);
    }
  };

  const handleRewriteClipHook = async (clipId: string) => {
    const target = clips.find((c) => c.id === clipId);
    if (!target || rewritingClipHookId) return;
    setRewritingClipHookId(clipId);
    const nextVar = (hookVariationRef.current[clipId] ?? -1) + 1;
    hookVariationRef.current[clipId] = nextVar;

    const overlappingText = cues
      .filter((c) => c.end > target.start && c.start < target.end)
      .map((c) => c.text)
      .join(' ')
      .trim();
    const transcriptText = overlappingText || target.quote || target.hook || target.title;

    setStatusMessage('Menulis ulang judul & hook pembuka dengan AI…');
    try {
      const res = await fetch('/api/clips/rewrite-hook', {
        method: 'POST',
        headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          transcriptText,
          currentTitle: target.title,
          focusPrompt: focusPrompt.trim() || undefined,
          uiLocale: locale,
          clientMode: isRunningDesktop ? 'desktop' : 'web',
          variationIndex: nextVar,
        }),
      });
      const data = await readApiJson<{ title?: string; hook?: string }>(
        res,
        'Gagal menulis ulang judul hook AI.'
      );
      if (data.title) {
        setClips((prev) =>
          prev.map((c) =>
            c.id === clipId
              ? {
                  ...c,
                  title: data.title!,
                  hook: data.hook || c.hook,
                }
              : c
          )
        );
        setStatusMessage(`Judul hook baru diterapkan: "${data.title}"`);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setRewritingClipHookId(null);
    }
  };

  const handleUpdateClipControls = useCallback(
    (id: string, patch: Partial<ClipCandidate>) => {
      setClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    },
    []
  );

  const handleRemoveDeadAir = useCallback(
    (id: string): boolean => {
      const target = clips.find((c) => c.id === id);
      if (!target) return false;
      const trimmed = buildDeadAirTrimmedSegments(target.start, target.end, audioEnv);
      if (!trimmed) {
        setStatusMessage('Tidak ada jeda hening >= 1.2 detik yang cukup panjang di klip ini.');
        return false;
      }
      setClips((prev) =>
        prev.map((c) =>
          c.id === id
            ? {
                ...c,
                segments: trimmed.segments,
              }
            : c
        )
      );
      setStatusMessage(
        `Jeda hening dipotong (${trimmed.segments.length} segmen, ~${trimmed.savedSec} dtk dihemat).`
      );
      return true;
    },
    [clips, audioEnv]
  );

  const handleTranslateSubtitles = async (targetLanguage: string, glossaryText: string) => {
    if (!cues.length) {
      throw new Error('Belum ada subtitle untuk diterjemahkan.');
    }
    setTranslatingSubtitles(true);
    setStatusMessage(`Menerjemahkan ${cues.length} baris subtitle ke ${targetLanguage}…`);
    try {
      const res = await fetch('/api/clips/translate-subtitles', {
        method: 'POST',
        headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          cues,
          targetLanguage,
          glossary: glossaryText,
          clientMode: isRunningDesktop ? 'desktop' : 'web',
        }),
      });
      const data = await readApiJson<{ cues?: SubtitleCue[] }>(
        res,
        'Gagal menerjemahkan subtitle.'
      );
      const nextCues = Array.isArray(data.cues)
        ? cleanCues(
            data.cues.map((c) => ({
              start: Number(c.start) || 0,
              end: Number(c.end) || 0,
              text: String(c.text || '').trim(),
            }))
          )
        : [];
      if (!nextCues.length) {
        throw new Error('Hasil terjemahan subtitle kosong.');
      }
      setCues(nextCues);
      setTranscriptEditorText(cuesToPreviewText(nextCues));
      setStatusMessage(`Subtitle diterjemahkan ke ${targetLanguage} (${nextCues.length} baris).`);
    } finally {
      setTranslatingSubtitles(false);
    }
  };

  const replaceSubtitleWord = (from: string, to: string): number => {
    const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(escaped, 'gi');
    let count = 0;
    const nextCues = cues.map((cue) => {
      const nextText = cue.text.replace(rx, to);
      if (nextText === cue.text) return cue;
      count += 1;
      return {
        ...cue,
        text: nextText,
      };
    });
    if (count > 0) {
      setCues(nextCues);
      setTranscriptEditorText(cuesToPreviewText(nextCues));
    }
    return count;
  };

  const handleRunAiEditCommand = async (
    commandText: string,
    activeClipId?: string
  ): Promise<string> => {
    const cleanCmd = commandText.trim();
    if (!cleanCmd) return '';
    const target =
      (activeClipId && clips.find((c) => c.id === activeClipId)) || clips[0] || null;
    if (!target) {
      return 'Pilih atau buat klip terlebih dahulu.';
    }

    const localPlan = parseLocalStudioEditCommand(cleanCmd);
    if (localPlan.handled) {
      if (localPlan.removeDeadAir) {
        const ok = handleRemoveDeadAir(target.id);
        return ok
          ? localPlan.summary
          : 'Tidak ada jeda hening >= 1.2 detik yang dapat dipangkas di klip ini.';
      }
      if (localPlan.nudge) {
        const { edge, deltaSec } = localPlan.nudge;
        setClips((prev) =>
          prev.map((c) => {
            if (c.id !== target.id) return c;
            if (edge === 'start') {
              const nextStart = Math.max(0, Math.min(c.end - 2, c.start + deltaSec));
              return { ...c, start: Math.round(nextStart * 100) / 100 };
            }
            const maxDur = videoDuration > 0 ? videoDuration : c.end + 30;
            const nextEnd = Math.min(maxDur, Math.max(c.start + 2, c.end + deltaSec));
            return { ...c, end: Math.round(nextEnd * 100) / 100 };
          })
        );
      }
      if (localPlan.clipPatch) {
        handleUpdateClipControls(target.id, localPlan.clipPatch);
      }
      if (localPlan.framingMode) {
        setFramingMode(localPlan.framingMode);
      }
      if (localPlan.hookOverlayPatch) {
        handleChangeHookOverlay(localPlan.hookOverlayPatch);
      }
      if (localPlan.watermarkPatch) {
        handleChangeWatermark(localPlan.watermarkPatch);
      }
      if (localPlan.replaceWord) {
        const changed = replaceSubtitleWord(
          localPlan.replaceWord.from,
          localPlan.replaceWord.to
        );
        const msg =
          changed > 0
            ? `${localPlan.summary} (${changed} baris diperbarui)`
            : `Kata "${localPlan.replaceWord.from}" tidak ditemukan di transkrip subtitle.`;
        setStatusMessage(msg);
        return msg;
      }
      setStatusMessage(localPlan.summary);
      return localPlan.summary;
    }

    setRunningAiEditCmd(true);
    try {
      const res = await fetch('/api/clips/ai-edit-command', {
        method: 'POST',
        headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          commandText: cleanCmd,
          activeClipTitle: target.title,
          clientMode: isRunningDesktop ? 'desktop' : 'web',
        }),
      });
      const data = await readApiJson<{
        action?: string;
        summary?: string;
        params?: Record<string, unknown>;
      }>(res, 'Perintah edit AI gagal diproses.');

      const p = data.params || {};
      const summary = String(data.summary || 'Perintah edit diterapkan.');
      switch (data.action) {
        case 'nudge': {
          const edge = p.edge === 'start' ? 'start' : 'end';
          const deltaSec = Math.max(-30, Math.min(30, Number(p.deltaSec) || 0));
          setClips((prev) =>
            prev.map((c) => {
              if (c.id !== target.id) return c;
              if (edge === 'start') {
                const nextStart = Math.max(0, Math.min(c.end - 2, c.start + deltaSec));
                return { ...c, start: Math.round(nextStart * 100) / 100 };
              }
              const maxDur = videoDuration > 0 ? videoDuration : c.end + 30;
              const nextEnd = Math.min(maxDur, Math.max(c.start + 2, c.end + deltaSec));
              return { ...c, end: Math.round(nextEnd * 100) / 100 };
            })
          );
          break;
        }
        case 'set_speed': {
          const rate = Math.max(0.75, Math.min(1.5, Number(p.playbackRate) || 1));
          handleUpdateClipControls(target.id, { playbackRate: Math.round(rate * 100) / 100 });
          break;
        }
        case 'set_gain': {
          const gain = Math.max(0.5, Math.min(2.0, Number(p.audioGain) || 1));
          handleUpdateClipControls(target.id, { audioGain: Math.round(gain * 100) / 100 });
          break;
        }
        case 'toggle_fade': {
          handleUpdateClipControls(target.id, { audioFade: Boolean(p.enabled) });
          break;
        }
        case 'toggle_hook_teaser': {
          handleUpdateClipControls(target.id, { hookTeaserEnabled: Boolean(p.enabled) });
          break;
        }
        case 'remove_dead_air': {
          const ok = handleRemoveDeadAir(target.id);
          return ok
            ? summary
            : 'Tidak ada jeda hening >= 1.2 detik yang dapat dipangkas di klip ini.';
        }
        case 'mute_words': {
          const words = Array.isArray(p.words)
            ? p.words.map((w) => String(w || '').trim()).filter(Boolean)
            : [];
          if (words.length) handleUpdateClipControls(target.id, { mutedWords: words });
          break;
        }
        case 'replace_word': {
          const from = String(p.from || '').trim();
          const to = String(p.to || '').trim();
          if (from && to) replaceSubtitleWord(from, to);
          break;
        }
        case 'set_framing': {
          const fm = String(p.framingMode || '') as FramingMode;
          if (
            [
              'fit',
              'motion',
              'manual',
              'blur_bg',
              'center_black',
              'vertical_live',
              'gaming_split',
              'dual_speaker',
            ].includes(fm)
          ) {
            setFramingMode(fm);
          }
          break;
        }
        case 'set_title': {
          const nextTitle = String(p.title || '').trim().slice(0, 80);
          if (nextTitle) handleUpdateClipControls(target.id, { title: nextTitle });
          break;
        }
        default:
          break;
      }
      setStatusMessage(summary);
      return summary;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage(msg);
      return msg;
    } finally {
      setRunningAiEditCmd(false);
    }
  };

  const handleStartExport = async () => {
    const vid = videoRef.current;
    const chosen = clips.filter((c) => c.selected);
    const mime = supportedExportMime(exportFormat);
    if (!vid || !chosen.length || !mime || exporting) return;

    const ctrl = new AbortController();
    exportAbortRef.current = ctrl;
    setExporting(true);
    setLatestDownloads([]);
    setLatestExportRecords([]);
    setExportProgressPct(0);
    setExportProgressLabel('Menyiapkan ekspor klip');

    const totalClipDur = chosen.reduce(
      (acc, c) =>
        acc +
        Math.max(0.5, totalTimelineDuration(resolveClipTimelineSegments(c, vid.duration))),
      0
    );
    let doneDur = 0;
    const projectName = activeLabel || activeFile?.name || 'Projek Paijo Clip';
    const stem = projectName
      .replace(/\.[^.]+$/, '')
      .replace(/[\\/:*?"<>|]/g, '-');

    try {
      for (let i = 0; i < chosen.length; i++) {
        if (ctrl.signal.aborted) break;
        const cut = chosen[i];
        const cutExpectedDur = Math.max(
          0.5,
          totalTimelineDuration(resolveClipTimelineSegments(cut, vid.duration))
        );
        const res = await exportSingleClip({
          videoEl: vid,
          cut,
          mime,
          aspectRatio: studioAspectRatio,
          exportResolution,
          framingMode,
          manualPanX,
          gamingCrop: cut.gamingCrop || gamingSplitConfig,
          hookOverlay,
          watermark,
          cues: subtitleMode === 'none' ? [] : cues,
          captionSettings: {
            ...captionSettings,
            showCaptions: subtitleMode !== 'none' && captionSettings.showCaptions,
          },
          audioEnv,
          signal: ctrl.signal,
          onProgress: (ratio, clockText) => {
            const pct = Math.min(
              99,
              ((doneDur + ratio * cutExpectedDur) / Math.max(0.5, totalClipDur)) * 100
            );
            setExportProgressPct(pct);
            setExportProgressLabel(`Mengekspor klip ${i + 1}/${chosen.length}`);
            setStatusMessage(`Klip ${i + 1}/${chosen.length} · ${clockText}`);
          },
        });

        doneDur += res.durationSec;
        const filename = `${stem}-clip-${String(i + 1).padStart(2, '0')}.${res.ext}`;
        const rangeText = `${formatClock(cut.start)}–${formatClock(cut.end)}`;
        const record: ExportedClipRecord = {
          id: `exp-${Date.now()}-${i}`,
          projectId: activeProjectId,
          projectName,
          url: res.url,
          filename,
          ext: res.ext,
          rangeText,
          durationSec: res.durationSec,
          sizeBytes: res.blob.size,
          label: cut.title,
          sourceLabel: projectName,
          hook: cut.hook,
          captionText: cut.quote,
          aspectRatio: studioAspectRatio,
          createdAt: Date.now(),
        };
        setLatestDownloads((prev) => [...prev, { url: res.url, filename, rangeText, ext: res.ext }]);
        setLatestExportRecords((prev) => [...prev, record]);
        setExportedRecords((prev) => [record, ...prev]);
        void saveExportRecordToDb(record, res.blob);
      }

      if (!ctrl.signal.aborted) {
        setExportProgressPct(100);
        setExportProgressLabel('Ekspor selesai · semua klip siap');
        setStatusMessage(`Selesai · ${chosen.length} klip masuk ke folder "${projectName}" & siap diunduh.`);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : String(err));
    } finally {
      exportAbortRef.current = null;
      setExporting(false);
    }
  };

  const handleStartBatch = async () => {
    if (batchRunning || exporting) return;
    const pending = batchQueue.filter(
      (it) => it.status === 'queued' || it.status === 'stopped' || it.status === 'error'
    );
    if (!pending.length) return;

    const mime = supportedExportMime(exportFormat);
    if (batchGoal === 'auto-export' && !mime) {
      setBatchBannerText('Browser belum mendukung MediaRecorder untuk ekspor otomatis.');
      return;
    }

    batchStopRef.current = false;
    setBatchRunning(true);
    setBatchGlobalPct(0);
    setBatchBannerText(`Memulai antrean batch (${pending.length} video)…`);

    const updateItem = (id: string, patch: Partial<BatchQueueItem>) => {
      setBatchQueue((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    };

    let completed = 0;
    for (let idx = 0; idx < pending.length; idx++) {
      if (batchStopRef.current) break;
      const item = pending[idx];
      const basePct = (idx / pending.length) * 100;
      const stepSpan = 100 / pending.length;

      updateItem(item.id, { status: 'loading', statusText: 'Memuat video…', progress: 12 });
      setBatchBannerText(`Video ${idx + 1}/${pending.length}: memuat ${item.name}`);
      setBatchGlobalPct(basePct + stepSpan * 0.1);

      const loadRes = await loadVideoIntoStudio(item.file, {
        label: item.name,
        stayInHome: true,
        initialCues: [],
      });

      if (!loadRes.ok || batchStopRef.current) {
        updateItem(item.id, {
          status: batchStopRef.current ? 'stopped' : 'error',
          statusText: batchStopRef.current ? 'Dihentikan' : loadRes.error || 'Gagal memuat video',
        });
        if (batchStopRef.current) break;
        continue;
      }

      updateItem(item.id, {
        status: 'analyzing',
        statusText: `${loadRes.clips.length} klip disiapkan`,
        clipsCount: loadRes.clips.length,
        progress: 45,
      });

      if (batchGoal === 'auto-export' && loadRes.clips.length > 0) {
        const vid = videoRef.current;
        if (!vid || !mime) continue;
        const ctrl = new AbortController();
        exportAbortRef.current = ctrl;
        const stem = item.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '-');
        let expOk = 0;

        for (let ci = 0; ci < loadRes.clips.length; ci++) {
          if (batchStopRef.current || ctrl.signal.aborted) break;
          const cut = loadRes.clips[ci];
          updateItem(item.id, {
            status: 'exporting',
            statusText: `Mengekspor klip ${ci + 1}/${loadRes.clips.length}`,
            progress: 45 + ((ci + 1) / loadRes.clips.length) * 50,
          });
          setBatchBannerText(
            `Video ${idx + 1}/${pending.length}: mengekspor klip ${ci + 1}/${loadRes.clips.length} (${item.name})`
          );

          try {
            const res = await exportSingleClip({
              videoEl: vid,
              cut,
              mime,
              aspectRatio: studioAspectRatio,
              exportResolution,
              framingMode,
              manualPanX,
              gamingCrop: cut.gamingCrop || gamingSplitConfig,
              hookOverlay,
              watermark,
              cues: [],
              captionSettings: { ...captionSettings, showCaptions: false },
              audioEnv: loadRes.env,
              signal: ctrl.signal,
              onProgress: (ratio) => {
                const subPct = ((ci + ratio) / loadRes.clips.length) * 0.55;
                setBatchGlobalPct(basePct + stepSpan * (0.45 + subPct));
              },
            });
            expOk++;
            const filename = `${stem}-clip-${String(ci + 1).padStart(2, '0')}.${res.ext}`;
            const rangeText = `${formatClock(cut.start)}–${formatClock(cut.end)}`;
            const batchRecord: ExportedClipRecord = {
              id: `batch-exp-${Date.now()}-${idx}-${ci}`,
              projectId: `batch-${item.id}`,
              projectName: item.name,
              url: res.url,
              filename,
              ext: res.ext,
              rangeText,
              durationSec: res.durationSec,
              sizeBytes: res.blob.size,
              label: cut.title,
              sourceLabel: item.name,
              hook: cut.hook,
              captionText: cut.quote,
              aspectRatio: studioAspectRatio,
              createdAt: Date.now(),
            };
            setExportedRecords((prev) => [batchRecord, ...prev]);
            void saveExportRecordToDb(batchRecord, res.blob);
          } catch (err) {
            if (batchStopRef.current) break;
            updateItem(item.id, {
              status: 'error',
              statusText: err instanceof Error ? err.message : 'Gagal ekspor',
            });
          }
        }
        exportAbortRef.current = null;
        if (batchStopRef.current) {
          updateItem(item.id, { status: 'stopped', statusText: 'Dihentikan pengguna' });
          break;
        }
        updateItem(item.id, {
          status: 'done',
          progress: 100,
          exportedCount: expOk,
          statusText: `Selesai · ${expOk} klip diekspor`,
        });
      } else {
        updateItem(item.id, {
          status: 'done',
          progress: 100,
          statusText: `Siap di Studio · ${loadRes.clips.length} klip`,
        });
      }

      completed++;
      setBatchGlobalPct(((idx + 1) / pending.length) * 100);
    }

    setBatchRunning(false);
    if (batchStopRef.current) {
      setBatchBannerText(`Antrean dihentikan · ${completed} dari ${pending.length} video selesai.`);
    } else {
      setBatchBannerText(`Batch selesai · ${completed} dari ${pending.length} video berhasil diproses.`);
    }
  };

  const handleStopBatch = () => {
    batchStopRef.current = true;
    exportAbortRef.current?.abort();
    setBatchBannerText('Menghentikan antrean batch…');
  };

  const navigateStudio = (tab: StudioTab) => {
    setView('studio');
    setStudioTab(tab);
    setMobileMenuOpen(false);
  };

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const breadcrumbMap: Record<AppView, [string, string]> = {
    home: [t('nav.home'), t('crumb.homeSub')],
    aivideo: [t('nav.aiVideo'), t('crumb.aiVideoSub')],
    studio: [
      studioTab === 'style'
        ? t('nav.style')
        : studioTab === 'export'
          ? t('nav.export')
          : t('nav.studio'),
      activeLabel || t('crumb.studioFallback'),
    ],
    exports: [t('nav.exports'), t('crumb.exportsSub', { count: exportedRecords.length })],
    apikeys: [
      'Kunci API AI',
      isRunningDesktop
        ? hasActiveUserApiKey
          ? `Platform API: ${activeApiProviderLabel}`
          : 'AI Lokal Optimal (Tanpa Key)'
        : 'Pengaturan API AI Pribadi',
    ],
    download: [t('nav.downloadApp'), t('crumb.downloadSub')],
    updates: [t('nav.updates'), `Paijo Clip v${CLIENT_APP_VERSION}`],
  };

  const [crumbTitle, crumbSub] = breadcrumbMap[view];

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#070e20] text-[#f1f5fc] grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)]">
        {/* Hidden shared media element for preview & export */}
        <video
          ref={videoRef}
          playsInline
          preload="auto"
          className="fixed left-0 bottom-0 w-1 h-1 opacity-0 pointer-events-none -z-10"
        />

        {/* Mobile Drawer Backdrop */}
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-[#040915]/75 z-40 lg:hidden"
          />
        )}

        {/* Sidebar Navigation */}
        <aside
          className={`fixed lg:sticky top-0 left-0 h-screen w-[248px] bg-[#0a1329] border-r border-[#1e3159] flex flex-col p-4 z-50 transition-transform duration-200 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
        >
          <div className="flex items-center justify-between px-2 pb-5">
            <div className="flex items-center gap-2.5 font-extrabold text-base tracking-tight text-white whitespace-nowrap">
              <img
                src="/assets/aistudio/paijoclip-icon_f8577a46.png"
                alt="Paijo Clip logo"
                referrerPolicy="no-referrer"
                className="w-7 h-9 object-contain shrink-0 rounded-md"
              />
              <span>Paijo Clip</span>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[#93a7cc] hover:text-white cursor-pointer"
              aria-label={t('nav.closeMenu')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav aria-label="Studio Navigation" className="flex-1 overflow-y-auto pr-0.5 space-y-5">
            <div className="space-y-1">
              <div className="px-3 pb-1 text-[11px] font-semibold text-[#8ca3cf] tracking-wide">
                Produksi
              </div>
              <button
                type="button"
                onClick={() => {
                  setView('home');
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer border-l-2 ${
                  view === 'home'
                    ? 'bg-[#16264d] text-white border-[#ff6b00]'
                    : 'text-[#93a7cc] hover:bg-[#101d3d] hover:text-white border-transparent'
                }`}
              >
                <LayoutGrid className={`w-4 h-4 shrink-0 ${view === 'home' ? 'text-[#ff6b00]' : ''}`} />
                <span className="truncate">{t('nav.home')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setView('aivideo');
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer border-l-2 ${
                  view === 'aivideo'
                    ? 'bg-[#16264d] text-white border-[#ff6b00]'
                    : 'text-[#93a7cc] hover:bg-[#101d3d] hover:text-white border-transparent'
                }`}
              >
                <Clapperboard className={`w-4 h-4 shrink-0 ${view === 'aivideo' ? 'text-[#ff6b00]' : ''}`} />
                <span className="truncate">{t('nav.aiVideo')}</span>
              </button>

              <button
                type="button"
                onClick={() => navigateStudio('clips')}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer border-l-2 ${
                  view === 'studio' && studioTab === 'clips'
                    ? 'bg-[#16264d] text-white border-[#ff6b00]'
                    : 'text-[#93a7cc] hover:bg-[#101d3d] hover:text-white border-transparent'
                }`}
              >
                <Sliders
                  className={`w-4 h-4 shrink-0 ${view === 'studio' && studioTab === 'clips' ? 'text-[#ff6b00]' : ''}`}
                />
                <span className="truncate">{t('nav.studio')}</span>
              </button>

              <button
                type="button"
                onClick={() => navigateStudio('style')}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer border-l-2 ${
                  view === 'studio' && studioTab === 'style'
                    ? 'bg-[#16264d] text-white border-[#ff6b00]'
                    : 'text-[#93a7cc] hover:bg-[#101d3d] hover:text-white border-transparent'
                }`}
              >
                <TypeIcon
                  className={`w-4 h-4 shrink-0 ${view === 'studio' && studioTab === 'style' ? 'text-[#ff6b00]' : ''}`}
                />
                <span className="truncate">{t('nav.style')}</span>
              </button>

              <button
                type="button"
                onClick={() => navigateStudio('export')}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer border-l-2 ${
                  view === 'studio' && studioTab === 'export'
                    ? 'bg-[#16264d] text-white border-[#ff6b00]'
                    : 'text-[#93a7cc] hover:bg-[#101d3d] hover:text-white border-transparent'
                }`}
              >
                <UserCheck
                  className={`w-4 h-4 shrink-0 ${view === 'studio' && studioTab === 'export' ? 'text-[#ff6b00]' : ''}`}
                />
                <span className="truncate">{t('nav.export')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setView('exports');
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer border-l-2 ${
                  view === 'exports'
                    ? 'bg-[#16264d] text-white border-[#ff6b00]'
                    : 'text-[#93a7cc] hover:bg-[#101d3d] hover:text-white border-transparent'
                }`}
              >
                <Download className={`w-4 h-4 shrink-0 ${view === 'exports' ? 'text-[#ff6b00]' : ''}`} />
                <span className="truncate">{t('nav.exports')}</span>
                <span className="ml-auto font-mono tabular-nums text-[11px] text-[#93a7cc]">
                  {exportedRecords.length}
                </span>
              </button>
            </div>

            <div className="space-y-1 pt-2 border-t border-[#1e3159]/80">
              <div className="px-3 pb-1 text-[11px] font-semibold text-[#8ca3cf] tracking-wide">
                Integrasi
              </div>
              <button
                type="button"
                onClick={() => {
                  setView('apikeys');
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer border-l-2 ${
                  view === 'apikeys'
                    ? 'bg-[#16264d] text-white border-[#ff6b00]'
                    : 'text-[#93a7cc] hover:bg-[#101d3d] hover:text-white border-transparent'
                }`}
              >
                <KeyRound className={`w-4 h-4 shrink-0 ${view === 'apikeys' ? 'text-[#ff6b00]' : ''}`} />
                <span className="truncate">Kunci API AI</span>
                <span
                  className={`ml-auto font-mono text-[11px] truncate max-w-[68px] ${
                    hasActiveUserApiKey ? 'text-emerald-300 font-bold' : 'text-[#93a7cc]'
                  }`}
                >
                  {hasActiveUserApiKey
                    ? activeApiProviderLabel
                    : isRunningDesktop
                      ? 'Lokal'
                      : 'Opsional'}
                </span>
              </button>
            </div>

            <div className="space-y-1 pt-2 border-t border-[#1e3159]/80">
              <div className="px-3 pb-1 text-[11px] font-semibold text-[#8ca3cf] tracking-wide">
                Aplikasi
              </div>
              {!isRunningDesktop && (
                <button
                  type="button"
                  onClick={() => {
                    setView('download');
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer border-l-2 ${
                    view === 'download'
                      ? 'bg-[#16264d] text-white border-[#ff6b00]'
                      : 'text-[#93a7cc] hover:bg-[#101d3d] hover:text-white border-transparent'
                  }`}
                >
                  <MonitorDown className={`w-4 h-4 shrink-0 ${view === 'download' ? 'text-[#ff6b00]' : ''}`} />
                  <span className="truncate">{t('nav.downloadApp')}</span>
                  <span className="ml-auto font-mono text-[11px] text-[#ff8224]">.exe</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setView('updates');
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer border-l-2 ${
                  view === 'updates'
                    ? 'bg-[#16264d] text-white border-[#ff6b00]'
                    : 'text-[#93a7cc] hover:bg-[#101d3d] hover:text-white border-transparent'
                }`}
              >
                <RefreshCw className={`w-4 h-4 shrink-0 ${view === 'updates' ? 'text-[#ff6b00]' : ''}`} />
                <span className="truncate">{t('nav.updates')}</span>
                {availableUpdateVer ? (
                  <span className="ml-auto font-mono tabular-nums text-[11px] font-bold text-[#c7ff55]">
                    v{availableUpdateVer}
                  </span>
                ) : (
                  <span className="ml-auto font-mono tabular-nums text-[11px] text-[#93a7cc]">
                    v{CLIENT_APP_VERSION}
                  </span>
                )}
              </button>
            </div>
          </nav>

          {/* Language Switcher & PWA Install (Sidebar / Mobile Drawer) */}
          <div className="mb-3 pt-3 border-t border-[#1e3159] space-y-2">
            {!isRunningDesktop && <PWAInstallButton />}
            <LanguageSelector className="w-full" />
          </div>

          {/* Session Summary Footer */}
          <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-3 space-y-1.5">
            <div className="text-[11px] text-[#93a7cc] font-medium">{t('session.summary')}</div>
            <div className="flex items-center justify-between text-xs font-bold text-white">
              <span className="inline-flex items-center gap-1.5">
                <Film className="w-3.5 h-3.5 text-[#ff6b00]" />
                {studioAspectRatio} · 30fps
              </span>
              <span className="font-mono tabular-nums text-[#c7ff55]">
                {t('session.clipsCount', { count: clips.length })}
              </span>
            </div>
            <div className="text-[11px] text-[#93a7cc] truncate">
              {activeFile ? activeLabel || activeFile.name : t('session.waitingVideo')}
            </div>
          </div>
        </aside>

        {/* Main Workspace */}
        <div className="min-w-0 flex flex-col">
          {/* Streamlined Mobile Header (never crowds on 375px; Language & PWA live inside drawer) */}
          <div className="lg:hidden flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[#1e3159] bg-[#0a1329]/95 sticky top-0 z-30">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('nav.menu')}
              className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#16264d] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
              <span>{t('nav.menu')}</span>
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <img
                src="/assets/aistudio/paijoclip-icon_f8577a46.png"
                alt="Paijo Clip logo"
                referrerPolicy="no-referrer"
                className="w-5 h-6 object-contain shrink-0 rounded-sm"
              />
              <span className="font-bold text-sm text-white truncate">Paijo Clip</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (isRunningDesktop) {
                    setView('apikeys');
                  } else {
                    setApiKeyModalOpen(true);
                  }
                }}
                aria-label="Kunci API AI"
                title="Atur Kunci API AI pribadi atau kelola mode AI Lokal Optimal"
                className={`min-h-[44px] min-w-[44px] px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                  hasActiveUserApiKey
                    ? 'bg-emerald-950/60 border-emerald-500/50 text-emerald-200'
                    : 'bg-[#16264d] border-[#2a4173] text-[#dce6f7]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 text-[#ff8224] shrink-0" />
                <span className="hidden sm:inline max-w-[78px] truncate">
                  {hasActiveUserApiKey
                    ? activeApiProviderLabel
                    : isRunningDesktop
                      ? 'AI Lokal'
                      : 'API'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => navigateStudio('clips')}
                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-xs font-bold text-[#070e20] cursor-pointer whitespace-nowrap"
              >
                {t('nav.studioShort')}
              </button>
            </div>
          </div>

          {/* Desktop Top Bar */}
          <header className="hidden lg:flex items-center justify-between gap-6 px-8 py-3.5 border-b border-[#1e3159] bg-[#0a1329]/95 sticky top-0 z-20">
            <div className="flex items-center gap-2 text-xs text-[#93a7cc] min-w-0">
              <strong className="text-white font-bold whitespace-nowrap">{crumbTitle}</strong>
              <span aria-hidden="true" className="text-[#3a5285]">/</span>
              <span className="truncate">{crumbSub}</span>
            </div>
            <div className="shrink-0 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (isRunningDesktop) {
                    setView('apikeys');
                  } else {
                    setApiKeyModalOpen(true);
                  }
                }}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  hasActiveUserApiKey
                    ? 'bg-emerald-950/50 hover:bg-emerald-950/70 border-emerald-500/50 text-emerald-200'
                    : 'bg-[#16264d] hover:bg-[#1e3363] border-[#2a4173] text-white'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 text-[#ff8224]" />
                {hasActiveUserApiKey
                  ? `API: ${activeApiProviderLabel}`
                  : isRunningDesktop
                    ? 'AI Lokal Optimal (Kunci API)'
                    : 'API AI Pribadi'}
              </button>
              {!isRunningDesktop && <PWAInstallButton compact />}
              <LanguageSelector />
              {view === 'studio' ? (
                <button
                  type="button"
                  onClick={() => setView('exports')}
                  className="px-3.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white whitespace-nowrap cursor-pointer"
                >
                  {t('nav.exports')} ({exportedRecords.length})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigateStudio('clips')}
                  className="px-3.5 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-xs font-bold text-[#070e20] whitespace-nowrap cursor-pointer transition-colors"
                >
                  {t('nav.openStudio')}
                </button>
              )}
            </div>
          </header>

          <main className="w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 flex-1 min-w-0">
            {view === 'home' && (
              <HomeView
                activeFile={activeFile}
                activeLabel={activeLabel}
                clipsCount={clips.length}
                subtitleMode={subtitleMode}
                onChangeSubtitleMode={(mode) => {
                  setSubtitleMode(mode);
                  if (videoReady && videoDuration > 0) {
                    const next = recomputeClips({
                      duration: videoDuration,
                      currentCues: cues,
                      subMode: mode,
                      env: audioEnv,
                      lenRange: clipLengthRange,
                      limit: clipLimit,
                    });
                    setClips(next);
                  }
                }}
                clipLengthRange={clipLengthRange}
                onEnqueueFiles={handleEnqueueFiles}
                onPickSubtitleFile={handlePickSubtitleFile}
                subtitleFileName={importedSubName}
                ytPreview={ytPreview}
                ytStatusMsg={ytStatusMsg}
                ytStatusTone={ytStatusTone}
                onInspectYoutube={handleInspectYoutube}
                onImportYoutube={handleImportYoutube}
                onCancelLinkImport={handleCancelLinkImport}
                linkImportProgress={linkImportProgress}
                linkEngineReady={linkEngineState.ready}
                linkEngineServerless={linkEngineState.serverless}
                linkEngineInstalling={linkEngineState.installing}
                onInstallLinkEngine={handleInstallLinkEngine}
                youtubeCookiesStatus={youtubeCookiesStatus}
                onSaveYoutubeCookies={handleSaveYoutubeCookies}
                onClearYoutubeCookies={handleClearYoutubeCookies}
                ytImporting={ytImporting}
                batchQueue={batchQueue}
                batchRunning={batchRunning}
                batchGoal={batchGoal}
                onChangeBatchGoal={setBatchGoal}
                batchBannerText={batchBannerText}
                batchGlobalPct={batchGlobalPct}
                exportedCount={exportedRecords.length}
                onStartBatch={handleStartBatch}
                onStopBatch={handleStopBatch}
                onClearDoneBatch={() =>
                  setBatchQueue((prev) =>
                    prev.filter((i) => i.status !== 'done' && i.status !== 'error' && i.status !== 'stopped')
                  )
                }
                onOpenBatchItem={(id) => {
                  const found = batchQueue.find((i) => i.id === id);
                  if (found) loadVideoIntoStudio(found.file, { label: found.name });
                }}
                onRemoveBatchItem={(id) =>
                  setBatchQueue((prev) => prev.filter((i) => i.id !== id))
                }
                onGoStudio={() => navigateStudio('clips')}
                onGoExports={() => setView('exports')}
                onGoAiVideo={() => setView('aivideo')}
              />
            )}

            {view === 'studio' && (
              <StudioView
                activeTab={studioTab}
                onChangeTab={setStudioTab}
                videoElRef={videoRef}
                videoReady={videoReady}
                videoDuration={videoDuration}
                videoDims={videoDims}
                activeLabel={activeLabel}
                ytPreview={ytPreview}
                subtitleMode={subtitleMode}
                onChangeSubtitleMode={(mode) => {
                  setSubtitleMode(mode);
                  if (videoReady && videoDuration > 0) {
                    const next = recomputeClips({
                      duration: videoDuration,
                      currentCues: cues,
                      subMode: mode,
                      env: audioEnv,
                      lenRange: clipLengthRange,
                      limit: clipLimit,
                    });
                    setClips(next);
                  }
                }}
                importedSubName={importedSubName}
                onPickSubtitleFile={handlePickSubtitleFile}
                onResetSubtitleFile={() => {
                  setImportedSubName('');
                  setCues([]);
                  setTranscriptEditorText('');
                  if (videoReady && videoDuration > 0) {
                    const next = recomputeClips({
                      duration: videoDuration,
                      currentCues: [],
                      subMode: subtitleMode,
                      env: audioEnv,
                      lenRange: clipLengthRange,
                      limit: clipLimit,
                    });
                    setClips(next);
                  }
                }}
                cues={cues}
                transcriptEditorText={transcriptEditorText}
                onChangeTranscriptEditorText={setTranscriptEditorText}
                onApplyTranscriptEdit={(textOverride) => {
                  const sourceText =
                    typeof textOverride === 'string' ? textOverride : transcriptEditorText;
                  const { cues: parsed, bad } = parseEditedTranscript(sourceText);
                  if (!parsed.length) {
                    setStatusMessage('Tidak ada baris subtitle bertimecode yang valid.');
                    return;
                  }
                  setCues(parsed);
                  setStatusMessage(
                    `Subtitle diperbarui (${parsed.length} baris${bad ? `, ${bad} baris dilewati` : ''}).`
                  );
                }}
                onDownloadSrt={() => {
                  if (!cues.length) return;
                  const blob = new Blob(['\uFEFF' + cuesToSrt(cues)], {
                    type: 'application/x-subrip;charset=utf-8',
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = 'subtitle-paijoclip.srt';
                  a.click();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
                aiTranscribeConsent={aiTranscribeConsent}
                onChangeAiTranscribeConsent={setAiTranscribeConsent}
                aiTranscribeLang={aiTranscribeLang}
                onChangeAiTranscribeLang={setAiTranscribeLang}
                aiTranscribing={aiTranscribing}
                transcribeProgressPct={transcribeProgressPct}
                transcribeElapsedSec={transcribeElapsedSec}
                transcribeEstimatedSec={transcribeEstimatedSec}
                transcribeStageLabel={transcribeStageLabel}
                transcribeError={transcribeError}
                onRunAiTranscribe={handleRunAiTranscribe}
                onCancelAiTranscribe={handleCancelAiTranscribe}
                clipLengthRange={clipLengthRange}
                onChangeClipLengthRange={(val) => {
                  setClipLengthRange(val);
                  if (videoReady && videoDuration > 0) {
                    setClips(
                      recomputeClips({
                        duration: videoDuration,
                        currentCues: cues,
                        subMode: subtitleMode,
                        env: audioEnv,
                        lenRange: val,
                        limit: clipLimit,
                      })
                    );
                  }
                }}
                clipLimit={clipLimit}
                onChangeClipLimit={(lim) => {
                  setClipLimit(lim);
                  if (videoReady && videoDuration > 0) {
                    setClips(
                      recomputeClips({
                        duration: videoDuration,
                        currentCues: cues,
                        subMode: subtitleMode,
                        env: audioEnv,
                        lenRange: clipLengthRange,
                        limit: lim,
                      })
                    );
                  }
                }}
                focusPrompt={focusPrompt}
                onChangeFocusPrompt={setFocusPrompt}
                highlightOutputLang={highlightOutputLang}
                onChangeHighlightOutputLang={setHighlightOutputLang}
                compilationMode={compilationMode}
                onChangeCompilationMode={setCompilationMode}
                heatmap={videoHeatmap}
                onReanalyzeClips={() => {
                  if (!videoReady || videoDuration <= 0) return;
                  const next = recomputeClips({
                    duration: videoDuration,
                    currentCues: cues,
                    subMode: subtitleMode,
                    env: audioEnv,
                    lenRange: clipLengthRange,
                    limit: clipLimit,
                  });
                  setClips(next);
                  setStatusMessage(`${next.length} kandidat klip diperbarui.`);
                }}
                aiFindingHighlights={aiFindingHighlights}
                onFindAiHighlights={handleFindAiHighlights}
                clips={clips}
                onToggleClip={(id) =>
                  setClips((prev) =>
                    prev.map((c) => (c.id === id ? { ...c, selected: !c.selected } : c))
                  )
                }
                onToggleHookTeaser={(id) =>
                  setClips((prev) =>
                    prev.map((c) => {
                      if (c.id !== id) return c;
                      const nextEnabled = !c.hookTeaserEnabled;
                      const defaultPeak =
                        typeof c.peakSec === 'number' && Number.isFinite(c.peakSec)
                          ? c.peakSec
                          : Math.round(((c.start + c.end) / 2) * 100) / 100;
                      return {
                        ...c,
                        hookTeaserEnabled: nextEnabled,
                        peakSec: defaultPeak,
                      };
                    })
                  )
                }
                onUpdateClipTitle={(id, title) =>
                  setClips((prev) =>
                    prev.map((c) => (c.id === id ? { ...c, title } : c))
                  )
                }
                onUpdateClipPeak={(id, peakSec) =>
                  setClips((prev) =>
                    prev.map((c) => {
                      if (c.id !== id) return c;
                      const clamped = Math.max(c.start, Math.min(c.end - 1, peakSec));
                      return { ...c, peakSec: Math.round(clamped * 10) / 10 };
                    })
                  )
                }
                onUpdateClipSegments={(id, nextSegs) =>
                  setClips((prev) =>
                    prev.map((c) => {
                      if (c.id !== id || !nextSegs.length) return c;
                      const sortedStart = nextSegs[0].s;
                      const sortedEnd = nextSegs[nextSegs.length - 1].e;
                      return {
                        ...c,
                        segments: nextSegs,
                        start: sortedStart,
                        end: sortedEnd,
                      };
                    })
                  )
                }
                onUpdateClipControls={handleUpdateClipControls}
                onRemoveDeadAir={handleRemoveDeadAir}
                onTranslateSubtitles={handleTranslateSubtitles}
                translatingSubtitles={translatingSubtitles}
                onRunAiEditCommand={handleRunAiEditCommand}
                runningAiEditCmd={runningAiEditCmd}
                onRewriteClipHook={handleRewriteClipHook}
                rewritingClipHookId={rewritingClipHookId}
                onNudgeClip={(id, edge, delta) =>
                  setClips((prev) =>
                    prev.map((c) => {
                      if (c.id !== id) return c;
                      if (edge === 'start') {
                        const nextStart = Math.max(0, Math.min(c.end - 2, c.start + delta));
                        return { ...c, start: Math.round(nextStart * 100) / 100 };
                      }
                      const maxDur = videoDuration > 0 ? videoDuration : c.end + 10;
                      const nextEnd = Math.min(maxDur, Math.max(c.start + 2, c.end + delta));
                      return { ...c, end: Math.round(nextEnd * 100) / 100 };
                    })
                  )
                }
                onSetClipRange={(id, nextStart, nextEnd) =>
                  setClips((prev) =>
                    prev.map((c) => {
                      if (c.id !== id) return c;
                      const maxDur = videoDuration > 0 ? videoDuration : nextEnd;
                      const safeStart = Math.max(0, Math.min(maxDur - 2, nextStart));
                      const safeEnd = Math.min(maxDur, Math.max(safeStart + 2, nextEnd));
                      return {
                        ...c,
                        start: Math.round(safeStart * 100) / 100,
                        end: Math.round(safeEnd * 100) / 100,
                      };
                    })
                  )
                }
                captionSettings={captionSettings}
                onChangeCaptionSettings={handleChangeCaptionSettings}
                hookOverlay={hookOverlay}
                onChangeHookOverlay={handleChangeHookOverlay}
                watermark={watermark}
                onChangeWatermark={handleChangeWatermark}
                studioAspectRatio={studioAspectRatio}
                onChangeStudioAspectRatio={setStudioAspectRatio}
                exportResolution={exportResolution}
                onChangeExportResolution={setExportResolution}
                framingMode={framingMode}
                onChangeFramingMode={setFramingMode}
                gamingSplitConfig={gamingSplitConfig}
                onChangeGamingSplitConfig={setGamingSplitConfig}
                onApplyGamingCropCurrentClip={(id, cfg) => {
                  setGamingSplitConfig(cfg);
                  setClips((prev) =>
                    prev.map((c) => (c.id === id ? { ...c, gamingCrop: cfg } : c))
                  );
                  setStatusMessage('Area crop Gaming Split-Screen disimpan untuk klip aktif.');
                }}
                onApplyGamingCropAllClips={(cfg) => {
                  setGamingSplitConfig(cfg);
                  setClips((prev) => prev.map((c) => ({ ...c, gamingCrop: cfg })));
                  setStatusMessage(`Area crop Gaming Split-Screen diterapkan ke semua ${clips.length} klip.`);
                }}
                manualPanX={manualPanX}
                onChangeManualPanX={setManualPanX}
                exportFormat={exportFormat}
                onChangeExportFormat={setExportFormat}
                exporting={exporting}
                exportProgressPct={exportProgressPct}
                exportProgressLabel={exportProgressLabel}
                statusMessage={statusMessage || t('status.initial')}
                onStartExport={handleStartExport}
                onStopExport={() => exportAbortRef.current?.abort()}
                latestDownloads={latestDownloads}
                latestExportRecords={latestExportRecords}
                audioEnv={audioEnv}
                onChangeSourceHome={() => setView('home')}
              />
            )}

            {view === 'aivideo' && (
              <AiVideoView
                captionSettings={captionSettings}
                onChangeCaptionSettings={handleChangeCaptionSettings}
                onRegisterExport={handleRegisterExport}
                onOpenApiKeyMenu={() => setView('apikeys')}
                onSendToStudio={async (file, srtText, title) => {
                  const parsed = parseSubs(srtText);
                  setImportedSubName('Subtitle Video AI');
                  setSubtitleMode('external');
                  await loadVideoIntoStudio(file, { label: title, initialCues: parsed });
                }}
              />
            )}

            {view === 'apikeys' && (
              <ApiKeysView
                onStatusMessage={setStatusMessage}
                onOpenAiVideo={() => setView('aivideo')}
                onOpenStudio={() => navigateStudio('clips')}
              />
            )}

            {view === 'exports' && (
              <ExportsView
                records={exportedRecords}
                onBackToStudio={() => navigateStudio('clips')}
                onRemoveRecord={(id) => {
                  void deleteExportRecordFromDb(id);
                  setExportedRecords((prev) => {
                    const target = prev.find((r) => r.id === id);
                    if (target) {
                      try {
                        URL.revokeObjectURL(target.url);
                      } catch {}
                    }
                    return prev.filter((r) => r.id !== id);
                  });
                }}
                onRemoveProject={(projectId) => {
                  void deleteProjectFromDb(projectId);
                  setExportedRecords((prev) => {
                    prev
                      .filter((r) => (r.projectId || r.sourceLabel || 'projek-utama') === projectId)
                      .forEach((r) => {
                        try {
                          URL.revokeObjectURL(r.url);
                        } catch {}
                      });
                    return prev.filter(
                      (r) => (r.projectId || r.sourceLabel || 'projek-utama') !== projectId
                    );
                  });
                }}
                onClearAll={() => {
                  void clearAllExportsFromDb();
                  exportedRecords.forEach((r) => {
                    try {
                      URL.revokeObjectURL(r.url);
                    } catch {}
                  });
                  setExportedRecords([]);
                }}
              />
            )}

            {view === 'download' && !isRunningDesktop && (
              <DesktopDownloadView
                onBackHome={() => setView('home')}
                onOpenUpdates={() => setView('updates')}
              />
            )}

            {view === 'updates' && (
              <UpdatesView
                hasActiveMedia={Boolean(activeFile)}
                exportedCount={exportedRecords.length}
                firestoreStatus={firestoreStatus}
                firestoreProjectId={FIREBASE_PROJECT_ID}
                firestoreDatabaseId={FIRESTORE_DATABASE_ID}
                fbUser={fbUser}
                authReady={authReady}
                authError={authError}
                onSignInGoogle={handleSignInGoogle}
                onSignOutGoogle={handleSignOutGoogle}
                onBackHome={() => setView('home')}
              />
            )}
          </main>
        </div>
        <OfflineIndicator />
        <AiApiKeyModal
          open={apiKeyModalOpen}
          onClose={() => setApiKeyModalOpen(false)}
          onStatusMessage={setStatusMessage}
        />
      </div>
    </ErrorBoundary>
  );
}
