import { tActive } from '../i18n/translations';
import type {
  AiAspectRatio,
  AiImageEngineMode,
  AiImageStyle,
  AiScene,
  AiSceneImageSource,
  AiTheme,
} from '../types/clipper';
import { getAiAspectRatioSpec } from './aiPipeline';
import { getByokFetchHeaders } from './byokStore';
import { renderStickmanSceneArt } from './stickmanArtRenderer';

type SceneMotif =
  | 'busy_queue'
  | 'leak_budget'
  | 'shield_safety'
  | 'checklist_steps'
  | 'comparison_split'
  | 'timeline_roadmap'
  | 'time_focus'
  | 'case_study'
  | 'summary_cta'
  | 'finance_growth'
  | 'tech_circuit'
  | 'city_skyline'
  | 'nature_horizon'
  | 'history_arch'
  | 'cosmos_depth'
  | 'studio_spotlight';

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

interface ExtractedSceneFacts {
  motif: SceneMotif;
  heroMetric: string | null;
  secondaryMetrics: string[];
  keywords: string[];
  actionPoints: string[];
}

function extractMetricsFromText(raw: string): string[] {
  const matches =
    raw.match(
      /(?:Rp\.?\s?\d[\d.,]*(?:\s?(?:jt|juta|rb|ribu|miliar|m))?|\$\s?\d[\d.,]*[KMBkmb]?|\d+(?:[.,]\d+)?\s?%|\d+(?:[.,]\d+)?\s?(?:hari|bulan|tahun|minggu|jam|menit|detik|langkah|aturan|tips|cara|persen|x|days?|months?|years?|weeks?|hours?|mins?|steps?|rules?))/gi
    ) || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const clean = m.replace(/\s+/g, ' ').trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 4) break;
  }
  return out;
}

const STOP_WORDS = new Set([
  'adalah', 'untuk', 'dengan', 'dalam', 'tidak', 'bukan', 'seperti', 'karena', 'sudah',
  'belum', 'akan', 'sangat', 'lebih', 'harus', 'kalau', 'tetapi', 'namun', 'hanya',
  'semua', 'setiap', 'sebuah', 'orang', 'video', 'adegan', 'visual', 'scene', 'frame',
  'image', 'prompt', 'about', 'which', 'their', 'there', 'these', 'would', 'could',
  'should', 'where', 'while', 'dalam', 'dapat', 'bahwa', 'ketika', 'setelah', 'sebelum',
  'membuat', 'menjadi', 'melalui', 'mulai', 'hingga', 'sampai', 'supaya', 'tentang',
  'bagaimana', 'kenapa', 'mengapa', 'adalah', 'dalam', 'dengan', 'untuk', 'supaya',
  'antara', 'karena', 'kamu', 'kita', 'mereka', 'anda', 'yang', 'dari', 'pada',
]);

function extractKeywordsFromScene(scene: AiScene): string[] {
  const combined = `${scene.visualTitle} ${scene.narration}`;
  const tokens = combined.match(/[A-Za-zÀ-ÿ]{4,}/g) || [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tok of tokens) {
    const low = tok.toLowerCase();
    if (STOP_WORDS.has(low) || seen.has(low)) continue;
    seen.add(low);
    out.push(tok.charAt(0).toUpperCase() + tok.slice(1).toLowerCase());
    if (out.length >= 4) break;
  }
  return out;
}

function extractActionPoints(narration: string, visualTitle: string): string[] {
  const sentences = narration
    .split(/(?<=[.!?])\s+|,\s+(?=(?:pertama|kedua|ketiga|lalu|kemudian|dan|serta|first|second|third|then))/i)
    .map((s) => s.replace(/^[,.\s]+|[,.\s]+$/g, '').trim())
    .filter((s) => s.length >= 10 && s.length <= 72);
  if (sentences.length >= 2) {
    return sentences.slice(0, 3);
  }
  const chunks = narration
    .split(/[,;]+/)
    .map((c) => c.trim())
    .filter((c) => c.length >= 8 && c.length <= 58);
  if (chunks.length >= 2) return chunks.slice(0, 3);
  return [visualTitle].filter(Boolean);
}

function detectSceneMotif(scene: AiScene, videoType: string, index: number, totalScenes?: number): SceneMotif {
  const text = `${scene.visualTitle} ${scene.narration} ${scene.imagePrompt}`.toLowerCase();

  if (totalScenes && totalScenes >= 3 && index === totalScenes - 1 && /(kesimpulan|mulai sekarang|aksi|simpan|bagikan|subscribe|follow|cta|summary|action|start today)/.test(text)) {
    return 'summary_cta';
  }
  if (/(warung|kedai makan|rumah makan|restoran|warteg|food stall|eatery|antri makan|antrean makan|antri di warung|lunchtime.*queue)/.test(text)) {
    return 'busy_queue';
  }
  if (/(bocor|kebocoran|boros|pengeluaran|jajan|langganan|hutang|utang|cicilan|boncos|rugi|leak|drain|overspend|debt|expense)/.test(text)) {
    return 'leak_budget';
  }
  if (/(dana darurat|proteksi|asuransi|aman|perisai|tabungan aman|cadangan|emergency|shield|safety|protect|vault|backup fund)/.test(text)) {
    return 'shield_safety';
  }
  if (/(vs\b|banding|perbandingan|sebelum|sesudah|lebih baik|versus|compare|before|after|pros|cons|bedanya)/.test(text)) {
    return 'comparison_split';
  }
  if (/(langkah|daftar|checklist|aturan|poin|tips|cara|pertama|kedua|ketiga|step|list|rule|habit|checklist)/.test(text)) {
    return 'checklist_steps';
  }
  if (/(jadwal|minggu|bulan|tahun|tahap|fase|roadmap|rencana|timeline|urutan|target|week|month|year|phase|schedule)/.test(text)) {
    return 'timeline_roadmap';
  }
  if (/(waktu|jam|menit|detik|pagi|malam|rutinitas|disiplin|fokus|deadline|time|morning|routine|focus|clock)/.test(text)) {
    return 'time_focus';
  }
  if (/(contoh|kasus|kisah|cerita|pengalaman|simulasi|misalnya|case|example|story|real)/.test(text)) {
    return 'case_study';
  }
  if (/(uang|gaji|saham|investasi|grafik|profit|bisnis|ekonomi|crypto|kripto|cuan|omzet|nabung|budget|finance|market|revenue|saving)/.test(text) || videoType === 'finance') {
    return 'finance_growth';
  }
  if (/(teknologi|ai|robot|server|kode|program|digital|cyber|data|chip|laptop|internet|otomatis|jaringan|circuit|future)/.test(text)) {
    return 'tech_circuit';
  }
  if (/(kota|gedung|jalan|lampu|urban|tokyo|jakarta|new york|metropolis|skyline|city|building)/.test(text)) {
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

function extractSceneFacts(
  scene: AiScene,
  videoType: string,
  index: number,
  totalScenes?: number
): ExtractedSceneFacts {
  const metrics = extractMetricsFromText(`${scene.visualTitle} ${scene.narration} ${scene.imagePrompt}`);
  return {
    motif: detectSceneMotif(scene, videoType, index, totalScenes),
    heroMetric: metrics[0] || null,
    secondaryMetrics: metrics.slice(1, 3),
    keywords: extractKeywordsFromScene(scene),
    actionPoints: extractActionPoints(scene.narration, scene.visualTitle),
  };
}

const THEME_PALETTES: Record<
  AiTheme,
  {
    skyTop: string;
    skyMid: string;
    skyBot: string;
    primary: string;
    secondary: string;
    highlight: string;
    danger: string;
    cardBg: string;
  }
> = {
  cinematic: {
    skyTop: '#070b14',
    skyMid: '#151526',
    skyBot: '#26151c',
    primary: '#ff6b00',
    secondary: '#38bdf8',
    highlight: '#ffd166',
    danger: '#ff5d6c',
    cardBg: 'rgba(13, 22, 42, 0.76)',
  },
  editorial: {
    skyTop: '#0b1220',
    skyMid: '#132138',
    skyBot: '#1b2c46',
    primary: '#c7ff55',
    secondary: '#60a5fa',
    highlight: '#f8fafc',
    danger: '#fb7185',
    cardBg: 'rgba(11, 20, 38, 0.8)',
  },
  tech: {
    skyTop: '#050d1a',
    skyMid: '#0a1f36',
    skyBot: '#0e2944',
    primary: '#38bdf8',
    secondary: '#22d3ee',
    highlight: '#c7ff55',
    danger: '#f97316',
    cardBg: 'rgba(7, 22, 42, 0.8)',
  },
  minimal: {
    skyTop: '#0d1017',
    skyMid: '#151b26',
    skyBot: '#1d2636',
    primary: '#f1f5f9',
    secondary: '#94a3b8',
    highlight: '#ff8224',
    danger: '#f87171',
    cardBg: 'rgba(18, 24, 38, 0.82)',
  },
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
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
  const cover = Math.max(width / iw, height / ih);
  const dw = iw * cover;
  const dh = ih * cover;
  ctx.drawImage(img, (width - dw) / 2, (height - dh) / 2, dw, dh);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/**
 * Generates a rich, script-and-timestamp-grounded editorial illustration on Canvas
 * that extracts real metrics, keywords, steps, and narrative motifs directly from
 * the scene's narration & timestampLabel.
 */
export function renderStudioSceneArt(params: {
  scene: AiScene;
  index: number;
  totalScenes?: number;
  theme: AiTheme;
  aspectRatio: AiAspectRatio;
  videoType?: string;
  imageStyle?: AiImageStyle;
}): string {
  const {
    scene,
    index,
    totalScenes,
    theme,
    aspectRatio,
    videoType = 'general',
    imageStyle = 'stickman',
  } = params;
  const facts = extractSceneFacts(scene, videoType, index, totalScenes);
  if (imageStyle === 'stickman') {
    return renderStickmanSceneArt({
      scene,
      index,
      totalScenes,
      aspectRatio,
      facts,
    });
  }
  const spec = getAiAspectRatioSpec(aspectRatio);
  const W = spec.width;
  const H = spec.height;
  const isPortrait = H > W;
  const scale = Math.min(W, H) / 720;
  const pal = THEME_PALETTES[theme] || THEME_PALETTES.cinematic;
  const motif = facts.motif;
  const rng = createRng(
    hashString(`${index}|${scene.timestampLabel}|${scene.visualTitle}|${scene.narration}|${theme}`)
  );

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  // 1. Atmospheric backdrop gradient
  const sky = ctx.createLinearGradient(0, 0, W * 0.3, H);
  sky.addColorStop(0, pal.skyTop);
  sky.addColorStop(0.55, pal.skyMid);
  sky.addColorStop(1, pal.skyBot);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Subtle architectural grid texture
  ctx.strokeStyle = 'rgba(255,255,255,0.032)';
  ctx.lineWidth = 1;
  const gridStep = Math.round(48 * scale);
  for (let gx = gridStep; gx < W; gx += gridStep) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  for (let gy = gridStep; gy < H; gy += gridStep) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }

  // Focal volumetric spotlight
  const glowX = W * (motif === 'comparison_split' ? 0.5 : 0.32 + rng() * 0.36);
  const glowY = H * (isPortrait ? 0.34 : 0.42);
  const glowR = Math.max(W, H) * 0.58;
  const rad = ctx.createRadialGradient(glowX, glowY, glowR * 0.04, glowX, glowY, glowR);
  rad.addColorStop(
    0,
    motif === 'leak_budget' ? `${pal.danger}42` : `${pal.primary}38`
  );
  rad.addColorStop(0.45, `${pal.secondary}1d`);
  rad.addColorStop(1, 'transparent');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  // 2. Motif-specific concrete foreground visual inside upper/center safe area (keeps bottom 24% clean for subtitles)
  const stageTop = H * (isPortrait ? 0.14 : 0.16);
  const stageBot = H * (isPortrait ? 0.67 : 0.72);
  const stageH = stageBot - stageTop;
  const stageCx = W * 0.5;
  const stageCy = stageTop + stageH * 0.48;

  ctx.save();
  if (motif === 'leak_budget') {
    // Leaking budget container + downward draining coins + alert rings
    const jarW = Math.min(W * 0.42, 260 * scale);
    const jarH = stageH * 0.52;
    const jx = stageCx - jarW / 2;
    const jy = stageTop + stageH * 0.1;

    drawRoundedRect(ctx, jx, jy, jarW, jarH, 22 * scale);
    const jarGrad = ctx.createLinearGradient(0, jy, 0, jy + jarH);
    jarGrad.addColorStop(0, 'rgba(30, 41, 68, 0.85)');
    jarGrad.addColorStop(1, 'rgba(15, 23, 42, 0.94)');
    ctx.fillStyle = jarGrad;
    ctx.fill();
    ctx.strokeStyle = `${pal.danger}bb`;
    ctx.lineWidth = 3 * scale;
    ctx.stroke();

    // Remaining liquid/money level
    const lvlY = jy + jarH * 0.44;
    drawRoundedRect(ctx, jx + 8 * scale, lvlY, jarW - 16 * scale, jy + jarH - lvlY - 8 * scale, 14 * scale);
    const liq = ctx.createLinearGradient(0, lvlY, 0, jy + jarH);
    liq.addColorStop(0, `${pal.primary}cc`);
    liq.addColorStop(1, `${pal.danger}cc`);
    ctx.fillStyle = liq;
    ctx.fill();

    // Downward leak streams & coins
    const leaks = [-0.28, 0, 0.28];
    for (const off of leaks) {
      const lx = stageCx + jarW * off;
      ctx.strokeStyle = `${pal.danger}aa`;
      ctx.lineWidth = 4 * scale;
      ctx.setLineDash([7 * scale, 6 * scale]);
      ctx.beginPath();
      ctx.moveTo(lx, jy + jarH);
      ctx.lineTo(lx, stageBot - 16 * scale);
      ctx.stroke();
      ctx.setLineDash([]);

      for (let c = 0; c < 3; c++) {
        const cy = jy + jarH + (c + 0.5) * ((stageBot - (jy + jarH) - 16 * scale) / 3);
        ctx.beginPath();
        ctx.fillStyle = c === 1 ? pal.highlight : pal.primary;
        ctx.arc(lx, cy, 8.5 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Hero Metric badge overlaid cleanly inside jar
    if (facts.heroMetric) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(34 * scale)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(facts.heroMetric, stageCx, jy + jarH * 0.34);
    }
    ctx.fillStyle = `${pal.highlight}`;
    ctx.font = `700 ${Math.round(14 * scale)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(
      facts.keywords.slice(0, 2).join(' · ').toUpperCase() || 'ALERT',
      stageCx,
      jy + jarH * 0.68
    );
  } else if (motif === 'shield_safety') {
    // Glowing protection shield + check core + concentric aura
    const sr = Math.min(W * 0.28, stageH * 0.38);
    for (let r = 0; r < 3; r++) {
      ctx.beginPath();
      ctx.strokeStyle = r === 0 ? `${pal.secondary}44` : `${pal.primary}22`;
      ctx.lineWidth = 2 * scale;
      ctx.arc(stageCx, stageCy, sr * (1.12 + r * 0.22), 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.moveTo(stageCx, stageCy - sr);
    ctx.bezierCurveTo(stageCx + sr * 0.85, stageCy - sr * 0.85, stageCx + sr * 0.9, stageCy - sr * 0.1, stageCx + sr * 0.65, stageCy + sr * 0.45);
    ctx.quadraticCurveTo(stageCx + sr * 0.3, stageCy + sr * 0.9, stageCx, stageCy + sr * 1.12);
    ctx.quadraticCurveTo(stageCx - sr * 0.3, stageCy + sr * 0.9, stageCx - sr * 0.65, stageCy + sr * 0.45);
    ctx.bezierCurveTo(stageCx - sr * 0.9, stageCy - sr * 0.1, stageCx - sr * 0.85, stageCy - sr * 0.85, stageCx, stageCy - sr);
    ctx.closePath();

    const shGrad = ctx.createLinearGradient(stageCx - sr, stageCy - sr, stageCx + sr, stageCy + sr);
    shGrad.addColorStop(0, `${pal.secondary}cc`);
    shGrad.addColorStop(1, '#0f2848f2');
    ctx.fillStyle = shGrad;
    ctx.fill();
    ctx.strokeStyle = pal.highlight;
    ctx.lineWidth = 4 * scale;
    ctx.stroke();

    // Inner checkmark
    ctx.beginPath();
    ctx.moveTo(stageCx - sr * 0.32, stageCy + sr * 0.02);
    ctx.lineTo(stageCx - sr * 0.06, stageCy + sr * 0.28);
    ctx.lineTo(stageCx + sr * 0.36, stageCy - sr * 0.24);
    ctx.strokeStyle = '#c7ff55';
    ctx.lineWidth = 8 * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    if (facts.heroMetric) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(30 * scale)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(facts.heroMetric, stageCx, stageCy + sr * 1.38);
    }
  } else if (motif === 'checklist_steps' || motif === 'summary_cta') {
    // Editorial numbered step cards derived from actual narration clauses
    const points = facts.actionPoints.slice(0, 3);
    const cardW = Math.min(W * 0.84, 560 * scale);
    const cardH = Math.min(stageH * 0.24, 96 * scale);
    const gap = Math.round(16 * scale);
    const totalH = points.length * cardH + (points.length - 1) * gap;
    let cy = stageCy - totalH / 2;

    points.forEach((pt, idxPt) => {
      const cx = stageCx - cardW / 2;
      drawRoundedRect(ctx, cx, cy, cardW, cardH, 16 * scale);
      ctx.fillStyle = pal.cardBg;
      ctx.fill();
      ctx.strokeStyle = idxPt === 0 ? `${pal.primary}aa` : `${pal.secondary}55`;
      ctx.lineWidth = 2 * scale;
      ctx.stroke();

      // Number circle
      const bx = cx + cardH * 0.5;
      const by = cy + cardH * 0.5;
      ctx.beginPath();
      ctx.fillStyle = idxPt === 0 ? pal.primary : motif === 'summary_cta' ? '#c7ff55' : pal.secondary;
      ctx.arc(bx, by, cardH * 0.26, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#070e20';
      ctx.font = `900 ${Math.round(cardH * 0.28)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idxPt + 1), bx, by + 1);

      ctx.fillStyle = '#f8fafc';
      ctx.font = `700 ${Math.round(20 * scale)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const lines = wrapTextLines(ctx, pt, cardW - cardH * 1.15, 2);
      const lh = 24 * scale;
      const textStartY = by - ((lines.length - 1) * lh) / 2;
      lines.forEach((ln, li) => ctx.fillText(ln, cx + cardH * 0.92, textStartY + li * lh));

      cy += cardH + gap;
    });
    ctx.textBaseline = 'alphabetic';
  } else if (motif === 'comparison_split') {
    // Before vs After split visual panels
    const panelW = Math.min(W * 0.4, 270 * scale);
    const panelH = Math.min(stageH * 0.72, 320 * scale);
    const gap = Math.round(26 * scale);
    const leftX = stageCx - panelW - gap / 2;
    const rightX = stageCx + gap / 2;
    const py = stageCy - panelH / 2;

    const drawSide = (x: number, label: string, color: string, fillBarPct: number) => {
      drawRoundedRect(ctx, x, py, panelW, panelH, 18 * scale);
      ctx.fillStyle = pal.cardBg;
      ctx.fill();
      ctx.strokeStyle = `${color}aa`;
      ctx.lineWidth = 2.5 * scale;
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.font = `800 ${Math.round(18 * scale)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(label, x + panelW / 2, py + 42 * scale);

      const barW = panelW * 0.6;
      const barH = panelH * 0.48;
      const bx = x + (panelW - barW) / 2;
      const by = py + panelH - barH - 34 * scale;
      drawRoundedRect(ctx, bx, by, barW, barH, 10 * scale);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fill();

      const innerH = barH * fillBarPct;
      drawRoundedRect(ctx, bx, by + barH - innerH, barW, innerH, 10 * scale);
      ctx.fillStyle = `${color}cc`;
      ctx.fill();
    };

    drawSide(leftX, 'SEBELUM', pal.danger, 0.34);
    drawSide(rightX, 'SESUDAH', '#c7ff55', 0.86);

    // Center VS badge
    ctx.beginPath();
    ctx.fillStyle = pal.primary;
    ctx.arc(stageCx, stageCy, 26 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#070e20';
    ctx.font = `900 ${Math.round(18 * scale)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VS', stageCx, stageCy + 1);
    ctx.textBaseline = 'alphabetic';
  } else if (motif === 'timeline_roadmap') {
    // Horizontal or vertical connected milestone roadmap
    const steps = facts.keywords.slice(0, 3);
    const nodes = steps.length >= 2 ? steps : ['Tahap 1', 'Tahap 2', 'Tahap 3'];
    const lineX1 = W * 0.14;
    const lineX2 = W * 0.86;
    const ly = stageCy;

    ctx.strokeStyle = `${pal.secondary}66`;
    ctx.lineWidth = 4 * scale;
    ctx.beginPath();
    ctx.moveTo(lineX1, ly);
    ctx.lineTo(lineX2, ly);
    ctx.stroke();

    nodes.forEach((lbl, idxN) => {
      const t = nodes.length === 1 ? 0.5 : idxN / (nodes.length - 1);
      const nx = lineX1 + (lineX2 - lineX1) * t;
      ctx.beginPath();
      ctx.fillStyle = idxN === nodes.length - 1 ? '#c7ff55' : pal.primary;
      ctx.arc(nx, ly, 22 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#070e20';
      ctx.font = `900 ${Math.round(18 * scale)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(idxN + 1), nx, ly + 1);

      ctx.fillStyle = '#f8fafc';
      ctx.font = `700 ${Math.round(17 * scale)}px Inter, system-ui, sans-serif`;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(lbl, nx, ly + (idxN % 2 === 0 ? -42 : 56) * scale);
    });
    if (facts.heroMetric) {
      ctx.fillStyle = pal.highlight;
      ctx.font = `800 ${Math.round(32 * scale)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(facts.heroMetric, stageCx, stageTop + stageH * 0.16);
    }
  } else if (motif === 'time_focus') {
    // Precision clock / focus ring tied to spoken duration/metric
    const r = Math.min(W * 0.25, stageH * 0.36);
    ctx.beginPath();
    ctx.arc(stageCx, stageCy, r, 0, Math.PI * 2);
    ctx.fillStyle = pal.cardBg;
    ctx.fill();
    ctx.strokeStyle = `${pal.secondary}66`;
    ctx.lineWidth = 4 * scale;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(stageCx, stageCy, r - 12 * scale, -Math.PI / 2, -Math.PI / 2 + Math.PI * 1.45);
    ctx.strokeStyle = pal.primary;
    ctx.lineWidth = 10 * scale;
    ctx.lineCap = 'round';
    ctx.stroke();

    // Ticks
    for (let t = 0; t < 12; t++) {
      const ang = (t / 12) * Math.PI * 2;
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = t % 3 === 0 ? 3 * scale : 1.5 * scale;
      ctx.beginPath();
      ctx.moveTo(stageCx + Math.cos(ang) * (r - 24 * scale), stageCy + Math.sin(ang) * (r - 24 * scale));
      ctx.lineTo(stageCx + Math.cos(ang) * (r - 36 * scale), stageCy + Math.sin(ang) * (r - 36 * scale));
      ctx.stroke();
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${Math.round(30 * scale)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(facts.heroMetric || scene.timestampLabel.split('–')[0]?.trim() || 'FOKUS', stageCx, stageCy);
    ctx.textBaseline = 'alphabetic';
  } else if (motif === 'finance_growth') {
    // Rising data bars + glowing trend curve + extracted hero metric
    const barCount = 10;
    const padX = W * 0.1;
    const chartW = W - padX * 2;
    const barW = chartW / (barCount * 1.42);
    const pts: Array<{ x: number; y: number }> = [];
    for (let b = 0; b < barCount; b++) {
      const prog = b / (barCount - 1);
      const bh = stageH * (0.16 + prog * 0.56 + rng() * 0.08);
      const bx = padX + b * (chartW / barCount) + barW * 0.18;
      const by = stageBot - bh;
      const bg = ctx.createLinearGradient(0, by, 0, stageBot);
      bg.addColorStop(0, b === barCount - 1 ? '#c7ff55cc' : `${pal.primary}aa`);
      bg.addColorStop(1, `${pal.primary}12`);
      ctx.fillStyle = bg;
      drawRoundedRect(ctx, bx, by, barW, bh, 6 * scale);
      ctx.fill();
      pts.push({ x: bx + barW / 2, y: by - 14 * scale });
    }
    ctx.beginPath();
    pts.forEach((p, idxP) => (idxP === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.strokeStyle = pal.highlight;
    ctx.lineWidth = Math.max(3, 5 * scale);
    ctx.shadowColor = pal.primary;
    ctx.shadowBlur = 16;
    ctx.stroke();
    ctx.shadowBlur = 0;

    if (facts.heroMetric) {
      drawRoundedRect(ctx, W * 0.1, stageTop, Math.min(W * 0.56, 300 * scale), 68 * scale, 14 * scale);
      ctx.fillStyle = pal.cardBg;
      ctx.fill();
      ctx.strokeStyle = `${pal.highlight}88`;
      ctx.lineWidth = 2 * scale;
      ctx.stroke();
      ctx.fillStyle = '#c7ff55';
      ctx.font = `900 ${Math.round(30 * scale)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(facts.heroMetric, W * 0.1 + 18 * scale, stageTop + 34 * scale);
      ctx.textBaseline = 'alphabetic';
    }
  } else if (motif === 'tech_circuit') {
    const hy = H * 0.62;
    ctx.strokeStyle = `${pal.secondary}38`;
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
    const baseR = Math.min(W, H) * 0.18;
    for (let k = 0; k < 3; k++) {
      ctx.beginPath();
      ctx.strokeStyle = k === 0 ? `${pal.primary}99` : `${pal.secondary}66`;
      ctx.lineWidth = k === 0 ? 4 * scale : 2 * scale;
      ctx.arc(stageCx, stageCy, baseR * (0.65 + k * 0.34), rng() * Math.PI, rng() * Math.PI + Math.PI * 1.4);
      ctx.stroke();
    }
    if (facts.heroMetric) {
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(28 * scale)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(facts.heroMetric, stageCx, stageCy + 10 * scale);
    }
  } else if (motif === 'city_skyline') {
    for (let layer = 0; layer < 2; layer++) {
      const count = layer === 0 ? 11 : 8;
      const bColor = layer === 0 ? 'rgba(9, 14, 28, 0.72)' : 'rgba(6, 10, 20, 0.94)';
      let x = -W * 0.04;
      for (let i = 0; i < count; i++) {
        const bw = (W * 1.1) / count + rng() * (W * 0.03);
        const bh = H * (layer === 0 ? 0.28 + rng() * 0.26 : 0.19 + rng() * 0.24);
        const by = H - bh;
        ctx.fillStyle = bColor;
        ctx.fillRect(x, by, bw * 0.92, bh);
        ctx.fillStyle = layer === 0 ? `${pal.secondary}48` : `${pal.primary}78`;
        for (let wy = by + 18; wy < H - 30; wy += 24) {
          for (let wx = x + 10; wx < x + bw * 0.84; wx += 18) {
            if (rng() > 0.56) ctx.fillRect(wx, wy, 7, 10);
          }
        }
        x += bw * 0.95;
      }
    }
  } else if (motif === 'nature_horizon') {
    ctx.beginPath();
    ctx.fillStyle = `${pal.highlight}99`;
    ctx.arc(glowX, H * 0.36, Math.min(W, H) * 0.13, 0, Math.PI * 2);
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
    for (let a = 0; a < 3; a++) {
      const archW = W * (0.76 - a * 0.2);
      const archH = H * (0.6 - a * 0.1);
      const ax = (W - archW) / 2;
      const ay = H - archH;
      ctx.strokeStyle = a === 2 ? `${pal.highlight}65` : `${pal.primary}40`;
      ctx.lineWidth = Math.max(3, (10 - a * 2) * scale);
      ctx.beginPath();
      ctx.moveTo(ax, H);
      ctx.lineTo(ax, ay + archW * 0.45);
      ctx.arc(W / 2, ay + archW * 0.45, archW / 2, Math.PI, 0);
      ctx.lineTo(ax + archW, H);
      ctx.stroke();
    }
  } else if (motif === 'cosmos_depth') {
    ctx.save();
    ctx.translate(stageCx, stageCy);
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
    // Editorial case study / spotlight card with real extracted narration focal point
    const cardW = Math.min(W * 0.82, 540 * scale);
    const cardH = Math.min(stageH * 0.56, 260 * scale);
    const cx = stageCx - cardW / 2;
    const cy = stageCy - cardH / 2;

    drawRoundedRect(ctx, cx, cy, cardW, cardH, 22 * scale);
    ctx.fillStyle = pal.cardBg;
    ctx.fill();
    ctx.strokeStyle = `${pal.primary}88`;
    ctx.lineWidth = 2.5 * scale;
    ctx.stroke();

    if (facts.heroMetric) {
      ctx.fillStyle = '#c7ff55';
      ctx.font = `900 ${Math.round(42 * scale)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(facts.heroMetric, stageCx, cy + cardH * 0.36);
    }

    ctx.fillStyle = '#f8fafc';
    ctx.font = `800 ${Math.round(24 * scale)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    const headlineLines = wrapTextLines(ctx, scene.visualTitle, cardW - 56 * scale, 2);
    headlineLines.forEach((ln, li) => {
      ctx.fillText(ln, stageCx, cy + cardH * (facts.heroMetric ? 0.6 : 0.45) + li * 30 * scale);
    });

    if (facts.keywords.length) {
      ctx.fillStyle = pal.secondary;
      ctx.font = `700 ${Math.round(14 * scale)}px Inter, system-ui, sans-serif`;
      ctx.fillText(facts.keywords.slice(0, 3).join('  •  ').toUpperCase(), stageCx, cy + cardH - 24 * scale);
    }
  }
  ctx.restore();

  // 3. Subtle top editorial bar: scene index + timestampLabel so visual is visibly anchored to timeline
  const padTop = Math.round(26 * scale);
  const padSide = Math.round(28 * scale);
  const labelText = [
    totalScenes ? `ADEGAN ${index + 1}/${totalScenes}` : `ADEGAN ${index + 1}`,
    scene.timestampLabel || '',
  ]
    .filter(Boolean)
    .join('  •  ');
  ctx.font = `700 ${Math.round(15 * scale)}px ui-monospace, SFMono-Regular, monospace`;
  const chipW = Math.min(W - padSide * 2, ctx.measureText(labelText).width + 30 * scale);
  drawRoundedRect(ctx, padSide, padTop, chipW, 34 * scale, 10 * scale);
  ctx.fillStyle = 'rgba(7, 14, 32, 0.72)';
  ctx.fill();
  ctx.strokeStyle = `${pal.primary}80`;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#c7ff55';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(labelText, padSide + 15 * scale, padTop + 17 * scale);
  ctx.textBaseline = 'alphabetic';

  // Thin top timeline progress bar
  if (totalScenes && totalScenes > 1) {
    const barY = padTop + 44 * scale;
    const barW = W - padSide * 2;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(padSide, barY, barW, 4 * scale);
    ctx.fillStyle = pal.primary;
    ctx.fillRect(padSide, barY, barW * ((index + 1) / totalScenes), 4 * scale);
  }

  // Bottom shadow anchor for clean burn-in caption legibility
  const scrim = ctx.createLinearGradient(0, H * 0.56, 0, H);
  scrim.addColorStop(0, 'transparent');
  scrim.addColorStop(1, 'rgba(4, 8, 18, 0.78)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, W, H);

  return canvas.toDataURL('image/jpeg', 0.88);
}

export async function generateAutoSceneVisual(params: {
  scene: AiScene;
  index: number;
  totalScenes?: number;
  videoTitle?: string;
  prevVisualTitle?: string;
  nextVisualTitle?: string;
  theme: AiTheme;
  aspectRatio: AiAspectRatio;
  videoType: string;
  imageEngineMode: AiImageEngineMode;
  imageStyle?: AiImageStyle;
  localImageEndpoint?: string;
  clientMode: 'desktop' | 'web';
  signal?: AbortSignal;
}): Promise<{
  dataUrl: string;
  source: AiSceneImageSource;
  fallbackNote?: string;
  matchedKeywords?: string[];
  visualSummary?: string;
}> {
  const {
    scene,
    index,
    totalScenes,
    videoTitle,
    prevVisualTitle,
    nextVisualTitle,
    theme,
    aspectRatio,
    videoType,
    imageEngineMode,
    imageStyle = 'stickman',
    localImageEndpoint,
    clientMode,
    signal,
  } = params;
  const spec = getAiAspectRatioSpec(aspectRatio);

  // Instant Studio Art engine works offline/anywhere with zero network calls
  if (imageEngineMode === 'studio_art') {
    const dataUrl = renderStudioSceneArt({
      scene,
      index,
      totalScenes,
      theme,
      aspectRatio,
      videoType,
      imageStyle,
    });
    return { dataUrl, source: 'studio_art' };
  }

  // Try server endpoint for Google Flow-grade Stickman raster AI, BYOK Raster, or Local SD endpoint
  try {
    const res = await fetch('/api/ai-video/scene-image', {
      method: 'POST',
      headers: getByokFetchHeaders({ 'Content-Type': 'application/json' }),
      signal,
      body: JSON.stringify({
        visualTitle: scene.visualTitle,
        imagePrompt: scene.imagePrompt || scene.narration,
        narration: scene.narration,
        timestampLabel: scene.timestampLabel,
        durationSec: scene.durationSec,
        sceneIndex: index,
        totalScenes,
        videoTitle,
        prevVisualTitle,
        nextVisualTitle,
        videoType,
        aspectRatio,
        width: spec.width,
        height: spec.height,
        theme,
        engineMode: imageEngineMode,
        imageStyle,
        localImageEndpoint: localImageEndpoint?.trim() || undefined,
        clientMode,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        imageDataUrl?: string;
        source?: AiSceneImageSource;
        matchedKeywords?: string[];
        visualSummary?: string;
      };
      if (data.imageDataUrl) {
        const normalizedUrl = await rasterizeImageUrlToCanvasDataUrl(
          data.imageDataUrl,
          spec.width,
          spec.height
        );
        return {
          dataUrl: normalizedUrl,
          source: data.source || (imageEngineMode === 'local_image' ? 'local_image' : 'ai_raster'),
          matchedKeywords: data.matchedKeywords,
          visualSummary: data.visualSummary,
        };
      }
    }
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
  }

  // Clean script-and-timestamp-grounded Stickman / Studio Art fallback
  const fallbackUrl = renderStudioSceneArt({
    scene,
    index,
    totalScenes,
    theme,
    aspectRatio,
    videoType,
    imageStyle,
  });
  return {
    dataUrl: fallbackUrl,
    source: 'studio_art',
    fallbackNote:
      imageEngineMode === 'local_image'
        ? tActive('utils.artLocalFallback')
        : tActive('utils.artUsingLocal'),
  };
}
