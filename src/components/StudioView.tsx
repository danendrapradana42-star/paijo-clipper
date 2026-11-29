import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  AudioWaveform,
  Check,
  ChevronDown,
  ChevronUp,
  Crop,
  Download,
  Flame,
  Layers,
  Languages,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Scissors,
  Settings2,
  ShieldAlert,
  SplitSquareVertical,
  Square,
  Stamp,
  Subtitles,
  Terminal,
  Type,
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
  WatermarkPosition,
  WatermarkSettings,
  YoutubePreviewInfo,
} from '../types/clipper';
import { useTranslation } from '../i18n/LanguageContext';
import { APP_LANGUAGES } from '../i18n/translations';
import {
  AI_ASPECT_RATIOS,
  EXPORT_RESOLUTIONS,
  getAiAspectRatioSpec,
  getExportDimensions,
} from '../utils/aiPipeline';
import {
  createMotionState,
  drawIdleCanvas,
  drawVideoFrame,
  updateMotionFocus,
} from '../utils/canvasRenderer';
import {
  mapVirtualToSourceTime,
  resolveClipTimelineSegments,
  totalTimelineDuration,
} from '../utils/clipTimeline';
import { ensureFontLoaded } from '../utils/fontCatalog';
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
  onUpdateClipSegments: (id: string, segments: ClipSegment[]) => void;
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
  latestDownloads: Array<{ url: string; filename: string; rangeText: string; ext: string }>;
  latestExportRecords: ExportedClipRecord[];
  audioEnv: AudioEnvelopeData | null;
  onChangeSourceHome: () => void;
}

export function StudioView(props: StudioViewProps) {
  const { t } = useTranslation();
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
    latestDownloads,
    latestExportRecords,
    audioEnv,
    onChangeSourceHome,
  } = props;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const srtInputRef = useRef<HTMLInputElement>(null);
  const watermarkImgInputRef = useRef<HTMLInputElement>(null);
  const motionRef = useRef(createMotionState());

  const [selectedClipIdx, setSelectedClipIdx] = useState(0);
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
  const [showPrecisionEdit, setShowPrecisionEdit] = useState(false);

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
  const transcriptDebounceRef = useRef<number>(0);

  useEffect(() => {
    setDraftTranscript(transcriptEditorText);
  }, [transcriptEditorText]);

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
      setBinarySettingsNotice(
        'Path binary tersimpan di preferensi browser (aktif saat dijalankan di aplikasi Desktop).'
      );
      return;
    }

    setVerifyingBinaries(true);
    setBinarySettingsNotice('Memverifikasi path FFmpeg & Whisper di sistem lokal…');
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
        `Preferensi tersimpan · FFmpeg: ${
          ffOk ? report.binaries.ffmpeg.command || 'Siap' : 'Tidak ditemukan'
        } · Whisper: ${
          whOk ? report.binaries.whisper.command || 'Siap' : 'Tidak ditemukan'
        }`
      );
    } catch (err) {
      setBinarySettingsNotice(
        `Path tersimpan, gagal verifikasi: ${err instanceof Error ? err.message : String(err)}`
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
      setBinarySettingsNotice('Path manual dihapus dari preferensi lokal.');
      return;
    }
    setVerifyingBinaries(true);
    setBinarySettingsNotice('Menjalankan deteksi otomatis FFmpeg & Whisper…');
    try {
      const report = await detectLocalAiRuntime({ forceRefresh: true, ffmpegPath: '', whisperPath: '' });
      setBinaryRuntime(report);
      setBinarySettingsNotice('Deteksi otomatis selesai dan preferensi manual dikosongkan.');
    } catch (err) {
      setBinarySettingsNotice(
        `Gagal deteksi otomatis: ${err instanceof Error ? err.message : String(err)}`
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

  const scheduleVideoSeek = (targetTime: number) => {
    const vid = videoElRef.current;
    if (!vid || !videoReady || exporting) return;
    const maxDur = videoDuration || vid.duration || 0;
    const clamped = Math.max(0, maxDur > 0 ? Math.min(maxDur, targetTime) : targetTime);
    pendingSeekTimeRef.current = clamped;
    setCurrentTime(clamped);
    if (seekRafRef.current) return;
    seekRafRef.current = requestAnimationFrame(() => {
      seekRafRef.current = 0;
      const nextTime = pendingSeekTimeRef.current;
      pendingSeekTimeRef.current = null;
      const v = videoElRef.current;
      if (v && nextTime !== null && v.readyState >= 1) {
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

  const activeClip = clips[selectedClipIdx] || clips[0] || null;
  const activeGamingCrop = activeClip?.gamingCrop || gamingSplitConfig;
  const timelineSegments = useMemo(
    () => resolveClipTimelineSegments(activeClip, videoDuration > 0 ? videoDuration : undefined),
    [activeClip, videoDuration]
  );
  const virtualDuration = useMemo(() => totalTimelineDuration(timelineSegments), [timelineSegments]);

  useEffect(() => {
    if (selectedClipIdx >= clips.length && clips.length > 0) {
      setSelectedClipIdx(0);
    }
  }, [clips.length, selectedClipIdx]);

  useEffect(() => {
    playSegIdxRef.current = 0;
    setVirtualPlayTime(0);
  }, [activeClip?.id, activeClip?.hookTeaserEnabled, activeClip?.peakSec, timelineSegments.length]);

  // Jump preview when switching clip
  const selectClipForPreview = (idx: number) => {
    setSelectedClipIdx(idx);
    const clip = clips[idx];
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

  // Preload Google Font for crisp canvas text
  useEffect(() => {
    const primaryFont = captionSettings.fontFamily.split(',')[0].replace(/['"]/g, '').trim();
    if (document.fonts && typeof document.fonts.load === 'function' && primaryFont) {
      document.fonts.load(`800 ${captionSettings.fontSize}px "${primaryFont}"`).catch(() => {});
    }
  }, [captionSettings.fontFamily, captionSettings.fontSize]);

  const canvasCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const [fontLoadedTick, setFontLoadedTick] = useState(0);

  // Main live preview render loop (supports virtual multi-segment teaser/compilation playback)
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
            const curSeg = timelineSegments[playSegIdxRef.current] || timelineSegments[0] || null;
            const computedVirtualTime = curSeg
              ? curSeg.outStart + Math.max(0, Math.min(curSeg.srcEnd - curSeg.srcStart, vidTime - curSeg.srcStart))
              : Math.max(0, vidTime - (activeClip?.start || 0));

            const drawKey = `v:${vidTime.toFixed(3)}|${computedVirtualTime.toFixed(2)}|${fontLoadedTick}|${studioAspectRatio}|${framingMode}|${manualPanX}|${exporting}|${JSON.stringify(activeGamingCrop)}|${hookOverlay.enabled}:${hookOverlay.durationSec}:${hookOverlay.style}|${watermark.enabled}:${watermark.mode}:${watermark.text}:${watermark.position}:${watermark.opacity}:${activeClip?.title || ''}:${(activeClip?.mutedWords || []).join(',')}`;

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
                clipTitle: activeClip?.title || activeLabel,
                clipVirtualTime: computedVirtualTime,
                watermark,
                mutedWords: activeClip?.mutedWords,
              });
            }

            if (
              (!isActivePlay && Math.abs(vidTime - lastUiTime) > 0.01) ||
              (isActivePlay && now - lastUiSyncAt >= 120)
            ) {
              lastUiSyncAt = now;
              lastUiTime = vidTime;
              setCurrentTime(vidTime);
              setVirtualPlayTime(computedVirtualTime);
            }

            if (!exporting && activeClip && curSeg && !vid.paused && !segTransitioningRef.current && vidTime >= curSeg.srcEnd - 0.03) {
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
            const idleKey = `idle:${studioAspectRatio}:${ytPreview?.id || ''}:${ytPreview?.state || ''}:${ytPreview?.title || ''}`;
            if (idleKey !== lastDrawnKey) {
              lastDrawnKey = idleKey;
              drawIdleCanvas(cvs, ctx, ytPreview, studioAspectRatio);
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
    watermark,
    timelineSegments,
    exporting,
    fontLoadedTick,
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

  // Keyboard shortcuts for comfortable editing (Space play/pause, Left/Right seek 2s)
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
          syncPreviewAudio(vid, previewVolume, previewMuted).catch(() => {});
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
    syncPreviewAudio(vid, previewVolume, previewMuted).catch(() => {});
  }, [videoElRef, videoReady, exporting, previewVolume, previewMuted]);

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

  const handleTogglePlay = async () => {
    const vid = videoElRef.current;
    if (!vid || !videoReady || exporting) return;
    if (!vid.paused) {
      vid.pause();
      setIsPlaying(false);
      return;
    }
    const curSeg = timelineSegments[playSegIdxRef.current] || timelineSegments[0];
    if (curSeg && (vid.currentTime < curSeg.srcStart || vid.currentTime >= curSeg.srcEnd - 0.05)) {
      playSegIdxRef.current = 0;
      vid.currentTime = timelineSegments[0]?.srcStart ?? activeClip?.start ?? 0;
      setVirtualPlayTime(0);
    }
    try {
      await syncPreviewAudio(vid, previewVolume, previewMuted);
      await vid.play();
      setIsPlaying(true);
    } catch {}
  };

  const handleScrub = (ratio: number) => {
    const vid = videoElRef.current;
    if (!vid || !videoReady || exporting) return;
    if (timelineSegments.length > 0 && virtualDuration > 0) {
      const targetVirtual = Math.max(0, Math.min(virtualDuration, ratio * virtualDuration));
      const mapped = mapVirtualToSourceTime(timelineSegments, targetVirtual);
      if (mapped) {
        playSegIdxRef.current = mapped.segIndex;
        setVirtualPlayTime(targetVirtual);
        scheduleVideoSeek(mapped.sourceTime);
        return;
      }
    }
    const minT = activeClip ? activeClip.start : 0;
    const maxT = activeClip ? activeClip.end : videoDuration;
    const target = minT + ratio * Math.max(0.1, maxT - minT);
    scheduleVideoSeek(target);
  };

  const handleStep = (delta: number) => {
    const vid = videoElRef.current;
    if (!vid || !videoReady || exporting) return;
    const base = pendingSeekTimeRef.current ?? vid.currentTime;
    scheduleVideoSeek(base + delta);
  };

  const clipStart = activeClip ? activeClip.start : 0;
  const clipEnd = activeClip ? activeClip.end : Math.max(1, videoDuration);
  const clipSpan = Math.max(0.1, virtualDuration > 0 ? virtualDuration : clipEnd - clipStart);
  const seekRatio =
    virtualDuration > 0
      ? Math.max(0, Math.min(1, virtualPlayTime / clipSpan))
      : Math.max(0, Math.min(1, (currentTime - clipStart) / clipSpan));
  const selectedCount = clips.filter((c) => c.selected).length;
  const resolvedMime = supportedExportMime(exportFormat);

  const studioSpec = getAiAspectRatioSpec(studioAspectRatio);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[316px_minmax(0,1fr)] gap-6 items-start">
      {/* Left Sticky Live Preview */}
      <aside className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-4 flex flex-col items-center gap-3 lg:sticky lg:top-20">
        <div
          className="w-full text-center text-xs font-semibold truncate pb-2 border-b border-[#1e3159] text-[#c7ff55]"
          title={activeLabel || t('studio.noVideo')}
        >
          {activeLabel || t('studio.noVideo')}
        </div>

        <div
          className={`relative w-full ${
            studioAspectRatio === '9:16'
              ? 'max-w-[264px]'
              : studioAspectRatio === '4:5'
                ? 'max-w-[276px]'
                : 'max-w-full'
          }`}
        >
          <canvas
            ref={canvasRef}
            width={studioSpec.width}
            height={studioSpec.height}
            style={{ aspectRatio: studioSpec.cssAspect }}
            className="w-full bg-[#070e20] border border-[#2a4173] rounded-xl shadow-xl block"
          />

          {aiTranscribing && (
            <div className="absolute inset-0 rounded-xl bg-[#070e20]/88 backdrop-blur-sm border border-[#ff6b00]/50 p-4 flex flex-col items-center justify-center text-center gap-3">
              <div className="text-[11px] font-bold tracking-wide text-[#ff6b00]">
                {t('studio.aiTranscribingBadge')}
              </div>
              <div className="font-mono tabular-nums text-3xl font-extrabold text-white">
                {transcribeEstimatedSec > transcribeElapsedSec
                  ? formatClock(transcribeEstimatedSec - transcribeElapsedSec)
                  : '±0:02'}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-[#93a7cc]">
                {transcribeEstimatedSec > transcribeElapsedSec
                  ? t('studio.estRemaining', { elapsed: formatClock(transcribeElapsedSec) })
                  : t('studio.finishing', { elapsed: formatClock(transcribeElapsedSec) })}
              </div>
              <div className="w-full max-w-[190px] space-y-1.5">
                <div className="h-1.5 bg-[#1a2d59] rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-[#ff6b00] transition-all duration-300"
                    style={{ width: `${Math.max(6, Math.min(98, Math.round(transcribeProgressPct)))}%` }}
                  />
                </div>
                <div className="text-[11px] text-[#dce6f7] leading-snug">
                  {transcribeStageLabel}
                </div>
              </div>
              <button
                type="button"
                onClick={onCancelAiTranscribe}
                className="mt-1 px-3.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-red-950/60 border border-[#2a4173] hover:border-red-500/60 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
                {t('studio.cancel')}
              </button>
            </div>
          )}
        </div>

        <div className="w-full space-y-2.5">
          <select
            aria-label={t('studio.noClipsOption')}
            disabled={!clips.length || exporting}
            value={activeClip ? String(selectedClipIdx) : ''}
            onChange={(e) => selectClipForPreview(Number(e.target.value))}
            className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224] disabled:opacity-45"
          >
            {clips.length === 0 ? (
              <option value="">{t('studio.noClipsOption')}</option>
            ) : (
              clips.map((c, idx) => (
                <option key={c.id} value={idx}>
                  {t('studio.clipOption', {
                    idx: idx + 1,
                    start: formatClock(c.start),
                    end: formatClock(c.end),
                  })}
                </option>
              ))
            )}
          </select>

          <div className="grid grid-cols-[1fr_auto_auto] gap-1.5">
            <button
              type="button"
              disabled={!videoReady || exporting}
              onClick={handleTogglePlay}
              className="min-h-[44px] sm:min-h-[36px] py-2 px-3 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? t('studio.pause') : t('studio.play')}
            </button>
            <button
              type="button"
              disabled={!videoReady || exporting}
              onClick={() => handleStep(-2)}
              title={t('studio.stepBack')}
              className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 px-2.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-mono text-[#dce6f7] disabled:opacity-40 cursor-pointer"
            >
              -2s
            </button>
            <button
              type="button"
              disabled={!videoReady || exporting}
              onClick={() => handleStep(2)}
              title={t('studio.stepForward')}
              className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 px-2.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-mono text-[#dce6f7] disabled:opacity-40 cursor-pointer"
            >
              +2s
            </button>
          </div>

          {/* Preview Sound Volume & Mute */}
          <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-[#0c1733] border border-[#1e3159]">
            <button
              type="button"
              disabled={!videoReady || exporting}
              onClick={() => setPreviewMuted((m) => !m)}
              title={previewMuted ? t('studio.unmutePreview') : t('studio.mutePreview')}
              aria-label={previewMuted ? t('studio.unmutePreview') : t('studio.mutePreview')}
              className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1.5 sm:p-1 inline-flex items-center justify-center text-[#dce6f7] hover:text-white disabled:opacity-40 cursor-pointer"
            >
              {previewMuted || previewVolume === 0 ? (
                <VolumeX className="w-3.5 h-3.5 text-[#f87171]" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-[#c7ff55]" />
              )}
            </button>
            <input
              type="range"
              aria-label={t('studio.mutePreview')}
              min={0}
              max={100}
              disabled={!videoReady || exporting}
              value={previewMuted ? 0 : Math.round(previewVolume * 100)}
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                setPreviewVolume(v);
                if (v > 0 && previewMuted) setPreviewMuted(false);
              }}
              className="flex-1 cursor-pointer disabled:opacity-40"
            />
            <span className="font-mono tabular-nums text-[10.5px] text-[#93a7cc] w-8 text-right">
              {previewMuted ? '0%' : `${Math.round(previewVolume * 100)}%`}
            </span>
          </div>

          <input
            type="range"
            aria-label="Timeline"
            min={0}
            max={1000}
            disabled={!videoReady || exporting}
            value={Math.round(seekRatio * 1000)}
            onChange={(e) => handleScrub(Number(e.target.value) / 1000)}
            className="w-full cursor-pointer disabled:opacity-40"
          />

          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#93a7cc]">
            <span>
              {videoReady
                ? timelineSegments.length > 1
                  ? `${formatTimeDecimal(virtualPlayTime)} (${formatClock(currentTime)})`
                  : formatTimeDecimal(currentTime)
                : '0:00.0'}
            </span>
            <span>
              {activeClip
                ? timelineSegments.length > 1
                  ? `${formatClock(virtualDuration)} · ${timelineSegments.length} bag`
                  : `${formatClock(activeClip.start)} – ${formatClock(activeClip.end)}`
                : '9:16 · 720×1280'}
            </span>
          </div>

          {/* Quick Set In / Out from Playhead */}
          {activeClip && videoReady && (
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                disabled={exporting}
                onClick={() => onSetClipRange(activeClip.id, currentTime, activeClip.end)}
                className="py-1.5 px-2 rounded-md bg-[#0c1733] hover:bg-[#16264d] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] disabled:opacity-40 cursor-pointer"
              >
                {t('studio.setClipStart')}
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => onSetClipRange(activeClip.id, activeClip.start, currentTime)}
                className="py-1.5 px-2 rounded-md bg-[#0c1733] hover:bg-[#16264d] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] disabled:opacity-40 cursor-pointer"
              >
                {t('studio.setClipEnd')}
              </button>
            </div>
          )}

          {/* Decoded Audio Waveform Overview */}
          {audioEnv && audioEnv.peaks.length > 0 && videoDuration > 0 && (
            <div className="pt-1 space-y-1">
              <div className="h-8 bg-[#070e20] border border-[#1e3159] rounded-md px-1 flex items-center gap-[1px] overflow-hidden relative">
                {audioEnv.peaks.map((pk, idx) => {
                  const barTime = (idx / audioEnv.peaks.length) * videoDuration;
                  const insideClip = activeClip && barTime >= activeClip.start && barTime <= activeClip.end;
                  return (
                    <span
                      key={idx}
                      className={`flex-1 rounded-full ${insideClip ? 'bg-[#ff6b00]' : 'bg-[#2a4173]'}`}
                      style={{ height: `${Math.round(pk * 88)}%` }}
                    />
                  );
                })}
              </div>
              <div className="text-[10.5px] font-mono tabular-nums text-[#8ca3cf] text-center">
                {videoDims.w}×{videoDims.h} · {formatClock(videoDuration)} · {t('studio.spaceShortcut')}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Right Inspector Panels */}
      <div className="space-y-4 min-w-0">
        {/* 3-Tab Studio Navigation */}
        <div
          role="tablist"
          aria-label="Studio Settings"
          className="grid grid-cols-3 gap-1 p-1 bg-[#101d3d] border border-[#1e3159] rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'clips'}
            onClick={() => onChangeTab('clips')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold truncate cursor-pointer transition-colors ${
              activeTab === 'clips'
                ? 'bg-[#16264d] text-white border border-[#2a4173]'
                : 'text-[#93a7cc] hover:text-white'
            }`}
          >
            {t('studio.tabClips')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'style'}
            onClick={() => onChangeTab('style')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold truncate cursor-pointer transition-colors ${
              activeTab === 'style'
                ? 'bg-[#16264d] text-white border border-[#2a4173]'
                : 'text-[#93a7cc] hover:text-white'
            }`}
          >
            {t('studio.tabStyle')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'export'}
            onClick={() => onChangeTab('export')}
            className={`py-2 px-3 rounded-lg text-xs font-semibold truncate cursor-pointer transition-colors ${
              activeTab === 'export'
                ? 'bg-[#16264d] text-white border border-[#2a4173]'
                : 'text-[#93a7cc] hover:text-white'
            }`}
          >
            {t('studio.tabExport')}
          </button>
        </div>

        {/* TAB 1: SUBTITLE & CLIPS */}
        {activeTab === 'clips' && (
          <div className="space-y-4">
            <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">{t('studio.sourceTitle')}</h2>
                  <p className="text-xs text-[#93a7cc] mt-0.5">
                    {t('studio.sourceDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onChangeSourceHome}
                  className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#e4ecfa] cursor-pointer"
                >
                  {t('studio.changeVideo')}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1 p-1 bg-[#0c1733] border border-[#1e3159] rounded-lg">
                <button
                  type="button"
                  onClick={() => onChangeSubtitleMode('auto')}
                  className={`py-2 px-2.5 rounded-md text-xs font-semibold truncate cursor-pointer transition-colors ${
                    subtitleMode === 'auto'
                      ? 'bg-[#16264d] text-white border border-[#2a4173]'
                      : 'text-[#93a7cc] hover:text-white'
                  }`}
                >
                  {t('studio.modeAuto')}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSubtitleMode('external')}
                  className={`py-2 px-2.5 rounded-md text-xs font-semibold truncate cursor-pointer transition-colors ${
                    subtitleMode === 'external'
                      ? 'bg-[#16264d] text-white border border-[#2a4173]'
                      : 'text-[#93a7cc] hover:text-white'
                  }`}
                >
                  {t('studio.modeExternal')}
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSubtitleMode('none')}
                  className={`py-2 px-2.5 rounded-md text-xs font-semibold truncate cursor-pointer transition-colors ${
                    subtitleMode === 'none'
                      ? 'bg-[#16264d] text-[#c7ff55] border border-[#2a4173]'
                      : 'text-[#93a7cc] hover:text-white'
                  }`}
                >
                  {t('studio.modeNone')}
                </button>
              </div>

              {subtitleMode !== 'none' && (
                <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[#e4ecfa] flex items-center gap-1.5">
                        <Subtitles className="w-3.5 h-3.5 text-[#c7ff55]" />
                        {t('studio.extSubTitle')}
                      </div>
                      <div className="text-[11.5px] font-mono text-[#93a7cc] truncate mt-0.5">
                        {importedSubName
                          ? t('studio.cuesActiveNamed', { name: importedSubName, count: cues.length })
                          : cues.length > 0
                            ? t('studio.cuesActiveCount', { count: cues.length })
                            : t('studio.noCuesYet')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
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
                        className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {t('home.pickSrt')}
                      </button>
                      {importedSubName && (
                        <button
                          type="button"
                          onClick={onResetSubtitleFile}
                          className="px-2.5 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs text-[#dce6f7] cursor-pointer"
                        >
                          {t('studio.reset')}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Opt-in AI Speech-to-Text Section */}
                  {subtitleMode === 'auto' && (
                    <div className="pt-3 border-t border-[#1e3159] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                          <AudioWaveform className="w-3.5 h-3.5 text-[#ff6b00]" />
                          {t('studio.aiSttTitle')}
                        </div>
                        <select
                          aria-label={t('studio.aiSttTitle')}
                          value={aiTranscribeLang}
                          onChange={(e) => onChangeAiTranscribeLang(e.target.value)}
                          className="bg-[#101d3d] text-[#e4ecfa] border border-[#2a4173] rounded-md px-2.5 py-1 text-xs"
                        >
                          {APP_LANGUAGES.map((lang) => (
                            <option key={lang.code} value={lang.code}>
                              {lang.nativeName}
                            </option>
                          ))}
                          <option value="auto">{t('studio.langAuto')}</option>
                        </select>
                      </div>
                      <label className="flex items-start gap-2 text-xs text-[#b8c7e3] cursor-pointer select-none">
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
                        title="API AI Transkripsi & Sorotan"
                        subtitle="Mendukung Gemini, OpenAI (Whisper), Groq (Whisper), atau Custom API."
                      />
                      {transcribeError && !aiTranscribing && (
                        <div className="p-2.5 rounded-lg bg-red-950/35 border border-red-500/45 text-xs text-red-200 flex flex-wrap items-center justify-between gap-2">
                          <span className="flex-1 min-w-[180px]">{transcribeError}</span>
                          <button
                            type="button"
                            disabled={!videoReady || !aiTranscribeConsent || exporting}
                            onClick={onRunAiTranscribe}
                            className="px-2.5 py-1 rounded-md bg-red-500/20 hover:bg-red-500/35 border border-red-400/40 text-xs font-bold text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            {t('studio.retry')}
                          </button>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {aiTranscribing ? (
                          <>
                            <div className="flex-1 py-2 px-3 rounded-lg bg-[#16264d] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] flex items-center justify-between gap-2">
                              <span className="truncate">{transcribeStageLabel}</span>
                              <span className="font-mono tabular-nums text-[#c7ff55] shrink-0">
                                {transcribeEstimatedSec > transcribeElapsedSec
                                  ? t('studio.remainingShort', {
                                      time: formatClock(transcribeEstimatedSec - transcribeElapsedSec),
                                    })
                                  : formatClock(transcribeElapsedSec)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={onCancelAiTranscribe}
                              className="py-2 px-3.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                              {t('studio.cancel')}
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={!videoReady || !aiTranscribeConsent || exporting}
                              onClick={onRunAiTranscribe}
                              className="flex-1 py-2 px-4 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-40 text-[#070e20] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                            >
                              {cues.length > 0 ? (
                                <>
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  {t('studio.regenerateSub')}
                                </>
                              ) : (
                                <>
                                  <AudioWaveform className="w-3.5 h-3.5" />
                                  {t('studio.generateSub')}
                                </>
                              )}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Clip Parameters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11.5px] text-[#b8c7e3] font-medium mb-1">
                    {t('studio.clipTargetDur')}
                  </label>
                  <select
                    value={clipLengthRange}
                    onChange={(e) => onChangeClipLengthRange(e.target.value)}
                    className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-2 text-xs"
                  >
                    <option value="30-60">30–60 {t('studio.secSuffix')}</option>
                    <option value="60-90">60–90 {t('studio.secSuffix')}</option>
                    <option value="90-150">90–150 {t('studio.secSuffix')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11.5px] text-[#b8c7e3] font-medium mb-1">
                    {t('studio.clipMaxCount')}
                  </label>
                  <select
                    value={clipLimit}
                    onChange={(e) => onChangeClipLimit(Number(e.target.value))}
                    className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-2 text-xs"
                  >
                    {[3, 5, 8, 10, 12, 15, 20].map((n) => (
                      <option key={n} value={n}>
                        {t('session.clipsCount', { count: n })}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end gap-1.5">
                  <button
                    type="button"
                    disabled={!videoReady || exporting}
                    onClick={onReanalyzeClips}
                    className="flex-1 py-2 px-3 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    <Scissors className="w-3.5 h-3.5 text-[#c7ff55]" />
                    {t('studio.reanalyze')}
                  </button>
                  <button
                    type="button"
                    disabled={!videoReady || cues.length < 3 || exporting || aiFindingHighlights}
                    onClick={onFindAiHighlights}
                    title={cues.length < 3 ? t('studio.aiHighlightsNeedSub') : t('studio.aiHighlightsTip')}
                    className="flex-1 py-2 px-3 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#c7ff55] inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    <AudioWaveform className="w-3.5 h-3.5 text-[#ff6b00]" />
                    {aiFindingHighlights ? t('studio.analyzing') : t('studio.aiHighlights')}
                  </button>
                </div>
              </div>

              {/* Collapsible Focus Prompt + Output Language + Compilation Mode Controls */}
              <div className="pt-2 border-t border-[#1e3159] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowFocusTools((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#dce6f7] hover:text-white cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5 text-[#c7ff55]" />
                    <span>Fokus Momen AI &amp; Kompilasi</span>
                    {(focusPrompt.trim() || compilationMode || highlightOutputLang !== 'auto') && (
                      <span className="text-[10.5px] font-mono text-[#ff8224]">· Aktif</span>
                    )}
                    {showFocusTools ? (
                      <ChevronUp className="w-3.5 h-3.5 text-[#93a7cc]" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-[#93a7cc]" />
                    )}
                  </button>
                  {heatmap.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[#ff8224]">
                      <Flame className="w-3 h-3" />
                      Heatmap YouTube aktif
                    </span>
                  )}
                </div>

                {showFocusTools && (
                  <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="ai-focus-prompt" className="text-[11.5px] font-semibold text-[#dce6f7]">
                        Fokus Topik / Rentang Waktu Spesifik (Opsional)
                      </label>
                      <select
                        aria-label="Bahasa Judul AI"
                        value={highlightOutputLang}
                        onChange={(e) => onChangeHighlightOutputLang(e.target.value)}
                        className="bg-[#070e20] text-[#dce6f7] border border-[#2a4173] rounded-md px-2 py-1 text-[11px]"
                      >
                        <option value="auto">Bahasa Judul: Otomatis</option>
                        <option value="Indonesian">Indonesia</option>
                        <option value="English">English</option>
                        <option value="Japanese">日本語</option>
                        <option value="Korean">한국어</option>
                        <option value="Spanish">Español</option>
                      </select>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                      <input
                        id="ai-focus-prompt"
                        type="text"
                        value={focusPrompt}
                        onChange={(e) => onChangeFocusPrompt(e.target.value)}
                        placeholder="Contoh: momen lucu, tips trading, atau jam 02:00-02:50..."
                        className="flex-1 bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
                      />
                      <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#101d3d] border border-[#2a4173] text-xs font-semibold text-[#e4ecfa] cursor-pointer select-none shrink-0">
                        <input
                          type="checkbox"
                          checked={compilationMode}
                          onChange={(e) => onChangeCompilationMode(e.target.checked)}
                        />
                        <Layers className="w-3.5 h-3.5 text-[#c7ff55]" />
                        <span>Kompilasi (1 Klip)</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Inline Subtitle Text Editor & Multilingual Translator */}
              {cues.length > 0 && subtitleMode !== 'none' && (
                <div className="pt-2 border-t border-[#1e3159] space-y-2.5">
                  <div className="flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() => setShowTranscriptEditor((v) => !v)}
                      className="text-xs font-bold text-[#c7ff55] hover:underline cursor-pointer"
                    >
                      {showTranscriptEditor
                        ? t('studio.hideTranscriptEditor')
                        : t('studio.showTranscriptEditor', { count: cues.length })}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowTranslator((v) => !v)}
                      className="text-xs font-bold text-[#ff8224] hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Languages className="w-3.5 h-3.5" />
                      {showTranslator ? 'Tutup Penerjemah Subtitle' : 'Terjemahkan Subtitle + Glosarium'}
                    </button>
                  </div>

                  {showTranslator && (
                    <div className="bg-[#0c1733] border border-[#2a4173] rounded-lg p-3 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-[#b8c7e3] mb-1">
                            Bahasa Target Subtitle
                          </label>
                          <select
                            value={translateTargetLang}
                            disabled={translatingSubtitles}
                            onChange={(e) => setTranslateTargetLang(e.target.value)}
                            className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs"
                          >
                            <option value="Indonesian">Bahasa Indonesia</option>
                            <option value="English">English</option>
                            <option value="Japanese">Japanese (日本語)</option>
                            <option value="Korean">Korean (한국어)</option>
                            <option value="Spanish">Spanish (Español)</option>
                            <option value="Arabic">Arabic (العربية)</option>
                            <option value="Mandarin Chinese">Mandarin (中文)</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-[#b8c7e3] mb-1">
                            Glosarium Terlindungi (Pisahkan Koma)
                          </label>
                          <input
                            type="text"
                            value={translateGlossary}
                            disabled={translatingSubtitles}
                            onChange={(e) => setTranslateGlossary(e.target.value)}
                            placeholder="Contoh: Paijo, Jakarta, OpenAI, React"
                            className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] text-[#93a7cc]">
                          {translateNotice || 'Istilah di glosarium tidak akan diubah saat menerjemahkan.'}
                        </span>
                        <button
                          type="button"
                          disabled={translatingSubtitles || exporting}
                          onClick={async () => {
                            setTranslateNotice('');
                            try {
                              await onTranslateSubtitles(translateTargetLang, translateGlossary);
                              setTranslateNotice(`Subtitle berhasil diterjemahkan ke ${translateTargetLang}.`);
                              setShowTranscriptEditor(true);
                            } catch (err) {
                              setTranslateNotice(err instanceof Error ? err.message : String(err));
                            }
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-45 text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Languages className="w-3.5 h-3.5" />
                          {translatingSubtitles ? 'Menerjemahkan…' : 'Terjemahkan Sekarang'}
                        </button>
                      </div>
                    </div>
                  )}

                  {showTranscriptEditor && (
                    <div className="space-y-2">
                      <div className="text-[11px] text-[#93a7cc]">
                        {t('studio.transcriptEditHint')}
                      </div>
                      <textarea
                        value={draftTranscript}
                        onChange={(e) => handleTranscriptDraftChange(e.target.value)}
                        onBlur={() => {
                          window.clearTimeout(transcriptDebounceRef.current);
                          onChangeTranscriptEditorText(draftTranscript);
                        }}
                        rows={7}
                        className="w-full bg-[#070e20] text-[#e4ecfa] border border-[#2a4173] rounded-lg p-2.5 font-mono text-xs leading-relaxed focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={flushAndApplyTranscript}
                          className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white cursor-pointer"
                        >
                          {t('studio.applyEdits')}
                        </button>
                        <button
                          type="button"
                          onClick={onDownloadSrt}
                          className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {t('studio.downloadSrt')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Clip List with Interactive Fine-Trim */}
            <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    {t('studio.clipListTitle', { selected: selectedCount, total: clips.length })}
                  </h2>
                  <p className="text-xs text-[#93a7cc]">
                    {t('studio.clipListDesc')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {activeClip && (
                    <button
                      type="button"
                      onClick={() => setShowPrecisionEdit((v) => !v)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        showPrecisionEdit
                          ? 'bg-[#16264d] border-[#c7ff55] text-[#c7ff55]'
                          : 'bg-[#0c1733] hover:bg-[#16264d] border-[#2a4173] text-[#dce6f7]'
                      }`}
                    >
                      <Terminal className="w-3.5 h-3.5" />
                      <span>Alat Edit Presisi</span>
                      {showPrecisionEdit ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!clips.length}
                    onClick={() => onChangeTab('export')}
                    className="px-3.5 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-40 text-[#070e20] text-xs font-bold cursor-pointer"
                  >
                    {t('studio.nextToExport')}
                  </button>
                </div>
              </div>

              {activeClip && (
                <div className="space-y-2">
                  <TrimBar
                    start={activeClip.start}
                    end={activeClip.end}
                    maxDuration={videoDuration}
                    cues={cues}
                    audioEnv={audioEnv}
                    heatmap={heatmap}
                    disabled={exporting}
                    onCommit={(nextStart, nextEnd) => onSetClipRange(activeClip.id, nextStart, nextEnd)}
                  />

                  {showPrecisionEdit && (
                    <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-3 space-y-2.5">
                      {/* AI Edit Command Bar */}
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11.5px] font-semibold text-[#dce6f7] inline-flex items-center gap-1.5">
                            <Terminal className="w-3.5 h-3.5 text-[#c7ff55]" />
                            Perintah Edit AI Cepat
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {['perpanjang 5 detik', 'kecepatan 1.25x', 'hapus hening', 'aktifkan hook 5 detik'].map((chip) => (
                              <button
                                key={chip}
                                type="button"
                                disabled={!activeClip || runningAiEditCmd || exporting}
                                onClick={async () => {
                                  setAiEditInput(chip);
                                  const msg = await onRunAiEditCommand(chip, activeClip?.id);
                                  setAiEditNotice(msg);
                                }}
                                className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[10.5px] text-[#dce6f7] cursor-pointer disabled:opacity-45"
                              >
                                {chip}
                              </button>
                            ))}
                          </div>
                        </div>
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (!aiEditInput.trim() || runningAiEditCmd) return;
                            const msg = await onRunAiEditCommand(aiEditInput, activeClip?.id);
                            setAiEditNotice(msg);
                            setAiEditInput('');
                          }}
                          className="flex gap-2"
                        >
                          <input
                            type="text"
                            disabled={!activeClip || runningAiEditCmd || exporting}
                            value={aiEditInput}
                            onChange={(e) => setAiEditInput(e.target.value)}
                            placeholder='Ketik perintah: "ganti kata gost jadi ghost", "sensor kata kasar", "kecepatan 1.15x"...'
                            className="flex-1 bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs focus:border-[#ff6b00] focus-visible:outline-none disabled:opacity-45"
                          />
                          <button
                            type="submit"
                            disabled={!activeClip || !aiEditInput.trim() || runningAiEditCmd || exporting}
                            className="px-3.5 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-45 text-[#070e20] text-xs font-bold cursor-pointer disabled:cursor-not-allowed shrink-0"
                          >
                            {runningAiEditCmd ? 'Proses…' : 'Jalankan'}
                          </button>
                        </form>
                        {aiEditNotice && (
                          <div className="text-[11px] text-[#c7ff55]">{aiEditNotice}</div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-[#1e3159] flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[#93a7cc] font-sans font-semibold mr-1">Awal:</span>
                          {[-10, -5, -2, 2, 5, 10].map((d) => (
                            <button
                              key={`qs-${d}`}
                              type="button"
                              disabled={exporting}
                              onClick={() => onNudgeClip(activeClip.id, 'start', d)}
                              className="px-1.5 py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#dce6f7] cursor-pointer disabled:opacity-45"
                            >
                              {d > 0 ? `+${d}s` : `${d}s`}
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={exporting || !videoReady}
                            onClick={() => onSetClipRange(activeClip.id, currentTime, activeClip.end)}
                            title="Jadikan posisi playhead saat ini sebagai awal klip"
                            className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#c7ff55]/50 text-[#c7ff55] font-sans font-semibold cursor-pointer disabled:opacity-45"
                          >
                            Set dari Playhead
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[#93a7cc] font-sans font-semibold mr-1">Akhir:</span>
                          {[-10, -5, -2, 2, 5, 10].map((d) => (
                            <button
                              key={`qe-${d}`}
                              type="button"
                              disabled={exporting}
                              onClick={() => onNudgeClip(activeClip.id, 'end', d)}
                              className="px-1.5 py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#dce6f7] cursor-pointer disabled:opacity-45"
                            >
                              {d > 0 ? `+${d}s` : `${d}s`}
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={exporting || !videoReady}
                            onClick={() => onSetClipRange(activeClip.id, activeClip.start, currentTime)}
                            title="Jadikan posisi playhead saat ini sebagai akhir klip"
                            className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#ff6b00]/60 text-[#ff8224] font-sans font-semibold cursor-pointer disabled:opacity-45"
                          >
                            Set dari Playhead
                          </button>
                        </div>
                      </div>

                      {/* Non-Destructive Speed, Audio Gain, Fade, Dead-Air Trim & Mute Words */}
                      <div className="pt-2 border-t border-[#1e3159] flex flex-wrap items-center justify-between gap-2.5 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#b8c7e3]">
                            <span>Kecepatan:</span>
                            <select
                              aria-label="Kecepatan Klip"
                              disabled={exporting}
                              value={activeClip.playbackRate || 1}
                              onChange={(e) =>
                                onUpdateClipControls(activeClip.id, { playbackRate: Number(e.target.value) })
                              }
                              className="bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded px-2 py-1 text-[11px] font-mono"
                            >
                              <option value={0.75}>0.75x</option>
                              <option value={0.9}>0.9x</option>
                              <option value={1}>1.0x</option>
                              <option value={1.15}>1.15x</option>
                              <option value={1.25}>1.25x</option>
                              <option value={1.5}>1.5x</option>
                            </select>
                          </label>

                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#b8c7e3]">
                            <span>Gain:</span>
                            <select
                              aria-label="Penguatan Audio Klip"
                              disabled={exporting}
                              value={activeClip.audioGain || 1}
                              onChange={(e) =>
                                onUpdateClipControls(activeClip.id, { audioGain: Number(e.target.value) })
                              }
                              className="bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded px-2 py-1 text-[11px] font-mono"
                            >
                              <option value={0.6}>60%</option>
                              <option value={1}>100%</option>
                              <option value={1.25}>125%</option>
                              <option value={1.5}>150%</option>
                              <option value={2}>200%</option>
                            </select>
                          </label>

                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#dce6f7] cursor-pointer select-none">
                            <input
                              type="checkbox"
                              disabled={exporting}
                              checked={activeClip.audioFade !== false}
                              onChange={(e) =>
                                onUpdateClipControls(activeClip.id, { audioFade: e.target.checked })
                              }
                            />
                            <span>Audio Fade</span>
                          </label>

                          <button
                            type="button"
                            disabled={exporting || !audioEnv}
                            onClick={() => onRemoveDeadAir(activeClip.id)}
                            title="Potong jeda hening panjang (> 1.2 dtk) secara otomatis di dalam klip aktif"
                            className="px-2.5 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#c7ff55] inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            <Scissors className="w-3 h-3" />
                            Hapus Hening
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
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
                            placeholder="Sensor kata (koma): sponsor, kata_kasar"
                            className="flex-1 bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded px-2 py-1 text-[11px]"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {clips.length === 0 ? (
                <div className="border border-dashed border-[#2a4173] rounded-lg p-6 text-center text-xs text-[#93a7cc] bg-[#0c1733]">
                  {t('studio.emptyClipsHint')}
                </div>
              ) : (
                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                  {clips.map((clip, idx) => {
                    const isActive = idx === selectedClipIdx;
                    const segList = resolveClipTimelineSegments(
                      clip,
                      videoDuration > 0 ? videoDuration : undefined
                    );
                    const totalClipSec = totalTimelineDuration(segList) || Math.max(1, clip.end - clip.start);
                    return (
                      <article
                        key={clip.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isActive}
                        onClick={() => selectClipForPreview(idx)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            selectClipForPreview(idx);
                          }
                        }}
                        className={`rounded-xl border p-3.5 cursor-pointer transition-colors space-y-2 ${
                          isActive
                            ? 'bg-[#142347] border-[#ff6b00]/70'
                            : 'bg-[#0c1733] border-[#1e3159] hover:border-[#2a4173]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={clip.selected}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => onToggleClip(clip.id)}
                              className="mt-1 cursor-pointer"
                            />
                            <div className="min-w-0">
                              <h3 className="text-xs font-bold text-white leading-snug">
                                {clip.title}
                              </h3>
                              <div className="text-[11.5px] font-mono tabular-nums text-[#c7ff55] mt-0.5">
                                {formatTimeDecimal(clip.start)} – {formatTimeDecimal(clip.end)} · {t('studio.durationLabel')}{' '}
                                {formatClock(totalClipSec)}
                                {clip.aiScored ? ` · ${t('studio.scoreLabel', { score: Math.round(clip.score) })}` : ''}
                              </div>
                            </div>
                          </div>

                          {/* Fine Trim Nudges (shown cleanly on active clip only) */}
                          {isActive && (
                            <div
                              className="flex flex-wrap items-center gap-1 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => onNudgeClip(clip.id, 'start', -0.5)}
                                title="-0.5s"
                                className="min-h-[36px] sm:min-h-0 px-2 sm:px-1.5 py-1 sm:py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-mono text-[#dce6f7] cursor-pointer"
                              >
                                -0.5s
                              </button>
                              <button
                                type="button"
                                onClick={() => onNudgeClip(clip.id, 'start', 0.5)}
                                title="+0.5s"
                                className="min-h-[36px] sm:min-h-0 px-2 sm:px-1.5 py-1 sm:py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-mono text-[#dce6f7] cursor-pointer"
                              >
                                +0.5s
                              </button>
                              <span className="text-[#3e578f] text-xs px-0.5">|</span>
                              <button
                                type="button"
                                onClick={() => onNudgeClip(clip.id, 'end', -0.5)}
                                title="-0.5s"
                                className="min-h-[36px] sm:min-h-0 px-2 sm:px-1.5 py-1 sm:py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-mono text-[#dce6f7] cursor-pointer"
                              >
                                -0.5s
                              </button>
                              <button
                                type="button"
                                onClick={() => onNudgeClip(clip.id, 'end', 0.5)}
                                title="+0.5s"
                                className="min-h-[36px] sm:min-h-0 px-2 sm:px-1.5 py-1 sm:py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-mono text-[#dce6f7] cursor-pointer"
                              >
                                +0.5s
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Sub-score metrics + Compilation + Hook 5s Teaser Controls */}
                        <div
                          className="flex flex-wrap items-center justify-between gap-2 pt-0.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono tabular-nums text-[#93a7cc]">
                            {clip.hookScore !== undefined && clip.flowScore !== undefined && clip.valueScore !== undefined && (
                              <span>
                                Hook {clip.hookScore} · Flow {clip.flowScore} · Value {clip.valueScore}
                              </span>
                            )}
                            {clip.heatScore !== undefined && clip.heatScore >= 55 && (
                              <span className="inline-flex items-center gap-1 text-[#ff8224] font-semibold">
                                <Flame className="w-3 h-3" />
                                Replayed {clip.heatScore}%
                              </span>
                            )}
                            {clip.isCompilation && clip.segments && (
                              <span className="inline-flex items-center gap-1 text-[#c7ff55] font-semibold">
                                <Layers className="w-3 h-3" />
                                Kompilasi {clip.segments.length} potongan
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={rewritingClipHookId === clip.id || exporting}
                              onClick={() => onRewriteClipHook(clip.id)}
                              title="Buat ulang judul & kalimat hook pembuka yang lebih menarik dengan AI"
                              className="px-2 py-0.5 rounded border border-[#2a4173] bg-[#16264d] hover:bg-[#1e3363] disabled:opacity-45 text-[10.5px] font-semibold text-[#dce6f7] inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed transition-colors"
                            >
                              <RefreshCw
                                className={`w-3 h-3 text-[#ff8224] ${
                                  rewritingClipHookId === clip.id ? 'animate-spin' : ''
                                }`}
                              />
                              {rewritingClipHookId === clip.id ? 'Menulis…' : 'Judul Hook AI'}
                            </button>
                            {clip.segments && clip.segments.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setCompModalClipId(clip.id)}
                                title="Edit, urutkan, atau tambah potongan segmen klip"
                                className="px-2 py-0.5 rounded border border-[#c7ff55]/60 bg-[#16264d] hover:bg-[#1e3363] text-[10.5px] font-semibold text-[#c7ff55] inline-flex items-center gap-1 cursor-pointer transition-colors"
                              >
                                <Layers className="w-3 h-3" />
                                Atur Potongan ({clip.segments.length})
                              </button>
                            )}
                            {(clip.end - clip.start >= 10 || (clip.segments && clip.segments.length >= 2)) && (
                              <button
                                type="button"
                                onClick={() => onToggleHookTeaser(clip.id)}
                                title="Taruh 5 detik klimaks di paling awal klip sebagai teaser pembuka"
                                className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                  clip.hookTeaserEnabled
                                    ? 'bg-[#ff6b00] border-[#ff6b00] text-[#070e20]'
                                    : 'bg-[#16264d] border-[#2a4173] text-[#dce6f7] hover:border-[#ff8224]'
                                }`}
                              >
                                <Zap className="w-3 h-3" />
                                Hook 5 dtk
                              </button>
                            )}
                            {clip.hookTeaserEnabled && (
                              <label className="inline-flex items-center gap-1 text-[10.5px] font-mono text-[#93a7cc]">
                                <span>Klimaks:</span>
                                <input
                                  type="number"
                                  step={0.5}
                                  min={clip.start}
                                  max={Math.max(clip.start, clip.end - 2)}
                                  value={
                                    clip.peakSec !== undefined
                                      ? clip.peakSec
                                      : Math.round((clip.start + (clip.end - clip.start) * 0.62) * 10) / 10
                                  }
                                  onChange={(e) => onUpdateClipPeak(clip.id, Number(e.target.value))}
                                  className="w-16 bg-[#070e20] border border-[#2a4173] rounded px-1.5 py-0.5 text-[10.5px] text-[#f1f5fc] font-mono tabular-nums"
                                />
                                <span>s</span>
                              </label>
                            )}
                          </div>
                        </div>

                        {clip.hook && (
                          <p className="text-[11px] text-[#dce6f7]">
                            <strong className="text-[#ff6b00]">{t('studio.hookLabel')}</strong> “{clip.hook}”
                          </p>
                        )}
                        <p className="text-[11.5px] text-[#b8c7e3]">
                          <strong className="text-[#dce6f7]">{t('studio.reasonLabel')}</strong>{' '}
                          {clip.reasons.join(' ')}
                        </p>
                        {clip.quote && (
                          <p className="text-[11px] text-[#93a7cc] italic">“{clip.quote}”</p>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: FONT & STYLE */}
        {activeTab === 'style' && (
          <div className="space-y-4">
            <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white">{t('studio.styleTitle')}</h2>
                  <p className="text-xs text-[#93a7cc] mt-0.5">
                    {t('studio.styleDesc')}
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#e4ecfa] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={captionSettings.showCaptions}
                    onChange={(e) => onChangeCaptionSettings({ showCaptions: e.target.checked })}
                  />
                  <span>{t('studio.showCaptions')}</span>
                </label>
              </div>

              {(!captionSettings.showCaptions || subtitleMode === 'none') && (
                <div className="bg-[#0c1733] border border-[#2a4173] rounded-lg p-3 text-xs text-[#dce6f7]">
                  {t('studio.captionsHiddenNotice')}
                </div>
              )}

              <CaptionStylePanel
                settings={captionSettings}
                onChange={onChangeCaptionSettings}
              />
            </div>

            {/* Opening Hook Title Overlay (First 2-4s) */}
            <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Type className="w-4 h-4 text-[#ff6b00]" />
                  <div>
                    <h3 className="text-xs font-bold text-white">Overlay Judul Hook di Awal Klip</h3>
                    <p className="text-[11px] text-[#93a7cc]">
                      Menampilkan kartu judul singkat di bagian atas selama detik awal klip.
                    </p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#e4ecfa] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={hookOverlay.enabled}
                    onChange={(e) => onChangeHookOverlay({ enabled: e.target.checked })}
                  />
                  <span>Aktifkan</span>
                </label>
              </div>

              {hookOverlay.enabled && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-[#b8c7e3] mb-1">
                      Teks Judul Klip Aktif
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        disabled={!activeClip}
                        value={activeClip?.title || ''}
                        onChange={(e) => activeClip && onUpdateClipTitle(activeClip.id, e.target.value)}
                        placeholder="Masukkan judul hook pembuka klip..."
                        className="flex-1 bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224] disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={!activeClip || rewritingClipHookId === activeClip?.id}
                        onClick={() => activeClip && onRewriteClipHook(activeClip.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#c7ff55] inline-flex items-center justify-center gap-1.5 disabled:opacity-45 cursor-pointer shrink-0"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 text-[#ff8224] ${
                            activeClip && rewritingClipHookId === activeClip.id ? 'animate-spin' : ''
                          }`}
                        />
                        Ganti Judul Hook AI
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#b8c7e3] mb-1">
                      Durasi Tampil
                    </label>
                    <select
                      value={hookOverlay.durationSec}
                      onChange={(e) => onChangeHookOverlay({ durationSec: Number(e.target.value) })}
                      className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value={2}>2 detik</option>
                      <option value={3}>3 detik (Disarankan)</option>
                      <option value={4}>4 detik</option>
                      <option value={5}>5 detik</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#b8c7e3] mb-1">
                      Gaya Kartu
                    </label>
                    <select
                      value={hookOverlay.style}
                      onChange={(e) =>
                        onChangeHookOverlay({ style: e.target.value as 'banner' | 'bold_card' })
                      }
                      className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value="bold_card">Kartu Sorotan Oranye</option>
                      <option value="banner">Banner Gelap Minimal</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Creator Watermark (Text or Logo Image) */}
            <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Stamp className="w-4 h-4 text-[#c7ff55]" />
                  <div>
                    <h3 className="text-xs font-bold text-white">Watermark Kreator (Teks / Logo)</h3>
                    <p className="text-[11px] text-[#93a7cc]">
                      Tempelkan handle akun atau logo PNG transparan langsung di kanvas &amp; ekspor.
                    </p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#e4ecfa] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={watermark.enabled}
                    onChange={(e) => onChangeWatermark({ enabled: e.target.checked })}
                  />
                  <span>Aktifkan</span>
                </label>
              </div>

              {watermark.enabled && (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#b8c7e3] mb-1">
                        Mode Watermark
                      </label>
                      <select
                        value={watermark.mode}
                        onChange={(e) =>
                          onChangeWatermark({ mode: e.target.value as 'text' | 'image' })
                        }
                        className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs"
                      >
                        <option value="text">Teks Handle (@nama)</option>
                        <option value="image">Logo Gambar (PNG / SVG / WebP)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#b8c7e3] mb-1">
                        Posisi Sudut
                      </label>
                      <select
                        value={watermark.position}
                        onChange={(e) =>
                          onChangeWatermark({ position: e.target.value as WatermarkPosition })
                        }
                        className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs"
                      >
                        <option value="top_right">Kanan Atas</option>
                        <option value="top_left">Kiri Atas</option>
                        <option value="bottom_right">Kanan Bawah</option>
                        <option value="bottom_left">Kiri Bawah</option>
                      </select>
                    </div>
                  </div>

                  {watermark.mode === 'text' ? (
                    <div>
                      <label className="block text-[11px] font-medium text-[#b8c7e3] mb-1">
                        Teks Watermark
                      </label>
                      <input
                        type="text"
                        maxLength={40}
                        value={watermark.text}
                        onChange={(e) => onChangeWatermark({ text: e.target.value })}
                        placeholder="Contoh: @paijoclip"
                        className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-1.5 text-xs"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2.5">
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
                        className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#c7ff55]" />
                        {watermark.imageDataUrl ? 'Ganti Logo' : 'Pilih File Logo'}
                      </button>
                      {watermark.imageDataUrl && (
                        <img
                          src={watermark.imageDataUrl}
                          alt="Logo watermark"
                          className="h-8 w-auto rounded border border-[#2a4173] bg-[#070e20] px-1"
                        />
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-3">
                    <span className="text-[11px] font-medium text-[#b8c7e3]">Opasitas</span>
                    <input
                      type="range"
                      min={20}
                      max={95}
                      value={Math.round(watermark.opacity * 100)}
                      onChange={(e) => onChangeWatermark({ opacity: Number(e.target.value) / 100 })}
                      className="flex-1 cursor-pointer"
                    />
                    <span className="font-mono tabular-nums text-xs text-[#c7ff55] w-10 text-right">
                      {Math.round(watermark.opacity * 100)}%
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: FRAMING & EXPORT */}
        {activeTab === 'export' && (
          <div className="bg-[#101d3d] border border-[#1e3159] rounded-xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-white">{t('studio.framingTitle')}</h2>
              <p className="text-xs text-[#93a7cc] mt-0.5">
                {t('studio.framingDesc', { count: selectedCount })}
              </p>
            </div>

            {/* Output Aspect Ratio & Resolution Selector */}
            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#dce6f7]">
                    Rasio Kanvas Ekspor
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-[#93a7cc]">
                    {getExportDimensions(studioAspectRatio, exportResolution).width}×
                    {getExportDimensions(studioAspectRatio, exportResolution).height} · {studioSpec.platformHint}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {AI_ASPECT_RATIOS.map((opt) => {
                    const selected = studioAspectRatio === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={exporting}
                        aria-pressed={selected}
                        onClick={() => onChangeStudioAspectRatio(opt.id)}
                        className={`min-h-[44px] sm:min-h-0 rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                          selected
                            ? 'bg-[#142347] border-[#c7ff55]'
                            : 'bg-[#0c1733] border-[#1e3159] hover:border-[#2a4173]'
                        }`}
                      >
                        <div
                          className={`text-xs font-mono font-bold ${
                            selected ? 'text-[#c7ff55]' : 'text-white'
                          }`}
                        >
                          {opt.label}
                        </div>
                        <div className="text-[10.5px] text-[#93a7cc] truncate">{opt.shortDesc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#dce6f7]">
                  Resolusi Output Video
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {EXPORT_RESOLUTIONS.map((resOpt) => {
                    const active = exportResolution === resOpt.id;
                    return (
                      <button
                        key={resOpt.id}
                        type="button"
                        disabled={exporting}
                        aria-pressed={active}
                        onClick={() => onChangeExportResolution(resOpt.id)}
                        className={`min-h-[40px] sm:min-h-0 rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer disabled:opacity-50 ${
                          active
                            ? 'bg-[#142347] border-[#ff6b00]'
                            : 'bg-[#0c1733] border-[#1e3159] hover:border-[#2a4173]'
                        }`}
                      >
                        <div
                          className={`text-xs font-mono font-bold ${
                            active ? 'text-[#ff8224]' : 'text-white'
                          }`}
                        >
                          {resOpt.label}
                        </div>
                        <div className="text-[10.5px] text-[#93a7cc] truncate">{resOpt.tag}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                  framingMode === 'fit'
                    ? 'border-[#ff6b00]/70 bg-[#ff6b00]/8'
                    : 'border-[#1e3159] bg-[#0c1733] hover:border-[#2a4173]'
                }`}
              >
                <input
                  type="radio"
                  name="framingMode"
                  checked={framingMode === 'fit'}
                  onChange={() => onChangeFramingMode('fit')}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">{t('studio.framingFit')}</div>
                  <div className="text-[11px] text-[#93a7cc] mt-0.5 line-clamp-2">
                    {t('studio.framingFitDesc')}
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                  framingMode === 'motion'
                    ? 'border-[#ff6b00]/70 bg-[#ff6b00]/8'
                    : 'border-[#1e3159] bg-[#0c1733] hover:border-[#2a4173]'
                }`}
              >
                <input
                  type="radio"
                  name="framingMode"
                  checked={framingMode === 'motion'}
                  onChange={() => onChangeFramingMode('motion')}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">
                    {t('studio.framingMotion')}
                  </div>
                  <div className="text-[11px] text-[#93a7cc] mt-0.5 line-clamp-2">
                    {t('studio.framingMotionDesc')}
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                  framingMode === 'dual_speaker'
                    ? 'border-[#ff6b00]/70 bg-[#ff6b00]/8'
                    : 'border-[#1e3159] bg-[#0c1733] hover:border-[#2a4173]'
                }`}
              >
                <input
                  type="radio"
                  name="framingMode"
                  checked={framingMode === 'dual_speaker'}
                  onChange={() => onChangeFramingMode('dual_speaker')}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#ff8224] shrink-0" />
                    <span className="truncate">Auto Split 2 Pembicara</span>
                  </div>
                  <div className="text-[11px] text-[#93a7cc] mt-0.5 line-clamp-2">
                    Tumpuk 2 pembicara kiri &amp; kanan secara otomatis atas-bawah.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                  framingMode === 'blur_bg'
                    ? 'border-[#ff6b00]/70 bg-[#ff6b00]/8'
                    : 'border-[#1e3159] bg-[#0c1733] hover:border-[#2a4173]'
                }`}
              >
                <input
                  type="radio"
                  name="framingMode"
                  checked={framingMode === 'blur_bg'}
                  onChange={() => onChangeFramingMode('blur_bg')}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">Cinema Blur Background</div>
                  <div className="text-[11px] text-[#93a7cc] mt-0.5 line-clamp-2">
                    Video penuh lebar tanpa terpotong di atas latar buram.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                  framingMode === 'center_black'
                    ? 'border-[#ff6b00]/70 bg-[#ff6b00]/8'
                    : 'border-[#1e3159] bg-[#0c1733] hover:border-[#2a4173]'
                }`}
              >
                <input
                  type="radio"
                  name="framingMode"
                  checked={framingMode === 'center_black'}
                  onChange={() => onChangeFramingMode('center_black')}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">Center Black Bars</div>
                  <div className="text-[11px] text-[#93a7cc] mt-0.5 line-clamp-2">
                    Video utuh di kanvas hitam solid untuk ekspor paling cepat.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                  framingMode === 'vertical_live'
                    ? 'border-[#ff6b00]/70 bg-[#ff6b00]/8'
                    : 'border-[#1e3159] bg-[#0c1733] hover:border-[#2a4173]'
                }`}
              >
                <input
                  type="radio"
                  name="framingMode"
                  checked={framingMode === 'vertical_live'}
                  onChange={() => onChangeFramingMode('vertical_live')}
                  className="mt-0.5"
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">Vertical Live Native (9:16)</div>
                  <div className="text-[11px] text-[#93a7cc] mt-0.5 line-clamp-2">
                    Menjaga video potret / live stream penuh tepi tanpa krop samping.
                  </div>
                </div>
              </label>

              <label
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                  framingMode === 'manual'
                    ? 'border-[#ff6b00]/70 bg-[#ff6b00]/8 sm:col-span-2'
                    : 'border-[#1e3159] bg-[#0c1733] hover:border-[#2a4173]'
                }`}
              >
                <input
                  type="radio"
                  name="framingMode"
                  checked={framingMode === 'manual'}
                  onChange={() => onChangeFramingMode('manual')}
                  className="mt-0.5"
                />
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-bold text-white">{t('studio.framingManual')}</div>
                  <div className="text-[11px] text-[#93a7cc] mt-0.5 line-clamp-2">
                    {t('studio.framingManualDesc')}
                  </div>
                  {framingMode === 'manual' && (
                    <div className="mt-2 flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(manualPanX * 100)}
                        onChange={(e) => onChangeManualPanX(Number(e.target.value) / 100)}
                        className="flex-1 cursor-pointer"
                      />
                      <span className="font-mono tabular-nums text-xs text-[#c7ff55] w-10 text-right">
                        {Math.round(manualPanX * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => onChangeManualPanX(0.5)}
                        className="p-1 rounded bg-[#16264d] border border-[#2a4173] text-[#dce6f7] cursor-pointer"
                        title="50%"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>
              </label>

              <div
                onClick={() => onChangeFramingMode('gaming_split')}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                  framingMode === 'gaming_split'
                    ? 'border-[#ff6b00]/70 bg-[#ff6b00]/8 sm:col-span-2'
                    : 'border-[#1e3159] bg-[#0c1733] hover:border-[#2a4173]'
                }`}
              >
                <input
                  type="radio"
                  name="framingMode"
                  checked={framingMode === 'gaming_split'}
                  onChange={() => onChangeFramingMode('gaming_split')}
                  className="mt-0.5"
                />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white inline-flex items-center gap-1.5">
                        <SplitSquareVertical className="w-3.5 h-3.5 text-[#c7ff55] shrink-0" />
                        <span>Gaming Split-Screen (Facecam + Gameplay)</span>
                      </div>
                      <div className="text-[11px] text-[#93a7cc] mt-0.5">
                        Facecam di atas &amp; gameplay di bawah tanpa gambar gepeng.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (framingMode !== 'gaming_split') onChangeFramingMode('gaming_split');
                        setGamingModalOpen(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#c7ff55]/60 text-[11px] font-bold text-[#c7ff55] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Crop className="w-3 h-3" />
                      Atur Crop Gaming
                    </button>
                  </div>

                  {framingMode === 'gaming_split' && (
                    <div
                      className="flex flex-wrap items-center gap-3 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-[11px] text-[#b8c7e3]">Porsi Facecam Atas:</span>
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
                        className="flex-1 min-w-[120px] cursor-pointer"
                      />
                      <span className="font-mono tabular-nums text-xs text-[#c7ff55] w-10 text-right">
                        {Math.round((activeGamingCrop.splitRatio || 0.4) * 100)}%
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs text-[#b8c7e3] font-medium">{t('studio.exportFormatLabel')}</label>
                <span className="text-[11px] font-mono text-[#93a7cc]">
                  {t('studio.activeCodec', {
                    codec: resolvedMime ? resolvedMime.split(';')[0] : t('studio.unsupported'),
                  })}
                </span>
              </div>
              <select
                value={exportFormat}
                disabled={exporting}
                onChange={(e) => onChangeExportFormat(e.target.value as ExportFormat)}
                className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-2 text-xs"
              >
                <option value="webm">{t('studio.formatWebm')}</option>
                <option value="mp4">{t('studio.formatMp4')}</option>
              </select>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={!videoReady || selectedCount === 0 || exporting || !resolvedMime}
                onClick={onStartExport}
                className="flex-1 py-2.5 px-4 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-40 text-[#070e20] text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {exporting ? t('studio.exporting') : t('studio.exportBtn', { count: selectedCount })}
              </button>
              {exporting && (
                <button
                  type="button"
                  onClick={onStopExport}
                  className="py-2.5 px-4 rounded-lg bg-[#16264d] hover:bg-red-950/50 border border-[#2a4173] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  {t('studio.stop')}
                </button>
              )}
            </div>

            {(exporting || exportProgressPct > 0) && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#dce6f7]">{exportProgressLabel}</span>
                  <span className="font-mono tabular-nums font-bold text-[#c7ff55]">
                    {Math.round(exportProgressPct)}%
                  </span>
                </div>
                <div className="h-1.5 bg-[#1a2d59] rounded-sm overflow-hidden">
                  <div
                    className="h-full bg-[#ff6b00] transition-all duration-150"
                    style={{ width: `${Math.max(0, Math.min(100, exportProgressPct))}%` }}
                  />
                </div>
              </div>
            )}

            <div className="text-xs text-[#b8c7e3] min-h-[18px]">{statusMessage}</div>

            {latestDownloads.length > 0 && (
              <div className="space-y-2.5 pt-2 border-t border-[#1e3159]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#dce6f7]">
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
                      className="px-3.5 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-50 text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      {zipExporting
                        ? t('studio.packingZip')
                        : t('studio.downloadAllZipCount', { count: latestExportRecords.length })}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {latestDownloads.map((dl) => (
                    <a
                      key={dl.url}
                      href={dl.url}
                      download={dl.filename}
                      className="px-3.5 py-2 rounded-lg bg-[#c7ff55] hover:bg-[#d6ff7d] text-[#111507] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {t('studio.downloadClipRange', { range: dl.rangeText, ext: dl.ext.toUpperCase() })}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Studio Local Runtime & Binary Paths Settings */}
        <section className="bg-[#101d3d] border border-[#1e3159] rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowBinarySettings((v) => !v)}
            className="w-full px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#142347] transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Settings2 className="w-4 h-4 text-[#c7ff55] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">
                  Pengaturan Path Binary Lokal (FFmpeg &amp; Whisper)
                </div>
                <div className="text-[11px] text-[#93a7cc] truncate">
                  {isRunningDesktop
                    ? 'Atur path manual jika deteksi otomatis gagal (tersimpan di preferensi lokal).'
                    : 'Preferensi path desktop (aktif saat membuka proyek di aplikasi Desktop).'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isRunningDesktop && binaryRuntime && (
                <div className="hidden sm:flex items-center gap-1.5 text-[10.5px]">
                  <span
                    className={`px-2 py-0.5 rounded border ${
                      binaryRuntime.binaries.ffmpeg.available
                        ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
                        : 'border-amber-700/60 bg-amber-950/40 text-amber-200'
                    }`}
                  >
                    FFmpeg: {binaryRuntime.binaries.ffmpeg.available ? 'Siap' : 'Belum terdeteksi'}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded border ${
                      binaryRuntime.binaries.whisper.available
                        ? 'border-emerald-700/60 bg-emerald-950/40 text-emerald-300'
                        : 'border-[#2a4173] bg-[#070e20] text-[#93a7cc]'
                    }`}
                  >
                    Whisper: {binaryRuntime.binaries.whisper.available ? 'Siap' : 'Opsional'}
                  </span>
                </div>
              )}
              {showBinarySettings ? (
                <ChevronUp className="w-4 h-4 text-[#dce6f7]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#dce6f7]" />
              )}
            </div>
          </button>

          {showBinarySettings && (
            <div className="px-5 pb-4 pt-3 border-t border-[#1e3159] space-y-3 bg-[#0c1733]/60">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="studio-ffmpeg-path"
                      className="text-[11.5px] font-semibold text-[#dce6f7]"
                    >
                      Path Binary FFmpeg
                    </label>
                    {isRunningDesktop && binaryRuntime?.binaries.ffmpeg.available && (
                      <span className="text-[10.5px] font-mono text-emerald-300 truncate max-w-[160px]">
                        {binaryRuntime.binaries.ffmpeg.version || 'Terdeteksi'}
                      </span>
                    )}
                  </div>
                  <input
                    id="studio-ffmpeg-path"
                    type="text"
                    value={ffmpegPathInput}
                    onChange={(e) => setFfmpegPathInput(e.target.value)}
                    placeholder="Contoh: C:\ffmpeg\bin\ffmpeg.exe atau /usr/bin/ffmpeg"
                    className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 font-mono text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
                  />
                  {isRunningDesktop && binaryRuntime?.binaries.ffmpeg.command && (
                    <div className="text-[10.5px] font-mono text-[#93a7cc] truncate">
                      Aktif: {binaryRuntime.binaries.ffmpeg.command}
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="studio-whisper-path"
                      className="text-[11.5px] font-semibold text-[#dce6f7]"
                    >
                      Path Binary Whisper
                    </label>
                    {isRunningDesktop && binaryRuntime?.binaries.whisper.available && (
                      <span className="text-[10.5px] font-mono text-emerald-300 truncate max-w-[160px]">
                        {binaryRuntime.binaries.whisper.binaryName || 'Terdeteksi'}
                      </span>
                    )}
                  </div>
                  <input
                    id="studio-whisper-path"
                    type="text"
                    value={whisperPathInput}
                    onChange={(e) => setWhisperPathInput(e.target.value)}
                    placeholder="Contoh: C:\whisper\whisper-cli.exe atau /usr/local/bin/whisper-cli"
                    className="w-full bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-2.5 py-2 font-mono text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
                  />
                  {isRunningDesktop && binaryRuntime?.binaries.whisper.command && (
                    <div className="text-[10.5px] font-mono text-[#93a7cc] truncate">
                      Aktif: {binaryRuntime.binaries.whisper.command}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={verifyingBinaries}
                    onClick={handleSaveBinaryPrefs}
                    className="px-3.5 py-1.5 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-50 text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {verifyingBinaries ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    {isRunningDesktop ? 'Simpan & Verifikasi Path' : 'Simpan Preferensi Path'}
                  </button>
                  <button
                    type="button"
                    disabled={verifyingBinaries}
                    onClick={handleResetBinaryPrefs}
                    className="px-3 py-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] disabled:opacity-50 border border-[#2a4173] text-xs font-semibold text-[#dce6f7] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset / Deteksi Otomatis
                  </button>
                </div>
                {binarySettingsNotice && (
                  <span className="text-[11px] text-[#c7ff55]">{binarySettingsNotice}</span>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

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
