import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Download,
  Film,
  ImagePlus,
  Mic,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Volume2,
  Wand2,
  Zap,
} from 'lucide-react';
import type {
  AiAspectRatio,
  AiImageEngineMode,
  AiRenderEngineMode,
  AiScene,
  AiTheme,
  AiTransitionStyle,
  AiVisualEffect,
  AiVoiceTrack,
  CaptionSettings,
  ExportFormat,
  ExportedClipRecord,
} from '../types/clipper';
import { useTranslation } from '../i18n/LanguageContext';
import { APP_LANGUAGES, type AppLocale } from '../i18n/translations';
import {
  AI_ASPECT_RATIOS,
  buildTimeline,
  getAiAspectRatioSpec,
  measureAudioDuration,
  renderAiVideo,
  renderSceneFrame,
  renderTimelineFrame,
  type RenderedSceneFrame,
} from '../utils/aiPipeline';
import { buildSrtFromScenes, formatClock } from '../utils/subtitles';
import { readApiJson } from '../utils/safeApiJson';
import { getByokFetchHeaders, getProviderPreset, useByokAiConfig } from '../utils/byokStore';
import {
  DESKTOP_CLOUD_UPDATED_EVENT,
  detectLocalAiRuntime,
  fetchDesktopCloudConfig,
  isDesktopRuntime,
  resolveVideoAiExecution,
  type DesktopCloudConfigSummary,
  type LocalAiRuntimeReport,
  type LocalAiTierId,
  type ScriptEngineId,
  type VoiceEngineId,
  type VoiceStudioProfileItem,
} from '../utils/localAiEngine';
import { AiApiKeyBox } from './AiApiKeyBox';
import { CaptionStylePanel } from './CaptionStylePanel';
import { DesktopAiControlPanel } from './DesktopAiControlPanel';
import { HardwareMonitor, type AiPipelineStage } from './HardwareMonitor';
import { LocalAiTierModal } from './LocalAiTierModal';
import {
  TransitionPreviewGrid,
  VisualEffectPreviewGrid,
  VoiceSampleSpinner,
} from './EffectPreviewCards';
import { generateAutoSceneVisual } from '../utils/sceneArtGenerator';
import { clearAiProjectDraft, loadAiProjectDraft, saveAiProjectDraft } from '../utils/aiProjectDb';
import { isWebCodecsRenderSupported } from '../utils/webcodecsRenderer';

interface AiVideoViewProps {
  captionSettings: CaptionSettings;
  onChangeCaptionSettings: (patch: Partial<CaptionSettings>) => void;
  onRegisterExport: (record: ExportedClipRecord) => void;
  onSendToStudio: (file: File, srtText: string, title: string) => void;
  onOpenApiKeyMenu?: () => void;
}

const VOICE_PRESETS: Array<{
  id: string;
  label: string;
  shortName: string;
  roleDesc: string;
  previewUrl?: string;
}> = [
  {
    id: 'ricky',
    shortName: 'Ricky',
    roleDesc: 'Soft & Authentic (ID)',
    label: 'Ricky · Soft & Authentic (Indonesian)',
    previewUrl: '/assets/aistudio/voice_preview_ricky_-_soft___authentic_indonesian_e1eddf78.mp3',
  },
  {
    id: 'sikedewo',
    shortName: 'Sikedewo',
    roleDesc: 'Tender, Calm & Clear (ID)',
    label: 'Sikedewo · Tender, Calm & Clear (Indonesian)',
    previewUrl: '/assets/aistudio/voice_preview_sikedewo_-_tender__calm_and_clear_67f5636e.mp3',
  },
  {
    id: 'bima',
    shortName: 'Bima',
    roleDesc: 'Dokumenter Tegas (ID)',
    label: 'Bima · Dokumenter Tegas (Indonesian)',
    previewUrl: '/assets/aistudio/voice_preview_bima_dokumenter.mp3',
  },
  {
    id: 'sari',
    shortName: 'Sari',
    roleDesc: 'Ceria & Persuasif (ID)',
    label: 'Sari · Ceria & Persuasif (Indonesian)',
    previewUrl: '/assets/aistudio/voice_preview_sari_ceria.mp3',
  },
  {
    id: 'dimas',
    shortName: 'Dimas',
    roleDesc: 'Berita & Hook Cepat (ID)',
    label: 'Dimas · Berita & Hook Cepat (Indonesian)',
    previewUrl: '/assets/aistudio/voice_preview_dimas_berita.mp3',
  },
  {
    id: 'maya',
    shortName: 'Maya',
    roleDesc: 'Cerita & Sinematik (ID)',
    label: 'Maya · Cerita & Sinematik (Indonesian)',
    previewUrl: '/assets/aistudio/voice_preview_maya_sinematik.mp3',
  },
  {
    id: 'arjun',
    shortName: 'Arjun',
    roleDesc: 'Santai & Podcast (ID)',
    label: 'Arjun · Santai & Podcast (Indonesian)',
    previewUrl: '/assets/aistudio/voice_preview_arjun_podcast.mp3',
  },
  {
    id: 'nadia',
    shortName: 'Nadia',
    roleDesc: 'Edukasi & Jernih (ID)',
    label: 'Nadia · Edukasi & Jernih (Indonesian)',
    previewUrl: '/assets/aistudio/voice_preview_nadia_edukasi.mp3',
  },
  {
    id: 'todd',
    shortName: 'Todd',
    roleDesc: 'Clear & Educational',
    label: 'Todd · Clear, Engaging & Educational',
    previewUrl: '/assets/aistudio/voice_preview_todd_-_clear__engaging_and_educational_1be6d861.mp3',
  },
  {
    id: 'nichalia',
    shortName: 'Nichalia Schwartz',
    roleDesc: 'Bright & Friendly',
    label: 'Nichalia Schwartz · Bright & Friendly',
    previewUrl: '/assets/aistudio/voice_preview_nichalia_schwartz_-_bright_and_friendly_0cd738b6.mp3',
  },
  {
    id: 'Kore',
    shortName: 'Kore',
    roleDesc: 'Natural & Clear',
    label: 'Kore · Natural & Clear',
    previewUrl: '/assets/aistudio/voice_preview_kore.mp3',
  },
  {
    id: 'Puck',
    shortName: 'Puck',
    roleDesc: 'Bright & Energetic',
    label: 'Puck · Bright & Energetic',
    previewUrl: '/assets/aistudio/voice_preview_puck.mp3',
  },
  {
    id: 'Charon',
    shortName: 'Charon',
    roleDesc: 'Deep & Authoritative',
    label: 'Charon · Deep & Authoritative',
    previewUrl: '/assets/aistudio/voice_preview_charon.mp3',
  },
  {
    id: 'Fenrir',
    shortName: 'Fenrir',
    roleDesc: 'Assertive & Crisp',
    label: 'Fenrir · Assertive & Crisp',
    previewUrl: '/assets/aistudio/voice_preview_fenrir.mp3',
  },
  {
    id: 'Zephyr',
    shortName: 'Zephyr',
    roleDesc: 'Calm & Warm',
    label: 'Zephyr · Calm & Warm',
    previewUrl: '/assets/aistudio/voice_preview_zephyr.mp3',
  },
  {
    id: 'Aoede',
    shortName: 'Aoede',
    roleDesc: 'Expressive & Lyrical',
    label: 'Aoede · Expressive & Lyrical',
    previewUrl: '/assets/aistudio/voice_preview_aoede.mp3',
  },
  {
    id: 'Orus',
    shortName: 'Orus',
    roleDesc: 'Firm & Confident',
    label: 'Orus · Firm & Confident',
    previewUrl: '/assets/aistudio/voice_preview_orus.mp3',
  },
];

const DURATION_OPTIONS = [
  { minutes: 5, sceneCount: 22, labelKey: 'ai.dur5' as const },
  { minutes: 6, sceneCount: 26, labelKey: 'ai.dur6' as const },
  { minutes: 7, sceneCount: 30, labelKey: 'ai.dur7' as const },
  { minutes: 8, sceneCount: 34, labelKey: 'ai.dur8' as const },
  { minutes: 10, sceneCount: 42, labelKey: 'ai.dur10' as const },
];

interface SceneNarrationInputProps {
  index: number;
  value: string;
  onDraftChange: (idx: number, val: string) => void;
  onCommit: (idx: number, val: string) => void;
}

const SceneNarrationInput = memo(function SceneNarrationInput({
  index,
  value,
  onDraftChange,
  onCommit,
}: SceneNarrationInputProps) {
  const [localValue, setLocalValue] = useState(value);
  const timerRef = useRef<number | null>(null);
  const lastCommittedRef = useRef(value);

  useEffect(() => {
    if (value !== lastCommittedRef.current) {
      lastCommittedRef.current = value;
      setLocalValue(value);
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const flushCommit = (nextVal: string) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (nextVal !== lastCommittedRef.current) {
      lastCommittedRef.current = nextVal;
      onCommit(index, nextVal);
    }
  };

  return (
    <textarea
      rows={2}
      value={localValue}
      onChange={(e) => {
        const nextVal = e.target.value;
        setLocalValue(nextVal);
        onDraftChange(index, nextVal);
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
        }
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          lastCommittedRef.current = nextVal;
          onCommit(index, nextVal);
        }, 280);
      }}
      onBlur={(e) => flushCommit(e.target.value)}
      className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg p-2 text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
    />
  );
});

export function AiVideoView({
  captionSettings,
  onChangeCaptionSettings,
  onRegisterExport,
  onSendToStudio,
  onOpenApiKeyMenu,
}: AiVideoViewProps) {
  const { t, locale } = useTranslation();
  const byokConfig = useByokAiConfig();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const micRecorderRef = useRef<{ recorder: MediaRecorder; chunks: BlobPart[]; stream: MediaStream } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const voiceSampleAudioRef = useRef<HTMLAudioElement | null>(null);

  const [prompt, setPrompt] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(5);
  const [language, setLanguage] = useState<AppLocale>(locale);
  const [theme, setTheme] = useState<AiTheme>('cinematic');
  const [videoType, setVideoType] = useState('general');
  const [aspectRatio, setAspectRatio] = useState<AiAspectRatio>('9:16');
  const [imageEngineMode, setImageEngineMode] = useState<AiImageEngineMode>('auto');
  const [localImageEndpoint, setLocalImageEndpoint] = useState('http://127.0.0.1:7860');
  const [renderEngineMode, setRenderEngineMode] = useState<AiRenderEngineMode>('auto');
  const [mobilePreviewCollapsed, setMobilePreviewCollapsed] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showAiEngineSettings, setShowAiEngineSettings] = useState(false);
  const [showAllVoices, setShowAllVoices] = useState(false);
  const [showCaptionCustomization, setShowCaptionCustomization] = useState(false);
  const [fontTick, setFontTick] = useState(0);
  const draftHydratedRef = useRef(false);

  const ratioSpec = getAiAspectRatioSpec(aspectRatio);
  const trRatio = useCallback(
    (key: Parameters<typeof t>[0]) => t(key).replace(/9:16/g, aspectRatio),
    [t, aspectRatio]
  );

  const selectedDuration =
    DURATION_OPTIONS.find((opt) => opt.minutes === durationMinutes) || DURATION_OPTIONS[0];
  const sceneCount = selectedDuration.sceneCount;

  const isRunningDesktop = isDesktopRuntime();

  const [voiceName, setVoiceName] = useState('ricky');
  const [voiceStyle, setVoiceStyle] = useState('Clear, engaging short-form video narrator');
  const [playingSampleId, setPlayingSampleId] = useState<string | null>(null);
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);
  const voiceSampleCacheRef = useRef<Map<string, string>>(new Map());

  const [aiProvider, setAiProvider] = useState<ScriptEngineId>(
    isRunningDesktop ? 'local_auto' : 'gemini'
  );
  const [voiceProvider, setVoiceProvider] = useState<VoiceEngineId>(
    isRunningDesktop ? 'local_auto' : 'gemini'
  );
  const [localModel, setLocalModel] = useState('');
  const [localEndpoint, setLocalEndpoint] = useState('');
  const [localStatus, setLocalStatus] = useState<LocalAiRuntimeReport | null>(null);
  const [checkingLocal, setCheckingLocal] = useState(false);
  const [webApiReady, setWebApiReady] = useState<boolean | null>(null);
  const [desktopCloudConfig, setDesktopCloudConfig] = useState<DesktopCloudConfigSummary | null>(null);
  const [webTierModalOpen, setWebTierModalOpen] = useState(false);
  const [desktopTierModalTick, setDesktopTierModalTick] = useState(0);
  const [webPreviewTierId, setWebPreviewTierId] = useState<LocalAiTierId>('tier_optimal_16g_4g');
  const [vsProfiles, setVsProfiles] = useState<VoiceStudioProfileItem[]>([]);
  const [vsImportConsent, setVsImportConsent] = useState(false);
  const [vsImporting, setVsImporting] = useState(false);

  const localEndpointRef = useRef(localEndpoint);
  localEndpointRef.current = localEndpoint;

  const probeLocalEngines = useCallback(
    async (endpointOverride?: string, forceRefresh = false) => {
      setCheckingLocal(true);
      try {
        const report = await detectLocalAiRuntime({
          endpoint: (endpointOverride ?? localEndpointRef.current).trim() || undefined,
          forceRefresh,
        });
        setWebApiReady(Boolean(report.cloudGemini?.available));
        if (report.isDesktop) {
          setLocalStatus(report);
          setVsProfiles(report.voiceStudioProfiles);
        }
      } catch {
        // Non-fatal
      } finally {
        setCheckingLocal(false);
      }
    },
    []
  );

  useEffect(() => {
    void probeLocalEngines();
  }, [probeLocalEngines]);

  useEffect(() => {
    if (!isRunningDesktop) return;
    let active = true;
    fetchDesktopCloudConfig()
      .then((cfg) => {
        if (active) setDesktopCloudConfig(cfg);
      })
      .catch(() => {});

    const handleUpdated = (ev: Event) => {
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
    window.addEventListener(DESKTOP_CLOUD_UPDATED_EVENT, handleUpdated);
    return () => {
      active = false;
      window.removeEventListener(DESKTOP_CLOUD_UPDATED_EVENT, handleUpdated);
    };
  }, [isRunningDesktop]);

  const hasActiveByokKey = Boolean(
    byokConfig.hasUserKey && byokConfig.prefs.provider !== 'server_default'
  );
  const hasActiveDesktopUserKey = Boolean(
    desktopCloudConfig?.vaultConfigured || hasActiveByokKey
  );
  const activeCloudProviderId = hasActiveByokKey
    ? byokConfig.prefs.provider
    : desktopCloudConfig?.vaultConfigured
      ? desktopCloudConfig.provider
      : byokConfig.prefs.provider;
  const activeCloudPreset = getProviderPreset(activeCloudProviderId);

  const allVoiceOptions = useMemo(() => {
    const base = VOICE_PRESETS.map((vp) => ({ ...vp, isVoiceStudioProfile: false }));
    if (!isRunningDesktop || !vsProfiles.length) return base;
    const extras = vsProfiles
      .filter((p) => !VOICE_PRESETS.some((vp) => vp.id === p.id))
      .map((p) => ({
        id: p.id,
        shortName: p.name,
        roleDesc: 'Profil VoiceStudio Lokal',
        label: `VoiceStudio · ${p.name}`,
        previewUrl: undefined,
        isVoiceStudioProfile: true,
      }));
    return [...base, ...extras];
  }, [isRunningDesktop, vsProfiles]);

  const selectedVoicePreset =
    allVoiceOptions.find((vp) => vp.id === voiceName) || allVoiceOptions[0];

  const [visualEffect, setVisualEffect] = useState<AiVisualEffect>('kenburns');
  const [transitionStyle, setTransitionStyle] = useState<AiTransitionStyle>('fade');
  const [audioGainPct, setAudioGainPct] = useState(105);
  const [enhanceAudio, setEnhanceAudio] = useState(true);
  const [includeCaptions, setIncludeCaptions] = useState(true);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('webm');

  const [title, setTitle] = useState('');
  const [scenes, setScenes] = useState<AiScene[]>([]);
  const [frames, setFrames] = useState<RenderedSceneFrame[]>([]);
  const [voices, setVoices] = useState<Array<AiVoiceTrack | null>>([]);
  const [busy, setBusy] = useState(false);
  const [activePipelineStage, setActivePipelineStage] = useState<Exclude<AiPipelineStage, 'idle' | 'preview'> | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [statusText, setStatusText] = useState('');
  const [micSceneIdx, setMicSceneIdx] = useState<number | null>(null);

  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewSec, setPreviewSec] = useState(0);

  const [finalVideo, setFinalVideo] = useState<{
    blob: Blob;
    url: string;
    ext: string;
    durationSec: number;
    sizeBytes: number;
    renderMs: number;
    renderSpeedFactor?: number;
    engineUsed?: string;
    codecLabel?: string;
    srtText: string;
    aspectRatio: AiAspectRatio;
  } | null>(null);

  const timeline = useMemo(
    () => buildTimeline(scenes, frames, voices),
    [scenes, frames, voices]
  );
  const totalSec = timeline[timeline.length - 1]?.endSec || 0;
  const handleFontReady = useCallback(() => setFontTick((v) => v + 1), []);

  const previewSecRef = useRef(0);
  previewSecRef.current = previewSec;
  const scenesRef = useRef(scenes);
  scenesRef.current = scenes;
  const voicesRef = useRef(voices);
  voicesRef.current = voices;
  const finalVideoRef = useRef(finalVideo);
  finalVideoRef.current = finalVideo;
  const canvasCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const scrubRafRef = useRef<number>(0);
  const pendingScrubSecRef = useRef<number>(0);
  const draftNarrationsRef = useRef<Record<number, string>>({});

  const handleNarrationDraftChange = useCallback((idx: number, val: string) => {
    draftNarrationsRef.current[idx] = val;
  }, []);

  const handleNarrationCommit = useCallback((idx: number, val: string) => {
    delete draftNarrationsRef.current[idx];
    setScenes((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, narration: val, captionText: val } : item))
    );
  }, []);

  const flushPendingNarrations = useCallback(
    (sourceScenes: AiScene[]) => {
      const pending = draftNarrationsRef.current;
      const keys = Object.keys(pending);
      if (!keys.length) return sourceScenes;
      draftNarrationsRef.current = {};
      const nextScenes = sourceScenes.map((item, idx) =>
        Object.prototype.hasOwnProperty.call(pending, idx)
          ? { ...item, narration: pending[idx], captionText: pending[idx] }
          : item
      );
      setScenes(nextScenes);
      return nextScenes;
    },
    []
  );

  const schedulePreviewScrub = useCallback((nextSec: number) => {
    pendingScrubSecRef.current = nextSec;
    setPreviewPlaying(false);
    if (scrubRafRef.current) return;
    scrubRafRef.current = window.requestAnimationFrame(() => {
      scrubRafRef.current = 0;
      setPreviewSec(pendingScrubSecRef.current);
    });
  }, []);

  // Draw preview frame when paused or timeline/style/ratio updates
  useEffect(() => {
    if (previewPlaying) return;
    const cvs = canvasRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext('2d', { alpha: false });
    canvasCtxRef.current = ctx;
    if (!ctx) return;

    const W = ratioSpec.width;
    const H = ratioSpec.height;

    if (!timeline.length) {
      const pad = Math.round(Math.min(W, H) * 0.05);
      const titlePx = Math.max(18, Math.round(Math.min(W, H) * 0.034));
      const subPx = Math.max(14, Math.round(Math.min(W, H) * 0.025));
      ctx.fillStyle = '#070e20';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#1e3159';
      ctx.lineWidth = 2;
      ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
      ctx.fillStyle = '#dce6f7';
      ctx.font = `700 ${titlePx}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(trRatio('ai.previewEmptyCanvasTitle'), W / 2, H / 2 - Math.round(titlePx * 0.6));
      ctx.fillStyle = '#8ca3cf';
      ctx.font = `500 ${subPx}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(t('ai.previewEmptyCanvasSub'), W / 2, H / 2 + Math.round(subPx * 1.1));
      return;
    }

    renderTimelineFrame(ctx, W, H, timeline, Math.min(totalSec, previewSec), {
      visualEffect,
      transitionStyle,
      includeCaptions,
      captionSettings,
    });
  }, [
    previewPlaying,
    timeline,
    totalSec,
    previewSec,
    visualEffect,
    transitionStyle,
    includeCaptions,
    captionSettings,
    fontTick,
    ratioSpec.width,
    ratioSpec.height,
    trRatio,
    t,
  ]);

  // Animated 30fps canvas playback loop with throttled (~150ms) React slider updates
  useEffect(() => {
    if (!previewPlaying || totalSec <= 0) return;
    const cvs = canvasRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext('2d', { alpha: false });
    canvasCtxRef.current = ctx;
    if (!ctx) return;

    const W = ratioSpec.width;
    const H = ratioSpec.height;
    let rafId = 0;
    let active = true;
    const startAt = performance.now() - previewSecRef.current * 1000;
    let lastDrawAt = 0;
    let lastUiSyncAt = 0;

    const tick = (now: number) => {
      if (!active) return;
      const elapsed = (now - startAt) / 1000;
      if (elapsed >= totalSec) {
        setPreviewSec(0);
        setPreviewPlaying(false);
        return;
      }
      if (now - lastDrawAt >= 32) {
        lastDrawAt = now;
        renderTimelineFrame(ctx, W, H, timeline, elapsed, {
          visualEffect,
          transitionStyle,
          includeCaptions,
          captionSettings,
        });
      }
      if (now - lastUiSyncAt >= 150) {
        lastUiSyncAt = now;
        setPreviewSec(elapsed);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(rafId);
    };
  }, [
    previewPlaying,
    totalSec,
    timeline,
    visualEffect,
    transitionStyle,
    includeCaptions,
    captionSettings,
    ratioSpec.width,
    ratioSpec.height,
  ]);

  // Restore persisted IndexedDB AI draft on mount (survives browser reloads & PWA restarts)
  useEffect(() => {
    let active = true;
    loadAiProjectDraft()
      .then(async (draft) => {
        if (!active || !draft) return;
        if (draft.prompt) setPrompt(draft.prompt);
        if (draft.title) setTitle(draft.title);
        if (draft.durationMinutes) setDurationMinutes(draft.durationMinutes);
        if (draft.videoType) setVideoType(draft.videoType);
        if (draft.theme) setTheme(draft.theme);
        if (draft.aspectRatio) setAspectRatio(draft.aspectRatio);
        if (draft.language) setLanguage(draft.language);
        if (draft.voiceName) setVoiceName(draft.voiceName);
        if (draft.voiceStyle) setVoiceStyle(draft.voiceStyle);
        if (draft.visualEffect) setVisualEffect(draft.visualEffect);
        if (draft.transitionStyle) setTransitionStyle(draft.transitionStyle);
        if (draft.imageEngineMode) setImageEngineMode(draft.imageEngineMode);
        if (typeof draft.audioGainPct === 'number') setAudioGainPct(draft.audioGainPct);
        if (typeof draft.enhanceAudio === 'boolean') setEnhanceAudio(draft.enhanceAudio);
        if (typeof draft.includeCaptions === 'boolean') setIncludeCaptions(draft.includeCaptions);
        if (draft.exportFormat) setExportFormat(draft.exportFormat);
        if (Array.isArray(draft.scenes) && draft.scenes.length > 0) {
          setScenes(draft.scenes);
          setVoices(new Array(draft.scenes.length).fill(null));
          const rendered = await Promise.all(
            draft.scenes.map((sc, i) =>
              renderSceneFrame(
                sc,
                i,
                draft.scenes.length,
                draft.theme || 'cinematic',
                draft.aspectRatio || '9:16'
              )
            )
          );
          if (active) {
            setFrames(rendered);
            setStatusText(
              `Draft projek "${draft.title || 'Video AI'}" dipulihkan (${draft.scenes.length} adegan).`
            );
          }
        }
      })
      .finally(() => {
        if (active) draftHydratedRef.current = true;
      });
    return () => {
      active = false;
    };
  }, []);

  // Debounced auto-save AI Video draft to IndexedDB
  useEffect(() => {
    if (!draftHydratedRef.current) return;
    if (!prompt.trim() && scenes.length === 0) return;
    const timer = window.setTimeout(() => {
      void saveAiProjectDraft({
        title,
        prompt,
        durationMinutes,
        videoType,
        theme,
        aspectRatio,
        language,
        voiceName,
        voiceStyle,
        visualEffect,
        transitionStyle,
        imageEngineMode,
        audioGainPct,
        enhanceAudio,
        includeCaptions,
        exportFormat,
        scenes,
      });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    title,
    prompt,
    durationMinutes,
    videoType,
    theme,
    aspectRatio,
    language,
    voiceName,
    voiceStyle,
    visualEffect,
    transitionStyle,
    imageEngineMode,
    audioGainPct,
    enhanceAudio,
    includeCaptions,
    exportFormat,
    scenes,
  ]);

  // Clean up audio, active renders, and temporary object URLs on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (voiceSampleAudioRef.current) {
        voiceSampleAudioRef.current.pause();
        voiceSampleAudioRef.current = null;
      }
      if (micRecorderRef.current) {
        try {
          micRecorderRef.current.stream.getTracks().forEach((tr) => tr.stop());
          micRecorderRef.current.recorder.stop();
        } catch {}
        micRecorderRef.current = null;
      }
      voicesRef.current.forEach((v) => {
        if (v?.url) {
          try {
            URL.revokeObjectURL(v.url);
          } catch {}
        }
      });
      scenesRef.current.forEach((sc) => {
        if (sc.customImageUrl && sc.customImageUrl.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(sc.customImageUrl);
          } catch {}
        }
      });
      if (scrubRafRef.current) {
        window.cancelAnimationFrame(scrubRafRef.current);
        scrubRafRef.current = 0;
      }
      if (finalVideoRef.current?.url) {
        try {
          URL.revokeObjectURL(finalVideoRef.current.url);
        } catch {}
      }
    };
  }, []);

  const stopVoiceSample = () => {
    if (voiceSampleAudioRef.current) {
      voiceSampleAudioRef.current.pause();
      voiceSampleAudioRef.current.currentTime = 0;
      voiceSampleAudioRef.current = null;
    }
    setPlayingSampleId(null);
  };

  const playAudioSource = (id: string, srcUrl: string, onLoadError?: () => void) => {
    stopVoiceSample();
    const audio = new Audio(srcUrl);
    voiceSampleAudioRef.current = audio;
    setPlayingSampleId(id);
    audio.onended = () => {
      if (voiceSampleAudioRef.current === audio) {
        voiceSampleAudioRef.current = null;
        setPlayingSampleId(null);
      }
    };
    audio.onerror = () => {
      if (voiceSampleAudioRef.current === audio) {
        voiceSampleAudioRef.current = null;
        setPlayingSampleId(null);
        onLoadError?.();
      }
    };
    audio.play().catch((err) => {
      if (voiceSampleAudioRef.current === audio) {
        voiceSampleAudioRef.current = null;
        setPlayingSampleId(null);
        if (onLoadError) {
          onLoadError();
        } else {
          setStatusText(err instanceof Error ? err.message : 'Gagal memutar sampel suara.');
        }
      }
    });
  };

  const handleToggleVoiceSample = async (targetVoiceId?: string) => {
    const targetId = targetVoiceId || selectedVoicePreset.id;
    const targetOption =
      allVoiceOptions.find((vp) => vp.id === targetId) || selectedVoicePreset;

    if (playingSampleId === targetId) {
      stopVoiceSample();
      return;
    }
    if (loadingSampleId === targetId) return;

    stopVoiceSample();

    const fetchAndPlayLiveSample = async () => {
      const route = resolveVideoAiExecution({
        isRunningDesktop,
        runtime: localStatus,
        requestedScriptEngine: aiProvider,
        requestedVoiceEngine: voiceProvider,
        hasActiveCloudKey: isRunningDesktop ? hasActiveDesktopUserKey : true,
        cloudProviderSupportsTts: activeCloudPreset.capabilities.tts,
      });
      const cacheKey = `${targetId}|${language}|${route.voiceProvider}`;
      const cachedUrl = voiceSampleCacheRef.current.get(cacheKey);
      if (cachedUrl) {
        playAudioSource(targetId, cachedUrl);
        return;
      }

      const sampleText =
        language === 'id'
          ? `Halo, ini adalah contoh karakter suara ${targetOption.shortName} untuk narasi video Anda.`
          : `Hello, this is a sample of the ${targetOption.shortName} narrator voice for your video.`;

      setLoadingSampleId(targetId);
      try {
        const res = await fetch('/api/ai-video/voice', {
          method: 'POST',
          headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            text: sampleText,
            voiceName: targetId,
            style: voiceStyle,
            language,
            clientMode: route.clientMode,
            voiceProvider: route.voiceProvider,
          }),
        });
        const data = await readApiJson<{ audioDataUrl?: string }>(
          res,
          `Gagal memuat sampel suara ${targetOption.shortName}.`
        );
        if (!data.audioDataUrl) {
          throw new Error(`Sampel suara ${targetOption.shortName} kosong.`);
        }
        voiceSampleCacheRef.current.set(cacheKey, data.audioDataUrl);
        playAudioSource(targetId, data.audioDataUrl);
      } catch (err) {
        setStatusText(err instanceof Error ? err.message : String(err));
      } finally {
        setLoadingSampleId((prev) => (prev === targetId ? null : prev));
      }
    };

    if (targetOption.previewUrl) {
      playAudioSource(targetId, targetOption.previewUrl, () => {
        void fetchAndPlayLiveSample();
      });
      return;
    }

    await fetchAndPlayLiveSample();
  };

  const generateScript = async (): Promise<AiScene[] | null> => {
    if (!prompt.trim()) {
      setStatusText('Masukkan topik atau deskripsi video terlebih dahulu.');
      return null;
    }
    setBusy(true);
    setActivePipelineStage('script');
    setProgressPct(15);
    const route = resolveVideoAiExecution({
      isRunningDesktop,
      runtime: localStatus,
      requestedScriptEngine: aiProvider,
      requestedVoiceEngine: voiceProvider,
      hasActiveCloudKey: isRunningDesktop ? hasActiveDesktopUserKey : true,
      cloudProviderSupportsTts: activeCloudPreset.capabilities.tts,
    });
    const effectiveProvider = route.scriptProvider;
    const cloudDisplayLabel =
      isRunningDesktop && hasActiveDesktopUserKey
        ? `AI Cloud (${activeCloudPreset.shortLabel})`
        : hasActiveByokKey
          ? `AI Cloud (${byokConfig.activePreset.shortLabel})`
          : 'AI Cloud (Server)';
    const engineLabel =
      effectiveProvider === 'gemini'
        ? cloudDisplayLabel
        : effectiveProvider === 'local_ollama'
          ? 'Ollama Lokal'
          : effectiveProvider === 'local_openai'
            ? 'LM Studio / OpenAI Lokal'
            : 'AI Lokal Desktop';
    setProgressLabel(`1/4 · Menyusun naskah & timestamp (${engineLabel})`);
    setStatusText(`Menghubungi mesin naskah ${engineLabel}…`);
    try {
      const res = await fetch('/api/ai-video/text', {
        method: 'POST',
        headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          prompt: prompt.trim(),
          sceneCount,
          targetDurationMin: durationMinutes,
          language,
          visualTheme: theme,
          videoType,
          aspectRatio,
          clientMode: route.clientMode,
          aiProvider: effectiveProvider,
          localModel: isRunningDesktop ? localModel.trim() || undefined : undefined,
          localEndpoint: isRunningDesktop ? localEndpoint.trim() || undefined : undefined,
          localTierId: isRunningDesktop ? localStatus?.resourcePolicy?.selectedTierId : undefined,
          ramCapPct: isRunningDesktop ? localStatus?.resourcePolicy?.ramCapPct : undefined,
        }),
      });
      const data = await readApiJson<{
        title?: string;
        summary?: string;
        totalDurationSec?: number;
        scenes?: AiScene[];
        engineUsed?: string;
        resourceNotice?: string;
        tokenUsage?: { totalTokens?: number };
      }>(res, 'Gagal menyusun naskah AI.');

      if (isRunningDesktop && data.tokenUsage) {
        fetchDesktopCloudConfig().then(setDesktopCloudConfig).catch(() => {});
      }

      voices.forEach((v) => {
        if (v?.url) {
          try {
            URL.revokeObjectURL(v.url);
          } catch {}
        }
      });

      const nextScenes: AiScene[] = data.scenes || [];
      draftNarrationsRef.current = {};
      setTitle(data.title || prompt.trim());
      setScenes(nextScenes);
      setFrames([]);
      setVoices(new Array(nextScenes.length).fill(null));
      setPreviewSec(0);
      setPreviewPlaying(false);
      setProgressPct(30);
      setProgressLabel(`1/4 · Naskah siap (${data.engineUsed || engineLabel})`);
      const totalDur = Number(data.totalDurationSec) || nextScenes.reduce((acc, s) => acc + (s.durationSec || 0), 0);
      const noticeSuffix = data.resourceNotice ? ` · Catatan RAM: ${data.resourceNotice}` : '';
      setStatusText(
        `Naskah "${data.title}" selesai via ${data.engineUsed || engineLabel} (${nextScenes.length} adegan · total ${formatClock(totalDur)}). Lanjutkan ke Tahap 2.${noticeSuffix}`
      );
      return nextScenes;
    } catch (err) {
      if (isRunningDesktop) {
        void probeLocalEngines(undefined, true);
      }
      setStatusText(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setActivePipelineStage(null);
      setBusy(false);
    }
  };

  const generateFrames = async (
    targetScenes = scenes,
    targetRatio: AiAspectRatio = aspectRatio
  ): Promise<RenderedSceneFrame[] | null> => {
    const syncedScenes = flushPendingNarrations(targetScenes);
    if (!syncedScenes.length) {
      setStatusText('Buat naskah terlebih dahulu pada Tahap 1.');
      return null;
    }
    setBusy(true);
    setActivePipelineStage('visuals');
    setProgressPct(38);
    setProgressLabel(`2/4 · Merender kartu visual ${targetRatio}`);
    setStatusText(`Menyiapkan kartu visual ${targetRatio} untuk tiap adegan…`);
    try {
      const out: RenderedSceneFrame[] = [];
      for (let i = 0; i < syncedScenes.length; i++) {
        const frame = await renderSceneFrame(syncedScenes[i], i, syncedScenes.length, theme, targetRatio);
        out.push(frame);
        setProgressPct(38 + ((i + 1) / syncedScenes.length) * 18);
      }
      setFrames(out);
      setProgressPct(56);
      setProgressLabel(`2/4 · Visual ${targetRatio} siap`);
      setStatusText(`${out.length} kartu visual ${targetRatio} siap. Gunakan "Generate Gambar AI" untuk ilustrasi adegan otomatis.`);
      return out;
    } catch (err) {
      setStatusText(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setActivePipelineStage(null);
      setBusy(false);
    }
  };

  const generateOneSceneImage = async (
    idx: number,
    targetScenes = scenesRef.current,
    targetRatio: AiAspectRatio = aspectRatio,
    signal?: AbortSignal
  ): Promise<{ scene: AiScene; frame: RenderedSceneFrame }> => {
    const sc = targetScenes[idx];
    if (!sc) throw new Error(`Adegan ${idx + 1} tidak ditemukan.`);

    setScenes((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, imageStatus: 'generating', imageError: undefined } : item))
    );

    const visual = await generateAutoSceneVisual({
      scene: sc,
      index: idx,
      theme,
      aspectRatio: targetRatio,
      videoType,
      imageEngineMode,
      localImageEndpoint: isRunningDesktop ? localImageEndpoint : undefined,
      clientMode: isRunningDesktop ? 'desktop' : 'web',
      signal,
    });

    if (sc.customImageUrl && sc.customImageUrl.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(sc.customImageUrl);
      } catch {}
    }

    const updatedScene: AiScene = {
      ...sc,
      customImageUrl: visual.dataUrl,
      imageSource: visual.source,
      imageStatus: 'ready',
      imageError: undefined,
    };

    const renderedFrame = await renderSceneFrame(
      updatedScene,
      idx,
      targetScenes.length,
      theme,
      targetRatio
    );

    setScenes((prev) => prev.map((item, i) => (i === idx ? updatedScene : item)));
    setFrames((prev) => {
      const next = [...prev];
      next[idx] = renderedFrame;
      return next;
    });

    return { scene: updatedScene, frame: renderedFrame };
  };

  const generateAllSceneImages = async (
    targetScenes = scenes,
    targetRatio: AiAspectRatio = aspectRatio
  ): Promise<{ scenes: AiScene[]; frames: RenderedSceneFrame[] } | null> => {
    const syncedScenes = flushPendingNarrations(targetScenes);
    if (!syncedScenes.length) {
      setStatusText('Buat naskah terlebih dahulu pada Tahap 1.');
      return null;
    }

    setBusy(true);
    setActivePipelineStage('visuals');
    const ctrl = new AbortController();
    abortControllerRef.current = ctrl;
    setProgressPct(32);
    setProgressLabel(`2/4 · Menggambar adegan AI ${targetRatio} (0/${syncedScenes.length})`);
    setStatusText(`Menghasilkan gambar adegan AI ${targetRatio} sesuai tema & naskah untuk dikonversi ke video…`);

    const nextScenes: AiScene[] = syncedScenes.map((sc) => ({
      ...sc,
      imageStatus: 'generating',
      imageError: undefined,
    }));
    setScenes(nextScenes);

    const nextFrames: RenderedSceneFrame[] = new Array(syncedScenes.length);
    let completed = 0;
    let cursor = 0;

    try {
      const runWorker = async () => {
        while (!ctrl.signal.aborted) {
          const i = cursor++;
          if (i >= syncedScenes.length) break;
          try {
            const res = await generateOneSceneImage(i, syncedScenes, targetRatio, ctrl.signal);
            nextScenes[i] = res.scene;
            nextFrames[i] = res.frame;
          } catch (err) {
            if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted) {
              return;
            }
            const errMsg = err instanceof Error ? err.message : String(err);
            nextScenes[i] = { ...syncedScenes[i], imageStatus: 'error', imageError: errMsg };
            nextFrames[i] = await renderSceneFrame(
              nextScenes[i],
              i,
              syncedScenes.length,
              theme,
              targetRatio
            );
            setScenes((prev) => prev.map((it, idx2) => (idx2 === i ? nextScenes[i] : it)));
            setFrames((prev) => {
              const cp = [...prev];
              cp[i] = nextFrames[i];
              return cp;
            });
          } finally {
            completed++;
            setProgressPct(32 + (completed / syncedScenes.length) * 26);
            setProgressLabel(`2/4 · Gambar adegan ${completed}/${syncedScenes.length}`);
          }
        }
      };

      await Promise.all([runWorker(), runWorker()]);

      if (ctrl.signal.aborted) {
        setStatusText('Pembuatan gambar adegan AI dibatalkan.');
        return null;
      }

      setProgressPct(58);
      setProgressLabel(`2/4 · ${syncedScenes.length} gambar adegan AI siap`);
      setStatusText(
        `${syncedScenes.length} gambar adegan AI ${targetRatio} siap dan langsung terhubung ke pratinjau & render video dengan tema serta voice pilihan Anda.`
      );
      return { scenes: nextScenes, frames: nextFrames };
    } finally {
      if (abortControllerRef.current === ctrl) {
        abortControllerRef.current = null;
      }
      setActivePipelineStage(null);
      setBusy(false);
    }
  };

  const handleSelectAspectRatio = async (nextRatio: AiAspectRatio) => {
    if (nextRatio === aspectRatio || busy) return;
    setPreviewPlaying(false);
    canvasCtxRef.current = null;
    setAspectRatio(nextRatio);
    const nextSpec = getAiAspectRatioSpec(nextRatio);
    if (scenes.length > 0 && frames.length > 0) {
      const syncedScenes = flushPendingNarrations(scenes);
      const refreshed = await Promise.all(
        syncedScenes.map((sc, i) => renderSceneFrame(sc, i, syncedScenes.length, theme, nextRatio))
      );
      setFrames(refreshed);
      setStatusText(
        `Rasio video diubah ke ${nextSpec.label} (${nextSpec.width}×${nextSpec.height}). Semua frame adegan diperbarui otomatis.`
      );
    } else {
      setStatusText(`Rasio video diatur ke ${nextSpec.label} (${nextSpec.width}×${nextSpec.height} · ${nextSpec.shortDesc}).`);
    }
  };

  const handleResetProject = async () => {
    if (busy) return;
    stopVoiceSample();
    setPreviewPlaying(false);
    setPreviewSec(0);
    draftNarrationsRef.current = {};
    voices.forEach((v) => {
      if (v?.url) {
        try {
          URL.revokeObjectURL(v.url);
        } catch {}
      }
    });
    scenes.forEach((sc) => {
      if (sc.customImageUrl && sc.customImageUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(sc.customImageUrl);
        } catch {}
      }
    });
    setTitle('');
    setPrompt('');
    setScenes([]);
    setFrames([]);
    setVoices([]);
    setFinalVideo((prev) => {
      if (prev?.url) {
        try {
          URL.revokeObjectURL(prev.url);
        } catch {}
      }
      return null;
    });
    setProgressPct(0);
    setProgressLabel('');
    await clearAiProjectDraft();
    setStatusText('Draft projek Video AI direset bersih.');
  };

  const synthesizeOneVoice = async (sc: AiScene, signal?: AbortSignal): Promise<AiVoiceTrack> => {
    const route = resolveVideoAiExecution({
      isRunningDesktop,
      runtime: localStatus,
      requestedScriptEngine: aiProvider,
      requestedVoiceEngine: voiceProvider,
      hasActiveCloudKey: isRunningDesktop ? hasActiveDesktopUserKey : true,
      cloudProviderSupportsTts: activeCloudPreset.capabilities.tts,
    });
    const res = await fetch('/api/ai-video/voice', {
      method: 'POST',
      headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        text: sc.narration || sc.visualTitle,
        voiceName,
        style: voiceStyle,
        language,
        clientMode: route.clientMode,
        voiceProvider: route.voiceProvider,
      }),
      signal,
    });
    const data = await readApiJson<{
      audioDataUrl?: string;
      tokenUsage?: { totalTokens?: number };
    }>(
      res,
      'Gagal membuat suara narasi AI.'
    );
    if (!data.audioDataUrl) {
      throw new Error('Gagal membuat suara narasi AI.');
    }
    if (isRunningDesktop && data.tokenUsage) {
      fetchDesktopCloudConfig().then(setDesktopCloudConfig).catch(() => {});
    }
    const resp = await fetch(data.audioDataUrl, { signal });
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const durationSec = await measureAudioDuration(url, sc.durationSec);
    return { url, durationSec, source: 'tts' };
  };

  const handleImportSampleToVoiceStudio = async () => {
    if (!isRunningDesktop || !vsImportConsent || !selectedVoicePreset.previewUrl) return;
    setVsImporting(true);
    setStatusText(`Mengirim sampel ${selectedVoicePreset.shortName} ke VoiceStudio lokal…`);
    try {
      const res = await fetch('/api/voice-studio/import-sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sampleId: selectedVoicePreset.id,
          permissionConfirmed: true,
          clientMode: 'desktop',
        }),
      });
      const data = await readApiJson<{ id?: string; name?: string }>(
        res,
        'Gagal mengimpor sampel ke VoiceStudio.'
      );
      await probeLocalEngines(undefined, true);
      if (data.id) {
        setVoiceName(data.id);
        setVoiceProvider('local_voicestudio');
      }
      setStatusText(`Profil "${data.name || selectedVoicePreset.shortName}" dibuat di VoiceStudio lokal.`);
    } catch (err) {
      setStatusText(err instanceof Error ? err.message : String(err));
    } finally {
      setVsImporting(false);
    }
  };

  const generateAllVoices = async (
    targetScenes = scenes
  ): Promise<{ tracks: Array<AiVoiceTrack | null>; aborted: boolean } | null> => {
    const syncedScenes = flushPendingNarrations(targetScenes);
    if (!syncedScenes.length) return null;
    setBusy(true);
    setActivePipelineStage('voice');
    const ctrl = new AbortController();
    abortControllerRef.current = ctrl;
    const activePreset =
      VOICE_PRESETS.find((vp) => vp.id === voiceName)?.shortName || voiceName;
    setProgressPct(60);
    setProgressLabel(`3/4 · Membuat narasi AI (${activePreset})`);
    setStatusText(`Menghasilkan suara narasi ${activePreset} untuk ${syncedScenes.length} adegan…`);
    let failedCount = 0;
    let completedCount = 0;
    let lastErrorMsg = '';
    try {
      const nextVoices: Array<AiVoiceTrack | null> = new Array(syncedScenes.length)
        .fill(null)
        .map((_, idx) => voices[idx] ?? null);

      const route = resolveVideoAiExecution({
        isRunningDesktop,
        runtime: localStatus,
        requestedScriptEngine: aiProvider,
        requestedVoiceEngine: voiceProvider,
      });
      const concurrency = route.voiceProvider === 'gemini' ? 1 : 3;
      let cursor = 0;
      const runWorker = async () => {
        while (!ctrl.signal.aborted) {
          const i = cursor++;
          if (i >= syncedScenes.length) break;
          if (nextVoices[i]?.url) {
            try {
              URL.revokeObjectURL(nextVoices[i]!.url);
            } catch {}
          }
          try {
            nextVoices[i] = await synthesizeOneVoice(syncedScenes[i], ctrl.signal);
            setVoices([...nextVoices]);
          } catch (err) {
            if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted) {
              return;
            }
            failedCount++;
            lastErrorMsg = err instanceof Error ? err.message : String(err);
            nextVoices[i] = null;
          } finally {
            completedCount++;
            setProgressPct(60 + (completedCount / syncedScenes.length) * 18);
            setProgressLabel(`3/4 · Suara adegan ${completedCount}/${syncedScenes.length}`);
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, syncedScenes.length) }, () => runWorker())
      );

      if (ctrl.signal.aborted) {
        setStatusText('Pembuatan suara narasi dibatalkan.');
        return { tracks: nextVoices, aborted: true };
      }

      setProgressPct(78);
      setProgressLabel('3/4 · Suara narasi AI siap');
      setStatusText(
        failedCount > 0
          ? `Narasi selesai dengan ${failedCount} adegan tanpa suara (${lastErrorMsg || 'coba klik "Suara AI" atau "Rekam Suara" pada adegan tersebut'}).`
          : 'Semua suara narasi siap dirangkai menjadi video.'
      );
      return { tracks: nextVoices, aborted: false };
    } finally {
      if (abortControllerRef.current === ctrl) {
        abortControllerRef.current = null;
      }
      setActivePipelineStage(null);
      setBusy(false);
    }
  };

  const renderFinalVideo = async (
    targetScenes = scenes,
    targetFrames = frames,
    targetVoices = voices
  ) => {
    const syncedScenes = flushPendingNarrations(targetScenes);
    const tl = buildTimeline(syncedScenes, targetFrames, targetVoices);
    if (!tl.length) {
      setStatusText('Selesaikan Tahap 1 dan 2 terlebih dahulu sebelum merender.');
      return;
    }
    setPreviewPlaying(false);
    setBusy(true);
    setActivePipelineStage('render');
    window.paijoDesktop?.setRenderActive?.(true);
    const ctrl = new AbortController();
    abortControllerRef.current = ctrl;
    setProgressPct(80);
    const ffmpegAvailable = Boolean(localStatus?.binaries?.ffmpeg?.available);
    const modeDesc =
      renderEngineMode === 'desktop_ffmpeg' || (renderEngineMode === 'auto' && isRunningDesktop && ffmpegAvailable)
        ? 'FFmpeg Desktop Turbo'
        : renderEngineMode === 'webcodecs_turbo' || (renderEngineMode === 'auto' && isWebCodecsRenderSupported())
          ? 'WebCodecs Turbo'
          : 'MediaRecorder';
    setProgressLabel(`4/4 · Merangkai frame & audio (${modeDesc})`);
    setStatusText(`Merender video AI ${aspectRatio} via ${modeDesc}…`);

    try {
      const result = await renderAiVideo({
        timeline: tl,
        aspectRatio,
        visualEffect,
        transitionStyle,
        includeCaptions,
        captionSettings,
        audioGain: audioGainPct / 100,
        enhanceAudio,
        exportFormat,
        renderEngineMode,
        isDesktop: isRunningDesktop,
        ffmpegAvailable,
        localTierId: isRunningDesktop ? localStatus?.resourcePolicy?.selectedTierId : undefined,
        signal: ctrl.signal,
        onProgress: (pct, sec, tot, speedFactor) => {
          setProgressPct(80 + pct * 0.2);
          const speedTag = speedFactor && speedFactor > 0.2 ? ` (${speedFactor.toFixed(1)}x cepat)` : '';
          setProgressLabel(`4/4 · Merender ${sec.toFixed(1)}s / ${tot.toFixed(1)}s${speedTag}`);
          setPreviewSec(sec);
        },
      });

      const durations = tl.map((s) => s.durationSec);
      const srtText = buildSrtFromScenes(syncedScenes, durations);
      setFinalVideo((prev) => {
        if (prev?.url && prev.url !== result.url) {
          try {
            URL.revokeObjectURL(prev.url);
          } catch {}
        }
        return { ...result, srtText, aspectRatio };
      });

      const slug =
        (title || 'ai-video')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 48) || 'ai-video';
      const filename = `${slug}-${ratioSpec.fileTag}.${result.ext}`;

      const projectTitle = title || 'Video AI Otomatis';
      onRegisterExport({
        id: `ai-${Date.now()}`,
        projectId: `ai-${slug}`,
        projectName: `Video AI · ${projectTitle}`,
        url: result.url,
        filename,
        ext: result.ext,
        rangeText: `0:00-${formatClock(result.durationSec)}`,
        durationSec: result.durationSec,
        sizeBytes: result.sizeBytes,
        label: projectTitle,
        sourceLabel: 'Video AI Otomatis',
        captionText: syncedScenes.map((s) => s.narration).filter(Boolean).slice(0, 2).join(' '),
        aspectRatio,
        renderSpeedFactor: result.renderSpeedFactor,
        createdAt: Date.now(),
      });

      const finalSpeedTag =
        result.renderSpeedFactor >= 1.1
          ? ` · ${result.renderSpeedFactor.toFixed(1)}x real-time (${result.codecLabel || result.engineUsed})`
          : '';
      setProgressPct(100);
      setProgressLabel(`Selesai${finalSpeedTag}`);
      setStatusText(`Video AI berhasil dibuat${finalSpeedTag} dan masuk ke Galeri Hasil Ekspor!`);
    } catch (err) {
      setStatusText(err instanceof Error ? err.message : String(err));
    } finally {
      window.paijoDesktop?.setRenderActive?.(false);
      abortControllerRef.current = null;
      setActivePipelineStage(null);
      setBusy(false);
    }
  };

  const handleRunAll = async () => {
    const sc = await generateScript();
    if (!sc) return;
    const imgRes = await generateAllSceneImages(sc);
    if (!imgRes) return;
    const voiceRes = await generateAllVoices(imgRes.scenes);
    if (voiceRes?.aborted) return;
    const vc = voiceRes?.tracks || new Array(imgRes.scenes.length).fill(null);
    await renderFinalVideo(imgRes.scenes, imgRes.frames, vc);
  };

  const handleSceneImageUpload = async (idx: number, file: File) => {
    const url = URL.createObjectURL(file);
    const nextScenes = scenes.map((sc, i) => {
      if (i !== idx) return sc;
      if (sc.customImageUrl && sc.customImageUrl.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(sc.customImageUrl);
        } catch {}
      }
      return {
        ...sc,
        customImageUrl: url,
        imageSource: 'manual_upload' as const,
        imageStatus: 'ready' as const,
        imageError: undefined,
      };
    });
    setScenes(nextScenes);
    const updatedFrame = await renderSceneFrame(nextScenes[idx], idx, nextScenes.length, theme, aspectRatio);
    setFrames((prev) => {
      const next = [...prev];
      next[idx] = updatedFrame;
      return next;
    });
  };

  const handleToggleMic = async (idx: number) => {
    if (micSceneIdx === idx && micRecorderRef.current) {
      const { recorder, chunks, stream } = micRecorderRef.current;
      micRecorderRef.current = null;
      setMicSceneIdx(null);
      await new Promise<void>((resolve) => {
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size > 0) {
            const url = URL.createObjectURL(blob);
            const dur = await measureAudioDuration(url, scenes[idx]?.durationSec || 5);
            setVoices((prev) => {
              const next = [...prev];
              if (next[idx]?.url) {
                try {
                  URL.revokeObjectURL(next[idx]!.url);
                } catch {}
              }
              next[idx] = { url, durationSec: dur, source: 'microphone' };
              return next;
            });
            setStatusText(`Rekaman suara Adegan ${idx + 1} tersimpan (${dur.toFixed(1)} dtk).`);
          }
          resolve();
        };
        recorder.stop();
      });
      return;
    }

    if (micSceneIdx !== null) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      micRecorderRef.current = { recorder, chunks, stream };
      recorder.start();
      setMicSceneIdx(idx);
      setStatusText(`Merekam mikrofon untuk Adegan ${idx + 1}… klik Stop Rekam setelah selesai.`);
    } catch (err) {
      setStatusText(`Akses mikrofon gagal: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[316px_minmax(0,1fr)] gap-6 items-start">
      {/* Left Sticky AI Video Preview */}
      <aside className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 flex flex-col items-center gap-3 lg:sticky lg:top-20">
        <div className="w-full flex items-center justify-between gap-2 pb-2 border-b border-[#1e3159]">
          <div className="text-xs font-semibold truncate text-[#c7ff55] flex-1">
            {title || trRatio('ai.previewHeader')}
          </div>
          <button
            type="button"
            onClick={() => setMobilePreviewCollapsed((v) => !v)}
            className="lg:hidden px-2 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            {mobilePreviewCollapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                Tampilkan
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                Lipat
              </>
            )}
          </button>
        </div>

        <div className={`w-full flex flex-col items-center gap-3 ${mobilePreviewCollapsed ? 'hidden lg:flex' : ''}`}>
          <canvas
            ref={canvasRef}
            width={ratioSpec.width}
            height={ratioSpec.height}
            style={{ aspectRatio: ratioSpec.cssAspect }}
            className={`w-full bg-[#070e20] border border-[#2a4173] rounded-xl block ${
              aspectRatio === '9:16'
                ? 'max-w-[248px]'
                : aspectRatio === '4:5'
                  ? 'max-w-[276px]'
                  : 'max-w-full'
            }`}
          />

          <div className="text-[11px] font-mono tabular-nums text-[#93a7cc]">
            {ratioSpec.label} · {ratioSpec.width}×{ratioSpec.height} · {ratioSpec.shortDesc}
          </div>

          <div className="w-full space-y-2">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!frames.length}
                onClick={() => {
                  if (previewSec >= totalSec - 0.1) setPreviewSec(0);
                  setPreviewPlaying((p) => !p);
                }}
                className="min-h-[44px] sm:min-h-0 py-2 px-3 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                {previewPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {previewPlaying ? t('studio.pause') : t('ai.previewBtn')}
              </button>
              <button
                type="button"
                disabled={!frames.length}
                onClick={() => {
                  setPreviewPlaying(false);
                  setPreviewSec(0);
                }}
                className="min-h-[44px] sm:min-h-0 py-2 px-3 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] disabled:opacity-40 cursor-pointer"
              >
                {t('ai.startBtn')}
              </button>
            </div>
            <input
              type="range"
              min={0}
              max={1000}
              disabled={!frames.length || totalSec <= 0}
              value={totalSec ? Math.round((previewSec / totalSec) * 1000) : 0}
              onChange={(e) => {
                schedulePreviewScrub((Number(e.target.value) / 1000) * totalSec);
              }}
              className="w-full cursor-pointer disabled:opacity-40"
            />
            <div className="text-[11px] font-mono tabular-nums text-[#93a7cc] text-center">
              {totalSec > 0
                ? `${formatClock(previewSec)} / ${formatClock(totalSec)}`
                : t('ai.previewHint')}
            </div>
          </div>

          {finalVideo && (
            <div className="w-full pt-3 border-t border-[#1e3159] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-bold text-emerald-400">
                <span>
                  {t('ai.finalReady')} ({finalVideo.aspectRatio})
                </span>
                {finalVideo.renderSpeedFactor && finalVideo.renderSpeedFactor >= 1.1 && (
                  <span className="px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-700/60 text-[10px] font-mono tabular-nums">
                    {finalVideo.renderSpeedFactor.toFixed(1)}x cepat
                  </span>
                )}
              </div>
              <video
                src={finalVideo.url}
                controls
                playsInline
                style={{ aspectRatio: getAiAspectRatioSpec(finalVideo.aspectRatio).cssAspect }}
                className="w-full rounded-lg bg-[#040915]"
              />
              <a
                href={finalVideo.url}
                download={`video-ai-${getAiAspectRatioSpec(finalVideo.aspectRatio).fileTag}.${finalVideo.ext}`}
                className="min-h-[44px] sm:min-h-0 w-full py-2 px-3 rounded-lg bg-[#c7ff55] hover:bg-[#d6ff7d] text-[#111507] text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                {t('ai.downloadMb', { mb: (finalVideo.sizeBytes / (1024 * 1024)).toFixed(1) })}
              </a>
              <button
                type="button"
                onClick={() => {
                  const finalSpec = getAiAspectRatioSpec(finalVideo.aspectRatio);
                  const file = new File(
                    [finalVideo.blob],
                    `video-ai-${finalSpec.fileTag}.${finalVideo.ext}`,
                    {
                      type: finalVideo.blob.type || 'video/webm',
                    }
                  );
                  onSendToStudio(file, finalVideo.srtText, title || t('nav.aiVideo'));
                }}
                className="min-h-[44px] sm:min-h-0 w-full py-2 px-3 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white cursor-pointer"
              >
                {t('ai.sendToStudio')}
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Right 4-Stage Pipeline */}
      <div className="space-y-4 min-w-0">
        {/* Guide & Steps */}
        <section className="bg-[#101d3d] border border-[#1e3159] rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#142347] transition-colors"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <BookOpen className="w-4 h-4 text-[#c7ff55] shrink-0" />
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white">
                  {t('ai.guideTitle')}
                </h2>
                <p className="text-xs text-[#93a7cc] truncate">
                  {t('ai.guideSubtitle')}
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-[#dce6f7] inline-flex items-center gap-1 shrink-0 whitespace-nowrap">
              {showGuide ? t('ai.hideGuide') : t('ai.showGuide')}
              {showGuide ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </span>
          </button>

          {showGuide && (
            <div className="px-5 pb-4 pt-2 border-t border-[#1e3159] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-3 space-y-1">
                  <div className="font-bold text-[#c7ff55]">{t('ai.step1Title')}</div>
                  <p className="text-[#b8c7e3] leading-relaxed">{t('ai.step1Desc')}</p>
                </div>
                <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-3 space-y-1">
                  <div className="font-bold text-[#c7ff55]">{t('ai.step2Title')}</div>
                  <p className="text-[#b8c7e3] leading-relaxed">{t('ai.step2Desc')}</p>
                </div>
                <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-3 space-y-1">
                  <div className="font-bold text-[#c7ff55]">{t('ai.step3Title')}</div>
                  <p className="text-[#b8c7e3] leading-relaxed">{trRatio('ai.step3Desc')}</p>
                </div>
                <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-3 space-y-1">
                  <div className="font-bold text-[#c7ff55]">{t('ai.step4Title')}</div>
                  <p className="text-[#b8c7e3] leading-relaxed">{t('ai.step4Desc')}</p>
                </div>
              </div>
              <p className="text-[11.5px] text-[#93a7cc]">{t('ai.guideNote')}</p>
            </div>
          )}
        </section>

        {/* Stage 1: Script */}
        <section className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white">{t('ai.stage1Title')}</h2>
              <p className="text-xs text-[#93a7cc] mt-0.5">{t('ai.stage1Desc')}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(prompt.trim() || scenes.length > 0) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleResetProject()}
                  className="min-h-[44px] sm:min-h-0 px-3 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] disabled:opacity-40 text-xs font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Projek
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={handleRunAll}
                className="min-h-[44px] sm:min-h-0 px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-40 text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Clapperboard className="w-3.5 h-3.5" />
                {t('ai.runAllBtn')}
              </button>
            </div>
          </div>

          {/* Compact Collapsible AI Engine & Hardware Controls */}
          <div className="bg-[#0c1733] border border-[#1e3159] rounded-xl px-3.5 py-2.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#c7ff55] shrink-0" />
                <span className="font-semibold text-white truncate">
                  {isRunningDesktop
                    ? hasActiveDesktopUserKey
                      ? `Mesin AI: Cloud (${activeCloudPreset.shortLabel})`
                      : `Mesin AI: Lokal Optimal`
                    : hasActiveByokKey
                      ? `Mesin AI: Cloud (${byokConfig.activePreset.shortLabel})`
                      : webApiReady
                        ? 'Mesin AI: Default Server Siap'
                        : 'Mesin AI: Butuh API Key'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowAiEngineSettings((v) => !v)}
                className="px-2.5 py-1 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <span>{showAiEngineSettings ? 'Sembunyikan' : 'Atur Mesin & Hardware'}</span>
                {showAiEngineSettings ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {showAiEngineSettings && (
              <div className="pt-2.5 border-t border-[#1e3159] space-y-3">
                {isRunningDesktop ? (
                  <DesktopAiControlPanel
                    localStatus={localStatus}
                    checkingLocal={checkingLocal}
                    aiProvider={aiProvider}
                    voiceProvider={voiceProvider}
                    localModel={localModel}
                    localEndpoint={localEndpoint}
                    onChangeAiProvider={setAiProvider}
                    onChangeVoiceProvider={setVoiceProvider}
                    onChangeLocalModel={setLocalModel}
                    onChangeLocalEndpoint={setLocalEndpoint}
                    onRefreshRuntime={(force) => probeLocalEngines(undefined, Boolean(force))}
                    onStatusMessage={setStatusText}
                    externalCloudConfig={desktopCloudConfig}
                    externalOpenTierTick={desktopTierModalTick}
                    onOpenApiKeyMenu={onOpenApiKeyMenu}
                  />
                ) : (
                  <div className="space-y-3">
                    <AiApiKeyBox
                      defaultOpen
                      onStatusMessage={setStatusText}
                    />
                    <div className="bg-[#070e20] border border-[#1e3159] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Film className="w-4 h-4 text-[#c7ff55] shrink-0" />
                        <span className="text-[11px] text-[#93a7cc]">
                          Profil AI Lokal Desktop:{' '}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWebTierModalOpen(true)}
                        className="px-2.5 py-1.5 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#c7ff55] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <SlidersHorizontal className="w-3 h-3" />
                        Local AI Tier Selector
                      </button>
                    </div>
                  </div>
                )}

                {isRunningDesktop && (
                  <HardwareMonitor
                    pipelineStage={
                      activePipelineStage ?? (previewPlaying ? 'preview' : 'idle')
                    }
                    pipelineStageLabel={
                      activePipelineStage
                        ? progressLabel || 'Memproses Video AI…'
                        : previewPlaying
                          ? `Pratinjau ${aspectRatio} 30 FPS`
                          : 'Siaga'
                    }
                    pipelineBusy={busy || previewPlaying}
                    pipelineProgressPct={progressPct}
                    activeEngineLabel={(() => {
                      const resolved = resolveVideoAiExecution({
                        isRunningDesktop: true,
                        runtime: localStatus,
                        requestedScriptEngine: aiProvider,
                        requestedVoiceEngine: voiceProvider,
                        hasActiveCloudKey: hasActiveDesktopUserKey,
                        cloudProviderSupportsTts: activeCloudPreset.capabilities.tts,
                      });
                      if (resolved.scriptProvider === 'gemini') {
                        return `AI Cloud (${activeCloudPreset.shortLabel})`;
                      }
                      if (resolved.scriptProvider === 'local_ollama') return 'Ollama Lokal';
                      if (resolved.scriptProvider === 'local_openai') return 'LM Studio Lokal';
                      if (resolved.scriptProvider === 'local_builtin') return 'AI Bawaan Desktop';
                      return 'Auto Lokal Desktop';
                    })()}
                    activeModelLabel={
                      hasActiveDesktopUserKey && aiProvider === 'local_auto'
                        ? desktopCloudConfig?.model || byokConfig.prefs.model || activeCloudPreset.defaultModel
                        : localModel || localStatus?.ollama.models[0] || ''
                    }
                    sceneCount={scenes.length}
                    totalDurationSec={totalSec}
                    visualEffect={visualEffect}
                    transitionStyle={transitionStyle}
                    exportFormat={exportFormat}
                    ramCapPct={localStatus?.resourcePolicy?.ramCapPct || 85}
                    activeTierId={
                      localStatus?.resourcePolicy?.selectedTierId || 'tier_optimal_16g_4g'
                    }
                    aspectRatio={aspectRatio}
                    isDesktop={true}
                    onOpenTierSelector={() => setDesktopTierModalTick((v) => v + 1)}
                  />
                )}
              </div>
            )}
          </div>

          {!isRunningDesktop && (
            <LocalAiTierModal
              open={webTierModalOpen}
              onClose={() => setWebTierModalOpen(false)}
              isDesktop={false}
              tiers={[]}
              ramCapPct={85}
              activeTierId={webPreviewTierId}
              activeModel=""
              onApplyTier={(tier, selectedModel) => {
                setWebPreviewTierId(tier.id);
                setStatusText(
                  `Pratinjau Tier AI Lokal: ${tier.shortTierLabel} (${selectedModel}), tersedia langsung di aplikasi Desktop Windows.`
                );
              }}
            />
          )}

          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder={t('ai.promptPlaceholder')}
            className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg p-3 text-xs leading-relaxed focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
          />

          {/* Video Aspect Ratio Selector */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-[11px] font-semibold text-[#b8c7e3]">
                Rasio &amp; Resolusi Video AI
              </label>
              <span className="text-[11px] font-mono tabular-nums text-[#93a7cc]">
                {ratioSpec.width}×{ratioSpec.height} · {ratioSpec.platformHint}
              </span>
            </div>
            <div
              role="group"
              aria-label="Pilih rasio aspek video AI"
              className="grid grid-cols-2 sm:grid-cols-4 gap-2"
            >
              {AI_ASPECT_RATIOS.map((opt) => {
                const selected = aspectRatio === opt.id;
                const boxDims =
                  opt.id === '16:9'
                    ? 'w-5 h-3'
                    : opt.id === '1:1'
                      ? 'w-4 h-4'
                      : opt.id === '4:5'
                        ? 'w-3.5 h-4'
                        : 'w-2.5 h-4';
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={busy}
                    aria-pressed={selected}
                    onClick={() => void handleSelectAspectRatio(opt.id)}
                    className={`rounded-lg border px-2.5 py-2 flex items-center gap-2.5 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                      selected
                        ? 'bg-[#142347] border-[#c7ff55]'
                        : 'bg-[#0c1733] border-[#1e3159] hover:border-[#2a4173]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-6 h-5 flex items-center justify-center shrink-0"
                    >
                      <span
                        className={`block rounded-[2px] border-2 ${boxDims} ${
                          selected ? 'border-[#c7ff55] bg-[#c7ff55]/15' : 'border-[#8ca3cf]'
                        }`}
                      />
                    </span>
                    <span className="min-w-0">
                      <span
                        className={`block text-xs font-mono font-bold leading-tight ${
                          selected ? 'text-[#c7ff55]' : 'text-[#f1f5fc]'
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span className="block text-[10.5px] text-[#93a7cc] truncate">
                        {opt.shortDesc}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="block text-[11px] text-[#b8c7e3] mb-1">
                {t('ai.durationLabel')}
              </label>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
              >
                {DURATION_OPTIONS.map((opt) => (
                  <option key={opt.minutes} value={opt.minutes}>
                    {t(opt.labelKey)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#b8c7e3] mb-1">{t('ai.contentStyle')}</label>
              <select
                value={videoType}
                onChange={(e) => setVideoType(e.target.value)}
                className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
              >
                <option value="general">{t('ai.typeGeneral')}</option>
                <option value="finance">{t('ai.typeFinance')}</option>
                <option value="prehistoric">{t('ai.typeHistory')}</option>
                <option value="pov">{t('ai.typePov')}</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#b8c7e3] mb-1">{t('ai.visualTheme')}</label>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as AiTheme)}
                className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
              >
                <option value="cinematic">{t('ai.themeCinematic')}</option>
                <option value="editorial">{t('ai.themeEditorial')}</option>
                <option value="tech">{t('ai.themeTech')}</option>
                <option value="minimal">{t('ai.themeMinimal')}</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#b8c7e3] mb-1">{t('ai.scriptLanguage')}</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as AppLocale)}
                className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
              >
                {APP_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.nativeName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => generateScript()}
              className="px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
            >
              {t('ai.genScriptBtn')}
            </button>
            <span className="text-xs font-mono tabular-nums text-[#93a7cc]">
              {scenes.length > 0
                ? t('ai.scenesReady', { count: scenes.length, duration: formatClock(totalSec) })
                : t('ai.noScriptYet')}
            </span>
          </div>
        </section>

        {/* Stage 2 & 3: Scene Cards + Visuals + Voice */}
        <section className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white">{t('ai.stage23Title')}</h2>
              <p className="text-[11px] text-[#93a7cc] mt-0.5">
                Gambar adegan otomatis dikonversi ke video akhir sesuai tema, rasio, efek, dan voice pilihan Anda.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {busy && abortControllerRef.current && (
                <button
                  type="button"
                  onClick={() => abortControllerRef.current?.abort()}
                  className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-red-950/50 border border-[#2a4173] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  {t('ai.cancelBtn')}
                </button>
              )}
              <button
                type="button"
                disabled={busy || scenes.length === 0}
                onClick={() => void generateAllSceneImages()}
                className="min-h-[44px] sm:min-h-0 px-3.5 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5" />
                Generate Gambar AI
              </button>
              <button
                type="button"
                disabled={busy || scenes.length === 0}
                onClick={() => generateFrames()}
                className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              >
                {trRatio('ai.renderVisualBtn')}
              </button>
              <button
                type="button"
                disabled={busy || scenes.length === 0}
                onClick={() => generateAllVoices()}
                className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white disabled:opacity-40 cursor-pointer"
              >
                {t('ai.genVoiceBtn')}
              </button>
            </div>
          </div>

          <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
            <div>
              <label className="block text-[11px] text-[#b8c7e3] mb-1">
                Mesin Pembuat Gambar Adegan AI
              </label>
              <select
                value={imageEngineMode}
                onChange={(e) => setImageEngineMode(e.target.value as AiImageEngineMode)}
                className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
              >
                <option value="auto">Auto (AI Vektor + Studio Art Gratis)</option>
                <option value="studio_art">Studio Art Kanvas (Instan &amp; Offline)</option>
                <option value="ai_vector">AI Vektor Grafis (Gemini Teks)</option>
                {isRunningDesktop && (
                  <option value="local_image">Server Gambar Lokal (A1111 / Comfy / OpenAI)</option>
                )}
              </select>
            </div>
            {isRunningDesktop && imageEngineMode === 'local_image' ? (
              <div>
                <label className="block text-[11px] text-[#b8c7e3] mb-1">
                  Endpoint Server Gambar Lokal
                </label>
                <input
                  type="text"
                  value={localImageEndpoint}
                  onChange={(e) => setLocalImageEndpoint(e.target.value)}
                  placeholder="http://127.0.0.1:7860"
                  className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs font-mono"
                />
              </div>
            ) : (
              <div className="text-[11px] text-[#93a7cc] leading-relaxed">
                Otomatis menyesuaikan motif visual naskah, palet tema <strong className="text-[#dce6f7]">{theme}</strong>, dan ukuran rasio <strong className="text-[#dce6f7]">{ratioSpec.width}×{ratioSpec.height}</strong>.
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#b8c7e3] mb-1">{t('ai.voiceCharLabel')}</label>
                <div className="flex items-center gap-2">
                  <select
                    value={voiceName}
                    onChange={(e) => {
                      stopVoiceSample();
                      setVoiceName(e.target.value);
                    }}
                    className="flex-1 min-w-0 bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
                  >
                    {allVoiceOptions.map((vp) => (
                      <option key={vp.id} value={vp.id}>
                        {vp.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={loadingSampleId === selectedVoicePreset.id}
                    onClick={() => void handleToggleVoiceSample(selectedVoicePreset.id)}
                    title={selectedVoicePreset.shortName}
                    className={`px-2.5 py-2 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60 ${
                      playingSampleId === selectedVoicePreset.id
                        ? 'bg-[#c7ff55] text-[#111507] border-[#c7ff55]'
                        : 'bg-[#16264d] hover:bg-[#1e3363] border-[#2a4173] text-[#e4ecfa]'
                    }`}
                  >
                    {loadingSampleId === selectedVoicePreset.id ? (
                      <>
                        <VoiceSampleSpinner />
                        <span>Memuat…</span>
                      </>
                    ) : playingSampleId === selectedVoicePreset.id ? (
                      <>
                        <Square className="w-3 h-3 fill-current" />
                        {t('ai.stopSample')}
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        {t('ai.sampleBtn')}
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-[#b8c7e3] mb-1">{t('ai.speakingStyleLabel')}</label>
                <select
                  value={voiceStyle}
                  onChange={(e) => setVoiceStyle(e.target.value)}
                  className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
                >
                  <option value="Clear, engaging short-form video narrator">{t('ai.styleShorts')}</option>
                  <option value="Energetic, fast-paced YouTube creator">{t('ai.styleEnergetic')}</option>
                  <option value="Calm, warm documentary storyteller">{t('ai.styleCalm')}</option>
                  <option value="Confident professional presenter">{t('ai.stylePro')}</option>
                </select>
              </div>
            </div>

            {/* Toggleable Gallery of All Voice Characters */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowAllVoices((v) => !v)}
                className="text-[11.5px] font-semibold text-[#c7ff55] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>
                  {showAllVoices
                    ? 'Tutup Daftar Suara'
                    : `Lihat Semua Karakter Suara (${allVoiceOptions.length})`}
                </span>
                {showAllVoices ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {showAllVoices && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {allVoiceOptions.map((vp) => {
                  const isSelected = voiceName === vp.id;
                  const isPlaying = playingSampleId === vp.id;
                  const isLoading = loadingSampleId === vp.id;
                  return (
                    <div
                      key={vp.id}
                      className={`rounded-lg border px-3 py-2 flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'bg-[#142347] border-[#c7ff55]'
                          : 'bg-[#0c1733] border-[#1e3159] hover:border-[#2a4173]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (voiceName !== vp.id) {
                            stopVoiceSample();
                            setVoiceName(vp.id);
                          }
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div
                          className={`text-xs font-bold truncate ${
                            isSelected ? 'text-[#c7ff55]' : 'text-white'
                          }`}
                        >
                          {vp.shortName}
                        </div>
                        <div className="text-[11px] text-[#93a7cc] truncate">{vp.roleDesc}</div>
                      </button>
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => {
                          setVoiceName(vp.id);
                          void handleToggleVoiceSample(vp.id);
                        }}
                        aria-label={`${isPlaying ? t('ai.stopSample') : t('ai.sampleBtn')} ${vp.shortName}`}
                        className={`px-2 py-1.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-60 ${
                          isPlaying
                            ? 'bg-[#c7ff55] text-[#111507] border-[#c7ff55]'
                            : 'bg-[#16264d] hover:bg-[#1e3363] border-[#2a4173] text-[#e4ecfa]'
                        }`}
                      >
                        {isLoading ? (
                          <VoiceSampleSpinner />
                        ) : isPlaying ? (
                          <Square className="w-3 h-3 fill-current" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                        <span>
                          {isLoading ? '…' : isPlaying ? t('ai.stopSample') : t('ai.sampleBtn')}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {isRunningDesktop &&
            selectedVoicePreset.previewUrl &&
            (localStatus?.localTts.voiceStudioAvailable || voiceProvider === 'local_voicestudio') && (
              <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <label className="inline-flex items-center gap-2 text-[11px] text-[#dce6f7] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={vsImportConsent}
                    onChange={(e) => setVsImportConsent(e.target.checked)}
                  />
                  <span>{t('ai.vsConsent')}</span>
                </label>
                <button
                  type="button"
                  disabled={!vsImportConsent || vsImporting || busy}
                  onClick={handleImportSampleToVoiceStudio}
                  className="px-3 py-1.5 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-white disabled:opacity-40 cursor-pointer shrink-0"
                >
                  {vsImporting ? 'Mengimpor…' : `${t('ai.vsImportBtn')} (${selectedVoicePreset.shortName})`}
                </button>
              </div>
            )}

          {scenes.length === 0 ? (
            <div className="border border-dashed border-[#2a4173] rounded-lg p-6 text-center text-xs text-[#93a7cc] bg-[#0c1733]">
              {t('ai.emptyScenesHint')}
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {scenes.map((sc, idx) => {
                const frame = frames[idx];
                const voice = voices[idx];
                const isMic = micSceneIdx === idx;
                return (
                  <div
                    key={idx}
                    className={`bg-[#0c1733] border border-[#1e3159] rounded-xl p-3 grid gap-3 items-start ${
                      aspectRatio === '16:9'
                        ? 'grid-cols-[124px_minmax(0,1fr)]'
                        : aspectRatio === '1:1'
                          ? 'grid-cols-[96px_minmax(0,1fr)]'
                          : aspectRatio === '4:5'
                            ? 'grid-cols-[84px_minmax(0,1fr)]'
                            : 'grid-cols-[74px_minmax(0,1fr)]'
                    }`}
                  >
                    <div
                      style={{ aspectRatio: ratioSpec.cssAspect }}
                      className="relative w-full rounded-lg bg-[#070e20] border border-[#2a4173] overflow-hidden flex items-center justify-center text-[10px] text-[#8ca3cf] text-center p-1"
                    >
                      {frame ? (
                        <img src={frame.dataUrl} alt={sc.visualTitle} className="w-full h-full object-cover" />
                      ) : (
                        <span>{t('ai.notRendered')}</span>
                      )}
                      {sc.imageStatus === 'generating' && (
                        <span className="absolute inset-0 bg-[#070e20]/75 flex items-center justify-center text-[10px] font-bold text-[#c7ff55]">
                          Membuat…
                        </span>
                      )}
                    </div>

                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <strong className="text-white truncate">
                            {String(idx + 1).padStart(2, '0')}. {sc.visualTitle}
                          </strong>
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-[#93a7cc]">
                          {sc.timestampLabel} ·{' '}
                          {voice ? `${voice.durationSec.toFixed(1)}s (${voice.source === 'microphone' ? 'Mik' : 'TTS'})` : `${sc.durationSec}s`}
                          {sc.imageSource && (
                            <span className="text-[#c7ff55] font-semibold">
                              {' '}·{' '}
                              {sc.imageSource === 'studio_art'
                                ? 'Studio Art'
                                : sc.imageSource === 'ai_vector'
                                  ? 'AI Vektor'
                                  : sc.imageSource === 'ai_raster'
                                    ? 'AI Gambar'
                                    : sc.imageSource === 'local_image'
                                      ? 'Lokal AI'
                                      : 'Manual'}
                            </span>
                          )}
                        </span>
                      </div>

                      <SceneNarrationInput
                        index={idx}
                        value={sc.narration}
                        onDraftChange={handleNarrationDraftChange}
                        onCommit={handleNarrationCommit}
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busy || sc.imageStatus === 'generating'}
                          onClick={() => void generateOneSceneImage(idx, flushPendingNarrations(scenes))}
                          className="min-h-[44px] sm:min-h-0 px-2.5 py-1 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#c7ff55] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                        >
                          <Wand2 className="w-3 h-3" />
                          {sc.customImageUrl ? 'Buat Ulang Gambar' : 'Gambar AI'}
                        </button>
                        <label className="min-h-[44px] sm:min-h-0 px-2.5 py-1 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#e4ecfa] inline-flex items-center gap-1 cursor-pointer">
                          <ImagePlus className="w-3 h-3" />
                          {frame?.isCustom ? t('ai.replaceImage') : t('ai.uploadImage')}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleSceneImageUpload(idx, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            try {
                              setStatusText(`TTS ${idx + 1}…`);
                              const targetScene = flushPendingNarrations(scenes)[idx] || sc;
                              const tr = await synthesizeOneVoice(targetScene);
                              setVoices((prev) => {
                                const next = [...prev];
                                if (next[idx]?.url) URL.revokeObjectURL(next[idx]!.url);
                                next[idx] = tr;
                                return next;
                              });
                              setStatusText(`TTS ${idx + 1} OK.`);
                            } catch (err) {
                              setStatusText(err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="min-h-[38px] sm:min-h-0 px-2.5 py-1 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#e4ecfa] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
                        >
                          <Volume2 className="w-3 h-3" />
                          {t('ai.sceneVoiceBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleMic(idx)}
                          className={`min-h-[38px] sm:min-h-0 px-2.5 py-1 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                            isMic
                              ? 'bg-red-950/50 border-red-500 text-red-200'
                              : 'bg-[#16264d] hover:bg-[#1e3363] border-[#2a4173] text-[#e4ecfa]'
                          }`}
                        >
                          <Mic className="w-3 h-3" />
                          {isMic ? t('ai.stopRec') : t('ai.recVoice')}
                        </button>
                        {voice && (
                          <audio controls src={voice.url} className="h-7 max-w-[200px]" />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Stage 4: Video Editing & Render */}
        <section className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-white">{trRatio('ai.stage4Title')}</h2>
            <div className="flex items-center gap-2">
              {busy && abortControllerRef.current && (
                <button
                  type="button"
                  onClick={() => abortControllerRef.current?.abort()}
                  className="px-3 py-2 rounded-lg bg-[#16264d] hover:bg-red-950/50 border border-[#2a4173] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  {t('ai.cancelBtn')}
                </button>
              )}
              <button
                type="button"
                disabled={busy || frames.length === 0}
                onClick={() => renderFinalVideo()}
                className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-40 text-[#070e20] text-xs font-bold cursor-pointer"
              >
                {t('ai.renderFinalBtn')}
              </button>
            </div>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-[#e4ecfa]">
                  {t('ai.visualEffect')}
                </label>
                <span className="text-[11px] text-[#93a7cc]">
                  Klik preview video untuk memilih efek
                </span>
              </div>
              <VisualEffectPreviewGrid
                value={visualEffect}
                onChange={setVisualEffect}
                theme={theme}
                aspectRatio={aspectRatio}
                customFrames={frames}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-[#e4ecfa]">
                  {t('ai.transitionLabel')}
                </label>
                <span className="text-[11px] text-[#93a7cc]">
                  Contoh video transisi antar adegan
                </span>
              </div>
              <TransitionPreviewGrid
                value={transitionStyle}
                onChange={setTransitionStyle}
                theme={theme}
                aspectRatio={aspectRatio}
                customFrames={frames}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div>
                <label className="block text-[11px] text-[#b8c7e3] mb-1">
                  {t('ai.audioGain')} (<span className="font-mono">{audioGainPct}%</span>)
                </label>
                <input
                  type="range"
                  min={50}
                  max={180}
                  value={audioGainPct}
                  onChange={(e) => setAudioGainPct(Number(e.target.value))}
                  className="w-full cursor-pointer"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#b8c7e3] mb-1">{t('ai.renderFormat')}</label>
                <select
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                  className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
                >
                  <option value="webm">{t('studio.formatWebm')}</option>
                  <option value="mp4">{t('studio.formatMp4')}</option>
                </select>
              </div>
              <div>
                <label className="flex items-center gap-1 text-[11px] text-[#b8c7e3] mb-1">
                  <Zap className="w-3 h-3 text-[#c7ff55]" />
                  Mesin Render Cepat
                </label>
                <select
                  value={renderEngineMode}
                  onChange={(e) => setRenderEngineMode(e.target.value as AiRenderEngineMode)}
                  className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 text-xs"
                >
                  <option value="auto">
                    Auto ({isRunningDesktop && localStatus?.binaries?.ffmpeg?.available ? 'FFmpeg Desktop' : isWebCodecsRenderSupported() ? 'WebCodecs Turbo' : 'MediaRecorder'})
                  </option>
                  {isRunningDesktop && localStatus?.binaries?.ffmpeg?.available && (
                    <option value="desktop_ffmpeg">FFmpeg Desktop (GPU / x264)</option>
                  )}
                  {isWebCodecsRenderSupported() && (
                    <option value="webcodecs_turbo">WebCodecs Turbo (Non Real-Time)</option>
                  )}
                  <option value="realtime_recorder">MediaRecorder (1x Real-Time)</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap gap-5">
              <label className="inline-flex items-center gap-2 text-xs text-[#dce6f7] cursor-pointer">
                <input
                  type="checkbox"
                  checked={enhanceAudio}
                  onChange={(e) => setEnhanceAudio(e.target.checked)}
                />
                <span>{t('ai.enhanceAudio')}</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[#dce6f7] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCaptions}
                  onChange={(e) => setIncludeCaptions(e.target.checked)}
                />
                <span>{t('ai.includeCaptions')}</span>
              </label>
            </div>
            {includeCaptions && (
              <button
                type="button"
                onClick={() => setShowCaptionCustomization((v) => !v)}
                className="text-xs font-semibold text-[#c7ff55] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{showCaptionCustomization ? 'Tutup Gaya Subtitle' : 'Sesuaikan Font & Gaya Subtitle'}</span>
                {showCaptionCustomization ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>

          {includeCaptions && showCaptionCustomization && (
            <CaptionStylePanel
              compact
              settings={captionSettings}
              onChange={onChangeCaptionSettings}
              onFontReady={handleFontReady}
            />
          )}

          {progressPct > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[#dce6f7] truncate">{progressLabel}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {busy && abortControllerRef.current && (
                    <button
                      type="button"
                      onClick={() => abortControllerRef.current?.abort()}
                      className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-red-950/50 border border-[#2a4173] text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Square className="w-2.5 h-2.5 fill-current" />
                      {t('ai.cancelBtn')}
                    </button>
                  )}
                  <span className="font-mono tabular-nums font-bold text-[#c7ff55]">
                    {Math.round(progressPct)}%
                  </span>
                </div>
              </div>
              <div className="h-1.5 bg-[#1a2d59] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#ff6b00] transition-all duration-150"
                  style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
                />
              </div>
            </div>
          )}

          <div className="text-xs text-[#b8c7e3]">{statusText || trRatio('ai.statusInitial')}</div>
        </section>
      </div>
    </div>
  );
}
