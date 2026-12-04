import { tActive } from '../i18n/translations';
import type {
  AiAspectRatio,
  AiImageEngineMode,
  AiScene,
  AiSceneImageSource,
  AiTheme,
} from '../types/clipper';
import { getAiAspectRatioSpec } from './aiPipeline';
import { getByokFetchHeaders } from './byokStore';

type SceneMotif =
  | 'tech_circuit'
  | 'finance_growth'
  | 'city_skyline'
  | 'nature_horizon'
  | 'history_arch'
  | 'studio_spotlight'
  | 'cosmos_depth';

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function detectSceneMotif(scene: AiScene, videoType: string): SceneMotif {
  const text = `${scene.imagePrompt} ${scene.visualTitle} ${scene.narration}`.toLowerCase();
  if (/(uang|saham|investasi|grafik|profit|bisnis|ekonomi|crypto|kripto|cuan|omzet|chart|finance|market|revenue)/.test(text) || videoType === 'finance') {
    return 'finance_growth';
  }
  if (/(teknologi|ai|robot|server|kode|program|digital|cyber|data|chip|laptop|internet|otomatis|jaringan|circuit|future)/.test(text)) {
    return 'tech_circuit';
  }
  if (/(kota|gedung|malam|jalan|lampu|urban|tokyo|jakarta|new york|metropolis|skyline|city|building)/.test(text)) {
    return 'city_skyline';
  }
  if (/(sejarah|kuno|candi|istana|piramida|mesir|romawi|kerajaan|perang|museum|artefak|history|ancient|temple)/.test(text) || videoType === 'prehistoric') {
    return 'history_arch';
  }
  if (/(gunung|laut|hutan|alam|pantai|matahari|awan|sungai|langit|mountain|ocean|forest|sunset|sunrise)/.test(text)) {
    return 'nature_horizon';
  }
  if (/(planet|bintang|galaksi|luar angkasa|bulan|semesta|cosmos|space|nebula|orbit)/.test(text)) {
    return 'cosmos_depth';
  }
  return 'studio_spotlight';
}

const THEME_PALETTES: Record<
  AiTheme,
  { skyTop: string; skyMid: string; skyBot: string; primary: string; secondary: string; highlight: string }
> = {
  cinematic: {
    skyTop: '#070b14',
    skyMid: '#181424',
    skyBot: '#29171c',
    primary: '#ff6b00',
    secondary: '#38bdf8',
    highlight: '#ffd166',
  },
  editorial: {
    skyTop: '#0c1118',
    skyMid: '#152033',
    skyBot: '#1d2d44',
    primary: '#c7ff55',
    secondary: '#93c5fd',
    highlight: '#f8fafc',
  },
  tech: {
    skyTop: '#050d1a',
    skyMid: '#0a1f36',
    skyBot: '#102e4a',
    primary: '#38bdf8',
    secondary: '#22d3ee',
    highlight: '#c7ff55',
  },
  minimal: {
    skyTop: '#0d1017',
    skyMid: '#151b26',
    skyBot: '#1f2838',
    primary: '#e2e8f0',
    secondary: '#94a3b8',
    highlight: '#ff8224',
  },
};

export async function rasterizeImageUrlToCanvasDataUrl(
  srcUrl: string,
  width: number,
  height: number
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(tActive('utils.artRasterFail')));
    el.src = srcUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error(tActive('utils.artCanvasFail'));

  const iw = img.naturalWidth || width;
  const ih = img.naturalHeight || height;
  // Cover crop center cleanly so 3:4 -> 4:5 or other close ratios stay unstretched
  const cover = Math.max(width / iw, height / ih);
  const dw = iw * cover;
  const dh = ih * cover;
  ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/**
 * Generates an instant, rich, multi-layered atmospheric illustration on Canvas
 * tailored to scene prompt keywords, visual theme, and exact target aspect ratio.
 */
export function renderStudioSceneArt(params: {
  scene: AiScene;
  index: number;
  theme: AiTheme;
  aspectRatio: AiAspectRatio;
  videoType?: string;
}): string {
  const { scene, index, theme, aspectRatio, videoType = 'general' } = params;
  const spec = getAiAspectRatioSpec(aspectRatio);
  const W = spec.width;
  const H = spec.height;
  const pal = THEME_PALETTES[theme] || THEME_PALETTES.cinematic;
  const motif = detectSceneMotif(scene, videoType);
  const rng = createRng(hashString(`${index}|${scene.visualTitle}|${scene.imagePrompt}|${theme}`));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  // Base atmospheric gradient
  const sky = ctx.createLinearGradient(0, 0, W * 0.25, H);
  sky.addColorStop(0, pal.skyTop);
  sky.addColorStop(0.55, pal.skyMid);
  sky.addColorStop(1, pal.skyBot);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Focal volumetric orb / glow
  const glowX = W * (0.28 + rng() * 0.44);
  const glowY = H * (0.24 + rng() * 0.24);
  const glowR = Math.max(W, H) * 0.56;
  const rad = ctx.createRadialGradient(glowX, glowY, glowR * 0.04, glowX, glowY, glowR);
  rad.addColorStop(0, `${pal.primary}44`);
  rad.addColorStop(0.42, `${pal.secondary}20`);
  rad.addColorStop(1, 'transparent');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  // Motif-specific layered artwork
  ctx.save();
  if (motif === 'tech_circuit') {
    const hy = H * 0.62;
    ctx.strokeStyle = `${pal.secondary}35`;
    ctx.lineWidth = 1.5;
    for (let i = -8; i <= 8; i++) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + i * (W * 0.04), hy);
      ctx.lineTo(W / 2 + i * (W * 0.19), H);
      ctx.stroke();
    }
    for (let row = 0; row < 7; row++) {
      const t = Math.pow(row / 6, 1.5);
      const y = hy + t * (H - hy);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    // HUD Core Rings
    const cx = W * 0.5;
    const cy = H * 0.36;
    const baseR = Math.min(W, H) * 0.19;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.strokeStyle = k === 0 ? `${pal.primary}88` : `${pal.secondary}55`;
      ctx.lineWidth = k === 0 ? 3 : 1.5;
      ctx.arc(cx, cy, baseR * (0.65 + k * 0.38), rng() * Math.PI, rng() * Math.PI + Math.PI * 1.35);
      ctx.stroke();
    }
    // Floating circuit nodes
    for (let n = 0; n < 18; n++) {
      const nx = rng() * W;
      const ny = rng() * H * 0.8;
      ctx.fillStyle = n % 3 === 0 ? `${pal.highlight}cc` : `${pal.secondary}99`;
      ctx.beginPath();
      ctx.arc(nx, ny, 2.5 + rng() * 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (motif === 'finance_growth') {
    // Architectural chart bars & soaring trend ribbon
    const barCount = 12;
    const barW = W / (barCount * 1.45);
    const baseLineY = H * 0.82;
    const pts: Array<{ x: number; y: number }> = [];
    for (let b = 0; b < barCount; b++) {
      const progress = b / (barCount - 1);
      const bh = H * (0.1 + progress * 0.34 + rng() * 0.08);
      const bx = W * 0.08 + b * (barW * 1.35);
      const by = baseLineY - bh;
      const bGrad = ctx.createLinearGradient(0, by, 0, baseLineY);
      bGrad.addColorStop(0, `${pal.primary}66`);
      bGrad.addColorStop(1, `${pal.primary}08`);
      ctx.fillStyle = bGrad;
      ctx.fillRect(bx, by, barW, bh);
      pts.push({ x: bx + barW / 2, y: by - H * 0.03 });
    }
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = pal.highlight;
    ctx.lineWidth = Math.max(3, Math.round(Math.min(W, H) * 0.006));
    ctx.shadowColor = pal.primary;
    ctx.shadowBlur = 18;
    ctx.stroke();
  } else if (motif === 'city_skyline') {
    // Atmospheric horizon + multi-depth skyline silhouettes
    for (let layer = 0; layer < 2; layer++) {
      const count = layer === 0 ? 11 : 8;
      const bColor = layer === 0 ? 'rgba(9, 14, 28, 0.72)' : 'rgba(6, 10, 20, 0.94)';
      let x = -W * 0.04;
      for (let i = 0; i < count; i++) {
        const bw = (W * 1.1) / count + rng() * (W * 0.03);
        const bh = H * (layer === 0 ? 0.25 + rng() * 0.32 : 0.18 + rng() * 0.26);
        const by = H - bh;
        ctx.fillStyle = bColor;
        ctx.fillRect(x, by, bw * 0.92, bh);
        // Illuminated window specks
        ctx.fillStyle = layer === 0 ? `${pal.secondary}44` : `${pal.primary}75`;
        for (let wy = by + 18; wy < H - 30; wy += 24) {
          for (let wx = x + 10; wx < x + bw * 0.84; wx += 18) {
            if (rng() > 0.56) ctx.fillRect(wx, wy, 7, 10);
          }
        }
        x += bw * 0.95;
      }
    }
  } else if (motif === 'nature_horizon') {
    // Glowing solar disc + 3 layered mountain silhouettes + mist
    ctx.beginPath();
    ctx.fillStyle = `${pal.highlight}99`;
    ctx.arc(glowX, H * 0.36, Math.min(W, H) * 0.14, 0, Math.PI * 2);
    ctx.fill();

    for (let layer = 0; layer < 3; layer++) {
      const baseY = H * (0.56 + layer * 0.12);
      ctx.beginPath();
      ctx.moveTo(0, H);
      ctx.lineTo(0, baseY);
      const steps = 7;
      for (let s = 1; s <= steps; s++) {
        const px = (W / steps) * s;
        const py = baseY - rng() * (H * (0.13 - layer * 0.025)) + Math.sin(s + layer) * 20;
        ctx.lineTo(px, py);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fillStyle =
        layer === 0 ? 'rgba(18, 28, 48, 0.72)' : layer === 1 ? 'rgba(11, 18, 34, 0.86)' : 'rgba(6, 10, 20, 0.96)';
      ctx.fill();
    }
  } else if (motif === 'history_arch') {
    // Monumental stone arches + warm volumetric light columns
    for (let a = 0; a < 3; a++) {
      const archW = W * (0.78 - a * 0.2);
      const archH = H * (0.64 - a * 0.1);
      const ax = (W - archW) / 2;
      const ay = H - archH;
      ctx.strokeStyle = a === 2 ? `${pal.highlight}65` : `${pal.primary}38`;
      ctx.lineWidth = Math.max(3, 10 - a * 2);
      ctx.beginPath();
      ctx.moveTo(ax, H);
      ctx.lineTo(ax, ay + archW * 0.45);
      ctx.arc(W / 2, ay + archW * 0.45, archW / 2, Math.PI, 0);
      ctx.lineTo(ax + archW, H);
      ctx.stroke();
    }
  } else if (motif === 'cosmos_depth') {
    // Deep nebula rings & tilted planetary orbit
    ctx.save();
    ctx.translate(W * 0.5, H * 0.42);
    ctx.rotate(-0.28 + rng() * 0.56);
    for (let r = 0; r < 4; r++) {
      ctx.beginPath();
      ctx.strokeStyle = r % 2 === 0 ? `${pal.primary}55` : `${pal.secondary}45`;
      ctx.lineWidth = 2.5 - r * 0.4;
      ctx.ellipse(0, 0, Math.min(W, H) * (0.28 + r * 0.08), Math.min(W, H) * (0.09 + r * 0.025), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    for (let s = 0; s < 55; s++) {
      ctx.fillStyle = `rgba(248, 250, 252, ${(0.2 + rng() * 0.7).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(rng() * W, rng() * H, 0.8 + rng() * 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Studio Spotlight diagonal light shafts + bokeh depth spheres
    for (let b = 0; b < 3; b++) {
      const bx = W * (0.15 + b * 0.34);
      const beam = ctx.createLinearGradient(bx, 0, bx + W * 0.25, H);
      beam.addColorStop(0, `${pal.primary}2c`);
      beam.addColorStop(0.65, `${pal.secondary}12`);
      beam.addColorStop(1, 'transparent');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(bx - W * 0.04, 0);
      ctx.lineTo(bx + W * 0.08, 0);
      ctx.lineTo(bx + W * 0.34, H);
      ctx.lineTo(bx - W * 0.08, H);
      ctx.closePath();
      ctx.fill();
    }
    for (let orb = 0; orb < 14; orb++) {
      const ox = rng() * W;
      const oy = rng() * H;
      const or = Math.min(W, H) * (0.02 + rng() * 0.055);
      ctx.fillStyle = orb % 2 === 0 ? `${pal.primary}22` : `${pal.secondary}1f`;
      ctx.beginPath();
      ctx.arc(ox, oy, or, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // Bottom shadow anchor for clean burn-in caption legibility
  const scrim = ctx.createLinearGradient(0, H * 0.45, 0, H);
  scrim.addColorStop(0, 'transparent');
  scrim.addColorStop(1, 'rgba(4, 8, 18, 0.72)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, W, H);

  return canvas.toDataURL('image/jpeg', 0.88);
}

export async function generateAutoSceneVisual(params: {
  scene: AiScene;
  index: number;
  theme: AiTheme;
  aspectRatio: AiAspectRatio;
  videoType: string;
  imageEngineMode: AiImageEngineMode;
  localImageEndpoint?: string;
  clientMode: 'desktop' | 'web';
  signal?: AbortSignal;
}): Promise<{ dataUrl: string; source: AiSceneImageSource; fallbackNote?: string }> {
  const {
    scene,
    index,
    theme,
    aspectRatio,
    videoType,
    imageEngineMode,
    localImageEndpoint,
    clientMode,
    signal,
  } = params;
  const spec = getAiAspectRatioSpec(aspectRatio);

  // Instant Studio Art engine works offline/anywhere with zero network calls
  if (imageEngineMode === 'studio_art') {
    const dataUrl = renderStudioSceneArt({ scene, index, theme, aspectRatio, videoType });
    return { dataUrl, source: 'studio_art' };
  }

  // Try server endpoint for AI Vector SVG (free standard Gemini text model) or Local Image endpoint
  try {
    const res = await fetch('/api/ai-video/scene-image', {
      method: 'POST',
      headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
      signal,
      body: JSON.stringify({
        visualTitle: scene.visualTitle,
        imagePrompt: scene.imagePrompt || scene.narration,
        aspectRatio,
        width: spec.width,
        height: spec.height,
        theme,
        engineMode: imageEngineMode,
        localImageEndpoint: localImageEndpoint?.trim() || undefined,
        clientMode,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        imageDataUrl?: string;
        source?: AiSceneImageSource;
      };
      if (data.imageDataUrl) {
        const normalizedUrl = await rasterizeImageUrlToCanvasDataUrl(
          data.imageDataUrl,
          spec.width,
          spec.height
        );
        return {
          dataUrl: normalizedUrl,
          source: data.source || (imageEngineMode === 'local_image' ? 'local_image' : 'ai_vector'),
        };
      }
    }
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
  }

  // Clean local Studio Art fallback so batch generation always produces usable scene visuals
  const fallbackUrl = renderStudioSceneArt({ scene, index, theme, aspectRatio, videoType });
  return {
    dataUrl: fallbackUrl,
    source: 'studio_art',
    fallbackNote:
      imageEngineMode === 'local_image'
        ? tActive('utils.artLocalFallback')
        : tActive('utils.artUsingLocal'),
  };
}
