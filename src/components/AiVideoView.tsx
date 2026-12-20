import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Download,
  FileText,
  Film,
  ImagePlus,
  Maximize2,
  Mic,
  Minimize2,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Share2,
  SlidersHorizontal,
  Square,
  Subtitles,
  Trash2,
  Type,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  Zap,
} from 'lucide-react';
import type {
  AiAspectRatio,
  AiImageEngineMode,
  AiImageStyle,
  AiRenderEngineMode,
  AiScene,
  AiTheme,
  AiTransitionStyle,
  AiVisualEffect,
  AiVoiceTrack,
  CaptionSettings,
  ExportFormat,
  ExportResolution,
  ExportedClipRecord,
  HookOverlaySettings,
  SubtitleCue,
  SubtitlePosition,
} from '../types/clipper';
import { useTranslation } from '../i18n/LanguageContext';
import { localizeServerMessage } from '../i18n/serverMessageLocalizer';
import { APP_LANGUAGES, translate, type AppLocale } from '../i18n/translations';
import {
  AI_ASPECT_RATIOS,
  EXPORT_RESOLUTIONS,
  buildTimeline,
  getAiAspectRatioSpec,
  measureAudioDuration,
  renderAiVideo,
  renderSceneFrame,
  renderTimelineFrame,
  type RenderedSceneFrame,
} from '../utils/aiPipeline';
import { drawHookOverlay } from '../utils/canvasRenderer';
import { ensureFontLoaded, FONT_CATALOG, HIGHLIGHT_SWATCHES } from '../utils/fontCatalog';
import { resolveEffectiveHookOverlay } from '../utils/introTypography';
import { buildSrtFromScenes, formatClock } from '../utils/subtitles';
import { readApiJson } from '../utils/safeApiJson';
import { getByokFetchHeaders, getProviderPreset, useByokAiConfig } from '../utils/byokStore';
import {
  DESKTOP_CLOUD_UPDATED_EVENT,
  detectLocalAiRuntime,
  fetchDesktopCloudConfig,
  isDesktopRuntime,
  resolveVideoAiExecution,
  validateAiVideoScriptDraft,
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
import { IntroTypographyPanel } from './IntroTypographyPanel';
import { LocalAiTierModal } from './LocalAiTierModal';
import { NleTimeline, type NleTitleBlock, type NleVideoBlock } from './NleTimeline';
import {
  TransitionPreviewGrid,
  VisualEffectPreviewGrid,
  VoiceSampleSpinner,
} from './EffectPreviewCards';
import { generateAutoSceneVisual } from '../utils/sceneArtGenerator';
import { parseCustomScriptToScenes } from '../utils/customScriptParser';
import { clearAiProjectDraft, loadAiProjectDraft, saveAiProjectDraft } from '../utils/aiProjectDb';
import {
  generateAndroidLocalScript,
  getAndroidSafeWorkerConcurrency,
  isAndroidLocalRuntime,
  loadAndroidLocalPrefs,
  saveAndroidLocalPrefs,
  synthesizeAndroidLocalSpeechWav,
} from '../utils/androidLocalAi';
import {
  canNativeShareFiles,
  getMobileSafeExportDimensions,
  shareBlobWithNativeSheet,
} from '../utils/mobilePlatform';
import { isWebCodecsRenderSupported } from '../utils/webcodecsRenderer';

interface AiVideoViewProps {
  captionSettings: CaptionSettings;
  onChangeCaptionSettings: (patch: Partial<CaptionSettings>) => void;
  hookOverlay: HookOverlaySettings;
  onChangeHookOverlay: (patch: Partial<HookOverlaySettings>) => void;
  onRegisterExport: (record: ExportedClipRecord) => void;
  onSendToStudio: (file: File, srtText: string, title: string) => void;
  onOpenApiKeyMenu?: () => void;
}

type AiRightTab = 'inspector' | 'captions' | 'pipeline';
type AiLeftRailTool = 'scenes' | 'typography' | 'captions' | 'audio' | 'effects';
type SceneFilterMode = 'all' | 'voiced' | 'custom_art';
type ZoomSetting = 'fit' | '0.75' | '1' | '1.25';

interface AiHistorySnapshot {
  title: string;
  prompt: string;
  aspectRatio: AiAspectRatio;
  theme: AiTheme;
  visualEffect: AiVisualEffect;
  transitionStyle: AiTransitionStyle;
  audioGainPct: number;
  enhanceAudio: boolean;
  includeCaptions: boolean;
  scenes: AiScene[];
}

const SWATCH_KEY_MAP: Record<string, string> = {
  '#c7ff55': 'lime',
  '#ffe45c': 'gold',
  '#38bdf8': 'cyan',
  '#ff6ad5': 'pink',
  '#ff5436': 'coral',
  '#ffffff': 'white',
};

const VOICE_PRESETS: Array<{
  id: string;
  shortName: string;
  roleKey?: string;
  roleFallback: string;
  previewUrl?: string;
}> = [
  {
    id: 'ricky',
    shortName: 'Ricky',
    roleKey: 'ai.voiceRole.ricky',
    roleFallback: 'Soft & Authentic (ID)',
    previewUrl: '/assets/aistudio/voice_preview_ricky_-_soft___authentic_indonesian_e1eddf78.mp3',
  },
  {
    id: 'sikedewo',
    shortName: 'Sikedewo',
    roleKey: 'ai.voiceRole.sikedewo',
    roleFallback: 'Tender, Calm & Clear (ID)',
    previewUrl: '/assets/aistudio/voice_preview_sikedewo_-_tender__calm_and_clear_67f5636e.mp3',
  },
  {
    id: 'bima',
    shortName: 'Bima',
    roleKey: 'ai.voiceRole.bima',
    roleFallback: 'Authoritative (ID)',
    previewUrl: '/assets/aistudio/voice_preview_bima_dokumenter.mp3',
  },
  {
    id: 'sari',
    shortName: 'Sari',
    roleKey: 'ai.voiceRole.sari',
    roleFallback: 'Clear & Persuasive (ID)',
    previewUrl: '/assets/aistudio/voice_preview_sari_ceria.mp3',
  },
  {
    id: 'dimas',
    shortName: 'Dimas',
    roleKey: 'ai.voiceRole.dimasNews',
    roleFallback: 'News & Fast Hook (ID)',
    previewUrl: '/assets/aistudio/voice_preview_dimas_berita.mp3',
  },
  {
    id: 'maya',
    shortName: 'Maya',
    roleKey: 'ai.voiceRole.maya',
    roleFallback: 'Warm Storytelling (ID)',
    previewUrl: '/assets/aistudio/voice_preview_maya_sinematik.mp3',
  },
  {
    id: 'arjun',
    shortName: 'Arjun',
    roleKey: 'ai.voiceRole.arjun',
    roleFallback: 'Deep Podcast (ID)',
    previewUrl: '/assets/aistudio/voice_preview_arjun_podcast.mp3',
  },
  {
    id: 'nadia',
    shortName: 'Nadia',
    roleKey: 'ai.voiceRole.nadia',
    roleFallback: 'Educational Clear (ID)',
    previewUrl: '/assets/aistudio/voice_preview_nadia_edukasi.mp3',
  },
  {
    id: 'todd',
    shortName: 'Todd',
    roleKey: 'ai.voiceRole.todd',
    roleFallback: 'Clear, Engaging & Educational',
    previewUrl: '/assets/aistudio/voice_preview_todd_-_clear__engaging_and_educational_1be6d861.mp3',
  },
  {
    id: 'nichalia',
    shortName: 'Nichalia Schwartz',
    roleKey: 'ai.voiceRole.nichalia',
    roleFallback: 'Bright & Friendly',
    previewUrl: '/assets/aistudio/voice_preview_nichalia_schwartz_-_bright_and_friendly_0cd738b6.mp3',
  },
  {
    id: 'Kore',
    shortName: 'Kore',
    roleKey: 'ai.voiceRole.kore',
    roleFallback: 'Natural & Clear',
  },
  {
    id: 'Puck',
    shortName: 'Puck',
    roleKey: 'ai.voiceRole.puck',
    roleFallback: 'Bright & Energetic',
  },
  {
    id: 'Charon',
    shortName: 'Charon',
    roleKey: 'ai.voiceRole.charon',
    roleFallback: 'Deep & Authoritative',
  },
  {
    id: 'Fenrir',
    shortName: 'Fenrir',
    roleKey: 'ai.voiceRole.fenrir',
    roleFallback: 'Assertive & Crisp',
  },
  {
    id: 'Zephyr',
    shortName: 'Zephyr',
    roleKey: 'ai.voiceRole.zephyr',
    roleFallback: 'Calm & Warm',
  },
  {
    id: 'Aoede',
    shortName: 'Aoede',
    roleKey: 'ai.voiceRole.aoede',
    roleFallback: 'Expressive & Lyrical',
  },
  {
    id: 'Orus',
    shortName: 'Orus',
    roleKey: 'ai.voiceRole.orus',
    roleFallback: 'Firm & Confident',
    previewUrl: '/assets/aistudio/voice_preview_orus.mp3',
  },
];

const VOICE_STYLE_OPTIONS: Array<{ value: string; fallbackLabelId: string; fallbackLabelEn: string }> = [
  {
    value: 'original',
    fallbackLabelId: 'Gaya Asli (Original)',
    fallbackLabelEn: 'Original Voice Style',
  },
  {
    value: 'Calm, warm documentary storyteller',
    fallbackLabelId: 'Storytelling Hangat',
    fallbackLabelEn: 'Warm Storytelling',
  },
  {
    value: 'Clear, engaging short-form video narrator',
    fallbackLabelId: 'Narator Shorts Jernih',
    fallbackLabelEn: 'Clear Shorts Narrator',
  },
  {
    value: 'Bright, friendly and engaging host',
    fallbackLabelId: 'Cerah, Ramah & Energik',
    fallbackLabelEn: 'Bright, Friendly & Engaging',
  },
  {
    value: 'Energetic, fast-paced YouTube creator',
    fallbackLabelId: 'Kreator Cepat & Energik',
    fallbackLabelEn: 'Energetic YouTube Creator',
  },
  {
    value: 'Confident professional presenter',
    fallbackLabelId: 'Presenter Profesional',
    fallbackLabelEn: 'Professional Presenter',
  },
];

function getShortStyleLabel(style: string, lang: AppLocale): string {
  const match = VOICE_STYLE_OPTIONS.find((opt) => opt.value === style);
  if (match) {
    return lang === 'id' ? match.fallbackLabelId : match.fallbackLabelEn;
  }
  return style.slice(0, 28);
}

function buildStylePreviewText(shortName: string, style: string, lang: AppLocale): string {
  const isId = lang === 'id';
  if (!style || style === 'original') {
    return isId
      ? `Halo, saya ${shortName}. Ini adalah contoh suara asli saya dengan pembawaan yang natural dan jernih.`
      : `Hello, I'm ${shortName}. This is my original voice sample with a natural, clear delivery.`;
  }
  if (/energetic|fast/i.test(style)) {
    return isId
      ? `Halo semuanya, saya ${shortName}! Hari ini kita bahas fakta seru yang bakal bikin kamu langsung terkejut.`
      : `Hey everyone, I'm ${shortName}! Today we're diving into a wild fact that's going to blow your mind.`;
  }
  if (/bright|friendly/i.test(style)) {
    return isId
      ? `Hai, saya ${shortName}! Senang banget bisa menemani kamu hari ini. Yuk, kita mulai ceritanya sekarang.`
      : `Hi there, I'm ${shortName}! So happy to be here with you today. Let's jump right into the story!`;
  }
  if (/professional|presenter/i.test(style)) {
    return isId
      ? `Selamat datang, saya ${shortName}. Pada laporan kali ini, kita akan membahas poin penting secara jelas dan terstruktur.`
      : `Welcome, I'm ${shortName}. In this briefing, we will break down the key facts clearly and concisely.`;
  }
  if (/short-form/i.test(style)) {
    return isId
      ? `Tahukah kamu? Saya ${shortName}, dan dalam satu menit ini kita kupas tuntas intinya dengan cepat.`
      : `Did you know? I'm ${shortName}, and in under a minute, here is the exact breakdown you need.`;
  }
  if (/calm|warm|storyteller|documentary/i.test(style)) {
    return isId
      ? `Halo, saya ${shortName}. Pada malam yang tenang ini, ada sebuah kisah menarik yang jarang diketahui banyak orang.`
      : `Hello, I'm ${shortName}. On a quiet night like this, there is a remarkable story very few people ever hear.`;
  }
  return translate(lang, 'ai.voiceSampleGreeting', { name: shortName });
}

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
  hookOverlay,
  onChangeHookOverlay,
  onRegisterExport,
  onSendToStudio,
  onOpenApiKeyMenu,
}: AiVideoViewProps) {
  const { t, locale } = useTranslation();
  const byokConfig = useByokAiConfig();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const canvasStageRef = useRef<HTMLDivElement>(null);
  const promptInputRef = useRef<HTMLTextAreaElement>(null);
  const audioInspectorRef = useRef<HTMLDivElement>(null);
  const effectsSectionRef = useRef<HTMLDivElement>(null);
  const introTypoSectionRef = useRef<HTMLDivElement>(null);
  const micRecorderRef = useRef<{ recorder: MediaRecorder; chunks: BlobPart[]; stream: MediaStream } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const voiceSampleAudioRef = useRef<HTMLAudioElement | null>(null);

  const [rightTab, setRightTab] = useState<AiRightTab>('pipeline');
  const [leftRail, setLeftRail] = useState<AiLeftRailTool>('scenes');
  const [sceneFilter, setSceneFilter] = useState<SceneFilterMode>('all');
  const [sceneSearch, setSceneSearch] = useState('');
  const [selectedSceneIdx, setSelectedSceneIdx] = useState(0);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [selectedCueIndex, setSelectedCueIndex] = useState<number | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [previewZoom, setPreviewZoom] = useState<ZoomSetting>('fit');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPreviewFsFallback, setIsPreviewFsFallback] = useState(false);
  const [isWorkspaceFullscreen, setIsWorkspaceFullscreen] = useState(false);
  const [isWorkspaceFsFallback, setIsWorkspaceFsFallback] = useState(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [sharingFinalVideo, setSharingFinalVideo] = useState(false);

  const [prompt, setPrompt] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(5);
  const [language, setLanguage] = useState<AppLocale>(locale);
  const [theme, setTheme] = useState<AiTheme>('cinematic');
  const [videoType, setVideoType] = useState('general');
  const [aspectRatio, setAspectRatio] = useState<AiAspectRatio>('9:16');
  const [imageEngineMode, setImageEngineMode] = useState<AiImageEngineMode>('auto');
  const [imageStyle, setImageStyle] = useState<AiImageStyle>('stickman');
  const [localImageEndpoint, setLocalImageEndpoint] = useState('http://127.0.0.1:7860');
  const [renderEngineMode, setRenderEngineMode] = useState<AiRenderEngineMode>('auto');
  const [showGuide, setShowGuide] = useState(false);
  const [showAiEngineSettings, setShowAiEngineSettings] = useState(false);
  const [showAllVoices, setShowAllVoices] = useState(false);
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
  const isRunningAndroid = !isRunningDesktop && isAndroidLocalRuntime();
  const hasLocalAiRuntime = isRunningDesktop || isRunningAndroid;
  const initialAndroidPrefs = isRunningAndroid ? loadAndroidLocalPrefs() : null;

  const [voiceName, setVoiceName] = useState('ricky');
  const [voiceStyle, setVoiceStyle] = useState('original');
  const [playingSampleId, setPlayingSampleId] = useState<string | null>(null);
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null);
  const [samplePreviewMeta, setSamplePreviewMeta] = useState<{
    voiceId: string;
    label: string;
    engineUsed?: string;
    isDb?: boolean;
  } | null>(null);
  const [previewDbMap, setPreviewDbMap] = useState<
    Record<string, { url: string; engineUsed?: string }>
  >({});
  const voiceSampleCacheRef = useRef<Map<string, { url: string; engineUsed?: string }>>(new Map());

  const [aiProvider, setAiProvider] = useState<ScriptEngineId>(
    hasLocalAiRuntime ? initialAndroidPrefs?.aiProvider || 'local_auto' : 'gemini'
  );
  const [voiceProvider, setVoiceProvider] = useState<VoiceEngineId>(
    hasLocalAiRuntime ? 'local_auto' : 'gemini'
  );
  const [localModel, setLocalModel] = useState(initialAndroidPrefs?.localModel || '');
  const [localEndpoint, setLocalEndpoint] = useState(initialAndroidPrefs?.localEndpoint || '');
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

  useEffect(() => {
    if (!isRunningAndroid) return;
    saveAndroidLocalPrefs({
      localModel: localModel.trim() || undefined,
      localEndpoint: localEndpoint.trim() || undefined,
      aiProvider,
    });
  }, [isRunningAndroid, localModel, localEndpoint, aiProvider]);

  const probeLocalEngines = useCallback(
    async (endpointOverride?: string, forceRefresh = false) => {
      setCheckingLocal(true);
      try {
        const report = await detectLocalAiRuntime({
          endpoint: (endpointOverride ?? localEndpointRef.current).trim() || undefined,
          forceRefresh,
        });
        setWebApiReady(Boolean(report.cloudGemini?.available));
        if (report.isDesktop || report.isAndroid) {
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

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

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
    const base = VOICE_PRESETS.map((vp) => {
      const roleDesc = vp.roleKey
        ? t(vp.roleKey as Parameters<typeof t>[0])
        : vp.roleFallback;
      return {
        ...vp,
        roleDesc,
        label: `${vp.shortName} · ${roleDesc}`,
        isVoiceStudioProfile: false,
      };
    });
    if (!isRunningDesktop || !vsProfiles.length) return base;
    const extras = vsProfiles
      .filter((p) => !VOICE_PRESETS.some((vp) => vp.id === p.id))
      .map((p) => ({
        id: p.id,
        shortName: p.name,
        roleDesc: t('ai.voiceStudioProfileLabel'),
        label: `VoiceStudio · ${p.name}`,
        previewUrl: undefined,
        isVoiceStudioProfile: true,
      }));
    return [...base, ...extras];
  }, [isRunningDesktop, vsProfiles, t]);

  const selectedVoicePreset =
    allVoiceOptions.find((vp) => vp.id === voiceName) || allVoiceOptions[0];

  const [visualEffect, setVisualEffect] = useState<AiVisualEffect>('kenburns');
  const [transitionStyle, setTransitionStyle] = useState<AiTransitionStyle>('fade');
  const [audioGainPct, setAudioGainPct] = useState(105);
  const [enhanceAudio, setEnhanceAudio] = useState(true);
  const [includeCaptions, setIncludeCaptions] = useState(true);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('webm');
  const [exportResolution, setExportResolution] = useState<ExportResolution>('1080p');
  const exportDims = useMemo(
    () => getMobileSafeExportDimensions(aspectRatio, exportResolution),
    [aspectRatio, exportResolution]
  );

  const [title, setTitle] = useState('');
  const [introTitle, setIntroTitle] = useState('');
  const [scenes, setScenes] = useState<AiScene[]>([]);
  const [frames, setFrames] = useState<RenderedSceneFrame[]>([]);
  const [voices, setVoices] = useState<Array<AiVoiceTrack | null>>([]);
  const [busy, setBusy] = useState(false);
  const [activePipelineStage, setActivePipelineStage] =
    useState<Exclude<AiPipelineStage, 'idle' | 'preview'> | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [statusText, setStatusText] = useState('');
  const [micSceneIdx, setMicSceneIdx] = useState<number | null>(null);
  const [isSaved, setIsSaved] = useState(true);

  const [undoStack, setUndoStack] = useState<AiHistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<AiHistorySnapshot[]>([]);

  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewSec, setPreviewSec] = useState(0);
  const [previewMuted, setPreviewMuted] = useState(false);

  const [scriptInputMode, setScriptInputMode] = useState<'idea' | 'custom'>('idea');
  const [customScriptText, setCustomScriptText] = useState('');
  const [customScriptTitle, setCustomScriptTitle] = useState('');
  const [showParsedPreview, setShowParsedPreview] = useState(false);
  const customScriptFileInputRef = useRef<HTMLInputElement | null>(null);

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
  const displayTimeline = useMemo(() => {
    if (timeline.length > 0) return timeline;
    let cursor = 0;
    return scenes.map((sc, i) => {
      const voice = voices[i] || null;
      const dur = Math.max(sc.durationSec || 5, voice ? voice.durationSec + 0.35 : 0);
      const startSec = cursor;
      const endSec = cursor + dur;
      cursor = endSec;
      return {
        index: i,
        scene: sc,
        voice,
        startSec,
        endSec,
        durationSec: dur,
      };
    });
  }, [timeline, scenes, voices]);
  const totalSec = timeline[timeline.length - 1]?.endSec || 0;
  const hasAnyVoice = useMemo(() => voices.some((v) => Boolean(v?.url)), [voices]);
  const activePreviewTotalSec =
    totalSec > 0 ? totalSec : displayTimeline[displayTimeline.length - 1]?.endSec || 0;
  const canPreviewPlay =
    timeline.length > 0 || (displayTimeline.length > 0 && hasAnyVoice);
  const parsedCustomScript = useMemo(
    () =>
      parseCustomScriptToScenes(customScriptText, {
        title: customScriptTitle,
        theme,
        aspectRatio,
        language,
      }),
    [customScriptText, customScriptTitle, theme, aspectRatio, language]
  );
  const resolvedHookOverlay = useMemo(
    () => resolveEffectiveHookOverlay(hookOverlay),
    [hookOverlay]
  );
  const displayTotalSec = Math.max(
    1,
    totalSec ||
      displayTimeline[displayTimeline.length - 1]?.endSec ||
      Math.ceil(resolvedHookOverlay.startSec + resolvedHookOverlay.durationSec + 2)
  );
  const effectiveIntroTitle =
    introTitle.trim() || title.trim() || hookOverlay.customTitle?.trim() || prompt.trim().slice(0, 64);
  const handleFontReady = useCallback(() => setFontTick((v) => v + 1), []);

  useEffect(() => {
    if (!hookOverlay.enabled) return;
    let active = true;
    const resolved = resolveEffectiveHookOverlay(hookOverlay);
    ensureFontLoaded(resolved.fontFamily, false, '800').then(() => {
      if (active) setFontTick((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [hookOverlay]);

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
  const pipelineCancelledRef = useRef(false);

  // Synchronized WebAudio timeline preview engine refs
  const previewAudioCtxRef = useRef<AudioContext | null>(null);
  const previewMasterGainRef = useRef<GainNode | null>(null);
  const previewAudioBufferCacheRef = useRef<Map<string, AudioBuffer>>(new Map());
  const previewFailedDecodeUrlsRef = useRef<Set<string>>(new Set());
  const previewActiveSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const previewFallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const previewFallbackSegIdxRef = useRef<number>(-1);
  const previewAudioGainRef = useRef(audioGainPct);
  previewAudioGainRef.current = audioGainPct;
  const previewMutedRef = useRef(previewMuted);
  previewMutedRef.current = previewMuted;

  const stopPreviewAudio = useCallback(() => {
    for (const src of previewActiveSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {}
    }
    previewActiveSourcesRef.current = [];
    if (previewFallbackAudioRef.current) {
      try {
        previewFallbackAudioRef.current.pause();
      } catch {}
      previewFallbackAudioRef.current = null;
    }
    previewFallbackSegIdxRef.current = -1;
  }, []);

  const ensurePreviewAudioCtx = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!previewAudioCtxRef.current || previewAudioCtxRef.current.state === 'closed') {
      previewAudioCtxRef.current = new AudioCtx();
    }
    const ctx = previewAudioCtxRef.current;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }, []);

  // Pre-decode voice clips into AudioBuffers so pressing Play starts with instant, sample-accurate audio
  useEffect(() => {
    const activeUrls = new Set(voices.map((v) => v?.url).filter((u): u is string => Boolean(u)));
    for (const cachedUrl of Array.from(previewAudioBufferCacheRef.current.keys())) {
      if (!activeUrls.has(cachedUrl)) {
        previewAudioBufferCacheRef.current.delete(cachedUrl);
      }
    }
    for (const failedUrl of Array.from(previewFailedDecodeUrlsRef.current.values())) {
      if (!activeUrls.has(failedUrl)) {
        previewFailedDecodeUrlsRef.current.delete(failedUrl);
      }
    }
    if (!activeUrls.size) return;

    let cancelled = false;
    const decodeMissing = async () => {
      const ctx = ensurePreviewAudioCtx();
      if (!ctx) return;
      for (const url of activeUrls) {
        if (cancelled) return;
        if (
          previewAudioBufferCacheRef.current.has(url) ||
          previewFailedDecodeUrlsRef.current.has(url)
        ) {
          continue;
        }
        try {
          const res = await fetch(url);
          const raw = await res.arrayBuffer();
          if (cancelled) return;
          const decoded = await ctx.decodeAudioData(raw.slice(0));
          if (!cancelled) {
            previewAudioBufferCacheRef.current.set(url, decoded);
          }
        } catch {
          previewFailedDecodeUrlsRef.current.add(url);
        }
      }
    };
    void decodeMissing();
    return () => {
      cancelled = true;
    };
  }, [voices, ensurePreviewAudioCtx]);

  // Smooth live volume & mute control during timeline preview playback
  useEffect(() => {
    const gainNode = previewMasterGainRef.current;
    const ctx = previewAudioCtxRef.current;
    if (!gainNode || !ctx || ctx.state === 'closed') return;
    const target = previewMuted ? 0 : Math.max(0.1, Math.min(2, audioGainPct / 100));
    try {
      gainNode.gain.setTargetAtTime(target, ctx.currentTime, 0.025);
    } catch {
      gainNode.gain.value = target;
    }
  }, [audioGainPct, previewMuted]);

  const drawVoiceOnlySceneFrame = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      W: number,
      H: number,
      segs: typeof displayTimeline,
      sec: number
    ) => {
      const seg =
        segs.find((s) => sec >= s.startSec && sec < s.endSec) ||
        segs[segs.length - 1];
      ctx.fillStyle = '#070e20';
      ctx.fillRect(0, 0, W, H);
      if (!seg) return;

      const grad = ctx.createRadialGradient(
        W * 0.5,
        H * 0.42,
        Math.min(W, H) * 0.08,
        W * 0.5,
        H * 0.5,
        Math.max(W, H) * 0.72
      );
      grad.addColorStop(0, '#13254f');
      grad.addColorStop(1, '#050a18');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      const pad = Math.round(Math.min(W, H) * 0.06);
      ctx.strokeStyle = '#1e3159';
      ctx.lineWidth = 2;
      ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);

      const badgePx = Math.max(13, Math.round(Math.min(W, H) * 0.022));
      ctx.fillStyle = '#c7ff55';
      ctx.font = `700 ${badgePx}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      const tsText = seg.scene.timestampLabel || `${formatClock(seg.startSec)} - ${formatClock(seg.endSec)}`;
      ctx.fillText(
        `${locale === 'id' ? 'ADEGAN' : 'SCENE'} ${seg.index + 1} · ${tsText}`,
        W / 2,
        Math.round(H * 0.34)
      );

      const titlePx = Math.max(20, Math.round(Math.min(W, H) * 0.04));
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${titlePx}px "Plus Jakarta Sans", sans-serif`;
      const maxTextW = W - pad * 3;
      const wrapDraw = (text: string, startY: number, lineH: number, maxLines: number) => {
        const words = text.split(/\s+/).filter(Boolean);
        const lines: string[] = [];
        let cur = '';
        for (const w of words) {
          const test = cur ? `${cur} ${w}` : w;
          if (ctx.measureText(test).width > maxTextW && cur) {
            lines.push(cur);
            cur = w;
            if (lines.length >= maxLines - 1) break;
          } else {
            cur = test;
          }
        }
        if (cur && lines.length < maxLines) lines.push(cur);
        lines.forEach((ln, idx) => ctx.fillText(ln, W / 2, startY + idx * lineH));
      };
      wrapDraw(seg.scene.visualTitle || `Adegan ${seg.index + 1}`, Math.round(H * 0.42), Math.round(titlePx * 1.28), 3);

      const narPx = Math.max(14, Math.round(Math.min(W, H) * 0.025));
      ctx.fillStyle = '#b8c7e3';
      ctx.font = `500 ${narPx}px "Plus Jakarta Sans", sans-serif`;
      wrapDraw(seg.scene.narration || '', Math.round(H * 0.6), Math.round(narPx * 1.45), 4);

      if (hookOverlay.enabled) {
        drawHookOverlay(
          ctx,
          W,
          H,
          effectiveIntroTitle || t('introTypo.samplePreviewTitle'),
          sec,
          hookOverlay
        );
      }
    },
    [effectiveIntroTitle, hookOverlay, locale, t]
  );

  const captureSnapshot = useCallback(
    (): AiHistorySnapshot => ({
      title,
      prompt,
      aspectRatio,
      theme,
      visualEffect,
      transitionStyle,
      audioGainPct,
      enhanceAudio,
      includeCaptions,
      scenes: scenesRef.current.map((s) => ({ ...s })),
    }),
    [
      title,
      prompt,
      aspectRatio,
      theme,
      visualEffect,
      transitionStyle,
      audioGainPct,
      enhanceAudio,
      includeCaptions,
    ]
  );

  const pushHistory = useCallback(() => {
    setUndoStack((prev) => [...prev.slice(-19), captureSnapshot()]);
    setRedoStack([]);
    setIsSaved(false);
  }, [captureSnapshot]);

  const applySnapshot = useCallback(async (snap: AiHistorySnapshot) => {
    setTitle(snap.title);
    setPrompt(snap.prompt);
    setAspectRatio(snap.aspectRatio);
    setTheme(snap.theme);
    setVisualEffect(snap.visualEffect);
    setTransitionStyle(snap.transitionStyle);
    setAudioGainPct(snap.audioGainPct);
    setEnhanceAudio(snap.enhanceAudio);
    setIncludeCaptions(snap.includeCaptions);
    setScenes(snap.scenes);
    setIsSaved(false);
    if (snap.scenes.length > 0) {
      const rendered = await Promise.all(
        snap.scenes.map((sc, i) =>
          renderSceneFrame(sc, i, snap.scenes.length, snap.theme, snap.aspectRatio)
        )
      );
      setFrames(rendered);
    } else {
      setFrames([]);
    }
  }, []);

  const handleUndoAi = useCallback(() => {
    if (undoStack.length === 0 || busy) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, captureSnapshot()]);
    void applySnapshot(prev);
  }, [undoStack, busy, captureSnapshot, applySnapshot]);

  const handleRedoAi = useCallback(() => {
    if (redoStack.length === 0 || busy) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, captureSnapshot()]);
    void applySnapshot(next);
  }, [redoStack, busy, captureSnapshot, applySnapshot]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (undoStack.length > 0 && !busy) {
          e.preventDefault();
          handleUndoAi();
        }
      } else if (
        (e.ctrlKey || e.metaKey) &&
        ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')
      ) {
        if (redoStack.length > 0 && !busy) {
          e.preventDefault();
          handleRedoAi();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undoStack.length, redoStack.length, busy, handleUndoAi, handleRedoAi]);

  const handleCancelPipeline = useCallback(() => {
    pipelineCancelledRef.current = true;
    if (abortControllerRef.current) {
      try {
        abortControllerRef.current.abort();
      } catch {}
    }
    window.paijoDesktop?.setRenderActive?.(false);
    setActivePipelineStage(null);
    setBusy(false);
    setProgressLabel(t('ai.cancelledProgLabel'));
    setStatusText(t('ai.cancelledDetailMsg'));
  }, [t]);

  const handleNarrationDraftChange = useCallback((idx: number, val: string) => {
    draftNarrationsRef.current[idx] = val;
    setIsSaved(false);
  }, []);

  const handleNarrationCommit = useCallback((idx: number, val: string) => {
    delete draftNarrationsRef.current[idx];
    setScenes((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, narration: val, captionText: val } : item))
    );
    setIsSaved(false);
  }, []);

  const flushPendingNarrations = useCallback((sourceScenes: AiScene[]) => {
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
  }, []);

  const schedulePreviewScrub = useCallback(
    (nextSec: number) => {
      pendingScrubSecRef.current = nextSec;
      stopPreviewAudio();
      setPreviewPlaying(false);
      if (scrubRafRef.current) return;
      scrubRafRef.current = window.requestAnimationFrame(() => {
        scrubRafRef.current = 0;
        setPreviewSec(pendingScrubSecRef.current);
      });
    },
    [stopPreviewAudio]
  );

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
      if (displayTimeline.length > 0 && hasAnyVoice) {
        drawVoiceOnlySceneFrame(ctx, W, H, displayTimeline, Math.min(activePreviewTotalSec, previewSec));
        return;
      }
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
      if (hookOverlay.enabled) {
        drawHookOverlay(
          ctx,
          W,
          H,
          effectiveIntroTitle || t('introTypo.samplePreviewTitle'),
          previewSec,
          hookOverlay
        );
      }
      return;
    }

    renderTimelineFrame(ctx, W, H, timeline, Math.min(totalSec, previewSec), {
      visualEffect,
      transitionStyle,
      includeCaptions,
      captionSettings,
      hookOverlay,
      introTitle: effectiveIntroTitle,
    });
  }, [
    previewPlaying,
    timeline,
    displayTimeline,
    hasAnyVoice,
    activePreviewTotalSec,
    totalSec,
    previewSec,
    visualEffect,
    transitionStyle,
    includeCaptions,
    captionSettings,
    hookOverlay,
    effectiveIntroTitle,
    fontTick,
    ratioSpec.width,
    ratioSpec.height,
    drawVoiceOnlySceneFrame,
    trRatio,
    t,
  ]);

  useEffect(() => {
    const activeSegs = timeline.length > 0 ? timeline : displayTimeline;
    const playTotal = activePreviewTotalSec;
    if (!previewPlaying || playTotal <= 0 || !canPreviewPlay) {
      stopPreviewAudio();
      return;
    }
    const cvs = canvasRef.current;
    if (!cvs) return;
    const ctx = cvs.getContext('2d', { alpha: false });
    canvasCtxRef.current = ctx;
    if (!ctx) return;

    const W = ratioSpec.width;
    const H = ratioSpec.height;
    let rafId = 0;
    let active = true;
    const initialSec = Math.max(0, Math.min(playTotal, previewSecRef.current));
    const startAt = performance.now() - initialSec * 1000;
    let lastDrawAt = 0;
    let lastUiSyncAt = 0;

    // --- Synchronized WebAudio Voice Playback (matches export EQ/compression chain) ---
    stopPreviewAudio();
    const audioCtx = ensurePreviewAudioCtx();
    let masterGain: GainNode | null = null;
    if (audioCtx) {
      masterGain = audioCtx.createGain();
      masterGain.gain.value = previewMutedRef.current
        ? 0
        : Math.max(0.1, Math.min(2, previewAudioGainRef.current / 100));
      previewMasterGainRef.current = masterGain;

      if (enhanceAudio) {
        const highpass = audioCtx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.value = 80;
        highpass.Q.value = 0.7;

        const warmth = audioCtx.createBiquadFilter();
        warmth.type = 'lowshelf';
        warmth.frequency.value = 180;
        warmth.gain.value = 1.1;

        const presence = audioCtx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = 3000;
        presence.Q.value = 1.1;
        presence.gain.value = 2.4;

        const comp = audioCtx.createDynamicsCompressor();
        comp.threshold.value = -20;
        comp.knee.value = 12;
        comp.ratio.value = 3.2;
        comp.attack.value = 0.008;
        comp.release.value = 0.16;

        const makeup = audioCtx.createGain();
        makeup.gain.value = 1.14;

        const limiter = audioCtx.createDynamicsCompressor();
        limiter.threshold.value = -1.5;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.06;

        masterGain.connect(highpass);
        highpass.connect(warmth);
        warmth.connect(presence);
        presence.connect(comp);
        comp.connect(makeup);
        makeup.connect(limiter);
        limiter.connect(audioCtx.destination);
      } else {
        masterGain.connect(audioCtx.destination);
      }
    }

    const scheduleSegmentBuffer = (
      seg: (typeof activeSegs)[number],
      buffer: AudioBuffer,
      anchorAudioTime: number,
      anchorPlaySec: number
    ) => {
      if (!active || !audioCtx || !masterGain || audioCtx.state === 'closed') return;
      const offsetInClip = Math.max(0, anchorPlaySec - seg.startSec);
      const remainingBuf = buffer.duration - offsetInClip;
      if (remainingBuf <= 0.04) return;
      const delaySec = Math.max(0, seg.startSec - anchorPlaySec);
      const playDuration = Math.min(remainingBuf, Math.max(0.05, seg.durationSec - offsetInClip));
      const when = anchorAudioTime + delaySec;

      const src = audioCtx.createBufferSource();
      src.buffer = buffer;

      const clipGain = audioCtx.createGain();
      const fadeSec = Math.min(0.015, playDuration * 0.25);
      clipGain.gain.setValueAtTime(0.001, when);
      clipGain.gain.linearRampToValueAtTime(1, when + fadeSec);
      if (playDuration > fadeSec * 2.2) {
        clipGain.gain.setValueAtTime(1, when + playDuration - fadeSec);
        clipGain.gain.linearRampToValueAtTime(0.001, when + playDuration);
      }

      src.connect(clipGain);
      clipGain.connect(masterGain);
      src.onended = () => {
        previewActiveSourcesRef.current = previewActiveSourcesRef.current.filter((n) => n !== src);
        try {
          src.disconnect();
          clipGain.disconnect();
        } catch {}
      };
      previewActiveSourcesRef.current.push(src);
      try {
        src.start(when, offsetInClip, playDuration);
      } catch {
        previewActiveSourcesRef.current = previewActiveSourcesRef.current.filter((n) => n !== src);
      }
    };

    const scheduleAllAudio = async () => {
      if (!audioCtx || !masterGain) return;
      if (audioCtx.state === 'suspended') {
        try {
          await audioCtx.resume();
        } catch {}
      }
      if (!active) return;

      const anchorPlaySec = Math.max(0, (performance.now() - startAt) / 1000);
      const anchorAudioTime = audioCtx.currentTime;

      for (const seg of activeSegs) {
        if (!active) return;
        const url = seg.voice?.url;
        if (!url || seg.endSec <= anchorPlaySec) continue;
        const cached = previewAudioBufferCacheRef.current.get(url);
        if (cached) {
          scheduleSegmentBuffer(seg, cached, anchorAudioTime, anchorPlaySec);
          continue;
        }
        if (previewFailedDecodeUrlsRef.current.has(url)) continue;
        try {
          const res = await fetch(url);
          const raw = await res.arrayBuffer();
          if (!active) return;
          const decoded = await audioCtx.decodeAudioData(raw.slice(0));
          previewAudioBufferCacheRef.current.set(url, decoded);
          if (!active) return;
          const nowPlaySec = Math.max(0, (performance.now() - startAt) / 1000);
          scheduleSegmentBuffer(seg, decoded, audioCtx.currentTime, nowPlaySec);
        } catch {
          previewFailedDecodeUrlsRef.current.add(url);
        }
      }
    };

    void scheduleAllAudio();

    // HTMLAudioElement fallback exclusively for voice URLs where WebAudio decodeAudioData failed
    const syncFallbackAudio = (elapsed: number) => {
      const seg = activeSegs.find((s) => elapsed >= s.startSec && elapsed < s.endSec);
      const url = seg?.voice?.url;
      if (!seg || !url || !previewFailedDecodeUrlsRef.current.has(url)) {
        if (previewFallbackAudioRef.current) {
          try {
            previewFallbackAudioRef.current.pause();
          } catch {}
          previewFallbackAudioRef.current = null;
          previewFallbackSegIdxRef.current = -1;
        }
        return;
      }
      const targetTime = Math.max(0, elapsed - seg.startSec);
      if (previewFallbackSegIdxRef.current !== seg.index || !previewFallbackAudioRef.current) {
        if (previewFallbackAudioRef.current) {
          try {
            previewFallbackAudioRef.current.pause();
          } catch {}
        }
        const el = new Audio(url);
        el.muted = previewMutedRef.current;
        el.volume = Math.max(0, Math.min(1, previewAudioGainRef.current / 100));
        el.currentTime = targetTime;
        el.play().catch(() => {});
        previewFallbackAudioRef.current = el;
        previewFallbackSegIdxRef.current = seg.index;
      } else {
        const el = previewFallbackAudioRef.current;
        el.muted = previewMutedRef.current;
        el.volume = Math.max(0, Math.min(1, previewAudioGainRef.current / 100));
        if (Math.abs(el.currentTime - targetTime) > 0.35) {
          try {
            el.currentTime = targetTime;
          } catch {}
        }
      }
    };

    const tick = (now: number) => {
      if (!active) return;
      const elapsed = (now - startAt) / 1000;
      if (elapsed >= playTotal) {
        stopPreviewAudio();
        setPreviewSec(0);
        setPreviewPlaying(false);
        return;
      }
      syncFallbackAudio(elapsed);
      if (now - lastDrawAt >= 32) {
        lastDrawAt = now;
        if (timeline.length > 0) {
          renderTimelineFrame(ctx, W, H, timeline, elapsed, {
            visualEffect,
            transitionStyle,
            includeCaptions,
            captionSettings,
            hookOverlay,
            introTitle: effectiveIntroTitle,
          });
        } else {
          drawVoiceOnlySceneFrame(ctx, W, H, displayTimeline, elapsed);
        }
      }
      if (now - lastUiSyncAt >= 33) {
        lastUiSyncAt = now;
        setPreviewSec(elapsed);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      stopPreviewAudio();
      previewMasterGainRef.current = null;
    };
  }, [
    previewPlaying,
    canPreviewPlay,
    activePreviewTotalSec,
    timeline,
    displayTimeline,
    enhanceAudio,
    visualEffect,
    transitionStyle,
    includeCaptions,
    captionSettings,
    hookOverlay,
    effectiveIntroTitle,
    ratioSpec.width,
    ratioSpec.height,
    ensurePreviewAudioCtx,
    stopPreviewAudio,
    drawVoiceOnlySceneFrame,
  ]);

  useEffect(() => {
    let active = true;
    loadAiProjectDraft()
      .then(async (draft) => {
        if (!active || !draft) return;
        if (draft.prompt) setPrompt(draft.prompt);
        if (draft.title) setTitle(draft.title);
        if (draft.introTitle !== undefined) setIntroTitle(draft.introTitle);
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
        if (draft.imageStyle === 'stickman') setImageStyle('stickman');
        if (typeof draft.audioGainPct === 'number') setAudioGainPct(draft.audioGainPct);
        if (typeof draft.enhanceAudio === 'boolean') setEnhanceAudio(draft.enhanceAudio);
        if (typeof draft.includeCaptions === 'boolean') setIncludeCaptions(draft.includeCaptions);
        if (draft.exportFormat) setExportFormat(draft.exportFormat);
        if (draft.exportResolution) setExportResolution(draft.exportResolution);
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
              t('ai.draftTitleRestored', {
                title: draft.title || t('ai.autoVideoProject'),
                count: draft.scenes.length,
              })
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
  }, [t]);

  useEffect(() => {
    if (!draftHydratedRef.current) return;
    if (!prompt.trim() && scenes.length === 0) return;
    const timer = window.setTimeout(() => {
      void saveAiProjectDraft({
        title,
        introTitle,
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
        imageStyle,
        audioGainPct,
        enhanceAudio,
        includeCaptions,
        exportFormat,
        exportResolution,
        scenes,
      }).then(() => setIsSaved(true));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [
    title,
    introTitle,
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
    imageStyle,
    audioGainPct,
    enhanceAudio,
    includeCaptions,
    exportFormat,
    exportResolution,
    scenes,
  ]);

  const handleSaveAiProject = async () => {
    const syncedScenes = flushPendingNarrations(scenes);
    await saveAiProjectDraft({
      title,
      introTitle,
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
      imageStyle,
      audioGainPct,
      enhanceAudio,
      includeCaptions,
      exportFormat,
      exportResolution,
      scenes: syncedScenes,
    });
    setIsSaved(true);
    setStatusText(t('nle.savedNotice'));
  };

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
      stopPreviewAudio();
      if (previewAudioCtxRef.current && previewAudioCtxRef.current.state !== 'closed') {
        previewAudioCtxRef.current.close().catch(() => {});
        previewAudioCtxRef.current = null;
      }
    };
  }, [stopPreviewAudio]);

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
          setStatusText(err instanceof Error ? err.message : t('ai.previewVoiceFail'));
        }
      }
    });
  };

  useEffect(() => {
    let active = true;
    const hydratePreviewDb = async () => {
      const urls = ['/api/voice-studio/previews', '/assets/voice-previews/manifest.json'];
      for (const endpoint of urls) {
        try {
          const res = await fetch(endpoint);
          if (!res.ok) continue;
          const manifest = (await res.json()) as {
            entries?: Record<string, { url?: string; engineUsed?: string }>;
          };
          if (manifest?.entries && active) {
            const next: Record<string, { url: string; engineUsed?: string }> = {};
            for (const [k, v] of Object.entries(manifest.entries)) {
              if (v?.url) {
                next[k] = { url: v.url, engineUsed: v.engineUsed };
              }
            }
            setPreviewDbMap((prev) => ({ ...next, ...prev }));
            return;
          }
        } catch {
          // Try static fallback next
        }
      }
    };
    void hydratePreviewDb();
    return () => {
      active = false;
    };
  }, []);

  const handleToggleVoiceSample = async (targetVoiceId?: string, styleOverride?: string) => {
    const targetId = targetVoiceId || selectedVoicePreset.id;
    const effectiveStyle = styleOverride ?? voiceStyle;
    const targetOption =
      allVoiceOptions.find((vp) => vp.id === targetId) || selectedVoicePreset;

    if (playingSampleId === targetId) {
      stopVoiceSample();
      return;
    }
    if (loadingSampleId === targetId) return;

    stopVoiceSample();

    const styleShort = getShortStyleLabel(effectiveStyle, language);
    const dbKey = `${targetId}|${effectiveStyle}`;
    const dbHit = previewDbMap[dbKey];
    if (dbHit?.url) {
      setSamplePreviewMeta({
        voiceId: targetId,
        label: `${targetOption.shortName} · ${styleShort}`,
        engineUsed: dbHit.engineUsed || 'preview-db',
        isDb: true,
      });
      playAudioSource(targetId, dbHit.url);
      return;
    }

    const route = resolveVideoAiExecution({
      isRunningDesktop,
      isRunningAndroid,
      runtime: localStatus,
      requestedScriptEngine: aiProvider,
      requestedVoiceEngine: voiceProvider,
      hasActiveCloudKey: isRunningDesktop
        ? hasActiveDesktopUserKey
        : isRunningAndroid
          ? hasActiveByokKey
          : true,
      cloudProviderSupportsTts: activeCloudPreset.capabilities.tts,
    });
    const cacheKey = `${targetId}|${effectiveStyle}|${language}|${route.voiceProvider}|${activeCloudProviderId}|${byokConfig.prefs.ttsModel || ''}|${byokConfig.prefs.ttsVoice || ''}`;
    const cached = voiceSampleCacheRef.current.get(cacheKey);
    if (cached) {
      setSamplePreviewMeta({
        voiceId: targetId,
        label: `${targetOption.shortName} · ${styleShort}`,
        engineUsed: cached.engineUsed,
        isDb: true,
      });
      playAudioSource(targetId, cached.url);
      return;
    }

    const sampleText = buildStylePreviewText(targetOption.shortName, effectiveStyle, language);

    if (route.clientMode === 'android' && route.voiceProvider !== 'gemini') {
      const localWav = synthesizeAndroidLocalSpeechWav({
        text: sampleText,
        voiceName: targetId,
        style: effectiveStyle,
      });
      voiceSampleCacheRef.current.set(cacheKey, {
        url: localWav.audioDataUrl,
        engineUsed: localWav.engineUsed,
      });
      setPreviewDbMap((prev) => ({
        ...prev,
        [dbKey]: { url: localWav.audioDataUrl, engineUsed: localWav.engineUsed },
      }));
      setSamplePreviewMeta({
        voiceId: targetId,
        label: `${targetOption.shortName} · ${styleShort}`,
        engineUsed: localWav.engineUsed,
        isDb: false,
      });
      playAudioSource(targetId, localWav.audioDataUrl);
      return;
    }

    setLoadingSampleId(targetId);
    try {
      const res = await fetch('/api/ai-video/voice', {
        method: 'POST',
        headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          text: sampleText,
          voiceName: targetId,
          style: effectiveStyle,
          language,
          clientMode: route.clientMode,
          voiceProvider: route.voiceProvider,
          isPreview: true,
        }),
      });
      const data = await readApiJson<{ audioDataUrl?: string; engineUsed?: string }>(
        res,
        t('ai.voiceSampleFail', { name: targetOption.shortName })
      );
      if (!data.audioDataUrl) {
        throw new Error(t('ai.voiceSampleEmpty', { name: targetOption.shortName }));
      }
      voiceSampleCacheRef.current.set(cacheKey, {
        url: data.audioDataUrl,
        engineUsed: data.engineUsed,
      });
      setPreviewDbMap((prev) => ({
        ...prev,
        [dbKey]: { url: data.audioDataUrl!, engineUsed: data.engineUsed },
      }));
      setSamplePreviewMeta({
        voiceId: targetId,
        label: `${targetOption.shortName} · ${styleShort}`,
        engineUsed: data.engineUsed,
        isDb: false,
      });
      playAudioSource(targetId, data.audioDataUrl);
    } catch (err) {
      setStatusText(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingSampleId((prev) => (prev === targetId ? null : prev));
    }
  };

  const generateScript = async (): Promise<AiScene[] | null> => {
    const draftCheck = validateAiVideoScriptDraft({
      prompt,
      targetDurationMin: durationMinutes,
      sceneCount,
      aspectRatio,
    });
    if (!draftCheck.valid) {
      setStatusText(draftCheck.errors[0] || t('ai.scriptDraftInvalid'));
      setRightTab('pipeline');
      return null;
    }
    pipelineCancelledRef.current = false;
    setBusy(true);
    setActivePipelineStage('script');
    const ctrl = new AbortController();
    abortControllerRef.current = ctrl;
    setProgressPct(15);

    let activeRuntime = localStatus;
    if (hasLocalAiRuntime && !activeRuntime) {
      try {
        activeRuntime = await detectLocalAiRuntime({
          endpoint: localEndpointRef.current.trim() || undefined,
        });
        setLocalStatus(activeRuntime);
      } catch {}
    }
    if (ctrl.signal.aborted || pipelineCancelledRef.current) {
      if (abortControllerRef.current === ctrl) abortControllerRef.current = null;
      setActivePipelineStage(null);
      setBusy(false);
      return null;
    }

    const route = resolveVideoAiExecution({
      isRunningDesktop,
      isRunningAndroid,
      runtime: activeRuntime,
      requestedScriptEngine: aiProvider,
      requestedVoiceEngine: voiceProvider,
      hasActiveCloudKey: isRunningDesktop
        ? hasActiveDesktopUserKey
        : isRunningAndroid
          ? hasActiveByokKey
          : true,
      cloudProviderSupportsTts: activeCloudPreset.capabilities.tts,
    });
    const effectiveProvider = route.scriptProvider;
    const cloudDisplayLabel =
      isRunningDesktop && hasActiveDesktopUserKey
        ? `${t('ai.localCloudLabel')} (${activeCloudPreset.shortLabel})`
        : hasActiveByokKey
          ? `${t('ai.localCloudLabel')} (${byokConfig.activePreset.shortLabel})`
          : `${t('ai.localCloudLabel')} (Server)`;
    const engineLabel =
      effectiveProvider === 'gemini'
        ? cloudDisplayLabel
        : effectiveProvider === 'local_ollama'
          ? t('ai.localOllamaLabel')
          : effectiveProvider === 'local_openai'
            ? t('ai.localStandaloneLabel')
            : t('ai.localDesktopLabel');
    setProgressPct(20);
    setProgressLabel(t('ai.scriptStageLabel', { engine: engineLabel }));
    setStatusText(t('ai.scriptContactingEngine', { engine: engineLabel }));
    try {
      let data: {
        title?: string;
        summary?: string;
        totalDurationSec?: number;
        scenes?: AiScene[];
        engineUsed?: string;
        resourceNotice?: string;
        hardwareOptimization?: {
          usedGpu?: boolean;
          backendUsed?: string;
          gpuOffloadLayers?: number;
        };
        tokenUsage?: { totalTokens?: number };
      };

      if (route.clientMode === 'android' && effectiveProvider !== 'gemini') {
        data = await generateAndroidLocalScript({
          prompt: prompt.trim(),
          sceneCount,
          targetDurationMin: durationMinutes,
          language,
          visualTheme: theme,
          videoType,
          aspectRatio,
          aiProvider: effectiveProvider,
          localModel: localModel.trim() || undefined,
          localEndpoint: localEndpoint.trim() || undefined,
        });
      } else {
        const res = await fetch('/api/ai-video/text', {
          method: 'POST',
          headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
          signal: ctrl.signal,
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
            localModel: hasLocalAiRuntime ? localModel.trim() || undefined : undefined,
            localEndpoint: hasLocalAiRuntime ? localEndpoint.trim() || undefined : undefined,
            localTierId: hasLocalAiRuntime ? activeRuntime?.resourcePolicy?.selectedTierId : undefined,
            ramCapPct: hasLocalAiRuntime ? activeRuntime?.resourcePolicy?.ramCapPct : undefined,
          }),
        });
        data = await readApiJson<typeof data>(res, t('ai.scriptGenFail'));
      }

      if (ctrl.signal.aborted || pipelineCancelledRef.current) {
        return null;
      }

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

      pushHistory();
      const nextScenes: AiScene[] = data.scenes || [];
      draftNarrationsRef.current = {};
      const nextTitle = data.title || prompt.trim();
      setTitle(nextTitle);
      setIntroTitle((prev) => (prev.trim() ? prev : nextTitle));
      setScenes(nextScenes);
      setFrames([]);
      setVoices(new Array(nextScenes.length).fill(null));
      setSelectedSceneIdx(0);
      setSelectedBlockId(nextScenes.length > 0 ? 'sc-0' : null);
      setPreviewSec(0);
      setPreviewPlaying(false);
      setProgressPct(30);
      const gpuTag = data.hardwareOptimization?.usedGpu
        ? t('ai.gpuLayersTag', {
            backend: String(data.hardwareOptimization.backendUsed || 'gpu').toUpperCase(),
            layers: data.hardwareOptimization.gpuOffloadLayers || 0,
          })
        : '';
      const resolvedEng = data.engineUsed || engineLabel;
      setProgressLabel(t('ai.scriptStageDoneLabel', { engine: resolvedEng, gpu: gpuTag }));
      const totalDur =
        Number(data.totalDurationSec) || nextScenes.reduce((acc, s) => acc + (s.durationSec || 0), 0);
      const noticeSuffix = data.resourceNotice
        ? ` · ${localizeServerMessage(data.resourceNotice, locale)}`
        : '';
      setStatusText(
        `${t('ai.scriptStageDoneDetail', {
          title: data.title || prompt.trim(),
          engine: resolvedEng,
          gpu: gpuTag,
          scenes: nextScenes.length,
          dur: formatClock(totalDur),
        })}${noticeSuffix}`
      );
      return nextScenes;
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted || pipelineCancelledRef.current) {
        setProgressLabel(t('ai.scriptCancelLabel'));
        setStatusText(t('ai.scriptCancelDetail'));
        return null;
      }
      if (hasLocalAiRuntime) {
        void probeLocalEngines(undefined, true);
      }
      setStatusText(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      if (abortControllerRef.current === ctrl) {
        abortControllerRef.current = null;
      }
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
      setStatusText(t('ai.needScriptFirst'));
      return null;
    }
    pipelineCancelledRef.current = false;
    setBusy(true);
    setActivePipelineStage('visuals');
    const ctrl = new AbortController();
    abortControllerRef.current = ctrl;
    setProgressPct(38);
    setProgressLabel(t('ai.stage2ProgLabel', { done: 0, total: syncedScenes.length }));
    setStatusText(t('ai.prepVisualCards', { ratio: targetRatio }));
    try {
      const out: RenderedSceneFrame[] = [];
      for (let i = 0; i < syncedScenes.length; i++) {
        if (ctrl.signal.aborted || pipelineCancelledRef.current) {
          setStatusText(t('ai.stage2Cancelled'));
          return null;
        }
        const frame = await renderSceneFrame(syncedScenes[i], i, syncedScenes.length, theme, targetRatio);
        out.push(frame);
        setProgressPct(38 + ((i + 1) / syncedScenes.length) * 18);
      }
      setFrames(out);
      setProgressPct(56);
      setProgressLabel(t('ai.stage2DoneLabel', { count: out.length }));
      setStatusText(t('ai.visualCardsReadyHint', { count: out.length, ratio: targetRatio }));
      return out;
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted) {
        setStatusText(t('ai.stage2Cancelled'));
        return null;
      }
      setStatusText(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      if (abortControllerRef.current === ctrl) {
        abortControllerRef.current = null;
      }
      setActivePipelineStage(null);
      setBusy(false);
    }
  };

  const resolveEffectiveImageEngineMode = (): AiImageEngineMode => {
    if (imageEngineMode !== 'auto') return imageEngineMode;
    if (isRunningDesktop && !hasActiveDesktopUserKey) return 'studio_art';
    if (isRunningAndroid && !hasActiveByokKey) return 'studio_art';
    if (!isRunningDesktop && !isRunningAndroid && !hasActiveByokKey && !webApiReady) return 'studio_art';
    return 'auto';
  };

  const generateOneSceneImage = async (
    idx: number,
    targetScenes = scenesRef.current,
    targetRatio: AiAspectRatio = aspectRatio,
    signal?: AbortSignal
  ): Promise<{ scene: AiScene; frame: RenderedSceneFrame }> => {
    const sc = targetScenes[idx];
    if (!sc) throw new Error(t('ai.sceneNotFound', { num: idx + 1 }));

    setScenes((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, imageStatus: 'generating', imageError: undefined } : item))
    );

    const effectiveMode = resolveEffectiveImageEngineMode();
    const prevSc = idx > 0 ? targetScenes[idx - 1] : undefined;
    const nextSc = idx < targetScenes.length - 1 ? targetScenes[idx + 1] : undefined;
    const visual = await generateAutoSceneVisual({
      scene: sc,
      index: idx,
      totalScenes: targetScenes.length,
      videoTitle: title || prompt.slice(0, 80) || undefined,
      prevVisualTitle: prevSc?.visualTitle,
      nextVisualTitle: nextSc?.visualTitle,
      theme,
      aspectRatio: targetRatio,
      videoType,
      imageEngineMode: effectiveMode,
      imageStyle,
      localImageEndpoint:
        isRunningDesktop && effectiveMode === 'local_image' ? localImageEndpoint : undefined,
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
    setIsSaved(false);

    return { scene: updatedScene, frame: renderedFrame };
  };

  const generateAllSceneImages = async (
    targetScenes = scenes,
    targetRatio: AiAspectRatio = aspectRatio
  ): Promise<{ scenes: AiScene[]; frames: RenderedSceneFrame[] } | null> => {
    const syncedScenes = flushPendingNarrations(targetScenes);
    if (!syncedScenes.length) {
      setStatusText(t('ai.needScriptFirst'));
      return null;
    }

    pipelineCancelledRef.current = false;
    setBusy(true);
    setActivePipelineStage('visuals');
    const ctrl = new AbortController();
    abortControllerRef.current = ctrl;
    setProgressPct(32);
    setProgressLabel(t('ai.stage2Label', { ratio: targetRatio, total: syncedScenes.length }));
    setStatusText(t('ai.stage2StartDetail', { ratio: targetRatio }));

    const nextScenes: AiScene[] = syncedScenes.map((sc) => ({
      ...sc,
      imageStatus: 'generating',
      imageError: undefined,
    }));
    setScenes(nextScenes);

    const nextFrames: RenderedSceneFrame[] = new Array(syncedScenes.length);
    let completed = 0;
    let cursor = 0;
    const effectiveMode = resolveEffectiveImageEngineMode();
    const workerCount = isRunningAndroid
      ? getAndroidSafeWorkerConcurrency()
      : effectiveMode === 'studio_art'
        ? 4
        : 2;

    try {
      const runWorker = async () => {
        while (!ctrl.signal.aborted && !pipelineCancelledRef.current) {
          const i = cursor++;
          if (i >= syncedScenes.length) break;
          try {
            const res = await generateOneSceneImage(i, syncedScenes, targetRatio, ctrl.signal);
            nextScenes[i] = res.scene;
            nextFrames[i] = res.frame;
          } catch (err) {
            if ((err as { name?: string })?.name === 'AbortError' || ctrl.signal.aborted || pipelineCancelledRef.current) {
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
            setProgressLabel(t('ai.stage2ProgLabel', { done: completed, total: syncedScenes.length }));
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(workerCount, syncedScenes.length) }, () => runWorker())
      );

      if (ctrl.signal.aborted || pipelineCancelledRef.current) {
        setStatusText(t('ai.stage2Cancelled'));
        return null;
      }

      setProgressPct(58);
      setProgressLabel(t('ai.stage2DoneLabel', { count: syncedScenes.length }));
      setStatusText(
        t('ai.stage2DoneDetail', {
          count: syncedScenes.length,
          ratio: targetRatio,
          theme,
        })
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
    pushHistory();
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
        t('ai.ratioUpdatedMsg', {
          label: nextSpec.label,
          dims: `${nextSpec.width}×${nextSpec.height}`,
        })
      );
    } else {
      setStatusText(
        t('ai.ratioUpdatedMsg', {
          label: nextSpec.label,
          dims: `${nextSpec.width}×${nextSpec.height}`,
        })
      );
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
    setIntroTitle('');
    setPrompt('');
    setScenes([]);
    setFrames([]);
    setVoices([]);
    setUndoStack([]);
    setRedoStack([]);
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
    setIsSaved(true);
    setStatusText(trRatio('ai.statusInitial'));
  };

  const synthesizeOneVoice = async (sc: AiScene, signal?: AbortSignal): Promise<AiVoiceTrack> => {
    const route = resolveVideoAiExecution({
      isRunningDesktop,
      isRunningAndroid,
      runtime: localStatus,
      requestedScriptEngine: aiProvider,
      requestedVoiceEngine: voiceProvider,
      hasActiveCloudKey: isRunningDesktop
        ? hasActiveDesktopUserKey
        : isRunningAndroid
          ? hasActiveByokKey
          : true,
      cloudProviderSupportsTts: activeCloudPreset.capabilities.tts,
    });
    let audioDataUrl = '';
    let isFallbackTone = false;
    if (route.clientMode === 'android' && route.voiceProvider !== 'gemini') {
      const wav = synthesizeAndroidLocalSpeechWav({
        text: sc.narration || sc.visualTitle,
        voiceName,
        style: voiceStyle,
      });
      audioDataUrl = wav.audioDataUrl;
      isFallbackTone = Boolean(wav.isFallbackTone);
    } else {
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
        isFallbackTone?: boolean;
        engineQuality?: string;
        tokenUsage?: { totalTokens?: number };
      }>(res, t('ai.ttsFail'));
      if (!data.audioDataUrl) {
        throw new Error(t('ai.ttsFail'));
      }
      if (isRunningDesktop && data.tokenUsage) {
        fetchDesktopCloudConfig().then(setDesktopCloudConfig).catch(() => {});
      }
      audioDataUrl = data.audioDataUrl;
      isFallbackTone = Boolean(data.isFallbackTone || data.engineQuality === 'fallback_tone');
    }
    const resp = await fetch(audioDataUrl, { signal });
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const durationSec = await measureAudioDuration(url, sc.durationSec);
    return {
      url,
      durationSec,
      source: 'tts',
      ...(isFallbackTone ? { isFallbackTone: true } : {}),
    } as AiVoiceTrack & { isFallbackTone?: boolean };
  };

  const handleImportSampleToVoiceStudio = async () => {
    if (!isRunningDesktop || !vsImportConsent || !selectedVoicePreset.previewUrl) return;
    setVsImporting(true);
    setStatusText(`${t('ai.importingVoice')} ${selectedVoicePreset.shortName}`);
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
        t('ai.voiceImportFail')
      );
      await probeLocalEngines(undefined, true);
      if (data.id) {
        setVoiceName(data.id);
        setVoiceProvider('local_voicestudio');
      }
      setStatusText(`VoiceStudio: ${data.name || selectedVoicePreset.shortName}`);
    } catch (err) {
      setStatusText(err instanceof Error ? err.message : String(err));
    } finally {
      setVsImporting(false);
    }
  };

  const generateAllVoices = async (
    targetScenes = scenes
  ): Promise<{ tracks: Array<AiVoiceTrack | null>; aborted: boolean; scenes?: AiScene[] } | null> => {
    const syncedScenes = flushPendingNarrations(targetScenes);
    if (!syncedScenes.length) return null;
    pipelineCancelledRef.current = false;
    setBusy(true);
    setActivePipelineStage('voice');
    const ctrl = new AbortController();
    abortControllerRef.current = ctrl;
    const activePreset =
      VOICE_PRESETS.find((vp) => vp.id === voiceName)?.shortName || voiceName;
    setProgressPct(60);
    setProgressLabel(t('ai.stage3Label', { voice: activePreset }));
    setStatusText(t('ai.stage3Detail', { voice: activePreset, count: syncedScenes.length }));
    let failedCount = 0;
    let fallbackToneCount = 0;
    let completedCount = 0;
    let lastErrorMsg = '';
    try {
      const nextVoices: Array<AiVoiceTrack | null> = new Array(syncedScenes.length)
        .fill(null)
        .map((_, idx) => voices[idx] ?? null);

      const route = resolveVideoAiExecution({
        isRunningDesktop,
        isRunningAndroid,
        runtime: localStatus,
        requestedScriptEngine: aiProvider,
        requestedVoiceEngine: voiceProvider,
        hasActiveCloudKey: isRunningDesktop
          ? hasActiveDesktopUserKey
          : isRunningAndroid
            ? hasActiveByokKey
            : true,
        cloudProviderSupportsTts: activeCloudPreset.capabilities.tts,
      });
      const concurrency = route.voiceProvider === 'gemini' ? 1 : isRunningAndroid ? 2 : 3;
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
            const voiceTrack = await synthesizeOneVoice(syncedScenes[i], ctrl.signal);
            if ((voiceTrack as { isFallbackTone?: boolean }).isFallbackTone) {
              fallbackToneCount++;
            }
            nextVoices[i] = voiceTrack;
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
            setProgressLabel(
              t('ai.stage3Prog', { done: completedCount, total: syncedScenes.length })
            );
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, syncedScenes.length) }, () => runWorker())
      );

      if (ctrl.signal.aborted) {
        setStatusText(t('ai.stage3Cancelled'));
        return { tracks: nextVoices, aborted: true };
      }

      // Lock every scene's durationSec and timestampLabel to the actual synthesized audio durations
      const fmtClock = (sec: number) => {
        const s = Math.max(0, Math.round(sec));
        return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      };
      let tsCursor = 0;
      const reSyncedScenes = syncedScenes.map((sc, idx) => {
        const actualDur = Math.max(2, Math.round(((nextVoices[idx]?.durationSec || sc.durationSec) + 0.12) * 10) / 10);
        const start = tsCursor;
        const end = start + actualDur;
        tsCursor = end;
        return {
          ...sc,
          durationSec: actualDur,
          timestampLabel: `${fmtClock(start)} – ${fmtClock(end)}`,
        };
      });
      setScenes(reSyncedScenes);

      setProgressPct(78);
      setProgressLabel(t('ai.stage3DoneLabel'));
      setStatusText(
        failedCount > 0
          ? t('ai.stage3DoneWarn', { failed: failedCount, err: lastErrorMsg || '-' })
          : fallbackToneCount > 0
            ? locale === 'id'
              ? `Peringatan: ${fallbackToneCount} adegan memakai nada cadangan offline (bukan suara bicara). Aktifkan API Key Gemini/OpenAI atau VoiceStudio agar suara narasi jernih & natural.`
              : `Warning: ${fallbackToneCount} scene(s) used offline fallback cadence tones instead of real speech. Enable a Gemini/OpenAI API key or VoiceStudio for natural voice narration.`
            : t('ai.stage3DoneOk')
      );
      return { tracks: nextVoices, aborted: false, scenes: reSyncedScenes };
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
      setStatusText(t('ai.needScriptAndImages'));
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
      renderEngineMode === 'desktop_ffmpeg' ||
      (renderEngineMode === 'auto' && isRunningDesktop && ffmpegAvailable)
        ? t('ai.renderDescDesktop')
        : renderEngineMode === 'webcodecs_turbo' ||
            (renderEngineMode === 'auto' && isWebCodecsRenderSupported())
          ? t('ai.renderDescWebCodecs')
          : t('ai.renderDescRecorder');
    setProgressLabel(`4/4 · ${modeDesc}`);
    setStatusText(`${aspectRatio} · ${modeDesc}…`);

    try {
      const result = await renderAiVideo({
        timeline: tl,
        aspectRatio,
        visualEffect,
        transitionStyle,
        includeCaptions,
        captionSettings,
        hookOverlay,
        introTitle: effectiveIntroTitle,
        audioGain: audioGainPct / 100,
        enhanceAudio,
        exportFormat,
        exportResolution,
        renderEngineMode,
        isDesktop: isRunningDesktop,
        ffmpegAvailable,
        localTierId: isRunningDesktop ? localStatus?.resourcePolicy?.selectedTierId : undefined,
        signal: ctrl.signal,
        onProgress: (pct, sec, tot, speedFactor) => {
          setProgressPct(80 + pct * 0.2);
          const speedTag =
            speedFactor && speedFactor > 0.2
              ? ` (${t('ai.fastSuffix', { speed: speedFactor.toFixed(1) })})`
              : '';
          setProgressLabel(`4/4 · ${sec.toFixed(1)}s / ${tot.toFixed(1)}s${speedTag}`);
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
      const filename = `${slug}-${ratioSpec.fileTag}-${exportResolution}.${result.ext}`;
      const projectTitle = title || t('ai.autoVideoProject');

      onRegisterExport({
        id: `ai-${Date.now()}`,
        projectId: `ai-${slug}`,
        projectName: projectTitle,
        url: result.url,
        filename,
        ext: result.ext,
        rangeText: `0:00-${formatClock(result.durationSec)}`,
        durationSec: result.durationSec,
        sizeBytes: result.sizeBytes,
        label: projectTitle,
        sourceLabel: t('ai.autoVideoProject'),
        captionText: syncedScenes.map((s) => s.narration).filter(Boolean).slice(0, 2).join(' '),
        aspectRatio,
        renderSpeedFactor: result.renderSpeedFactor,
        createdAt: Date.now(),
      });

      const finalSpeedTag =
        result.renderSpeedFactor >= 1.1
          ? ` · ${t('ai.fastSuffix', { speed: result.renderSpeedFactor.toFixed(1) })} (${result.codecLabel || result.engineUsed})`
          : '';
      setProgressPct(100);
      setProgressLabel(t('ai.renderDoneLabel', { speed: finalSpeedTag }));
      setStatusText(t('ai.renderDoneMsg', { speed: finalSpeedTag }));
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
    pipelineCancelledRef.current = false;
    const sc =
      scriptInputMode === 'custom' && parsedCustomScript.scenes.length > 0
        ? applyCustomScriptState(parsedCustomScript)
        : await generateScript();
    if (!sc || pipelineCancelledRef.current) return;
    // Generate voice tracks first so every scene's timestampLabel & durationSec lock to real audio before visuals are generated
    const voiceRes = await generateAllVoices(sc);
    if (voiceRes?.aborted || pipelineCancelledRef.current) return;
    const syncedScenes = voiceRes?.scenes || sc;
    const vc = voiceRes?.tracks || new Array(syncedScenes.length).fill(null);
    const imgRes = await generateAllSceneImages(syncedScenes);
    if (!imgRes || pipelineCancelledRef.current) return;
    await renderFinalVideo(imgRes.scenes, imgRes.frames, vc);
  };

  const applyCustomScriptState = (parsed: typeof parsedCustomScript): AiScene[] => {
    stopPreviewAudio();
    voices.forEach((v) => {
      if (v?.url) {
        try {
          URL.revokeObjectURL(v.url);
        } catch {}
      }
    });
    pushHistory();
    const nextScenes = parsed.scenes;
    draftNarrationsRef.current = {};
    setTitle(parsed.title);
    setIntroTitle((prev) => (prev.trim() ? prev : parsed.title));
    setScenes(nextScenes);
    setFrames([]);
    setVoices(new Array(nextScenes.length).fill(null));
    setSelectedSceneIdx(0);
    setSelectedBlockId(nextScenes.length > 0 ? 'sc-0' : null);
    setPreviewSec(0);
    setPreviewPlaying(false);
    setIsSaved(false);
    return nextScenes;
  };

  const handleApplyCustomScript = async (autoRunPipeline: boolean) => {
    if (!parsedCustomScript.scenes.length) {
      setStatusText(
        locale === 'id'
          ? 'Tempel naskah atau impor file .txt / .srt / .md terlebih dahulu.'
          : 'Paste your script or import a .txt / .srt / .md file first.'
      );
      return;
    }
    const nextScenes = applyCustomScriptState(parsedCustomScript);
    const fmtLabel =
      parsedCustomScript.detectedFormat === 'timestamped'
        ? 'Timestamp/SRT'
        : parsedCustomScript.detectedFormat === 'sectioned'
          ? locale === 'id'
            ? 'Bagian/Adegan'
            : 'Sectioned'
          : locale === 'id'
            ? 'Paragraf Otomatis'
            : 'Auto Paragraphs';
    setProgressPct(30);
    setProgressLabel(
      locale === 'id'
        ? `Naskah kustom siap (${nextScenes.length} adegan)`
        : `Custom script ready (${nextScenes.length} scenes)`
    );
    setStatusText(
      locale === 'id'
        ? `Berhasil memuat ${nextScenes.length} adegan (${parsedCustomScript.wordCount} kata · format ${fmtLabel}) tanpa menunggu AI naskah.`
        : `Loaded ${nextScenes.length} scenes (${parsedCustomScript.wordCount} words · ${fmtLabel}) instantly without LLM script delay.`
    );
    if (!autoRunPipeline) return;
    pipelineCancelledRef.current = false;
    const voiceRes = await generateAllVoices(nextScenes);
    if (voiceRes?.aborted || pipelineCancelledRef.current) return;
    const syncedScenes = voiceRes?.scenes || nextScenes;
    const vc = voiceRes?.tracks || new Array(syncedScenes.length).fill(null);
    const imgRes = await generateAllSceneImages(syncedScenes);
    if (!imgRes || pipelineCancelledRef.current) return;
    await renderFinalVideo(imgRes.scenes, imgRes.frames, vc);
  };

  const handleImportCustomScriptFile = async (file: File) => {
    try {
      const content = await file.text();
      setCustomScriptText(content);
      setScriptInputMode('custom');
      const baseTitle = file.name.replace(/\.(txt|md|srt)$/i, '').replace(/[_-]+/g, ' ').trim();
      if (!customScriptTitle.trim() && baseTitle) {
        setCustomScriptTitle(baseTitle.slice(0, 64));
      }
      setStatusText(
        locale === 'id'
          ? `File naskah "${file.name}" berhasil dimuat.`
          : `Script file "${file.name}" loaded.`
      );
    } catch (err) {
      setStatusText(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSceneImageUpload = async (idx: number, file: File) => {
    pushHistory();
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
          stream.getTracks().forEach((tr) => tr.stop());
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
            setStatusText(t('ai.micSavedScene', { num: idx + 1, dur: dur.toFixed(1) }));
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
      const preferredAudioMimes = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const supportedAudioMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? preferredAudioMimes.find((m) => {
              try {
                return MediaRecorder.isTypeSupported(m);
              } catch {
                return false;
              }
            })
          : undefined;
      let recorder: MediaRecorder;
      try {
        recorder = supportedAudioMime
          ? new MediaRecorder(stream, { mimeType: supportedAudioMime })
          : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      micRecorderRef.current = { recorder, chunks, stream };
      recorder.start();
      setMicSceneIdx(idx);
      setStatusText(t('ai.micRecordingScene', { num: idx + 1 }));
    } catch (err) {
      setStatusText(
        t('ai.micFail', { msg: err instanceof Error ? err.message : String(err) })
      );
    }
  };

  const handleAddBlankScene = async () => {
    if (busy) return;
    pushHistory();
    const synced = flushPendingNarrations(scenes);
    const nextIdx = synced.length;
    const prevEnd = totalSec;
    const newScene: AiScene = {
      index: nextIdx,
      visualTitle: `${t('nle.aiDefaultSceneTitle')} #${nextIdx + 1}`,
      narration: t('nle.aiDefaultSceneNarration'),
      captionText: t('nle.aiDefaultSceneNarration'),
      imagePrompt: prompt.trim() || t('nle.aiDefaultSceneTitle'),
      durationSec: 6,
      timestampLabel: `${formatClock(prevEnd)}–${formatClock(prevEnd + 6)}`,
    };
    const nextScenes = [...synced, newScene];
    setScenes(nextScenes);
    setVoices((prev) => [...prev, null]);
    const frame = await renderSceneFrame(newScene, nextIdx, nextScenes.length, theme, aspectRatio);
    setFrames((prev) => [...prev, frame]);
    setSelectedSceneIdx(nextIdx);
    setSelectedBlockId(`sc-${nextIdx}`);
    setPreviewSec(prevEnd);
    setStatusText(t('nle.sceneAddedNotice', { num: nextIdx + 1 }));
  };

  const handleDeleteSceneAt = async (idx: number) => {
    if (busy || scenes.length <= 1 || idx < 0 || idx >= scenes.length) return;
    pushHistory();
    const targetVoice = voices[idx];
    if (targetVoice?.url) {
      try {
        URL.revokeObjectURL(targetVoice.url);
      } catch {}
    }
    const nextScenes = scenes.filter((_, i) => i !== idx).map((sc, i) => ({ ...sc, index: i }));
    const nextVoices = voices.filter((_, i) => i !== idx);
    const nextFrames = frames.filter((_, i) => i !== idx);
    setScenes(nextScenes);
    setVoices(nextVoices);
    setFrames(nextFrames);
    const nextIdx = Math.max(0, Math.min(nextScenes.length - 1, idx));
    setSelectedSceneIdx(nextIdx);
    setSelectedBlockId(`sc-${nextIdx}`);
    setStatusText(t('nle.deletedSceneNotice', { num: idx + 1 }));
  };

  const handleSplitSceneAtPlayhead = async () => {
    if (busy || displayTimeline.length === 0) return;
    const curSegIdx = displayTimeline.findIndex(
      (seg) => previewSec >= seg.startSec - 0.05 && previewSec <= seg.endSec + 0.05
    );
    const segIdx = curSegIdx >= 0 ? curSegIdx : selectedSceneIdx;
    const seg = displayTimeline[segIdx];
    if (!seg) return;
    const splitOffset = previewSec - seg.startSec;
    const d1 =
      splitOffset >= 1.5 && seg.durationSec - splitOffset >= 1.5
        ? Math.round(splitOffset * 10) / 10
        : Math.round((seg.durationSec / 2) * 10) / 10;
    const d2 = Math.max(1.5, Math.round((seg.durationSec - d1) * 10) / 10);

    pushHistory();
    const words = seg.scene.narration.split(/\s+/).filter(Boolean);
    const halfW = Math.max(1, Math.ceil(words.length * (d1 / Math.max(1, seg.durationSec))));
    const part1Text = words.slice(0, halfW).join(' ') || seg.scene.narration;
    const part2Text = words.slice(halfW).join(' ') || seg.scene.narration;

    const sc1: AiScene = {
      ...seg.scene,
      durationSec: d1,
      narration: part1Text,
      captionText: part1Text,
    };
    const sc2: AiScene = {
      ...seg.scene,
      visualTitle: `${seg.scene.visualTitle} (2)`,
      durationSec: d2,
      narration: part2Text,
      captionText: part2Text,
    };

    const nextScenes = [
      ...scenes.slice(0, segIdx),
      sc1,
      sc2,
      ...scenes.slice(segIdx + 1),
    ].map((sc, i) => ({ ...sc, index: i }));

    const nextVoices = [...voices.slice(0, segIdx), voices[segIdx] || null, null, ...voices.slice(segIdx + 1)];
    let nextFrames = frames;
    if (frames.length > 0) {
      const [f1, f2] = await Promise.all([
        renderSceneFrame(sc1, segIdx, nextScenes.length, theme, aspectRatio),
        renderSceneFrame(sc2, segIdx + 1, nextScenes.length, theme, aspectRatio),
      ]);
      nextFrames = [...frames.slice(0, segIdx), f1, f2, ...frames.slice(segIdx + 1)];
    }

    setScenes(nextScenes);
    setVoices(nextVoices);
    setFrames(nextFrames);
    setSelectedSceneIdx(segIdx + 1);
    setSelectedBlockId(`sc-${segIdx + 1}`);
    setStatusText(t('nle.splitDoneScene', { num: segIdx + 1 }));
  };

  const effectiveFullscreen = isFullscreen || isPreviewFsFallback;
  const effectiveWorkspaceFullscreen = isWorkspaceFullscreen || isWorkspaceFsFallback;

  useEffect(() => {
    const syncFullscreen = () => {
      const fsEl = document.fullscreenElement;
      setIsFullscreen(Boolean(fsEl && fsEl === previewContainerRef.current));
      setIsWorkspaceFullscreen(Boolean(fsEl && fsEl === workspaceRef.current));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPreviewFsFallback(false);
        setIsWorkspaceFsFallback(false);
      }
    };
    document.addEventListener('fullscreenchange', syncFullscreen);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    const el = canvasStageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [effectiveFullscreen, effectiveWorkspaceFullscreen]);

  const handleToggleFullscreen = async () => {
    const el = previewContainerRef.current;
    if (!el) return;
    if (isPreviewFsFallback) {
      setIsPreviewFsFallback(false);
      return;
    }
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
        return;
      }
      if (document.fullscreenElement) await document.exitFullscreen();
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
        return;
      }
    } catch {
      // Android WebView / iFrame fallback to CSS viewport fullscreen
    }
    setIsPreviewFsFallback((prev) => !prev);
  };

  const handleToggleWorkspaceFullscreen = async () => {
    const el = workspaceRef.current;
    if (!el) return;
    if (isWorkspaceFsFallback) {
      setIsWorkspaceFsFallback(false);
      return;
    }
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
        return;
      }
      if (document.fullscreenElement) await document.exitFullscreen();
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
        return;
      }
    } catch {
      // Android WebView / iFrame fallback to CSS viewport fullscreen
    }
    setIsWorkspaceFsFallback((prev) => !prev);
  };

  const handleLeftRailClick = (tool: AiLeftRailTool) => {
    setLeftRail(tool);
    if (tool === 'typography') {
      setRightTab('captions');
      window.setTimeout(() => {
        introTypoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    } else if (tool === 'captions') {
      setRightTab('captions');
    } else if (tool === 'audio') {
      setRightTab('inspector');
      window.setTimeout(() => {
        audioInspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    } else if (tool === 'effects') {
      setRightTab('pipeline');
      window.setTimeout(() => {
        effectsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    } else {
      setRightTab('pipeline');
    }
  };

  const filteredScenes = useMemo(() => {
    const q = sceneSearch.trim().toLowerCase();
    return scenes
      .map((sc, index) => ({ sc, index }))
      .filter(({ sc, index }) => {
        if (sceneFilter === 'voiced' && !voices[index]) return false;
        if (sceneFilter === 'custom_art' && !sc.customImageUrl) return false;
        if (!q) return true;
        return (
          sc.visualTitle.toLowerCase().includes(q) ||
          sc.narration.toLowerCase().includes(q)
        );
      });
  }, [scenes, voices, sceneFilter, sceneSearch]);

  const nleVideoBlocks: NleVideoBlock[] = useMemo(() => {
    return displayTimeline.map((seg, idx) => ({
      id: `sc-${idx}`,
      label: `${String(idx + 1).padStart(2, '0')}. ${seg.scene.visualTitle}`,
      start: seg.startSec,
      end: seg.endSec,
      active: idx === selectedSceneIdx,
      selected: selectedBlockId === `sc-${idx}` || (selectedBlockId === null && idx === selectedSceneIdx),
      trimLeftLocked: idx === 0,
      badgeText: seg.voice
        ? seg.voice.source === 'microphone'
          ? t('ai.micBtn')
          : 'TTS'
        : undefined,
    }));
  }, [displayTimeline, selectedSceneIdx, selectedBlockId, t]);

  const nleCues: SubtitleCue[] = useMemo(() => {
    if (!includeCaptions) return [];
    return displayTimeline.map((seg) => ({
      start: seg.startSec,
      end: seg.endSec,
      text: seg.scene.captionText || seg.scene.narration || seg.scene.visualTitle,
    }));
  }, [displayTimeline, includeCaptions]);

  const nleAudioBars = useMemo(() => {
    if (!displayTimeline.length || displayTotalSec <= 0) return [];
    const count = 120;
    const bars: number[] = [];
    for (let i = 0; i < count; i++) {
      const sec = (i / count) * displayTotalSec;
      const seg = displayTimeline.find((s) => sec >= s.startSec && sec <= s.endSec);
      if (seg?.voice) {
        const wave = 0.38 + Math.abs(Math.sin(i * 0.72 + seg.index)) * 0.56;
        bars.push(Math.min(1, wave));
      } else {
        bars.push(0.08);
      }
    }
    return bars;
  }, [displayTimeline, displayTotalSec]);

  const activeScene = scenes[selectedSceneIdx] || scenes[0] || null;
  const activePresetQuick: 'bold' | 'clean' | 'minimal' | null =
    captionSettings.style === 'tiktok_stroke' || captionSettings.style === 'hormozi'
      ? 'bold'
      : captionSettings.style === 'capcut'
        ? 'clean'
        : captionSettings.style === 'clean'
          ? 'minimal'
          : null;
  const zoomScale = previewZoom === 'fit' ? 1 : Number(previewZoom);
  const stageFitScale =
    stageSize.w > 48 && stageSize.h > 48
      ? Math.min((stageSize.w - 16) / ratioSpec.width, (stageSize.h - 12) / ratioSpec.height)
      : 0;
  const canvasDisplayW =
    stageFitScale > 0 ? Math.max(96, Math.floor(ratioSpec.width * stageFitScale * zoomScale)) : undefined;
  const canvasDisplayH =
    stageFitScale > 0 ? Math.max(96, Math.floor(ratioSpec.height * stageFitScale * zoomScale)) : undefined;

  return (
    <div
      ref={workspaceRef}
      className={
        isWorkspaceFullscreen
          ? 'bg-[#070c17] h-dvh w-screen flex flex-col overflow-hidden'
          : isWorkspaceFsFallback
            ? 'fixed inset-0 z-[70] bg-[#070c17] h-dvh w-screen flex flex-col overflow-hidden'
            : 'bg-[#070c17] border border-[#1a2b52] rounded-xl overflow-hidden flex flex-col lg:flex-1 lg:min-h-0'
      }
    >
      {/* 1. TOP NLE WORKSPACE HEADER */}
      <header className="px-3 py-2 bg-[#0a1329] border-b border-[#1a2b52] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Clapperboard className="w-4 h-4 text-[#ff6b00] shrink-0" />
          <div className="min-w-0 max-w-[180px] sm:max-w-[260px]">
            <div className="text-xs font-bold text-white truncate" title={title || t('ai.autoVideoProject')}>
              {title || t('ai.autoVideoProject')}
            </div>
          </div>

          <div className="flex items-center gap-1 border-l border-[#1e3159] pl-2 shrink-0">
            <button
              type="button"
              disabled={undoStack.length === 0 || busy}
              onClick={handleUndoAi}
              title={`${t('nle.undo')} (Ctrl+Z)`}
              aria-label={t('nle.undo')}
              className="p-1.5 rounded-md bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-[#dce6f7] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0 || busy}
              onClick={handleRedoAi}
              title={`${t('nle.redo')} (Ctrl+Shift+Z)`}
              aria-label={t('nle.redo')}
              className="p-1.5 rounded-md bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-[#dce6f7] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <span
              className={`ml-1 inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                isSaved ? 'text-[#8ca3cf]' : 'text-[#c7ff55]'
              }`}
            >
              <Check className="w-3 h-3" />
              {isSaved ? t('nle.saved') : t('nle.unsaved')}
            </span>
          </div>
        </div>

        {/* Aspect Ratio Segmented Selector */}
        <div className="flex items-center gap-1 p-0.5 bg-[#070c17] border border-[#1e3159] rounded-lg shrink-0">
          {AI_ASPECT_RATIOS.map((opt) => {
            const selected = aspectRatio === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={busy}
                onClick={() => void handleSelectAspectRatio(opt.id)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  selected ? 'bg-[#ff6b00] text-[#070e20]' : 'text-[#93a7cc] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Right Top Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden xl:inline text-[11px] font-mono tabular-nums text-[#93a7cc] whitespace-nowrap">
            {exportDims.width}×{exportDims.height} · 30fps
          </span>

          {(prompt.trim() || scenes.length > 0) && !busy && (
            <button
              type="button"
              onClick={() => void handleResetProject()}
              className="px-2.5 py-1.5 rounded-lg bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-xs font-semibold text-[#dce6f7] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {t('ai.resetProjectBtn')}
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveAiProject()}
            className="px-2.5 py-1.5 rounded-lg bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-xs font-semibold text-[#c7ff55] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
          >
            <Save className="w-3.5 h-3.5" />
            {t('nle.saveBtn')}
          </button>

          {busy ? (
            <button
              type="button"
              onClick={handleCancelPipeline}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              {t('ai.cancelBtn')} ({Math.round(progressPct)}%)
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (frames.length > 0 && scenes.length > 0) {
                  void renderFinalVideo();
                } else {
                  void handleRunAll();
                }
              }}
              className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-[#e4ecfa] text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Clapperboard className="w-3.5 h-3.5" />
              {t('nle.renderBtn')}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleToggleWorkspaceFullscreen()}
            title={isWorkspaceFullscreen ? t('nle.exitFullscreenTip') : t('nle.workspaceFullscreenTip')}
            aria-label={isWorkspaceFullscreen ? t('nle.exitFullscreenTip') : t('nle.workspaceFullscreenTip')}
            className="p-1.5 rounded-lg bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-[#dce6f7] cursor-pointer shrink-0 transition-colors"
          >
            {isWorkspaceFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {/* 2. MIDDLE 4-ZONE NLE WORKSPACE */}
      <div className="grid grid-cols-1 lg:grid-cols-[52px_264px_minmax(0,1fr)_330px] flex-1 min-h-[420px] lg:min-h-0">
        {/* ZONE A: Vertical Tool Rail */}
        <nav
          aria-label={t('nle.timelineRegionAria')}
          className="bg-[#081022] border-b lg:border-b-0 lg:border-r border-[#1a2b52] flex lg:flex-col items-center justify-around lg:justify-start gap-1 p-1.5 shrink-0"
        >
          {(
            [
              { id: 'scenes', icon: Film, label: t('nle.railScenes') },
              { id: 'typography', icon: Type, label: t('nle.railTypo') },
              { id: 'captions', icon: Subtitles, label: t('nle.railCaptions') },
              { id: 'audio', icon: Volume2, label: t('nle.railAudio') },
              { id: 'effects', icon: Wand2, label: t('nle.railEffects') },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = leftRail === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleLeftRailClick(item.id)}
                className={`w-full lg:w-10 py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 text-[10px] font-semibold cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#16264d] text-[#c7ff55] border border-[#2a4173]'
                    : 'text-[#8ca3cf] hover:text-white hover:bg-[#0e1936]'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-full">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* ZONE B: Scene Browser */}
        <aside className="bg-[#0a1329] border-b lg:border-b-0 lg:border-r border-[#1a2b52] flex flex-col min-h-0 max-h-[340px] lg:max-h-none">
          <div className="p-2.5 border-b border-[#1a2b52] space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-bold text-white font-mono tabular-nums whitespace-nowrap">
                {t('nle.scenesHeader', { count: scenes.length })}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (prompt.trim().length >= 3) {
                      void generateScript();
                    } else {
                      setRightTab('pipeline');
                      window.setTimeout(() => promptInputRef.current?.focus(), 40);
                    }
                  }}
                  className="px-2 py-1 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[10.5px] font-semibold text-[#c7ff55] whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  {t('nle.suggestBtn')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAddBlankScene()}
                  className="px-2 py-1 rounded-md bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-[10.5px] font-bold inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3 h-3" />
                  {t('nle.newSceneBtn')}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#070c17] border border-[#1a2b52] rounded-lg">
              {(
                [
                  { id: 'all', label: t('nle.filterAll') },
                  { id: 'voiced', label: t('nle.filterVoiced') },
                  { id: 'custom_art', label: t('nle.filterCustomArt') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSceneFilter(tab.id)}
                  className={`py-1 px-1 rounded-md text-[10.5px] font-semibold truncate cursor-pointer ${
                    sceneFilter === tab.id
                      ? 'bg-white text-[#070e20]'
                      : 'text-[#93a7cc] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8ca3cf] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={sceneSearch}
                onChange={(e) => setSceneSearch(e.target.value)}
                placeholder={t('nle.searchScenesPh')}
                className="w-full bg-[#070c17] text-[#e4ecfa] border border-[#1e3159] rounded-lg pl-7 pr-2.5 py-1.5 text-[11px] focus:border-[#ff6b00] focus-visible:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-2">
            {filteredScenes.length === 0 ? (
              <div className="border border-dashed border-[#24396b] rounded-lg p-4 text-center text-[11px] text-[#8ca3cf]">
                {t('ai.emptyScenesHint')}
              </div>
            ) : (
              filteredScenes.map(({ sc, index }) => {
                const isActive = index === selectedSceneIdx;
                const frame = frames[index];
                const voice = voices[index];
                const segStart = timeline[index]?.startSec ?? 0;

                return (
                  <article
                    key={`${sc.index}-${index}`}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isActive}
                    onClick={() => {
                      setSelectedSceneIdx(index);
                      setSelectedBlockId(`sc-${index}`);
                      setSelectedCueIndex(null);
                      schedulePreviewScrub(segStart);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedSceneIdx(index);
                        setSelectedBlockId(`sc-${index}`);
                        schedulePreviewScrub(segStart);
                      }
                    }}
                    className={`rounded-lg border p-2 cursor-pointer transition-colors space-y-1.5 ${
                      isActive
                        ? 'bg-[#122042] border-[#ff6b00]'
                        : 'bg-[#070c17] border-[#1a2b52] hover:border-[#2a4173]'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <div className="w-12 h-10 rounded bg-[#0c1733] border border-[#1e3159] overflow-hidden relative shrink-0 flex items-center justify-center">
                        {frame ? (
                          <img src={frame.dataUrl} alt={sc.visualTitle} className="w-full h-full object-cover" />
                        ) : (
                          <Film className="w-4 h-4 text-[#4a6299]" />
                        )}
                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[9.5px] font-mono tabular-nums text-white">
                          {Math.round(sc.durationSec)}s
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3 className="text-[11.5px] font-semibold text-white leading-snug line-clamp-2">
                          {String(index + 1).padStart(2, '0')}. {sc.visualTitle}
                        </h3>
                        <div className="flex items-center justify-between gap-1 mt-1 text-[10px] font-mono tabular-nums">
                          <span className="text-[#93a7cc] truncate">
                            {sc.timestampLabel}
                            {voice ? ` · ${voice.source === 'microphone' ? t('ai.micBtn') : 'TTS'}` : ''}
                          </span>
                          {sc.customImageUrl && (
                            <span className="text-[#c7ff55] font-semibold shrink-0">{t('ai.customArtBadge')}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {isActive && (
                      <div
                        className="flex items-center justify-between gap-1 pt-1 border-t border-[#1a2b52]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center gap-1 text-[10px] font-mono">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              pushHistory();
                              setScenes((prev) =>
                                prev.map((it, i) =>
                                  i === index
                                    ? { ...it, durationSec: Math.max(2, Math.round((it.durationSec - 1) * 10) / 10) }
                                    : it
                                )
                              );
                            }}
                            className="px-1.5 py-0.5 rounded bg-[#16264d] border border-[#2a4173] text-[#dce6f7] cursor-pointer"
                          >
                            -1s
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              pushHistory();
                              setScenes((prev) =>
                                prev.map((it, i) =>
                                  i === index
                                    ? { ...it, durationSec: Math.round((it.durationSec + 1) * 10) / 10 }
                                    : it
                                )
                              );
                            }}
                            className="px-1.5 py-0.5 rounded bg-[#16264d] border border-[#2a4173] text-[#dce6f7] cursor-pointer"
                          >
                            +1s
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={busy || scenes.length <= 1}
                          onClick={() => void handleDeleteSceneAt(index)}
                          title={t('nle.deleteBtn')}
                          className="p-1 rounded bg-[#16264d] hover:bg-red-950/60 text-[#93a7cc] hover:text-red-300 cursor-pointer disabled:opacity-35"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </aside>

        {/* ZONE C: Center Canvas Preview & Transport */}
        <section
          ref={previewContainerRef}
          className={
            isFullscreen
              ? 'bg-[#03060d] flex flex-col items-center justify-between h-dvh w-screen p-3 sm:p-4 relative overflow-hidden'
              : isPreviewFsFallback
                ? 'fixed inset-0 z-[75] bg-[#03060d] flex flex-col items-center justify-between h-dvh w-screen p-3 sm:p-4 relative overflow-hidden'
                : 'bg-[#050912] flex flex-col items-center justify-between min-h-0 p-2 relative overflow-hidden'
          }
        >
          <div
            ref={canvasStageRef}
            className="flex-1 w-full min-h-[260px] h-[42dvh] lg:h-auto lg:min-h-0 flex overflow-auto p-1"
          >
            <div className="relative m-auto shrink-0 flex items-center justify-center">
              <canvas
                ref={canvasRef}
                width={ratioSpec.width}
                height={ratioSpec.height}
                style={{
                  width: canvasDisplayW ? `${canvasDisplayW}px` : undefined,
                  height: canvasDisplayH ? `${canvasDisplayH}px` : undefined,
                  aspectRatio: ratioSpec.cssAspect,
                }}
                className={`block bg-[#070e20] border border-[#24396b] rounded-lg shadow-2xl ${
                  canvasDisplayW ? '' : 'max-h-[420px] max-w-full w-auto'
                }`}
              />
            </div>
          </div>

          {busy && (
            <div className="mt-1.5 w-full max-w-md rounded-lg bg-[#0a1329] border border-[#ff6b00]/60 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] shrink-0">
              <span className="text-[#dce6f7] truncate">{progressLabel || t('ai.monProcessing')}</span>
              <span className="font-mono font-bold text-[#c7ff55] shrink-0">
                {Math.round(progressPct)}%
              </span>
            </div>
          )}

          {finalVideo && (
            <div className="mt-1.5 px-3 py-1.5 rounded-lg bg-[#0c1733] border border-emerald-500/40 flex flex-wrap items-center justify-center gap-2 text-xs shrink-0">
              <span className="text-emerald-300 font-bold">
                {t('ai.finalReady')} ({finalVideo.aspectRatio})
              </span>
              <a
                href={finalVideo.url}
                download={`video-ai-${getAiAspectRatioSpec(finalVideo.aspectRatio).fileTag}.${finalVideo.ext}`}
                className="px-2.5 py-1 rounded bg-[#c7ff55] text-[#070e20] text-[11px] font-bold inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" />
                {t('ai.downloadMb', { mb: (finalVideo.sizeBytes / (1024 * 1024)).toFixed(1) })}
              </a>
              {canNativeShareFiles() && (
                <button
                  type="button"
                  disabled={sharingFinalVideo}
                  onClick={async () => {
                    setSharingFinalVideo(true);
                    try {
                      const finalSpec = getAiAspectRatioSpec(finalVideo.aspectRatio);
                      await shareBlobWithNativeSheet({
                        blob: finalVideo.blob,
                        url: finalVideo.url,
                        filename: `video-ai-${finalSpec.fileTag}.${finalVideo.ext}`,
                        title: title || t('nav.aiVideo'),
                      });
                    } finally {
                      setSharingFinalVideo(false);
                    }
                  }}
                  className="px-2.5 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#ff8224] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <Share2 className="w-3 h-3" />
                  {t('ai.shareVideoBtn')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const finalSpec = getAiAspectRatioSpec(finalVideo.aspectRatio);
                  const file = new File(
                    [finalVideo.blob],
                    `video-ai-${finalSpec.fileTag}.${finalVideo.ext}`,
                    { type: finalVideo.blob.type || 'video/webm' }
                  );
                  onSendToStudio(file, finalVideo.srtText, title || t('nav.aiVideo'));
                }}
                className="px-2.5 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[11px] font-semibold text-white cursor-pointer"
              >
                {t('ai.sendToStudio')}
              </button>
            </div>
          )}

          {effectiveFullscreen && (
            <div className="w-full max-w-2xl px-3 pt-1.5 shrink-0 flex items-center gap-2.5">
              <span className="font-mono tabular-nums text-[11px] text-[#dce6f7] shrink-0">
                {formatClock(previewSec)}
              </span>
              <input
                type="range"
                aria-label={t('nle.timelineRegionAria')}
                min={0}
                max={Math.max(1, totalSec)}
                step={0.05}
                value={Math.min(Math.max(1, totalSec), previewSec)}
                onChange={(e) => schedulePreviewScrub(Number(e.target.value))}
                className="flex-1 cursor-pointer accent-[#ff6b00]"
              />
              <span className="font-mono tabular-nums text-[11px] text-[#93a7cc] shrink-0">
                {formatClock(Math.max(1, totalSec))}
              </span>
            </div>
          )}

          {/* Transport Bar */}
          <div className="mt-1.5 px-3 py-1 rounded-full bg-[#0a1329] border border-[#1e3159] flex flex-wrap items-center justify-center gap-2 shadow-lg shrink-0">
            <button
              type="button"
              disabled={!canPreviewPlay}
              onClick={() => schedulePreviewScrub(Math.max(0, previewSec - 1))}
              title={t('nle.stepBackTip')}
              className="px-2 py-1 rounded-md hover:bg-[#16264d] text-[11px] font-mono text-[#dce6f7] cursor-pointer disabled:opacity-40"
            >
              &lt;
            </button>

            <button
              type="button"
              disabled={!canPreviewPlay}
              onClick={() => {
                // Unlock AudioContext synchronously inside user gesture so preview voice plays reliably
                ensurePreviewAudioCtx();
                if (!previewPlaying && previewSec >= activePreviewTotalSec - 0.1) {
                  previewSecRef.current = 0;
                  setPreviewSec(0);
                }
                setPreviewPlaying((p) => !p);
              }}
              aria-label={previewPlaying ? t('studio.pause') : t('ai.previewBtn')}
              className="w-8 h-8 rounded-full bg-white hover:bg-[#e4ecfa] text-[#070e20] inline-flex items-center justify-center cursor-pointer disabled:opacity-40 shrink-0"
            >
              {previewPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
            </button>

            <button
              type="button"
              disabled={!canPreviewPlay}
              onClick={() => schedulePreviewScrub(Math.min(activePreviewTotalSec, previewSec + 1))}
              title={t('nle.stepFwdTip')}
              className="px-2 py-1 rounded-md hover:bg-[#16264d] text-[11px] font-mono text-[#dce6f7] cursor-pointer disabled:opacity-40"
            >
              &gt;
            </button>

            <span className="font-mono tabular-nums text-[11px] text-[#dce6f7] px-1 whitespace-nowrap">
              {formatClock(previewSec)} / {formatClock(activePreviewTotalSec)}
            </span>

            <button
              type="button"
              onClick={() => setPreviewMuted((m) => !m)}
              title={
                previewMuted
                  ? locale === 'id'
                    ? 'Aktifkan suara preview'
                    : 'Unmute preview audio'
                  : locale === 'id'
                    ? 'Bisukan suara preview'
                    : 'Mute preview audio'
              }
              aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
              className={`p-1 rounded cursor-pointer transition ${
                previewMuted
                  ? 'bg-red-500/20 text-red-300 hover:bg-red-500/30'
                  : hasAnyVoice
                    ? 'text-[#c7ff55] hover:bg-[#16264d]'
                    : 'text-[#8ca3cf] hover:bg-[#16264d]'
              }`}
            >
              {previewMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            <div className="h-4 w-px bg-[#1e3159]" />

            <select
              aria-label={t('nle.zoomFit')}
              value={previewZoom}
              onChange={(e) => setPreviewZoom(e.target.value as ZoomSetting)}
              className="bg-[#070c17] text-[#dce6f7] border border-[#24396b] rounded-md px-1.5 py-0.5 text-[10.5px] font-mono cursor-pointer"
            >
              <option value="fit">{t('nle.zoomFit')}</option>
              <option value="0.75">75%</option>
              <option value="1">100%</option>
              <option value="1.25">125%</option>
            </select>

            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              title={isFullscreen ? t('nle.exitFullscreenTip') : t('nle.fullscreenTip')}
              aria-label={isFullscreen ? t('nle.exitFullscreenTip') : t('nle.fullscreenTip')}
              className="p-1 rounded hover:bg-[#16264d] text-[#dce6f7] cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </section>

        {/* ZONE D: Right Inspector / Captions / Script & Render Panel */}
        <aside className="bg-[#0a1329] border-t lg:border-t-0 lg:border-l border-[#1a2b52] flex flex-col min-h-0 max-h-[620px] lg:max-h-none">
          <div className="p-2 border-b border-[#1a2b52] shrink-0">
            <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#070c17] border border-[#1a2b52] rounded-lg">
              {(
                [
                  { id: 'inspector', label: t('nle.tabInspector') },
                  { id: 'captions', label: t('nle.tabCaptions') },
                  { id: 'pipeline', label: t('nle.tabPipeline') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRightTab(tab.id)}
                  className={`py-1.5 px-1.5 rounded-md text-xs font-semibold truncate cursor-pointer whitespace-nowrap ${
                    rightTab === tab.id
                      ? 'bg-white text-[#070e20]'
                      : 'text-[#93a7cc] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
            {/* INSPECTOR TAB */}
            {rightTab === 'inspector' && (
              <>
                {/* Active Scene Summary & Hook Intro Focus */}
                <div className="space-y-2 pb-3 border-b border-[#1a2b52]">
                  <p className="text-[11px] text-[#93a7cc] leading-relaxed">
                    {t('nle.aiHookBannerHint')}
                  </p>
                  {activeScene && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold text-white">
                        {String(selectedSceneIdx + 1).padStart(2, '0')}. {activeScene.visualTitle}
                      </label>
                      <SceneNarrationInput
                        index={selectedSceneIdx}
                        value={activeScene.narration}
                        onDraftChange={handleNarrationDraftChange}
                        onCommit={handleNarrationCommit}
                      />
                    </div>
                  )}
                </div>

                {/* Intro Typography Title (prominent right below active scene) */}
                <div className="pb-3 border-b border-[#1a2b52]">
                  <IntroTypographyPanel
                    compact
                    settings={hookOverlay}
                    onChange={onChangeHookOverlay}
                    titleValue={introTitle}
                    onChangeTitle={(nextVal) => {
                      setIntroTitle(nextVal);
                      onChangeHookOverlay({ customTitle: nextVal });
                      setIsSaved(false);
                    }}
                    titlePlaceholder={title || t('introTypo.aiPlaceholder')}
                    defaultTitleFallback={title || undefined}
                    maxDurationSec={displayTotalSec}
                    onFontReady={handleFontReady}
                    onPreviewAtStart={() => schedulePreviewScrub(resolvedHookOverlay.startSec + 0.15)}
                  />
                </div>

                {/* Caption Style */}
                <div className="space-y-3 pb-3 border-b border-[#1a2b52]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">{t('nle.captionStyleHeading')}</span>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-[#dce6f7] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeCaptions}
                        onChange={(e) => {
                          pushHistory();
                          setIncludeCaptions(e.target.checked);
                        }}
                      />
                      <span>{t('ai.includeCaptions')}</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeCaptionSettings({
                          showCaptions: true,
                          style: 'tiktok_stroke',
                          fontFamily: '"Anton", Impact, sans-serif',
                          highlightColor: '#c7ff55',
                          caps: true,
                          fontWeight: '800',
                          wordHighlight: true,
                        })
                      }
                      className={`py-2 px-1.5 rounded-lg border text-center cursor-pointer ${
                        activePresetQuick === 'bold'
                          ? 'bg-[#16264d] border-white text-white'
                          : 'bg-[#070c17] border-[#1e3159] text-[#dce6f7]'
                      }`}
                    >
                      <div className="text-xs font-extrabold">AA</div>
                      <div className="text-[10px] text-[#93a7cc] mt-0.5 truncate">{t('nle.presetBoldPop')}</div>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onChangeCaptionSettings({
                          showCaptions: true,
                          style: 'capcut',
                          fontFamily: '"Montserrat", "Plus Jakarta Sans", sans-serif',
                          highlightColor: '#ffe45c',
                          caps: false,
                          fontWeight: '800',
                          wordHighlight: true,
                        })
                      }
                      className={`py-2 px-1.5 rounded-lg border text-center cursor-pointer ${
                        activePresetQuick === 'clean'
                          ? 'bg-[#16264d] border-white text-white'
                          : 'bg-[#070c17] border-[#1e3159] text-[#dce6f7]'
                      }`}
                    >
                      <div className="text-xs font-bold">Aa</div>
                      <div className="text-[10px] text-[#93a7cc] mt-0.5 truncate">{t('nle.presetCleanSub')}</div>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onChangeCaptionSettings({
                          showCaptions: true,
                          style: 'clean',
                          fontFamily: '"Poppins", "Plus Jakarta Sans", sans-serif',
                          highlightColor: '#ffffff',
                          caps: false,
                          fontWeight: '700',
                          wordHighlight: false,
                        })
                      }
                      className={`py-2 px-1.5 rounded-lg border text-center cursor-pointer ${
                        activePresetQuick === 'minimal'
                          ? 'bg-[#16264d] border-white text-white'
                          : 'bg-[#070c17] border-[#1e3159] text-[#dce6f7]'
                      }`}
                    >
                      <div className="text-xs font-medium">Aa</div>
                      <div className="text-[10px] text-[#93a7cc] mt-0.5 truncate">{t('nle.presetMinimal')}</div>
                    </button>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-[#b8c7e3]">{t('nle.fontLabel')}</label>
                    <select
                      aria-label={t('nle.fontLabel')}
                      value={captionSettings.fontFamily}
                      onChange={(e) => onChangeCaptionSettings({ fontFamily: e.target.value })}
                      className="w-full bg-[#070c17] text-white border border-[#24396b] rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      {FONT_CATALOG.map((f) => (
                        <option key={f.id} value={f.value}>
                          {t(`fontTag.${f.id}` as Parameters<typeof t>[0])}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-[#b8c7e3]">
                      {t('nle.highlightColorLabel')}
                    </span>
                    <div className="flex items-center gap-2">
                      {HIGHLIGHT_SWATCHES.map((sw) => {
                        const active = captionSettings.highlightColor.toLowerCase() === sw.color.toLowerCase();
                        const sKey = SWATCH_KEY_MAP[sw.color.toLowerCase()] || 'lime';
                        return (
                          <button
                            key={sw.color}
                            type="button"
                            aria-label={t(`swatch.${sKey}` as Parameters<typeof t>[0])}
                            title={t(`swatch.${sKey}` as Parameters<typeof t>[0])}
                            onClick={() => onChangeCaptionSettings({ highlightColor: sw.color })}
                            className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                              active ? 'ring-2 ring-white scale-110' : 'opacity-85 hover:opacity-100'
                            }`}
                            style={{ backgroundColor: sw.color }}
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#b8c7e3]">{t('nle.sizeLabel')}</span>
                      <span className="font-mono tabular-nums text-white">{captionSettings.fontSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={34}
                      value={captionSettings.fontSize}
                      onChange={(e) => onChangeCaptionSettings({ fontSize: Number(e.target.value) })}
                      className="w-full cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-[#b8c7e3]">
                      {t('nle.safeZoneLabel')}
                    </span>
                    <div className="grid grid-cols-4 gap-1 p-0.5 bg-[#070c17] border border-[#1a2b52] rounded-lg">
                      {(
                        [
                          { id: 'lower', label: t('nle.safeTiktok') },
                          { id: 'center', label: t('nle.safeCenter') },
                          { id: 'bottom', label: t('nle.safeBottom') },
                          { id: 'top', label: t('nle.safeTop') },
                        ] as Array<{ id: SubtitlePosition; label: string }>
                      ).map((pos) => (
                        <button
                          key={pos.id}
                          type="button"
                          onClick={() => onChangeCaptionSettings({ position: pos.id })}
                          className={`py-1 px-1 rounded-md text-[10px] font-semibold truncate cursor-pointer ${
                            captionSettings.position === pos.id
                              ? 'bg-white text-[#070e20]'
                              : 'text-[#93a7cc] hover:text-white'
                          }`}
                        >
                          {pos.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div>
                      <div className="text-xs font-semibold text-white">{t('nle.wordHighlightTitle')}</div>
                      <div className="text-[10.5px] text-[#8ca3cf]">{t('nle.wordHighlightDesc')}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={captionSettings.wordHighlight !== false}
                      onClick={() =>
                        onChangeCaptionSettings({
                          wordHighlight: captionSettings.wordHighlight === false,
                        })
                      }
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                        captionSettings.wordHighlight !== false ? 'bg-white' : 'bg-[#1e3159]'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full transition-transform ${
                          captionSettings.wordHighlight !== false
                            ? 'translate-x-5 bg-[#070e20]'
                            : 'translate-x-0 bg-white'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Audio & Cleanup */}
                <div ref={audioInspectorRef} className="space-y-3">
                  <div className="text-xs font-bold text-white">{t('nle.audioCleanupHeading')}</div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">{t('ai.enhanceAudio')}</div>
                      <div className="text-[10.5px] text-[#8ca3cf]">{t('nle.voiceEnhanceDesc')}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enhanceAudio}
                      onClick={() => {
                        pushHistory();
                        setEnhanceAudio((v) => !v);
                      }}
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 cursor-pointer shrink-0 ${
                        enhanceAudio ? 'bg-[#c7ff55]' : 'bg-[#1e3159]'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full transition-transform ${
                          enhanceAudio ? 'translate-x-5 bg-[#070e20]' : 'translate-x-0 bg-white'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#b8c7e3]">{t('ai.audioGain')}</span>
                      <span className="font-mono tabular-nums text-white">{audioGainPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={180}
                      value={audioGainPct}
                      onChange={(e) => setAudioGainPct(Number(e.target.value))}
                      className="w-full cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <select
                      value={voiceName}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        stopVoiceSample();
                        setSamplePreviewMeta(null);
                        setVoiceName(nextId);
                      }}
                      className="w-full bg-[#070c17] text-white border border-[#24396b] rounded-lg px-2 py-1.5 text-xs"
                    >
                      {allVoiceOptions.map((vp) => (
                        <option key={vp.id} value={vp.id}>
                          {vp.label}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={voiceStyle}
                        onChange={(e) => {
                          stopVoiceSample();
                          setSamplePreviewMeta(null);
                          setVoiceStyle(e.target.value);
                        }}
                        className="flex-1 min-w-0 bg-[#070c17] text-white border border-[#24396b] rounded-lg px-2 py-1.5 text-xs"
                      >
                        <option value="original">
                          {locale === 'id' ? 'Gaya Asli (Original)' : 'Original Voice Style'}
                        </option>
                        <option value="Calm, warm documentary storyteller">{t('ai.styleCalm')}</option>
                        <option value="Clear, engaging short-form video narrator">{t('ai.styleShorts')}</option>
                        <option value="Bright, friendly and engaging host">
                          {locale === 'id' ? 'Cerah, Ramah & Energik' : 'Bright, Friendly & Engaging'}
                        </option>
                        <option value="Energetic, fast-paced YouTube creator">{t('ai.styleEnergetic')}</option>
                        <option value="Confident professional presenter">{t('ai.stylePro')}</option>
                      </select>
                      <button
                        type="button"
                        disabled={loadingSampleId === selectedVoicePreset.id}
                        onClick={() => void handleToggleVoiceSample(selectedVoicePreset.id)}
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer shrink-0 inline-flex items-center gap-1 ${
                          playingSampleId === selectedVoicePreset.id
                            ? 'bg-[#c7ff55] text-[#070e20] border-[#c7ff55]'
                            : 'bg-[#16264d] border-[#2a4173] text-white'
                        }`}
                      >
                        {loadingSampleId === selectedVoicePreset.id ? (
                          <VoiceSampleSpinner />
                        ) : playingSampleId === selectedVoicePreset.id ? (
                          <Square className="w-2.5 h-2.5 fill-current" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                        {playingSampleId === selectedVoicePreset.id
                          ? t('ai.stopSample')
                          : locale === 'id'
                            ? 'Play'
                            : 'Play'}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* CAPTIONS TAB */}
            {rightTab === 'captions' && (
              <div className="space-y-4">
                <div className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeCaptions}
                      onChange={(e) => setIncludeCaptions(e.target.checked)}
                    />
                    <span>{t('ai.includeCaptions')}</span>
                  </label>
                  {finalVideo && (
                    <div className="flex items-center gap-1.5">
                      <a
                        href={`data:text/plain;charset=utf-8,${encodeURIComponent(finalVideo.srtText)}`}
                        download="ai-video-subtitles.srt"
                        className="px-2.5 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[11px] font-semibold text-[#c7ff55] inline-flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        .SRT
                      </a>
                    </div>
                  )}
                </div>

                {/* Full Intro Typography Title right near top of Captions tab */}
                <div ref={introTypoSectionRef}>
                  <IntroTypographyPanel
                    settings={hookOverlay}
                    onChange={onChangeHookOverlay}
                    titleValue={introTitle}
                    onChangeTitle={(nextVal) => {
                      setIntroTitle(nextVal);
                      onChangeHookOverlay({ customTitle: nextVal });
                      setIsSaved(false);
                    }}
                    titlePlaceholder={title || t('introTypo.aiPlaceholder')}
                    defaultTitleFallback={title || undefined}
                    maxDurationSec={displayTotalSec}
                    onFontReady={handleFontReady}
                    onPreviewAtStart={() => schedulePreviewScrub(resolvedHookOverlay.startSec + 0.15)}
                  />
                </div>

                <CaptionStylePanel
                  settings={captionSettings}
                  onChange={onChangeCaptionSettings}
                  onFontReady={handleFontReady}
                />
              </div>
            )}

            {/* PIPELINE (SCRIPT & RENDER) TAB */}
            {rightTab === 'pipeline' && (
              <div className="space-y-4">
                {/* Guide Accordion */}
                <section className="bg-[#070c17] border border-[#1e3159] rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowGuide((v) => !v)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#0e1936] cursor-pointer"
                  >
                    <span className="text-xs font-bold text-white inline-flex items-center gap-1.5 truncate">
                      <BookOpen className="w-3.5 h-3.5 text-[#c7ff55] shrink-0" />
                      {t('ai.guideTitle')}
                    </span>
                    {showGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                  {showGuide && (
                    <div className="p-3 border-t border-[#1e3159] space-y-2 text-[11px] text-[#b8c7e3]">
                      <div className="font-bold text-[#c7ff55]">{t('ai.step1Title')}</div>
                      <p>{t('ai.step1Desc')}</p>
                      <div className="font-bold text-[#c7ff55]">{t('ai.step2Title')}</div>
                      <p>{t('ai.step2Desc')}</p>
                      <div className="font-bold text-[#c7ff55]">{t('ai.step3Title')}</div>
                      <p>{trRatio('ai.step3Desc')}</p>
                      <div className="font-bold text-[#c7ff55]">{t('ai.step4Title')}</div>
                      <p>{t('ai.step4Desc')}</p>
                    </div>
                  )}
                </section>

                {/* Stage 1: Script, Hardware & Engine */}
                <section className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xs font-bold text-white">{t('ai.stage1Title')}</h2>
                    {!busy ? (
                      <button
                        type="button"
                        onClick={handleRunAll}
                        className="px-3 py-1 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Clapperboard className="w-3 h-3" />
                        {t('ai.runAllBtn')}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleCancelPipeline}
                        className="px-3 py-1 rounded-lg bg-red-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        {t('ai.cancelBtn')}
                      </button>
                    )}
                  </div>

                  {/* AI Engine & Hardware Box */}
                  <div className="bg-[#0a1329] border border-[#1e3159] rounded-lg px-3 py-2 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-white inline-flex items-center gap-1.5 truncate">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-[#c7ff55] shrink-0" />
                        {isRunningDesktop
                          ? hasActiveDesktopUserKey
                            ? t('ai.engineStatusCloud', { name: activeCloudPreset.shortLabel })
                            : t('ai.engineStatusLocalOpt')
                          : isRunningAndroid
                            ? hasActiveByokKey
                              ? t('ai.engineStatusCloud', { name: byokConfig.activePreset.shortLabel })
                              : t('ai.engineStatusAndroidOpt')
                            : hasActiveByokKey
                              ? t('ai.engineStatusCloud', { name: byokConfig.activePreset.shortLabel })
                              : webApiReady
                                ? t('ai.engineStatusDefault')
                                : t('ai.engineStatusNeedsKey')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAiEngineSettings((v) => !v)}
                        className="px-2 py-0.5 rounded bg-[#16264d] border border-[#2a4173] text-[10.5px] text-[#dce6f7] cursor-pointer shrink-0"
                      >
                        {showAiEngineSettings ? t('ai.hideEngineHw') : t('ai.showEngineHw')}
                      </button>
                    </div>

                    {showAiEngineSettings && (
                      <div className="pt-2 border-t border-[#1e3159] space-y-2.5">
                        {hasLocalAiRuntime ? (
                          <DesktopAiControlPanel
                            isAndroid={isRunningAndroid}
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
                          <div className="space-y-2">
                            <AiApiKeyBox defaultOpen onStatusMessage={setStatusText} />
                            <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-2.5 flex items-center justify-between gap-2">
                              <span className="text-[11px] text-[#93a7cc]">{t('ai.desktopProfileLabel')}</span>
                              <button
                                type="button"
                                onClick={() => setWebTierModalOpen(true)}
                                className="px-2 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[10.5px] font-semibold text-[#c7ff55] cursor-pointer"
                              >
                                {t('ai.openTierSelectorBtn')}
                              </button>
                            </div>
                          </div>
                        )}

                        {hasLocalAiRuntime && (
                          <HardwareMonitor
                            pipelineStage={activePipelineStage ?? (previewPlaying ? 'preview' : 'idle')}
                            pipelineStageLabel={
                              activePipelineStage
                                ? progressLabel || t('ai.monProcessing')
                                : previewPlaying
                                  ? t('ai.monPreview', { ratio: aspectRatio })
                                  : t('ai.monStandby')
                            }
                            pipelineBusy={busy || previewPlaying}
                            pipelineProgressPct={progressPct}
                            activeEngineLabel={(() => {
                              const resolved = resolveVideoAiExecution({
                                isRunningDesktop,
                                isRunningAndroid,
                                runtime: localStatus,
                                requestedScriptEngine: aiProvider,
                                requestedVoiceEngine: voiceProvider,
                                hasActiveCloudKey: isRunningDesktop
                                  ? hasActiveDesktopUserKey
                                  : hasActiveByokKey,
                                cloudProviderSupportsTts: activeCloudPreset.capabilities.tts,
                              });
                              if (resolved.scriptProvider === 'gemini') {
                                return `${t('ai.localCloudLabel')} (${activeCloudPreset.shortLabel})`;
                              }
                              if (resolved.scriptProvider === 'local_ollama') return t('ai.localOllamaLabel');
                              if (resolved.scriptProvider === 'local_openai') return t('ai.localStandaloneLabel');
                              if (resolved.scriptProvider === 'local_builtin') return t('ai.builtinDesktopName');
                              return t('ai.monEngineAutoDesktop');
                            })()}
                            activeModelLabel={
                              (isRunningDesktop ? hasActiveDesktopUserKey : hasActiveByokKey) && aiProvider === 'local_auto'
                                ? desktopCloudConfig?.model || byokConfig.prefs.model || activeCloudPreset.defaultModel
                                : localModel || localStatus?.ollama.models[0] || ''
                            }
                            sceneCount={scenes.length}
                            totalDurationSec={totalSec}
                            visualEffect={visualEffect}
                            transitionStyle={transitionStyle}
                            exportFormat={exportFormat}
                            ramCapPct={localStatus?.resourcePolicy?.ramCapPct || 85}
                            activeTierId={localStatus?.resourcePolicy?.selectedTierId || (isRunningAndroid ? 'tier_instant_builtin' : 'tier_optimal_16g_4g')}
                            aspectRatio={aspectRatio}
                            isDesktop={hasLocalAiRuntime}
                            onOpenTierSelector={() => setDesktopTierModalTick((v) => v + 1)}
                          />
                        )}
                      </div>
                    )}
                  </div>

                  {!hasLocalAiRuntime && (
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
                          t('ai.tierPreviewMsg', { tier: tier.shortTierLabel, model: selectedModel })
                        );
                      }}
                    />
                  )}

                  {/* Mode switcher: Generate from Idea vs Use Existing Custom Script */}
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0a1329] border border-[#1e3159]">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setScriptInputMode('idea')}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                        scriptInputMode === 'idea'
                          ? 'bg-[#16264d] text-white border border-[#2a4173]'
                          : 'text-[#93a7cc] hover:text-white border border-transparent'
                      }`}
                    >
                      <Wand2 className="w-3 h-3" />
                      {locale === 'id' ? 'Buat dari Ide' : 'From Idea'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setScriptInputMode('custom')}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                        scriptInputMode === 'custom'
                          ? 'bg-[#ff6b00] text-[#070e20] border border-[#ff6b00]'
                          : 'text-[#93a7cc] hover:text-white border border-transparent'
                      }`}
                    >
                      <FileText className="w-3 h-3" />
                      {locale === 'id' ? 'Sudah Punya Naskah' : 'Use Own Script'}
                    </button>
                  </div>

                  {scriptInputMode === 'idea' ? (
                    <>
                      <textarea
                        ref={promptInputRef}
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        rows={3}
                        placeholder={t('ai.promptPlaceholder')}
                        className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded-lg p-2.5 text-xs"
                      />

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                            {t('ai.durationLabel')}
                          </label>
                          <select
                            disabled={busy}
                            value={durationMinutes}
                            onChange={(e) => setDurationMinutes(Number(e.target.value))}
                            className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                          >
                            {DURATION_OPTIONS.map((opt) => (
                              <option key={opt.minutes} value={opt.minutes}>
                                {t(opt.labelKey)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                            {t('ai.contentStyle')}
                          </label>
                          <select
                            disabled={busy}
                            value={videoType}
                            onChange={(e) => setVideoType(e.target.value)}
                            className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                          >
                            <option value="general">{t('ai.typeGeneral')}</option>
                            <option value="finance">{t('ai.typeFinance')}</option>
                            <option value="prehistoric">{t('ai.typeHistory')}</option>
                            <option value="pov">{t('ai.typePov')}</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                            {t('ai.visualTheme')}
                          </label>
                          <select
                            disabled={busy}
                            value={theme}
                            onChange={(e) => setTheme(e.target.value as AiTheme)}
                            className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                          >
                            <option value="cinematic">{t('ai.themeCinematic')}</option>
                            <option value="editorial">{t('ai.themeEditorial')}</option>
                            <option value="tech">{t('ai.themeTech')}</option>
                            <option value="minimal">{t('ai.themeMinimal')}</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                            {t('ai.scriptLanguage')}
                          </label>
                          <select
                            disabled={busy}
                            value={language}
                            onChange={(e) => setLanguage(e.target.value as AppLocale)}
                            className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                          >
                            {APP_LANGUAGES.map((lang) => (
                              <option key={lang.code} value={lang.code}>
                                {lang.nativeName}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void generateScript()}
                        className="w-full py-2 px-3 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
                      >
                        {activePipelineStage === 'script' ? t('ai.generatingScriptBtn') : t('ai.genScriptBtn')}
                      </button>
                    </>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          disabled={busy}
                          value={customScriptTitle}
                          onChange={(e) => setCustomScriptTitle(e.target.value)}
                          placeholder={
                            locale === 'id'
                              ? 'Judul video (opsional, otomatis terdeteksi)'
                              : 'Video title (optional, auto-detected)'
                          }
                          className="flex-1 bg-[#0a1329] text-white border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs"
                        />
                        <input
                          ref={customScriptFileInputRef}
                          type="file"
                          accept=".txt,.md,.srt,text/plain"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleImportCustomScriptFile(f);
                            e.target.value = '';
                          }}
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => customScriptFileInputRef.current?.click()}
                          className="px-2.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Upload className="w-3 h-3" />
                          .txt/.srt
                        </button>
                      </div>

                      <textarea
                        disabled={busy}
                        value={customScriptText}
                        onChange={(e) => setCustomScriptText(e.target.value)}
                        rows={6}
                        placeholder={
                          locale === 'id'
                            ? 'Tempel naskah kamu di sini...\n\nFormat yang didukung otomatis:\n• Paragraf biasa (dipisah otomatis per adegan)\n• Judul adegan ("Adegan 1: ...", "Scene 2: ...", "1. ...")\n• Timestamp / SRT ("[00:00] ...", "00:00 - 00:14 ...")'
                            : 'Paste your script here...\n\nSupported formats (auto-detected):\n• Plain paragraphs (auto-split into scenes)\n• Headings ("Scene 1: ...", "1. ...")\n• Timestamps / SRT ("[00:00] ...", "00:00 - 00:14 ...")'
                        }
                        className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded-lg p-2.5 text-xs leading-relaxed"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#93a7cc]">
                        <span>
                          {parsedCustomScript.scenes.length > 0 ? (
                            <>
                              <strong className="text-[#c7ff55]">{parsedCustomScript.scenes.length}</strong>{' '}
                              {locale === 'id' ? 'adegan' : 'scenes'} ·{' '}
                              <strong className="text-white">{parsedCustomScript.wordCount}</strong>{' '}
                              {locale === 'id' ? 'kata' : 'words'} · ~
                              <span className="font-mono text-white">
                                {formatClock(parsedCustomScript.totalDurationSec)}
                              </span>{' '}
                              ·{' '}
                              {parsedCustomScript.detectedFormat === 'timestamped'
                                ? 'Timestamp/SRT'
                                : parsedCustomScript.detectedFormat === 'sectioned'
                                  ? locale === 'id'
                                    ? 'Bagian'
                                    : 'Sectioned'
                                  : locale === 'id'
                                    ? 'Paragraf'
                                    : 'Paragraphs'}
                            </>
                          ) : locale === 'id' ? (
                            'Siap memotong naskah otomatis (tanpa menunggu AI).'
                          ) : (
                            'Splits scenes instantly with zero LLM wait.'
                          )}
                        </span>
                        {parsedCustomScript.scenes.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowParsedPreview((v) => !v)}
                            className="text-[#c7ff55] hover:underline cursor-pointer"
                          >
                            {showParsedPreview
                              ? locale === 'id'
                                ? 'Tutup pratinjau'
                                : 'Hide preview'
                              : locale === 'id'
                                ? 'Lihat 3 adegan awal'
                                : 'Preview first 3'}
                          </button>
                        )}
                      </div>

                      {showParsedPreview && parsedCustomScript.scenes.length > 0 && (
                        <div className="space-y-1.5 rounded-lg bg-[#0a1329] border border-[#1e3159] p-2">
                          {parsedCustomScript.scenes.slice(0, 3).map((sc) => (
                            <div
                              key={sc.index}
                              className="text-[10.5px] border-b border-[#1e3159] last:border-b-0 pb-1.5 last:pb-0"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-white truncate">
                                  #{sc.index + 1} {sc.visualTitle}
                                </span>
                                <span className="font-mono text-[#c7ff55] shrink-0">
                                  {sc.timestampLabel}
                                </span>
                              </div>
                              <p className="text-[#93a7cc] line-clamp-2 mt-0.5">{sc.narration}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                            {t('ai.visualTheme')}
                          </label>
                          <select
                            disabled={busy}
                            value={theme}
                            onChange={(e) => setTheme(e.target.value as AiTheme)}
                            className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                          >
                            <option value="cinematic">{t('ai.themeCinematic')}</option>
                            <option value="editorial">{t('ai.themeEditorial')}</option>
                            <option value="tech">{t('ai.themeTech')}</option>
                            <option value="minimal">{t('ai.themeMinimal')}</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                            {t('ai.scriptLanguage')}
                          </label>
                          <select
                            disabled={busy}
                            value={language}
                            onChange={(e) => setLanguage(e.target.value as AppLocale)}
                            className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                          >
                            {APP_LANGUAGES.map((lang) => (
                              <option key={lang.code} value={lang.code}>
                                {lang.nativeName}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5">
                        <button
                          type="button"
                          disabled={busy || parsedCustomScript.scenes.length === 0}
                          onClick={() => void handleApplyCustomScript(false)}
                          className="w-full py-2 px-3 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
                        >
                          {locale === 'id' ? 'Pakai Naskah Ini (Cepat)' : 'Apply Script (Instant)'}
                        </button>
                        <button
                          type="button"
                          disabled={busy || parsedCustomScript.scenes.length === 0}
                          onClick={() => void handleApplyCustomScript(true)}
                          className="w-full py-2 px-3 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                        >
                          <Clapperboard className="w-3.5 h-3.5" />
                          {locale === 'id'
                            ? 'Langsung Suara → Gambar → Video'
                            : 'Run Voice → Images → Video'}
                        </button>
                      </div>
                    </div>
                  )}
                </section>

                {/* Stage 2 & 3: Image Engine, Voice & Scene Editor */}
                <section className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-xs font-bold text-white">{t('ai.stage23Title')}</h2>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={busy || scenes.length === 0}
                        onClick={() => void generateAllSceneImages()}
                        className="px-2.5 py-1 rounded bg-[#ff6b00] text-[#070e20] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        <Wand2 className="w-3 h-3" />
                        {t('ai.genAiImagesBtn')}
                      </button>
                      <button
                        type="button"
                        disabled={busy || scenes.length === 0}
                        onClick={() => void generateFrames()}
                        className="px-2.5 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[10.5px] font-semibold text-white cursor-pointer disabled:opacity-40"
                      >
                        {trRatio('ai.renderVisualBtn')}
                      </button>
                      <button
                        type="button"
                        disabled={busy || scenes.length === 0}
                        onClick={() => void generateAllVoices()}
                        className="px-2.5 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[10.5px] font-semibold text-white cursor-pointer disabled:opacity-40"
                      >
                        {t('ai.genVoiceBtn')}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="space-y-1.5">
                      <label className="block text-[10.5px] text-[#93a7cc]">
                        {locale === 'id' ? 'Gaya Gambar' : 'Image Style'}
                      </label>
                      <button
                        type="button"
                        onClick={() => setImageStyle('stickman')}
                        className="w-full rounded-lg border border-[#c7ff55] bg-[#142347] p-2 flex items-center gap-2.5 text-left cursor-pointer"
                      >
                        <img
                          src="/assets/aistudio/image_9ed11df6.png"
                          alt="Stikman"
                          className="w-16 h-10 rounded object-cover border border-[#2a4173] shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white flex items-center gap-1.5">
                            <span>{locale === 'id' ? 'Stikman' : 'Stickman'}</span>
                            <Check className="w-3.5 h-3.5 text-[#c7ff55]" />
                          </div>
                          <div className="text-[10px] text-[#93a7cc] truncate">
                            {locale === 'id'
                              ? 'Komik 2D garis tegas, latar hangat & ekspresif'
                              : '2D ink-line comic, warm scenes & expressive poses'}
                          </div>
                        </div>
                      </button>
                    </div>

                    <label className="block text-[10.5px] text-[#93a7cc]">{t('ai.imageProviderLabel')}</label>
                    <select
                      value={imageEngineMode}
                      onChange={(e) => setImageEngineMode(e.target.value as AiImageEngineMode)}
                      className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                    >
                      <option value="auto">{t('ai.imgProvAuto')}</option>
                      <option value="studio_art">{t('ai.imgProvCanvas')}</option>
                      <option value="ai_vector">{t('ai.imgProvSvg')}</option>
                      {isRunningDesktop && <option value="local_image">{t('ai.imgProvSd')}</option>}
                    </select>
                    {isRunningDesktop && imageEngineMode === 'local_image' && (
                      <input
                        type="text"
                        value={localImageEndpoint}
                        onChange={(e) => setLocalImageEndpoint(e.target.value)}
                        placeholder="http://127.0.0.1:7860"
                        className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 font-mono text-xs"
                      />
                    )}
                  </div>

                  {/* Voice & Speaking Style */}
                  <div className="space-y-2 pt-2 border-t border-[#1e3159]">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                          {t('ai.voiceCharLabel')}
                        </label>
                        <select
                          value={voiceName}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            stopVoiceSample();
                            setSamplePreviewMeta(null);
                            setVoiceName(nextId);
                          }}
                          className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                        >
                          {allVoiceOptions.map((vp) => (
                            <option key={vp.id} value={vp.id}>
                              {vp.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                          {t('ai.speakingStyleLabel')}
                        </label>
                        <select
                          value={voiceStyle}
                          onChange={(e) => {
                            stopVoiceSample();
                            setSamplePreviewMeta(null);
                            setVoiceStyle(e.target.value);
                          }}
                          className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                        >
                          <option value="original">
                            {locale === 'id' ? 'Gaya Asli (Original)' : 'Original Voice Style'}
                          </option>
                          <option value="Calm, warm documentary storyteller">{t('ai.styleCalm')}</option>
                          <option value="Clear, engaging short-form video narrator">{t('ai.styleShorts')}</option>
                          <option value="Bright, friendly and engaging host">
                            {locale === 'id' ? 'Cerah, Ramah & Energik' : 'Bright, Friendly & Engaging'}
                          </option>
                          <option value="Energetic, fast-paced YouTube creator">{t('ai.styleEnergetic')}</option>
                          <option value="Confident professional presenter">{t('ai.stylePro')}</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowAllVoices((v) => !v)}
                        className="text-[11px] font-semibold text-[#c7ff55] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        {showAllVoices
                          ? t('ai.hideVoiceList')
                          : t('ai.showAllVoicesCount', { count: allVoiceOptions.length })}
                        {showAllVoices ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        disabled={loadingSampleId === selectedVoicePreset.id}
                        onClick={() => void handleToggleVoiceSample(selectedVoicePreset.id)}
                        title={
                          locale === 'id'
                            ? 'Putar preview suara sesuai karakter & gaya bicara yang dipilih'
                            : 'Play voice preview matching the selected voice and speaking style'
                        }
                        className={`px-3 py-1 rounded border text-[10.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                          playingSampleId === selectedVoicePreset.id
                            ? 'bg-[#c7ff55] text-[#070e20] border-[#c7ff55]'
                            : 'bg-[#16264d] border-[#2a4173] text-white hover:border-[#c7ff55]/70'
                        }`}
                      >
                        {loadingSampleId === selectedVoicePreset.id ? (
                          <VoiceSampleSpinner />
                        ) : playingSampleId === selectedVoicePreset.id ? (
                          <Square className="w-2.5 h-2.5 fill-current" />
                        ) : (
                          <Play className="w-2.5 h-2.5 fill-current" />
                        )}
                        {playingSampleId === selectedVoicePreset.id
                          ? t('ai.stopSample')
                          : locale === 'id'
                            ? 'Play Preview'
                            : 'Play Preview'}
                      </button>
                    </div>

                    <div className="text-[10px] leading-snug text-[#8ca3cf] bg-[#0a1329] border border-[#1e3159] rounded px-2 py-1">
                      {samplePreviewMeta && samplePreviewMeta.voiceId === selectedVoicePreset.id ? (
                        <span className="text-[#c7ff55]">
                          {locale === 'id'
                            ? `${samplePreviewMeta.isDb ? 'Instan (Database)' : 'Live TTS'}: ${samplePreviewMeta.label}`
                            : `${samplePreviewMeta.isDb ? 'Instant (Database)' : 'Live TTS'}: ${samplePreviewMeta.label}`}
                        </span>
                      ) : previewDbMap[`${selectedVoicePreset.id}|${voiceStyle}`] ? (
                        <span className="text-[#c7ff55]/90">
                          {locale === 'id'
                            ? `Siap instan dari database: ${selectedVoicePreset.shortName} · ${getShortStyleLabel(voiceStyle, language)}`
                            : `Instant from database: ${selectedVoicePreset.shortName} · ${getShortStyleLabel(voiceStyle, language)}`}
                        </span>
                      ) : (
                        <span>
                          {locale === 'id'
                            ? `Sekali klik untuk memutar & menyimpan preview ${selectedVoicePreset.shortName} · ${getShortStyleLabel(voiceStyle, language)} ke database lokal.`
                            : `Click once to play & cache ${selectedVoicePreset.shortName} · ${getShortStyleLabel(voiceStyle, language)} in the preview database.`}
                        </span>
                      )}
                    </div>

                    {showAllVoices && (
                      <div className="grid grid-cols-1 gap-1.5 max-h-48 overflow-y-auto pr-1">
                        {allVoiceOptions.map((vp) => (
                          <div
                            key={vp.id}
                            className={`rounded border px-2 py-1.5 flex items-center justify-between gap-2 ${
                              voiceName === vp.id
                                ? 'bg-[#142347] border-[#c7ff55]'
                                : 'bg-[#0a1329] border-[#1e3159]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                stopVoiceSample();
                                setSamplePreviewMeta(null);
                                setVoiceName(vp.id);
                              }}
                              className="min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <div className="text-[11px] font-bold text-white truncate">{vp.shortName}</div>
                              <div className="text-[10px] text-[#93a7cc] truncate">{vp.roleDesc}</div>
                            </button>
                            <button
                              type="button"
                              disabled={loadingSampleId === vp.id}
                              onClick={() => {
                                setVoiceName(vp.id);
                                void handleToggleVoiceSample(vp.id, voiceStyle);
                              }}
                              className={`px-2 py-1 rounded border text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                playingSampleId === vp.id
                                  ? 'bg-[#c7ff55] text-[#070e20] border-[#c7ff55]'
                                  : 'bg-[#16264d] border-[#2a4173] text-[#dce6f7]'
                              }`}
                            >
                              {loadingSampleId === vp.id ? <VoiceSampleSpinner /> : null}
                              {playingSampleId === vp.id ? t('ai.stopSample') : 'Play'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {isRunningDesktop &&
                      selectedVoicePreset.previewUrl &&
                      (localStatus?.localTts.voiceStudioAvailable || voiceProvider === 'local_voicestudio') && (
                        <div className="bg-[#0a1329] border border-[#1e3159] rounded p-2 flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-1.5 text-[10.5px] text-[#dce6f7] cursor-pointer">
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
                            className="px-2.5 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[10.5px] font-semibold text-white cursor-pointer disabled:opacity-40"
                          >
                            {vsImporting ? t('ai.importingVoice') : t('ai.vsImportBtn')}
                          </button>
                        </div>
                      )}
                  </div>

                  {/* Active Scene Actions (Generate Image, Upload, TTS, Mic) */}
                  {activeScene && (
                    <div className="pt-2 border-t border-[#1e3159] space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <strong className="text-white truncate">
                          {String(selectedSceneIdx + 1).padStart(2, '0')}. {activeScene.visualTitle}
                        </strong>
                        <span className="font-mono text-[#93a7cc] shrink-0">
                          {activeScene.durationSec.toFixed(1)}s
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={busy || activeScene.imageStatus === 'generating'}
                          onClick={() =>
                            void generateOneSceneImage(selectedSceneIdx, flushPendingNarrations(scenes))
                          }
                          className="px-2 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[10.5px] font-semibold text-[#c7ff55] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <Wand2 className="w-3 h-3" />
                          {activeScene.customImageUrl ? t('ai.regenImageBtn') : t('ai.genImageBtn')}
                        </button>
                        <label className="px-2 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[10.5px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer">
                          <ImagePlus className="w-3 h-3" />
                          {frames[selectedSceneIdx]?.isCustom ? t('ai.replaceImage') : t('ai.uploadImage')}
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) void handleSceneImageUpload(selectedSceneIdx, f);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            try {
                              setStatusText(t('ai.ttsGeneratingIdx', { num: selectedSceneIdx + 1 }));
                              const targetScene = flushPendingNarrations(scenes)[selectedSceneIdx] || activeScene;
                              const tr = await synthesizeOneVoice(targetScene);
                              setVoices((prev) => {
                                const next = [...prev];
                                if (next[selectedSceneIdx]?.url) URL.revokeObjectURL(next[selectedSceneIdx]!.url);
                                next[selectedSceneIdx] = tr;
                                return next;
                              });
                              setStatusText(t('ai.ttsReadyIdx', { num: selectedSceneIdx + 1 }));
                            } catch (err) {
                              setStatusText(err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="px-2 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[10.5px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <Volume2 className="w-3 h-3" />
                          {t('ai.sceneVoiceBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleMic(selectedSceneIdx)}
                          className={`px-2 py-1 rounded border text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                            micSceneIdx === selectedSceneIdx
                              ? 'bg-red-950/60 border-red-500 text-red-200'
                              : 'bg-[#16264d] border-[#2a4173] text-white'
                          }`}
                        >
                          <Mic className="w-3 h-3" />
                          {micSceneIdx === selectedSceneIdx ? t('ai.stopRec') : t('ai.recVoice')}
                        </button>
                      </div>
                      {voices[selectedSceneIdx] && (
                        <audio controls src={voices[selectedSceneIdx]!.url} className="w-full h-7" />
                      )}
                    </div>
                  )}
                </section>

                {/* Stage 4: Intro Typography, Visual Effects, Transitions & Render Engine */}
                <section ref={effectsSectionRef} className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-3">
                  <h2 className="text-xs font-bold text-white">{trRatio('ai.stage4Title')}</h2>

                  {/* Intro Typography Quick Card right inside Pipeline */}
                  <div className="bg-[#0a1329] border border-[#1e3159] rounded-lg p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-white inline-flex items-center gap-1.5 truncate">
                        <Type className="w-3.5 h-3.5 text-[#ff6b00] shrink-0" />
                        {t('studio.hookOverlayTitle')}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleLeftRailClick('typography')}
                        className="text-[10.5px] font-semibold text-[#c7ff55] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {t('introTypo.openFullEditorBtn')} →
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1 p-0.5 bg-[#070c17] border border-[#1e3159] rounded-md">
                      <button
                        type="button"
                        onClick={() => onChangeHookOverlay({ enabled: false })}
                        className={`py-1 px-2 rounded text-[10.5px] font-semibold cursor-pointer ${
                          !hookOverlay.enabled ? 'bg-[#16264d] text-white' : 'text-[#8ca3cf] hover:text-white'
                        }`}
                      >
                        {t('introTypo.modeOff')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeHookOverlay({ enabled: true })}
                        className={`py-1 px-2 rounded text-[10.5px] font-bold cursor-pointer ${
                          hookOverlay.enabled ? 'bg-[#ff6b00] text-[#070e20]' : 'text-[#8ca3cf] hover:text-white'
                        }`}
                      >
                        {t('introTypo.modeOn')}
                      </button>
                    </div>
                    {hookOverlay.enabled && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={introTitle}
                          onChange={(e) => {
                            setIntroTitle(e.target.value);
                            onChangeHookOverlay({ customTitle: e.target.value });
                            setIsSaved(false);
                          }}
                          placeholder={title || t('introTypo.aiPlaceholder')}
                          className="flex-1 min-w-0 bg-[#070c17] text-white border border-[#24396b] rounded px-2 py-1 text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => schedulePreviewScrub(resolvedHookOverlay.startSec + 0.15)}
                          className="px-2 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[10px] font-semibold text-[#c7ff55] cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {t('introTypo.previewWindowBtn', { time: formatClock(resolvedHookOverlay.startSec) })}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold text-[#dce6f7]">
                      {t('ai.visualEffect')}
                    </label>
                    <VisualEffectPreviewGrid
                      value={visualEffect}
                      onChange={(fx) => {
                        pushHistory();
                        setVisualEffect(fx);
                      }}
                      theme={theme}
                      aspectRatio={aspectRatio}
                      customFrames={frames}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold text-[#dce6f7]">
                      {t('ai.transitionLabel')}
                    </label>
                    <TransitionPreviewGrid
                      value={transitionStyle}
                      onChange={(tr) => {
                        pushHistory();
                        setTransitionStyle(tr);
                      }}
                      theme={theme}
                      aspectRatio={aspectRatio}
                      customFrames={frames}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[10.5px] text-[#93a7cc]">
                      <span>{locale === 'id' ? 'Resolusi Ekspor' : 'Export Resolution'}</span>
                      <span className="font-mono text-white">
                        {exportDims.width}×{exportDims.height}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {EXPORT_RESOLUTIONS.map((resOpt) => {
                        const active = exportResolution === resOpt.id;
                        return (
                          <button
                            key={resOpt.id}
                            type="button"
                            disabled={busy}
                            onClick={() => setExportResolution(resOpt.id)}
                            className={`rounded-lg border px-1.5 py-1.5 text-center cursor-pointer disabled:opacity-40 ${
                              active
                                ? 'bg-[#142347] border-[#ff6b00] text-[#ff8224]'
                                : 'bg-[#0a1329] border-[#1e3159] text-white hover:border-[#2a4173]'
                            }`}
                          >
                            <div className="text-[11px] font-mono font-bold">{resOpt.label}</div>
                            <div className="text-[9.5px] text-[#93a7cc] truncate">
                              {t(`ai.resTag.${resOpt.id}` as Parameters<typeof t>[0])}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    {exportDims.clampedForMobile && (
                      <div className="text-[10.5px] text-amber-300 bg-amber-950/35 border border-amber-500/35 rounded-lg px-2.5 py-1.5">
                        {t('nle.resMobileSafeNote', { label: exportDims.label })}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                        {t('ai.renderFormat')}
                      </label>
                      <select
                        value={exportFormat}
                        onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                        className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                      >
                        <option value="webm">{t('studio.formatWebm')}</option>
                        <option value="mp4">{t('studio.formatMp4')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="flex items-center gap-1 text-[10.5px] text-[#93a7cc] mb-1">
                        <Zap className="w-3 h-3 text-[#c7ff55]" />
                        {t('ai.fastRenderHeading')}
                      </label>
                      <select
                        value={renderEngineMode}
                        onChange={(e) => setRenderEngineMode(e.target.value as AiRenderEngineMode)}
                        className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1.5 text-xs"
                      >
                        <option value="auto">{t('ai.renderOptAuto')}</option>
                        {isRunningDesktop && localStatus?.binaries?.ffmpeg?.available && (
                          <option value="desktop_ffmpeg">{t('ai.renderOptFfmpeg')}</option>
                        )}
                        {isWebCodecsRenderSupported() && (
                          <option value="webcodecs_turbo">{t('ai.renderOptWebCodecs')}</option>
                        )}
                        <option value="realtime_recorder">{t('ai.renderOptRecorder')}</option>
                      </select>
                    </div>
                  </div>

                  {progressPct > 0 && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#dce6f7] truncate">{progressLabel}</span>
                        <span className="font-mono font-bold text-[#c7ff55]">
                          {Math.round(progressPct)}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-[#1a2d59] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#ff6b00]"
                          style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="text-[11px] text-[#93a7cc]">{statusText || trRatio('ai.statusInitial')}</div>
                </section>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* 3. BOTTOM DOCKED MULTI-TRACK TIMELINE */}
      {(() => {
        const tStart = Math.min(
          Math.max(0, displayTotalSec - 0.5),
          resolvedHookOverlay.startSec
        );
        const tEnd = Math.min(
          displayTotalSec,
          Math.max(tStart + 0.5, tStart + resolvedHookOverlay.durationSec)
        );
        const titleBlock: NleTitleBlock = {
          enabled: resolvedHookOverlay.enabled,
          text: effectiveIntroTitle || t('introTypo.samplePreviewTitle'),
          start: tStart,
          end: tEnd,
          minStart: 0,
          maxEnd: displayTotalSec,
          accentColor: resolvedHookOverlay.accentColor,
        };
        return (
          <NleTimeline
            duration={displayTotalSec}
            currentTime={previewSec}
            cues={nleCues}
            videoBlocks={nleVideoBlocks}
            titleBlock={titleBlock}
            selectedBlockId={selectedBlockId}
            selectedCueIndex={selectedCueIndex}
            audioBars={nleAudioBars}
            snapEnabled={snapEnabled}
            zoom={timelineZoom}
            titleTrackLabel={t('nle.trackTitle')}
            videoTrackLabel={t('nle.trackScenes')}
            audioTrackLabel={t('nle.trackNarration')}
            canSplit={Boolean(displayTimeline.length > 0 && !busy)}
            canDelete={Boolean(scenes.length > 1 && !busy)}
            onSeek={(sec) => schedulePreviewScrub(sec)}
            onBeginTrim={pushHistory}
            onSelectBlock={(blockId, startSec, shouldSeek = false) => {
              setSelectedBlockId(blockId);
              setSelectedCueIndex(null);
              const idx = Number(blockId.replace('sc-', ''));
              if (!Number.isNaN(idx)) setSelectedSceneIdx(idx);
              if (shouldSeek) {
                schedulePreviewScrub(startSec);
              }
            }}
            onTrimBlock={(blockId, nextStart, nextEnd) => {
              const idx = Number(blockId.replace('sc-', ''));
              const seg = displayTimeline[idx];
              if (Number.isNaN(idx) || idx < 0 || idx >= scenes.length || !seg) return;
              const startMoved = idx > 0 && Math.abs(nextStart - seg.startSec) > 0.02;
              if (startMoved && displayTimeline[idx - 1]) {
                const prevOrigDur = scenes[idx - 1].durationSec;
                const delta = nextStart - seg.startSec;
                const nextPrevDur = Math.max(1.5, Math.round((prevOrigDur + delta) * 10) / 10);
                const actualDelta = nextPrevDur - prevOrigDur;
                const nextCurDur = Math.max(1.5, Math.round((seg.durationSec - actualDelta) * 10) / 10);
                setScenes((prev) =>
                  prev.map((sc, i) =>
                    i === idx - 1
                      ? { ...sc, durationSec: nextPrevDur }
                      : i === idx
                        ? { ...sc, durationSec: nextCurDur }
                        : sc
                  )
                );
                return;
              }
              const nextDur = Math.max(1.5, Math.round((nextEnd - seg.startSec) * 10) / 10);
              setScenes((prev) =>
                prev.map((sc, i) => (i === idx ? { ...sc, durationSec: nextDur } : sc))
              );
            }}
            onSelectCue={(cueIdx) => {
              setSelectedCueIndex(cueIdx);
              if (cueIdx !== null && displayTimeline[cueIdx]) {
                setSelectedSceneIdx(cueIdx);
              }
            }}
            onUpdateCueText={(cueIdx, text) => {
              if (cueIdx < 0 || cueIdx >= scenes.length) return;
              setScenes((prev) =>
                prev.map((sc, i) =>
                  i === cueIdx ? { ...sc, captionText: text, narration: text } : sc
                )
              );
            }}
            onTrimCue={(cueIdx, nextStart, nextEnd) => {
              const seg = displayTimeline[cueIdx];
              if (cueIdx < 0 || cueIdx >= scenes.length || !seg) return;
              const startMoved = cueIdx > 0 && Math.abs(nextStart - seg.startSec) > 0.02;
              if (startMoved && displayTimeline[cueIdx - 1]) {
                const prevOrigDur = scenes[cueIdx - 1].durationSec;
                const delta = nextStart - seg.startSec;
                const nextPrevDur = Math.max(1.5, Math.round((prevOrigDur + delta) * 10) / 10);
                const actualDelta = nextPrevDur - prevOrigDur;
                const nextCurDur = Math.max(1.5, Math.round((seg.durationSec - actualDelta) * 10) / 10);
                setScenes((prev) =>
                  prev.map((sc, i) =>
                    i === cueIdx - 1
                      ? { ...sc, durationSec: nextPrevDur }
                      : i === cueIdx
                        ? { ...sc, durationSec: nextCurDur }
                        : sc
                  )
                );
                return;
              }
              const nextDur = Math.max(1.5, Math.round((nextEnd - seg.startSec) * 10) / 10);
              setScenes((prev) =>
                prev.map((sc, i) => (i === cueIdx ? { ...sc, durationSec: nextDur } : sc))
              );
            }}
            onChangeTitleWindow={(nextStart, nextEnd) => {
              const safeStart = Math.max(0, Math.round(nextStart * 10) / 10);
              const safeDur = Math.max(0.5, Math.round((nextEnd - nextStart) * 10) / 10);
              onChangeHookOverlay({ startSec: safeStart, durationSec: safeDur });
            }}
            onToggleTitleEnabled={(enabled) => {
              onChangeHookOverlay({ enabled });
            }}
            onSelectTitleTrack={() => {
              handleLeftRailClick('typography');
            }}
            onSplitAtPlayhead={() => void handleSplitSceneAtPlayhead()}
            onDeleteSelected={() => {
              const targetIdx = selectedCueIndex !== null ? selectedCueIndex : selectedSceneIdx;
              setSelectedCueIndex(null);
              void handleDeleteSceneAt(targetIdx);
            }}
            onToggleSnap={() => setSnapEnabled((s) => !s)}
            onChangeZoom={(z) => setTimelineZoom(z)}
          />
        );
      })()}
    </div>
  );
}
