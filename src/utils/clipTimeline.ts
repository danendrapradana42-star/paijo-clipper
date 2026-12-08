import { tActive } from '../i18n/translations';
import type {
  AudioEnvelopeData,
  ClipCandidate,
  ClipSegment,
  GamingSplitConfig,
  HookOverlaySettings,
  WatermarkSettings,
} from '../types/clipper';
import { silentRuns } from './audioAnalyzer';

export interface VirtualTimelineSegment {
  index: number;
  kind: 'teaser' | 'main' | 'part';
  srcStart: number;
  srcEnd: number;
  outStart: number;
  outEnd: number;
  note?: string;
}

export const DEFAULT_GAMING_SPLIT_CONFIG: GamingSplitConfig = {
  splitRatio: 0.4,
  facecam: { x: 0.68, y: 0.04, w: 0.28, h: 0.36 },
  gameplay: { x: 0.12, y: 0.08, w: 0.76, h: 0.84 },
};

export const DEFAULT_HOOK_OVERLAY_SETTINGS: HookOverlaySettings = {
  enabled: false,
  startSec: 0,
  durationSec: 3,
  customTitle: '',
  style: 'bold_card',
  fontFamily: '"Montserrat", "Plus Jakarta Sans", sans-serif',
  accentColor: '#ff6b00',
  position: 'upper_third',
  scalePct: 100,
  caps: false,
};

export const DEFAULT_WATERMARK_SETTINGS: WatermarkSettings = {
  enabled: false,
  mode: 'text',
  text: '@paijoclip',
  imageDataUrl: '',
  position: 'top_right',
  opacity: 0.75,
};

/**
 * Resolves a clip into ordered playback/export source segments.
 * Supports:
 * - Standard single range [start, end]
 * - 5-second Hook Teaser at the start of the clip (from peakSec)
 * - Multi-segment Compilation mode (stitching multiple moments into 1 clip)
 */
export function resolveClipTimelineSegments(
  clip: ClipCandidate | null,
  videoDuration?: number
): VirtualTimelineSegment[] {
  if (!clip) return [];
  const hardMax =
    Number.isFinite(videoDuration) && (videoDuration || 0) > 0
      ? Number(videoDuration)
      : Math.max(clip.end, ...(clip.segments?.map((s) => s.e) || [0]));

  const clampTime = (val: number) => Math.max(0, Math.min(hardMax, val));

  // Case 1: Compilation clip (explicit multi-segments)
  if (Array.isArray(clip.segments) && clip.segments.length > 0) {
    const baseSegs = clip.segments
      .map((seg) => ({
        s: clampTime(seg.s),
        e: clampTime(seg.e),
        note: seg.note,
      }))
      .filter((seg) => seg.e - seg.s >= 0.4);

    if (baseSegs.length > 0) {
      const ordered: Array<{ kind: 'teaser' | 'main' | 'part'; s: number; e: number; note?: string }> =
        [];

      if (clip.hookTeaserEnabled && baseSegs.length >= 2 && clip.peakSec != null) {
        const pk = clampTime(clip.peakSec);
        const first = baseSegs[0];
        if (pk < first.s || pk >= first.e) {
          let teaserEnd = Math.min(hardMax, pk + 5);
          for (const seg of baseSegs) {
            if (pk >= seg.s && pk < seg.e) {
              teaserEnd = Math.min(seg.e, pk + 5);
              break;
            }
          }
          if (teaserEnd - pk >= 1.5) {
            ordered.push({ kind: 'teaser', s: pk, e: teaserEnd, note: tActive('studio.hook5sBadge') });
          }
        }
      }

      for (const seg of baseSegs) {
        ordered.push({ kind: 'part', s: seg.s, e: seg.e, note: seg.note });
      }

      return accumulateSegments(ordered);
    }
  }

  // Case 2: Standard single-range clip
  const start = clampTime(clip.start);
  const end = Math.max(start + 0.5, clampTime(clip.end));
  const total = end - start;

  if (!clip.hookTeaserEnabled || total < 10) {
    return accumulateSegments([{ kind: 'main', s: start, e: end }]);
  }

  const hookDur = Math.min(5, Math.max(2.5, total * 0.25));
  const rawPeak = clip.peakSec != null ? clip.peakSec : start + total * 0.62;
  const hStart = Math.max(start, Math.min(end - hookDur, rawPeak));
  const hEnd = Math.min(end, hStart + hookDur);

  // Play the 5s climax teaser first, then play the full context from clip start
  // (or leading up to the climax if there is enough room before the teaser).
  const leadDur = hStart - start;
  if (leadDur >= 6) {
    return accumulateSegments([
      { kind: 'teaser', s: hStart, e: hEnd, note: tActive('studio.hook5sBadge') },
      { kind: 'main', s: start, e: end },
    ]);
  }

  return accumulateSegments([
    { kind: 'teaser', s: hStart, e: hEnd, note: tActive('studio.hook5sBadge') },
    { kind: 'main', s: start, e: end },
  ]);
}

function accumulateSegments(
  items: Array<{ kind: 'teaser' | 'main' | 'part'; s: number; e: number; note?: string }>
): VirtualTimelineSegment[] {
  let cursor = 0;
  return items.map((item, idx) => {
    const dur = Math.max(0.2, item.e - item.s);
    const seg: VirtualTimelineSegment = {
      index: idx,
      kind: item.kind,
      srcStart: Math.round(item.s * 1000) / 1000,
      srcEnd: Math.round(item.e * 1000) / 1000,
      outStart: Math.round(cursor * 1000) / 1000,
      outEnd: Math.round((cursor + dur) * 1000) / 1000,
      note: item.note,
    };
    cursor += dur;
    return seg;
  });
}

export function totalTimelineDuration(segments: VirtualTimelineSegment[]): number {
  if (!segments.length) return 0;
  return segments[segments.length - 1].outEnd;
}

export function mapVirtualToSourceTime(
  segments: VirtualTimelineSegment[],
  virtualSec: number
): { segIndex: number; sourceTime: number; segment: VirtualTimelineSegment } | null {
  if (!segments.length) return null;
  const v = Math.max(0, virtualSec);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (v <= seg.outEnd || i === segments.length - 1) {
      const offset = Math.max(0, Math.min(seg.srcEnd - seg.srcStart, v - seg.outStart));
      return {
        segIndex: i,
        sourceTime: seg.srcStart + offset,
        segment: seg,
      };
    }
  }
  const last = segments[segments.length - 1];
  return {
    segIndex: segments.length - 1,
    sourceTime: last.srcEnd,
    segment: last,
  };
}

export function buildDeadAirTrimmedSegments(
  start: number,
  end: number,
  audioEnv: AudioEnvelopeData | null,
  minSilenceSec = 1.2
): { segments: ClipSegment[]; savedSec: number } | null {
  if (!audioEnv || end - start < 4) return null;
  const runs = silentRuns(audioEnv, start, end, minSilenceSec);
  if (!runs.length) return null;

  const pad = 0.18;
  const cuts = runs
    .map((r) => ({
      cutStart: Math.max(start, r.a + pad),
      cutEnd: Math.min(end, r.b - pad),
    }))
    .filter((c) => c.cutEnd - c.cutStart >= 0.65);

  if (!cuts.length) return null;

  const kept: ClipSegment[] = [];
  let cursor = start;
  for (const c of cuts) {
    if (c.cutStart - cursor >= 0.8) {
      kept.push({
        s: Math.round(cursor * 100) / 100,
        e: Math.round(c.cutStart * 100) / 100,
        note: tActive('studio.speechSegLabel', { num: kept.length + 1 }),
      });
    }
    cursor = Math.max(cursor, c.cutEnd);
  }
  if (end - cursor >= 0.8) {
    kept.push({
      s: Math.round(cursor * 100) / 100,
      e: Math.round(end * 100) / 100,
      note: tActive('studio.speechSegLabel', { num: kept.length + 1 }),
    });
  }

  if (kept.length < 2) return null;
  const totalKept = kept.reduce((acc, s) => acc + (s.e - s.s), 0);
  const savedSec = Math.round(Math.max(0, end - start - totalKept) * 10) / 10;
  if (savedSec < 0.8) return null;
  return { segments: kept, savedSec };
}

