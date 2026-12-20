export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
  _chunks?: string[][];
  _chunksFor?: string;
}

export interface HeatmapPoint {
  s: number;
  e: number;
  v: number;
}

export interface ClipSegment {
  s: number;
  e: number;
  note?: string;
}

export interface NormalizedCropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GamingSplitConfig {
  splitRatio: number;
  facecam: NormalizedCropRect;
  gameplay: NormalizedCropRect;
}

export type IntroTypographyPresetId =
  | 'bold_card'
  | 'banner'
  | 'kinetic_impact'
  | 'marker_highlight'
  | 'neon_glow'
  | 'editorial_serif'
  | 'comic_pop'
  | 'gradient_flare';

export type IntroTypographyPosition = 'top' | 'upper_third' | 'center';

export interface HookOverlaySettings {
  enabled: boolean;
  startSec?: number;
  durationSec: number;
  customTitle?: string;
  style: IntroTypographyPresetId;
  fontFamily?: string;
  accentColor?: string;
  position?: IntroTypographyPosition;
  scalePct?: number;
  caps?: boolean;
}

export type WatermarkPosition = 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right';

export interface WatermarkSettings {
  enabled: boolean;
  mode: 'text' | 'image';
  text: string;
  imageDataUrl?: string;
  position: WatermarkPosition;
  opacity: number;
}

export interface ClipCandidate {
  id: string;
  start: number;
  end: number;
  title: string;
  reasons: string[];
  quote: string;
  hook?: string;
  aiScored?: boolean;
  score: number;
  hookScore?: number;
  flowScore?: number;
  valueScore?: number;
  heatScore?: number;
  peakSec?: number;
  hookTeaserEnabled?: boolean;
  isCompilation?: boolean;
  segments?: ClipSegment[];
  gamingCrop?: GamingSplitConfig;
  playbackRate?: number;
  audioGain?: number;
  audioFade?: boolean;
  voiceEnhance?: boolean;
  mutedWords?: string[];
  selected: boolean;
}

export type SubtitleMode = 'auto' | 'external' | 'none';

export type SubtitleStyleId =
  | 'capcut'
  | 'tiktok_stroke'
  | 'hormozi'
  | 'highlight'
  | 'pop'
  | 'box3d'
  | 'pill_glass'
  | 'retro_shadow'
  | 'outline_hollow'
  | 'typewriter_box'
  | 'gradient'
  | 'karaoke_bar'
  | 'classic'
  | 'clean'
  | 'neon'
  | 'glitch_rgb'
  | 'comic_boom'
  | 'fire_glow'
  | 'kinetic_underline'
  | 'editorial_frame';

export type SubtitlePosition = 'bottom' | 'lower' | 'center' | 'top';

export type FramingMode =
  | 'fit'
  | 'motion'
  | 'manual'
  | 'blur_bg'
  | 'center_black'
  | 'vertical_live'
  | 'gaming_split'
  | 'dual_speaker';

export type ExportFormat = 'webm' | 'mp4';

export type ExportResolution = '720p' | '1080p' | '2k' | '4k';

export interface CustomCaptionPreset {
  id: string;
  name: string;
  settings: CaptionSettings;
  createdAt: number;
}

export interface CaptionSettings {
  showCaptions: boolean;
  fontFamily: string;
  style: SubtitleStyleId;
  fontSize: number;
  position: SubtitlePosition;
  highlightColor: string;
  dualSpeakerColors?: boolean;
  speaker2HighlightColor?: string;
  caps: boolean;
  italic?: boolean;
  fontWeight?: '700' | '800' | '900';
  wordHighlight?: boolean;
}

export interface AudioEnvelopeData {
  hop: number;
  rms: Float32Array;
  n: number;
  thr: number;
  peaks: number[];
}

export interface AudioBurstSignal {
  s: number;
  e: number;
  peakRatio: number;
  isSilenceExplosion: boolean;
}

export interface YoutubeCookiesStatus {
  configured: boolean;
  lineCount: number;
  updatedAt?: number;
}

export interface MotionState {
  previous: Uint8ClampedArray | null;
  focusX: number;
  targetX: number;
  lastSampleTime: number;
  filteredX: number | null;
  prevDerivative: number;
  prevFilterTime: number | null;
  prevMeanLum: number | null;
}

export interface ClipPeakThumbnail {
  clipId: string;
  dataUrl: string;
  filename: string;
  peakSec: number;
  contrastScore: number;
  width: number;
  height: number;
  createdAt: number;
}

export interface ExportedClipRecord {
  id: string;
  projectId: string;
  projectName: string;
  url: string;
  filename: string;
  ext: string;
  rangeText: string;
  durationSec: number;
  sizeBytes: number;
  label: string;
  sourceLabel: string;
  hook?: string;
  captionText?: string;
  aspectRatio?: AiAspectRatio;
  renderSpeedFactor?: number;
  thumbnailDataUrl?: string;
  thumbnailFilename?: string;
  thumbnailPeakSec?: number;
  thumbnailContrastScore?: number;
  createdAt: number;
}

export type BatchItemStatus = 'queued' | 'loading' | 'analyzing' | 'exporting' | 'done' | 'error' | 'stopped';

export interface BatchQueueItem {
  id: string;
  file: File;
  name: string;
  size: number;
  status: BatchItemStatus;
  statusText: string;
  progress: number;
  clipsCount: number;
  exportedCount: number;
}

import type { VideoLinkPlatformId } from '../utils/videoLinks';

export interface YoutubePreviewInfo {
  id: string;
  url: string;
  canonicalUrl?: string;
  platform?: VideoLinkPlatformId;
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
  state: 'idle' | 'loading' | 'ready' | 'error';
  error?: string;
}

export interface LinkImportProgressState {
  active: boolean;
  pct: number;
  stage: string;
  speedText?: string;
  etaText?: string;
  jobId?: string;
}

export type AppView =
  | 'home'
  | 'aivideo'
  | 'studio'
  | 'exports'
  | 'autopost'
  | 'apikeys'
  | 'download'
  | 'updates';
export type StudioTab = 'clips' | 'style' | 'export';

export type SocialPlatformId = 'youtube' | 'facebook' | 'tiktok';

export interface FacebookPageEntry {
  id: string;
  name: string;
  pictureUrl?: string;
}

export interface TikTokCreatorInfo {
  creatorNickname?: string;
  creatorUsername?: string;
  privacyLevelOptions: string[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoPostDurationSec: number;
}

export interface SocialAccountSummary {
  platform: SocialPlatformId;
  connected: boolean;
  oauthAppConfigured: boolean;
  missingEnvKeys: string[];
  accountId?: string;
  displayName?: string;
  handle?: string;
  avatarUrl?: string;
  scopes?: string[];
  tokenExpiresAt?: number;
  pages?: FacebookPageEntry[];
  selectedPageId?: string;
  creatorInfo?: TikTokCreatorInfo;
  connectedAt?: number;
}

export interface SocialOAuthAppStatus {
  platform: SocialPlatformId;
  configured: boolean;
  source: 'env' | 'vault' | 'none';
  maskedClientId: string;
  callbackUrl: string;
}

export type AiCaptionTone = 'viral' | 'educational' | 'soft_sell' | 'storytelling';

export interface YoutubeClipDraft {
  title: string;
  description: string;
  tags: string[];
  privacyStatus: 'public' | 'unlisted' | 'private';
  categoryId: string;
  includeShortsTag: boolean;
}

export interface FacebookClipDraft {
  title: string;
  caption: string;
  hashtags: string[];
  format: 'reels' | 'video';
}

export interface TikTokClipDraft {
  title: string;
  hashtags: string[];
  privacyLevel: string;
  disableComment: boolean;
  disableDuet: boolean;
  disableStitch: boolean;
  mode: 'direct' | 'inbox';
}

export interface ClipPlatformDrafts {
  youtube: YoutubeClipDraft;
  facebook: FacebookClipDraft;
  tiktok: TikTokClipDraft;
}

export interface BatchClipPostItem {
  clipId: string;
  sourceRecordId?: string;
  label: string;
  projectName: string;
  filename: string;
  ext: string;
  durationSec: number;
  sizeBytes: number;
  aspectRatio?: AiAspectRatio;
  url: string;
  localFile?: File;
  thumbnailDataUrl?: string;
  hook?: string;
  captionContext?: string;
  platforms: Record<SocialPlatformId, boolean>;
  drafts: ClipPlatformDrafts;
  scheduledAtLocal?: string;
  captionGeneratedAt?: number;
}

export type PublishJobExecutionType = 'now' | 'native_schedule' | 'local_queue';
export type PublishJobStatus =
  | 'queued'
  | 'converting'
  | 'uploading'
  | 'scheduled'
  | 'published'
  | 'missed'
  | 'failed'
  | 'cancelled';

export interface PublishJobRecord {
  id: string;
  batchId: string;
  clipId: string;
  clipLabel: string;
  filename: string;
  thumbnailDataUrl?: string;
  platform: SocialPlatformId;
  executionType: PublishJobExecutionType;
  status: PublishJobStatus;
  progressPct: number;
  stageText: string;
  scheduledForMs?: number;
  createdAt: number;
  updatedAt: number;
  publishedVideoId?: string;
  publishedUrl?: string;
  errorMessage?: string;
  retryCount: number;
  draftSnapshot?: {
    title?: string;
    caption?: string;
    hashtags?: string[];
    privacy?: string;
    mode?: string;
    format?: string;
  };
}

export interface PaijoUpdateDownloadProgress {
  stage: 'downloading' | 'verifying' | 'done' | 'error' | 'cancelled';
  receivedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  filename?: string;
  filePath?: string;
  error?: string;
}

export interface PaijoOtaProgress {
  stage: 'checking' | 'downloading' | 'verifying' | 'applying' | 'done' | 'error' | 'cancelled';
  receivedBytes: number;
  totalBytes: number;
  filesDone: number;
  filesTotal: number;
  speedBytesPerSec?: number;
  currentFile?: string;
  newVersion?: string;
  error?: string;
}

export type DesktopInstallVariant = 'installer' | 'portable';

export interface PaijoOtaState {
  packagedVersion: string;
  activeVersion: string;
  installVariant?: DesktopInstallVariant;
  otaActive: boolean;
  sourceOrigin: string;
  appliedAt?: string;
  fileCount?: number;
  totalBytes?: number;
  canRollback: boolean;
}

export interface PaijoOtaCheckResult {
  ok: boolean;
  origin?: string;
  activeVersion: string;
  latestVersion?: string;
  updateAvailable: boolean;
  sameVersionRebuild?: boolean;
  builtAt?: string;
  fileCount?: number;
  totalBytes?: number;
  error?: string;
}

export interface PaijoDesktopBridge {
  isDesktop: boolean;
  platform: string;
  setRenderActive?: (active: boolean) => void;
  downloadUpdate?: (payload: {
    url: string;
    fallbackUrls?: string[];
    filename?: string;
    sha256?: string;
  }) => Promise<{ ok: boolean; filePath?: string; filename?: string; bytes?: number; error?: string }>;
  cancelUpdateDownload?: () => void;
  onUpdateDownloadProgress?: (
    cb: (progress: PaijoUpdateDownloadProgress) => void
  ) => () => void;
  openDownloadedUpdate?: (filePath: string) => Promise<string>;
  launchInstallerAndQuit?: (filePath: string) => Promise<{ ok: boolean; error?: string }>;
  installUpdateSilently?: (
    filePath: string
  ) => Promise<{ ok: boolean; mode?: 'silent_nsis' | 'portable_swap'; error?: string }>;
  showItemInFolder?: (filePath: string) => Promise<boolean>;
  getInstallVariant?: () => Promise<DesktopInstallVariant>;
  getOtaState?: () => Promise<PaijoOtaState>;
  setOtaSourceOrigin?: (origin: string) => Promise<{ ok: boolean; origin?: string; error?: string }>;
  checkDirectAppUpdate?: (payload?: { origin?: string }) => Promise<PaijoOtaCheckResult>;
  applyDirectAppUpdate?: (payload?: {
    origin?: string;
  }) => Promise<{ ok: boolean; newVersion?: string; fileCount?: number; totalBytes?: number; error?: string }>;
  cancelDirectAppUpdate?: () => void;
  onOtaUpdateProgress?: (cb: (progress: PaijoOtaProgress) => void) => () => void;
  rollbackDirectAppUpdate?: () => Promise<{ ok: boolean; error?: string }>;
  reloadApp?: () => Promise<void>;
  relaunchApp?: () => Promise<{ ok: boolean }>;
}

declare global {
  interface Window {
    paijoDesktop?: PaijoDesktopBridge;
  }
}

export type AiSceneImageSource =
  | 'studio_art'
  | 'ai_vector'
  | 'ai_raster'
  | 'local_image'
  | 'manual_upload';
export type AiSceneImageStatus = 'idle' | 'generating' | 'ready' | 'error';
export type AiImageStyle = 'stickman';
export type AiImageEngineMode = 'auto' | 'studio_art' | 'ai_vector' | 'local_image';
export type AiRenderEngineMode = 'auto' | 'desktop_ffmpeg' | 'webcodecs_turbo' | 'realtime_recorder';

export type CloudAiProviderId =
  | 'server_default'
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'openrouter'
  | 'groq'
  | 'deepseek'
  | 'xai'
  | 'custom';

export interface ByokAiPrefs {
  provider: CloudAiProviderId;
  model: string;
  imageModel: string;
  ttsModel: string;
  ttsVoice: string;
  baseUrl: string;
}

export interface AiScene {
  index: number;
  visualTitle: string;
  narration: string;
  captionText: string;
  imagePrompt: string;
  durationSec: number;
  timestampLabel: string;
  customImageUrl?: string;
  imageSource?: AiSceneImageSource;
  imageStatus?: AiSceneImageStatus;
  imageError?: string;
}

export interface AiVoiceTrack {
  url: string;
  durationSec: number;
  source: 'tts' | 'microphone';
}

export type AiVisualEffect =
  | 'kenburns'
  | 'cinematic'
  | 'pulse'
  | 'pan_sweep'
  | 'handheld'
  | 'vhs_retro'
  | 'glitch_rgb'
  | 'none';
export type AiTransitionStyle =
  | 'fade'
  | 'zoom'
  | 'slide'
  | 'wipe_up'
  | 'whip_blur'
  | 'flash_white'
  | 'iris_circle'
  | 'none';
export type AiTheme = 'cinematic' | 'editorial' | 'tech' | 'minimal';
export type AiAspectRatio = '9:16' | '16:9' | '1:1' | '4:5';
