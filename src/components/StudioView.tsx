import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  AudioWaveform,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Crop,
  Download,
  Film,
  Flame,
  Image as ImageIcon,
  Layers,
  Languages,
  Maximize2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Search,
  Settings2,
  Share2,
  ShieldAlert,
  Sparkles,
  SplitSquareVertical,
  Square,
  Stamp,
  Subtitles,
  Terminal,
  Trash2,
  Type,
  Undo2,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type {
  AiAspectRatio,
  AudioEnvelopeData,
  CaptionSettings,
  ClipCandidate,
  ClipPeakThumbnail,
  ClipSegment,
  ExportFormat,
  ExportResolution,
  ExportedClipRecord,
  FramingMode,
  GamingSplitConfig,
  HeatmapPoint,
  HookOverlaySettings,
  StudioTab,
  SubtitleCue,
  SubtitleMode,
  SubtitlePosition,
  WatermarkPosition,
  WatermarkSettings,
  YoutubePreviewInfo,
} from '../types/clipper';
import { useTranslation } from '../i18n/LanguageContext';
import { localizeServerMessage } from '../i18n/serverMessageLocalizer';
import { APP_LANGUAGES } from '../i18n/translations';
import {
  AI_ASPECT_RATIOS,
  EXPORT_RESOLUTIONS,
  getAiAspectRatioSpec,
} from '../utils/aiPipeline';
import { silentRuns } from '../utils/audioAnalyzer';
import {
  canNativeShareFiles,
  getMobileSafeExportDimensions,
  shareBlobWithNativeSheet,
} from '../utils/mobilePlatform';
import {
  createMotionState,
  drawHookOverlay,
  drawIdleCanvas,
  drawVideoFrame,
  updateMotionFocus,
} from '../utils/canvasRenderer';
import {
  mapVirtualToSourceTime,
  resolveClipTimelineSegments,
  totalTimelineDuration,
} from '../utils/clipTimeline';
import { ensureFontLoaded, FONT_CATALOG, HIGHLIGHT_SWATCHES } from '../utils/fontCatalog';
import { resolveEffectiveHookOverlay } from '../utils/introTypography';
import { formatClock, formatTimeDecimal } from '../utils/subtitles';
import { supportedExportMime, syncPreviewAudio } from '../utils/videoExporter';
import { downloadProjectZip } from '../utils/zipExporter';
import {
  detectLocalAiRuntime,
  isDesktopRuntime,
  loadLocalBinaryPrefs,
  saveLocalBinaryPrefs,
  type LocalAiRuntimeReport,
} from '../utils/localAiEngine';
import { AiApiKeyBox } from './AiApiKeyBox';
import { CaptionStylePanel } from './CaptionStylePanel';
import { CompilationSegmentsModal } from './CompilationSegmentsModal';
import { GamingCropEditorModal } from './GamingCropEditorModal';
import { IntroTypographyPanel } from './IntroTypographyPanel';
import { NleTimeline, type NleTitleBlock, type NleVideoBlock } from './NleTimeline';
import { TrimBar } from './TrimBar';

interface StudioViewProps {
  activeTab: StudioTab;
  onChangeTab: (tab: StudioTab) => void;
  videoElRef: React.RefObject<HTMLVideoElement | null>;
  videoReady: boolean;
  videoDuration: number;
  videoDims: { w: number; h: number };
  activeLabel: string;
  ytPreview: YoutubePreviewInfo | null;
  subtitleMode: SubtitleMode;
  onChangeSubtitleMode: (mode: SubtitleMode) => void;
  importedSubName: string;
  onPickSubtitleFile: (file: File) => void;
  onResetSubtitleFile: () => void;
  cues: SubtitleCue[];
  transcriptEditorText: string;
  onChangeTranscriptEditorText: (v: string) => void;
  onApplyTranscriptEdit: (textOverride?: string) => void;
  onDownloadSrt: () => void;
  aiTranscribeConsent: boolean;
  onChangeAiTranscribeConsent: (v: boolean) => void;
  aiTranscribeLang: string;
  onChangeAiTranscribeLang: (v: string) => void;
  aiTranscribing: boolean;
  transcribeProgressPct: number;
  transcribeElapsedSec: number;
  transcribeEstimatedSec: number;
  transcribeStageLabel: string;
  transcribeError: string;
  onRunAiTranscribe: () => void;
  onCancelAiTranscribe: () => void;
  clipLengthRange: string;
  onChangeClipLengthRange: (v: string) => void;
  clipLimit: number;
  onChangeClipLimit: (v: number) => void;
  focusPrompt: string;
  onChangeFocusPrompt: (v: string) => void;
  highlightOutputLang: string;
  onChangeHighlightOutputLang: (v: string) => void;
  compilationMode: boolean;
  onChangeCompilationMode: (v: boolean) => void;
  heatmap: HeatmapPoint[];
  onReanalyzeClips: () => void;
  aiFindingHighlights: boolean;
  onFindAiHighlights: () => void;
  clips: ClipCandidate[];
  onToggleClip: (id: string) => void;
  onToggleHookTeaser: (id: string) => void;
  onUpdateClipTitle: (id: string, title: string) => void;
  onUpdateClipPeak: (id: string, peakSec: number) => void;
  onUpdateClipSegments: (id: string, segments: ClipSegment[], opts?: { skipHistory?: boolean }) => void;
  onUpdateClipControls: (id: string, patch: Partial<ClipCandidate>) => void;
  onRemoveDeadAir: (id: string) => void;
  onTranslateSubtitles: (targetLanguage: string, glossaryText: string) => Promise<void>;
  translatingSubtitles: boolean;
  onRunAiEditCommand: (commandText: string, activeClipId?: string) => Promise<string>;
  runningAiEditCmd: boolean;
  onRewriteClipHook: (id: string) => void;
  rewritingClipHookId: string | null;
  onNudgeClip: (id: string, edge: 'start' | 'end', delta: number) => void;
  onSetClipRange: (id: string, start: number, end: number) => void;
  captionSettings: CaptionSettings;
  onChangeCaptionSettings: (patch: Partial<CaptionSettings>) => void;
  hookOverlay: HookOverlaySettings;
  onChangeHookOverlay: (patch: Partial<HookOverlaySettings>) => void;
  watermark: WatermarkSettings;
  onChangeWatermark: (patch: Partial<WatermarkSettings>) => void;
  studioAspectRatio: AiAspectRatio;
  onChangeStudioAspectRatio: (ratio: AiAspectRatio) => void;
  exportResolution: ExportResolution;
  onChangeExportResolution: (res: ExportResolution) => void;
  framingMode: FramingMode;
  onChangeFramingMode: (mode: FramingMode) => void;
  gamingSplitConfig: GamingSplitConfig;
  onChangeGamingSplitConfig: (cfg: GamingSplitConfig) => void;
  onApplyGamingCropCurrentClip: (id: string, cfg: GamingSplitConfig) => void;
  onApplyGamingCropAllClips: (cfg: GamingSplitConfig) => void;
  manualPanX: number;
  onChangeManualPanX: (x: number) => void;
  exportFormat: ExportFormat;
  onChangeExportFormat: (fmt: ExportFormat) => void;
  exporting: boolean;
  exportProgressPct: number;
  exportProgressLabel: string;
  statusMessage: string;
  onStartExport: () => void;
  onStopExport: () => void;
  autoPeakThumbnail: boolean;
  onChangeAutoPeakThumbnail: (v: boolean) => void;
  clipThumbnails: Record<string, ClipPeakThumbnail>;
  capturingThumbnailId: string | null;
  onCaptureClipThumbnail: (clipId: string, filenameHint?: string) => void;
  latestDownloads: Array<{
    url: string;
    filename: string;
    rangeText: string;
    ext: string;
    thumbnailUrl?: string;
    thumbnailFilename?: string;
    thumbnailPeakSec?: number;
    thumbnailContrastScore?: number;
  }>;
  latestExportRecords: ExportedClipRecord[];
  audioEnv: AudioEnvelopeData | null;
  onChangeSourceHome: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onCheckpointHistory: () => void;
  studioSaved: boolean;
  onSaveProject: () => void;
  onUpdateCues: (nextCues: SubtitleCue[]) => void;
  onAddClipAtPlayhead: (playheadSec: number) => void;
  onDeleteClip: (id: string) => void;
  onSplitClipAtPlayhead: (id: string, splitSec: number) => void;
}

type RightInspectorTab = 'inspector' | 'captions' | 'aitips';
type LeftRailTool = 'clips' | 'typography' | 'captions' | 'audio' | 'framing';
type ClipBrowserMode = 'standard' | 'hook5s' | 'compilation';
type ZoomSetting = 'fit' | '0.75' | '1' | '1.25';

const SWATCH_KEY_MAP: Record<string, string> = {
  '#c7ff55': 'lime',
  '#ffe45c': 'gold',
  '#38bdf8': 'cyan',
  '#ff6ad5': 'pink',
  '#ff5436': 'coral',
  '#ffffff': 'white',
};

export function StudioView(props: StudioViewProps) {
  const { t, locale } = useTranslation();
  const {
    activeTab,
    onChangeTab,
    videoElRef,
    videoReady,
    videoDuration,
    videoDims,
    activeLabel,
    ytPreview,
    subtitleMode,
    onChangeSubtitleMode,
    importedSubName,
    onPickSubtitleFile,
    onResetSubtitleFile,
    cues,
    transcriptEditorText,
    onChangeTranscriptEditorText,
    onApplyTranscriptEdit,
    onDownloadSrt,
    aiTranscribeConsent,
    onChangeAiTranscribeConsent,
    aiTranscribeLang,
    onChangeAiTranscribeLang,
    aiTranscribing,
    transcribeProgressPct,
    transcribeElapsedSec,
    transcribeEstimatedSec,
    transcribeStageLabel,
    transcribeError,
    onRunAiTranscribe,
    onCancelAiTranscribe,
    clipLengthRange,
    onChangeClipLengthRange,
    clipLimit,
    onChangeClipLimit,
    focusPrompt,
    onChangeFocusPrompt,
    highlightOutputLang,
    onChangeHighlightOutputLang,
    compilationMode,
    onChangeCompilationMode,
    heatmap,
    onReanalyzeClips,
    aiFindingHighlights,
    onFindAiHighlights,
    clips,
    onToggleClip,
    onToggleHookTeaser,
    onUpdateClipTitle,
    onUpdateClipPeak,
    onUpdateClipSegments,
    onUpdateClipControls,
    onRemoveDeadAir,
    onTranslateSubtitles,
    translatingSubtitles,
    onRunAiEditCommand,
    runningAiEditCmd,
    onRewriteClipHook,
    rewritingClipHookId,
    onNudgeClip,
    onSetClipRange,
    captionSettings,
    onChangeCaptionSettings,
    hookOverlay,
    onChangeHookOverlay,
    watermark,
    onChangeWatermark,
    studioAspectRatio,
    onChangeStudioAspectRatio,
    exportResolution,
    onChangeExportResolution,
    framingMode,
    onChangeFramingMode,
    gamingSplitConfig,
    onChangeGamingSplitConfig,
    onApplyGamingCropCurrentClip,
    onApplyGamingCropAllClips,
    manualPanX,
    onChangeManualPanX,
    exportFormat,
    onChangeExportFormat,
    exporting,
    exportProgressPct,
    exportProgressLabel,
    statusMessage,
    onStartExport,
    onStopExport,
    autoPeakThumbnail,
    onChangeAutoPeakThumbnail,
    clipThumbnails,
    capturingThumbnailId,
    onCaptureClipThumbnail,
    latestDownloads,
    latestExportRecords,
    audioEnv,
    onChangeSourceHome,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onCheckpointHistory,
    studioSaved,
    onSaveProject,
    onUpdateCues,
    onAddClipAtPlayhead,
    onDeleteClip,
    onSplitClipAtPlayhead,
  } = props;

  const workspaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const canvasStageRef = useRef<HTMLDivElement>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);
  const watermarkImgInputRef = useRef<HTMLInputElement>(null);
  const audioSectionRef = useRef<HTMLDivElement>(null);
  const introTypoSectionRef = useRef<HTMLDivElement>(null);
  const motionRef = useRef(createMotionState());

  const [selectedClipIdx, setSelectedClipIdx] = useState(0);
  const [rightTab, setRightTab] = useState<RightInspectorTab>(() =>
    activeTab === 'style' ? 'captions' : activeTab === 'export' ? 'aitips' : 'inspector'
  );
  const [leftRail, setLeftRail] = useState<LeftRailTool>('clips');
  const [browserMode, setBrowserMode] = useState<ClipBrowserMode>('standard');
  const [clipSearch, setClipSearch] = useState('');
  const [previewZoom, setPreviewZoom] = useState<ZoomSetting>('fit');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPreviewFsFallback, setIsPreviewFsFallback] = useState(false);
  const [isWorkspaceFullscreen, setIsWorkspaceFullscreen] = useState(false);
  const [isWorkspaceFsFallback, setIsWorkspaceFsFallback] = useState(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [sharingClipUrl, setSharingClipUrl] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [virtualPlayTime, setVirtualPlayTime] = useState(0);
  const [gamingModalOpen, setGamingModalOpen] = useState(false);
  const [compModalClipId, setCompModalClipId] = useState<string | null>(null);
  const [showTranscriptEditor, setShowTranscriptEditor] = useState(false);
  const [showTranslator, setShowTranslator] = useState(false);
  const [translateTargetLang, setTranslateTargetLang] = useState('Indonesian');
  const [translateGlossary, setTranslateGlossary] = useState('');
  const [translateNotice, setTranslateNotice] = useState('');
  const [aiEditInput, setAiEditInput] = useState('');
  const [aiEditNotice, setAiEditNotice] = useState('');
  const [mutedWordDraft, setMutedWordDraft] = useState('');
  const [draftTranscript, setDraftTranscript] = useState(transcriptEditorText);
  const [previewVolume, setPreviewVolume] = useState(1);
  const [previewMuted, setPreviewMuted] = useState(false);
  const [zipExporting, setZipExporting] = useState(false);
  const [showFocusTools, setShowFocusTools] = useState(false);
  const [showPrecisionEdit, setShowPrecisionEdit] = useState(true);
  const [editingTitleClipId, setEditingTitleClipId] = useState<string | null>(null);

  // NLE timeline local state
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);
  const [selectedCueIndex, setSelectedCueIndex] = useState<number | null>(null);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [timelineZoom, setTimelineZoom] = useState(1);

  const playSegIdxRef = useRef(0);
  const segTransitioningRef = useRef(false);

  const isRunningDesktop = isDesktopRuntime();
  const initialBinaryPrefs = loadLocalBinaryPrefs();
  const [showBinarySettings, setShowBinarySettings] = useState(
    Boolean(initialBinaryPrefs.ffmpegPath || initialBinaryPrefs.whisperPath)
  );
  const [ffmpegPathInput, setFfmpegPathInput] = useState(initialBinaryPrefs.ffmpegPath);
  const [whisperPathInput, setWhisperPathInput] = useState(initialBinaryPrefs.whisperPath);
  const [binaryRuntime, setBinaryRuntime] = useState<LocalAiRuntimeReport | null>(null);
  const [verifyingBinaries, setVerifyingBinaries] = useState(false);
  const [binarySettingsNotice, setBinarySettingsNotice] = useState('');

  const seekRafRef = useRef<number>(0);
  const pendingSeekTimeRef = useRef<number | null>(null);
  const lastSeekIssuedAtRef = useRef<number>(0);
  const transcriptDebounceRef = useRef<number>(0);

  useEffect(() => {
    setDraftTranscript(transcriptEditorText);
  }, [transcriptEditorText]);

  useEffect(() => {
    if (activeTab === 'style') setRightTab('captions');
    else if (activeTab === 'export') setRightTab('aitips');
  }, [activeTab]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!isRunningDesktop) return;
    let active = true;
    detectLocalAiRuntime()
      .then((report) => {
        if (active) setBinaryRuntime(report);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isRunningDesktop]);

  const handleSaveBinaryPrefs = async () => {
    const saved = saveLocalBinaryPrefs({
      ffmpegPath: ffmpegPathInput,
      whisperPath: whisperPathInput,
    });
    setFfmpegPathInput(saved.ffmpegPath);
    setWhisperPathInput(saved.whisperPath);

    if (!isRunningDesktop) {
      setBinarySettingsNotice(t('studio.prefsSavedLocalOnly'));
      return;
    }

    setVerifyingBinaries(true);
    setBinarySettingsNotice(t('studio.autoDetectRunning'));
    try {
      const report = await detectLocalAiRuntime({
        forceRefresh: true,
        ffmpegPath: saved.ffmpegPath,
        whisperPath: saved.whisperPath,
      });
      setBinaryRuntime(report);
      const ffOk = report.binaries.ffmpeg.available;
      const whOk = report.binaries.whisper.available;
      setBinarySettingsNotice(
        `FFmpeg: ${
          ffOk ? report.binaries.ffmpeg.command || t('studio.statusReady') : t('studio.statusNotFound')
        } · Whisper: ${
          whOk ? report.binaries.whisper.command || t('studio.statusReady') : t('studio.statusNotFound')
        }`
      );
    } catch (err) {
      setBinarySettingsNotice(
        t('studio.prefsVerifyFail', { msg: err instanceof Error ? err.message : String(err) })
      );
    } finally {
      setVerifyingBinaries(false);
    }
  };

  const handleResetBinaryPrefs = async () => {
    saveLocalBinaryPrefs({ ffmpegPath: '', whisperPath: '' });
    setFfmpegPathInput('');
    setWhisperPathInput('');
    if (!isRunningDesktop) {
      setBinarySettingsNotice(t('studio.prefsReset'));
      return;
    }
    setVerifyingBinaries(true);
    setBinarySettingsNotice(t('studio.autoDetectRunning'));
    try {
      const report = await detectLocalAiRuntime({ forceRefresh: true, ffmpegPath: '', whisperPath: '' });
      setBinaryRuntime(report);
      setBinarySettingsNotice(t('studio.autoDetectDone'));
    } catch (err) {
      setBinarySettingsNotice(
        t('studio.autoDetectFail', { msg: err instanceof Error ? err.message : String(err) })
      );
    } finally {
      setVerifyingBinaries(false);
    }
  };

  useEffect(() => {
    return () => {
      if (seekRafRef.current) {
        cancelAnimationFrame(seekRafRef.current);
        seekRafRef.current = 0;
      }
      window.clearTimeout(transcriptDebounceRef.current);
    };
  }, []);

  const activeClip = clips[selectedClipIdx] || clips[0] || null;
  const activeGamingCrop = activeClip?.gamingCrop || gamingSplitConfig;
  const timelineSegments = useMemo(
    () => resolveClipTimelineSegments(activeClip, videoDuration > 0 ? videoDuration : undefined),
    [activeClip, videoDuration]
  );
  const virtualDuration = useMemo(() => totalTimelineDuration(timelineSegments), [timelineSegments]);

  const resolvedHookOverlay = useMemo(
    () => resolveEffectiveHookOverlay(hookOverlay),
    [hookOverlay]
  );
  const idleTimelineFallbackSec = Math.max(
    10,
    Math.ceil(resolvedHookOverlay.startSec + resolvedHookOverlay.durationSec + 2)
  );
  const totalTimelineSec = Math.max(
    1,
    videoDuration ||
      (clips.length ? Math.max(...clips.map((c) => c.end)) : idleTimelineFallbackSec)
  );

  const scheduleVideoSeek = (targetTime: number) => {
    const vid = videoElRef.current;
    const maxDur = videoDuration || (vid?.duration || 0) || totalTimelineSec;
    const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, targetTime) : targetTime);
    if (!vid || !videoReady || exporting) {
      if (!exporting) {
        setCurrentTime(clamped);
        setVirtualPlayTime(Math.max(0, clamped - (timelineSegments[0]?.srcStart ?? activeClip?.start ?? 0)));
      }
      return;
    }
    if (!vid.paused) {
      vid.pause();
      setIsPlaying(false);
    }
    const segHit = timelineSegments.findIndex(
      (s) => clamped >= s.srcStart - 0.05 && clamped <= s.srcEnd + 0.05
    );
    if (segHit >= 0) {
      playSegIdxRef.current = segHit;
      const seg = timelineSegments[segHit];
      setVirtualPlayTime(
        seg.outStart + Math.max(0, Math.min(seg.srcEnd - seg.srcStart, clamped - seg.srcStart))
      );
    } else {
      setVirtualPlayTime(Math.max(0, clamped - (activeClip?.start || 0)));
    }
    pendingSeekTimeRef.current = clamped;
    lastSeekIssuedAtRef.current = performance.now();
    setCurrentTime(clamped);
    if (seekRafRef.current) return;
    seekRafRef.current = requestAnimationFrame(() => {
      seekRafRef.current = 0;
      const nextTime = pendingSeekTimeRef.current;
      pendingSeekTimeRef.current = null;
      const v = videoElRef.current;
      if (v && nextTime !== null && v.readyState >= 1) {
        lastSeekIssuedAtRef.current = performance.now();
        v.currentTime = nextTime;
      }
    });
  };

  const handleTranscriptDraftChange = (val: string) => {
    setDraftTranscript(val);
    window.clearTimeout(transcriptDebounceRef.current);
    transcriptDebounceRef.current = window.setTimeout(() => {
      onChangeTranscriptEditorText(val);
    }, 300);
  };

  const flushAndApplyTranscript = () => {
    window.clearTimeout(transcriptDebounceRef.current);
    onChangeTranscriptEditorText(draftTranscript);
    onApplyTranscriptEdit(draftTranscript);
  };

  useEffect(() => {
    if (selectedClipIdx >= clips.length && clips.length > 0) {
      setSelectedClipIdx(Math.max(0, clips.length - 1));
    }
  }, [clips.length, selectedClipIdx]);

  useEffect(() => {
    playSegIdxRef.current = 0;
    setVirtualPlayTime(0);
    if (activeClip) {
      setSelectedBlockId(activeClip.id);
    }
  }, [activeClip?.id, activeClip?.hookTeaserEnabled, activeClip?.peakSec, timelineSegments.length]);

  const selectClipForPreview = (idx: number) => {
    setSelectedClipIdx(idx);
    const clip = clips[idx];
    if (clip) {
      setSelectedBlockId(clip.id);
      setSelectedCueIndex(null);
    }
    const segs = resolveClipTimelineSegments(clip || null, videoDuration > 0 ? videoDuration : undefined);
    const startTarget = segs[0]?.srcStart ?? clip?.start ?? 0;
    playSegIdxRef.current = 0;
    setVirtualPlayTime(0);
    const vid = videoElRef.current;
    if (clip && vid && vid.readyState >= 1 && !exporting) {
      vid.pause();
      setIsPlaying(false);
      vid.currentTime = startTarget;
      setCurrentTime(startTarget);
    }
  };

  useEffect(() => {
    const primaryFont = captionSettings.fontFamily.split(',')[0].replace(/['"]/g, '').trim();
    if (document.fonts && typeof document.fonts.load === 'function' && primaryFont) {
      document.fonts.load(`800 ${captionSettings.fontSize}px "${primaryFont}"`).catch(() => {});
    }
  }, [captionSettings.fontFamily, captionSettings.fontSize]);

  const canvasCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const [fontLoadedTick, setFontLoadedTick] = useState(0);

  // Live canvas preview render loop
  useEffect(() => {
    let rafId = 0;
    let lastDrawnKey = '';
    let lastUiSyncAt = 0;
    let lastUiTime = -1;

    const renderLoop = (now: number) => {
      const cvs = canvasRef.current;
      const vid = videoElRef.current;
      if (cvs) {
        if (!canvasCtxRef.current) {
          canvasCtxRef.current = cvs.getContext('2d', { alpha: false });
        }
        const ctx = canvasCtxRef.current;
        if (ctx) {
          if (vid && vid.readyState >= 2) {
            const vidTime = vid.currentTime;
            const isActivePlay = !vid.paused && !vid.ended;
            const isSeekingLock =
              vid.seeking ||
              pendingSeekTimeRef.current !== null ||
              (!isActivePlay && now - lastSeekIssuedAtRef.current < 160);
            const curSeg = timelineSegments[playSegIdxRef.current] || timelineSegments[0] || null;
            const computedVirtualTime = curSeg
              ? vidTime < curSeg.srcStart - 0.03
                ? -1
                : curSeg.outStart +
                  Math.max(0, Math.min(curSeg.srcEnd - curSeg.srcStart, vidTime - curSeg.srcStart))
              : activeClip
                ? vidTime < activeClip.start - 0.03
                  ? -1
                  : vidTime - activeClip.start
                : vidTime;

            const effectiveTitleText =
              (activeClip ? activeClip.title : resolvedHookOverlay.customTitle) ||
              resolvedHookOverlay.customTitle ||
              activeLabel;

            const drawKey = `v:${vidTime.toFixed(3)}|${computedVirtualTime.toFixed(2)}|${fontLoadedTick}|${studioAspectRatio}|${framingMode}|${manualPanX}|${exporting}|${JSON.stringify(activeGamingCrop)}|${JSON.stringify(captionSettings)}|${JSON.stringify(hookOverlay)}|${watermark.enabled}:${watermark.mode}:${watermark.text}:${watermark.position}:${watermark.opacity}|${effectiveTitleText}|${(activeClip?.mutedWords || []).join(',')}`;

            if (isActivePlay || drawKey !== lastDrawnKey) {
              lastDrawnKey = drawKey;
              if (isActivePlay && framingMode === 'motion') {
                updateMotionFocus(vid, motionRef.current);
              }
              drawVideoFrame(vid, cvs, ctx, {
                framingMode,
                manualPanX,
                motionState: motionRef.current,
                cues,
                captionSettings,
                audioEnv,
                gamingCrop: activeGamingCrop,
                hookOverlay,
                clipTitle: effectiveTitleText,
                clipVirtualTime: computedVirtualTime,
                watermark,
                mutedWords: activeClip?.mutedWords,
              });
            }

            if (
              !isSeekingLock &&
              ((!isActivePlay && Math.abs(vidTime - lastUiTime) > 0.01) ||
                (isActivePlay && now - lastUiSyncAt >= 33))
            ) {
              lastUiSyncAt = now;
              lastUiTime = vidTime;
              setCurrentTime(vidTime);
              setVirtualPlayTime(Math.max(0, computedVirtualTime));
            }

            if (
              !exporting &&
              activeClip &&
              curSeg &&
              !vid.paused &&
              !vid.seeking &&
              pendingSeekTimeRef.current === null &&
              now - lastSeekIssuedAtRef.current > 220 &&
              !segTransitioningRef.current &&
              vidTime >= curSeg.srcEnd - 0.03
            ) {
              const nextSegIdx = playSegIdxRef.current + 1;
              if (nextSegIdx < timelineSegments.length) {
                const nextSeg = timelineSegments[nextSegIdx];
                segTransitioningRef.current = true;
                playSegIdxRef.current = nextSegIdx;
                vid.pause();
                vid.currentTime = nextSeg.srcStart;
                setCurrentTime(nextSeg.srcStart);
                setVirtualPlayTime(nextSeg.outStart);
                vid
                  .play()
                  .then(() => {
                    segTransitioningRef.current = false;
                  })
                  .catch(() => {
                    segTransitioningRef.current = false;
                    setIsPlaying(false);
                  });
              } else {
                vid.pause();
                vid.currentTime = curSeg.srcEnd;
                lastUiTime = curSeg.srcEnd;
                setCurrentTime(curSeg.srcEnd);
                setVirtualPlayTime(curSeg.outEnd);
                setIsPlaying(false);
              }
            }
          } else {
            const idleTitleText =
              (activeClip ? activeClip.title : resolvedHookOverlay.customTitle) ||
              resolvedHookOverlay.customTitle ||
              activeLabel ||
              t('introTypo.samplePreviewTitle');
            const idleKey = `idle:${studioAspectRatio}:${ytPreview?.id || ''}:${ytPreview?.state || ''}:${ytPreview?.title || ''}:${fontLoadedTick}:${JSON.stringify(hookOverlay)}:${idleTitleText}:${currentTime.toFixed(2)}`;
            if (idleKey !== lastDrawnKey) {
              lastDrawnKey = idleKey;
              drawIdleCanvas(cvs, ctx, ytPreview, studioAspectRatio);
              if (hookOverlay.enabled) {
                const clipBase = timelineSegments[0]?.srcStart ?? activeClip?.start ?? 0;
                const idleHookTime =
                  activeClip && currentTime < clipBase - 0.03
                    ? -1
                    : Math.max(0, currentTime - clipBase);
                drawHookOverlay(
                  ctx,
                  cvs.width,
                  cvs.height,
                  idleTitleText,
                  idleHookTime,
                  hookOverlay
                );
              }
            }
          }
        }
      }
      rafId = requestAnimationFrame(renderLoop);
    };

    rafId = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(rafId);
  }, [
    videoElRef,
    studioAspectRatio,
    framingMode,
    manualPanX,
    cues,
    captionSettings,
    audioEnv,
    ytPreview,
    activeClip,
    activeLabel,
    activeGamingCrop,
    hookOverlay,
    resolvedHookOverlay,
    watermark,
    timelineSegments,
    exporting,
    fontLoadedTick,
    currentTime,
    t,
  ]);

  useEffect(() => {
    let active = true;
    ensureFontLoaded(
      captionSettings.fontFamily,
      Boolean(captionSettings.italic),
      captionSettings.fontWeight || '800'
    ).then(() => {
      if (active) setFontLoadedTick((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [captionSettings.fontFamily, captionSettings.italic, captionSettings.fontWeight]);

  useEffect(() => {
    if (!hookOverlay.enabled || !hookOverlay.fontFamily) return;
    let active = true;
    ensureFontLoaded(hookOverlay.fontFamily, false, '800').then(() => {
      if (active) setFontLoadedTick((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, [hookOverlay.enabled, hookOverlay.fontFamily]);

  // Keyboard shortcuts (Space play/pause, Left/Right seek)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      const vid = videoElRef.current;
      if (!vid || !videoReady || exporting) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (vid.paused) {
          const curSeg = timelineSegments[playSegIdxRef.current] || timelineSegments[0];
          if (curSeg && (vid.currentTime < curSeg.srcStart || vid.currentTime >= curSeg.srcEnd - 0.05)) {
            playSegIdxRef.current = 0;
            vid.currentTime = timelineSegments[0]?.srcStart ?? activeClip?.start ?? 0;
          }
          syncPreviewAudio(vid, previewVolume, previewMuted, Boolean(activeClip?.voiceEnhance)).catch(() => {});
          vid.play().then(() => setIsPlaying(true)).catch(() => {});
        } else {
          vid.pause();
          setIsPlaying(false);
        }
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        const base = pendingSeekTimeRef.current ?? vid.currentTime;
        scheduleVideoSeek(base - 2);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        const base = pendingSeekTimeRef.current ?? vid.currentTime;
        scheduleVideoSeek(base + 2);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [videoElRef, videoReady, exporting, activeClip, timelineSegments, videoDuration, previewVolume, previewMuted]);

  useEffect(() => {
    const vid = videoElRef.current;
    if (!vid || exporting) return;
    syncPreviewAudio(vid, previewVolume, previewMuted, Boolean(activeClip?.voiceEnhance)).catch(() => {});
  }, [videoElRef, videoReady, exporting, previewVolume, previewMuted, activeClip?.voiceEnhance]);

  useEffect(() => {
    const vid = videoElRef.current;
    if (!vid || exporting) return;
    const rate = Math.max(0.75, Math.min(1.5, Number(activeClip?.playbackRate) || 1));
    if (Math.abs(vid.playbackRate - rate) > 0.01) {
      vid.playbackRate = rate;
    }
  }, [videoElRef, videoReady, exporting, activeClip?.playbackRate]);

  useEffect(() => {
    setMutedWordDraft((activeClip?.mutedWords || []).join(', '));
  }, [activeClip?.id]);

  useEffect(() => {
    const vid = videoElRef.current;
    if (!vid) return;
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => setIsPlaying(false);
    vid.addEventListener('play', onPlay);
    vid.addEventListener('pause', onPause);
    vid.addEventListener('ended', onEnded);
    return () => {
      vid.removeEventListener('play', onPlay);
      vid.removeEventListener('pause', onPause);
      vid.removeEventListener('ended', onEnded);
    };
  }, [videoElRef, videoReady]);

  const handleTogglePlay = async () => {
    const vid = videoElRef.current;
    if (!vid || !videoReady || exporting) return;
    if (!vid.paused) {
      vid.pause();
      setIsPlaying(false);
      return;
    }
    const curSeg = timelineSegments[playSegIdxRef.current] || timelineSegments[0];
    if (curSeg && (vid.currentTime < curSeg.srcStart - 0.05 || vid.currentTime >= curSeg.srcEnd - 0.08)) {
      playSegIdxRef.current = 0;
      const startTarget = timelineSegments[0]?.srcStart ?? activeClip?.start ?? 0;
      lastSeekIssuedAtRef.current = performance.now();
      vid.currentTime = startTarget;
      setCurrentTime(startTarget);
      setVirtualPlayTime(0);
    }
    try {
      await syncPreviewAudio(vid, previewVolume, previewMuted, Boolean(activeClip?.voiceEnhance));
      await vid.play();
      setIsPlaying(true);
    } catch {
      try {
        vid.muted = true;
        setPreviewMuted(true);
        await vid.play();
        setIsPlaying(true);
      } catch {}
    }
  };

  const handleStep = (delta: number) => {
    const vid = videoElRef.current;
    if (!vid || !videoReady || exporting) return;
    const base = pendingSeekTimeRef.current ?? vid.currentTime;
    scheduleVideoSeek(base + delta);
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

  const handleSwitchRightTab = (next: RightInspectorTab) => {
    setRightTab(next);
    if (next === 'captions') onChangeTab('style');
    else if (next === 'aitips') onChangeTab('export');
    else onChangeTab('clips');
  };

  const handleRailClick = (tool: LeftRailTool) => {
    setLeftRail(tool);
    if (tool === 'typography') {
      handleSwitchRightTab('captions');
      window.setTimeout(() => {
        introTypoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    } else if (tool === 'captions') {
      handleSwitchRightTab('captions');
    } else if (tool === 'audio') {
      handleSwitchRightTab('inspector');
      window.setTimeout(() => {
        audioSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    } else if (tool === 'framing') {
      handleSwitchRightTab('aitips');
    } else {
      handleSwitchRightTab('inspector');
    }
  };

  const filteredClips = useMemo(() => {
    const q = clipSearch.trim().toLowerCase();
    return clips
      .map((clip, index) => ({ clip, index }))
      .filter(({ clip }) => {
        if (browserMode === 'hook5s' && !clip.hookTeaserEnabled && clip.end - clip.start < 10) {
          return false;
        }
        if (browserMode === 'compilation' && !clip.isCompilation && !(clip.segments && clip.segments.length >= 2)) {
          return false;
        }
        if (!q) return true;
        const hay = `${clip.title} ${clip.hook || ''} ${clip.quote} ${clip.reasons.join(' ')}`.toLowerCase();
        return hay.includes(q);
      });
  }, [clips, browserMode, clipSearch]);

  const timelineVideoBlocks: NleVideoBlock[] = useMemo(() => {
    const blocks: NleVideoBlock[] = [];
    for (const clip of clips) {
      if (clip.segments && clip.segments.length > 0) {
        clip.segments.forEach((seg, segIdx) => {
          const bid = `seg:${clip.id}:${segIdx}`;
          const isTeaser = Boolean(clip.hookTeaserEnabled && segIdx === 0);
          blocks.push({
            id: bid,
            label: isTeaser ? `${t('studio.hook5sBadge')} · ${clip.title}` : `${clip.title} (${segIdx + 1})`,
            start: seg.s,
            end: seg.e,
            active: clip.id === activeClip?.id,
            selected: selectedBlockId === bid || (clip.id === activeClip?.id && selectedBlockId === clip.id && segIdx === 0),
            isTeaser,
            badgeText: isTeaser ? t('studio.hook5sBadge') : undefined,
          });
        });
      } else {
        blocks.push({
          id: clip.id,
          label: clip.title,
          start: clip.start,
          end: clip.end,
          active: clip.id === activeClip?.id,
          selected: selectedBlockId === clip.id || (selectedBlockId === null && clip.id === activeClip?.id),
          isTeaser: Boolean(clip.hookTeaserEnabled),
          badgeText: clip.hookTeaserEnabled ? t('studio.hook5sBadge') : undefined,
        });
      }
    }
    return blocks;
  }, [clips, activeClip?.id, selectedBlockId, t]);

  const timelineAudioBars = useMemo(() => {
    if (!audioEnv || audioEnv.peaks.length === 0) return [];
    const target = 120;
    const step = Math.max(1, audioEnv.peaks.length / target);
    const out: number[] = [];
    for (let i = 0; i < target; i++) {
      const idx = Math.min(audioEnv.peaks.length - 1, Math.floor(i * step));
      out.push(audioEnv.peaks[idx] || 0);
    }
    return out;
  }, [audioEnv]);

  const timelineSilences = useMemo(() => {
    if (!audioEnv || videoDuration <= 0) return [];
    return silentRuns(audioEnv, 0, videoDuration, 1.2);
  }, [audioEnv, videoDuration]);

  const selectedCount = clips.filter((c) => c.selected).length;
  const resolvedMime = supportedExportMime(exportFormat);
  const studioSpec = getAiAspectRatioSpec(studioAspectRatio);
  const exportDims = getMobileSafeExportDimensions(studioAspectRatio, exportResolution);

  const zoomScale = previewZoom === 'fit' ? 1 : Number(previewZoom);
  const stageFitScale =
    stageSize.w > 48 && stageSize.h > 48
      ? Math.min((stageSize.w - 16) / studioSpec.width, (stageSize.h - 12) / studioSpec.height)
      : 0;
  const canvasDisplayW =
    stageFitScale > 0 ? Math.max(96, Math.floor(studioSpec.width * stageFitScale * zoomScale)) : undefined;
  const canvasDisplayH =
    stageFitScale > 0 ? Math.max(96, Math.floor(studioSpec.height * stageFitScale * zoomScale)) : undefined;

  const activePresetQuick: 'bold' | 'clean' | 'minimal' | null =
    captionSettings.style === 'tiktok_stroke' || captionSettings.style === 'hormozi'
      ? 'bold'
      : captionSettings.style === 'capcut'
        ? 'clean'
        : captionSettings.style === 'clean'
          ? 'minimal'
          : null;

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
          <button
            type="button"
            onClick={onChangeSourceHome}
            title={t('studio.changeVideo')}
            className="p-1.5 rounded-lg bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-[#dce6f7] cursor-pointer shrink-0 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>

          <div className="min-w-0 max-w-[180px] sm:max-w-[260px]">
            <div className="text-xs font-bold text-white truncate" title={activeLabel || t('studio.noVideo')}>
              {activeLabel || t('studio.noVideo')}
            </div>
          </div>

          <div className="flex items-center gap-1 border-l border-[#1e3159] pl-2 shrink-0">
            <button
              type="button"
              disabled={!canUndo || exporting}
              onClick={onUndo}
              title={`${t('nle.undo')} (Ctrl+Z)`}
              aria-label={t('nle.undo')}
              className="p-1.5 rounded-md bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-[#dce6f7] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo || exporting}
              onClick={onRedo}
              title={`${t('nle.redo')} (Ctrl+Shift+Z)`}
              aria-label={t('nle.redo')}
              className="p-1.5 rounded-md bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-[#dce6f7] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <span
              className={`ml-1 inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap ${
                studioSaved ? 'text-[#8ca3cf]' : 'text-[#c7ff55]'
              }`}
            >
              <Check className="w-3 h-3" />
              {studioSaved ? t('nle.saved') : t('nle.unsaved')}
            </span>
          </div>
        </div>

        {/* Aspect Ratio Segmented Selector */}
        <div className="flex items-center gap-1 p-0.5 bg-[#070c17] border border-[#1e3159] rounded-lg shrink-0">
          {AI_ASPECT_RATIOS.map((opt) => {
            const active = studioAspectRatio === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={exporting}
                onClick={() => onChangeStudioAspectRatio(opt.id)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#ff6b00] text-[#070e20]'
                    : 'text-[#93a7cc] hover:text-white'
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
            {exportDims.label} · {exportDims.width}×{exportDims.height} · 30fps
          </span>

          <button
            type="button"
            disabled={exporting}
            onClick={onChangeSourceHome}
            className="px-2.5 py-1.5 rounded-lg bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-xs font-semibold text-[#dce6f7] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('nle.importBtn')}
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={onSaveProject}
            className="px-2.5 py-1.5 rounded-lg bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-xs font-semibold text-[#c7ff55] inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
          >
            <Save className="w-3.5 h-3.5" />
            {t('nle.saveBtn')}
          </button>

          {exporting ? (
            <button
              type="button"
              onClick={onStopExport}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              {t('studio.stop')} ({Math.round(exportProgressPct)}%)
            </button>
          ) : (
            <button
              type="button"
              disabled={!videoReady || selectedCount === 0 || !resolvedMime}
              onClick={onStartExport}
              className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-[#e4ecfa] disabled:opacity-40 text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {t('nle.exportBtn')} ({selectedCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleToggleWorkspaceFullscreen()}
            title={effectiveWorkspaceFullscreen ? t('nle.exitFullscreenTip') : t('nle.workspaceFullscreenTip')}
            aria-label={effectiveWorkspaceFullscreen ? t('nle.exitFullscreenTip') : t('nle.workspaceFullscreenTip')}
            className="p-1.5 rounded-lg bg-[#101d3d] hover:bg-[#16264d] border border-[#24396b] text-[#dce6f7] cursor-pointer shrink-0 transition-colors"
          >
            {effectiveWorkspaceFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {/* 2. MIDDLE 4-ZONE NLE DESKTOP GRID */}
      <div className="grid grid-cols-1 lg:grid-cols-[52px_264px_minmax(0,1fr)_330px] flex-1 min-h-[420px] lg:min-h-0">
        {/* ZONE A: Left Vertical Tool Rail */}
        <nav
          aria-label={t('studio.settingsAria')}
          className="bg-[#081022] border-b lg:border-b-0 lg:border-r border-[#1a2b52] flex lg:flex-col items-center justify-around lg:justify-start gap-1 p-1.5 shrink-0"
        >
          {(
            [
              { id: 'clips', icon: Film, label: t('nle.railMedia') },
              { id: 'typography', icon: Type, label: t('nle.railTypo') },
              { id: 'captions', icon: Subtitles, label: t('nle.railCaptions') },
              { id: 'audio', icon: Volume2, label: t('nle.railAudio') },
              { id: 'framing', icon: Crop, label: t('nle.railFraming') },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = leftRail === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleRailClick(item.id)}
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

        {/* ZONE B: Left Clip Browser Panel */}
        <aside className="bg-[#0a1329] border-b lg:border-b-0 lg:border-r border-[#1a2b52] flex flex-col min-h-0 max-h-[340px] lg:max-h-none">
          <div className="p-2.5 border-b border-[#1a2b52] space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-xs font-bold text-white font-mono tabular-nums whitespace-nowrap">
                {t('nle.clipsHeader', { count: clips.length })}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!videoReady || exporting || aiFindingHighlights}
                  onClick={() => {
                    if (cues.length >= 3) onFindAiHighlights();
                    else onReanalyzeClips();
                  }}
                  title={cues.length >= 3 ? t('studio.aiHighlightsTip') : t('studio.reanalyze')}
                  className="px-2 py-1 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[10.5px] font-semibold text-[#c7ff55] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <Sparkles className="w-3 h-3" />
                  {aiFindingHighlights ? t('studio.analyzing') : t('nle.suggestBtn')}
                </button>
                <button
                  type="button"
                  disabled={!videoReady || exporting}
                  onClick={() => {
                    onAddClipAtPlayhead(currentTime);
                    setSelectedClipIdx(clips.length);
                  }}
                  className="px-2 py-1 rounded-md bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-[10.5px] font-bold inline-flex items-center gap-0.5 whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3 h-3" />
                  {t('nle.newClipBtn')}
                </button>
              </div>
            </div>

            {/* Segmented Clip Filter Tabs */}
            <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#070c17] border border-[#1a2b52] rounded-lg">
              {(
                [
                  { id: 'standard', label: t('nle.modeStandard') },
                  { id: 'hook5s', label: t('nle.modeHook5s') },
                  { id: 'compilation', label: t('nle.modeCompilation') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBrowserMode(tab.id)}
                  className={`py-1 px-1.5 rounded-md text-[10.5px] font-semibold truncate cursor-pointer transition-colors ${
                    browserMode === tab.id
                      ? 'bg-white text-[#070e20]'
                      : 'text-[#93a7cc] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#8ca3cf] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={clipSearch}
                onChange={(e) => setClipSearch(e.target.value)}
                placeholder={t('nle.searchClipsPh')}
                className="w-full bg-[#070c17] text-[#e4ecfa] border border-[#1e3159] rounded-lg pl-7 pr-2.5 py-1.5 text-[11px] focus:border-[#ff6b00] focus-visible:outline-none"
              />
            </div>
          </div>

          {/* Scrollable Clip Cards */}
          <div className="flex-1 overflow-y-auto p-2 space-y-2">
            {filteredClips.length === 0 ? (
              <div className="border border-dashed border-[#24396b] rounded-lg p-4 text-center text-[11px] text-[#8ca3cf] space-y-2">
                <p>{t('studio.emptyClipsHint')}</p>
                {browserMode === 'compilation' && (
                  <button
                    type="button"
                    disabled={!videoReady || cues.length < 3 || aiFindingHighlights}
                    onClick={() => {
                      onChangeCompilationMode(true);
                      onFindAiHighlights();
                    }}
                    className="px-2.5 py-1 rounded bg-[#16264d] border border-[#c7ff55]/50 text-[#c7ff55] text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    {t('studio.compile1Clip')}
                  </button>
                )}
              </div>
            ) : (
              filteredClips.map(({ clip, index }) => {
                const isActive = index === selectedClipIdx;
                const thumb = clipThumbnails[clip.id];
                const segList = resolveClipTimelineSegments(
                  clip,
                  videoDuration > 0 ? videoDuration : undefined
                );
                const totalSec = totalTimelineDuration(segList) || Math.max(1, clip.end - clip.start);

                return (
                  <article
                    key={clip.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={isActive}
                    onClick={() => selectClipForPreview(index)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        selectClipForPreview(index);
                      }
                    }}
                    className={`rounded-lg border p-2 cursor-pointer transition-colors space-y-1.5 ${
                      isActive
                        ? 'bg-[#122042] border-[#ff6b00]'
                        : 'bg-[#070c17] border-[#1a2b52] hover:border-[#2a4173]'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {/* Thumbnail tile */}
                      <div className="w-14 h-10 rounded bg-[#0c1733] border border-[#1e3159] overflow-hidden relative shrink-0 flex items-center justify-center">
                        {thumb ? (
                          <img
                            src={thumb.dataUrl}
                            alt={clip.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Film className="w-4 h-4 text-[#4a6299]" />
                        )}
                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[9.5px] font-mono tabular-nums text-white">
                          {formatClock(totalSec)}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-1">
                          {editingTitleClipId === clip.id ? (
                            <input
                              type="text"
                              autoFocus
                              value={clip.title}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => onUpdateClipTitle(clip.id, e.target.value)}
                              onBlur={() => setEditingTitleClipId(null)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') setEditingTitleClipId(null);
                              }}
                              className="w-full bg-[#070c17] text-white border border-[#ff6b00] rounded px-1.5 py-0.5 text-[11px]"
                            />
                          ) : (
                            <h3
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setEditingTitleClipId(clip.id);
                              }}
                              className="text-[11.5px] font-semibold text-white leading-snug line-clamp-2"
                              title={clip.title}
                            >
                              {clip.title}
                            </h3>
                          )}
                          <input
                            type="checkbox"
                            checked={clip.selected}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => onToggleClip(clip.id)}
                            className="mt-0.5 shrink-0 cursor-pointer"
                          />
                        </div>

                        <div className="flex items-center justify-between gap-1 mt-1 text-[10px] font-mono tabular-nums">
                          <span className="text-[#93a7cc] truncate">
                            {formatClock(clip.start)}–{formatClock(clip.end)}
                          </span>
                          <span className="text-[#c7ff55] font-bold shrink-0">
                            {Math.round(clip.score)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Active card compact row controls */}
                    {(isActive || clip.hookTeaserEnabled || clip.isCompilation) && (
                      <div
                        className="flex flex-wrap items-center justify-between gap-1 pt-1 border-t border-[#1a2b52]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-wrap items-center gap-1">
                          {(clip.end - clip.start >= 10 || (clip.segments && clip.segments.length >= 2)) && (
                            <button
                              type="button"
                              onClick={() => onToggleHookTeaser(clip.id)}
                              title={t('studio.teaser5sTip')}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold inline-flex items-center gap-0.5 cursor-pointer ${
                                clip.hookTeaserEnabled
                                  ? 'bg-[#ff6b00] text-[#070e20]'
                                  : 'bg-[#16264d] text-[#dce6f7] hover:bg-[#1e3363]'
                              }`}
                            >
                              <Zap className="w-2.5 h-2.5" />
                              {t('studio.hook5sBadge')}
                            </button>
                          )}
                          {clip.segments && clip.segments.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setCompModalClipId(clip.id)}
                              className="px-1.5 py-0.5 rounded bg-[#16264d] text-[#c7ff55] text-[10px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                            >
                              <Layers className="w-2.5 h-2.5" />
                              {clip.segments.length}
                            </button>
                          )}
                          {clip.heatScore !== undefined && clip.heatScore >= 55 && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-[#ff8224]">
                              <Flame className="w-2.5 h-2.5" />
                              {clip.heatScore}%
                            </span>
                          )}
                        </div>

                        {isActive && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={exporting}
                              onClick={() => setEditingTitleClipId(clip.id)}
                              title={t('studio.renameClipTip')}
                              aria-label={t('studio.renameClipTip')}
                              className="p-1.5 sm:p-1 rounded bg-[#16264d] hover:bg-[#1e3363] text-[#dce6f7] cursor-pointer disabled:opacity-40"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={rewritingClipHookId === clip.id || exporting}
                              onClick={() => onRewriteClipHook(clip.id)}
                              title={t('studio.aiHookRewriteTip')}
                              className="p-1.5 sm:p-1 rounded bg-[#16264d] hover:bg-[#1e3363] text-[#ff8224] cursor-pointer disabled:opacity-40"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${
                                  rewritingClipHookId === clip.id ? 'animate-spin' : ''
                                }`}
                              />
                            </button>
                            <button
                              type="button"
                              disabled={exporting || clips.length <= 1}
                              onClick={() => onDeleteClip(clip.id)}
                              title={t('nle.deleteBtn')}
                              className="p-1.5 sm:p-1 rounded bg-[#16264d] hover:bg-red-950/60 text-[#93a7cc] hover:text-red-300 cursor-pointer disabled:opacity-35"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </aside>

        {/* ZONE C: Center Canvas Preview Stage + Transport */}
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
          {/* Canvas Viewport */}
          <div
            ref={canvasStageRef}
            className="flex-1 w-full min-h-[260px] h-[42dvh] lg:h-auto lg:min-h-0 flex overflow-auto p-1"
          >
            <div className="relative m-auto shrink-0 flex items-center justify-center">
              <canvas
                ref={canvasRef}
                width={studioSpec.width}
                height={studioSpec.height}
                style={{
                  width: canvasDisplayW ? `${canvasDisplayW}px` : undefined,
                  height: canvasDisplayH ? `${canvasDisplayH}px` : undefined,
                  aspectRatio: studioSpec.cssAspect,
                }}
                className={`block bg-[#070e20] border border-[#24396b] rounded-lg shadow-2xl ${
                  canvasDisplayW ? '' : 'max-h-[420px] max-w-full w-auto'
                }`}
              />

              {aiTranscribing && (
                <div className="absolute inset-0 rounded-lg bg-[#070e20]/88 backdrop-blur-sm border border-[#ff6b00]/50 p-4 flex flex-col items-center justify-center text-center gap-2.5">
                  <div className="text-[11px] font-bold tracking-wide text-[#ff6b00]">
                    {t('studio.aiTranscribingBadge')}
                  </div>
                  <div className="font-mono tabular-nums text-2xl font-extrabold text-white">
                    {transcribeEstimatedSec > transcribeElapsedSec
                      ? formatClock(transcribeEstimatedSec - transcribeElapsedSec)
                      : '±0:02'}
                  </div>
                  <div className="w-full max-w-[180px] space-y-1">
                    <div className="h-1.5 bg-[#1a2d59] rounded-sm overflow-hidden">
                      <div
                        className="h-full bg-[#ff6b00] transition-all duration-300"
                        style={{
                          width: `${Math.max(6, Math.min(98, Math.round(transcribeProgressPct)))}%`,
                        }}
                      />
                    </div>
                    <div className="text-[11px] text-[#dce6f7] leading-snug">
                      {transcribeStageLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onCancelAiTranscribe}
                    className="mt-1 px-3 py-1 rounded-lg bg-[#16264d] hover:bg-red-950/60 border border-[#2a4173] text-xs font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    {t('studio.cancel')}
                  </button>
                </div>
              )}
            </div>
          </div>

          {effectiveFullscreen && (
            <div className="w-full max-w-2xl px-3 pt-1.5 shrink-0 flex items-center gap-2.5">
              <span className="font-mono tabular-nums text-[11px] text-[#dce6f7] shrink-0">
                {formatClock(currentTime)}
              </span>
              <input
                type="range"
                aria-label={t('nle.timelineRegionAria')}
                min={0}
                max={totalTimelineSec}
                step={0.05}
                value={Math.min(totalTimelineSec, currentTime)}
                onChange={(e) => scheduleVideoSeek(Number(e.target.value))}
                className="flex-1 cursor-pointer accent-[#ff6b00]"
              />
              <span className="font-mono tabular-nums text-[11px] text-[#93a7cc] shrink-0">
                {formatClock(totalTimelineSec)}
              </span>
            </div>
          )}

          {/* Center Transport Controls Pill */}
          <div className="mt-1.5 px-3 py-1 rounded-full bg-[#0a1329] border border-[#1e3159] flex flex-wrap items-center justify-center gap-2 shadow-lg shrink-0">
            <button
              type="button"
              disabled={!videoReady || exporting}
              onClick={() => handleStep(-1)}
              title={t('nle.stepBackTip')}
              className="px-2 py-1 rounded-md hover:bg-[#16264d] text-[11px] font-mono text-[#dce6f7] cursor-pointer disabled:opacity-40"
            >
              &lt;
            </button>

            <button
              type="button"
              disabled={!videoReady || exporting}
              onClick={handleTogglePlay}
              aria-label={isPlaying ? t('studio.pause') : t('studio.play')}
              className="w-8 h-8 rounded-full bg-white hover:bg-[#e4ecfa] text-[#070e20] inline-flex items-center justify-center cursor-pointer disabled:opacity-40 shrink-0"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
            </button>

            <button
              type="button"
              disabled={!videoReady || exporting}
              onClick={() => handleStep(1)}
              title={t('nle.stepFwdTip')}
              className="px-2 py-1 rounded-md hover:bg-[#16264d] text-[11px] font-mono text-[#dce6f7] cursor-pointer disabled:opacity-40"
            >
              &gt;
            </button>

            <span className="font-mono tabular-nums text-[11px] text-[#dce6f7] px-1 whitespace-nowrap">
              {timelineSegments.length > 1
                ? `${formatClock(virtualPlayTime)} / ${formatClock(virtualDuration)}`
                : `${formatClock(currentTime)} / ${formatClock(totalTimelineSec)}`}
            </span>

            <div className="h-4 w-px bg-[#1e3159]" />

            <button
              type="button"
              disabled={!videoReady || exporting}
              onClick={() => setPreviewMuted((m) => !m)}
              title={t('nle.muteTip')}
              aria-label={t('nle.muteTip')}
              className="p-1 text-[#dce6f7] hover:text-white cursor-pointer disabled:opacity-40"
            >
              {previewMuted || previewVolume === 0 ? (
                <VolumeX className="w-3.5 h-3.5 text-[#f87171]" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-[#c7ff55]" />
              )}
            </button>
            <input
              type="range"
              aria-label={t('nle.volumeLabel')}
              min={0}
              max={100}
              disabled={!videoReady || exporting}
              value={previewMuted ? 0 : Math.round(previewVolume * 100)}
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                setPreviewVolume(v);
                if (v > 0 && previewMuted) setPreviewMuted(false);
              }}
              className="w-16 cursor-pointer disabled:opacity-40"
            />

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
              onClick={handleToggleFullscreen}
              title={effectiveFullscreen ? t('nle.exitFullscreenTip') : t('nle.fullscreenTip')}
              aria-label={effectiveFullscreen ? t('nle.exitFullscreenTip') : t('nle.fullscreenTip')}
              className="p-1.5 sm:p-1 rounded hover:bg-[#16264d] text-[#dce6f7] cursor-pointer"
            >
              {effectiveFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </section>

        {/* ZONE D: Right Inspector / Captions / AI Tips Panel */}
        <aside className="bg-[#0a1329] border-t lg:border-t-0 lg:border-l border-[#1a2b52] flex flex-col min-h-0 max-h-[600px] lg:max-h-none">
          {/* Segmented Right Panel Tabs */}
          <div className="p-2 border-b border-[#1a2b52] shrink-0">
            <div
              role="tablist"
              aria-label={t('studio.settingsAria')}
              className="grid grid-cols-3 gap-1 p-0.5 bg-[#070c17] border border-[#1a2b52] rounded-lg"
            >
              {(
                [
                  { id: 'inspector', label: t('nle.tabInspector') },
                  { id: 'captions', label: t('nle.tabCaptions') },
                  { id: 'aitips', label: t('nle.tabAiTips') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={rightTab === tab.id}
                  onClick={() => handleSwitchRightTab(tab.id)}
                  className={`py-1.5 px-2 rounded-md text-xs font-semibold truncate cursor-pointer transition-colors whitespace-nowrap ${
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
            {/* RIGHT TAB 1: INSPECTOR */}
            {rightTab === 'inspector' && (
              <>
                {/* Hook Banner (0-5s) */}
                <div className="space-y-2 pb-3 border-b border-[#1a2b52]">
                  <p className="text-[11px] text-[#93a7cc] leading-relaxed">
                    {t('nle.hookBannerHint')}
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-[#ff8224]" />
                      {t('nle.hookBannerLabel')}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(activeClip?.hookTeaserEnabled)}
                      disabled={!activeClip || exporting}
                      onClick={() => activeClip && onToggleHookTeaser(activeClip.id)}
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 cursor-pointer disabled:opacity-40 ${
                        activeClip?.hookTeaserEnabled ? 'bg-[#ff6b00]' : 'bg-[#1e3159]'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                          activeClip?.hookTeaserEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {activeClip?.hookTeaserEnabled && (
                    <div className="flex items-center justify-between gap-2 text-[11px] pt-1">
                      <span className="text-[#93a7cc]">{t('studio.climaxLabel', { range: '' }).replace(':', '')}:</span>
                      <div className="flex items-center gap-1.5 font-mono">
                        <input
                          type="number"
                          step={0.5}
                          min={activeClip.start}
                          max={Math.max(activeClip.start, activeClip.end - 2)}
                          value={
                            activeClip.peakSec !== undefined
                              ? activeClip.peakSec
                              : Math.round((activeClip.start + (activeClip.end - activeClip.start) * 0.62) * 10) / 10
                          }
                          onChange={(e) => onUpdateClipPeak(activeClip.id, Number(e.target.value))}
                          className="w-16 bg-[#070c17] border border-[#2a4173] rounded px-1.5 py-0.5 text-[11px] text-white tabular-nums"
                        />
                        <span className="text-[#93a7cc]">s</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Intro Typography Title Overlay (prominent right inside Inspector) */}
                <div className="pb-3 border-b border-[#1a2b52]">
                  <IntroTypographyPanel
                    compact
                    settings={hookOverlay}
                    onChange={onChangeHookOverlay}
                    titleValue={activeClip ? activeClip.title : hookOverlay.customTitle || ''}
                    onChangeTitle={(nextTitle) => {
                      if (activeClip) {
                        onUpdateClipTitle(activeClip.id, nextTitle);
                      } else {
                        onChangeHookOverlay({ customTitle: nextTitle });
                      }
                    }}
                    titleLabel={
                      activeClip
                        ? t('studio.hookActiveTitleLabel')
                        : t('introTypo.titleInputLabel')
                    }
                    onRewriteAiTitle={
                      activeClip ? () => onRewriteClipHook(activeClip.id) : undefined
                    }
                    rewritingTitle={Boolean(activeClip && rewritingClipHookId === activeClip.id)}
                    maxDurationSec={
                      activeClip
                        ? Math.max(2, virtualDuration || activeClip.end - activeClip.start)
                        : totalTimelineSec
                    }
                    onFontReady={() => setFontLoadedTick((v) => v + 1)}
                    onPreviewAtStart={() => {
                      const base = timelineSegments[0]?.srcStart ?? activeClip?.start ?? 0;
                      scheduleVideoSeek(base + resolvedHookOverlay.startSec + 0.15);
                    }}
                  />
                </div>

                {/* Caption Style Quick Controls */}
                <div className="space-y-3 pb-3 border-b border-[#1a2b52]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{t('nle.captionStyleHeading')}</span>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-[#dce6f7] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={captionSettings.showCaptions}
                        onChange={(e) => onChangeCaptionSettings({ showCaptions: e.target.checked })}
                      />
                      <span>{t('studio.showCaptions')}</span>
                    </label>
                  </div>

                  {/* 3 Quick Presets */}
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
                      className={`py-2 px-1.5 rounded-lg border text-center cursor-pointer transition-colors ${
                        activePresetQuick === 'bold'
                          ? 'bg-[#16264d] border-white text-white'
                          : 'bg-[#070c17] border-[#1e3159] text-[#dce6f7] hover:border-[#2a4173]'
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
                      className={`py-2 px-1.5 rounded-lg border text-center cursor-pointer transition-colors ${
                        activePresetQuick === 'clean'
                          ? 'bg-[#16264d] border-white text-white'
                          : 'bg-[#070c17] border-[#1e3159] text-[#dce6f7] hover:border-[#2a4173]'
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
                      className={`py-2 px-1.5 rounded-lg border text-center cursor-pointer transition-colors ${
                        activePresetQuick === 'minimal'
                          ? 'bg-[#16264d] border-white text-white'
                          : 'bg-[#070c17] border-[#1e3159] text-[#dce6f7] hover:border-[#2a4173]'
                      }`}
                    >
                      <div className="text-xs font-medium">Aa</div>
                      <div className="text-[10px] text-[#93a7cc] mt-0.5 truncate">{t('nle.presetMinimal')}</div>
                    </button>
                  </div>

                  {/* Font Dropdown */}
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

                  {/* Highlight Color Swatches */}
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

                  {/* Size Slider */}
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

                  {/* Safe-Zone Position */}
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

                  {/* Word Highlight (TikTok) */}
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
                <div ref={audioSectionRef} className="space-y-3 pb-3 border-b border-[#1a2b52]">
                  <div className="text-xs font-bold text-white">{t('nle.audioCleanupHeading')}</div>

                  {/* Remove Silences */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">{t('nle.removeSilencesLabel')}</div>
                      <div className="text-[10.5px] text-[#8ca3cf]">{t('nle.removeSilencesDesc')}</div>
                    </div>
                    <button
                      type="button"
                      disabled={!activeClip || !audioEnv || exporting}
                      onClick={() => activeClip && onRemoveDeadAir(activeClip.id)}
                      className="px-2.5 py-1 rounded-md bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[10.5px] font-semibold text-[#c7ff55] whitespace-nowrap cursor-pointer disabled:opacity-40 shrink-0"
                    >
                      {t('nle.removeSilencesBtn')}
                    </button>
                  </div>

                  {/* Voice Enhance */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">{t('nle.voiceEnhanceLabel')}</div>
                      <div className="text-[10.5px] text-[#8ca3cf]">{t('nle.voiceEnhanceDesc')}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(activeClip?.voiceEnhance)}
                      disabled={!activeClip || exporting}
                      onClick={() =>
                        activeClip &&
                        onUpdateClipControls(activeClip.id, {
                          voiceEnhance: !activeClip.voiceEnhance,
                        })
                      }
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 cursor-pointer disabled:opacity-40 shrink-0 ${
                        activeClip?.voiceEnhance ? 'bg-[#c7ff55]' : 'bg-[#1e3159]'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full transition-transform ${
                          activeClip?.voiceEnhance
                            ? 'translate-x-5 bg-[#070e20]'
                            : 'translate-x-0 bg-white'
                        }`}
                      />
                    </button>
                  </div>

                  {/* Clip Volume Slider */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#b8c7e3]">{t('nle.volumeLabel')}</span>
                      <span className="font-mono tabular-nums text-white">
                        {Math.round((activeClip?.audioGain ?? 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      step={5}
                      disabled={!activeClip || exporting}
                      value={Math.round((activeClip?.audioGain ?? 1) * 100)}
                      onChange={(e) => {
                        if (!activeClip) return;
                        const gain = Number(e.target.value) / 100;
                        onUpdateClipControls(activeClip.id, { audioGain: gain });
                        setPreviewVolume(Math.min(1, gain));
                      }}
                      className="w-full cursor-pointer disabled:opacity-40"
                    />
                  </div>

                  {/* Audio Fade */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">{t('studio.audioFade')}</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={activeClip?.audioFade !== false}
                      disabled={!activeClip || exporting}
                      onClick={() =>
                        activeClip &&
                        onUpdateClipControls(activeClip.id, {
                          audioFade: activeClip.audioFade === false,
                        })
                      }
                      className={`w-10 h-5 rounded-full transition-colors p-0.5 cursor-pointer disabled:opacity-40 shrink-0 ${
                        activeClip?.audioFade !== false ? 'bg-[#ff6b00]' : 'bg-[#1e3159]'
                      }`}
                    >
                      <span
                        className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                          activeClip?.audioFade !== false ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Quick Framing Switcher */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">{t('nle.railFraming')}</span>
                    <button
                      type="button"
                      onClick={() => handleSwitchRightTab('aitips')}
                      className="text-[11px] font-semibold text-[#ff8224] hover:underline cursor-pointer"
                    >
                      {t('nle.tabAiTips')} →
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'motion', label: t('studio.framingMotion') },
                        { id: 'gaming_split', label: t('studio.frameGaming') },
                        { id: 'dual_speaker', label: t('studio.frameDual') },
                        { id: 'fit', label: t('studio.framingFit') },
                      ] as Array<{ id: FramingMode; label: string }>
                    ).map((fm) => (
                      <button
                        key={fm.id}
                        type="button"
                        onClick={() => onChangeFramingMode(fm.id)}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] font-semibold truncate text-left cursor-pointer ${
                          framingMode === fm.id
                            ? 'bg-[#142347] border-[#ff6b00] text-white'
                            : 'bg-[#070c17] border-[#1e3159] text-[#93a7cc] hover:text-white'
                        }`}
                      >
                        {fm.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* RIGHT TAB 2: CAPTIONS */}
            {rightTab === 'captions' && (
              <div className="space-y-4">
                {/* Subtitle Source & AI STT */}
                <div className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold text-white">{t('studio.sourceTitle')}</h2>
                    <button
                      type="button"
                      onClick={onDownloadSrt}
                      disabled={cues.length === 0}
                      className="px-2 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[10.5px] font-semibold text-[#c7ff55] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <Download className="w-3 h-3" />
                      .SRT
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#0a1329] border border-[#1e3159] rounded-lg">
                    {(
                      [
                        { id: 'auto', label: t('studio.modeAuto') },
                        { id: 'external', label: t('studio.modeExternal') },
                        { id: 'none', label: t('studio.modeNone') },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onChangeSubtitleMode(m.id)}
                        className={`py-1.5 px-1 rounded-md text-[10.5px] font-semibold truncate cursor-pointer ${
                          subtitleMode === m.id
                            ? 'bg-[#16264d] text-white border border-[#2a4173]'
                            : 'text-[#93a7cc] hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {subtitleMode !== 'none' && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-mono text-[#93a7cc] truncate">
                          {importedSubName
                            ? t('studio.cuesActiveNamed', { name: importedSubName, count: cues.length })
                            : cues.length > 0
                              ? t('studio.cuesActiveCount', { count: cues.length })
                              : t('studio.noCuesYet')}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={srtInputRef}
                            type="file"
                            accept=".srt,.vtt,text/vtt,application/x-subrip"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) onPickSubtitleFile(f);
                              e.target.value = '';
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => srtInputRef.current?.click()}
                            className="px-2.5 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Upload className="w-3 h-3" />
                            {t('home.pickSrt')}
                          </button>
                          {importedSubName && (
                            <button
                              type="button"
                              onClick={onResetSubtitleFile}
                              className="px-2 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[11px] text-[#dce6f7] cursor-pointer"
                            >
                              {t('studio.reset')}
                            </button>
                          )}
                        </div>
                      </div>

                      {subtitleMode === 'auto' && (
                        <div className="pt-2 border-t border-[#1e3159] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-white inline-flex items-center gap-1">
                              <AudioWaveform className="w-3.5 h-3.5 text-[#ff6b00]" />
                              {t('studio.aiSttTitle')}
                            </span>
                            <select
                              aria-label={t('studio.aiSttTitle')}
                              value={aiTranscribeLang}
                              onChange={(e) => onChangeAiTranscribeLang(e.target.value)}
                              className="bg-[#0a1329] text-[#e4ecfa] border border-[#2a4173] rounded px-2 py-1 text-[11px]"
                            >
                              {APP_LANGUAGES.map((lang) => (
                                <option key={lang.code} value={lang.code}>
                                  {lang.nativeName}
                                </option>
                              ))}
                              <option value="auto">{t('studio.langAuto')}</option>
                            </select>
                          </div>

                          <label className="flex items-start gap-2 text-[11px] text-[#b8c7e3] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={aiTranscribeConsent}
                              onChange={(e) => onChangeAiTranscribeConsent(e.target.checked)}
                              className="mt-0.5"
                            />
                            <span>{t('studio.aiConsentText')}</span>
                          </label>

                          <AiApiKeyBox
                            compact
                            defaultOpen={false}
                            title={t('studio.apiBoxTitle')}
                            subtitle={t('studio.apiKeyMultiSub')}
                          />

                          {transcribeError && !aiTranscribing && (
                            <div className="p-2 rounded bg-red-950/35 border border-red-500/45 text-[11px] text-red-200 flex items-center justify-between gap-2">
                              <span className="flex-1">{transcribeError}</span>
                              <button
                                type="button"
                                disabled={!videoReady || !aiTranscribeConsent || exporting}
                                onClick={onRunAiTranscribe}
                                className="px-2 py-1 rounded bg-red-500/25 text-white font-bold cursor-pointer shrink-0"
                              >
                                {t('studio.retry')}
                              </button>
                            </div>
                          )}

                          <div className="flex items-center gap-2">
                            {aiTranscribing ? (
                              <button
                                type="button"
                                onClick={onCancelAiTranscribe}
                                className="w-full py-1.5 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                                {t('studio.cancel')} ({Math.round(transcribeProgressPct)}%)
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={!videoReady || !aiTranscribeConsent || exporting}
                                onClick={onRunAiTranscribe}
                                className="w-full py-1.5 px-3 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-40 text-[#070e20] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <AudioWaveform className="w-3.5 h-3.5" />
                                {cues.length > 0 ? t('studio.regenerateSub') : t('studio.generateSub')}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Transcript Editor & Translator */}
                  {cues.length > 0 && subtitleMode !== 'none' && (
                    <div className="pt-2 border-t border-[#1e3159] space-y-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setShowTranscriptEditor((v) => !v)}
                          className="text-[11px] font-bold text-[#c7ff55] hover:underline cursor-pointer"
                        >
                          {showTranscriptEditor
                            ? t('studio.hideTranscriptEditor')
                            : t('studio.showTranscriptEditor', { count: cues.length })}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowTranslator((v) => !v)}
                          className="text-[11px] font-bold text-[#ff8224] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Languages className="w-3 h-3" />
                          {showTranslator ? t('studio.closeTranslator') : t('studio.openTranslator')}
                        </button>
                      </div>

                      {showTranslator && (
                        <div className="bg-[#0a1329] border border-[#24396b] rounded-lg p-2.5 space-y-2">
                          <label className="block text-[10.5px] text-[#b8c7e3]">
                            {t('studio.targetSubLang')}
                          </label>
                          <select
                            value={translateTargetLang}
                            disabled={translatingSubtitles}
                            onChange={(e) => setTranslateTargetLang(e.target.value)}
                            className="w-full bg-[#070c17] text-white border border-[#2a4173] rounded px-2 py-1 text-xs"
                          >
                            <option value="Indonesian">Bahasa Indonesia</option>
                            <option value="English">English</option>
                            <option value="Japanese">Japanese (日本語)</option>
                            <option value="Korean">Korean (한국어)</option>
                            <option value="Spanish">Spanish (Español)</option>
                            <option value="Arabic">Arabic (العربية)</option>
                            <option value="Mandarin Chinese">Mandarin (中文)</option>
                          </select>
                          <input
                            type="text"
                            value={translateGlossary}
                            disabled={translatingSubtitles}
                            onChange={(e) => setTranslateGlossary(e.target.value)}
                            placeholder={t('studio.glossaryPlaceholder')}
                            className="w-full bg-[#070c17] text-white border border-[#2a4173] rounded px-2 py-1 text-xs"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10.5px] text-[#93a7cc] truncate">
                              {translateNotice || t('studio.glossaryKeepNote')}
                            </span>
                            <button
                              type="button"
                              disabled={translatingSubtitles || exporting}
                              onClick={async () => {
                                setTranslateNotice('');
                                try {
                                  await onTranslateSubtitles(translateTargetLang, translateGlossary);
                                  setTranslateNotice(
                                    t('studio.subTranslatedNotice', { lang: translateTargetLang })
                                  );
                                  setShowTranscriptEditor(true);
                                } catch (err) {
                                  setTranslateNotice(err instanceof Error ? err.message : String(err));
                                }
                              }}
                              className="px-2.5 py-1 rounded bg-[#ff6b00] text-[#070e20] text-[11px] font-bold cursor-pointer disabled:opacity-45 shrink-0"
                            >
                              {translatingSubtitles ? t('studio.translatingBtn') : t('studio.translateNowBtn')}
                            </button>
                          </div>
                        </div>
                      )}

                      {showTranscriptEditor && (
                        <div className="space-y-2">
                          <textarea
                            value={draftTranscript}
                            onChange={(e) => handleTranscriptDraftChange(e.target.value)}
                            onBlur={() => {
                              window.clearTimeout(transcriptDebounceRef.current);
                              onChangeTranscriptEditorText(draftTranscript);
                            }}
                            rows={6}
                            className="w-full bg-[#0a1329] text-[#e4ecfa] border border-[#2a4173] rounded-lg p-2 font-mono text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={flushAndApplyTranscript}
                            className="px-3 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white cursor-pointer"
                          >
                            {t('studio.applyEdits')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Full Intro Typography Title Overlay (near top of Captions tab for fast discovery) */}
                <div ref={introTypoSectionRef}>
                  <IntroTypographyPanel
                    settings={hookOverlay}
                    onChange={onChangeHookOverlay}
                    titleValue={activeClip ? activeClip.title : hookOverlay.customTitle || ''}
                    onChangeTitle={(nextTitle) => {
                      if (activeClip) {
                        onUpdateClipTitle(activeClip.id, nextTitle);
                      } else {
                        onChangeHookOverlay({ customTitle: nextTitle });
                      }
                    }}
                    titleLabel={
                      activeClip
                        ? t('studio.hookActiveTitleLabel')
                        : t('introTypo.titleInputLabel')
                    }
                    onRewriteAiTitle={
                      activeClip ? () => onRewriteClipHook(activeClip.id) : undefined
                    }
                    rewritingTitle={Boolean(activeClip && rewritingClipHookId === activeClip.id)}
                    maxDurationSec={
                      activeClip
                        ? Math.max(2, virtualDuration || activeClip.end - activeClip.start)
                        : totalTimelineSec
                    }
                    onFontReady={() => setFontLoadedTick((v) => v + 1)}
                    onPreviewAtStart={() => {
                      const base = timelineSegments[0]?.srcStart ?? activeClip?.start ?? 0;
                      scheduleVideoSeek(base + resolvedHookOverlay.startSec + 0.15);
                    }}
                  />
                </div>

                {/* Full CaptionStylePanel (20 styles, 23 fonts, presets, weight/italic) */}
                <div className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-white">{t('studio.styleTitle')}</h3>
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-[#dce6f7] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={captionSettings.showCaptions}
                        onChange={(e) => onChangeCaptionSettings({ showCaptions: e.target.checked })}
                      />
                      <span>{t('studio.showCaptions')}</span>
                    </label>
                  </div>
                  <CaptionStylePanel
                    settings={captionSettings}
                    onChange={onChangeCaptionSettings}
                  />
                </div>

                {/* Watermark */}
                <div className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Stamp className="w-3.5 h-3.5 text-[#c7ff55] shrink-0" />
                      <span className="text-xs font-bold text-white truncate">
                        {t('studio.watermarkTitle')}
                      </span>
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#dce6f7] cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={watermark.enabled}
                        onChange={(e) => onChangeWatermark({ enabled: e.target.checked })}
                      />
                      <span>{t('studio.enableLabel')}</span>
                    </label>
                  </div>
                  {watermark.enabled && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={watermark.mode}
                          onChange={(e) => onChangeWatermark({ mode: e.target.value as 'text' | 'image' })}
                          className="bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1 text-[11px]"
                        >
                          <option value="text">{t('studio.wmText')}</option>
                          <option value="image">{t('studio.wmLogo')}</option>
                        </select>
                        <select
                          value={watermark.position}
                          onChange={(e) =>
                            onChangeWatermark({ position: e.target.value as WatermarkPosition })
                          }
                          className="bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1 text-[11px]"
                        >
                          <option value="top_right">{t('studio.cornerTR')}</option>
                          <option value="top_left">{t('studio.cornerTL')}</option>
                          <option value="bottom_right">{t('studio.cornerBR')}</option>
                          <option value="bottom_left">{t('studio.cornerBL')}</option>
                        </select>
                      </div>
                      {watermark.mode === 'text' ? (
                        <input
                          type="text"
                          maxLength={40}
                          value={watermark.text}
                          onChange={(e) => onChangeWatermark({ text: e.target.value })}
                          placeholder={t('studio.wmTextLabel')}
                          className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1 text-xs"
                        />
                      ) : (
                        <div className="flex items-center gap-2">
                          <input
                            ref={watermarkImgInputRef}
                            type="file"
                            accept="image/png,image/svg+xml,image/webp,image/jpeg"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onload = () => {
                                if (typeof reader.result === 'string') {
                                  onChangeWatermark({ imageDataUrl: reader.result });
                                }
                              };
                              reader.readAsDataURL(file);
                              e.target.value = '';
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => watermarkImgInputRef.current?.click()}
                            className="px-2.5 py-1 rounded bg-[#16264d] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Upload className="w-3 h-3 text-[#c7ff55]" />
                            {watermark.imageDataUrl ? t('studio.wmChangeLogo') : t('studio.wmPickLogo')}
                          </button>
                          {watermark.imageDataUrl && (
                            <img
                              src={watermark.imageDataUrl}
                              alt="Watermark"
                              className="h-7 w-auto rounded border border-[#2a4173]"
                            />
                          )}
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-[#93a7cc]">
                          {t('studio.wmOpacity', { pct: Math.round(watermark.opacity * 100) })}
                        </span>
                        <input
                          type="range"
                          min={20}
                          max={95}
                          value={Math.round(watermark.opacity * 100)}
                          onChange={(e) => onChangeWatermark({ opacity: Number(e.target.value) / 100 })}
                          className="flex-1 cursor-pointer"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* RIGHT TAB 3: AI TIPS, FRAMING & EXPORT */}
            {rightTab === 'aitips' && (
              <div className="space-y-4">
                {/* Active Clip AI Tips & Params */}
                {activeClip && (
                  <div className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">{activeClip.title}</span>
                      <span className="text-[11px] font-mono tabular-nums font-bold text-[#c7ff55] shrink-0">
                        {t('studio.scoreLabel', { score: Math.round(activeClip.score) })}
                      </span>
                    </div>
                    {activeClip.hook && (
                      <p className="text-[11px] text-[#dce6f7]">
                        <strong className="text-[#ff6b00]">{t('studio.hookLabel')}</strong> “{activeClip.hook}”
                      </p>
                    )}
                    <p className="text-[11px] text-[#b8c7e3]">
                      <strong className="text-[#dce6f7]">{t('studio.reasonLabel')}</strong>{' '}
                      {activeClip.reasons.map((r) => localizeServerMessage(r, locale)).join(' ')}
                    </p>
                    {activeClip.quote && (
                      <p className="text-[10.5px] text-[#93a7cc] italic">“{activeClip.quote}”</p>
                    )}
                  </div>
                )}

                {/* Reanalyze & AI Highlight Search + Focus Prompt */}
                <div className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                        {t('studio.clipTargetDur')}
                      </label>
                      <select
                        value={clipLengthRange}
                        onChange={(e) => onChangeClipLengthRange(e.target.value)}
                        className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1 text-xs"
                      >
                        <option value="30-60">30–60 {t('studio.secSuffix')}</option>
                        <option value="60-90">60–90 {t('studio.secSuffix')}</option>
                        <option value="90-150">90–150 {t('studio.secSuffix')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-[#93a7cc] mb-1">
                        {t('studio.clipMaxCount')}
                      </label>
                      <select
                        value={clipLimit}
                        onChange={(e) => onChangeClipLimit(Number(e.target.value))}
                        className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1 text-xs"
                      >
                        {[3, 5, 8, 10, 12, 15, 20].map((n) => (
                          <option key={n} value={n}>
                            {t('session.clipsCount', { count: n })}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!videoReady || exporting}
                      onClick={onReanalyzeClips}
                      className="py-1.5 px-2.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-white inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <Scissors className="w-3 h-3 text-[#c7ff55]" />
                      {t('studio.reanalyze')}
                    </button>
                    <button
                      type="button"
                      disabled={!videoReady || cues.length < 3 || exporting || aiFindingHighlights}
                      onClick={onFindAiHighlights}
                      title={cues.length < 3 ? t('studio.aiHighlightsNeedSub') : t('studio.aiHighlightsTip')}
                      className="py-1.5 px-2.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#c7ff55] inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <AudioWaveform className="w-3 h-3 text-[#ff6b00]" />
                      {aiFindingHighlights ? t('studio.analyzing') : t('studio.aiHighlights')}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowFocusTools((v) => !v)}
                    className="w-full flex items-center justify-between text-[11px] font-semibold text-[#dce6f7] pt-1 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1">
                      <Layers className="w-3.5 h-3.5 text-[#c7ff55]" />
                      {t('studio.focusAiHeading')}
                      {(focusPrompt.trim() || compilationMode || highlightOutputLang !== 'auto') && (
                        <span className="text-[#ff8224]">{t('studio.activeTag')}</span>
                      )}
                    </span>
                    {showFocusTools ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>

                  {heatmap.length > 0 && (
                    <div className="text-[10.5px] font-mono text-[#ff8224] inline-flex items-center gap-1">
                      <Flame className="w-3 h-3" />
                      {t('studio.ytHeatmapActive', { count: heatmap.length })}
                    </div>
                  )}

                  {showFocusTools && (
                    <div className="space-y-2 pt-1">
                      <select
                        aria-label={t('studio.titleLangAria')}
                        value={highlightOutputLang}
                        onChange={(e) => onChangeHighlightOutputLang(e.target.value)}
                        className="w-full bg-[#0a1329] text-[#dce6f7] border border-[#2a4173] rounded px-2 py-1 text-[11px]"
                      >
                        <option value="auto">{t('studio.titleLangAuto')}</option>
                        <option value="Indonesian">Bahasa Indonesia</option>
                        <option value="English">English</option>
                        <option value="Japanese">日本語</option>
                        <option value="Korean">한국어</option>
                        <option value="Spanish">Español</option>
                      </select>
                      <input
                        type="text"
                        value={focusPrompt}
                        onChange={(e) => onChangeFocusPrompt(e.target.value)}
                        placeholder={t('studio.focusExamplePh')}
                        className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2.5 py-1.5 text-xs"
                      />
                      <label className="inline-flex items-center gap-2 text-xs text-[#e4ecfa] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={compilationMode}
                          onChange={(e) => onChangeCompilationMode(e.target.checked)}
                        />
                        <span>{t('studio.compile1Clip')}</span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Precision TrimBar + Quick AI Edit Commands */}
                {activeClip && (
                  <div className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setShowPrecisionEdit((v) => !v)}
                      className="w-full flex items-center justify-between text-xs font-bold text-white cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Terminal className="w-3.5 h-3.5 text-[#c7ff55]" />
                        {t('studio.precisionEditTitle')}
                      </span>
                      {showPrecisionEdit ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>

                    <TrimBar
                      start={activeClip.start}
                      end={activeClip.end}
                      maxDuration={videoDuration}
                      cues={cues}
                      audioEnv={audioEnv}
                      heatmap={heatmap}
                      disabled={exporting}
                      onBeginEdit={onCheckpointHistory}
                      onCommit={(nextStart, nextEnd) => onSetClipRange(activeClip.id, nextStart, nextEnd)}
                    />

                    {showPrecisionEdit && (
                      <div className="space-y-2.5 pt-1">
                        <div className="flex flex-wrap gap-1">
                          {[
                            t('studio.quickChipExtend'),
                            t('studio.quickChipSpeed'),
                            t('studio.quickChipDeadAir'),
                            t('studio.quickChipHook'),
                          ].map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              disabled={runningAiEditCmd || exporting}
                              onClick={async () => {
                                setAiEditInput(chip);
                                const msg = await onRunAiEditCommand(chip, activeClip.id);
                                setAiEditNotice(msg);
                              }}
                              className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[10px] text-[#dce6f7] cursor-pointer disabled:opacity-45"
                            >
                              {chip}
                            </button>
                          ))}
                        </div>

                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!aiEditInput.trim() || runningAiEditCmd) return;
                            const msg = await onRunAiEditCommand(aiEditInput, activeClip.id);
                            setAiEditNotice(msg);
                            setAiEditInput('');
                          }}
                          className="flex gap-1.5"
                        >
                          <input
                            type="text"
                            disabled={runningAiEditCmd || exporting}
                            value={aiEditInput}
                            onChange={(e) => setAiEditInput(e.target.value)}
                            placeholder={t('studio.aiEditPlaceholder')}
                            className="flex-1 bg-[#0a1329] text-white border border-[#2a4173] rounded-lg px-2.5 py-1 text-xs"
                          />
                          <button
                            type="submit"
                            disabled={!aiEditInput.trim() || runningAiEditCmd || exporting}
                            className="px-2.5 py-1 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-40 text-[#070e20] text-xs font-bold cursor-pointer shrink-0"
                          >
                            {runningAiEditCmd ? t('studio.aiEditProcessing') : t('studio.aiEditRun')}
                          </button>
                        </form>
                        {aiEditNotice && <div className="text-[11px] text-[#c7ff55]">{aiEditNotice}</div>}

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono">
                          <div className="flex items-center gap-1">
                            <span className="text-[#93a7cc]">{t('studio.startColon')}</span>
                            <button
                              type="button"
                              disabled={exporting}
                              onClick={() => onNudgeClip(activeClip.id, 'start', -1)}
                              className="px-1.5 py-0.5 rounded bg-[#16264d] border border-[#2a4173] text-[#dce6f7] cursor-pointer"
                            >
                              -1s
                            </button>
                            <button
                              type="button"
                              disabled={exporting}
                              onClick={() => onNudgeClip(activeClip.id, 'start', 1)}
                              className="px-1.5 py-0.5 rounded bg-[#16264d] border border-[#2a4173] text-[#dce6f7] cursor-pointer"
                            >
                              +1s
                            </button>
                            <button
                              type="button"
                              disabled={exporting || !videoReady}
                              onClick={() => onSetClipRange(activeClip.id, currentTime, activeClip.end)}
                              title={t('studio.setStartPlayheadTip')}
                              className="px-1.5 py-0.5 rounded bg-[#16264d] border border-[#c7ff55]/45 text-[#c7ff55] cursor-pointer"
                            >
                              {t('studio.setFromPlayhead')}
                            </button>
                          </div>
                          <div className="flex items-center gap-1">
                            <span className="text-[#93a7cc]">{t('studio.endColon')}</span>
                            <button
                              type="button"
                              disabled={exporting}
                              onClick={() => onNudgeClip(activeClip.id, 'end', -1)}
                              className="px-1.5 py-0.5 rounded bg-[#16264d] border border-[#2a4173] text-[#dce6f7] cursor-pointer"
                            >
                              -1s
                            </button>
                            <button
                              type="button"
                              disabled={exporting}
                              onClick={() => onNudgeClip(activeClip.id, 'end', 1)}
                              className="px-1.5 py-0.5 rounded bg-[#16264d] border border-[#2a4173] text-[#dce6f7] cursor-pointer"
                            >
                              +1s
                            </button>
                            <button
                              type="button"
                              disabled={exporting || !videoReady}
                              onClick={() => onSetClipRange(activeClip.id, activeClip.start, currentTime)}
                              title={t('studio.setEndPlayheadTip')}
                              className="px-1.5 py-0.5 rounded bg-[#16264d] border border-[#ff6b00]/45 text-[#ff8224] cursor-pointer"
                            >
                              {t('studio.setFromPlayhead')}
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <label className="flex items-center justify-between gap-1 text-[#b8c7e3]">
                            <span>{t('studio.speedColon')}</span>
                            <select
                              aria-label={t('studio.speedAria')}
                              disabled={exporting}
                              value={activeClip.playbackRate || 1}
                              onChange={(e) =>
                                onUpdateClipControls(activeClip.id, { playbackRate: Number(e.target.value) })
                              }
                              className="bg-[#0a1329] text-white border border-[#2a4173] rounded px-1.5 py-1 font-mono"
                            >
                              {[0.75, 0.9, 1, 1.15, 1.25, 1.5].map((r) => (
                                <option key={r} value={r}>
                                  {r}x
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className="flex items-center gap-1">
                            <ShieldAlert className="w-3.5 h-3.5 text-[#ff8224] shrink-0" />
                            <input
                              type="text"
                              disabled={exporting}
                              value={mutedWordDraft}
                              onChange={(e) => {
                                setMutedWordDraft(e.target.value);
                                const parsedWords = e.target.value
                                  .split(/[,;]+/)
                                  .map((w) => w.trim())
                                  .filter(Boolean);
                                onUpdateClipControls(activeClip.id, { mutedWords: parsedWords });
                              }}
                              placeholder={t('studio.muteWordsPlaceholder')}
                              className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1 text-[11px]"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Framing & Export Resolution */}
                <div className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-3">
                  <h3 className="text-xs font-bold text-white">{t('studio.framingTitle')}</h3>

                  <div className="grid grid-cols-4 gap-1.5">
                    {EXPORT_RESOLUTIONS.map((resOpt) => {
                      const active = exportResolution === resOpt.id;
                      return (
                        <button
                          key={resOpt.id}
                          type="button"
                          disabled={exporting}
                          onClick={() => onChangeExportResolution(resOpt.id)}
                          className={`rounded-lg border px-1.5 py-1.5 text-center cursor-pointer ${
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

                  <div className="space-y-1.5">
                    {(
                      [
                        { id: 'fit', title: t('studio.framingFit'), desc: t('studio.framingFitDesc') },
                        { id: 'motion', title: t('studio.framingMotion'), desc: t('studio.framingMotionDesc') },
                        { id: 'dual_speaker', title: t('studio.frameDual'), desc: t('studio.frameDualLongDesc') },
                        { id: 'blur_bg', title: t('studio.frameBlur'), desc: t('studio.frameBlurLongDesc') },
                        { id: 'center_black', title: t('studio.frameBlack'), desc: t('studio.frameBlackLongDesc') },
                        { id: 'vertical_live', title: t('studio.frameVertical'), desc: t('studio.frameVerticalLongDesc') },
                        { id: 'manual', title: t('studio.framingManual'), desc: t('studio.framingManualDesc') },
                      ] as Array<{ id: FramingMode; title: string; desc: string }>
                    ).map((item) => (
                      <label
                        key={item.id}
                        className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${
                          framingMode === item.id
                            ? 'border-[#ff6b00]/70 bg-[#ff6b00]/10'
                            : 'border-[#1e3159] bg-[#0a1329]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="studioFraming"
                          checked={framingMode === item.id}
                          onChange={() => onChangeFramingMode(item.id)}
                          className="mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[11.5px] font-bold text-white">{item.title}</div>
                          <div className="text-[10.5px] text-[#93a7cc]">{item.desc}</div>
                          {item.id === 'manual' && framingMode === 'manual' && (
                            <div className="mt-1.5 flex items-center gap-2">
                              <input
                                type="range"
                                min={0}
                                max={100}
                                value={Math.round(manualPanX * 100)}
                                onChange={(e) => onChangeManualPanX(Number(e.target.value) / 100)}
                                className="flex-1 cursor-pointer"
                              />
                              <span className="font-mono text-[10.5px] text-[#c7ff55] w-9 text-right">
                                {Math.round(manualPanX * 100)}%
                              </span>
                            </div>
                          )}
                        </div>
                      </label>
                    ))}

                    <div
                      onClick={() => onChangeFramingMode('gaming_split')}
                      className={`p-2 rounded-lg border cursor-pointer space-y-2 ${
                        framingMode === 'gaming_split'
                          ? 'border-[#ff6b00]/70 bg-[#ff6b00]/10'
                          : 'border-[#1e3159] bg-[#0a1329]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-bold text-white inline-flex items-center gap-1">
                          <SplitSquareVertical className="w-3.5 h-3.5 text-[#c7ff55]" />
                          {t('studio.frameGaming')}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (framingMode !== 'gaming_split') onChangeFramingMode('gaming_split');
                            setGamingModalOpen(true);
                          }}
                          className="px-2 py-0.5 rounded bg-[#16264d] border border-[#c7ff55]/60 text-[10.5px] font-bold text-[#c7ff55] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Crop className="w-3 h-3" />
                          {t('studio.gamingCropBtn')}
                        </button>
                      </div>
                      {framingMode === 'gaming_split' && (
                        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <span className="text-[10.5px] text-[#93a7cc]">
                            {t('studio.gamingTopRatio', {
                              pct: Math.round((activeGamingCrop.splitRatio || 0.4) * 100),
                            })}
                          </span>
                          <input
                            type="range"
                            min={25}
                            max={55}
                            value={Math.round((activeGamingCrop.splitRatio || 0.4) * 100)}
                            onChange={(e) =>
                              onChangeGamingSplitConfig({
                                ...activeGamingCrop,
                                splitRatio: Number(e.target.value) / 100,
                              })
                            }
                            className="flex-1 cursor-pointer"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Peak Contrast Thumbnail */}
                <div className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white inline-flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-[#c7ff55]" />
                      {t('studio.peakThumbTitle')}
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-[10.5px] text-[#dce6f7] cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        disabled={exporting}
                        checked={autoPeakThumbnail}
                        onChange={(e) => onChangeAutoPeakThumbnail(e.target.checked)}
                      />
                      <span>{t('studio.peakAutoTag')}</span>
                    </label>
                  </div>

                  {activeClip && (
                    <div className="flex items-center gap-2.5">
                      {clipThumbnails[activeClip.id] ? (
                        <img
                          src={clipThumbnails[activeClip.id].dataUrl}
                          alt={activeClip.title}
                          className="h-14 w-20 object-cover rounded border border-[#2a4173] shrink-0"
                        />
                      ) : (
                        <div className="h-14 w-20 rounded border border-dashed border-[#2a4173] flex items-center justify-center text-[10px] text-[#8ca3cf] shrink-0">
                          <ImageIcon className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="text-[10.5px] font-mono tabular-nums text-[#b8c7e3]">
                          {clipThumbnails[activeClip.id]
                            ? `${t('studio.peakFrameAt', {
                                time: formatTimeDecimal(clipThumbnails[activeClip.id].peakSec),
                              })} · ${t('studio.peakContrastScore', {
                                score: Math.round(clipThumbnails[activeClip.id].contrastScore),
                              })}`
                            : t('studio.peakTargetHint', {
                                time: formatTimeDecimal(
                                  activeClip.peakSec !== undefined
                                    ? activeClip.peakSec
                                    : activeClip.start + (activeClip.end - activeClip.start) * 0.62
                                ),
                              })}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={!videoReady || exporting || capturingThumbnailId === activeClip.id}
                            onClick={() => onCaptureClipThumbnail(activeClip.id, activeClip.title)}
                            className="px-2 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[10.5px] font-semibold text-[#c7ff55] cursor-pointer disabled:opacity-45"
                          >
                            {capturingThumbnailId === activeClip.id
                              ? t('studio.peakScanning')
                              : clipThumbnails[activeClip.id]
                                ? t('studio.peakRescan')
                                : t('studio.peakPickBtn')}
                          </button>
                          {clipThumbnails[activeClip.id] && (
                            <a
                              href={clipThumbnails[activeClip.id].dataUrl}
                              download={clipThumbnails[activeClip.id].filename}
                              className="px-2 py-1 rounded bg-[#c7ff55] text-[#070e20] text-[10.5px] font-bold inline-flex items-center gap-1"
                            >
                              <Download className="w-3 h-3" />
                              {t('studio.peakSaveJpg')}
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Export Format, Progress & Downloads */}
                <div className="bg-[#070c17] border border-[#1e3159] rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#b8c7e3] font-semibold">{t('studio.exportFormatLabel')}</span>
                    <span className="font-mono text-[#93a7cc]">
                      {resolvedMime ? resolvedMime.split(';')[0] : t('studio.unsupported')}
                    </span>
                  </div>
                  <select
                    value={exportFormat}
                    disabled={exporting}
                    onChange={(e) => onChangeExportFormat(e.target.value as ExportFormat)}
                    className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs"
                  >
                    <option value="webm">{t('studio.formatWebm')}</option>
                    <option value="mp4">{t('studio.formatMp4')}</option>
                  </select>

                  {(exporting || exportProgressPct > 0) && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#dce6f7] truncate">{exportProgressLabel}</span>
                        <span className="font-mono tabular-nums font-bold text-[#c7ff55]">
                          {Math.round(exportProgressPct)}%
                        </span>
                      </div>
                      <div className="h-1.5 bg-[#1a2d59] rounded-sm overflow-hidden">
                        <div
                          className="h-full bg-[#ff6b00]"
                          style={{ width: `${Math.max(0, Math.min(100, exportProgressPct))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {statusMessage && <div className="text-[11px] text-[#93a7cc]">{statusMessage}</div>}

                  {latestDownloads.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-[#1e3159]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#dce6f7]">
                          {t('studio.readyDownloadCount', { count: latestDownloads.length })}
                        </span>
                        {latestExportRecords.length > 0 && (
                          <button
                            type="button"
                            disabled={zipExporting}
                            onClick={async () => {
                              if (zipExporting || !latestExportRecords.length) return;
                              setZipExporting(true);
                              try {
                                await downloadProjectZip(
                                  latestExportRecords,
                                  activeLabel || latestExportRecords[0]?.projectName || 'Paijo Clip'
                                );
                              } finally {
                                setZipExporting(false);
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-[#ff6b00] text-[#070e20] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Archive className="w-3 h-3" />
                            {zipExporting
                              ? t('studio.packingZip')
                              : t('studio.downloadAllZipCount', { count: latestExportRecords.length })}
                          </button>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        {latestDownloads.map((dl) => (
                          <div
                            key={dl.url}
                            className="flex items-center justify-between gap-2 bg-[#0a1329] border border-[#1e3159] rounded-lg p-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-semibold text-white truncate">
                                {dl.filename}
                              </div>
                              <div className="text-[10px] font-mono tabular-nums text-[#93a7cc]">
                                {dl.rangeText} · {dl.ext.toUpperCase()}
                                {dl.thumbnailContrastScore !== undefined
                                  ? ` · ${t('studio.peakBadge', {
                                      score: Math.round(dl.thumbnailContrastScore),
                                    })}`
                                  : ''}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {dl.thumbnailUrl && (
                                <a
                                  href={dl.thumbnailUrl}
                                  download={
                                    dl.thumbnailFilename ||
                                    `${dl.filename.replace(/\.[^.]+$/, '')}-peak.jpg`
                                  }
                                  className="px-2 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[#c7ff55] text-[10px] font-bold"
                                >
                                  .JPG
                                </a>
                              )}
                              {canNativeShareFiles() && (
                                <button
                                  type="button"
                                  disabled={sharingClipUrl === dl.url}
                                  onClick={async () => {
                                    setSharingClipUrl(dl.url);
                                    try {
                                      await shareBlobWithNativeSheet({
                                        url: dl.url,
                                        filename: dl.filename,
                                        title: dl.filename,
                                      });
                                    } finally {
                                      setSharingClipUrl(null);
                                    }
                                  }}
                                  title={t('studio.shareClipBtn')}
                                  aria-label={t('studio.shareClipBtn')}
                                  className="px-2 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#ff8224] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  <Share2 className="w-3 h-3" />
                                </button>
                              )}
                              <a
                                href={dl.url}
                                download={dl.filename}
                                className="px-2 py-1 rounded bg-[#c7ff55] text-[#070e20] text-[10px] font-bold inline-flex items-center gap-1"
                              >
                                <Download className="w-3 h-3" />
                                {dl.ext.toUpperCase()}
                              </a>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Desktop Binary Paths Settings */}
                <div className="bg-[#070c17] border border-[#1e3159] rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowBinarySettings((v) => !v)}
                    className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#0e1936] cursor-pointer"
                  >
                    <span className="text-xs font-bold text-white inline-flex items-center gap-1.5 truncate">
                      <Settings2 className="w-3.5 h-3.5 text-[#c7ff55] shrink-0" />
                      {t('studio.binaryCardTitle')}
                    </span>
                    {showBinarySettings ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                  {showBinarySettings && (
                    <div className="p-3 border-t border-[#1e3159] space-y-2.5 text-[11px]">
                      <p className="text-[#93a7cc]">
                        {isRunningDesktop
                          ? t('studio.binaryCardSubDesktop')
                          : t('studio.binaryCardSubWeb')}
                      </p>
                      {isRunningDesktop && binaryRuntime && (
                        <div className="flex flex-wrap gap-2 font-mono text-[10.5px]">
                          <span className="text-[#c7ff55]">
                            {t('studio.ffmpegColonStatus', {
                              status: binaryRuntime.binaries.ffmpeg.available
                                ? t('studio.statusReady')
                                : t('studio.notDetected'),
                            })}
                          </span>
                          <span className="text-[#93a7cc]">
                            {t('studio.whisperColonStatus', {
                              status: binaryRuntime.binaries.whisper.available
                                ? t('studio.statusReady')
                                : t('app.optionalTag'),
                            })}
                          </span>
                        </div>
                      )}
                      <div className="space-y-1.5">
                        <label className="block text-[#b8c7e3]">{t('studio.ffmpegPathLabel')}</label>
                        <input
                          type="text"
                          value={ffmpegPathInput}
                          onChange={(e) => setFfmpegPathInput(e.target.value)}
                          placeholder={t('studio.ffmpegExamplePh')}
                          className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1 font-mono text-[11px]"
                        />
                        <label className="block text-[#b8c7e3]">{t('studio.whisperPathLabel')}</label>
                        <input
                          type="text"
                          value={whisperPathInput}
                          onChange={(e) => setWhisperPathInput(e.target.value)}
                          placeholder={t('studio.whisperExamplePh')}
                          className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded px-2 py-1 font-mono text-[11px]"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={verifyingBinaries}
                          onClick={handleSaveBinaryPrefs}
                          className="px-2.5 py-1 rounded bg-[#ff6b00] text-[#070e20] font-bold cursor-pointer disabled:opacity-45"
                        >
                          {isRunningDesktop
                            ? t('studio.saveVerifyPathBtn')
                            : t('studio.savePrefPathBtn')}
                        </button>
                        <button
                          type="button"
                          disabled={verifyingBinaries}
                          onClick={handleResetBinaryPrefs}
                          className="px-2.5 py-1 rounded bg-[#16264d] border border-[#2a4173] text-[#dce6f7] font-semibold cursor-pointer disabled:opacity-45"
                        >
                          {t('studio.resetAutoDetectBtn')}
                        </button>
                      </div>
                      {binarySettingsNotice && (
                        <div className="text-[#c7ff55]">{binarySettingsNotice}</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* 3. BOTTOM DOCKED MULTI-TRACK TIMELINE */}
      {(() => {
        const clipBase = timelineSegments[0]?.srcStart ?? activeClip?.start ?? 0;
        const clipMaxEnd = activeClip
          ? Math.min(totalTimelineSec, Math.max(clipBase + 1, activeClip.end))
          : totalTimelineSec;
        const tStart = Math.min(
          Math.max(clipBase, clipMaxEnd - 0.5),
          clipBase + resolvedHookOverlay.startSec
        );
        const tEnd = Math.min(clipMaxEnd, Math.max(tStart + 0.5, tStart + resolvedHookOverlay.durationSec));
        const titleBlock: NleTitleBlock = {
          enabled: resolvedHookOverlay.enabled,
          text:
            (activeClip ? activeClip.title : resolvedHookOverlay.customTitle) ||
            resolvedHookOverlay.customTitle ||
            t('introTypo.samplePreviewTitle'),
          start: tStart,
          end: tEnd,
          minStart: clipBase,
          maxEnd: clipMaxEnd,
          accentColor: resolvedHookOverlay.accentColor,
        };
        return (
          <NleTimeline
            duration={totalTimelineSec}
            currentTime={currentTime}
            cues={cues}
            videoBlocks={timelineVideoBlocks}
            titleBlock={titleBlock}
            selectedBlockId={selectedBlockId}
            selectedCueIndex={selectedCueIndex}
            audioBars={timelineAudioBars}
            silences={timelineSilences}
            snapEnabled={snapEnabled}
            zoom={timelineZoom}
            titleTrackLabel={t('nle.trackTitle')}
            videoTrackLabel={t('nle.trackVideo')}
            audioTrackLabel={t('nle.trackDialogue')}
            canSplit={Boolean(clips.length > 0 && videoReady && !exporting)}
            canDelete={Boolean(
              (selectedCueIndex !== null ||
                (selectedBlockId?.startsWith('seg:') && (activeClip?.segments?.length || 0) > 1) ||
                (activeClip && clips.length > 1)) &&
                !exporting
            )}
            onSeek={(sec) => scheduleVideoSeek(sec)}
            onBeginTrim={onCheckpointHistory}
            onSelectBlock={(blockId, startSec, shouldSeek = false) => {
              setSelectedBlockId(blockId);
              setSelectedCueIndex(null);
              const isSeg = blockId.startsWith('seg:');
              const cid = isSeg ? blockId.split(':')[1] : blockId;
              const idx = clips.findIndex((c) => c.id === cid);
              if (idx >= 0) {
                setSelectedClipIdx(idx);
              }
              if (isSeg) {
                const segIdx = Number(blockId.split(':')[2]);
                if (!Number.isNaN(segIdx)) playSegIdxRef.current = segIdx;
              }
              if (shouldSeek) {
                scheduleVideoSeek(startSec);
              }
            }}
            onTrimBlock={(blockId, nextStart, nextEnd) => {
              if (blockId.startsWith('seg:')) {
                const [, cid, segIdxStr] = blockId.split(':');
                const segIdx = Number(segIdxStr);
                const target = clips.find((c) => c.id === cid);
                if (!target?.segments || Number.isNaN(segIdx)) return;
                const nextSegs = target.segments.map((s, i) =>
                  i === segIdx ? { ...s, s: nextStart, e: nextEnd } : s
                );
                onUpdateClipSegments(cid, nextSegs, { skipHistory: true });
              } else {
                onSetClipRange(blockId, nextStart, nextEnd);
              }
            }}
            onSelectCue={(cueIdx) => {
              setSelectedCueIndex(cueIdx);
            }}
            onUpdateCueText={(cueIdx, text) => {
              const next = cues.map((c, i) => (i === cueIdx ? { ...c, text } : c));
              onUpdateCues(next);
            }}
            onTrimCue={(cueIdx, nextStart, nextEnd) => {
              const next = cues.map((c, i) =>
                i === cueIdx ? { ...c, start: nextStart, end: nextEnd } : c
              );
              onUpdateCues(next);
            }}
            onChangeTitleWindow={(nextGlobalStart, nextGlobalEnd) => {
              const relStart = Math.max(0, Math.round((nextGlobalStart - clipBase) * 10) / 10);
              const dur = Math.max(0.5, Math.round((nextGlobalEnd - nextGlobalStart) * 10) / 10);
              onChangeHookOverlay({ startSec: relStart, durationSec: dur });
            }}
            onToggleTitleEnabled={(enabled) => {
              onChangeHookOverlay({ enabled });
            }}
            onSelectTitleTrack={() => {
              handleRailClick('typography');
            }}
        onSplitAtPlayhead={() => {
          if (activeClip) {
            onSplitClipAtPlayhead(activeClip.id, currentTime);
          }
        }}
        onDeleteSelected={() => {
          if (selectedCueIndex !== null) {
            onCheckpointHistory();
            onUpdateCues(cues.filter((_, i) => i !== selectedCueIndex));
            setSelectedCueIndex(null);
            return;
          }
          if (selectedBlockId?.startsWith('seg:')) {
            const [, cid, segIdxStr] = selectedBlockId.split(':');
            const segIdx = Number(segIdxStr);
            const target = clips.find((c) => c.id === cid);
            if (target?.segments && target.segments.length > 1) {
              onUpdateClipSegments(
                cid,
                target.segments.filter((_, i) => i !== segIdx)
              );
              setSelectedBlockId(null);
              return;
            }
            if (target) {
              onDeleteClip(target.id);
              setSelectedBlockId(null);
              return;
            }
          }
          if (activeClip) {
            onDeleteClip(activeClip.id);
            setSelectedBlockId(null);
          }
        }}
        onRemoveSilences={activeClip && audioEnv ? () => onRemoveDeadAir(activeClip.id) : undefined}
            onToggleSnap={() => setSnapEnabled((s) => !s)}
            onChangeZoom={(z) => setTimelineZoom(z)}
          />
        );
      })()}

      <GamingCropEditorModal
        open={gamingModalOpen}
        videoEl={videoElRef.current}
        value={activeGamingCrop}
        clipTitle={activeClip?.title}
        clipCount={clips.length}
        onClose={() => setGamingModalOpen(false)}
        onApplyCurrent={(next) => {
          onChangeGamingSplitConfig(next);
          if (activeClip) onApplyGamingCropCurrentClip(activeClip.id, next);
        }}
        onApplyAllClips={(next) => {
          onChangeGamingSplitConfig(next);
          onApplyGamingCropAllClips(next);
        }}
      />

      {(() => {
        const compTarget = clips.find((c) => c.id === compModalClipId);
        if (!compTarget || !compTarget.segments) return null;
        return (
          <CompilationSegmentsModal
            open={Boolean(compTarget)}
            clipTitle={compTarget.title}
            segments={compTarget.segments}
            videoDuration={videoDuration}
            currentPlayheadSec={currentTime}
            onClose={() => setCompModalClipId(null)}
            onSave={(nextSegs) => onUpdateClipSegments(compTarget.id, nextSegs)}
          />
        );
      })()}
    </div>
  );
}
