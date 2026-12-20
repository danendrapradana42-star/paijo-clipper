import type { AiAspectRatio, AiScene } from '../types/clipper';
import { getAiAspectRatioSpec } from './aiPipeline';

export interface StickmanFacts {
  motif: string;
  heroMetric: string | null;
  keywords: string[];
}

const INK = '#1d1e22';
const APRON_RED = '#c44536';
const SHIRT_GREEN = '#5ea155';
const APRON_BLUE = '#4672b0';
const WOOD_TOP = '#c58f5b';
const WOOD_SIDE = '#9d6b3f';
const WOOD_DARK = '#7b502c';
const WALL_CREAM = '#f3e7cf';
const WALL_YELLOW = '#f7efb6';
const WALL_BLUE_SKY = '#cde8f4';
const WALL_NIGHT = '#485d70';
const COIN_GOLD = '#f4c542';
const COIN_EDGE = '#c9931c';
const ARROW_RED = '#df4538';

function inkStroke(ctx: CanvasRenderingContext2D, w: number) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = w;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
}

function rrect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawCoin(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  lw: number
) {
  // Coin thickness
  ctx.fillStyle = COIN_EDGE;
  ctx.beginPath();
  ctx.ellipse(cx, cy + ry * 0.45, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  inkStroke(ctx, lw);
  ctx.stroke();

  // Coin top face
  ctx.fillStyle = COIN_GOLD;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  inkStroke(ctx, lw);
  ctx.stroke();

  // Subtle highlight arc
  ctx.strokeStyle = '#fff3b0';
  ctx.lineWidth = lw * 0.65;
  ctx.beginPath();
  ctx.arc(cx, cy, rx * 0.56, Math.PI * 1.1, Math.PI * 1.75);
  ctx.stroke();
}

type Mood = 'happy' | 'shock' | 'sad' | 'think' | 'confident' | 'tired';

function drawStickman(
  ctx: CanvasRenderingContext2D,
  params: {
    cx: number;
    feetY: number;
    s: number;
    outfit: 'red_apron' | 'green_shirt' | 'blue_apron' | 'plain';
    mood: Mood;
    facing?: 1 | -1;
    pose?:
      | 'idle'
      | 'thumbs_up'
      | 'shock_arms'
      | 'hold_wallet'
      | 'chin_rest'
      | 'present'
      | 'point_down'
      | 'carry_plates';
    seated?: boolean;
  }
) {
  const {
    cx,
    feetY,
    s,
    outfit,
    mood,
    facing = 1,
    pose = 'idle',
    seated = false,
  } = params;
  const lw = Math.max(2.2, 3.2 * s);
  const headR = 44 * s;
  const torsoH = (seated ? 76 : 92) * s;
  const legH = seated ? 58 * s : 74 * s;
  const hipY = feetY - legH;
  const shoulderY = hipY - torsoH;
  const headCy = shoulderY - headR - 4 * s;

  ctx.save();
  // Soft oval ground contact shadow so characters sit solidly on the floor
  if (!seated) {
    ctx.fillStyle = 'rgba(28, 29, 33, 0.14)';
    ctx.beginPath();
    ctx.ellipse(cx + facing * 2 * s, feetY + 3 * s, 32 * s, 8 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  inkStroke(ctx, lw * 1.35);

  // Smooth slightly-curved stick legs
  if (!seated) {
    ctx.beginPath();
    ctx.moveTo(cx - 9 * s, hipY);
    ctx.quadraticCurveTo(cx - 17 * s, hipY + legH * 0.5, cx - 18 * s, feetY);
    ctx.moveTo(cx + 9 * s, hipY);
    ctx.quadraticCurveTo(cx + 18 * s, hipY + legH * 0.5, cx + 20 * s, feetY);
    ctx.stroke();

    // Rounded cartoon feet
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(cx - 18 * s + facing * 5 * s, feetY, 8.5 * s, 4.4 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 20 * s + facing * 5 * s, feetY, 8.5 * s, 4.4 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(cx - 8 * s, hipY);
    ctx.quadraticCurveTo(cx + facing * 24 * s, hipY + 2 * s, cx + facing * 28 * s, hipY + 12 * s);
    ctx.quadraticCurveTo(cx + facing * 30 * s, hipY + legH * 0.55, cx + facing * 28 * s, feetY);
    ctx.stroke();
  }

  // Torso / Outfit
  if (outfit === 'plain') {
    inkStroke(ctx, lw * 1.45);
    ctx.beginPath();
    ctx.moveTo(cx, shoulderY);
    ctx.lineTo(cx, hipY);
    ctx.stroke();
  } else {
    const color =
      outfit === 'red_apron'
        ? APRON_RED
        : outfit === 'blue_apron'
          ? APRON_BLUE
          : SHIRT_GREEN;
    if (outfit === 'green_shirt') {
      rrect(ctx, cx - 22 * s, shoulderY + 2 * s, 44 * s, torsoH - 2 * s, 10 * s);
      ctx.fillStyle = color;
      ctx.fill();
      inkStroke(ctx, lw);
      ctx.stroke();
    } else {
      // Inner white shirt
      rrect(ctx, cx - 20 * s, shoulderY + 2 * s, 40 * s, torsoH - 8 * s, 9 * s);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      inkStroke(ctx, lw * 0.9);
      ctx.stroke();

      // Bib apron overlay
      ctx.beginPath();
      ctx.moveTo(cx - 14 * s, shoulderY + 18 * s);
      ctx.lineTo(cx + 14 * s, shoulderY + 18 * s);
      ctx.lineTo(cx + 22 * s, hipY + 22 * s);
      ctx.lineTo(cx - 22 * s, hipY + 22 * s);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      inkStroke(ctx, lw);
      ctx.stroke();

      // Neck strap
      ctx.beginPath();
      ctx.moveTo(cx - 11 * s, shoulderY + 18 * s);
      ctx.lineTo(cx - 8 * s, shoulderY + 1 * s);
      ctx.moveTo(cx + 11 * s, shoulderY + 18 * s);
      ctx.lineTo(cx + 8 * s, shoulderY + 1 * s);
      ctx.stroke();
    }
  }

  // Arms & cartoon white hands
  const drawHand = (hx: number, hy: number, r = 9.5 * s) => {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(hx, hy, r, 0, Math.PI * 2);
    ctx.fill();
    inkStroke(ctx, lw * 0.85);
    ctx.stroke();
  };

  inkStroke(ctx, lw * 1.25);
  if (pose === 'shock_arms') {
    ctx.beginPath();
    ctx.moveTo(cx - 16 * s, shoulderY + 14 * s);
    ctx.lineTo(cx - 46 * s, shoulderY - 12 * s);
    ctx.lineTo(cx - 58 * s, shoulderY - 46 * s);
    ctx.moveTo(cx + 16 * s, shoulderY + 14 * s);
    ctx.lineTo(cx + 48 * s, shoulderY - 14 * s);
    ctx.lineTo(cx + 60 * s, shoulderY - 50 * s);
    ctx.stroke();
    drawHand(cx - 58 * s, shoulderY - 48 * s, 10 * s);
    drawHand(cx + 60 * s, shoulderY - 52 * s, 10 * s);
  } else if (pose === 'thumbs_up') {
    ctx.beginPath();
    ctx.moveTo(cx - 18 * s, shoulderY + 16 * s);
    ctx.lineTo(cx - 32 * s, hipY - 8 * s);
    ctx.lineTo(cx - 12 * s, hipY - 2 * s);
    ctx.moveTo(cx + 18 * s, shoulderY + 16 * s);
    ctx.lineTo(cx + facing * 42 * s, shoulderY + 10 * s);
    ctx.lineTo(cx + facing * 58 * s, shoulderY - 10 * s);
    ctx.stroke();
    drawHand(cx - 10 * s, hipY - 2 * s, 8.5 * s);
    const thx = cx + facing * 60 * s;
    const thy = shoulderY - 12 * s;
    drawHand(thx, thy, 9.5 * s);
    // Thumb up nub
    ctx.fillStyle = '#ffffff';
    rrect(ctx, thx - 4 * s, thy - 16 * s, 8 * s, 14 * s, 4 * s);
    ctx.fill();
    inkStroke(ctx, lw * 0.8);
    ctx.stroke();
  } else if (pose === 'hold_wallet') {
    ctx.beginPath();
    ctx.moveTo(cx - 16 * s, shoulderY + 14 * s);
    ctx.lineTo(cx - 2 * s, shoulderY + 48 * s);
    ctx.lineTo(cx + facing * 26 * s, shoulderY + 52 * s);
    ctx.moveTo(cx + 16 * s, shoulderY + 14 * s);
    ctx.lineTo(cx + facing * 42 * s, shoulderY + 42 * s);
    ctx.lineTo(cx + facing * 44 * s, shoulderY + 52 * s);
    ctx.stroke();
    // Open empty brown wallet
    const wx = cx + facing * 34 * s;
    const wy = shoulderY + 52 * s;
    ctx.save();
    ctx.translate(wx, wy);
    ctx.rotate(facing * 0.25);
    ctx.fillStyle = '#6f4224';
    rrect(ctx, -20 * s, -10 * s, 40 * s, 26 * s, 5 * s);
    ctx.fill();
    inkStroke(ctx, lw * 0.85);
    ctx.stroke();
    ctx.fillStyle = '#472814';
    ctx.beginPath();
    ctx.moveTo(-18 * s, -8 * s);
    ctx.lineTo(0, 6 * s);
    ctx.lineTo(18 * s, -8 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    drawHand(cx + facing * 22 * s, shoulderY + 52 * s, 8.5 * s);
    drawHand(cx + facing * 46 * s, shoulderY + 52 * s, 8.5 * s);
  } else if (pose === 'chin_rest') {
    ctx.beginPath();
    ctx.moveTo(cx - 16 * s, shoulderY + 16 * s);
    ctx.lineTo(cx - 28 * s, shoulderY + 54 * s);
    ctx.lineTo(cx - 6 * s, shoulderY + 58 * s);
    ctx.moveTo(cx + 16 * s, shoulderY + 16 * s);
    ctx.lineTo(cx + facing * 32 * s, shoulderY + 46 * s);
    ctx.lineTo(cx + facing * 14 * s, headCy + headR * 0.72);
    ctx.stroke();
    drawHand(cx + facing * 14 * s, headCy + headR * 0.72, 9 * s);
  } else if (pose === 'present') {
    ctx.beginPath();
    ctx.moveTo(cx - 16 * s, shoulderY + 18 * s);
    ctx.lineTo(cx - facing * 36 * s, shoulderY + 34 * s);
    ctx.lineTo(cx - facing * 16 * s, hipY - 4 * s);
    ctx.moveTo(cx + 16 * s, shoulderY + 16 * s);
    ctx.lineTo(cx + facing * 48 * s, shoulderY + 4 * s);
    ctx.lineTo(cx + facing * 72 * s, shoulderY - 12 * s);
    ctx.stroke();
    drawHand(cx - facing * 16 * s, hipY - 4 * s, 8.5 * s);
    drawHand(cx + facing * 74 * s, shoulderY - 14 * s, 10 * s);
  } else if (pose === 'point_down') {
    ctx.beginPath();
    ctx.moveTo(cx - 16 * s, shoulderY + 18 * s);
    ctx.lineTo(cx - facing * 32 * s, hipY - 4 * s);
    ctx.moveTo(cx + 16 * s, shoulderY + 16 * s);
    ctx.lineTo(cx + facing * 52 * s, shoulderY + 46 * s);
    ctx.lineTo(cx + facing * 82 * s, shoulderY + 72 * s);
    ctx.stroke();
    drawHand(cx + facing * 84 * s, shoulderY + 74 * s, 9.5 * s);
  } else if (pose === 'carry_plates') {
    ctx.beginPath();
    ctx.moveTo(cx - 16 * s, shoulderY + 16 * s);
    ctx.lineTo(cx - facing * 26 * s, shoulderY + 42 * s);
    ctx.lineTo(cx + facing * 14 * s, shoulderY + 40 * s);
    ctx.moveTo(cx + 16 * s, shoulderY + 16 * s);
    ctx.lineTo(cx + facing * 42 * s, shoulderY + 38 * s);
    ctx.lineTo(cx + facing * 58 * s, shoulderY + 30 * s);
    ctx.stroke();
    // Tray with 2 stacked white plates
    const tx = cx + facing * 36 * s;
    const ty = shoulderY + 32 * s;
    ctx.fillStyle = '#c58f5b';
    rrect(ctx, tx - 30 * s, ty, 60 * s, 7 * s, 3 * s);
    ctx.fill();
    inkStroke(ctx, lw * 0.75);
    ctx.stroke();
    drawRicePlate(ctx, tx - 6 * s, ty - 2 * s, s * 0.44, lw * 0.65);
    drawRicePlate(ctx, tx + 10 * s, ty - 11 * s, s * 0.44, lw * 0.65);
    drawHand(cx + facing * 14 * s, shoulderY + 40 * s, 8 * s);
    drawHand(cx + facing * 58 * s, shoulderY + 30 * s, 8 * s);
  } else {
    ctx.beginPath();
    ctx.moveTo(cx - 18 * s, shoulderY + 16 * s);
    ctx.lineTo(cx - 32 * s, shoulderY + 58 * s);
    ctx.moveTo(cx + 18 * s, shoulderY + 16 * s);
    ctx.lineTo(cx + 32 * s, shoulderY + 58 * s);
    ctx.stroke();
    drawHand(cx - 32 * s, shoulderY + 60 * s, 8.5 * s);
    drawHand(cx + 32 * s, shoulderY + 60 * s, 8.5 * s);
  }

  // Head — big pure white circle with crisp black ink outline & subtle soft shade
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, headCy, headR, 0, Math.PI * 2);
  ctx.fill();

  // Soft comic cel-shadow on lower-back cheek
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, headCy, headR - lw * 0.4, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = 'rgba(218, 224, 232, 0.42)';
  ctx.beginPath();
  ctx.arc(cx - facing * headR * 0.24, headCy + headR * 0.14, headR * 1.02, 0, Math.PI * 2);
  ctx.arc(cx + facing * headR * 0.1, headCy - headR * 0.12, headR * 0.96, 0, Math.PI * 2, true);
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, headCy, headR, 0, Math.PI * 2);
  inkStroke(ctx, lw * 1.1);
  ctx.stroke();

  // Expressive eyes, eyebrows, mouth
  const fx = cx + facing * 6 * s;
  const eyeY = headCy - 4 * s;
  inkStroke(ctx, lw * 0.95);

  if (mood === 'shock') {
    // Wide oval eyes + tiny pupils
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(fx - 13 * s, eyeY, 9 * s, 11 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(fx + 13 * s, eyeY, 9 * s, 11 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(fx - 12 * s, eyeY + 1 * s, 3 * s, 0, Math.PI * 2);
    ctx.arc(fx + 14 * s, eyeY + 1 * s, 3 * s, 0, Math.PI * 2);
    ctx.fill();
    // High raised brows
    ctx.beginPath();
    ctx.moveTo(fx - 22 * s, eyeY - 19 * s);
    ctx.quadraticCurveTo(fx - 13 * s, eyeY - 27 * s, fx - 4 * s, eyeY - 19 * s);
    ctx.moveTo(fx + 4 * s, eyeY - 19 * s);
    ctx.quadraticCurveTo(fx + 13 * s, eyeY - 27 * s, fx + 22 * s, eyeY - 19 * s);
    ctx.stroke();
    // Open shocked mouth
    ctx.fillStyle = '#2d2d30';
    ctx.beginPath();
    ctx.ellipse(fx, headCy + 20 * s, 11 * s, 13 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e06c65';
    ctx.beginPath();
    ctx.arc(fx, headCy + 26 * s, 7 * s, Math.PI, 0);
    ctx.fill();
  } else if (mood === 'sad') {
    // Droopy sad brows
    ctx.beginPath();
    ctx.moveTo(fx - 22 * s, eyeY - 8 * s);
    ctx.lineTo(fx - 5 * s, eyeY - 14 * s);
    ctx.moveTo(fx + 22 * s, eyeY - 8 * s);
    ctx.lineTo(fx + 5 * s, eyeY - 14 * s);
    ctx.stroke();
    // Curved sad eyes
    ctx.beginPath();
    ctx.arc(fx - 12 * s, eyeY + 4 * s, 5 * s, Math.PI * 0.15, Math.PI * 0.85);
    ctx.moveTo(fx + 7 * s, eyeY + 6 * s);
    ctx.arc(fx + 12 * s, eyeY + 4 * s, 5 * s, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
    // Downward frown
    ctx.beginPath();
    ctx.arc(fx, headCy + 24 * s, 11 * s, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  } else if (mood === 'think') {
    // Asymmetric eyebrows
    ctx.beginPath();
    ctx.moveTo(fx - 20 * s, eyeY - 12 * s);
    ctx.lineTo(fx - 5 * s, eyeY - 16 * s);
    ctx.moveTo(fx + 5 * s, eyeY - 11 * s);
    ctx.lineTo(fx + 21 * s, eyeY - 13 * s);
    ctx.stroke();
    // Dot eyes looking sideways
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(fx - 10 * s, eyeY, 4.2 * s, 0, Math.PI * 2);
    ctx.arc(fx + 15 * s, eyeY, 4.2 * s, 0, Math.PI * 2);
    ctx.fill();
    // Wavy skeptical mouth
    ctx.beginPath();
    ctx.moveTo(fx - 10 * s, headCy + 19 * s);
    ctx.quadraticCurveTo(fx, headCy + 14 * s, fx + 12 * s, headCy + 21 * s);
    ctx.stroke();
  } else if (mood === 'tired') {
    // Half-lidded tired eyes + slight sloped brows + small sweat drop (no nose, no hair)
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(fx - 12 * s, eyeY + 3 * s, 3.6 * s, 0, Math.PI * 2);
    ctx.arc(fx + 12 * s, eyeY + 3 * s, 3.6 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx - 20 * s, eyeY - 3 * s);
    ctx.lineTo(fx - 4 * s, eyeY - 1 * s);
    ctx.moveTo(fx + 4 * s, eyeY - 1 * s);
    ctx.lineTo(fx + 20 * s, eyeY - 3 * s);
    ctx.moveTo(fx - 18 * s, eyeY - 11 * s);
    ctx.lineTo(fx - 5 * s, eyeY - 15 * s);
    ctx.moveTo(fx + 5 * s, eyeY - 15 * s);
    ctx.lineTo(fx + 18 * s, eyeY - 11 * s);
    ctx.stroke();
    // Flat tired mouth
    ctx.beginPath();
    ctx.moveTo(fx - 10 * s, headCy + 20 * s);
    ctx.quadraticCurveTo(fx, headCy + 16 * s, fx + 10 * s, headCy + 22 * s);
    ctx.stroke();
    // Small sweat drop on temple
    const dx = cx - facing * (headR * 0.62);
    const dy = headCy - headR * 0.28;
    ctx.fillStyle = '#9be0ff';
    ctx.beginPath();
    ctx.moveTo(dx, dy - 10 * s);
    ctx.quadraticCurveTo(dx + 8 * s, dy + 2 * s, dx, dy + 8 * s);
    ctx.quadraticCurveTo(dx - 8 * s, dy + 2 * s, dx, dy - 10 * s);
    ctx.closePath();
    ctx.fill();
    inkStroke(ctx, lw * 0.65);
    ctx.stroke();
  } else if (mood === 'confident') {
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(fx - 11 * s, eyeY, 4 * s, 0, Math.PI * 2);
    ctx.arc(fx + 13 * s, eyeY, 4 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx - 19 * s, eyeY - 11 * s);
    ctx.lineTo(fx - 4 * s, eyeY - 9 * s);
    ctx.moveTo(fx + 4 * s, eyeY - 9 * s);
    ctx.lineTo(fx + 20 * s, eyeY - 12 * s);
    ctx.stroke();
    // Big confident smile
    ctx.beginPath();
    ctx.arc(fx, headCy + 12 * s, 14 * s, Math.PI * 0.15, Math.PI * 0.85);
    ctx.stroke();
  } else {
    // Happy warm smile
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(fx - 12 * s, eyeY, 4.2 * s, 0, Math.PI * 2);
    ctx.arc(fx + 12 * s, eyeY, 4.2 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx - 19 * s, eyeY - 12 * s);
    ctx.quadraticCurveTo(fx - 12 * s, eyeY - 16 * s, fx - 5 * s, eyeY - 12 * s);
    ctx.moveTo(fx + 5 * s, eyeY - 12 * s);
    ctx.quadraticCurveTo(fx + 12 * s, eyeY - 16 * s, fx + 19 * s, eyeY - 12 * s);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(fx, headCy + 11 * s, 14 * s, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

function drawRedArrowUp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  botY: number,
  s: number
) {
  const lw = Math.max(2.2, 3.2 * s);
  const hw = 18 * s;
  const headW = 44 * s;
  const headH = 44 * s;

  // Motion puff beneath arrow
  ctx.fillStyle = '#f3f1e9';
  inkStroke(ctx, lw * 0.75);
  ctx.beginPath();
  ctx.arc(cx - 22 * s, botY - 2 * s, 14 * s, 0, Math.PI * 2);
  ctx.arc(cx, botY - 10 * s, 18 * s, 0, Math.PI * 2);
  ctx.arc(cx + 22 * s, botY - 2 * s, 13 * s, 0, Math.PI * 2);
  ctx.fill();

  // Motion speed lines
  inkStroke(ctx, lw * 0.85);
  ctx.beginPath();
  ctx.moveTo(cx - 34 * s, botY - 26 * s);
  ctx.lineTo(cx - 34 * s, botY - 68 * s);
  ctx.moveTo(cx + 34 * s, botY - 22 * s);
  ctx.lineTo(cx + 34 * s, botY - 58 * s);
  ctx.stroke();

  // Bold red arrow
  ctx.fillStyle = ARROW_RED;
  inkStroke(ctx, lw);
  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.lineTo(cx + headW, topY + headH);
  ctx.lineTo(cx + hw, topY + headH);
  ctx.lineTo(cx + hw, botY - 16 * s);
  ctx.lineTo(cx - hw, botY - 16 * s);
  ctx.lineTo(cx - hw, topY + headH);
  ctx.lineTo(cx - headW, topY + headH);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawWoodenCounter(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  lw: number
) {
  ctx.fillStyle = WOOD_SIDE;
  ctx.fillRect(x, y + 18, w, h - 18);
  inkStroke(ctx, lw);
  ctx.strokeRect(x, y + 18, w, h - 18);

  ctx.fillStyle = WOOD_TOP;
  ctx.fillRect(x - 10, y, w + 20, 22);
  inkStroke(ctx, lw);
  ctx.strokeRect(x - 10, y, w + 20, 22);

  // Subtle wood grain lines
  ctx.strokeStyle = WOOD_DARK;
  ctx.lineWidth = lw * 0.45;
  ctx.beginPath();
  ctx.moveTo(x + w * 0.14, y + 11);
  ctx.lineTo(x + w * 0.42, y + 11);
  ctx.moveTo(x + w * 0.6, y + 10);
  ctx.lineTo(x + w * 0.88, y + 10);
  ctx.stroke();
}

function drawRicePlate(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  lw: number
) {
  // White plate
  ctx.fillStyle = '#f8f9fa';
  ctx.beginPath();
  ctx.ellipse(cx, cy, 48 * s, 14 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  inkStroke(ctx, lw * 0.85);
  ctx.stroke();

  // Rice mound
  ctx.fillStyle = '#fffdf7';
  ctx.beginPath();
  ctx.arc(cx - 10 * s, cy - 6 * s, 21 * s, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Fried chicken leg
  ctx.fillStyle = '#d18235';
  ctx.beginPath();
  ctx.ellipse(cx + 18 * s, cy - 9 * s, 18 * s, 11 * s, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Green veggie leaf
  ctx.fillStyle = '#5da14e';
  ctx.beginPath();
  ctx.ellipse(cx + 2 * s, cy + 1 * s, 14 * s, 6 * s, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawHangingBulb(
  ctx: CanvasRenderingContext2D,
  cx: number,
  topY: number,
  len: number,
  s: number,
  glow: boolean
) {
  const lw = Math.max(1.8, 2.5 * s);
  inkStroke(ctx, lw * 0.8);
  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.lineTo(cx, topY + len);
  ctx.stroke();

  if (glow) {
    const rad = ctx.createRadialGradient(cx, topY + len + 10 * s, 2, cx, topY + len + 10 * s, 86 * s);
    rad.addColorStop(0, 'rgba(255, 226, 110, 0.6)');
    rad.addColorStop(1, 'rgba(255, 226, 110, 0)');
    ctx.fillStyle = rad;
    ctx.beginPath();
    ctx.arc(cx, topY + len + 10 * s, 86 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = glow ? '#ffe066' : '#f1ebe0';
  ctx.beginPath();
  ctx.arc(cx, topY + len + 10 * s, 10 * s, 0, Math.PI * 2);
  ctx.fill();
  inkStroke(ctx, lw * 0.7);
  ctx.stroke();
}

function drawWallShelf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  s: number,
  lw: number
) {
  ctx.fillStyle = '#c58f5b';
  ctx.fillRect(x, y, w, 10 * s);
  inkStroke(ctx, lw * 0.7);
  ctx.strokeRect(x, y, w, 10 * s);

  // Cute spice jars
  const colors = ['#d6c3a5', '#e4b363', '#b8d4be'];
  for (let i = 0; i < 3; i++) {
    const jx = x + 18 * s + i * 32 * s;
    ctx.fillStyle = colors[i];
    rrect(ctx, jx, y - 24 * s, 18 * s, 24 * s, 4 * s);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8b5e34';
    ctx.fillRect(jx + 2 * s, y - 29 * s, 14 * s, 6 * s);
  }
}

/**
 * Hand-drawn 2D Indonesian stickman comic illustration renderer modeled after the
 * user's Google Flow visual reference (/assets/aistudio/image_9ed11df6.png).
 */
export function renderStickmanSceneArt(params: {
  scene: AiScene;
  index: number;
  totalScenes?: number;
  aspectRatio: AiAspectRatio;
  facts: StickmanFacts;
}): string {
  const { scene, aspectRatio, facts } = params;
  const spec = getAiAspectRatioSpec(aspectRatio);
  const W = spec.width;
  const H = spec.height;
  const isPortrait = H > W;
  const s = (Math.min(W, H) / 720) * (isPortrait ? 0.96 : 1.04);
  const lw = Math.max(2.2, 3.2 * s);
  const motif = facts.motif;
  const isFoodContext =
    /(warung|kedai makan|rumah makan|restoran|warteg|kuliner|makanan|nasi|ayam|food stall|eatery|diner|restaurant)/i.test(
      `${scene.visualTitle} ${scene.narration}`
    );

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  // Pick scene backdrop matching the Google Flow reference palette
  if (motif === 'busy_queue') {
    // [SCENE 01] Busy roadside Indonesian warung at lunchtime:
    // bright midday sun, warm yellow, orange and light blue flat palette;
    // long queue on the left, wooden counter & red-apron tired owner on the right, blue-apron helper carrying plates.
    ctx.fillStyle = '#b9e3f5';
    ctx.fillRect(0, 0, W, H * 0.64);
    // Warm midday sun glow
    const sunX = W * 0.16;
    const sunY = H * 0.14;
    ctx.fillStyle = '#ffe27a';
    ctx.beginPath();
    ctx.arc(sunX, sunY, 34 * s, 0, Math.PI * 2);
    ctx.fill();
    inkStroke(ctx, lw * 0.6);
    ctx.stroke();

    // Warm street / ground
    ctx.fillStyle = '#f2d9a0';
    ctx.fillRect(0, H * 0.64, W, H * 0.36);
    ctx.fillStyle = '#d9bf86';
    ctx.fillRect(0, H * 0.78, W, H * 0.22);

    // Roadside warung structure on right side with corrugated tin roof
    const wx = W * 0.44;
    const wy = H * 0.22;
    const ww = W * 0.54;
    const wh = H * 0.52;
    ctx.fillStyle = '#f5e6c8';
    ctx.fillRect(wx, wy, ww, wh);
    inkStroke(ctx, lw * 0.9);
    ctx.strokeRect(wx, wy, ww, wh);

    // Slanted tin roof + orange awning edge
    ctx.fillStyle = '#9aa8b4';
    ctx.beginPath();
    ctx.moveTo(wx - 44 * s, wy + 8 * s);
    ctx.lineTo(wx + ww + 20 * s, wy - 36 * s);
    ctx.lineTo(wx + ww + 20 * s, wy + 18 * s);
    ctx.lineTo(wx - 44 * s, wy + 40 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Corrugation lines
    inkStroke(ctx, lw * 0.5);
    for (let r = 0; r < 6; r++) {
      const rx = wx - 24 * s + r * (ww * 0.18);
      ctx.beginPath();
      ctx.moveTo(rx, wy + 28 * s - r * 5 * s);
      ctx.lineTo(rx + 18 * s, wy - 2 * s - r * 5 * s);
      ctx.stroke();
    }
    // Warm orange accent valence under tin roof
    ctx.fillStyle = '#e88b3d';
    ctx.fillRect(wx - 40 * s, wy + 34 * s, ww + 48 * s, 14 * s);
    inkStroke(ctx, lw * 0.7);
    ctx.strokeRect(wx - 40 * s, wy + 34 * s, ww + 48 * s, 14 * s);

    // Simple wooden table & bench on front edge
    ctx.fillStyle = WOOD_TOP;
    ctx.fillRect(W * 0.08, H * 0.84, W * 0.22, 16 * s);
    inkStroke(ctx, lw * 0.7);
    ctx.strokeRect(W * 0.08, H * 0.84, W * 0.22, 16 * s);

    // Red-apron owner standing behind counter on the right looking busy & a little tired
    drawStickman(ctx, {
      cx: W * 0.78,
      feetY: H * 0.73,
      s: s * 0.96,
      outfit: 'red_apron',
      mood: 'tired',
      facing: -1,
      pose: 'idle',
    });

    // Wooden service counter on the right
    drawWoodenCounter(ctx, W * 0.5, H * 0.62, W * 0.48, H * 0.2, lw * 0.9);

    // Steaming pot of rice on counter
    const potX = W * 0.62;
    const potY = H * 0.585;
    ctx.fillStyle = '#cfd8df';
    rrect(ctx, potX - 24 * s, potY, 48 * s, 32 * s, 6 * s);
    ctx.fill();
    inkStroke(ctx, lw * 0.7);
    ctx.stroke();
    ctx.fillStyle = '#fffdf7';
    ctx.beginPath();
    ctx.arc(potX, potY, 20 * s, Math.PI, 0);
    ctx.fill();
    ctx.stroke();
    // Gentle steam curls
    inkStroke(ctx, lw * 0.55);
    for (let st = -1; st <= 1; st++) {
      ctx.beginPath();
      ctx.moveTo(potX + st * 11 * s, potY - 24 * s);
      ctx.quadraticCurveTo(potX + st * 11 * s + 6 * s, potY - 36 * s, potX + st * 11 * s, potY - 48 * s);
      ctx.stroke();
    }

    // Fried chicken plate display
    drawRicePlate(ctx, W * 0.72, H * 0.612, s * 0.72, lw * 0.7);

    // Blue-apron helper carrying plates near front-right of counter
    drawStickman(ctx, {
      cx: W * 0.57,
      feetY: H * 0.86,
      s: s * 0.86,
      outfit: 'blue_apron',
      mood: 'happy',
      facing: 1,
      pose: 'carry_plates',
    });

    // Long queue of simple stickman customers reaching from left side out to the street
    const queueCount = isPortrait ? 4 : 5;
    for (let q = 0; q < queueCount; q++) {
      const qx = W * (0.08 + q * (isPortrait ? 0.095 : 0.082));
      const qFeet = H * (0.76 + (q % 2) * 0.018);
      drawStickman(ctx, {
        cx: qx,
        feetY: qFeet,
        s: s * (0.74 + q * 0.02),
        outfit: q === queueCount - 1 ? 'green_shirt' : 'plain',
        mood: q === 0 ? 'think' : q === queueCount - 1 ? 'happy' : 'think',
        facing: 1,
        pose: 'idle',
      });
    }
  } else if (motif === 'time_focus') {
    // Evening / night warung (slate-blue walls + warm glowing bulbs)
    ctx.fillStyle = WALL_NIGHT;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#334557';
    ctx.fillRect(0, H * 0.62, W, H * 0.38);

    // Dark night window with moon glow
    rrect(ctx, W * 0.64, H * 0.14, W * 0.25, H * 0.3, 8 * s);
    ctx.fillStyle = '#1c3456';
    ctx.fill();
    inkStroke(ctx, lw);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W * 0.765, H * 0.14);
    ctx.lineTo(W * 0.765, H * 0.44);
    ctx.stroke();

    // Hanging wall clock
    const clkX = W * 0.28;
    const clkY = H * 0.2;
    const clkR = 42 * s;
    ctx.fillStyle = '#f5f1e6';
    ctx.beginPath();
    ctx.arc(clkX, clkY, clkR, 0, Math.PI * 2);
    ctx.fill();
    inkStroke(ctx, lw);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(clkX, clkY);
    ctx.lineTo(clkX, clkY - clkR * 0.62);
    ctx.moveTo(clkX, clkY);
    ctx.lineTo(clkX + clkR * 0.48, clkY + clkR * 0.14);
    ctx.stroke();

    // Stacked wooden chairs in background
    const drawStackedChair = (x: number, y: number) => {
      ctx.fillStyle = '#a07244';
      inkStroke(ctx, lw * 0.7);
      ctx.fillRect(x, y, 42 * s, 10 * s);
      ctx.strokeRect(x, y, 42 * s, 10 * s);
      ctx.beginPath();
      ctx.moveTo(x + 6 * s, y);
      ctx.lineTo(x + 6 * s, y - 34 * s);
      ctx.moveTo(x + 36 * s, y);
      ctx.lineTo(x + 36 * s, y - 34 * s);
      ctx.stroke();
    };
    drawStackedChair(W * 0.56, H * 0.54);
    drawStackedChair(W * 0.76, H * 0.54);

    drawHangingBulb(ctx, W * 0.2, 0, H * 0.1, s, true);
    drawHangingBulb(ctx, W * 0.52, 0, H * 0.08, s, true);

    drawWoodenCounter(ctx, 0, H * 0.65, W, H * 0.35, lw);
    // Scattered few coins on counter
    drawCoin(ctx, W * 0.56, H * 0.64, 12 * s, 4.5 * s, lw * 0.65);
    drawCoin(ctx, W * 0.6, H * 0.655, 12 * s, 4.5 * s, lw * 0.65);
    drawCoin(ctx, W * 0.64, H * 0.64, 12 * s, 4.5 * s, lw * 0.65);

    drawStickman(ctx, {
      cx: W * 0.36,
      feetY: H * 0.76,
      s: s * 1.18,
      outfit: 'red_apron',
      mood: 'sad',
      facing: 1,
      pose: 'chin_rest',
      seated: true,
    });
  } else if (motif === 'checklist_steps') {
    // Clean pastel yellow classroom wall + crisp whiteboard with 4 hand-drawn flat icons
    ctx.fillStyle = WALL_YELLOW;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#e8dfb0';
    ctx.fillRect(0, H * 0.84, W, H * 0.16);

    const wbW = W * (isPortrait ? 0.84 : 0.54);
    const wbH = H * (isPortrait ? 0.42 : 0.62);
    const wbX = isPortrait ? (W - wbW) / 2 : W * 0.41;
    const wbY = isPortrait ? H * 0.12 : H * 0.16;

    // Stand legs
    inkStroke(ctx, lw * 1.1);
    ctx.beginPath();
    ctx.moveTo(wbX + wbW * 0.25, wbY + wbH);
    ctx.lineTo(wbX + wbW * 0.16, wbY + wbH + 90 * s);
    ctx.moveTo(wbX + wbW * 0.75, wbY + wbH);
    ctx.lineTo(wbX + wbW * 0.84, wbY + wbH + 90 * s);
    ctx.stroke();

    // Whiteboard frame
    rrect(ctx, wbX - 10 * s, wbY - 10 * s, wbW + 20 * s, wbH + 20 * s, 10 * s);
    ctx.fillStyle = '#d3dbe2';
    ctx.fill();
    inkStroke(ctx, lw);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(wbX, wbY, wbW, wbH);
    ctx.strokeRect(wbX, wbY, wbW, wbH);

    // 4 crisp sketched icon boxes inside whiteboard
    const cellW = wbW / 2;
    const cellH = wbH / 2;
    const drawIconBox = (col: number, row: number, kind: number) => {
      const ix = wbX + col * cellW + cellW / 2;
      const iy = wbY + row * cellH + cellH / 2;
      const r = Math.min(cellW, cellH) * 0.3;
      inkStroke(ctx, lw * 0.85);
      if (kind === 0) {
        // Document
        rrect(ctx, ix - r * 0.8, iy - r, r * 1.6, r * 2, 6 * s);
        ctx.fillStyle = '#edf2f7';
        ctx.fill();
        ctx.stroke();
        for (let l = 0; l < 4; l++) {
          ctx.beginPath();
          ctx.moveTo(ix - r * 0.5, iy - r * 0.5 + l * r * 0.34);
          ctx.lineTo(ix + r * 0.5, iy - r * 0.5 + l * r * 0.34);
          ctx.stroke();
        }
      } else if (kind === 1) {
        // Bank / Building
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(ix, iy - r * 0.9);
        ctx.lineTo(ix + r * 1.05, iy - r * 0.25);
        ctx.lineTo(ix - r * 1.05, iy - r * 0.25);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillRect(ix - r * 0.85, iy - r * 0.25, r * 1.7, r * 1.1);
        ctx.strokeRect(ix - r * 0.85, iy - r * 0.25, r * 1.7, r * 1.1);
        for (let p = -1; p <= 1; p++) {
          ctx.beginPath();
          ctx.moveTo(ix + p * r * 0.48, iy - r * 0.25);
          ctx.lineTo(ix + p * r * 0.48, iy + r * 0.85);
          ctx.stroke();
        }
      } else if (kind === 2) {
        // Toolbox
        rrect(ctx, ix - r * 0.95, iy - r * 0.45, r * 1.9, r * 1.2, 6 * s);
        ctx.fillStyle = '#dbeafe';
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(ix - r * 0.4, iy - r * 0.45);
        ctx.lineTo(ix - r * 0.4, iy - r * 0.85);
        ctx.lineTo(ix + r * 0.4, iy - r * 0.85);
        ctx.lineTo(ix + r * 0.4, iy - r * 0.45);
        ctx.stroke();
      } else {
        // Shop with awning
        ctx.fillStyle = '#f1f5f9';
        ctx.fillRect(ix - r * 0.85, iy - r * 0.35, r * 1.7, r * 1.2);
        ctx.strokeRect(ix - r * 0.85, iy - r * 0.35, r * 1.7, r * 1.2);
        ctx.fillStyle = '#cbd5e1';
        ctx.beginPath();
        ctx.moveTo(ix - r * 1.05, iy - r * 0.35);
        ctx.lineTo(ix - r * 0.78, iy - r * 0.85);
        ctx.lineTo(ix + r * 0.78, iy - r * 0.85);
        ctx.lineTo(ix + r * 1.05, iy - r * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    };
    drawIconBox(0, 0, 0);
    drawIconBox(1, 0, 1);
    drawIconBox(0, 1, 2);
    drawIconBox(1, 1, 3);

    drawStickman(ctx, {
      cx: isPortrait ? W * 0.25 : W * 0.22,
      feetY: isPortrait ? H * 0.82 : H * 0.88,
      s: s * 1.15,
      outfit: 'plain',
      mood: 'think',
      facing: 1,
      pose: 'present',
    });
  } else if (motif === 'comparison_split') {
    // Sunny sky pastel exterior with small stall & seesaw balancing plates vs envelopes
    ctx.fillStyle = WALL_BLUE_SKY;
    ctx.fillRect(0, 0, W, H * 0.68);
    ctx.fillStyle = '#dfead2';
    ctx.fillRect(0, H * 0.68, W, H * 0.32);

    // Simple stall backdrop
    ctx.fillStyle = '#edd8b6';
    ctx.fillRect(W * 0.32, H * 0.24, W * 0.36, H * 0.44);
    inkStroke(ctx, lw * 0.8);
    ctx.strokeRect(W * 0.32, H * 0.24, W * 0.36, H * 0.44);
    ctx.fillStyle = '#c8844c';
    ctx.fillRect(W * 0.29, H * 0.18, W * 0.42, H * 0.08);
    ctx.strokeRect(W * 0.29, H * 0.18, W * 0.42, H * 0.08);

    // Seesaw fulcrum + plank
    const fulX = isPortrait ? W * 0.56 : W * 0.62;
    const fulY = H * 0.72;
    ctx.fillStyle = '#c6ccd4';
    ctx.beginPath();
    ctx.moveTo(fulX, fulY - 38 * s);
    ctx.lineTo(fulX + 26 * s, fulY + 18 * s);
    ctx.lineTo(fulX - 26 * s, fulY + 18 * s);
    ctx.closePath();
    ctx.fill();
    inkStroke(ctx, lw);
    ctx.stroke();

    const plankW = Math.min(W * 0.64, 460 * s);
    ctx.fillStyle = '#b4b9c2';
    rrect(ctx, fulX - plankW / 2, fulY - 46 * s, plankW, 14 * s, 5 * s);
    ctx.fill();
    ctx.stroke();

    // Left stack: plates of rice
    const leftX = fulX - plankW * 0.32;
    for (let i = 0; i < 6; i++) {
      drawRicePlate(ctx, leftX, fulY - 52 * s - i * 26 * s, s * 0.82, lw * 0.8);
    }

    // Right stack: white bill envelopes
    const rightX = fulX + plankW * 0.32;
    for (let i = 0; i < 7; i++) {
      const ex = rightX + (i % 2 === 0 ? -8 : 8) * s;
      const ey = fulY - 62 * s - i * 22 * s;
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate((i % 2 === 0 ? -1 : 1) * 0.1);
      ctx.fillStyle = '#f8f9fa';
      ctx.fillRect(-38 * s, -16 * s, 76 * s, 32 * s);
      inkStroke(ctx, lw * 0.7);
      ctx.strokeRect(-38 * s, -16 * s, 76 * s, 32 * s);
      ctx.beginPath();
      ctx.moveTo(-38 * s, -16 * s);
      ctx.lineTo(0, 4 * s);
      ctx.lineTo(38 * s, -16 * s);
      ctx.stroke();
      ctx.restore();
    }

    drawStickman(ctx, {
      cx: isPortrait ? W * 0.16 : W * 0.19,
      feetY: H * 0.82,
      s: s * 1.12,
      outfit: 'red_apron',
      mood: 'happy',
      facing: 1,
      pose: 'thumbs_up',
    });
  } else if (motif === 'finance_growth') {
    // Cozy warm pantry wall + wooden counter + towering stack of gold coins + bold red upward arrow
    ctx.fillStyle = WALL_CREAM;
    ctx.fillRect(0, 0, W, H);
    drawWallShelf(ctx, W * 0.08, H * 0.25, W * 0.28, s, lw);
    drawWallShelf(ctx, W * 0.65, H * 0.28, W * 0.25, s, lw);

    drawWoodenCounter(ctx, 0, H * 0.66, W, H * 0.34, lw);
    if (isFoodContext) {
      drawRicePlate(ctx, W * 0.28, H * 0.65, s * 1.05, lw);
    }

    // Towering golden coin stack
    const stackX = W * 0.5;
    for (let i = 0; i < 18; i++) {
      const jitter = Math.sin(i * 1.7) * 2.5 * s;
      drawCoin(ctx, stackX + jitter, H * 0.65 - i * 16 * s, 28 * s, 8.5 * s, lw * 0.7);
    }

    // Bold upward red arrow beside coin tower
    drawRedArrowUp(ctx, W * 0.38, H * 0.22, H * 0.58, s * 0.92);

    drawStickman(ctx, {
      cx: W * 0.73,
      feetY: H * 0.78,
      s: s * 1.14,
      outfit: isFoodContext ? 'red_apron' : 'green_shirt',
      mood: 'shock',
      facing: -1,
      pose: 'shock_arms',
    });
  } else if (motif === 'leak_budget') {
    // Sad stickman holding empty brown wallet inside bustling blue-toned warung
    ctx.fillStyle = '#9aa8b6';
    ctx.fillRect(0, 0, W, H);
    // Warm interior window behind
    rrect(ctx, W * 0.42, H * 0.14, W * 0.52, H * 0.42, 8 * s);
    ctx.fillStyle = '#f2e4bd';
    ctx.fill();
    inkStroke(ctx, lw);
    ctx.stroke();

    drawHangingBulb(ctx, W * 0.24, 0, H * 0.11, s, true);
    drawHangingBulb(ctx, W * 0.68, 0, H * 0.1, s, true);

    // Small silhouettes eating happily inside
    for (let p = 0; p < 3; p++) {
      const px = W * (0.52 + p * 0.14);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, H * 0.36, 18 * s, 0, Math.PI * 2);
      ctx.fill();
      inkStroke(ctx, lw * 0.65);
      ctx.stroke();
    }

    drawWoodenCounter(ctx, 0, H * 0.66, W, H * 0.34, lw);
    // Falling red arrow & stray bill paper
    ctx.fillStyle = '#fffdf7';
    ctx.save();
    ctx.translate(W * 0.44, H * 0.66);
    ctx.rotate(-0.15);
    ctx.fillRect(-26 * s, -12 * s, 52 * s, 24 * s);
    inkStroke(ctx, lw * 0.65);
    ctx.strokeRect(-26 * s, -12 * s, 52 * s, 24 * s);
    ctx.restore();

    // Stray falling coins
    drawCoin(ctx, W * 0.36, H * 0.54, 10 * s, 4 * s, lw * 0.65);
    drawCoin(ctx, W * 0.4, H * 0.59, 10 * s, 4 * s, lw * 0.65);

    drawStickman(ctx, {
      cx: W * 0.32,
      feetY: H * 0.78,
      s: s * 1.15,
      outfit: 'red_apron',
      mood: 'sad',
      facing: 1,
      pose: 'hold_wallet',
    });
  } else if (motif === 'shield_safety') {
    // Confident stickman protecting coin stack with a sturdy comic shield
    ctx.fillStyle = WALL_CREAM;
    ctx.fillRect(0, 0, W, H);
    drawWallShelf(ctx, W * 0.1, H * 0.24, W * 0.3, s, lw);
    drawWoodenCounter(ctx, 0, H * 0.66, W, H * 0.34, lw);

    for (let i = 0; i < 8; i++) {
      drawCoin(ctx, W * 0.34, H * 0.65 - i * 14 * s, 26 * s, 8 * s, lw * 0.7);
    }

    // Blue-gold shield icon
    const sx = W * 0.5;
    const sy = H * 0.44;
    const sr = 66 * s;
    ctx.beginPath();
    ctx.moveTo(sx, sy - sr);
    ctx.bezierCurveTo(sx + sr * 0.9, sy - sr * 0.85, sx + sr * 0.9, sy - sr * 0.1, sx + sr * 0.62, sy + sr * 0.48);
    ctx.quadraticCurveTo(sx + sr * 0.28, sy + sr * 0.88, sx, sy + sr * 1.05);
    ctx.quadraticCurveTo(sx - sr * 0.28, sy + sr * 0.88, sx - sr * 0.62, sy + sr * 0.48);
    ctx.bezierCurveTo(sx - sr * 0.9, sy - sr * 0.1, sx - sr * 0.9, sy - sr * 0.85, sx, sy - sr);
    ctx.closePath();
    ctx.fillStyle = APRON_BLUE;
    ctx.fill();
    inkStroke(ctx, lw * 1.1);
    ctx.stroke();

    // Checkmark
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8 * s;
    ctx.beginPath();
    ctx.moveTo(sx - 24 * s, sy + 2 * s);
    ctx.lineTo(sx - 5 * s, sy + 22 * s);
    ctx.lineTo(sx + 28 * s, sy - 20 * s);
    ctx.stroke();

    drawStickman(ctx, {
      cx: W * 0.72,
      feetY: H * 0.78,
      s: s * 1.14,
      outfit: 'blue_apron',
      mood: 'confident',
      facing: -1,
      pose: 'thumbs_up',
    });
  } else if (motif === 'summary_cta') {
    // Cheerful ending scene: glowing golden coin floating above rice plate, stickman pointing happily
    ctx.fillStyle = WALL_CREAM;
    ctx.fillRect(0, 0, W, H);
    drawWallShelf(ctx, W * 0.06, H * 0.28, W * 0.25, s, lw);

    // Optional glass display case only when script is about food/warung
    if (isFoodContext) {
      rrect(ctx, W * 0.48, H * 0.32, W * 0.24, H * 0.34, 8 * s);
      ctx.fillStyle = 'rgba(218, 238, 246, 0.82)';
      ctx.fill();
      inkStroke(ctx, lw * 0.8);
      ctx.stroke();
    }

    drawWoodenCounter(ctx, 0, H * 0.66, W, H * 0.34, lw);
    if (isFoodContext) {
      drawRicePlate(ctx, W * 0.45, H * 0.65, s * 1.18, lw);
    }

    // Glowing floating gold coin with sparkles
    const gx = W * 0.46;
    const gy = H * 0.34;
    const glow = ctx.createRadialGradient(gx, gy, 8 * s, gx, gy, 92 * s);
    glow.addColorStop(0, 'rgba(255, 224, 102, 0.72)');
    glow.addColorStop(1, 'rgba(255, 224, 102, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(gx, gy, 92 * s, 0, Math.PI * 2);
    ctx.fill();

    drawCoin(ctx, gx, gy, 32 * s, 36 * s, lw);
    inkStroke(ctx, lw * 0.7);
    for (let r = 0; r < 6; r++) {
      const ang = (r / 6) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.moveTo(gx + Math.cos(ang) * 46 * s, gy + Math.sin(ang) * 46 * s);
      ctx.lineTo(gx + Math.cos(ang) * 60 * s, gy + Math.sin(ang) * 60 * s);
      ctx.stroke();
    }

    drawStickman(ctx, {
      cx: W * 0.74,
      feetY: H * 0.78,
      s: s * 1.16,
      outfit: isFoodContext ? 'red_apron' : 'green_shirt',
      mood: 'happy',
      facing: -1,
      pose: 'point_down',
    });
  } else {
    // Default / case_study: adapts cleanly to script domain (warung only if food-related, neutral room otherwise)
    ctx.fillStyle = WALL_CREAM;
    ctx.fillRect(0, 0, W, H);
    drawWallShelf(ctx, W * 0.08, H * 0.24, W * 0.24, s, lw);

    if (isFoodContext) {
      // Corrugated roof overhang hint
      ctx.fillStyle = '#c4a482';
      ctx.fillRect(0, 0, W, H * 0.08);
      inkStroke(ctx, lw * 0.75);
      ctx.strokeRect(0, 0, W, H * 0.08);

      // Glass food display
      rrect(ctx, W * 0.52, H * 0.32, W * 0.28, H * 0.34, 8 * s);
      ctx.fillStyle = 'rgba(218, 238, 246, 0.78)';
      ctx.fill();
      inkStroke(ctx, lw * 0.8);
      ctx.stroke();

      // Red-apron vendor behind counter
      drawStickman(ctx, {
        cx: W * 0.74,
        feetY: H * 0.66,
        s: s * 0.9,
        outfit: 'red_apron',
        mood: 'happy',
        facing: -1,
        pose: 'idle',
      });
    } else {
      // Clean everyday daylight window for non-food topics
      rrect(ctx, W * 0.58, H * 0.18, W * 0.28, H * 0.3, 8 * s);
      ctx.fillStyle = '#cbe6f5';
      ctx.fill();
      inkStroke(ctx, lw * 0.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(W * 0.72, H * 0.18);
      ctx.lineTo(W * 0.72, H * 0.48);
      ctx.moveTo(W * 0.58, H * 0.33);
      ctx.lineTo(W * 0.86, H * 0.33);
      ctx.stroke();

      // Friendly neutral character presenting on the right
      drawStickman(ctx, {
        cx: W * 0.74,
        feetY: H * 0.66,
        s: s * 0.9,
        outfit: 'plain',
        mood: 'happy',
        facing: -1,
        pose: 'present',
      });
    }

    drawWoodenCounter(ctx, 0, H * 0.64, W, H * 0.36, lw);

    if (isFoodContext) {
      drawRicePlate(ctx, W * 0.36, H * 0.63, s * 1.0, lw);
    } else {
      // Simple notebook / paper on table for neutral topics
      ctx.fillStyle = '#fffdf7';
      rrect(ctx, W * 0.3, H * 0.615, 72 * s, 18 * s, 4 * s);
      ctx.fill();
      inkStroke(ctx, lw * 0.7);
      ctx.stroke();
    }

    drawStickman(ctx, {
      cx: W * 0.24,
      feetY: H * 0.78,
      s: s * 1.12,
      outfit: 'green_shirt',
      mood: 'think',
      facing: 1,
      pose: 'idle',
      seated: true,
    });

    // Cute thought bubble with neutral coin/lightbulb (or mini plate for food scripts)
    const bx = W * 0.42;
    const by = H * 0.2;
    ctx.fillStyle = '#ffffff';
    inkStroke(ctx, lw * 0.75);
    ctx.beginPath();
    ctx.ellipse(bx, by, 68 * s, 36 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx - 42 * s, by + 44 * s, 10 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(bx - 56 * s, by + 62 * s, 6 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (isFoodContext) {
      drawCoin(ctx, bx - 18 * s, by, 13 * s, 13 * s, lw * 0.6);
      drawRicePlate(ctx, bx + 20 * s, by + 4 * s, s * 0.45, lw * 0.6);
    } else {
      // Glowing lightbulb idea icon
      ctx.fillStyle = '#ffe066';
      ctx.beginPath();
      ctx.arc(bx, by - 2 * s, 15 * s, 0, Math.PI * 2);
      ctx.fill();
      inkStroke(ctx, lw * 0.65);
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(bx - 7 * s, by + 11 * s, 14 * s, 8 * s);
      ctx.strokeRect(bx - 7 * s, by + 11 * s, 14 * s, 8 * s);
    }
  }

  // Gentle bottom edge warmth so burn-in subtitles stay legible without killing the comic palette
  const botGrad = ctx.createLinearGradient(0, H * 0.74, 0, H);
  botGrad.addColorStop(0, 'rgba(20, 22, 28, 0)');
  botGrad.addColorStop(1, 'rgba(20, 22, 28, 0.30)');
  ctx.fillStyle = botGrad;
  ctx.fillRect(0, H * 0.74, W, H * 0.26);

  return canvas.toDataURL('image/jpeg', 0.9);
}
