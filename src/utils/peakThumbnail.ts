import type {
  AiAspectRatio,
  AudioEnvelopeData,
  CaptionSettings,
  ClipCandidate,
  ClipPeakThumbnail,
  FramingMode,
  GamingSplitConfig,
  HeatmapPoint,
  WatermarkSettings,
} from '../types/clipper';
import { getAiAspectRatioSpec } from './aiPipeline';
import { createMotionState, drawVideoFrame } from './canvasRenderer';

const DEFAULT_THUMB_CAPTION_SETTINGS: CaptionSettings = {
  showCaptions: false,
  fontFamily: '"Montserrat", "Plus Jakarta Sans", sans-serif',
  style: 'capcut',
  fontSize: 43,
  position: 'bottom',
  highlightColor: '#c7ff55',
  caps: false,
};

export function createThumbnailFilename(clipFilenameOrStem: string): string {
  const clean = String(clipFilenameOrStem || 'clip')
    .trim()
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '-');
  return `${clean || 'clip'}-peak-thumb.jpg`;
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  const raw = String(dataUrl || '');
  const commaIdx = raw.indexOf(',');
  if (commaIdx < 0 || !raw.startsWith('data:')) return null;
  try {
    const b64 = raw.slice(commaIdx + 1);
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function resolveClipPeakCenterSec(params: {
  cut: ClipCandidate;
  heatmap?: HeatmapPoint[];
  audioEnv?: AudioEnvelopeData | null;
  videoDuration?: number;
}): number {
  const { cut, heatmap, audioEnv, videoDuration } = params;
  const maxDur = videoDuration && videoDuration > 0 ? videoDuration : cut.end;
  const safeStart = Math.max(0, cut.start);
  const safeEnd = Math.min(maxDur, Math.max(safeStart + 0.2, cut.end));

  if (
    typeof cut.peakSec === 'number' &&
    Number.isFinite(cut.peakSec) &&
    cut.peakSec >= safeStart &&
    cut.peakSec <= safeEnd
  ) {
    return cut.peakSec;
  }

  if (Array.isArray(heatmap) && heatmap.length > 0) {
    let bestPt: HeatmapPoint | null = null;
    for (const pt of heatmap) {
      if (pt.e >= safeStart && pt.s <= safeEnd) {
        if (!bestPt || pt.v > bestPt.v) {
          bestPt = pt;
        }
      }
    }
    if (bestPt && bestPt.v > 0.15) {
      const center = (bestPt.s + bestPt.e) / 2;
      return Math.max(safeStart, Math.min(safeEnd, center));
    }
  }

  if (audioEnv && audioEnv.rms.length > 0 && audioEnv.hop > 0) {
    const sIdx = Math.max(0, Math.floor(safeStart / audioEnv.hop));
    const eIdx = Math.min(audioEnv.rms.length - 1, Math.ceil(safeEnd / audioEnv.hop));
    let bestIdx = -1;
    let bestRms = -1;
    for (let idx = sIdx; idx <= eIdx; idx++) {
      if (audioEnv.rms[idx] > bestRms) {
        bestRms = audioEnv.rms[idx];
        bestIdx = idx;
      }
    }
    if (bestIdx >= 0 && bestRms > 0) {
      return Math.max(safeStart, Math.min(safeEnd, bestIdx * audioEnv.hop));
    }
  }

  return Math.max(safeStart, Math.min(safeEnd, safeStart + (safeEnd - safeStart) * 0.62));
}

export function scoreFrameContrastFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { contrastScore: number; meanLuminance: number; stdDev: number; dynamicRange: number } {
  const pixelCount = Math.min(Math.floor(rgba.length / 4), Math.max(1, width * height));
  if (pixelCount <= 0) {
    return { contrastScore: 0, meanLuminance: 0, stdDev: 0, dynamicRange: 0 };
  }

  const lums = new Float32Array(pixelCount);
  const hist = new Uint32Array(256);
  let sum = 0;

  for (let i = 0; i < pixelCount; i++) {
    const off = i * 4;
    const lum = 0.2126 * rgba[off] + 0.7152 * rgba[off + 1] + 0.0722 * rgba[off + 2];
    lums[i] = lum;
    sum += lum;
    const bin = Math.max(0, Math.min(255, Math.round(lum)));
    hist[bin]++;
  }

  const mean = sum / pixelCount;
  let sqDiffSum = 0;
  for (let i = 0; i < pixelCount; i++) {
    const d = lums[i] - mean;
    sqDiffSum += d * d;
  }
  const stdDev = Math.sqrt(sqDiffSum / pixelCount);

  // P5 to P95 luminance spread resists single-pixel noise spikes
  const lowTarget = Math.floor(pixelCount * 0.05);
  const highTarget = Math.floor(pixelCount * 0.95);
  let acc = 0;
  let p5 = 0;
  let p95 = 255;
  let foundLow = false;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (!foundLow && acc >= lowTarget) {
      p5 = b;
      foundLow = true;
    }
    if (acc >= highTarget) {
      p95 = b;
      break;
    }
  }
  const dynamicRange = Math.max(0, p95 - p5);

  // Edge gradient sharpness score on grid
  let edgeSum = 0;
  let edgeSamples = 0;
  for (let y = 0; y < height - 1; y += 2) {
    for (let x = 0; x < width - 1; x += 2) {
      const idx = y * width + x;
      const cur = lums[idx];
      edgeSum += Math.abs(cur - lums[idx + 1]) + Math.abs(cur - lums[idx + width]);
      edgeSamples += 2;
    }
  }
  const edgeMean = edgeSamples > 0 ? edgeSum / edgeSamples : 0;

  // Penalize nearly pitch-black fades or completely blown-out white frames
  let exposureFactor = 1;
  if (mean < 18) {
    exposureFactor = Math.max(0.15, mean / 18);
  } else if (mean > 240) {
    exposureFactor = Math.max(0.2, (255 - mean) / 15);
  }

  // Normalized composite score on 0-100 scale
  const normStd = Math.min(1, stdDev / 72);
  const normRange = Math.min(1, dynamicRange / 220);
  const normEdge = Math.min(1, edgeMean / 24);
  const rawComposite = (normStd * 0.56 + normRange * 0.28 + normEdge * 0.16) * exposureFactor;
  const contrastScore = Math.max(1, Math.min(100, Math.round(rawComposite * 100)));

  return {
    contrastScore,
    meanLuminance: Math.round(mean * 10) / 10,
    stdDev: Math.round(stdDev * 10) / 10,
    dynamicRange,
  };
}

function buildPeakSampleTimestamps(
  cut: ClipCandidate,
  centerSec: number,
  videoDuration: number
): number[] {
  const safeMax = videoDuration > 0.2 ? videoDuration - 0.05 : cut.end;
  const minT = Math.max(0.04, Math.min(cut.start + 0.05, safeMax));
  const maxT = Math.max(minT + 0.05, Math.min(cut.end - 0.05, safeMax));
  const clampedCenter = Math.max(minT, Math.min(maxT, centerSec));

  const halfWindow = Math.min(1.8, Math.max(0.6, (maxT - minT) * 0.35));
  const winStart = Math.max(minT, clampedCenter - halfWindow);
  const winEnd = Math.min(maxT, clampedCenter + halfWindow);

  const count = 8;
  const rawTimes: number[] = [clampedCenter];
  for (let i = 0; i < count; i++) {
    const t = winStart + ((winEnd - winStart) * i) / Math.max(1, count - 1);
    rawTimes.push(t);
  }

  const deduped: number[] = [];
  for (const t of rawTimes) {
    const rounded = Math.round(t * 25) / 25;
    if (!deduped.some((x) => Math.abs(x - rounded) < 0.14)) {
      deduped.push(Math.max(minT, Math.min(maxT, rounded)));
    }
  }
  return deduped.sort((a, b) => a - b);
}

async function seekVideoForThumbnail(
  videoEl: HTMLVideoElement,
  targetSec: number,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) {
    throw new DOMException('Cancelled', 'AbortError');
  }
  const safeSec = Math.max(0, Math.min(Math.max(0, (videoEl.duration || targetSec) - 0.04), targetSec));
  if (Math.abs(videoEl.currentTime - safeSec) < 0.025 && videoEl.readyState >= 2) {
    return;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      videoEl.removeEventListener('seeked', onSeeked);
      resolve();
    };
    const onSeeked = () => {
      window.requestAnimationFrame(() => finish());
    };
    const timer = window.setTimeout(finish, 900);
    videoEl.addEventListener('seeked', onSeeked, { once: true });
    try {
      videoEl.currentTime = safeSec;
    } catch {
      finish();
    }
  });
}

function resolveThumbnailDims(aspectRatio: AiAspectRatio): { width: number; height: number } {
  const spec = getAiAspectRatioSpec(aspectRatio);
  const scale = 680 / Math.max(spec.width, spec.height);
  return {
    width: Math.max(240, Math.round((spec.width * scale) / 2) * 2),
    height: Math.max(240, Math.round((spec.height * scale) / 2) * 2),
  };
}

export async function captureHighestContrastPeakThumbnail(params: {
  videoEl: HTMLVideoElement;
  cut: ClipCandidate;
  aspectRatio: AiAspectRatio;
  framingMode: FramingMode;
  manualPanX: number;
  gamingCrop?: GamingSplitConfig;
  watermark?: WatermarkSettings;
  heatmap?: HeatmapPoint[];
  audioEnv?: AudioEnvelopeData | null;
  filenameHint?: string;
  signal?: AbortSignal;
}): Promise<ClipPeakThumbnail | null> {
  const {
    videoEl,
    cut,
    aspectRatio,
    framingMode,
    manualPanX,
    gamingCrop,
    watermark,
    heatmap,
    audioEnv,
    filenameHint,
    signal,
  } = params;

  if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
    return null;
  }

  const wasPaused = videoEl.paused;
  const originalTime = videoEl.currentTime;
  if (!wasPaused) {
    videoEl.pause();
  }

  const spec = getAiAspectRatioSpec(aspectRatio);
  const sampleW = 160;
  const sampleH = Math.max(90, Math.round((sampleW * spec.height) / spec.width));

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = sampleW;
  sampleCanvas.height = sampleH;
  const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!sampleCtx) return null;

  const { width: outW, height: outH } = resolveThumbnailDims(aspectRatio);
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d', { alpha: false });
  if (!outCtx) return null;

  const motionState = createMotionState();
  const centerSec = resolveClipPeakCenterSec({
    cut,
    heatmap,
    audioEnv,
    videoDuration: videoEl.duration,
  });
  const candidateTimes = buildPeakSampleTimestamps(cut, centerSec, videoEl.duration || cut.end);

  let bestSec = centerSec;
  let bestScore = -1;

  try {
    for (const ts of candidateTimes) {
      if (signal?.aborted) return null;
      await seekVideoForThumbnail(videoEl, ts, signal);
      const drew = drawVideoFrame(videoEl, sampleCanvas, sampleCtx, {
        framingMode,
        manualPanX,
        motionState,
        cues: [],
        captionSettings: DEFAULT_THUMB_CAPTION_SETTINGS,
        audioEnv: null,
        gamingCrop,
      });
      if (!drew) continue;

      const img = sampleCtx.getImageData(0, 0, sampleW, sampleH);
      const metrics = scoreFrameContrastFromRgba(img.data, sampleW, sampleH);
      // Slight tie-breaker favoring frames close to detected peak climax
      const proximityBonus = Math.max(0, 4 - Math.abs(ts - centerSec) * 1.5);
      const rankScore = metrics.contrastScore + proximityBonus;

      if (rankScore > bestScore) {
        bestScore = rankScore;
        bestSec = ts;
      }
    }

    if (signal?.aborted) return null;
    await seekVideoForThumbnail(videoEl, bestSec, signal);
    drawVideoFrame(videoEl, outCanvas, outCtx, {
      framingMode,
      manualPanX,
      motionState,
      cues: [],
      captionSettings: DEFAULT_THUMB_CAPTION_SETTINGS,
      audioEnv: null,
      gamingCrop,
      watermark,
    });

    const dataUrl = outCanvas.toDataURL('image/jpeg', 0.91);
    const filename = createThumbnailFilename(filenameHint || cut.title || cut.id);

    return {
      clipId: cut.id,
      dataUrl,
      filename,
      peakSec: Math.round(bestSec * 10) / 10,
      contrastScore: Math.min(100, Math.max(1, Math.round(bestScore))),
      width: outW,
      height: outH,
      createdAt: Date.now(),
    };
  } finally {
    try {
      await seekVideoForThumbnail(videoEl, originalTime);
    } catch {
      // ignore restore seek error
    }
  }
}
