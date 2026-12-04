import { tActive } from '../i18n/translations';
import type { NormalizedCropRect } from '../types/clipper';

interface BrowserFaceDetection {
  boundingBox: DOMRectReadOnly;
}

interface BrowserFaceDetector {
  detect(image: HTMLCanvasElement | HTMLVideoElement): Promise<BrowserFaceDetection[]>;
}

let cachedFaceCanvas: HTMLCanvasElement | null = null;
let cachedFaceCtx: CanvasRenderingContext2D | null = null;

function getFaceSampleCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D | null } {
  if (!cachedFaceCanvas) {
    cachedFaceCanvas = document.createElement('canvas');
    cachedFaceCanvas.width = 96;
    cachedFaceCanvas.height = 54;
    cachedFaceCtx = cachedFaceCanvas.getContext('2d', { willReadFrequently: true });
  }
  return { canvas: cachedFaceCanvas, ctx: cachedFaceCtx };
}

function getBrowserFaceDetector(): BrowserFaceDetector | null {
  try {
    const WinFace = (window as unknown as {
      FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => BrowserFaceDetector;
    }).FaceDetector;
    if (typeof WinFace === 'function') {
      return new WinFace({ fastMode: true, maxDetectedFaces: 4 });
    }
  } catch {
    // Shape Detection API unavailable in this browser
  }
  return null;
}

function isSkinToneRgb(r: number, g: number, b: number): boolean {
  if (r < 55 || g < 35 || b < 20) return false;
  // YCbCr skin-tone chrominance bounds covering diverse skin tones under studio lighting
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 42 && cb >= 77 && cb <= 129 && cr >= 132 && cr <= 176 && r > g && r - b >= 12;
}

export interface SpeakerSplitResult {
  leftX: number;
  rightX: number;
  confidence: number;
}

/**
 * Estimates horizontal centers for a 2-speaker podcast/interview frame
 * using skin-tone clustering + upper-frame edge density across left/right halves.
 */
export function detectSpeakerSplitSync(video: HTMLVideoElement): SpeakerSplitResult {
  const fallback: SpeakerSplitResult = { leftX: 0.27, rightX: 0.73, confidence: 0.3 };
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return fallback;

  const { canvas, ctx } = getFaceSampleCanvas();
  if (!ctx) return fallback;

  try {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const w = canvas.width;
    const h = canvas.height;
    const data = ctx.getImageData(0, 0, w, h).data;

    let lSumX = 0;
    let lWeight = 0;
    let rSumX = 0;
    let rWeight = 0;

    // Speakers typically sit between y = 12%..78%
    const yStart = Math.floor(h * 0.12);
    const yEnd = Math.floor(h * 0.78);
    const midX = Math.floor(w / 2);

    for (let y = yStart; y < yEnd; y++) {
      // Favor upper-middle region where faces sit
      const verticalBias = y < h * 0.52 ? 1.5 : 0.8;
      for (let x = 2; x < w - 2; x++) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const nx = x / (w - 1);

        let weight = 0;
        if (isSkinToneRgb(r, g, b)) {
          weight = 3.2 * verticalBias;
        } else {
          // Subtle horizontal gradient fallback so silhouettes still guide framing
          const prevIdx = (y * w + (x - 1)) * 4;
          const lumNow = r * 0.3 + g * 0.59 + b * 0.11;
          const lumPrev = data[prevIdx] * 0.3 + data[prevIdx + 1] * 0.59 + data[prevIdx + 2] * 0.11;
          const grad = Math.abs(lumNow - lumPrev);
          if (grad > 22) weight = 0.35 * verticalBias;
        }

        if (weight > 0) {
          if (x < midX - 2) {
            lSumX += nx * weight;
            lWeight += weight;
          } else if (x > midX + 2) {
            rSumX += nx * weight;
            rWeight += weight;
          }
        }
      }
    }

    const leftX =
      lWeight > 18 ? Math.max(0.14, Math.min(0.42, lSumX / lWeight)) : 0.27;
    const rightX =
      rWeight > 18 ? Math.max(0.58, Math.min(0.86, rSumX / rWeight)) : 0.73;
    const confidence = Math.min(1, (lWeight + rWeight) / 240);
    return { leftX, rightX, confidence };
  } catch {
    return fallback;
  }
}

/**
 * Estimates horizontal face/subject focus (0.15..0.85) to bias motion tracking toward speakers.
 */
export function detectFaceBiasXSync(frame: Uint8ClampedArray, w: number, h: number): number | null {
  let sumX = 0;
  let weightSum = 0;
  const yStart = Math.floor(h * 0.1);
  const yEnd = Math.floor(h * 0.65);

  for (let y = yStart; y < yEnd; y++) {
    for (let x = 2; x < w - 2; x++) {
      const idx = (y * w + x) * 4;
      if (isSkinToneRgb(frame[idx], frame[idx + 1], frame[idx + 2])) {
        const wgt = y < h * 0.45 ? 1.4 : 1.0;
        sumX += (x / (w - 1)) * wgt;
        weightSum += wgt;
      }
    }
  }
  if (weightSum < 8) return null;
  return Math.max(0.15, Math.min(0.85, sumX / weightSum));
}

/**
 * Auto-detects the webcam/facecam region on a gaming stream frame.
 * Combines Chromium FaceDetector (when available) with corner face/skin cluster analysis.
 */
export async function detectGamingFacecamBox(video: HTMLVideoElement): Promise<{
  facecam: NormalizedCropRect;
  gameplay: NormalizedCropRect;
  cornerLabel: string;
}> {
  const defaultTopLeft: NormalizedCropRect = { x: 0.02, y: 0.04, w: 0.28, h: 0.34 };
  const defaultGameplay: NormalizedCropRect = { x: 0, y: 0, w: 1, h: 1 };

  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    return { facecam: defaultTopLeft, gameplay: defaultGameplay, cornerLabel: tActive('face.cornerTLDefault') };
  }

  // 1. Try native Shape Detection FaceDetector when supported
  const detector = getBrowserFaceDetector();
  if (detector) {
    try {
      const detCanvas = document.createElement('canvas');
      detCanvas.width = Math.min(640, video.videoWidth);
      detCanvas.height = Math.max(
        180,
        Math.round((detCanvas.width * video.videoHeight) / Math.max(1, video.videoWidth))
      );
      const dCtx = detCanvas.getContext('2d');
      if (dCtx) {
        dCtx.drawImage(video, 0, 0, detCanvas.width, detCanvas.height);
        const faces = await detector.detect(detCanvas);
        if (faces.length > 0) {
          const best = faces.sort(
            (a, b) =>
              b.boundingBox.width * b.boundingBox.height -
              a.boundingBox.width * a.boundingBox.height
          )[0];
          const bb = best.boundingBox;
          const cx = (bb.x + bb.width / 2) / detCanvas.width;
          const cy = (bb.y + bb.height / 2) / detCanvas.height;
          const boxW = Math.max(0.22, Math.min(0.42, (bb.width / detCanvas.width) * 2.5));
          const boxH = Math.max(0.26, Math.min(0.48, (bb.height / detCanvas.height) * 2.35));
          const x = Math.max(0, Math.min(1 - boxW, cx - boxW / 2));
          const y = Math.max(0, Math.min(1 - boxH, cy - boxH * 0.44));
          const cornerLabel = tActive('face.cornerFaceDetector', {
            vert: cy < 0.5 ? tActive('face.topHalf') : tActive('face.bottomHalf'),
            horiz: cx < 0.5 ? tActive('face.leftHalf') : tActive('face.rightHalf'),
          });
          return {
            facecam: {
              x: Math.round(x * 1000) / 1000,
              y: Math.round(y * 1000) / 1000,
              w: Math.round(boxW * 1000) / 1000,
              h: Math.round(boxH * 1000) / 1000,
            },
            gameplay: defaultGameplay,
            cornerLabel,
          };
        }
      }
    } catch {
      // Fall back to chrominance corner scan
    }
  }

  // 2. Fallback: YCbCr skin density check across 4 corner webcam quadrants + centered top
  const { canvas, ctx } = getFaceSampleCanvas();
  if (!ctx) {
    return { facecam: defaultTopLeft, gameplay: defaultGameplay, cornerLabel: tActive('face.cornerTL') };
  }

  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const w = canvas.width;
  const h = canvas.height;
  const data = ctx.getImageData(0, 0, w, h).data;

  const candidates: Array<{ label: string; rect: NormalizedCropRect }> = [
    { label: tActive('face.cornerTL'), rect: { x: 0.02, y: 0.04, w: 0.28, h: 0.34 } },
    { label: tActive('face.cornerTR'), rect: { x: 0.7, y: 0.04, w: 0.28, h: 0.34 } },
    { label: tActive('face.cornerBL'), rect: { x: 0.02, y: 0.6, w: 0.28, h: 0.34 } },
    { label: tActive('face.cornerBR'), rect: { x: 0.7, y: 0.6, w: 0.28, h: 0.34 } },
  ];

  let bestCand = candidates[0];
  let bestScore = -1;

  for (const cand of candidates) {
    const x0 = Math.floor(cand.rect.x * w);
    const y0 = Math.floor(cand.rect.y * h);
    const x1 = Math.min(w - 1, Math.ceil((cand.rect.x + cand.rect.w) * w));
    const y1 = Math.min(h - 1, Math.ceil((cand.rect.y + cand.rect.h) * h));
    let skinHits = 0;
    let total = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = (y * w + x) * 4;
        total++;
        if (isSkinToneRgb(data[idx], data[idx + 1], data[idx + 2])) skinHits++;
      }
    }
    const density = total > 0 ? skinHits / total : 0;
    if (density > bestScore) {
      bestScore = density;
      bestCand = cand;
    }
  }

  return {
    facecam: bestCand.rect,
    gameplay: defaultGameplay,
    cornerLabel: tActive('face.cornerWithTag', {
      corner: bestCand.label,
      tag: bestScore > 0.04 ? tActive('face.detectedTag') : tActive('face.defaultTag'),
    }),
  };
}
