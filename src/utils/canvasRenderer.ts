import type {
  AudioEnvelopeData,
  CaptionSettings,
  FramingMode,
  GamingSplitConfig,
  HookOverlaySettings,
  MotionState,
  NormalizedCropRect,
  SubtitleCue,
  WatermarkSettings,
  YoutubePreviewInfo,
} from '../types/clipper';
import { tActive } from '../i18n/translations';
import { DEFAULT_GAMING_SPLIT_CONFIG } from './clipTimeline';
import { detectFaceBiasXSync, detectSpeakerSplitSync } from './faceAnalyzer';
import { resolveCanvasFontString } from './fontCatalog';
import { resolveEffectiveHookOverlay } from './introTypography';
import { chunkWords, cueProgress } from './subtitles';

// Reusable offscreen canvases to avoid per-frame GC churn
let blurCanvas: HTMLCanvasElement | null = null;
let blurCtx: CanvasRenderingContext2D | null = null;
let motionSampleCanvas: HTMLCanvasElement | null = null;
let motionSampleCtx: CanvasRenderingContext2D | null = null;
const watermarkImgCache = new Map<string, HTMLImageElement>();

function getWatermarkImage(dataUrl: string): HTMLImageElement | null {
  if (!dataUrl || typeof Image === 'undefined') return null;
  let img = watermarkImgCache.get(dataUrl);
  if (!img) {
    img = new Image();
    img.src = dataUrl;
    watermarkImgCache.set(dataUrl, img);
    if (watermarkImgCache.size > 8) {
      const oldest = watermarkImgCache.keys().next().value;
      if (oldest) watermarkImgCache.delete(oldest);
    }
  }
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function getBlurSurface() {
  if (!blurCanvas) {
    blurCanvas = document.createElement('canvas');
    blurCanvas.width = 90;
    blurCanvas.height = 160;
    blurCtx = blurCanvas.getContext('2d', { alpha: false });
  }
  return { blurCanvas, blurCtx };
}

function getMotionSurface() {
  if (!motionSampleCanvas) {
    motionSampleCanvas = document.createElement('canvas');
    motionSampleCanvas.width = 48;
    motionSampleCanvas.height = 27;
    motionSampleCtx = motionSampleCanvas.getContext('2d', { willReadFrequently: true });
  }
  return { motionSampleCanvas, motionSampleCtx };
}

export function createMotionState(): MotionState {
  return {
    previous: null,
    focusX: 0.5,
    targetX: 0.5,
    lastSampleTime: -1,
    filteredX: null,
    prevDerivative: 0,
    prevFilterTime: null,
    prevMeanLum: null,
  };
}

function lowPassAlpha(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * Math.max(0.01, cutoff));
  return 1 / (1 + tau / Math.max(1e-4, dt));
}

function applyOneEuroStep(rawX: number, now: number, state: MotionState): number {
  if (state.filteredX === null || state.prevFilterTime === null || now <= state.prevFilterTime) {
    state.filteredX = rawX;
    state.prevDerivative = 0;
    state.prevFilterTime = now;
    return rawX;
  }
  const dt = Math.max(0.016, Math.min(0.5, now - state.prevFilterTime));
  const rawDeriv = (rawX - state.filteredX) / dt;
  const derivAlpha = lowPassAlpha(1.0, dt);
  state.prevDerivative = derivAlpha * rawDeriv + (1 - derivAlpha) * state.prevDerivative;

  // 1€ filter: strict smoothing at rest (minCutoff=0.65Hz), responsive on real pans (beta=0.05)
  const cutoff = 0.65 + 0.05 * Math.abs(state.prevDerivative);
  const alpha = lowPassAlpha(cutoff, dt);
  const filtered = alpha * rawX + (1 - alpha) * state.filteredX;
  state.filteredX = filtered;
  state.prevFilterTime = now;

  // Deadzone (ignore micro-jitter < 3.2% of frame width) + velocity clamp (max 0.55/sec)
  if (Math.abs(filtered - state.targetX) < 0.032) {
    return state.targetX;
  }
  const maxStep = 0.55 * dt;
  const delta = filtered - state.targetX;
  return Math.abs(delta) > maxStep ? state.targetX + Math.sign(delta) * maxStep : filtered;
}

/**
 * Lightweight offline motion-energy tracker (runs on 48x27 frame buffer)
 * enhanced with scene-cut instant snap, 1-Euro adaptive smoothing, deadzone, and velocity clamp.
 */
export function updateMotionFocus(source: HTMLVideoElement, state: MotionState) {
  const now = source.currentTime;
  if (state.lastSampleTime >= 0 && Math.abs(now - state.lastSampleTime) < 0.12) return;
  state.lastSampleTime = now;

  const { motionSampleCanvas: mCanvas, motionSampleCtx: mCtx } = getMotionSurface();
  if (!mCtx || source.readyState < 2) return;

  try {
    mCtx.drawImage(source, 0, 0, mCanvas.width, mCanvas.height);
    const frame = mCtx.getImageData(0, 0, mCanvas.width, mCanvas.height).data;
    const w = mCanvas.width;
    const h = mCanvas.height;

    let lumSum = 0;
    for (let p = 0; p < frame.length; p += 4) {
      lumSum += frame[p] * 0.3 + frame[p + 1] * 0.59 + frame[p + 2] * 0.11;
    }
    const meanLum = lumSum / (w * h);
    const isSceneCut = state.prevMeanLum !== null && Math.abs(meanLum - state.prevMeanLum) > 36;
    state.prevMeanLum = meanLum;

    if (isSceneCut) {
      // Hard camera cut: reset filter history so camera doesn't lag across cuts
      state.filteredX = null;
      state.prevFilterTime = null;
      state.prevDerivative = 0;
    }

    if (state.previous && state.previous.length === frame.length) {
      let weightedX = 0;
      let totalWeight = 0;
      // Focus weight higher in upper-middle band where faces/speakers sit
      for (let y = 2; y < h - 3; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const lumNow = frame[i] * 0.3 + frame[i + 1] * 0.59 + frame[i + 2] * 0.11;
          const lumPrev =
            state.previous[i] * 0.3 + state.previous[i + 1] * 0.59 + state.previous[i + 2] * 0.11;
          const diff = Math.abs(lumNow - lumPrev);
          if (diff > 14) {
            const weight = diff * diff;
            weightedX += (x / (w - 1)) * weight;
            totalWeight += weight;
          }
        }
      }
      const faceBiasX = detectFaceBiasXSync(frame, w, h);
      if (totalWeight > 7500) {
        const motionX = Math.max(0.15, Math.min(0.85, weightedX / totalWeight));
        const nextX = faceBiasX !== null ? motionX * 0.55 + faceBiasX * 0.45 : motionX;
        if (isSceneCut) {
          state.targetX = nextX;
          state.focusX = nextX;
          state.filteredX = nextX;
          state.prevFilterTime = now;
        } else {
          state.targetX = applyOneEuroStep(nextX, now, state);
        }
      } else if (faceBiasX !== null) {
        state.targetX = isSceneCut
          ? ((state.focusX = faceBiasX), (state.filteredX = faceBiasX), (state.prevFilterTime = now), faceBiasX)
          : applyOneEuroStep(faceBiasX, now, state);
      }
    }
    if (!state.previous || state.previous.length !== frame.length) {
      state.previous = new Uint8ClampedArray(frame);
    } else {
      state.previous.set(frame);
    }
  } catch {
    // Ignore cross-origin or transient decode issues
  }
}

const dualSpeakerCache = new WeakMap<
  HTMLVideoElement,
  { lastTime: number; leftX: number; rightX: number }
>();

function getSmoothedDualSpeakers(source: HTMLVideoElement): { leftX: number; rightX: number } {
  const now = source.currentTime;
  const cached = dualSpeakerCache.get(source);
  if (cached && Math.abs(now - cached.lastTime) < 0.22) {
    return cached;
  }
  const res = detectSpeakerSplitSync(source);
  const next = cached
    ? {
        lastTime: now,
        leftX: cached.leftX + (res.leftX - cached.leftX) * 0.25,
        rightX: cached.rightX + (res.rightX - cached.rightX) * 0.25,
      }
    : { lastTime: now, leftX: res.leftX, rightX: res.rightX };
  dualSpeakerCache.set(source, next);
  return next;
}

function hexToInk(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#111408';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 155 ? '#111408' : '#ffffff';
}

function maskMutedWords(text: string, mutedWords?: string[]): string {
  if (!mutedWords || mutedWords.length === 0) return text;
  let out = text;
  for (const rawWord of mutedWords) {
    const clean = String(rawWord || '').trim();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(`\\b${escaped}\\b`, 'gi');
    out = out.replace(rx, (m) => m[0] + '*'.repeat(Math.max(2, m.length - 1)));
  }
  return out;
}

function inferSpeakerParity(cues: SubtitleCue[], cueIdx: number): 0 | 1 {
  let speaker: 0 | 1 = 0;
  for (let i = 0; i <= cueIdx && i < cues.length; i++) {
    const cur = cues[i];
    const txt = cur.text.trim();
    if (/^(\[P2\]|P2:|Speaker\s*2:)/i.test(txt)) {
      speaker = 1;
      continue;
    }
    if (/^(\[P1\]|P1:|Speaker\s*1:)/i.test(txt)) {
      speaker = 0;
      continue;
    }
    if (i > 0) {
      const gap = cur.start - cues[i - 1].end;
      if (gap >= 0.72 || /^[-–]\s+/.test(txt)) {
        speaker = speaker === 0 ? 1 : 0;
      }
    }
  }
  return speaker;
}

export function drawCaption(
  t: number,
  targetCtx: CanvasRenderingContext2D,
  target: HTMLCanvasElement,
  cues: SubtitleCue[],
  settings: CaptionSettings,
  audioEnv: AudioEnvelopeData | null,
  mutedWords?: string[]
) {
  if (!settings.showCaptions) return;
  const cueIdx = cues.findIndex((c) => t >= c.start && t < c.end);
  if (cueIdx < 0) return;
  const cue = cues[cueIdx];
  const stripped = cue.text.replace(/^(\[P[12]\]|P[12]:|Speaker\s*[12]:)\s*/i, '');
  const displayText = maskMutedWords(stripped, mutedWords);
  const rawWords = displayText.trim().split(/\s+/).filter(Boolean);
  if (!rawWords.length) return;

  const useCaps = settings.caps;
  const words = useCaps ? rawWords.map((w) => w.toUpperCase()) : rawWords;
  const weights = rawWords.map(
    (w) =>
      Math.max(1, w.replace(/[^\p{L}\p{N}]/gu, '').length) +
      (/[,;:，；：]$/.test(w) ? 2 : 0) +
      (/[.!?…？！]$/.test(w) ? 4 : 0)
  );
  const total = weights.reduce((a, b) => a + b, 0);
  const progress = cueProgress(cue, t, audioEnv);
  let remaining = progress * total;
  let active = weights.length - 1;
  let wordProgress = 0;
  for (let i = 0; i < words.length; i++) {
    if (remaining < weights[i]) {
      active = i;
      wordProgress = remaining / weights[i];
      break;
    }
    remaining -= weights[i];
  }

  const wordHighlight = settings.wordHighlight !== false;
  const mutedKey = mutedWords && mutedWords.length ? mutedWords.join(',') : '';
  const cacheKey = (wordHighlight ? 'WH1:' : 'WH0:') + (useCaps ? 'U:' : 'N:') + mutedKey + ':' + cue.text;
  const buildStaticLineChunks = (arr: string[]): string[][] => {
    const out: string[][] = [];
    let cur: string[] = [];
    let curLen = 0;
    for (const w of arr) {
      if (cur.length >= 6 || (cur.length > 0 && curLen + w.length + 1 > 34)) {
        out.push(cur);
        cur = [w];
        curLen = w.length;
      } else {
        cur.push(w);
        curLen += w.length + 1;
      }
    }
    if (cur.length) out.push(cur);
    return out.length ? out : [arr];
  };
  const chunks =
    cue._chunks && cue._chunksFor === cacheKey
      ? cue._chunks
      : ((cue._chunksFor = cacheKey),
        (cue._chunks = wordHighlight ? chunkWords(words) : buildStaticLineChunks(words)));
  let first = 0;
  let shown = chunks[chunks.length - 1];
  for (const ch of chunks) {
    if (active < first + ch.length) {
      shown = ch;
      break;
    }
    first += ch.length;
  }

  const W = target.width;
  const H = target.height;
  const style = settings.style || 'capcut';
  const fontFamily = settings.fontFamily || '"Montserrat", "Plus Jakarta Sans", sans-serif';
  const fontWeight = settings.fontWeight || '800';
  const isItalic = Boolean(settings.italic);
  const scaleBase = Math.max(0.45, Math.min(W, H) / 720);
  const baseSize = Math.round((settings.fontSize || 43) * scaleBase);
  const posMode = settings.position || 'bottom';
  const speakerParity = settings.dualSpeakerColors ? inferSpeakerParity(cues, cueIdx) : 0;
  const hiColor =
    speakerParity === 1
      ? settings.speaker2HighlightColor || '#ff8224'
      : settings.highlightColor || '#c7ff55';
  const hiInk = hexToInk(hiColor);

  const isPill =
    style === 'pop' ||
    style === 'box3d' ||
    style === 'highlight' ||
    style === 'typewriter_box' ||
    style === 'comic_boom';
  const gap = Math.max(4, Math.round((isPill ? 12 : 14) * scaleBase));
  const padX = Math.max(
    2,
    Math.round(
      (style === 'pop' ||
      style === 'box3d' ||
      style === 'typewriter_box' ||
      style === 'comic_boom'
        ? 15
        : style === 'highlight'
          ? 10
          : 4) * scaleBase
    )
  );
  const boxH = Math.round(baseSize * (isPill ? 1.45 : 1.25));
  const maxWidth = W * 0.9;

  targetCtx.save();
  targetCtx.font = resolveCanvasFontString(fontFamily, baseSize, fontWeight, isItalic);
  targetCtx.textAlign = 'center';
  targetCtx.textBaseline = 'middle';

  const widths = shown.map((w) => targetCtx.measureText(w).width + padX * 2);
  const natural = widths.reduce((a, b) => a + b, 0) + gap * (shown.length - 1);
  const scale = Math.min(1, maxWidth / Math.max(1, natural));
  const fontSize = Math.round(baseSize * scale);
  targetCtx.font = resolveCanvasFontString(fontFamily, fontSize, fontWeight, isItalic);

  const textWidths = shown.map((w) => targetCtx.measureText(w).width);
  const boxWidths = textWidths.map((w) => w + padX * 2);
  const totalWidth = boxWidths.reduce((a, b) => a + b, 0) + gap * (shown.length - 1);
  const boxX = (W - totalWidth) / 2;
  const y =
    posMode === 'top'
      ? Math.round(H * 0.148)
      : posMode === 'center'
        ? H / 2 - boxH / 2
        : posMode === 'lower'
          ? Math.round(H * 0.72) - boxH / 2
          : Math.round(H * 0.82) - boxH / 2;
  const cy = y + boxH / 2;
  const radius = Math.max(6, Math.round(14 * scaleBase));

  // Remotion-style subtle entrance pop on cue start
  if (style === 'tiktok_stroke') {
    const enterT = Math.max(0, Math.min(1, (t - cue.start) / 0.14));
    const enterScale = 0.88 + 0.12 * (1 - Math.pow(1 - enterT, 3));
    const enterOffsetY = (1 - enterT) * 14;
    targetCtx.translate(W / 2, cy + enterOffsetY);
    targetCtx.scale(enterScale, enterScale);
    targetCtx.translate(-W / 2, -cy);
  }

  if (
    style === 'capcut' ||
    style === 'karaoke_bar' ||
    style === 'pill_glass' ||
    style === 'editorial_frame'
  ) {
    targetCtx.fillStyle =
      style === 'pill_glass'
        ? 'rgba(14, 18, 28, 0.56)'
        : style === 'editorial_frame'
          ? 'rgba(8, 12, 22, 0.86)'
          : style === 'karaoke_bar'
            ? 'rgba(9,11,16,.72)'
            : 'rgba(10,12,16,.84)';
    targetCtx.beginPath();
    if (typeof targetCtx.roundRect === 'function') {
      targetCtx.roundRect(
        boxX - 14,
        cy - boxH / 2 - 6,
        totalWidth + 28,
        boxH + 12,
        style === 'pill_glass' ? 999 : style === 'editorial_frame' ? 10 : 16
      );
    } else {
      targetCtx.rect(boxX - 14, cy - boxH / 2 - 6, totalWidth + 28, boxH + 12);
    }
    targetCtx.fill();
    if (style === 'pill_glass' || style === 'editorial_frame') {
      targetCtx.lineWidth = style === 'editorial_frame' ? 2 : 2;
      targetCtx.strokeStyle =
        style === 'editorial_frame' ? hiColor : 'rgba(255,255,255,0.22)';
      targetCtx.stroke();
    }
  }

  let x = boxX;
  shown.forEach((word, i) => {
    const wi = first + i;
    const isActive = wordHighlight && wi === active;
    const bw = boxWidths[i];
    const cx = x + bw / 2;
    if (style === 'pop') {
      const anim = isActive ? 1 + Math.min(0.08, wordProgress * 0.08) : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.beginPath();
      if (typeof targetCtx.roundRect === 'function') {
        targetCtx.roundRect(x, cy - boxH / 2, bw, boxH, radius);
      } else {
        targetCtx.rect(x, cy - boxH / 2, bw, boxH);
      }
      targetCtx.fillStyle = isActive ? hiColor : '#12151d';
      targetCtx.fill();
      targetCtx.fillStyle = isActive ? hiInk : '#ffffff';
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    } else if (style === 'typewriter_box') {
      const anim = isActive ? 1.07 : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.transform(1, 0, -0.14, 1, 0, 0);
      targetCtx.translate(-cx, -cy);
      targetCtx.beginPath();
      if (typeof targetCtx.roundRect === 'function') {
        targetCtx.roundRect(x, cy - boxH / 2 + 1, bw, boxH - 2, 8);
      } else {
        targetCtx.rect(x, cy - boxH / 2 + 1, bw, boxH - 2);
      }
      targetCtx.fillStyle = isActive ? hiColor : 'rgba(13, 16, 24, 0.9)';
      targetCtx.fill();
      targetCtx.lineWidth = 2;
      targetCtx.strokeStyle = isActive ? hiColor : 'rgba(255,255,255,0.16)';
      targetCtx.stroke();
      targetCtx.fillStyle = isActive ? hiInk : '#f8fafc';
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    } else if (style === 'box3d') {
      const anim = isActive ? 1.06 : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.fillStyle = '#090b10';
      targetCtx.beginPath();
      if (typeof targetCtx.roundRect === 'function') {
        targetCtx.roundRect(x + 4, cy - boxH / 2 + 5, bw, boxH, 12);
      } else {
        targetCtx.rect(x + 4, cy - boxH / 2 + 5, bw, boxH);
      }
      targetCtx.fill();
      targetCtx.fillStyle = isActive ? hiColor : '#ffffff';
      targetCtx.beginPath();
      if (typeof targetCtx.roundRect === 'function') {
        targetCtx.roundRect(x, cy - boxH / 2, bw, boxH, 12);
      } else {
        targetCtx.rect(x, cy - boxH / 2, bw, boxH);
      }
      targetCtx.fill();
      targetCtx.fillStyle = isActive ? hiInk : '#11141c';
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    } else if (style === 'highlight') {
      if (isActive) {
        targetCtx.fillStyle = hiColor;
        targetCtx.beginPath();
        if (typeof targetCtx.roundRect === 'function') {
          targetCtx.roundRect(x - 2, cy - boxH / 2 + 2, bw + 4, boxH - 4, 10);
        } else {
          targetCtx.rect(x - 2, cy - boxH / 2 + 2, bw + 4, boxH - 4);
        }
        targetCtx.fill();
        targetCtx.fillStyle = hiInk;
        targetCtx.fillText(word, cx, cy, maxWidth);
      } else {
        targetCtx.lineJoin = 'round';
        targetCtx.lineWidth = 7;
        targetCtx.strokeStyle = 'rgba(0,0,0,.88)';
        targetCtx.strokeText(word, cx, cy, maxWidth);
        targetCtx.fillStyle = '#ffffff';
        targetCtx.fillText(word, cx, cy, maxWidth);
      }
    } else if (style === 'tiktok_stroke') {
      const anim = isActive ? 1 + Math.min(0.14, 0.06 + wordProgress * 0.08) : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.lineJoin = 'round';
      targetCtx.miterLimit = 2;
      targetCtx.lineWidth = Math.max(10, Math.round(fontSize * 0.28));
      targetCtx.strokeStyle = '#07080c';
      targetCtx.strokeText(word, cx, cy, maxWidth);
      targetCtx.fillStyle = isActive ? hiColor : '#ffffff';
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    } else if (style === 'hormozi') {
      const anim = isActive ? 1.14 : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.shadowColor = 'rgba(0,0,0,.95)';
      targetCtx.shadowBlur = 0;
      targetCtx.shadowOffsetX = 0;
      targetCtx.shadowOffsetY = 6;
      targetCtx.lineJoin = 'round';
      targetCtx.lineWidth = 10;
      targetCtx.strokeStyle = '#07080c';
      targetCtx.strokeText(word, cx, cy, maxWidth);
      targetCtx.fillStyle = isActive ? hiColor : '#ffffff';
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    } else if (style === 'retro_shadow') {
      const anim = isActive ? 1.1 : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.lineJoin = 'round';
      targetCtx.fillStyle = '#07080c';
      targetCtx.fillText(word, cx + 5, cy + 6, maxWidth);
      targetCtx.fillStyle = isActive ? '#ffffff' : hiColor;
      targetCtx.fillText(word, cx + 2, cy + 3, maxWidth);
      targetCtx.lineWidth = 6;
      targetCtx.strokeStyle = '#07080c';
      targetCtx.strokeText(word, cx, cy, maxWidth);
      targetCtx.fillStyle = isActive ? hiColor : '#ffffff';
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    } else if (style === 'outline_hollow') {
      const anim = isActive ? 1.09 : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.lineJoin = 'round';
      if (isActive) {
        targetCtx.lineWidth = 8;
        targetCtx.strokeStyle = '#07080c';
        targetCtx.strokeText(word, cx, cy, maxWidth);
        targetCtx.fillStyle = hiColor;
        targetCtx.fillText(word, cx, cy, maxWidth);
      } else {
        targetCtx.lineWidth = 4;
        targetCtx.strokeStyle = 'rgba(255,255,255,0.9)';
        targetCtx.strokeText(word, cx, cy, maxWidth);
        targetCtx.fillStyle = 'rgba(8,10,16,0.38)';
        targetCtx.fillText(word, cx, cy, maxWidth);
      }
      targetCtx.restore();
    } else if (style === 'gradient') {
      const anim = isActive ? 1 + Math.min(0.1, wordProgress * 0.1) : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.lineJoin = 'round';
      targetCtx.lineWidth = 8;
      targetCtx.strokeStyle = 'rgba(8,10,16,.9)';
      targetCtx.strokeText(word, cx, cy, maxWidth);
      if (isActive) {
        const grad = targetCtx.createLinearGradient(x, cy - fontSize / 2, x + bw, cy + fontSize / 2);
        grad.addColorStop(0, hiColor);
        grad.addColorStop(1, '#38bdf8');
        targetCtx.shadowColor = hiColor;
        targetCtx.shadowBlur = 14;
        targetCtx.fillStyle = grad;
      } else {
        targetCtx.fillStyle = '#f8fafc';
      }
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    } else if (style === 'glitch_rgb') {
      const jitter = isActive ? Math.sin(t * 28 + wi * 3) * 2.2 : 0;
      const anim = isActive ? 1.1 : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.lineJoin = 'round';
      targetCtx.font = resolveCanvasFontString(fontFamily, fontSize, fontWeight, isItalic);
      targetCtx.fillStyle = 'rgba(56, 189, 248, 0.85)';
      targetCtx.fillText(word, cx - (isActive ? 4 : 2) + jitter, cy - 1, maxWidth);
      targetCtx.fillStyle = 'rgba(255, 59, 107, 0.85)';
      targetCtx.fillText(word, cx + (isActive ? 4 : 2) - jitter, cy + 1, maxWidth);
      targetCtx.lineWidth = 6;
      targetCtx.strokeStyle = '#07080c';
      targetCtx.strokeText(word, cx, cy, maxWidth);
      targetCtx.fillStyle = isActive ? hiColor : '#ffffff';
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    } else if (style === 'comic_boom') {
      const anim = isActive ? 1.1 : 1;
      const tilt = isActive ? -0.05 : 0.015;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.rotate(tilt);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.fillStyle = '#07080c';
      targetCtx.fillRect(x + 4, cy - boxH / 2 + 4, bw, boxH);
      targetCtx.fillStyle = isActive ? hiColor : '#ffffff';
      targetCtx.fillRect(x, cy - boxH / 2, bw, boxH);
      targetCtx.lineWidth = 3;
      targetCtx.strokeStyle = '#07080c';
      targetCtx.strokeRect(x, cy - boxH / 2, bw, boxH);
      targetCtx.fillStyle = isActive ? hiInk : '#11141c';
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    } else if (style === 'fire_glow') {
      const anim = isActive ? 1 + Math.min(0.12, 0.05 + wordProgress * 0.07) : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.lineJoin = 'round';
      targetCtx.lineWidth = 9;
      targetCtx.strokeStyle = '#180804';
      targetCtx.strokeText(word, cx, cy, maxWidth);
      if (isActive) {
        const fireGrad = targetCtx.createLinearGradient(0, cy - fontSize * 0.55, 0, cy + fontSize * 0.55);
        fireGrad.addColorStop(0, '#fff4b8');
        fireGrad.addColorStop(0.5, hiColor === '#c7ff55' ? '#ffb703' : hiColor);
        fireGrad.addColorStop(1, '#ff5436');
        targetCtx.shadowColor = '#ff5436';
        targetCtx.shadowBlur = 18;
        targetCtx.fillStyle = fireGrad;
      } else {
        targetCtx.fillStyle = '#f8fafc';
      }
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    } else if (style === 'kinetic_underline') {
      const anim = isActive ? 1.07 : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.lineJoin = 'round';
      targetCtx.lineWidth = 7;
      targetCtx.strokeStyle = 'rgba(0,0,0,0.88)';
      targetCtx.strokeText(word, cx, cy, maxWidth);
      targetCtx.fillStyle = isActive ? '#ffffff' : 'rgba(255,255,255,0.82)';
      targetCtx.fillText(word, cx, cy, maxWidth);
      if (isActive) {
        const lineW = Math.max(12, textWidths[i] * Math.min(1, 0.35 + wordProgress * 0.75));
        targetCtx.fillStyle = hiColor;
        targetCtx.fillRect(cx - lineW / 2, cy + fontSize * 0.48, lineW, Math.max(3, Math.round(fontSize * 0.13)));
      }
      targetCtx.restore();
    } else {
      const anim = isActive ? 1 + Math.min(0.1, wordProgress * 0.1) : 1;
      targetCtx.save();
      targetCtx.translate(cx, cy);
      targetCtx.scale(anim, anim);
      targetCtx.translate(-cx, -cy);
      targetCtx.lineJoin = 'round';
      targetCtx.lineWidth = style === 'clean' ? 5 : 7;
      targetCtx.strokeStyle = 'rgba(0,0,0,.85)';
      targetCtx.strokeText(word, cx, cy, maxWidth);
      if (style === 'neon' && isActive) {
        targetCtx.shadowColor = hiColor === '#c7ff55' ? '#ff55d6' : hiColor;
        targetCtx.shadowBlur = 22;
        targetCtx.fillStyle = hiColor === '#c7ff55' ? '#ff89df' : hiColor;
      } else if (style === 'pill_glass' && isActive) {
        targetCtx.shadowColor = hiColor;
        targetCtx.shadowBlur = 14;
        targetCtx.fillStyle = hiColor;
      } else if (isActive) {
        targetCtx.fillStyle = style === 'classic' && hiColor === '#c7ff55' ? '#ffe45c' : hiColor;
      } else {
        targetCtx.fillStyle = style === 'karaoke_bar' && wi < active ? hiColor : '#fff';
      }
      targetCtx.fillText(word, cx, cy, maxWidth);
      targetCtx.restore();
    }
    x += bw + gap;
  });

  targetCtx.restore();
}

function computeAspectFillSourceRect(
  norm: NormalizedCropRect,
  destAspect: number,
  vw: number,
  vh: number
): { sx: number; sy: number; sw: number; sh: number } {
  const rx = Math.max(0, Math.min(0.95, norm.x)) * vw;
  const ry = Math.max(0, Math.min(0.95, norm.y)) * vh;
  const rw = Math.max(0.05 * vw, Math.min(vw - rx, norm.w * vw));
  const rh = Math.max(0.05 * vh, Math.min(vh - ry, norm.h * vh));
  const cx = rx + rw / 2;
  const cy = ry + rh / 2;

  let sw = rw;
  let sh = rh;
  if (rw / Math.max(1, rh) > destAspect) {
    sh = rh;
    sw = sh * destAspect;
  } else {
    sw = rw;
    sh = sw / Math.max(0.1, destAspect);
  }
  sw = Math.min(vw, Math.max(16, sw));
  sh = Math.min(vh, Math.max(16, sh));
  const sx = Math.max(0, Math.min(vw - sw, cx - sw / 2));
  const sy = Math.max(0, Math.min(vh - sh, cy - sh / 2));
  return { sx, sy, sw, sh };
}

function drawBlurredBackdrop(
  source: HTMLVideoElement,
  targetCtx: CanvasRenderingContext2D,
  W: number,
  H: number,
  vw: number,
  vh: number,
  blurCss = 'blur(7px) brightness(.44)'
) {
  const { blurCanvas: bCanvas, blurCtx: bCtx } = getBlurSurface();
  if (bCtx) {
    const bW = bCanvas.width;
    const bH = bCanvas.height;
    const bCover = Math.max(bW / vw, bH / vh);
    const bbw = vw * bCover;
    const bbh = vh * bCover;
    bCtx.save();
    bCtx.filter = blurCss;
    bCtx.fillStyle = '#08090c';
    bCtx.fillRect(0, 0, bW, bH);
    bCtx.drawImage(source, (bW - bbw) / 2, (bH - bbh) / 2, bbw, bbh);
    bCtx.restore();
    targetCtx.save();
    targetCtx.imageSmoothingEnabled = true;
    targetCtx.imageSmoothingQuality = 'high';
    targetCtx.drawImage(bCanvas, 0, 0, bW, bH, 0, 0, W, H);
    targetCtx.restore();
  } else {
    targetCtx.fillStyle = '#08090c';
    targetCtx.fillRect(0, 0, W, H);
  }
}

function isHexColorLight(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62;
}

function wrapTypographyLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxLineW: number,
  maxLines = 3
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxLineW && cur) {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) {
        // Put remaining words onto final line (canvas maxWidth will shrink if slightly wide)
        const rest = words.slice(i).join(' ');
        lines.push(rest);
        cur = '';
        break;
      }
    } else {
      cur = test;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.slice(0, maxLines);
}

export function drawHookOverlay(
  targetCtx: CanvasRenderingContext2D,
  W: number,
  H: number,
  title: string,
  virtualTimeSec: number,
  settings?: HookOverlaySettings
) {
  if (!settings?.enabled) return;
  const rawTitle = String(title || '').trim();
  if (!rawTitle) return;

  const cfg = resolveEffectiveHookOverlay(settings);
  const startSec = cfg.startSec;
  const dur = cfg.durationSec;
  const endSec = startSec + dur;
  if (virtualTimeSec < startSec || virtualTimeSec > endSec) return;

  const relT = virtualTimeSec - startSec;
  const tIn = Math.min(1, relT / 0.28);
  const easeOut = 1 - Math.pow(1 - tIn, 3);
  const fadeWindow = Math.min(0.36, Math.max(0.12, dur * 0.25));
  const fadeOut = relT > dur - fadeWindow ? Math.max(0, (dur - relT) / fadeWindow) : 1;
  const alpha = Math.max(0, Math.min(1, Math.min(easeOut, fadeOut)));
  if (alpha <= 0.02) return;

  const displayTitle = cfg.caps ? rawTitle.toUpperCase() : rawTitle;
  const minDim = Math.min(W, H);
  const scaleBase = Math.max(0.45, minDim / 720);
  const userScale = cfg.scalePct / 100;
  const baseFontPx =
    cfg.style === 'kinetic_impact' || cfg.style === 'comic_pop'
      ? 40
      : cfg.style === 'editorial_serif'
        ? 34
        : 33;
  let fontSize = Math.round(baseFontPx * scaleBase * userScale);
  if (displayTitle.length > 42) {
    fontSize = Math.round(fontSize * 0.86);
  }
  fontSize = Math.max(18, Math.min(Math.round(minDim * 0.095), fontSize));

  targetCtx.save();
  targetCtx.globalAlpha = alpha;
  targetCtx.font = resolveCanvasFontString(cfg.fontFamily, fontSize, '800', false);
  targetCtx.textAlign = 'center';
  targetCtx.textBaseline = 'middle';

  const maxLineW = W * 0.82;
  const lines = wrapTypographyLines(targetCtx, displayTitle, maxLineW, 3);
  if (!lines.length) {
    targetCtx.restore();
    return;
  }

  const lineH = Math.round(fontSize * (cfg.style === 'marker_highlight' ? 1.38 : 1.24));
  const totalTextH = lines.length * lineH;
  const widest = Math.max(...lines.map((ln) => Math.min(maxLineW, targetCtx.measureText(ln).width)), 80 * scaleBase);

  const anchorRatio =
    cfg.position === 'top' ? 0.14 : cfg.position === 'center' ? 0.46 : 0.24;
  const slideOffset = (1 - easeOut) * 16 * scaleBase;
  const centerX = W / 2;
  const centerY = Math.round(H * anchorRatio + slideOffset);
  const popScale = 0.9 + 0.1 * easeOut;

  targetCtx.translate(centerX, centerY);
  targetCtx.scale(popScale, popScale);

  const accent = cfg.accentColor || '#ff6b00';
  const startY = -totalTextH / 2;

  if (cfg.style === 'bold_card' || cfg.style === 'banner') {
    const padX = Math.round(26 * scaleBase);
    const padY = Math.round(14 * scaleBase);
    const boxW = Math.min(W * 0.9, widest + padX * 2);
    const boxH = totalTextH + padY * 2;
    const boxX = -boxW / 2;
    const boxY = -boxH / 2;

    targetCtx.save();
    targetCtx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    targetCtx.shadowBlur = Math.round(22 * scaleBase);
    targetCtx.shadowOffsetY = Math.round(6 * scaleBase);
    targetCtx.fillStyle =
      cfg.style === 'bold_card' ? 'rgba(7, 14, 32, 0.92)' : 'rgba(10, 14, 24, 0.8)';
    targetCtx.beginPath();
    if (typeof targetCtx.roundRect === 'function') {
      targetCtx.roundRect(
        boxX,
        boxY,
        boxW,
        boxH,
        cfg.style === 'bold_card' ? Math.round(14 * scaleBase) : Math.round(8 * scaleBase)
      );
    } else {
      targetCtx.rect(boxX, boxY, boxW, boxH);
    }
    targetCtx.fill();
    targetCtx.restore();

    if (cfg.style === 'bold_card') {
      targetCtx.lineWidth = Math.max(2, Math.round(3 * scaleBase));
      targetCtx.strokeStyle = accent;
      targetCtx.stroke();
    } else {
      const ruleH = Math.max(2, Math.round(2.5 * scaleBase));
      targetCtx.fillStyle = accent;
      targetCtx.fillRect(boxX + padX * 0.4, boxY, boxW - padX * 0.8, ruleH);
      targetCtx.fillRect(boxX + padX * 0.4, boxY + boxH - ruleH, boxW - padX * 0.8, ruleH);
    }

    targetCtx.fillStyle = '#ffffff';
    lines.forEach((ln, idx) => {
      const ly = startY + lineH * (idx + 0.5);
      targetCtx.fillText(ln, 0, ly, boxW - padX * 1.4);
    });
  } else if (cfg.style === 'kinetic_impact') {
    const strokeW = Math.max(3, Math.round(fontSize * 0.16));
    targetCtx.lineJoin = 'round';
    targetCtx.miterLimit = 2;

    lines.forEach((ln, idx) => {
      const ly = startY + lineH * (idx + 0.5);
      targetCtx.save();
      targetCtx.shadowColor = 'rgba(0, 0, 0, 0.82)';
      targetCtx.shadowBlur = Math.round(14 * scaleBase);
      targetCtx.shadowOffsetY = Math.round(5 * scaleBase);
      targetCtx.lineWidth = strokeW;
      targetCtx.strokeStyle = '#050811';
      targetCtx.strokeText(ln, 0, ly, maxLineW);
      targetCtx.restore();

      targetCtx.fillStyle = idx === 0 ? '#ffffff' : accent;
      targetCtx.fillText(ln, 0, ly, maxLineW);
    });

    // Animated expanding accent bar beneath title
    const barMaxW = Math.min(W * 0.65, widest * 0.88);
    const barW = Math.max(12, barMaxW * easeOut);
    const barH = Math.max(4, Math.round(5.5 * scaleBase));
    const barY = totalTextH / 2 + Math.round(7 * scaleBase);
    targetCtx.fillStyle = accent;
    targetCtx.beginPath();
    if (typeof targetCtx.roundRect === 'function') {
      targetCtx.roundRect(-barW / 2, barY, barW, barH, barH / 2);
    } else {
      targetCtx.rect(-barW / 2, barY, barW, barH);
    }
    targetCtx.fill();
  } else if (cfg.style === 'marker_highlight') {
    const padX = Math.round(16 * scaleBase);
    const stripH = Math.round(fontSize * 1.12);
    const textInk = isHexColorLight(accent) ? '#070e20' : '#ffffff';

    lines.forEach((ln, idx) => {
      const ly = startY + lineH * (idx + 0.5);
      const lineW = Math.min(maxLineW, targetCtx.measureText(ln).width);
      const boxW = lineW + padX * 2;
      const tilt = idx % 2 === 0 ? -0.022 : 0.016;

      targetCtx.save();
      targetCtx.translate(0, ly);
      targetCtx.rotate(tilt);
      targetCtx.shadowColor = 'rgba(0, 0, 0, 0.42)';
      targetCtx.shadowBlur = Math.round(10 * scaleBase);
      targetCtx.shadowOffsetY = Math.round(4 * scaleBase);
      targetCtx.fillStyle = accent;
      targetCtx.beginPath();
      if (typeof targetCtx.roundRect === 'function') {
        targetCtx.roundRect(-boxW / 2, -stripH / 2, boxW, stripH, Math.round(7 * scaleBase));
      } else {
        targetCtx.rect(-boxW / 2, -stripH / 2, boxW, stripH);
      }
      targetCtx.fill();
      targetCtx.restore();

      targetCtx.save();
      targetCtx.translate(0, ly);
      targetCtx.rotate(tilt);
      targetCtx.fillStyle = textInk;
      targetCtx.fillText(ln, 0, 1, maxLineW);
      targetCtx.restore();
    });
  } else if (cfg.style === 'neon_glow') {
    const scrimW = Math.min(W * 0.9, widest + 48 * scaleBase);
    const scrimH = totalTextH + 34 * scaleBase;
    const scrimGrad = targetCtx.createRadialGradient(0, 0, 8, 0, 0, Math.max(scrimW, scrimH) * 0.65);
    scrimGrad.addColorStop(0, 'rgba(4, 8, 20, 0.72)');
    scrimGrad.addColorStop(1, 'rgba(4, 8, 20, 0)');
    targetCtx.fillStyle = scrimGrad;
    targetCtx.fillRect(-scrimW / 2, -scrimH / 2, scrimW, scrimH);

    targetCtx.lineJoin = 'round';
    lines.forEach((ln, idx) => {
      const ly = startY + lineH * (idx + 0.5);
      targetCtx.save();
      targetCtx.shadowColor = accent;
      targetCtx.shadowBlur = Math.round(24 * scaleBase);
      targetCtx.lineWidth = Math.max(2, Math.round(fontSize * 0.09));
      targetCtx.strokeStyle = accent;
      targetCtx.strokeText(ln, 0, ly, maxLineW);
      targetCtx.strokeText(ln, 0, ly, maxLineW);
      targetCtx.restore();

      targetCtx.save();
      targetCtx.shadowColor = accent;
      targetCtx.shadowBlur = Math.round(10 * scaleBase);
      targetCtx.fillStyle = '#ffffff';
      targetCtx.fillText(ln, 0, ly, maxLineW);
      targetCtx.restore();
    });
  } else if (cfg.style === 'editorial_serif') {
    const padX = Math.round(30 * scaleBase);
    const boxW = Math.min(W * 0.88, widest + padX * 2);
    const boxH = totalTextH + Math.round(30 * scaleBase);

    targetCtx.fillStyle = 'rgba(7, 11, 22, 0.66)';
    targetCtx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);

    const ruleYTop = -boxH / 2;
    const ruleYBot = boxH / 2;
    targetCtx.strokeStyle = accent;
    targetCtx.lineWidth = Math.max(1.5, Math.round(2 * scaleBase));
    targetCtx.beginPath();
    targetCtx.moveTo(-boxW / 2, ruleYTop);
    targetCtx.lineTo(boxW / 2, ruleYTop);
    targetCtx.moveTo(-boxW / 2, ruleYBot);
    targetCtx.lineTo(boxW / 2, ruleYBot);
    targetCtx.stroke();

    // Small decorative center diamond on top rule
    const dSize = Math.max(4, Math.round(5 * scaleBase));
    targetCtx.fillStyle = accent;
    targetCtx.beginPath();
    targetCtx.moveTo(0, ruleYTop - dSize);
    targetCtx.lineTo(dSize, ruleYTop);
    targetCtx.lineTo(0, ruleYTop + dSize);
    targetCtx.lineTo(-dSize, ruleYTop);
    targetCtx.closePath();
    targetCtx.fill();

    targetCtx.save();
    targetCtx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    targetCtx.shadowBlur = Math.round(8 * scaleBase);
    targetCtx.fillStyle = '#f8fafc';
    lines.forEach((ln, idx) => {
      const ly = startY + lineH * (idx + 0.5);
      targetCtx.fillText(ln, 0, ly, boxW - padX);
    });
    targetCtx.restore();
  } else if (cfg.style === 'comic_pop') {
    targetCtx.rotate(-0.042);
    const strokeW = Math.max(4, Math.round(fontSize * 0.2));
    const offset = Math.max(3, Math.round(5.5 * scaleBase));
    targetCtx.lineJoin = 'round';
    targetCtx.miterLimit = 2;

    lines.forEach((ln, idx) => {
      const ly = startY + lineH * (idx + 0.5);
      // Hard 3D colored block shadow
      targetCtx.lineWidth = strokeW;
      targetCtx.strokeStyle = '#050811';
      targetCtx.strokeText(ln, offset, ly + offset, maxLineW);
      targetCtx.fillStyle = accent;
      targetCtx.fillText(ln, offset, ly + offset, maxLineW);

      // Foreground letter with thick dark stroke
      targetCtx.lineWidth = strokeW;
      targetCtx.strokeStyle = '#050811';
      targetCtx.strokeText(ln, 0, ly, maxLineW);
      targetCtx.fillStyle = '#ffffff';
      targetCtx.fillText(ln, 0, ly, maxLineW);
    });
  } else if (cfg.style === 'gradient_flare') {
    const strokeW = Math.max(3, Math.round(fontSize * 0.14));
    targetCtx.lineJoin = 'round';
    targetCtx.miterLimit = 2;

    const grad = targetCtx.createLinearGradient(-widest / 2, -totalTextH / 2, widest / 2, totalTextH / 2);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.5, accent);
    grad.addColorStop(1, '#ffffff');

    lines.forEach((ln, idx) => {
      const ly = startY + lineH * (idx + 0.5);
      targetCtx.save();
      targetCtx.shadowColor = 'rgba(0, 0, 0, 0.78)';
      targetCtx.shadowBlur = Math.round(14 * scaleBase);
      targetCtx.shadowOffsetY = Math.round(4 * scaleBase);
      targetCtx.lineWidth = strokeW;
      targetCtx.strokeStyle = '#070e20';
      targetCtx.strokeText(ln, 0, ly, maxLineW);
      targetCtx.restore();

      targetCtx.fillStyle = grad;
      targetCtx.fillText(ln, 0, ly, maxLineW);
    });
  }

  targetCtx.restore();
}

export function drawWatermark(
  targetCtx: CanvasRenderingContext2D,
  W: number,
  H: number,
  watermark?: WatermarkSettings
) {
  if (!watermark?.enabled) return;
  const alpha = Math.max(0.15, Math.min(0.95, Number(watermark.opacity) || 0.75));
  const scaleBase = Math.max(0.45, Math.min(W, H) / 720);
  const margin = Math.round(26 * scaleBase);
  const pos = watermark.position || 'top_right';
  const isRight = pos === 'top_right' || pos === 'bottom_right';
  const isBottom = pos === 'bottom_left' || pos === 'bottom_right';

  targetCtx.save();
  targetCtx.globalAlpha = alpha;

  if (watermark.mode === 'image' && watermark.imageDataUrl) {
    const img = getWatermarkImage(watermark.imageDataUrl);
    if (img) {
      const maxW = Math.round(W * 0.22);
      const maxH = Math.round(H * 0.09);
      const ratio = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
      const dw = Math.max(24, img.naturalWidth * ratio);
      const dh = Math.max(16, img.naturalHeight * ratio);
      const dx = isRight ? W - margin - dw : margin;
      const dy = isBottom ? H - margin - dh : margin;
      targetCtx.drawImage(img, dx, dy, dw, dh);
      targetCtx.restore();
      return;
    }
  }

  const text = String(watermark.text || '').trim();
  if (!text) {
    targetCtx.restore();
    return;
  }

  const fontSize = Math.round(22 * scaleBase);
  targetCtx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
  const textW = targetCtx.measureText(text).width;
  const padX = Math.round(14 * scaleBase);
  const pillH = Math.round(fontSize * 1.75);
  const pillW = Math.min(W * 0.65, textW + padX * 2);
  const px = isRight ? W - margin - pillW : margin;
  const py = isBottom ? H - margin - pillH : margin;

  targetCtx.fillStyle = 'rgba(7, 14, 32, 0.65)';
  targetCtx.beginPath();
  if (typeof targetCtx.roundRect === 'function') {
    targetCtx.roundRect(px, py, pillW, pillH, Math.round(10 * scaleBase));
  } else {
    targetCtx.rect(px, py, pillW, pillH);
  }
  targetCtx.fill();

  targetCtx.fillStyle = '#f1f5fc';
  targetCtx.textAlign = 'center';
  targetCtx.textBaseline = 'middle';
  targetCtx.fillText(text, px + pillW / 2, py + pillH / 2, pillW - padX);
  targetCtx.restore();
}

export function drawVideoFrame(
  source: HTMLVideoElement,
  target: HTMLCanvasElement,
  targetCtx: CanvasRenderingContext2D,
  options: {
    framingMode: FramingMode;
    manualPanX: number;
    motionState: MotionState;
    cues: SubtitleCue[];
    captionSettings: CaptionSettings;
    audioEnv: AudioEnvelopeData | null;
    gamingCrop?: GamingSplitConfig;
    hookOverlay?: HookOverlaySettings;
    clipTitle?: string;
    clipVirtualTime?: number;
    watermark?: WatermarkSettings;
    mutedWords?: string[];
  }
): boolean {
  const W = target.width;
  const H = target.height;
  const vw = source.videoWidth;
  const vh = source.videoHeight;
  if (!vw || !vh || source.readyState < 2) return false;

  const {
    framingMode,
    manualPanX,
    motionState,
    cues,
    captionSettings,
    audioEnv,
    gamingCrop,
    hookOverlay,
    clipTitle,
    clipVirtualTime,
    watermark,
    mutedWords,
  } = options;

  if (framingMode === 'fit') {
    drawBlurredBackdrop(source, targetCtx, W, H, vw, vh, 'blur(6px) brightness(.48)');
    const scale = Math.min(W / vw, H / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    targetCtx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
  } else if (framingMode === 'center_black') {
    targetCtx.fillStyle = '#000000';
    targetCtx.fillRect(0, 0, W, H);
    const scale = Math.min(W / vw, H / vh);
    const dw = vw * scale;
    const dh = vh * scale;
    targetCtx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
  } else if (framingMode === 'vertical_live') {
    targetCtx.fillStyle = '#070e20';
    targetCtx.fillRect(0, 0, W, H);
    if (vw / vh <= W / H + 0.08) {
      const scale = Math.max(W / vw, H / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      targetCtx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } else {
      const scale = Math.min(W / vw, H / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      targetCtx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }
  } else if (framingMode === 'blur_bg') {
    drawBlurredBackdrop(source, targetCtx, W, H, vw, vh, 'blur(14px) brightness(.38)');
    const fgScale = Math.min((W * 0.96) / vw, (H * 0.86) / vh);
    const dw = vw * fgScale;
    const dh = vh * fgScale;
    const dx = (W - dw) / 2;
    const dy = (H - dh) / 2;
    targetCtx.save();
    targetCtx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    targetCtx.shadowBlur = 24;
    targetCtx.drawImage(source, dx, dy, dw, dh);
    targetCtx.restore();
  } else if (framingMode === 'gaming_split') {
    const cfg = gamingCrop || DEFAULT_GAMING_SPLIT_CONFIG;
    const splitRatio = Math.max(0.25, Math.min(0.55, Number(cfg.splitRatio) || 0.4));
    const topH = Math.round(H * splitRatio);
    const botH = H - topH;

    const topSrc = computeAspectFillSourceRect(cfg.facecam, W / Math.max(1, topH), vw, vh);
    const botSrc = computeAspectFillSourceRect(cfg.gameplay, W / Math.max(1, botH), vw, vh);

    targetCtx.fillStyle = '#070e20';
    targetCtx.fillRect(0, 0, W, H);
    targetCtx.drawImage(source, topSrc.sx, topSrc.sy, topSrc.sw, topSrc.sh, 0, 0, W, topH);
    targetCtx.drawImage(source, botSrc.sx, botSrc.sy, botSrc.sw, botSrc.sh, 0, topH, W, botH);

    targetCtx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    targetCtx.fillRect(0, topH - 2, W, 3);
  } else if (framingMode === 'dual_speaker') {
    if (vw / vh <= 0.95) {
      const scale = Math.min(W / vw, H / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      targetCtx.fillStyle = '#070e20';
      targetCtx.fillRect(0, 0, W, H);
      targetCtx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } else {
      const speakers = getSmoothedDualSpeakers(source);
      const topH = Math.round(H * 0.5);
      const botH = H - topH;
      const winW = 0.48;
      const topRect: NormalizedCropRect = {
        x: Math.max(0, Math.min(0.5 - winW * 0.5, speakers.leftX - winW * 0.5)),
        y: 0.04,
        w: winW,
        h: 0.92,
      };
      const botRect: NormalizedCropRect = {
        x: Math.max(0.5 - winW * 0.5, Math.min(1 - winW, speakers.rightX - winW * 0.5)),
        y: 0.04,
        w: winW,
        h: 0.92,
      };
      const topSrc = computeAspectFillSourceRect(topRect, W / Math.max(1, topH), vw, vh);
      const botSrc = computeAspectFillSourceRect(botRect, W / Math.max(1, botH), vw, vh);

      targetCtx.fillStyle = '#070e20';
      targetCtx.fillRect(0, 0, W, H);
      targetCtx.drawImage(source, topSrc.sx, topSrc.sy, topSrc.sw, topSrc.sh, 0, 0, W, topH);
      targetCtx.drawImage(source, botSrc.sx, botSrc.sy, botSrc.sw, botSrc.sh, 0, topH, W, botH);

      targetCtx.fillStyle = '#070e20';
      targetCtx.fillRect(0, topH - 2, W, 4);
      targetCtx.fillStyle = 'rgba(255, 107, 0, 0.55)';
      targetCtx.fillRect(0, topH - 1, W, 1);
    }
  } else {
    if (vw / vh <= W / H) {
      const scale = Math.min(W / vw, H / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      targetCtx.fillStyle = '#08090c';
      targetCtx.fillRect(0, 0, W, H);
      targetCtx.drawImage(source, (W - dw) / 2, (H - dh) / 2, dw, dh);
    } else {
      const sw = vh * (W / H);
      if (framingMode === 'manual') {
        motionState.focusX = Math.max(0, Math.min(1, manualPanX));
      } else {
        motionState.focusX += (motionState.targetX - motionState.focusX) * 0.14;
      }
      const sx = Math.max(0, Math.min(vw - sw, motionState.focusX * vw - sw / 2));
      targetCtx.drawImage(source, sx, 0, sw, vh, 0, 0, W, H);
    }
  }

  drawHookOverlay(
    targetCtx,
    W,
    H,
    clipTitle || hookOverlay?.customTitle || '',
    clipVirtualTime !== undefined ? clipVirtualTime : 0,
    hookOverlay
  );
  drawCaption(source.currentTime, targetCtx, target, cues, captionSettings, audioEnv, mutedWords);
  drawWatermark(targetCtx, W, H, watermark);
  return true;
}

export function drawIdleCanvas(
  target: HTMLCanvasElement,
  targetCtx: CanvasRenderingContext2D,
  ytPreview: YoutubePreviewInfo | null,
  aspectLabel = '9:16'
) {
  const W = target.width;
  const H = target.height;
  const minDim = Math.min(W, H);
  targetCtx.save();
  targetCtx.fillStyle = '#07090e';
  targetCtx.fillRect(0, 0, W, H);

  if (ytPreview && ytPreview.id) {
    const platLabel = (ytPreview.platformLabel || 'VIDEO').toUpperCase();
    targetCtx.fillStyle = ytPreview.state === 'error' ? '#f87171' : '#ff6b00';
    targetCtx.font = `800 ${Math.max(16, Math.round(minDim * 0.03))}px "Plus Jakarta Sans", sans-serif`;
    targetCtx.textAlign = 'center';
    targetCtx.fillText(tActive('utils.canvasLinkDetected', { platform: platLabel }), W / 2, H * 0.36);

    targetCtx.fillStyle = '#ffffff';
    targetCtx.font = `700 ${Math.max(18, Math.round(minDim * 0.036))}px "Plus Jakarta Sans", sans-serif`;
    const titleWords = String(ytPreview.title || tActive('utils.canvasVideoFallback')).split(/\s+/);
    let line = '';
    const lines: string[] = [];
    for (const w of titleWords) {
      const test = line ? `${line} ${w}` : w;
      if (targetCtx.measureText(test).width > W * 0.8 && line) {
        lines.push(line);
        line = w;
        if (lines.length >= 3) break;
      } else {
        line = test;
      }
    }
    if (line && lines.length < 4) lines.push(line);
    lines.forEach((ln, idx) => targetCtx.fillText(ln, W / 2, H * 0.45 + idx * 36, W * 0.85));

    targetCtx.fillStyle = '#93a7cc';
    targetCtx.font = `500 ${Math.max(14, Math.round(minDim * 0.025))}px "Plus Jakarta Sans", sans-serif`;
    targetCtx.fillText(tActive('utils.canvasImportHint'), W / 2, H * 0.65, W * 0.85);
  } else {
    const pad = Math.round(minDim * 0.05);
    const titlePx = Math.max(18, Math.round(minDim * 0.036));
    const subPx = Math.max(14, Math.round(minDim * 0.026));
    targetCtx.strokeStyle = '#1e2432';
    targetCtx.lineWidth = 2;
    targetCtx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);
    targetCtx.fillStyle = '#cbd2de';
    targetCtx.font = `700 ${titlePx}px "Plus Jakarta Sans", sans-serif`;
    targetCtx.textAlign = 'center';
    targetCtx.fillText(tActive('utils.canvasPreviewTitle', { ratio: aspectLabel }), W / 2, H * 0.47);
    targetCtx.fillStyle = '#8ca3cf';
    targetCtx.font = `500 ${subPx}px "Plus Jakarta Sans", sans-serif`;
    targetCtx.fillText(tActive('utils.canvasPickVideo'), W / 2, H * 0.53);
  }
  targetCtx.restore();
}
