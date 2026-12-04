import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Film, Loader2 } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type {
  AiAspectRatio,
  AiTheme,
  AiTransitionStyle,
  AiVisualEffect,
  CaptionSettings,
  SubtitleCue,
  SubtitleStyleId,
} from '../types/clipper';
import { getAiAspectRatioSpec, type RenderedSceneFrame } from '../utils/aiPipeline';
import { drawCaption } from '../utils/canvasRenderer';
import {
  STYLE_OPTIONS,
  ensureFontLoaded,
  type CaptionStylePreset,
} from '../utils/fontCatalog';

// Shared 24fps preview clock to animate all visible preview canvases cleanly on a single RAF loop
type TickListener = (sec: number) => void;
const tickListeners = new Set<TickListener>();
let sharedRafId = 0;
let sharedLastDrawMs = 0;
let sharedStartMs = 0;

function startSharedLoopIfNeeded() {
  if (typeof window === 'undefined' || sharedRafId || tickListeners.size === 0) return;
  if (!sharedStartMs) sharedStartMs = performance.now();

  const loop = (now: number) => {
    if (tickListeners.size === 0) {
      sharedRafId = 0;
      return;
    }
    sharedRafId = window.requestAnimationFrame(loop);
    if (!document.hidden && now - sharedLastDrawMs >= 38) {
      sharedLastDrawMs = now;
      const sec = (now - sharedStartMs) / 1000;
      tickListeners.forEach((cb) => {
        try {
          cb(sec);
        } catch {
          // Isolate a single canvas draw error so all other preview clocks keep running
        }
      });
    }
  };
  sharedRafId = window.requestAnimationFrame(loop);
}

function subscribePreviewClock(cb: TickListener): () => void {
  tickListeners.add(cb);
  if (!sharedStartMs && typeof performance !== 'undefined') {
    sharedStartMs = performance.now();
  }
  try {
    const initialSec =
      typeof performance !== 'undefined' && sharedStartMs
        ? (performance.now() - sharedStartMs) / 1000
        : 0;
    cb(initialSec);
  } catch {
    // ignore initial frame error
  }
  startSharedLoopIfNeeded();
  return () => {
    tickListeners.delete(cb);
    if (tickListeners.size === 0 && sharedRafId) {
      window.cancelAnimationFrame(sharedRafId);
      sharedRafId = 0;
    }
  };
}

const SAMPLE_PALETTES: Record<
  AiTheme,
  {
    aTop: string;
    aBot: string;
    aAccent: string;
    bTop: string;
    bBot: string;
    bAccent: string;
  }
> = {
  cinematic: {
    aTop: '#16111c',
    aBot: '#2d1820',
    aAccent: '#ff6b00',
    bTop: '#0b182b',
    bBot: '#132d46',
    bAccent: '#38bdf8',
  },
  editorial: {
    aTop: '#14171d',
    aBot: '#212832',
    aAccent: '#c7ff55',
    bTop: '#1c1824',
    bBot: '#2b2438',
    bAccent: '#ffe45c',
  },
  tech: {
    aTop: '#071321',
    aBot: '#0f2842',
    aAccent: '#38bdf8',
    bTop: '#0c1a2a',
    bBot: '#10343a',
    bAccent: '#34d399',
  },
  minimal: {
    aTop: '#12151c',
    aBot: '#202632',
    aAccent: '#e2e8f0',
    bTop: '#181b24',
    bBot: '#272c3a',
    bAccent: '#c7ff55',
  },
};

function createSampleScenePair(
  W: number,
  H: number,
  theme: AiTheme,
  labels: { tag1: string; title1: string; tag2: string; title2: string }
): [HTMLCanvasElement, HTMLCanvasElement] {
  const pal = SAMPLE_PALETTES[theme] || SAMPLE_PALETTES.cinematic;
  const makeScene = (
    topColor: string,
    botColor: string,
    accent: string,
    tag: string,
    title: string,
    variant: 'horizon' | 'city'
  ) => {
    const cvs = document.createElement('canvas');
    cvs.width = W;
    cvs.height = H;
    const ctx = cvs.getContext('2d', { alpha: false })!;

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, topColor);
    grad.addColorStop(1, botColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Glow focal orb so zoom, pan, shake, and transitions read clearly
    const cx = variant === 'horizon' ? W * 0.54 : W * 0.46;
    const cy = variant === 'horizon' ? H * 0.43 : H * 0.39;
    const radial = ctx.createRadialGradient(cx, cy, 4, cx, cy, W * 0.72);
    radial.addColorStop(0, `${accent}99`);
    radial.addColorStop(0.5, `${accent}36`);
    radial.addColorStop(1, 'transparent');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, W, H);

    // High-contrast geometric focal subject & grid lines so every camera motion is unmistakable
    ctx.save();
    if (variant === 'horizon') {
      ctx.fillStyle = `${accent}44`;
      ctx.strokeStyle = `${accent}cc`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(W * 0.5, H * 0.45, W * 0.21, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Inner crisp core
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.beginPath();
      ctx.arc(W * 0.5, H * 0.45, W * 0.09, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(7, 10, 18, 0.82)';
      ctx.beginPath();
      ctx.moveTo(0, H * 0.78);
      ctx.lineTo(W * 0.34, H * 0.55);
      ctx.lineTo(W * 0.62, H * 0.67);
      ctx.lineTo(W, H * 0.49);
      ctx.lineTo(W, H);
      ctx.lineTo(0, H);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.strokeStyle = `${accent}bb`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(W * 0.5, H * 0.27);
      ctx.lineTo(W * 0.68, H * 0.42);
      ctx.lineTo(W * 0.5, H * 0.57);
      ctx.lineTo(W * 0.32, H * 0.42);
      ctx.closePath();
      ctx.fillStyle = `${accent}33`;
      ctx.fill();
      ctx.stroke();

      const bars = [0.24, 0.38, 0.3, 0.46, 0.34];
      bars.forEach((hRatio, idx) => {
        const bw = W / 6;
        const bx = idx * (W / 5) + 4;
        const bh = H * hRatio;
        ctx.fillStyle = idx % 2 === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(8,14,28,0.8)';
        ctx.fillRect(bx, H - bh, bw, bh);
        ctx.fillStyle = `${accent}88`;
        ctx.fillRect(bx + 3, H - bh + 5, bw - 6, 3);
      });
    }

    // Crisp perspective reference markers (top-left/right brackets & vertical rule lines)
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    for (let y = 36; y < H; y += 36) {
      ctx.beginPath();
      ctx.moveTo(10, y);
      ctx.lineTo(W - 10, y);
      ctx.stroke();
    }
    for (let x = 24; x < W; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 60);
      ctx.lineTo(x, H - 16);
      ctx.stroke();
    }

    ctx.fillStyle = accent;
    ctx.font = '700 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(tag, 12, 26);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 16px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(title, 12, 48);
    ctx.restore();
    return cvs;
  };

  return [
    makeScene(pal.aTop, pal.aBot, pal.aAccent, labels.tag1, labels.title1, 'horizon'),
    makeScene(pal.bTop, pal.bBot, pal.bAccent, labels.tag2, labels.title2, 'city'),
  ];
}

function drawVignetteOverlay(ctx: CanvasRenderingContext2D, W: number, H: number, strength = 0.5) {
  const vig = ctx.createRadialGradient(W / 2, H / 2, W * 0.2, W / 2, H / 2, H * 0.65);
  vig.addColorStop(0, 'transparent');
  vig.addColorStop(1, `rgba(0, 0, 0, ${strength})`);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
}

const VISUAL_EFFECT_ITEMS: Array<{ id: AiVisualEffect }> = [
  { id: 'kenburns' },
  { id: 'cinematic' },
  { id: 'pulse' },
  { id: 'pan_sweep' },
  { id: 'handheld' },
  { id: 'vhs_retro' },
  { id: 'glitch_rgb' },
  { id: 'none' },
];

const TRANSITION_ITEMS: Array<{ id: AiTransitionStyle }> = [
  { id: 'fade' },
  { id: 'zoom' },
  { id: 'slide' },
  { id: 'wipe_up' },
  { id: 'whip_blur' },
  { id: 'flash_white' },
  { id: 'iris_circle' },
  { id: 'none' },
];

interface VisualEffectPreviewGridProps {
  value: AiVisualEffect;
  onChange: (fx: AiVisualEffect) => void;
  theme: AiTheme;
  aspectRatio?: AiAspectRatio;
  customFrames?: RenderedSceneFrame[];
}

export function VisualEffectPreviewGrid({
  value,
  onChange,
  theme,
  aspectRatio = '9:16',
  customFrames,
}: VisualEffectPreviewGridProps) {
  const { t } = useTranslation();
  const canvasRefs = useRef<Partial<Record<AiVisualEffect, HTMLCanvasElement | null>>>({});
  const spec = getAiAspectRatioSpec(aspectRatio);
  const W = spec.previewW;
  const H = spec.previewH;

  const sceneLabels = useMemo(
    () => ({
      tag1: t('ai.sceneSampleTag1'),
      title1: t('ai.sceneSampleTitle1'),
      tag2: t('ai.sceneSampleTag2'),
      title2: t('ai.sceneSampleTitle2'),
    }),
    [t]
  );

  const samplePair = useMemo(() => {
    if (typeof document === 'undefined') return null;
    if (customFrames && customFrames.length > 0 && customFrames[0]?.canvas) {
      return [customFrames[0].canvas, customFrames[1]?.canvas || customFrames[0].canvas] as [
        HTMLCanvasElement,
        HTMLCanvasElement,
      ];
    }
    return createSampleScenePair(W, H, theme, sceneLabels);
  }, [theme, customFrames, W, H, sceneLabels]);

  useEffect(() => {
    if (!samplePair) return;
    const baseFrame = samplePair[0];

    return subscribePreviewClock((sec) => {
      const cycleT = (sec % 2.6) / 2.6;
      for (const item of VISUAL_EFFECT_ITEMS) {
        const cvs = canvasRefs.current[item.id];
        if (!cvs) continue;
        const ctx = cvs.getContext('2d', { alpha: false });
        if (!ctx) continue;

        ctx.fillStyle = '#070e20';
        ctx.fillRect(0, 0, W, H);
        ctx.save();

        let scale = 1;
        let offsetX = 0;
        let offsetY = 0;
        let tiltRad = 0;

        const glitchGate = (sec % 1.15) < 0.42;
        const beatPhase = (sec % 0.85) / 0.85;
        const pulseAmt = Math.pow(Math.max(0, 1 - beatPhase * 1.45), 2);

        if (item.id === 'kenburns') {
          const ease = 0.5 - 0.5 * Math.cos(cycleT * Math.PI * 2);
          scale = 1.02 + ease * 0.24;
          offsetX = (ease - 0.5) * -14;
          offsetY = (ease - 0.5) * -10;
        } else if (item.id === 'cinematic') {
          const ease = 0.5 - 0.5 * Math.cos(cycleT * Math.PI * 2);
          scale = 1.04 + ease * 0.08;
        } else if (item.id === 'pulse') {
          scale = 1.01 + pulseAmt * 0.16;
        } else if (item.id === 'pan_sweep') {
          scale = 1.28;
          offsetX = Math.sin(cycleT * Math.PI * 2) * 18;
        } else if (item.id === 'handheld') {
          scale = 1.18;
          offsetX = Math.sin(sec * 3.6) * 6.5 + Math.cos(sec * 5.2) * 3.5;
          offsetY = Math.cos(sec * 2.8) * 5 + Math.sin(sec * 4.4) * 3;
          tiltRad = Math.sin(sec * 2.4) * 0.042;
        } else if (item.id === 'vhs_retro') {
          const jitterSpike = (sec % 1.7) > 1.45 ? Math.sin(sec * 55) * 4.5 : 0;
          scale = 1.04;
          offsetX = Math.sin(sec * 18) * 0.8 + jitterSpike;
        } else if (item.id === 'glitch_rgb') {
          if (glitchGate) {
            scale = 1.08;
            offsetX = Math.sin(sec * 48) * 6;
            offsetY = Math.cos(sec * 37) * 2.5;
          }
        }

        const coverScale = Math.max(W / (baseFrame.width || W), H / (baseFrame.height || H));
        const dw = (baseFrame.width || W) * coverScale * scale;
        const dh = (baseFrame.height || H) * coverScale * scale;
        const drawX = (W - dw) / 2 + offsetX;
        const drawY = (H - dh) / 2 + offsetY;

        if (tiltRad !== 0) {
          ctx.save();
          ctx.translate(W / 2 + offsetX, H / 2 + offsetY);
          ctx.rotate(tiltRad);
          ctx.drawImage(baseFrame, -dw / 2, -dh / 2, dw, dh);
          ctx.restore();
        } else {
          ctx.drawImage(baseFrame, drawX, drawY, dw, dh);
        }

        if (item.id === 'cinematic') {
          drawVignetteOverlay(ctx, W, H, 0.56);
          const sweepX = ((sec * 64) % (W + 140)) - 70;
          const sheen = ctx.createLinearGradient(sweepX - 38, 0, sweepX + 38, H);
          sheen.addColorStop(0, 'transparent');
          sheen.addColorStop(0.5, 'rgba(255, 200, 115, 0.28)');
          sheen.addColorStop(1, 'transparent');
          ctx.fillStyle = sheen;
          ctx.fillRect(0, 0, W, H);
          // Classic cinema letterbox bars
          ctx.fillStyle = '#03050a';
          ctx.fillRect(0, 0, W, 16);
          ctx.fillRect(0, H - 16, W, 16);
        } else if (item.id === 'kenburns') {
          drawVignetteOverlay(ctx, W, H, 0.36);
        } else if (item.id === 'pulse') {
          if (pulseAmt > 0.05) {
            ctx.strokeStyle = `rgba(199, 255, 85, ${(pulseAmt * 0.55).toFixed(2)})`;
            ctx.lineWidth = 3;
            ctx.strokeRect(4, 4, W - 8, H - 8);
          }
        } else if (item.id === 'vhs_retro') {
          ctx.fillStyle = 'rgba(255, 165, 70, 0.12)';
          ctx.fillRect(0, 0, W, H);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
          const scanShift = Math.floor(sec * 24) % 4;
          for (let sy = scanShift; sy < H; sy += 4) {
            ctx.fillRect(0, sy, W, 1.5);
          }
          const barY = ((sec * 78) % (H + 28)) - 14;
          ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
          ctx.fillRect(0, barY, W, 7);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
          ctx.fillRect(0, barY + 7, W, 3);
          drawVignetteOverlay(ctx, W, H, 0.45);
          if (Math.floor(sec * 2) % 2 === 0) {
            ctx.fillStyle = '#ff4d4d';
            ctx.beginPath();
            ctx.arc(14, 14, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.85)';
            ctx.font = '700 8px "JetBrains Mono", monospace';
            ctx.fillText('REC', 20, 17);
          }
        } else if (item.id === 'glitch_rgb') {
          if (glitchGate) {
            // Horizontal chromatic displaced slices directly from frame
            const slices = [
              { y: H * 0.18, h: 18, dx: -9, tint: 'rgba(34, 211, 238, 0.34)' },
              { y: H * 0.46, h: 22, dx: 10, tint: 'rgba(244, 63, 94, 0.36)' },
              { y: H * 0.72, h: 14, dx: -7, tint: 'rgba(34, 211, 238, 0.28)' },
            ];
            for (const sl of slices) {
              const jitterDx = sl.dx * Math.sign(Math.sin(sec * 41 + sl.y));
              ctx.save();
              ctx.beginPath();
              ctx.rect(0, sl.y, W, sl.h);
              ctx.clip();
              ctx.drawImage(baseFrame, drawX + jitterDx, drawY, dw, dh);
              ctx.fillStyle = sl.tint;
              ctx.fillRect(0, sl.y, W, sl.h);
              ctx.restore();
            }
          }
        }

        ctx.restore();
      }
    });
  }, [samplePair, W, H]);

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
      {VISUAL_EFFECT_ITEMS.map((item) => {
        const selected = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            aria-pressed={selected}
            className={`group text-left rounded-xl border p-2 transition-colors cursor-pointer bg-[#0c1733] focus-visible:outline-2 focus-visible:outline-[#c7ff55] ${
              selected
                ? 'border-[#c7ff55] bg-[#142347]'
                : 'border-[#1e3159] hover:border-[#2a4173]'
            }`}
          >
            <div
              className="relative w-full max-h-[152px] mx-auto rounded-lg overflow-hidden bg-[#070e20] border border-[#1e3159]"
              style={{ aspectRatio: spec.cssAspect }}
            >
              <canvas
                ref={(el) => {
                  canvasRefs.current[item.id] = el;
                }}
                width={W}
                height={H}
                className="w-full h-full object-cover block"
              />
              <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none" />
              <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md flex items-center justify-center bg-black/65 border border-white/15">
                {selected ? (
                  <Check className="w-3 h-3 text-[#c7ff55]" />
                ) : (
                  <Film className="w-2.5 h-2.5 text-white/75" />
                )}
              </div>
            </div>
            <div className="pt-2 px-0.5 space-y-0.5">
              <div
                className={`text-xs font-bold truncate ${
                  selected ? 'text-[#c7ff55]' : 'text-white'
                }`}
              >
                {t(`ai.fx.${item.id}.label`)}
              </div>
              <div className="text-[11px] text-[#93a7cc] truncate">{t(`ai.fx.${item.id}.desc`)}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

interface TransitionPreviewGridProps {
  value: AiTransitionStyle;
  onChange: (tr: AiTransitionStyle) => void;
  theme: AiTheme;
  aspectRatio?: AiAspectRatio;
  customFrames?: RenderedSceneFrame[];
}

export function TransitionPreviewGrid({
  value,
  onChange,
  theme,
  aspectRatio = '9:16',
  customFrames,
}: TransitionPreviewGridProps) {
  const { t } = useTranslation();
  const canvasRefs = useRef<Partial<Record<AiTransitionStyle, HTMLCanvasElement | null>>>({});
  const spec = getAiAspectRatioSpec(aspectRatio);
  const W = spec.previewW;
  const H = spec.previewH;

  const sceneLabels = useMemo(
    () => ({
      tag1: t('ai.sceneSampleTag1'),
      title1: t('ai.sceneSampleTitle1'),
      tag2: t('ai.sceneSampleTag2'),
      title2: t('ai.sceneSampleTitle2'),
    }),
    [t]
  );

  const samplePair = useMemo(() => {
    if (typeof document === 'undefined') return null;
    if (customFrames && customFrames.length >= 2 && customFrames[0]?.canvas && customFrames[1]?.canvas) {
      return [customFrames[0].canvas, customFrames[1].canvas] as [
        HTMLCanvasElement,
        HTMLCanvasElement,
      ];
    }
    return createSampleScenePair(W, H, theme, sceneLabels);
  }, [theme, customFrames, W, H, sceneLabels]);

  useEffect(() => {
    if (!samplePair) return;
    const [sceneA, sceneB] = samplePair;

    return subscribePreviewClock((sec) => {
      // 2.2s loop: 0..1.1s Scene A -> Scene B, 1.1..2.2s Scene B -> Scene A
      const loop = sec % 2.2;
      const half = loop % 1.1;
      const forward = loop < 1.1;
      const fromFrame = forward ? sceneA : sceneB;
      const toFrame = forward ? sceneB : sceneA;
      const transStart = 0.34;
      const transDur = 0.62;
      const inTransition = half >= transStart;
      const p = inTransition ? Math.min(1, (half - transStart) / transDur) : 0;
      const ease = 1 - Math.pow(1 - p, 3);

      for (const item of TRANSITION_ITEMS) {
        const cvs = canvasRefs.current[item.id];
        if (!cvs) continue;
        const ctx = cvs.getContext('2d', { alpha: false });
        if (!ctx) continue;

        ctx.fillStyle = '#070e20';
        ctx.fillRect(0, 0, W, H);

        const drawScaled = (
          frame: HTMLCanvasElement,
          alpha: number,
          offsetX = 0,
          scale = 1,
          offsetY = 0
        ) => {
          ctx.save();
          ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
          const fw = frame.width || W;
          const fh = frame.height || H;
          const coverScale = Math.max(W / fw, H / fh);
          const dw = fw * coverScale * scale;
          const dh = fh * coverScale * scale;
          ctx.drawImage(frame, (W - dw) / 2 + offsetX, (H - dh) / 2 + offsetY, dw, dh);
          ctx.restore();
        };

        if (!inTransition || item.id === 'none') {
          drawScaled(p >= 0.5 && item.id === 'none' ? toFrame : fromFrame, 1);
        } else if (item.id === 'fade') {
          drawScaled(fromFrame, 1 - p);
          drawScaled(toFrame, p);
        } else if (item.id === 'zoom') {
          drawScaled(fromFrame, 1 - p, 0, 1 + p * 0.18);
          drawScaled(toFrame, p, 0, 0.92 + p * 0.08);
        } else if (item.id === 'slide') {
          drawScaled(fromFrame, 1, -W * ease);
          drawScaled(toFrame, 1, W * (1 - ease));
        } else if (item.id === 'wipe_up') {
          drawScaled(fromFrame, 1, 0, 1, -H * 0.12 * ease);
          const topY = Math.round(H * (1 - ease));
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, topY, W, H - topY);
          ctx.clip();
          drawScaled(toFrame, 1);
          ctx.restore();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
          ctx.fillRect(0, topY - 1, W, 2);
        } else if (item.id === 'whip_blur') {
          const whipEase = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          drawScaled(fromFrame, 0.35, -W * whipEase - 8);
          drawScaled(fromFrame, 1, -W * whipEase);
          drawScaled(toFrame, 0.35, W * (1 - whipEase) + 8);
          drawScaled(toFrame, 1, W * (1 - whipEase));
        } else if (item.id === 'flash_white') {
          if (p < 0.5) {
            drawScaled(fromFrame, 1);
          } else {
            const settle = (p - 0.5) / 0.5;
            drawScaled(toFrame, 1, 0, 1.07 - settle * 0.07);
          }
          const flashAlpha = (1 - Math.abs(p * 2 - 1)) * 0.92;
          ctx.fillStyle = `rgba(255, 255, 255, ${flashAlpha.toFixed(3)})`;
          ctx.fillRect(0, 0, W, H);
        } else if (item.id === 'iris_circle') {
          drawScaled(fromFrame, 1);
          const radius = Math.hypot(W, H) * 0.55 * ease;
          ctx.save();
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, Math.max(1, radius), 0, Math.PI * 2);
          ctx.clip();
          drawScaled(toFrame, 1);
          ctx.restore();
          ctx.save();
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, Math.max(1, radius), 0, Math.PI * 2);
          ctx.lineWidth = 2;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
          ctx.stroke();
          ctx.restore();
        }
      }
    });
  }, [samplePair, W, H]);

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
      {TRANSITION_ITEMS.map((item) => {
        const selected = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            aria-pressed={selected}
            className={`group text-left rounded-xl border p-2 transition-colors cursor-pointer bg-[#0c1733] focus-visible:outline-2 focus-visible:outline-[#c7ff55] ${
              selected
                ? 'border-[#c7ff55] bg-[#142347]'
                : 'border-[#1e3159] hover:border-[#2a4173]'
            }`}
          >
            <div
              className="relative w-full max-h-[152px] mx-auto rounded-lg overflow-hidden bg-[#070e20] border border-[#1e3159]"
              style={{ aspectRatio: spec.cssAspect }}
            >
              <canvas
                ref={(el) => {
                  canvasRefs.current[item.id] = el;
                }}
                width={W}
                height={H}
                className="w-full h-full object-cover block"
              />
              <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/85 via-black/40 to-transparent pointer-events-none" />
              <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md flex items-center justify-center bg-black/65 border border-white/15">
                {selected ? (
                  <Check className="w-3 h-3 text-[#c7ff55]" />
                ) : (
                  <Film className="w-2.5 h-2.5 text-white/75" />
                )}
              </div>
            </div>
            <div className="pt-2 px-0.5 space-y-0.5">
              <div
                className={`text-xs font-bold truncate ${
                  selected ? 'text-[#c7ff55]' : 'text-white'
                }`}
              >
                {t(`ai.tr.${item.id}.label`)}
              </div>
              <div className="text-[11px] text-[#93a7cc] truncate">{t(`ai.tr.${item.id}.desc`)}</div>
            </div>
          </button>
        );
      })}
    </div>
  );
}


function drawSubtitleBackdropFrame(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  sec: number,
  accentColor: string
) {
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#091124');
  grad.addColorStop(1, '#151b30');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle moving ambient light so canvas looks like a real looping sample video
  const orbX = W * (0.5 + 0.22 * Math.sin(sec * 1.15));
  const orbY = H * (0.45 + 0.14 * Math.cos(sec * 0.9));
  const radial = ctx.createRadialGradient(orbX, orbY, 4, orbX, orbY, W * 0.55);
  radial.addColorStop(0, `${accentColor}30`);
  radial.addColorStop(1, 'transparent');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, W, H);

  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.72);
  ctx.lineTo(W, H * 0.72);
  ctx.stroke();

  // Gentle equalizer motion silhouette at top to evoke live audio narration
  const barCount = 12;
  const barGap = 6;
  const barW = 4;
  const startX = (W - (barCount * barW + (barCount - 1) * barGap)) / 2;
  ctx.fillStyle = `${accentColor}66`;
  for (let i = 0; i < barCount; i++) {
    const amp = 4 + Math.abs(Math.sin(sec * 5 + i * 0.7)) * 12;
    ctx.fillRect(startX + i * (barW + barGap), 22 - amp / 2, barW, amp);
  }
}

interface SubtitlePresetPreviewGridProps {
  presets: CaptionStylePreset[];
  settings: CaptionSettings;
  onSelect: (patch: Partial<CaptionSettings>) => void;
}

export function SubtitlePresetPreviewGrid({
  presets,
  settings,
  onSelect,
}: SubtitlePresetPreviewGridProps) {
  const { t } = useTranslation();
  const canvasRefs = useRef<Record<string, HTMLCanvasElement | null>>({});
  const [fontsLoadedTick, setFontsLoadedTick] = useState(0);
  const sampleCue1 = t('style.sampleCue1');
  const sampleCue2 = t('style.sampleCue2');

  useEffect(() => {
    let active = true;
    Promise.all(
      presets.map((p) =>
        ensureFontLoaded(
          p.patch.fontFamily || settings.fontFamily,
          Boolean(p.patch.italic),
          p.patch.fontWeight || '800'
        )
      )
    ).then(() => {
      if (active) setFontsLoadedTick((n) => n + 1);
    });
    return () => {
      active = false;
    };
  }, [presets, settings.fontFamily]);

  useEffect(() => {
    const W = 320;
    const H = 160;
    const baseCues: SubtitleCue[] = [
      { start: 0, end: 1.6, text: sampleCue1 },
      { start: 1.6, end: 3.2, text: sampleCue2 },
    ];

    return subscribePreviewClock((sec) => {
      const loopT = sec % 3.2;
      for (const preset of presets) {
        const cvs = canvasRefs.current[preset.id];
        if (!cvs) continue;
        const ctx = cvs.getContext('2d', { alpha: false });
        if (!ctx) continue;

        const accent = preset.patch.highlightColor || '#c7ff55';
        drawSubtitleBackdropFrame(ctx, W, H, sec, accent);

        const mergedSettings: CaptionSettings = {
          ...settings,
          ...preset.patch,
          showCaptions: true,
          fontSize: 28,
          position: 'center',
        };
        drawCaption(loopT, ctx, cvs, baseCues, mergedSettings, null);
      }
    });
  }, [presets, settings, fontsLoadedTick, sampleCue1, sampleCue2]);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
      {presets.map((preset) => {
        const isMatch =
          settings.style === preset.patch.style &&
          settings.fontFamily === preset.patch.fontFamily;
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => onSelect(preset.patch)}
            aria-pressed={isMatch}
            className={`text-left rounded-xl border p-2 transition-colors cursor-pointer bg-[#0c1733] focus-visible:outline-2 focus-visible:outline-[#c7ff55] ${
              isMatch
                ? 'border-[#c7ff55] bg-[#16264d]'
                : 'border-[#1e3159] hover:border-[#2a4173]'
            }`}
          >
            <div className="relative w-full aspect-[2/1] rounded-lg overflow-hidden bg-[#070e20] border border-[#1e3159]">
              <canvas
                ref={(el) => {
                  canvasRefs.current[preset.id] = el;
                }}
                width={320}
                height={160}
                className="w-full h-full object-cover block"
              />
              {isMatch && (
                <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md bg-black/70 border border-[#c7ff55]/70 flex items-center justify-center">
                  <Check className="w-3 h-3 text-[#c7ff55]" />
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 px-0.5">
              <div className="min-w-0">
                <div
                  className={`text-xs font-bold truncate ${
                    isMatch ? 'text-[#c7ff55]' : 'text-white'
                  }`}
                >
                  {t(`capPreset.${preset.id}.name` as TranslationKey)}
                </div>
                <div className="text-[11px] text-[#93a7cc] truncate">
                  {t(`capPreset.${preset.id}.subtitle` as TranslationKey)}
                </div>
              </div>
              <span
                className="w-3 h-3 rounded-sm shrink-0 border border-white/15"
                style={{ backgroundColor: preset.patch.highlightColor || '#c7ff55' }}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
}

interface SubtitleStyleLiveCanvasProps {
  settings: CaptionSettings;
  sampleLabel: string;
}

export function SubtitleStyleLiveCanvas({
  settings,
  sampleLabel,
}: SubtitleStyleLiveCanvasProps) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sampleCue1 = t('style.sampleCue1');
  const sampleCue2 = t('style.sampleCue2');

  useEffect(() => {
    const W = 480;
    const H = 128;
    const baseCues: SubtitleCue[] = [
      { start: 0, end: 1.6, text: sampleCue1 },
      { start: 1.6, end: 3.2, text: sampleCue2 },
    ];

    return subscribePreviewClock((sec) => {
      const cvs = canvasRef.current;
      if (!cvs) return;
      const ctx = cvs.getContext('2d', { alpha: false });
      if (!ctx) return;

      const loopT = sec % 3.2;
      drawSubtitleBackdropFrame(ctx, W, H, sec, settings.highlightColor || '#c7ff55');
      drawCaption(
        loopT,
        ctx,
        cvs,
        baseCues,
        {
          ...settings,
          showCaptions: true,
          fontSize: Math.max(24, Math.min(34, Math.round((settings.fontSize || 43) * 0.68))),
          position: 'center',
        },
        null
      );
    });
  }, [settings, sampleCue1, sampleCue2]);

  return (
    <div className="bg-[#070e20] border border-[#1e3159] rounded-xl overflow-hidden">
      <canvas ref={canvasRef} width={480} height={128} className="w-full h-[92px] object-cover block" />
      <div className="px-3 py-1.5 border-t border-[#1e3159] flex items-center justify-between gap-2 text-[11px] text-[#93a7cc]">
        <span className="truncate">{sampleLabel}</span>
        <span className="font-mono text-[#c7ff55] shrink-0">{t('style.liveFps')}</span>
      </div>
    </div>
  );
}

interface SubtitleAllStylesGalleryProps {
  settings: CaptionSettings;
  onSelectStyle: (style: SubtitleStyleId) => void;
}

export function SubtitleAllStylesGallery({
  settings,
  onSelectStyle,
}: SubtitleAllStylesGalleryProps) {
  const { t } = useTranslation();
  const canvasRefs = useRef<Record<string, HTMLCanvasElement | null>>({});
  const sampleCue1 = t('style.sampleCue1');
  const sampleCue2 = t('style.sampleCue2');

  useEffect(() => {
    const W = 280;
    const H = 120;
    const baseCues: SubtitleCue[] = [
      { start: 0, end: 1.6, text: sampleCue1 },
      { start: 1.6, end: 3.2, text: sampleCue2 },
    ];

    return subscribePreviewClock((sec) => {
      const loopT = sec % 3.2;
      for (const opt of STYLE_OPTIONS) {
        const cvs = canvasRefs.current[opt.value];
        if (!cvs) continue;
        const ctx = cvs.getContext('2d', { alpha: false });
        if (!ctx) continue;

        drawSubtitleBackdropFrame(ctx, W, H, sec, settings.highlightColor || '#c7ff55');
        drawCaption(
          loopT,
          ctx,
          cvs,
          baseCues,
          {
            ...settings,
            style: opt.value,
            showCaptions: true,
            fontSize: 23,
            position: 'center',
          },
          null
        );
      }
    });
  }, [settings, sampleCue1, sampleCue2]);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
      {STYLE_OPTIONS.map((opt) => {
        const active = settings.style === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onSelectStyle(opt.value)}
            aria-pressed={active}
            className={`text-left rounded-lg border p-2 transition-colors cursor-pointer bg-[#0c1733] ${
              active ? 'border-[#c7ff55] bg-[#16264d]' : 'border-[#1e3159] hover:border-[#2a4173]'
            }`}
          >
            <div className="relative w-full aspect-[7/3] rounded overflow-hidden bg-[#070e20] border border-[#1e3159]">
              <canvas
                ref={(el) => {
                  canvasRefs.current[opt.value] = el;
                }}
                width={280}
                height={120}
                className="w-full h-full object-cover block"
              />
            </div>
            <div className="pt-1.5 flex items-center justify-between gap-1.5">
              <span
                className={`text-[11px] font-bold truncate ${
                  active ? 'text-[#c7ff55]' : 'text-white'
                }`}
              >
                {t(`capStyle.${opt.value}.label`)}
              </span>
              {active && <Check className="w-3 h-3 text-[#c7ff55] shrink-0" />}
            </div>
          </button>
        );
      })}
    </div>
  );
}

export function VoiceSampleSpinner() {
  return <Loader2 className="w-3 h-3 animate-spin shrink-0" />;
}
