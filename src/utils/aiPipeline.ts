import { localizeServerMessage } from '../i18n/serverMessageLocalizer';
import { tActive } from '../i18n/translations';
import type {
  AiAspectRatio,
  AiRenderEngineMode,
  AiScene,
  AiTheme,
  AiTransitionStyle,
  AiVisualEffect,
  AiVoiceTrack,
  CaptionSettings,
  ExportFormat,
  ExportResolution,
  HookOverlaySettings,
} from '../types/clipper';
import { drawCaption, drawHookOverlay } from './canvasRenderer';
import {
  acquireMobileWakeLock,
  getMobileSafeExportDimensions,
  isAndroidDevice,
} from './mobilePlatform';
import { supportedExportMime } from './videoExporter';
import type { LocalAiTierId } from './localAiEngine';
import {
  audioBufferToWavBlob,
  isWebCodecsRenderSupported,
  mixTimelineAudioOffline,
  renderAiVideoWebCodecs,
} from './webcodecsRenderer';

export interface AiAspectRatioSpec {
  id: AiAspectRatio;
  label: string;
  shortDesc: string;
  platformHint: string;
  width: number;
  height: number;
  cssAspect: string;
  fileTag: string;
  previewW: number;
  previewH: number;
}

export const AI_ASPECT_RATIOS: AiAspectRatioSpec[] = [
  {
    id: '9:16',
    label: '9:16',
    shortDesc: 'Vertikal',
    platformHint: 'Shorts / TikTok / Reels',
    width: 720,
    height: 1280,
    cssAspect: '9 / 16',
    fileTag: '9x16',
    previewW: 144,
    previewH: 216,
  },
  {
    id: '16:9',
    label: '16:9',
    shortDesc: 'Landscape',
    platformHint: 'YouTube / Presentasi',
    width: 1280,
    height: 720,
    cssAspect: '16 / 9',
    fileTag: '16x9',
    previewW: 224,
    previewH: 126,
  },
  {
    id: '1:1',
    label: '1:1',
    shortDesc: 'Persegi',
    platformHint: 'Feed IG / Square',
    width: 1080,
    height: 1080,
    cssAspect: '1 / 1',
    fileTag: '1x1',
    previewW: 168,
    previewH: 168,
  },
  {
    id: '4:5',
    label: '4:5',
    shortDesc: 'Potret Feed',
    platformHint: 'IG / FB / LinkedIn',
    width: 864,
    height: 1080,
    cssAspect: '4 / 5',
    fileTag: '4x5',
    previewW: 160,
    previewH: 200,
  },
];

export const EXPORT_RESOLUTIONS: Array<{
  id: ExportResolution;
  label: string;
  tag: string;
  shortEdge: number;
  bitrate: number;
}> = [
  { id: '720p', label: '720p', tag: 'HD Cepat', shortEdge: 720, bitrate: 4_500_000 },
  { id: '1080p', label: '1080p', tag: 'Full HD', shortEdge: 1080, bitrate: 7_500_000 },
  { id: '2k', label: '2K', tag: 'QHD Tajam', shortEdge: 1440, bitrate: 12_000_000 },
  { id: '4k', label: '4K', tag: 'Ultra HD', shortEdge: 2160, bitrate: 20_000_000 },
];

export function getAiAspectRatioSpec(ratio?: AiAspectRatio): AiAspectRatioSpec {
  return AI_ASPECT_RATIOS.find((item) => item.id === ratio) || AI_ASPECT_RATIOS[0];
}

function evenDim(n: number): number {
  const r = Math.round(n);
  return r % 2 === 0 ? r : r + 1;
}

export function getExportDimensions(
  ratio: AiAspectRatio = '9:16',
  resolution: ExportResolution = '1080p'
): { width: number; height: number; bitrate: number; label: string } {
  const resMeta = EXPORT_RESOLUTIONS.find((r) => r.id === resolution) || EXPORT_RESOLUTIONS[1];
  const short = resMeta.shortEdge;
  if (ratio === '16:9') {
    return {
      width: evenDim((short * 16) / 9),
      height: evenDim(short),
      bitrate: resMeta.bitrate,
      label: resMeta.label,
    };
  }
  if (ratio === '1:1') {
    return {
      width: evenDim(short),
      height: evenDim(short),
      bitrate: resMeta.bitrate,
      label: resMeta.label,
    };
  }
  if (ratio === '4:5') {
    return {
      width: evenDim(short),
      height: evenDim((short * 5) / 4),
      bitrate: resMeta.bitrate,
      label: resMeta.label,
    };
  }
  return {
    width: evenDim(short),
    height: evenDim((short * 16) / 9),
    bitrate: resMeta.bitrate,
    label: resMeta.label,
  };
}

export interface RenderedSceneFrame {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  isCustom: boolean;
}

export interface TimelineSegment {
  index: number;
  scene: AiScene;
  frame: RenderedSceneFrame;
  voice: AiVoiceTrack | null;
  startSec: number;
  endSec: number;
  durationSec: number;
}

const THEME_PALETTES: Record<AiTheme, { bg1: string; bg2: string; accent: string; ink: string }> = {
  cinematic: { bg1: '#0a0d16', bg2: '#1a1118', accent: '#ff5436', ink: '#f8fafc' },
  editorial: { bg1: '#121316', bg2: '#1d212b', accent: '#c7ff55', ink: '#f3f5f8' },
  tech: { bg1: '#07111a', bg2: '#0e2236', accent: '#38bdf8', ink: '#f0f9ff' },
  minimal: { bg1: '#111215', bg2: '#181a20', accent: '#e2e8f0', ink: '#ffffff' },
};

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) {
      lines.push(line);
      line = w;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(tActive('utils.pipeLoadSceneFail')));
    img.src = src;
  });
}

export async function renderSceneFrame(
  scene: AiScene,
  index: number,
  total: number,
  theme: AiTheme,
  aspectRatio: AiAspectRatio = '9:16'
): Promise<RenderedSceneFrame> {
  const spec = getAiAspectRatioSpec(aspectRatio);
  const W = spec.width;
  const H = spec.height;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  if (scene.customImageUrl) {
    try {
      const img = await loadImage(scene.customImageUrl);
      const iw = img.naturalWidth || W;
      const ih = img.naturalHeight || H;
      const coverScale = Math.max(W / iw, H / ih);
      const dw = iw * coverScale;
      const dh = ih * coverScale;
      ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);

      const scrim = ctx.createLinearGradient(0, 0, 0, H);
      scrim.addColorStop(0, 'rgba(8, 9, 12, 0.35)');
      scrim.addColorStop(0.5, 'rgba(8, 9, 12, 0.12)');
      scrim.addColorStop(1, 'rgba(8, 9, 12, 0.72)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, W, H);

      return { canvas, dataUrl: canvas.toDataURL('image/jpeg', 0.85), isCustom: true };
    } catch {
      // Fallback to procedural render
    }
  }

  const pal = THEME_PALETTES[theme] || THEME_PALETTES.cinematic;
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, pal.bg1);
  grad.addColorStop(1, pal.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle geometric editorial grid & focal glow
  ctx.save();
  const radial = ctx.createRadialGradient(
    W * 0.5,
    H * 0.36,
    Math.min(W, H) * 0.05,
    W * 0.5,
    H * 0.36,
    Math.max(W, H) * 0.48
  );
  radial.addColorStop(0, `${pal.accent}24`);
  radial.addColorStop(1, 'transparent');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, W, H);

  const isLandscape = W > H;
  const padX = Math.round(W * 0.078);
  const maxTextW = W - padX * 2;
  const gridStepY = Math.max(96, Math.round(H / 8));

  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  for (let y = gridStepY; y < H - gridStepY * 0.5; y += gridStepY) {
    ctx.beginPath();
    ctx.moveTo(padX * 0.85, y);
    ctx.lineTo(W - padX * 0.85, y);
    ctx.stroke();
  }

  const tagSize = Math.max(18, Math.round(Math.min(W, H) * 0.03));
  const titleSize = isLandscape
    ? Math.round(H * 0.068)
    : Math.round(W * 0.068);
  const titleLineH = Math.round(titleSize * 1.28);
  const descSize = Math.max(20, Math.round(titleSize * 0.5));
  const descLineH = Math.round(descSize * 1.44);
  const tagY = Math.round(H * (isLandscape ? 0.16 : 0.12));
  const titleStartY = Math.round(H * (isLandscape ? 0.28 : 0.2));
  const maxTitleLines = isLandscape ? 3 : 4;
  const maxDescLines = isLandscape ? 3 : 5;

  // Scene index & timestamp label
  ctx.fillStyle = pal.accent;
  ctx.font = `700 ${tagSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText(
    tActive('utils.pipeSceneHeading', {
      idx: String(index + 1).padStart(2, '0'),
      total: String(total).padStart(2, '0'),
    }),
    padX,
    tagY
  );

  // Scene headline
  ctx.fillStyle = pal.ink;
  ctx.font = `800 ${titleSize}px "Plus Jakarta Sans", sans-serif`;
  const headlineLines = wrapLines(ctx, scene.visualTitle, maxTextW, maxTitleLines);
  headlineLines.forEach((ln, i) => {
    ctx.fillText(ln, padX, titleStartY + i * titleLineH);
  });

  // Visual prompt summary block
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.font = `500 ${descSize}px "Plus Jakarta Sans", sans-serif`;
  const descLines = wrapLines(ctx, scene.imagePrompt || scene.narration, maxTextW, maxDescLines);
  const descStartY = titleStartY + headlineLines.length * titleLineH + Math.round(H * 0.035);
  descLines.forEach((ln, i) => {
    ctx.fillText(ln, padX, descStartY + i * descLineH);
  });

  ctx.restore();
  return { canvas, dataUrl: canvas.toDataURL('image/jpeg', 0.85), isCustom: false };
}

export async function measureAudioDuration(url: string, fallbackSec: number): Promise<number> {
  try {
    const res = await fetch(url);
    const buf = await res.arrayBuffer();
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return fallbackSec;
    const ctx = new AC();
    try {
      const decoded = await ctx.decodeAudioData(buf);
      return Math.max(1.5, decoded.duration);
    } finally {
      ctx.close().catch(() => {});
    }
  } catch {
    return fallbackSec;
  }
}

export function buildTimeline(
  scenes: AiScene[],
  frames: RenderedSceneFrame[],
  voices: Array<AiVoiceTrack | null>
): TimelineSegment[] {
  const segments: TimelineSegment[] = [];
  let cursor = 0;
  for (let i = 0; i < scenes.length; i++) {
    const sc = scenes[i];
    const frame = frames[i];
    if (!frame) continue;
    const voice = voices[i] || null;
    const dur = Math.max(sc.durationSec || 5, voice ? voice.durationSec + 0.35 : 0);
    segments.push({
      index: i,
      scene: sc,
      frame,
      voice,
      startSec: cursor,
      endSec: cursor + dur,
      durationSec: dur,
    });
    cursor += dur;
  }
  return segments;
}

let vignetteSurface: HTMLCanvasElement | null = null;
function getVignetteSurface(W: number, H: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!vignetteSurface || vignetteSurface.width !== W || vignetteSurface.height !== H) {
    vignetteSurface = document.createElement('canvas');
    vignetteSurface.width = W;
    vignetteSurface.height = H;
    const vCtx = vignetteSurface.getContext('2d');
    if (vCtx) {
      const vig = vCtx.createRadialGradient(
        W / 2,
        H / 2,
        Math.min(W, H) * 0.26,
        W / 2,
        H / 2,
        Math.max(W, H) * 0.64
      );
      vig.addColorStop(0, 'transparent');
      vig.addColorStop(1, 'rgba(0,0,0,0.42)');
      vCtx.fillStyle = vig;
      vCtx.fillRect(0, 0, W, H);
    }
  }
  return vignetteSurface;
}

export function renderTimelineFrame(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  timeline: TimelineSegment[],
  sec: number,
  options: {
    visualEffect: AiVisualEffect;
    transitionStyle: AiTransitionStyle;
    includeCaptions: boolean;
    captionSettings: CaptionSettings;
    hookOverlay?: HookOverlaySettings;
    introTitle?: string;
  }
) {
  ctx.fillStyle = '#07090d';
  ctx.fillRect(0, 0, W, H);
  if (!timeline.length) return;

  const segIdx = Math.max(
    0,
    timeline.findIndex((s) => sec >= s.startSec && sec < s.endSec)
  );
  const seg = timeline[segIdx] || timeline[timeline.length - 1];
  const localT = Math.max(0, sec - seg.startSec);
  const norm = Math.min(1, localT / Math.max(0.1, seg.durationSec));
  const transDur = 0.45;
  const cachedVignette =
    options.visualEffect === 'cinematic' || options.visualEffect === 'kenburns'
      ? getVignetteSurface(W, H)
      : null;

  const drawFrameWithFx = (
    frameCanvas: HTMLCanvasElement,
    progress: number,
    alpha: number,
    offsetX = 0,
    extraScale = 1,
    offsetY = 0
  ) => {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    let scale = extraScale;
    let fxOffsetX = offsetX;
    let fxOffsetY = offsetY;
    let tiltRad = 0;

    const glitchGate = (sec % 1.2) < 0.36;
    const beatPhase = (sec % 0.9) / 0.9;
    const pulseAmt = Math.pow(Math.max(0, 1 - beatPhase * 1.45), 2);

    if (options.visualEffect === 'kenburns') {
      scale *= 1 + progress * 0.14;
      fxOffsetX += (progress - 0.5) * -(W * 0.035);
      fxOffsetY += (progress - 0.5) * -(H * 0.025);
    } else if (options.visualEffect === 'cinematic') {
      scale *= 1.03 + progress * 0.06;
    } else if (options.visualEffect === 'pulse') {
      scale *= 1 + pulseAmt * 0.075;
    } else if (options.visualEffect === 'pan_sweep') {
      scale *= 1.18;
      fxOffsetX += Math.sin(progress * Math.PI * 2) * (W * 0.065);
    } else if (options.visualEffect === 'handheld') {
      scale *= 1.1;
      fxOffsetX += Math.sin(sec * 3.1) * (W * 0.018) + Math.cos(sec * 4.5) * (W * 0.01);
      fxOffsetY += Math.cos(sec * 2.4) * (H * 0.012) + Math.sin(sec * 3.9) * (H * 0.007);
      tiltRad = Math.sin(sec * 2.1) * 0.018;
    } else if (options.visualEffect === 'vhs_retro') {
      const jitterSpike = (sec % 1.8) > 1.55 ? Math.sin(sec * 52) * (W * 0.012) : 0;
      scale *= 1.03;
      fxOffsetX += Math.sin(sec * 18) * (W * 0.003) + jitterSpike;
    } else if (options.visualEffect === 'glitch_rgb') {
      if (glitchGate) {
        scale *= 1.05;
        fxOffsetX += Math.sin(sec * 47) * (W * 0.018);
        fxOffsetY += Math.cos(sec * 37) * (H * 0.006);
      }
    }

    const dw = W * scale;
    const dh = H * scale;
    const drawX = (W - dw) / 2 + fxOffsetX;
    const drawY = (H - dh) / 2 + fxOffsetY;
    if (tiltRad !== 0) {
      ctx.save();
      ctx.translate(W / 2 + fxOffsetX, H / 2 + fxOffsetY);
      ctx.rotate(tiltRad);
      ctx.drawImage(frameCanvas, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    } else {
      ctx.drawImage(frameCanvas, drawX, drawY, dw, dh);
    }

    if (options.visualEffect === 'cinematic') {
      const sweepX = ((sec * 190) % (W + 360)) - 180;
      const sheen = ctx.createLinearGradient(sweepX - 110, 0, sweepX + 110, H);
      sheen.addColorStop(0, 'transparent');
      sheen.addColorStop(0.5, 'rgba(255, 200, 115, 0.16)');
      sheen.addColorStop(1, 'transparent');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, W, H);
      const barH = Math.round(H * 0.055);
      ctx.fillStyle = '#03050a';
      ctx.fillRect(0, 0, W, barH);
      ctx.fillRect(0, H - barH, W, barH);
    } else if (options.visualEffect === 'vhs_retro') {
      ctx.fillStyle = 'rgba(255, 168, 76, 0.09)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      const step = Math.max(4, Math.round(H / 160));
      for (let sy = 0; sy < H; sy += step * 2) {
        ctx.fillRect(0, sy, W, Math.max(1, Math.floor(step * 0.5)));
      }
      const scanY = ((sec * 210) % (H + 90)) - 45;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(0, scanY, W, Math.max(8, H * 0.02));
    } else if (options.visualEffect === 'glitch_rgb') {
      if (glitchGate) {
        const slices = [
          { y: H * 0.18, h: H * 0.08, dx: -W * 0.028, tint: 'rgba(34, 211, 238, 0.24)' },
          { y: H * 0.46, h: H * 0.09, dx: W * 0.032, tint: 'rgba(244, 63, 94, 0.26)' },
          { y: H * 0.72, h: H * 0.06, dx: -W * 0.022, tint: 'rgba(34, 211, 238, 0.2)' },
        ];
        for (const sl of slices) {
          const jitterDx = sl.dx * Math.sign(Math.sin(sec * 41 + sl.y));
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, sl.y, W, sl.h);
          ctx.clip();
          ctx.drawImage(frameCanvas, drawX + jitterDx, drawY, dw, dh);
          ctx.fillStyle = sl.tint;
          ctx.fillRect(0, sl.y, W, sl.h);
          ctx.restore();
        }
      }
    }

    if (cachedVignette || options.visualEffect === 'vhs_retro') {
      const v = cachedVignette || getVignetteSurface(W, H);
      if (v) ctx.drawImage(v, 0, 0, W, H);
    }
    ctx.restore();
  };

  if (options.transitionStyle !== 'none' && localT < transDur && segIdx > 0) {
    const prev = timeline[segIdx - 1];
    const p = localT / transDur;
    const ease = 1 - Math.pow(1 - p, 3);
    if (options.transitionStyle === 'fade') {
      drawFrameWithFx(prev.frame.canvas, 1, 1 - p);
      drawFrameWithFx(seg.frame.canvas, norm, p);
    } else if (options.transitionStyle === 'zoom') {
      drawFrameWithFx(prev.frame.canvas, 1, 1 - p, 0, 1 + p * 0.14);
      drawFrameWithFx(seg.frame.canvas, norm, p, 0, 0.94 + p * 0.06);
    } else if (options.transitionStyle === 'slide') {
      drawFrameWithFx(prev.frame.canvas, 1, 1, -W * ease);
      drawFrameWithFx(seg.frame.canvas, norm, 1, W * (1 - ease));
    } else if (options.transitionStyle === 'wipe_up') {
      drawFrameWithFx(prev.frame.canvas, 1, 1, 0, 1, -H * 0.12 * ease);
      const topY = Math.round(H * (1 - ease));
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, topY, W, H - topY);
      ctx.clip();
      drawFrameWithFx(seg.frame.canvas, norm, 1);
      ctx.restore();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.fillRect(0, topY - 2, W, 3);
    } else if (options.transitionStyle === 'whip_blur') {
      const whipEase = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      drawFrameWithFx(prev.frame.canvas, 1, 0.35, -W * whipEase - W * 0.06);
      drawFrameWithFx(prev.frame.canvas, 1, 1, -W * whipEase);
      drawFrameWithFx(seg.frame.canvas, norm, 0.35, W * (1 - whipEase) + W * 0.06);
      drawFrameWithFx(seg.frame.canvas, norm, 1, W * (1 - whipEase));
    } else if (options.transitionStyle === 'flash_white') {
      if (p < 0.5) {
        drawFrameWithFx(prev.frame.canvas, 1, 1);
      } else {
        const settle = (p - 0.5) / 0.5;
        drawFrameWithFx(seg.frame.canvas, norm, 1, 0, 1.07 - settle * 0.07);
      }
      const flashAlpha = (1 - Math.abs(p * 2 - 1)) * 0.92;
      ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    } else if (options.transitionStyle === 'iris_circle') {
      drawFrameWithFx(prev.frame.canvas, 1, 1);
      const radius = Math.hypot(W, H) * 0.55 * ease;
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, Math.max(1, radius), 0, Math.PI * 2);
      ctx.clip();
      drawFrameWithFx(seg.frame.canvas, norm, 1);
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, Math.max(1, radius), 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.stroke();
      ctx.restore();
    }
  } else {
    drawFrameWithFx(seg.frame.canvas, norm, 1);
  }

  if (options.includeCaptions && (seg.scene.captionText || seg.scene.narration)) {
    const cue = {
      start: seg.startSec,
      end: seg.endSec,
      text: seg.scene.captionText || seg.scene.narration,
    };
    drawCaption(sec, ctx, ctx.canvas, [cue], { ...options.captionSettings, showCaptions: true }, null);
  }

  if (options.hookOverlay?.enabled && options.introTitle) {
    drawHookOverlay(ctx, W, H, options.introTitle, sec, options.hookOverlay);
  }
}

export interface RenderAiVideoResult {
  blob: Blob;
  url: string;
  ext: string;
  durationSec: number;
  sizeBytes: number;
  renderMs: number;
  renderSpeedFactor: number;
  engineUsed: Exclude<AiRenderEngineMode, 'auto'>;
  codecLabel?: string;
}

function packJpegFramesBatch(chunks: Uint8Array[]): Uint8Array {
  let totalLen = 0;
  for (const c of chunks) totalLen += 4 + c.byteLength;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  let offset = 0;
  for (const c of chunks) {
    view.setUint32(offset, c.byteLength, true);
    offset += 4;
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

function canvasToJpegBytes(canvas: HTMLCanvasElement, quality = 0.88): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(tActive('utils.pipeJpegFail')));
          return;
        }
        blob
          .arrayBuffer()
          .then((ab) => resolve(new Uint8Array(ab)))
          .catch(reject);
      },
      'image/jpeg',
      quality
    );
  });
}

export async function renderAiVideoDesktopFfmpeg(params: {
  timeline: TimelineSegment[];
  aspectRatio?: AiAspectRatio;
  visualEffect: AiVisualEffect;
  transitionStyle: AiTransitionStyle;
  includeCaptions: boolean;
  captionSettings: CaptionSettings;
  hookOverlay?: HookOverlaySettings;
  introTitle?: string;
  audioGain: number;
  enhanceAudio: boolean;
  exportFormat: ExportFormat;
  exportResolution?: ExportResolution;
  localTierId?: LocalAiTierId;
  signal: AbortSignal;
  onProgress: (pct: number, sec: number, totalSec: number, speedFactor?: number) => void;
}): Promise<RenderAiVideoResult> {
  const {
    timeline,
    aspectRatio = '9:16',
    visualEffect,
    transitionStyle,
    includeCaptions,
    captionSettings,
    hookOverlay,
    introTitle,
    audioGain,
    enhanceAudio,
    exportFormat,
    exportResolution = '1080p',
    localTierId,
    signal,
    onProgress,
  } = params;

  const jpegQuality =
    localTierId === 'tier_pro_14b'
      ? 0.96
      : localTierId === 'tier_optimal_16g_4g'
        ? 0.92
        : localTierId === 'tier_compact_3b'
          ? 0.88
          : localTierId === 'tier_instant_builtin'
            ? 0.84
            : 0.9;

  const totalSec = timeline[timeline.length - 1]?.endSec || 0;
  if (!timeline.length || totalSec <= 0) {
    throw new Error(tActive('utils.pipeTimelineEmpty'));
  }

  const fps = 30;
  const dims = getMobileSafeExportDimensions(aspectRatio, exportResolution);
  const W = dims.width;
  const H = dims.height;
  const targetFormat = exportFormat === 'webm' ? 'webm' : 'mp4';

  const startedAt = performance.now();
  onProgress(2, 0, totalSec);

  const mixedAudio = await mixTimelineAudioOffline({
    timeline,
    totalSec,
    audioGain,
    enhanceAudio,
    sampleRate: 48000,
  });
  if (signal.aborted) throw new Error(tActive('utils.pipeRenderCancelled'));
  const wavBlob = audioBufferToWavBlob(mixedAudio);

  const sessRes = await fetch('/api/desktop/ffmpeg/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      width: W,
      height: H,
      fps,
      bitrate: dims.bitrate,
      format: targetFormat,
      ...(localTierId ? { tierId: localTierId } : {}),
    }),
    signal,
  });
  const sessJson = (await sessRes.json().catch(() => ({}))) as {
    sessionId?: string;
    codecLabel?: string;
    error?: string;
  };
  if (!sessRes.ok || !sessJson.sessionId) {
    throw new Error(
      sessJson.error ? localizeServerMessage(sessJson.error) : tActive('utils.pipeFfmpegStartFail')
    );
  }
  const sessionId = sessJson.sessionId;
  const codecLabel = sessJson.codecLabel || 'FFmpeg Desktop';

  try {
    const audioRes = await fetch(`/api/desktop/ffmpeg/session/${encodeURIComponent(sessionId)}/audio`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: wavBlob,
      signal,
    });
    if (!audioRes.ok) {
      const errBody = (await audioRes.json().catch(() => ({}))) as { error?: string };
      throw new Error(
        errBody.error ? localizeServerMessage(errBody.error) : tActive('utils.pipeFfmpegAudioFail')
      );
    }

    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { alpha: false })!;

    const totalFrames = Math.max(1, Math.ceil(totalSec * fps));
    const batch: Uint8Array[] = [];
    const BATCH_SIZE = 12;

    const flushBatch = async () => {
      if (!batch.length) return;
      const packed = packJpegFramesBatch(batch.splice(0, batch.length));
      const frameRes = await fetch(`/api/desktop/ffmpeg/session/${encodeURIComponent(sessionId)}/frames`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: packed as unknown as BodyInit,
        signal,
      });
      if (!frameRes.ok) {
        const errBody = (await frameRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(
          errBody.error ? localizeServerMessage(errBody.error) : tActive('utils.pipeFfmpegBatchFail')
        );
      }
    };

    for (let f = 0; f < totalFrames; f++) {
      if (signal.aborted) throw new Error(tActive('utils.pipeRenderCancelled'));
      const sec = Math.min(totalSec, f / fps);
      renderTimelineFrame(ctx, W, H, timeline, sec, {
        visualEffect,
        transitionStyle,
        includeCaptions,
        captionSettings,
        hookOverlay,
        introTitle,
      });

      const jpeg = await canvasToJpegBytes(canvas, jpegQuality);
      batch.push(jpeg);

      if (batch.length >= BATCH_SIZE || f === totalFrames - 1) {
        await flushBatch();
        const elapsedWallSec = Math.max(0.05, (performance.now() - startedAt) / 1000);
        const speedFactor = sec / elapsedWallSec;
        onProgress(Math.min(90, 5 + (f / totalFrames) * 85), sec, totalSec, speedFactor);
      }
    }

    onProgress(93, totalSec, totalSec);
    const finishRes = await fetch(`/api/desktop/ffmpeg/session/${encodeURIComponent(sessionId)}/finish`, {
      method: 'POST',
      signal,
    });
    const finishJson = (await finishRes.json().catch(() => ({}))) as {
      ext?: string;
      codecUsed?: string;
      error?: string;
    };
    if (!finishRes.ok) {
      throw new Error(
        finishJson.error ? localizeServerMessage(finishJson.error) : tActive('utils.pipeFfmpegFinishFail')
      );
    }

    onProgress(97, totalSec, totalSec);
    const resultRes = await fetch(`/api/desktop/ffmpeg/session/${encodeURIComponent(sessionId)}/result`, {
      signal,
    });
    if (!resultRes.ok) {
      throw new Error(tActive('utils.pipeFfmpegResultFail'));
    }
    const blob = await resultRes.blob();
    if (!blob.size) throw new Error(tActive('utils.pipeFfmpegEmpty'));

    const renderMs = performance.now() - startedAt;
    const renderSpeedFactor = totalSec / Math.max(0.05, renderMs / 1000);
    onProgress(100, totalSec, totalSec, renderSpeedFactor);

    return {
      blob,
      url: URL.createObjectURL(blob),
      ext: finishJson.ext || targetFormat,
      durationSec: totalSec,
      sizeBytes: blob.size,
      renderMs,
      renderSpeedFactor,
      engineUsed: 'desktop_ffmpeg',
      codecLabel: finishJson.codecUsed || codecLabel,
    };
  } catch (err) {
    fetch(`/api/desktop/ffmpeg/session/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    }).catch(() => {});
    throw err;
  }
}

async function renderAiVideoMediaRecorder(params: {
  timeline: TimelineSegment[];
  aspectRatio?: AiAspectRatio;
  visualEffect: AiVisualEffect;
  transitionStyle: AiTransitionStyle;
  includeCaptions: boolean;
  captionSettings: CaptionSettings;
  hookOverlay?: HookOverlaySettings;
  introTitle?: string;
  audioGain: number;
  enhanceAudio: boolean;
  exportFormat: ExportFormat;
  exportResolution?: ExportResolution;
  signal: AbortSignal;
  onProgress: (pct: number, sec: number, totalSec: number, speedFactor?: number) => void;
}): Promise<RenderAiVideoResult> {
  const {
    timeline,
    aspectRatio = '9:16',
    visualEffect,
    transitionStyle,
    includeCaptions,
    captionSettings,
    hookOverlay,
    introTitle,
    audioGain,
    enhanceAudio,
    exportFormat,
    exportResolution = '1080p',
    signal,
    onProgress,
  } = params;

  const totalSec = timeline[timeline.length - 1]?.endSec || 0;
  if (!timeline.length || totalSec <= 0) {
    throw new Error(tActive('utils.pipeTimelineEmpty'));
  }
  const mime = supportedExportMime(exportFormat);
  if (!mime) throw new Error(tActive('utils.pipeRecorderUnsupported'));

  const dims = getMobileSafeExportDimensions(aspectRatio, exportResolution);
  const canvas = document.createElement('canvas');
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const actx = AC ? new AC() : null;
  const dest = actx ? actx.createMediaStreamDestination() : null;

  if (actx && dest) {
    if (actx.state === 'suspended') await actx.resume();
    const masterGain = actx.createGain();
    masterGain.gain.value = Math.max(0.3, Math.min(2, audioGain));

    if (enhanceAudio) {
      const highpass = actx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 80;
      highpass.Q.value = 0.7;

      const warmth = actx.createBiquadFilter();
      warmth.type = 'lowshelf';
      warmth.frequency.value = 180;
      warmth.gain.value = 1.1;

      const presence = actx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 3000;
      presence.Q.value = 1.1;
      presence.gain.value = 2.4;

      const comp = actx.createDynamicsCompressor();
      comp.threshold.value = -20;
      comp.knee.value = 12;
      comp.ratio.value = 3.2;
      comp.attack.value = 0.008;
      comp.release.value = 0.16;

      const makeup = actx.createGain();
      makeup.gain.value = 1.14;

      const limiter = actx.createDynamicsCompressor();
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
      limiter.connect(dest);
    } else {
      masterGain.connect(dest);
    }

    const baseTime = actx.currentTime + 0.08;
    for (const seg of timeline) {
      if (!seg.voice?.url) continue;
      try {
        const res = await fetch(seg.voice.url);
        const raw = await res.arrayBuffer();
        const decoded = await actx.decodeAudioData(raw);
        const src = actx.createBufferSource();
        src.buffer = decoded;

        const clipGain = actx.createGain();
        const t0 = baseTime + seg.startSec;
        const dur = Math.max(0.05, decoded.duration);
        const fade = Math.min(0.018, dur * 0.2);
        clipGain.gain.setValueAtTime(0.0001, t0);
        clipGain.gain.linearRampToValueAtTime(1, t0 + fade);
        clipGain.gain.setValueAtTime(1, Math.max(t0 + fade, t0 + dur - fade));
        clipGain.gain.linearRampToValueAtTime(0.0001, t0 + dur);

        src.connect(clipGain);
        clipGain.connect(masterGain);
        src.start(t0);
      } catch {
        // Skip broken voice track cleanly
      }
    }
  }

  const stream = canvas.captureStream(30);
  if (dest) {
    dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  }

  let recorder: MediaRecorder;
  const targetBps = isAndroidDevice() ? Math.min(dims.bitrate, 5_500_000) : dims.bitrate;
  try {
    recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: targetBps });
  } catch {
    try {
      recorder = new MediaRecorder(stream, { mimeType: mime });
    } catch {
      recorder = new MediaRecorder(stream);
    }
  }
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const startedAt = performance.now();
  const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  const releaseWakeLock = await acquireMobileWakeLock();

  return new Promise((resolve, reject) => {
    let active = true;
    let intervalId = 0;

    const cleanup = () => {
      active = false;
      releaseWakeLock();
      clearInterval(intervalId);
      signal.removeEventListener('abort', handleAbort);
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      if (actx) actx.close().catch(() => {});
    };

    const handleAbort = () => {
      cleanup();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {}
      }
      reject(new Error(tActive('utils.pipeRenderCancelled')));
    };

    signal.addEventListener('abort', handleAbort, { once: true });

    recorder.onerror = () => {
      cleanup();
      reject(new Error(tActive('utils.pipeRecorderFail')));
    };

    recorder.onstop = () => {
      cleanup();
      if (signal.aborted) {
        reject(new Error(tActive('utils.pipeRenderCancelled')));
        return;
      }
      const blob = new Blob(chunks, { type: mime.split(';')[0] });
      if (!blob.size) {
        reject(new Error(tActive('utils.pipeRenderEmpty')));
        return;
      }
      const renderMs = performance.now() - startedAt;
      const renderSpeedFactor = totalSec / Math.max(0.05, renderMs / 1000);
      resolve({
        blob,
        url: URL.createObjectURL(blob),
        ext,
        durationSec: totalSec,
        sizeBytes: blob.size,
        renderMs,
        renderSpeedFactor,
        engineUsed: 'realtime_recorder',
        codecLabel: 'MediaRecorder 1x',
      });
    };

    recorder.start(250);
    const t0 = performance.now();
    let lastProgressAt = 0;

    intervalId = window.setInterval(() => {
      if (!active) return;
      const now = performance.now();
      const elapsed = (now - t0) / 1000;
      const sec = Math.min(totalSec, elapsed);
      renderTimelineFrame(ctx, dims.width, dims.height, timeline, sec, {
        visualEffect,
        transitionStyle,
        includeCaptions,
        captionSettings,
        hookOverlay,
        introTitle,
      });
      if (now - lastProgressAt >= 200) {
        lastProgressAt = now;
        const speedFactor = sec / Math.max(0.05, elapsed);
        onProgress(Math.min(99, (sec / totalSec) * 100), sec, totalSec, speedFactor);
      }
      if (elapsed >= totalSec + 0.15) {
        active = false;
        clearInterval(intervalId);
        onProgress(99, totalSec, totalSec, 1);
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {}
        }
      }
    }, 33);
  });
}

export async function renderAiVideo(params: {
  timeline: TimelineSegment[];
  aspectRatio?: AiAspectRatio;
  visualEffect: AiVisualEffect;
  transitionStyle: AiTransitionStyle;
  includeCaptions: boolean;
  captionSettings: CaptionSettings;
  hookOverlay?: HookOverlaySettings;
  introTitle?: string;
  audioGain: number;
  enhanceAudio: boolean;
  exportFormat: ExportFormat;
  exportResolution?: ExportResolution;
  renderEngineMode?: AiRenderEngineMode;
  isDesktop?: boolean;
  ffmpegAvailable?: boolean;
  localTierId?: LocalAiTierId;
  signal: AbortSignal;
  onProgress: (pct: number, sec: number, totalSec: number, speedFactor?: number) => void;
}): Promise<RenderAiVideoResult> {
  const mode = params.renderEngineMode || 'auto';
  const aspectRatio = params.aspectRatio || '9:16';
  const exportResolution = params.exportResolution || '1080p';

  if (mode === 'desktop_ffmpeg' || (mode === 'auto' && params.isDesktop && params.ffmpegAvailable)) {
    try {
      return await renderAiVideoDesktopFfmpeg({ ...params, aspectRatio, exportResolution });
    } catch (err) {
      if (params.signal.aborted || mode === 'desktop_ffmpeg') throw err;
    }
  }

  if (mode === 'webcodecs_turbo' || (mode === 'auto' && isWebCodecsRenderSupported())) {
    try {
      return await renderAiVideoWebCodecs({ ...params, aspectRatio, exportResolution });
    } catch (err) {
      if (params.signal.aborted || mode === 'webcodecs_turbo') throw err;
    }
  }

  return renderAiVideoMediaRecorder({ ...params, aspectRatio, exportResolution });
}
