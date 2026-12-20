import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Captions,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Film,
  Magnet,
  Scissors,
  Sparkles,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { SubtitleCue } from '../types/clipper';
import { formatClock, formatTimeDecimal } from '../utils/subtitles';

export interface NleVideoBlock {
  id: string;
  label: string;
  start: number;
  end: number;
  active?: boolean;
  selected?: boolean;
  isTeaser?: boolean;
  trimLeftLocked?: boolean;
  badgeText?: string;
}

export interface NleTitleBlock {
  enabled: boolean;
  text: string;
  start: number;
  end: number;
  minStart?: number;
  maxEnd?: number;
  accentColor?: string;
}

interface NleTimelineProps {
  duration: number;
  currentTime: number;
  cues: SubtitleCue[];
  videoBlocks: NleVideoBlock[];
  titleBlock?: NleTitleBlock;
  selectedBlockId: string | null;
  selectedCueIndex: number | null;
  audioBars: number[];
  silences?: Array<{ a: number; b: number }>;
  snapEnabled: boolean;
  zoom: number;
  videoTrackLabel: string;
  audioTrackLabel: string;
  titleTrackLabel?: string;
  canSplit: boolean;
  canDelete: boolean;
  removingSilences?: boolean;
  onSeek: (seconds: number) => void;
  onBeginTrim?: () => void;
  onSelectBlock: (blockId: string, startSec: number, shouldSeek?: boolean) => void;
  onTrimBlock: (blockId: string, nextStart: number, nextEnd: number) => void;
  onSelectCue: (cueIndex: number | null) => void;
  onUpdateCueText: (cueIndex: number, text: string) => void;
  onTrimCue: (cueIndex: number, nextStart: number, nextEnd: number) => void;
  onChangeTitleWindow?: (nextStart: number, nextEnd: number) => void;
  onToggleTitleEnabled?: (enabled: boolean) => void;
  onSelectTitleTrack?: () => void;
  onSplitAtPlayhead: () => void;
  onDeleteSelected: () => void;
  onRemoveSilences?: () => void;
  onToggleSnap: () => void;
  onChangeZoom: (nextZoom: number) => void;
}

type DragState =
  | { kind: 'playhead' }
  | { kind: 'block-start'; blockId: string; origStart: number; origEnd: number }
  | { kind: 'block-end'; blockId: string; origStart: number; origEnd: number }
  | { kind: 'cue-start'; cueIndex: number; origStart: number; origEnd: number }
  | { kind: 'cue-end'; cueIndex: number; origStart: number; origEnd: number }
  | {
      kind: 'title-start' | 'title-end' | 'title-move';
      origStart: number;
      origEnd: number;
      minStart: number;
      maxEnd: number;
      grabOffsetSec: number;
    };

type TrimPreview =
  | { kind: 'block'; blockId: string; start: number; end: number; activeEdge: 'start' | 'end' }
  | { kind: 'cue'; cueIndex: number; start: number; end: number; activeEdge: 'start' | 'end' }
  | { kind: 'title'; start: number; end: number; activeEdge: 'start' | 'end' | 'move' };

function pickTickStep(duration: number, pxWidth: number): number {
  const safeDur = Math.max(1, duration);
  const pxPerSec = pxWidth / safeDur;
  const candidates = [1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600];
  for (const step of candidates) {
    if (step * pxPerSec >= 68) return step;
  }
  return 600;
}

export function NleTimeline({
  duration,
  currentTime,
  cues,
  videoBlocks,
  titleBlock,
  selectedBlockId,
  selectedCueIndex,
  audioBars,
  silences,
  snapEnabled,
  zoom,
  videoTrackLabel,
  audioTrackLabel,
  titleTrackLabel,
  canSplit,
  canDelete,
  removingSilences = false,
  onSeek,
  onBeginTrim,
  onSelectBlock,
  onTrimBlock,
  onSelectCue,
  onUpdateCueText,
  onTrimCue,
  onChangeTitleWindow,
  onToggleTitleEnabled,
  onSelectTitleTrack,
  onSplitAtPlayhead,
  onDeleteSelected,
  onRemoveSilences,
  onToggleSnap,
  onChangeZoom,
}: NleTimelineProps) {
  const { t, locale } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackAreaRef = useRef<HTMLDivElement>(null);
  const scrollbarTrackRef = useRef<HTMLDivElement>(null);
  const thumbDragRef = useRef<{ startX: number; startScrollLeft: number } | null>(null);
  const [viewportW, setViewportW] = useState(800);
  const [scrollMetrics, setScrollMetrics] = useState({
    scrollLeft: 0,
    scrollWidth: 800,
    clientWidth: 800,
  });
  const [isDraggingScrollbar, setIsDraggingScrollbar] = useState(false);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [trimPreview, setTrimPreview] = useState<TrimPreview | null>(null);
  const [snapGuideSec, setSnapGuideSec] = useState<number | null>(null);
  const [cueDraft, setCueDraft] = useState('');
  const [collapsed, setCollapsed] = useState(false);

  const safeDuration = Math.max(1, duration || 1);
  const clampedTime = Math.max(0, Math.min(safeDuration, currentTime || 0));
  const minReadableWidthPx =
    videoBlocks.length > 0 ? Math.max(viewportW, videoBlocks.length * 112) : viewportW;
  const innerWidthPx = Math.max(
    minReadableWidthPx,
    Math.round(viewportW * Math.max(1, Math.min(12, zoom)))
  );

  const syncScrollMetrics = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setScrollMetrics((prev) => {
      if (
        prev.scrollLeft === el.scrollLeft &&
        prev.scrollWidth === el.scrollWidth &&
        prev.clientWidth === el.clientWidth
      ) {
        return prev;
      }
      return {
        scrollLeft: el.scrollLeft,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      };
    });
  }, []);

  useEffect(() => {
    if (collapsed) return;
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientWidth > 0) setViewportW(el.clientWidth);
      syncScrollMetrics();
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [collapsed, syncScrollMetrics]);

  useEffect(() => {
    syncScrollMetrics();
  }, [innerWidthPx, collapsed, videoBlocks.length, syncScrollMetrics]);

  const maxScrollPx = Math.max(0, scrollMetrics.scrollWidth - scrollMetrics.clientWidth);
  const canScrollTimeline = maxScrollPx > 2;
  const thumbWidthPct = canScrollTimeline
    ? Math.max(8, Math.min(92, (scrollMetrics.clientWidth / Math.max(1, scrollMetrics.scrollWidth)) * 100))
    : 100;
  const thumbLeftPct = canScrollTimeline
    ? (Math.min(maxScrollPx, Math.max(0, scrollMetrics.scrollLeft)) / maxScrollPx) *
      (100 - thumbWidthPct)
    : 0;

  const nudgeScroll = useCallback((deltaPx: number) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      left: Math.max(0, Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft + deltaPx)),
      behavior: 'smooth',
    });
  }, []);

  const handleScrollbarTrackPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const sc = scrollRef.current;
      const track = scrollbarTrackRef.current;
      if (!sc || !track) return;
      const maxS = Math.max(0, sc.scrollWidth - sc.clientWidth);
      if (maxS <= 0) return;
      e.preventDefault();
      const rect = track.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      sc.scrollLeft = ratio * maxS;
      syncScrollMetrics();
    },
    [syncScrollMetrics]
  );

  const handleScrollbarThumbPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const sc = scrollRef.current;
      if (!sc) return;
      const maxS = Math.max(0, sc.scrollWidth - sc.clientWidth);
      if (maxS <= 0) return;
      e.stopPropagation();
      e.preventDefault();
      thumbDragRef.current = { startX: e.clientX, startScrollLeft: sc.scrollLeft };
      setIsDraggingScrollbar(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
    },
    []
  );

  const handleScrollbarThumbPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = thumbDragRef.current;
      const sc = scrollRef.current;
      const track = scrollbarTrackRef.current;
      if (!drag || !sc || !track) return;
      const maxS = Math.max(0, sc.scrollWidth - sc.clientWidth);
      if (maxS <= 0) return;
      const trackW = Math.max(1, track.getBoundingClientRect().width);
      const thumbPx = (thumbWidthPct / 100) * trackW;
      const travelPx = Math.max(1, trackW - thumbPx);
      const deltaX = e.clientX - drag.startX;
      sc.scrollLeft = Math.max(0, Math.min(maxS, drag.startScrollLeft + (deltaX / travelPx) * maxS));
      syncScrollMetrics();
    },
    [thumbWidthPct, syncScrollMetrics]
  );

  const handleScrollbarThumbPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (!thumbDragRef.current) return;
    thumbDragRef.current = null;
    setIsDraggingScrollbar(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
  }, []);

  const selectedCue =
    selectedCueIndex !== null && cues[selectedCueIndex] ? cues[selectedCueIndex] : null;

  useEffect(() => {
    setCueDraft(selectedCue?.text || '');
  }, [selectedCueIndex, selectedCue?.text]);

  // Follow playhead smoothly when currentTime advances/seeks
  const prevScrollTimeRef = useRef(clampedTime);
  useEffect(() => {
    const prevT = prevScrollTimeRef.current;
    prevScrollTimeRef.current = clampedTime;
    if (Math.abs(clampedTime - prevT) < 0.002) return;
    const sc = scrollRef.current;
    if (!sc || dragState) return;
    const playheadX = (clampedTime / safeDuration) * innerWidthPx;
    const viewLeft = sc.scrollLeft;
    const viewRight = viewLeft + sc.clientWidth;
    if (playheadX < viewLeft + 24 || playheadX > viewRight - 36) {
      const target = Math.max(0, playheadX - sc.clientWidth * 0.35);
      sc.scrollLeft = target;
    }
  }, [clampedTime, safeDuration, innerWidthPx, dragState]);

  const structuralSnapTargets = useMemo(() => {
    const pts = new Set<number>([0, safeDuration]);
    if (titleBlock?.enabled) {
      pts.add(titleBlock.start);
      pts.add(titleBlock.end);
    }
    for (const c of cues) {
      pts.add(c.start);
      pts.add(c.end);
    }
    for (const b of videoBlocks) {
      pts.add(b.start);
      pts.add(b.end);
    }
    if (silences) {
      for (const s of silences) {
        pts.add(s.a);
        pts.add(s.b);
      }
    }
    return Array.from(pts).filter((n) => Number.isFinite(n));
  }, [cues, videoBlocks, silences, titleBlock, safeDuration]);

  const clientXToSeconds = useCallback(
    (clientX: number): number => {
      const area = trackAreaRef.current;
      if (!area) return clampedTime;
      const rect = area.getBoundingClientRect();
      if (rect.width <= 0) return clampedTime;
      const rel = Math.max(0, Math.min(rect.width, clientX - rect.left));
      return (rel / rect.width) * safeDuration;
    },
    [safeDuration, clampedTime]
  );

  const applyMagneticSnap = useCallback(
    (
      rawSec: number,
      opts?: { ignoreSec?: number; disableAlt?: boolean; includePlayhead?: boolean }
    ): { time: number; snappedTo: number | null } => {
      if (!snapEnabled || opts?.disableAlt) {
        return { time: rawSec, snappedTo: null };
      }
      const pxPerSec = innerWidthPx / safeDuration;
      const toleranceSec = 8 / Math.max(0.5, pxPerSec);
      let best = rawSec;
      let bestDist = toleranceSec;
      let matched: number | null = null;
      const list = opts?.includePlayhead
        ? [...structuralSnapTargets, clampedTime]
        : structuralSnapTargets;
      for (const pt of list) {
        if (opts?.ignoreSec !== undefined && Math.abs(pt - opts.ignoreSec) < 0.01) continue;
        const d = Math.abs(pt - rawSec);
        if (d <= bestDist) {
          bestDist = d;
          best = pt;
          matched = pt;
        }
      }
      return { time: best, snappedTo: matched };
    },
    [snapEnabled, innerWidthPx, safeDuration, structuralSnapTargets, clampedTime]
  );

  const dragRefs = useRef({
    clientXToSeconds,
    applyMagneticSnap,
    safeDuration,
    onSeek,
    onBeginTrim,
    onTrimBlock,
    onTrimCue,
    onChangeTitleWindow,
  });
  dragRefs.current = {
    clientXToSeconds,
    applyMagneticSnap,
    safeDuration,
    onSeek,
    onBeginTrim,
    onTrimBlock,
    onTrimCue,
    onChangeTitleWindow,
  };

  const trimPreviewRef = useRef<TrimPreview | null>(null);
  trimPreviewRef.current = trimPreview;

  useEffect(() => {
    if (!dragState) return;
    let seekRaf = 0;
    let pendingSeekSec: number | null = null;

    const flushSeek = () => {
      seekRaf = 0;
      if (pendingSeekSec !== null) {
        const s = pendingSeekSec;
        pendingSeekSec = null;
        dragRefs.current.onSeek(s);
      }
    };

    const handleMove = (ev: PointerEvent) => {
      const { clientXToSeconds: toSec, applyMagneticSnap: snapFn, safeDuration: maxDur } =
        dragRefs.current;
      const raw = toSec(ev.clientX);

      if (dragState.kind === 'playhead') {
        const { time, snappedTo } = snapFn(raw, {
          disableAlt: ev.altKey,
          includePlayhead: false,
        });
        setSnapGuideSec(snappedTo);
        pendingSeekSec = Math.max(0, Math.min(maxDur, time));
        if (!seekRaf) {
          seekRaf = window.requestAnimationFrame(flushSeek);
        }
        return;
      }

      if (dragState.kind === 'block-start') {
        const { time, snappedTo } = snapFn(raw, {
          ignoreSec: dragState.origStart,
          disableAlt: ev.altKey,
          includePlayhead: true,
        });
        setSnapGuideSec(snappedTo);
        const clampedStart = Math.max(0, Math.min(dragState.origEnd - 0.5, time));
        const next: TrimPreview = {
          kind: 'block',
          blockId: dragState.blockId,
          start: Math.round(clampedStart * 100) / 100,
          end: dragState.origEnd,
          activeEdge: 'start',
        };
        trimPreviewRef.current = next;
        setTrimPreview(next);
        return;
      }

      if (dragState.kind === 'block-end') {
        const { time, snappedTo } = snapFn(raw, {
          ignoreSec: dragState.origEnd,
          disableAlt: ev.altKey,
          includePlayhead: true,
        });
        setSnapGuideSec(snappedTo);
        const clampedEnd = Math.min(maxDur, Math.max(dragState.origStart + 0.5, time));
        const next: TrimPreview = {
          kind: 'block',
          blockId: dragState.blockId,
          start: dragState.origStart,
          end: Math.round(clampedEnd * 100) / 100,
          activeEdge: 'end',
        };
        trimPreviewRef.current = next;
        setTrimPreview(next);
        return;
      }

      if (dragState.kind === 'cue-start') {
        const { time, snappedTo } = snapFn(raw, {
          ignoreSec: dragState.origStart,
          disableAlt: ev.altKey,
          includePlayhead: true,
        });
        setSnapGuideSec(snappedTo);
        const clampedStart = Math.max(0, Math.min(dragState.origEnd - 0.25, time));
        const next: TrimPreview = {
          kind: 'cue',
          cueIndex: dragState.cueIndex,
          start: Math.round(clampedStart * 100) / 100,
          end: dragState.origEnd,
          activeEdge: 'start',
        };
        trimPreviewRef.current = next;
        setTrimPreview(next);
        return;
      }

      if (dragState.kind === 'cue-end') {
        const { time, snappedTo } = snapFn(raw, {
          ignoreSec: dragState.origEnd,
          disableAlt: ev.altKey,
          includePlayhead: true,
        });
        setSnapGuideSec(snappedTo);
        const clampedEnd = Math.min(maxDur, Math.max(dragState.origStart + 0.25, time));
        const next: TrimPreview = {
          kind: 'cue',
          cueIndex: dragState.cueIndex,
          start: dragState.origStart,
          end: Math.round(clampedEnd * 100) / 100,
          activeEdge: 'end',
        };
        trimPreviewRef.current = next;
        setTrimPreview(next);
        return;
      }

      if (dragState.kind === 'title-start') {
        const { time, snappedTo } = snapFn(raw, {
          ignoreSec: dragState.origStart,
          disableAlt: ev.altKey,
          includePlayhead: true,
        });
        setSnapGuideSec(snappedTo);
        const clampedStart = Math.max(
          dragState.minStart,
          Math.min(dragState.origEnd - 0.5, time)
        );
        const next: TrimPreview = {
          kind: 'title',
          start: Math.round(clampedStart * 10) / 10,
          end: dragState.origEnd,
          activeEdge: 'start',
        };
        trimPreviewRef.current = next;
        setTrimPreview(next);
        return;
      }

      if (dragState.kind === 'title-end') {
        const { time, snappedTo } = snapFn(raw, {
          ignoreSec: dragState.origEnd,
          disableAlt: ev.altKey,
          includePlayhead: true,
        });
        setSnapGuideSec(snappedTo);
        const clampedEnd = Math.min(
          dragState.maxEnd,
          Math.max(dragState.origStart + 0.5, time)
        );
        const next: TrimPreview = {
          kind: 'title',
          start: dragState.origStart,
          end: Math.round(clampedEnd * 10) / 10,
          activeEdge: 'end',
        };
        trimPreviewRef.current = next;
        setTrimPreview(next);
        return;
      }

      if (dragState.kind === 'title-move') {
        const span = Math.max(0.5, dragState.origEnd - dragState.origStart);
        const desiredStart = raw - dragState.grabOffsetSec;
        const { time, snappedTo } = snapFn(desiredStart, {
          ignoreSec: dragState.origStart,
          disableAlt: ev.altKey,
          includePlayhead: true,
        });
        setSnapGuideSec(snappedTo);
        const clampedStart = Math.max(
          dragState.minStart,
          Math.min(Math.max(dragState.minStart, dragState.maxEnd - span), time)
        );
        const roundedStart = Math.round(clampedStart * 10) / 10;
        const roundedEnd = Math.min(dragState.maxEnd, Math.round((roundedStart + span) * 10) / 10);
        const next: TrimPreview = {
          kind: 'title',
          start: roundedStart,
          end: roundedEnd,
          activeEdge: 'move',
        };
        trimPreviewRef.current = next;
        setTrimPreview(next);
      }
    };

    const handleUp = () => {
      if (seekRaf) {
        window.cancelAnimationFrame(seekRaf);
        flushSeek();
      }
      const pendingTrim = trimPreviewRef.current;
      if (pendingTrim) {
        if (pendingTrim.kind === 'block' && (dragState.kind === 'block-start' || dragState.kind === 'block-end')) {
          if (
            Math.abs(pendingTrim.start - dragState.origStart) > 0.015 ||
            Math.abs(pendingTrim.end - dragState.origEnd) > 0.015
          ) {
            dragRefs.current.onBeginTrim?.();
            dragRefs.current.onTrimBlock(pendingTrim.blockId, pendingTrim.start, pendingTrim.end);
          }
        } else if (pendingTrim.kind === 'cue' && (dragState.kind === 'cue-start' || dragState.kind === 'cue-end')) {
          if (
            Math.abs(pendingTrim.start - dragState.origStart) > 0.015 ||
            Math.abs(pendingTrim.end - dragState.origEnd) > 0.015
          ) {
            dragRefs.current.onBeginTrim?.();
            dragRefs.current.onTrimCue(pendingTrim.cueIndex, pendingTrim.start, pendingTrim.end);
          }
        } else if (
          pendingTrim.kind === 'title' &&
          (dragState.kind === 'title-start' ||
            dragState.kind === 'title-end' ||
            dragState.kind === 'title-move')
        ) {
          if (
            Math.abs(pendingTrim.start - dragState.origStart) > 0.015 ||
            Math.abs(pendingTrim.end - dragState.origEnd) > 0.015
          ) {
            dragRefs.current.onBeginTrim?.();
            dragRefs.current.onChangeTitleWindow?.(pendingTrim.start, pendingTrim.end);
          } else if (dragState.kind === 'title-move') {
            // Pure click on title block: jump playhead cleanly into the title window
            dragRefs.current.onSeek(Math.min(dragRefs.current.safeDuration, pendingTrim.start + 0.25));
          }
        }
      }
      trimPreviewRef.current = null;
      setTrimPreview(null);
      setDragState(null);
      setSnapGuideSec(null);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      if (seekRaf) window.cancelAnimationFrame(seekRaf);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [dragState]);

  const startPlayheadScrub = (clientX: number) => {
    const raw = clientXToSeconds(clientX);
    const { time, snappedTo } = applyMagneticSnap(raw, { includePlayhead: false });
    setSnapGuideSec(snappedTo);
    onSeek(Math.max(0, Math.min(safeDuration, time)));
    setDragState({ kind: 'playhead' });
  };

  const tickStep = useMemo(() => pickTickStep(safeDuration, innerWidthPx), [safeDuration, innerWidthPx]);
  const ticks = useMemo(() => {
    const out: number[] = [];
    for (let sec = 0; sec <= safeDuration; sec += tickStep) {
      out.push(sec);
    }
    return out;
  }, [safeDuration, tickStep]);

  const visibleCues = useMemo(() => {
    const out: Array<{ cue: SubtitleCue; index: number }> = [];
    for (let i = 0; i < cues.length; i++) {
      const c = cues[i];
      if (c.end <= 0 || c.start >= safeDuration) continue;
      out.push({ cue: c, index: i });
    }
    return out;
  }, [cues, safeDuration]);

  const playheadPct = Math.max(0, Math.min(100, (clampedTime / safeDuration) * 100));

  return (
    <section
      aria-label={t('nle.timelineRegionAria')}
      className="bg-[#090d16] border-t border-[#1e2d4a] overflow-hidden select-none shrink-0"
    >
      {/* Timeline Action Toolbar */}
      <div className="px-2.5 py-1.5 bg-[#0d1320] border-b border-[#1e2d4a] flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!canSplit}
            onClick={onSplitAtPlayhead}
            title={t('nle.splitTip')}
            className="px-2.5 py-1.5 rounded-md bg-[#131d33] hover:bg-[#1a2744] disabled:opacity-40 border border-[#243456] text-[11px] font-semibold text-[#e2e8f0] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <Scissors className="w-3.5 h-3.5 text-[#c7ff55]" />
            <span>{t('nle.splitBtn')}</span>
          </button>

          <button
            type="button"
            disabled={!canDelete}
            onClick={onDeleteSelected}
            title={t('nle.deleteTip')}
            className="px-2.5 py-1.5 rounded-md bg-[#131d33] hover:bg-red-950/60 hover:border-red-500/50 disabled:opacity-40 border border-[#243456] text-[11px] font-semibold text-[#e2e8f0] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5 text-red-400" />
            <span>{t('nle.deleteBtn')}</span>
          </button>

          {onRemoveSilences && (
            <button
              type="button"
              disabled={removingSilences}
              onClick={onRemoveSilences}
              title={t('studio.removeDeadAirTip')}
              className="px-2.5 py-1.5 rounded-md bg-[#131d33] hover:bg-[#1a2744] disabled:opacity-45 border border-[#243456] text-[11px] font-semibold text-[#e2e8f0] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#ff8224]" />
              <span>{t('nle.removeSilencesBtn')}</span>
            </button>
          )}

          <button
            type="button"
            aria-pressed={snapEnabled}
            onClick={onToggleSnap}
            title={t('nle.snapTip')}
            className={`px-2.5 py-1.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              snapEnabled
                ? 'bg-[#1a2b4a] border-[#c7ff55]/60 text-[#c7ff55]'
                : 'bg-[#131d33] border-[#243456] text-[#94a3b8] hover:text-white'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>{t('nle.snapBtn')}</span>
          </button>

          {trimPreview && (
            <span className="px-2 py-1 rounded bg-[#16264d] border border-[#ff6b00]/70 font-mono tabular-nums text-[10.5px] font-bold text-[#c7ff55] whitespace-nowrap">
              {formatTimeDecimal(trimPreview.start)} → {formatTimeDecimal(trimPreview.end)} ({(trimPreview.end - trimPreview.start).toFixed(1)}s)
            </span>
          )}
        </div>

        {/* Inline Cue Text Quick Edit when T1 cue selected */}
        {selectedCue && selectedCueIndex !== null && (
          <div className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-md bg-[#070b14] border border-[#2c4066] rounded-md px-2 py-1">
            <span className="text-[10px] font-mono tabular-nums text-[#c7ff55] shrink-0">
              T1 · {formatClock(selectedCue.start)}
            </span>
            <input
              type="text"
              value={cueDraft}
              onChange={(e) => setCueDraft(e.target.value)}
              onBlur={() => {
                if (cueDraft.trim() && cueDraft !== selectedCue.text) {
                  onBeginTrim?.();
                  onUpdateCueText(selectedCueIndex, cueDraft.trim());
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (cueDraft.trim() && cueDraft !== selectedCue.text) {
                    onBeginTrim?.();
                    onUpdateCueText(selectedCueIndex, cueDraft.trim());
                  }
                  (e.target as HTMLInputElement).blur();
                } else if (e.key === 'Escape') {
                  onSelectCue(null);
                }
              }}
              aria-label={t('nle.editCueAria')}
              className="flex-1 min-w-0 bg-transparent text-[11px] text-white focus:outline-none"
            />
            <button
              type="button"
              onClick={() => onSelectCue(null)}
              aria-label={t('style.closeBtn')}
              className="text-[#94a3b8] hover:text-white p-0.5 cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Horizontal Timeline Zoom + Collapse */}
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono tabular-nums text-[10.5px] text-[#cbd5e1] px-1.5 whitespace-nowrap">
            {formatClock(clampedTime)} / {formatClock(safeDuration)}
          </span>
          <button
            type="button"
            onClick={() => onChangeZoom(Math.max(1, Math.round((zoom - 0.5) * 10) / 10))}
            aria-label={t('nle.zoomOutAria')}
            className="w-6 h-6 rounded bg-[#131d33] hover:bg-[#1a2744] border border-[#243456] text-[#cbd5e1] inline-flex items-center justify-center cursor-pointer"
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          <input
            type="range"
            min={1}
            max={8}
            step={0.25}
            value={zoom}
            aria-label={t('nle.timelineZoomAria')}
            onChange={(e) => onChangeZoom(Number(e.target.value))}
            className="w-16 sm:w-24 cursor-pointer accent-[#c7ff55]"
          />
          <button
            type="button"
            onClick={() => onChangeZoom(Math.min(8, Math.round((zoom + 0.5) * 10) / 10))}
            aria-label={t('nle.zoomInAria')}
            className="w-6 h-6 rounded bg-[#131d33] hover:bg-[#1a2744] border border-[#243456] text-[#cbd5e1] inline-flex items-center justify-center cursor-pointer"
          >
            <ZoomIn className="w-3 h-3" />
          </button>
          <span className="text-[10.5px] font-mono tabular-nums text-[#94a3b8] w-8 text-right">
            {zoom.toFixed(1)}x
          </span>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-expanded={!collapsed}
            title={collapsed ? t('nle.expandTimeline') : t('nle.collapseTimeline')}
            aria-label={collapsed ? t('nle.expandTimeline') : t('nle.collapseTimeline')}
            className="w-6 h-6 rounded bg-[#131d33] hover:bg-[#1a2744] border border-[#243456] text-[#dce6f7] inline-flex items-center justify-center cursor-pointer"
          >
            {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {collapsed ? (
        /* Compact Mini-Scrubber Strip when collapsed */
        <div
          onPointerDown={(e) => {
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            const rel = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
            onSeek((rel / Math.max(1, rect.width)) * safeDuration);
          }}
          className="h-3.5 bg-[#070b14] relative cursor-ew-resize touch-none"
        >
          <div
            style={{ width: `${playheadPct}%` }}
            className="h-full bg-[#ff6b00]/35 border-r-2 border-white"
          />
        </div>
      ) : (
        /* Multi-Track Body */
        <div className="flex items-stretch">
          {/* Sticky Left Track Labels */}
          <div className="w-[100px] sm:w-[122px] shrink-0 bg-[#0b101b] border-r border-[#1e2d4a] z-10">
            <div className="h-6 px-2.5 border-b border-[#1e2d4a] flex items-center justify-between">
              <span className="font-mono tabular-nums text-[10.5px] font-bold text-[#e2e8f0]">
                {formatClock(clampedTime)}
              </span>
            </div>
            {titleBlock && (
              <div
                onClick={() => onSelectTitleTrack?.()}
                className="h-8 px-2.5 border-b border-[#18243d] flex items-center gap-1.5 text-[11px] text-[#f8fafc] cursor-pointer hover:bg-[#10182b]"
              >
                <Type className="w-3 h-3 text-[#ff6b00] shrink-0" />
                <span className="font-semibold truncate">
                  {titleTrackLabel || t('nle.trackTitle')}
                </span>
              </div>
            )}
            <div className="h-8 px-2.5 border-b border-[#18243d] flex items-center gap-1.5 text-[11px] text-[#94a3b8]">
              <Captions className="w-3 h-3 text-[#38bdf8] shrink-0" />
              <span className="font-semibold truncate">{t('nle.trackCaptions')}</span>
            </div>
            <div className="h-10 px-2.5 border-b border-[#18243d] flex items-center gap-1.5 text-[11px] text-[#cbd5e1]">
              <Film className="w-3 h-3 text-[#c7ff55] shrink-0" />
              <span className="font-semibold truncate">{videoTrackLabel}</span>
            </div>
            <div className="h-9 px-2.5 flex items-center gap-1.5 text-[11px] text-[#94a3b8]">
              <AudioLines className="w-3 h-3 text-[#ff8224] shrink-0" />
              <span className="font-semibold truncate">{audioTrackLabel}</span>
            </div>
          </div>

          {/* Scrollable Synchronized Tracks */}
          <div
            ref={scrollRef}
            onScroll={syncScrollMetrics}
            onWheel={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.5 : -0.5;
                onChangeZoom(Math.max(1, Math.min(8, Math.round((zoom + delta) * 10) / 10)));
                return;
              }
              const el = e.currentTarget;
              const hasHorizontalOverflow = el.scrollWidth > el.clientWidth + 1;
              if (hasHorizontalOverflow && (e.shiftKey || Math.abs(e.deltaY) > Math.abs(e.deltaX))) {
                const delta = e.shiftKey ? e.deltaY || e.deltaX : e.deltaY;
                if (delta !== 0) {
                  e.preventDefault();
                  el.scrollLeft += delta;
                  syncScrollMetrics();
                }
              }
            }}
            className="flex-1 overflow-x-auto overflow-y-hidden bg-[#070b14] relative touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <div
              ref={trackAreaRef}
              style={{ width: `${innerWidthPx}px` }}
              className="relative min-w-full"
            >
              {/* Time Ruler */}
              <div
                onPointerDown={(e) => {
                  e.preventDefault();
                  startPlayheadScrub(e.clientX);
                }}
                className="h-6 border-b border-[#1e2d4a] bg-[#0a0f1c] relative cursor-ew-resize overflow-hidden touch-none"
              >
                {ticks.map((sec) => {
                  const leftPct = (sec / safeDuration) * 100;
                  const nearEnd = leftPct > 94;
                  return (
                    <div
                      key={sec}
                      style={{ left: `${leftPct}%` }}
                      className="absolute top-0 bottom-0 flex flex-col justify-end pointer-events-none"
                    >
                      <span
                        className={`text-[9.5px] font-mono tabular-nums text-[#7c92bd] whitespace-nowrap ${
                          nearEnd ? '-translate-x-full pr-1' : 'pl-1'
                        }`}
                      >
                        {formatClock(sec)}
                      </span>
                      <span className="w-px h-1 bg-[#2e4166]" />
                    </div>
                  );
                })}
              </div>

              {/* T0 Intro Typography Title Track */}
              {titleBlock && (
                <div
                  onPointerDown={(e) => {
                    if (e.target === e.currentTarget) {
                      e.preventDefault();
                      startPlayheadScrub(e.clientX);
                    }
                  }}
                  className="h-8 border-b border-[#18243d] relative bg-[#080d17] cursor-pointer touch-none flex items-center"
                >
                  {titleBlock.enabled ? (
                    (() => {
                      const activePreview =
                        trimPreview?.kind === 'title' ? trimPreview : null;
                      const rawStart = activePreview ? activePreview.start : titleBlock.start;
                      const rawEnd = activePreview ? activePreview.end : titleBlock.end;
                      const s = Math.max(0, Math.min(safeDuration - 0.2, rawStart));
                      const e = Math.min(safeDuration, Math.max(s + 0.5, rawEnd));
                      const leftPct = (s / safeDuration) * 100;
                      const widthPct = Math.max(1.2, ((e - s) / safeDuration) * 100);
                      const minS = titleBlock.minStart ?? 0;
                      const maxE = titleBlock.maxEnd ?? safeDuration;
                      const accent = titleBlock.accentColor || '#ff6b00';

                      return (
                        <div
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            borderColor: accent,
                          }}
                          onPointerDown={(ev) => {
                            ev.stopPropagation();
                            ev.preventDefault();
                            onSelectTitleTrack?.();
                            const cursorSec = clientXToSeconds(ev.clientX);
                            setTrimPreview({
                              kind: 'title',
                              start: titleBlock.start,
                              end: titleBlock.end,
                              activeEdge: 'move',
                            });
                            setDragState({
                              kind: 'title-move',
                              origStart: titleBlock.start,
                              origEnd: titleBlock.end,
                              minStart: minS,
                              maxEnd: maxE,
                              grabOffsetSec: cursorSec - titleBlock.start,
                            });
                          }}
                          title={`${titleBlock.text || t('nle.trackTitle')} (${formatClock(rawStart)}–${formatClock(rawEnd)})`}
                          className="group absolute top-1 bottom-1 rounded-[4px] border-2 bg-[#1d1424] hover:bg-[#271b30] px-2 flex items-center overflow-hidden cursor-grab active:cursor-grabbing z-20 touch-none"
                        >
                          <div
                            onPointerDown={(ev) => {
                              ev.stopPropagation();
                              ev.preventDefault();
                              onSelectTitleTrack?.();
                              setTrimPreview({
                                kind: 'title',
                                start: titleBlock.start,
                                end: titleBlock.end,
                                activeEdge: 'start',
                              });
                              setDragState({
                                kind: 'title-start',
                                origStart: titleBlock.start,
                                origEnd: titleBlock.end,
                                minStart: minS,
                                maxEnd: maxE,
                                grabOffsetSec: 0,
                              });
                            }}
                            style={{ backgroundColor: accent }}
                            className="absolute left-0 top-0 bottom-0 w-4 sm:w-2.5 cursor-ew-resize flex items-center justify-center touch-none"
                          >
                            <span className="w-0.5 h-3.5 bg-[#090d16] rounded-full" />
                          </div>
                          <span className="text-[10px] font-bold text-white truncate px-2 sm:px-1.5 pointer-events-none">
                            {titleBlock.text || t('nle.trackTitle')} · {formatTimeDecimal(rawStart)}–{formatTimeDecimal(rawEnd)}
                          </span>
                          <div
                            onPointerDown={(ev) => {
                              ev.stopPropagation();
                              ev.preventDefault();
                              onSelectTitleTrack?.();
                              setTrimPreview({
                                kind: 'title',
                                start: titleBlock.start,
                                end: titleBlock.end,
                                activeEdge: 'end',
                              });
                              setDragState({
                                kind: 'title-end',
                                origStart: titleBlock.start,
                                origEnd: titleBlock.end,
                                minStart: minS,
                                maxEnd: maxE,
                                grabOffsetSec: 0,
                              });
                            }}
                            style={{ backgroundColor: accent }}
                            className="absolute right-0 top-0 bottom-0 w-4 sm:w-2.5 cursor-ew-resize flex items-center justify-center touch-none"
                          >
                            <span className="w-0.5 h-3.5 bg-[#090d16] rounded-full" />
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    onToggleTitleEnabled && (
                      <button
                        type="button"
                        onPointerDown={(ev) => ev.stopPropagation()}
                        onClick={() => {
                          onToggleTitleEnabled(true);
                          onSelectTitleTrack?.();
                        }}
                        className="ml-2 px-2 py-0.5 rounded bg-[#131d33] hover:bg-[#1a2744] border border-dashed border-[#2c4066] text-[10px] font-semibold text-[#ff8224] cursor-pointer z-10"
                      >
                        {t('nle.titleEnableTrackBtn')}
                      </button>
                    )
                  )}
                </div>
              )}

              {/* T1 Captions Track */}
              <div
                onPointerDown={(e) => {
                  e.preventDefault();
                  onSelectCue(null);
                  startPlayheadScrub(e.clientX);
                }}
                className="h-8 border-b border-[#18243d] relative bg-[#080d17] cursor-pointer touch-none"
              >
                {visibleCues.map(({ cue, index }) => {
                  const activePreview =
                    trimPreview?.kind === 'cue' && trimPreview.cueIndex === index
                      ? trimPreview
                      : null;
                  const rawStart = activePreview ? activePreview.start : cue.start;
                  const rawEnd = activePreview ? activePreview.end : cue.end;
                  const s = Math.max(0, rawStart);
                  const e = Math.min(safeDuration, rawEnd);
                  const leftPct = (s / safeDuration) * 100;
                  const widthPct = Math.max(0.4, ((e - s) / safeDuration) * 100);
                  const isSel = selectedCueIndex === index || Boolean(activePreview);
                  return (
                    <div
                      key={`${index}-${cue.start}`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        ev.preventDefault();
                        onSelectCue(index);
                        startPlayheadScrub(ev.clientX);
                      }}
                      title={`${formatClock(rawStart)}–${formatClock(rawEnd)} · ${cue.text}`}
                      className={`group absolute top-1 bottom-1 rounded-[4px] border px-1.5 flex items-center overflow-hidden cursor-pointer transition-colors touch-none ${
                        isSel
                          ? 'bg-[#1c2e4f] border-[#c7ff55] text-white z-20'
                          : 'bg-[#131c2e] hover:bg-[#19253d] border-[#263654] text-[#cbd5e1]'
                      }`}
                    >
                      <div
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          ev.preventDefault();
                          onSelectCue(index);
                          setTrimPreview({
                            kind: 'cue',
                            cueIndex: index,
                            start: cue.start,
                            end: cue.end,
                            activeEdge: 'start',
                          });
                          setDragState({
                            kind: 'cue-start',
                            cueIndex: index,
                            origStart: cue.start,
                            origEnd: cue.end,
                          });
                        }}
                        className="absolute left-0 top-0 bottom-0 w-3.5 sm:w-2 cursor-ew-resize bg-white/20 sm:bg-white/0 sm:group-hover:bg-white/35 touch-none"
                      />
                      <span className="text-[10px] font-medium truncate pointer-events-none">
                        {cue.text}
                      </span>
                      <div
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          ev.preventDefault();
                          onSelectCue(index);
                          setTrimPreview({
                            kind: 'cue',
                            cueIndex: index,
                            start: cue.start,
                            end: cue.end,
                            activeEdge: 'end',
                          });
                          setDragState({
                            kind: 'cue-end',
                            cueIndex: index,
                            origStart: cue.start,
                            origEnd: cue.end,
                          });
                        }}
                        className="absolute right-0 top-0 bottom-0 w-3.5 sm:w-2 cursor-ew-resize bg-white/20 sm:bg-white/0 sm:group-hover:bg-white/35 touch-none"
                      />
                    </div>
                  );
                })}
              </div>

              {/* V1 Video / Scenes Track */}
              <div
                onPointerDown={(e) => {
                  e.preventDefault();
                  startPlayheadScrub(e.clientX);
                }}
                className="h-10 border-b border-[#18243d] relative bg-[#090e1a] cursor-pointer touch-none"
              >
                {videoBlocks.map((block) => {
                  const activePreview =
                    trimPreview?.kind === 'block' && trimPreview.blockId === block.id
                      ? trimPreview
                      : null;
                  const effStart = activePreview ? activePreview.start : block.start;
                  const effEnd = activePreview ? activePreview.end : block.end;
                  const s = Math.max(0, effStart);
                  const e = Math.min(safeDuration, effEnd);
                  if (e <= s) return null;
                  const leftPct = (s / safeDuration) * 100;
                  const widthPct = Math.max(0.8, ((e - s) / safeDuration) * 100);
                  const isSelected = block.selected || block.id === selectedBlockId || Boolean(activePreview);
                  return (
                    <div
                      key={block.id}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      onPointerDown={(ev) => {
                        ev.stopPropagation();
                        ev.preventDefault();
                        const clickSec = clientXToSeconds(ev.clientX);
                        onSelectBlock(block.id, clickSec, false);
                        startPlayheadScrub(ev.clientX);
                      }}
                      title={`${block.label} (${formatClock(effStart)}–${formatClock(effEnd)})`}
                      className={`group absolute top-1 bottom-1 rounded-md flex items-center px-2 overflow-hidden cursor-pointer transition-colors touch-none ${
                        isSelected
                          ? 'bg-[#1c2c4d] border-2 border-white text-white z-20'
                          : block.active
                            ? 'bg-[#172542] border border-[#c7ff55]/70 text-[#e2e8f0] z-10'
                            : 'bg-[#11192b] hover:bg-[#172238] border border-[#293a5c] text-[#94a3b8]'
                      }`}
                    >
                      {!block.trimLeftLocked && (
                        <div
                          onPointerDown={(ev) => {
                            ev.stopPropagation();
                            ev.preventDefault();
                            onSelectBlock(block.id, effStart, false);
                            setTrimPreview({
                              kind: 'block',
                              blockId: block.id,
                              start: block.start,
                              end: block.end,
                              activeEdge: 'start',
                            });
                            setDragState({
                              kind: 'block-start',
                              blockId: block.id,
                              origStart: block.start,
                              origEnd: block.end,
                            });
                          }}
                          className={`absolute left-0 top-0 bottom-0 w-4 sm:w-2.5 cursor-ew-resize flex items-center justify-center touch-none ${
                            isSelected ? 'bg-white' : 'bg-white/25 sm:bg-white/0 sm:group-hover:bg-white/40'
                          }`}
                        >
                          {isSelected && <span className="w-0.5 h-3 bg-[#090d16] rounded-full" />}
                        </div>
                      )}
                      <div className="min-w-0 flex items-center gap-1.5 px-1.5 sm:px-1 pointer-events-none">
                        {block.badgeText && (
                          <span className="px-1 py-0.5 rounded bg-[#ff6b00] text-[#070e20] text-[9px] font-bold shrink-0">
                            {block.badgeText}
                          </span>
                        )}
                        <span className="text-[10.5px] font-semibold truncate">{block.label}</span>
                      </div>
                      <div
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          ev.preventDefault();
                          onSelectBlock(block.id, effStart, false);
                          setTrimPreview({
                            kind: 'block',
                            blockId: block.id,
                            start: block.start,
                            end: block.end,
                            activeEdge: 'end',
                          });
                          setDragState({
                            kind: 'block-end',
                            blockId: block.id,
                            origStart: block.start,
                            origEnd: block.end,
                          });
                        }}
                        className={`absolute right-0 top-0 bottom-0 w-4 sm:w-2.5 cursor-ew-resize flex items-center justify-center touch-none ${
                          isSelected ? 'bg-white' : 'bg-white/25 sm:bg-white/0 sm:group-hover:bg-white/40'
                        }`}
                      >
                        {isSelected && <span className="w-0.5 h-3 bg-[#090d16] rounded-full" />}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* A1 Audio / Dialogue Waveform Track */}
              <div
                onPointerDown={(e) => {
                  e.preventDefault();
                  startPlayheadScrub(e.clientX);
                }}
                className="h-9 relative bg-[#070b14] cursor-pointer overflow-hidden touch-none"
              >
                {/* Silence overlays */}
                {silences?.map((run, idx) => {
                  const l = Math.max(0, Math.min(100, (run.a / safeDuration) * 100));
                  const w = Math.max(0, Math.min(100 - l, ((run.b - run.a) / safeDuration) * 100));
                  if (w < 0.15) return null;
                  return (
                    <div
                      key={`${idx}-${run.a}`}
                      style={{ left: `${l}%`, width: `${w}%` }}
                      className="absolute inset-y-0 bg-red-950/25 border-x border-red-500/20 pointer-events-none"
                    />
                  );
                })}

                {/* Waveform Bars */}
                <div className="absolute inset-x-0 top-1 bottom-1 flex items-center gap-[2px] px-0.5 pointer-events-none">
                  {audioBars.map((amp, i) => {
                    const pct = Math.max(12, Math.min(96, Math.round(amp * 100)));
                    const barSec = ((i + 0.5) / Math.max(1, audioBars.length)) * safeDuration;
                    const insideActive = videoBlocks.some(
                      (b) => (b.active || b.selected) && barSec >= b.start && barSec <= b.end
                    );
                    return (
                      <span
                        key={i}
                        style={{ height: `${pct}%` }}
                        className={`flex-1 min-w-[2px] rounded-[1px] ${
                          insideActive ? 'bg-[#64748b]' : 'bg-[#2a364d]'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Snap Indicator Guide Line */}
              {snapGuideSec !== null && (
                <div
                  style={{ left: `${Math.max(0, Math.min(100, (snapGuideSec / safeDuration) * 100))}%` }}
                  className="absolute top-0 bottom-0 w-px bg-[#c7ff55]/85 pointer-events-none z-20"
                />
              )}

              {/* Full-Height Playhead Line (grabbable along full height) */}
              <div
                style={{ left: `${playheadPct}%` }}
                className="absolute top-0 bottom-0 -translate-x-1/2 z-30 pointer-events-none flex flex-col items-center"
              >
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setDragState({ kind: 'playhead' });
                  }}
                  className="w-3.5 h-3.5 mt-0.5 rounded-full bg-white border-2 border-[#070b14] shadow cursor-ew-resize pointer-events-auto touch-none shrink-0"
                />
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    setDragState({ kind: 'playhead' });
                  }}
                  className="w-3 flex-1 flex justify-center cursor-ew-resize pointer-events-auto touch-none"
                >
                  <div className="w-[2px] h-full bg-white/95" />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Always-Visible Horizontal Timeline Scrollbar Rail */}
      {!collapsed && (
        <div className="flex items-center bg-[#0b101b] border-t border-[#1e2d4a] h-6 select-none">
          <div className="w-[100px] sm:w-[122px] shrink-0 px-2.5 border-r border-[#1e2d4a] h-full flex items-center justify-between text-[10px] text-[#7c92bd]">
            <span className="truncate font-medium">
              {canScrollTimeline
                ? locale === 'id'
                  ? 'Geser Timeline'
                  : 'Scroll Timeline'
                : locale === 'id'
                  ? 'Penuh'
                  : 'Full View'}
            </span>
            {canScrollTimeline && (
              <span className="font-mono tabular-nums text-[9.5px] text-[#94a3b8]">
                {Math.round((scrollMetrics.scrollLeft / Math.max(1, maxScrollPx)) * 100)}%
              </span>
            )}
          </div>
          <div className="flex-1 flex items-center gap-1 px-1.5 h-full min-w-0">
            <button
              type="button"
              disabled={!canScrollTimeline || scrollMetrics.scrollLeft <= 1}
              onClick={() => nudgeScroll(-Math.max(180, Math.round(scrollMetrics.clientWidth * 0.45)))}
              aria-label={locale === 'id' ? 'Geser timeline ke kiri' : 'Scroll timeline left'}
              className="w-5 h-4 rounded bg-[#131d33] hover:bg-[#1e3159] disabled:opacity-30 border border-[#243456] text-[#cbd5e1] inline-flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
            <div
              ref={scrollbarTrackRef}
              onPointerDown={handleScrollbarTrackPointerDown}
              role="scrollbar"
              aria-orientation="horizontal"
              aria-label={locale === 'id' ? 'Scrollbar horizontal timeline' : 'Horizontal timeline scrollbar'}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={
                canScrollTimeline
                  ? Math.round((scrollMetrics.scrollLeft / Math.max(1, maxScrollPx)) * 100)
                  : 0
              }
              className={`flex-1 h-3 rounded-full bg-[#070b14] border border-[#1e2d4a] relative overflow-hidden touch-none ${
                canScrollTimeline ? 'cursor-pointer' : 'cursor-default opacity-60'
              }`}
            >
              <div
                onPointerDown={handleScrollbarThumbPointerDown}
                onPointerMove={handleScrollbarThumbPointerMove}
                onPointerUp={handleScrollbarThumbPointerUp}
                onPointerCancel={handleScrollbarThumbPointerUp}
                style={{
                  left: `${thumbLeftPct}%`,
                  width: `${thumbWidthPct}%`,
                }}
                className={`absolute top-0.5 bottom-0.5 rounded-full transition-colors touch-none ${
                  !canScrollTimeline
                    ? 'bg-[#223254]'
                    : isDraggingScrollbar
                      ? 'bg-[#c7ff55] cursor-grabbing'
                      : 'bg-[#3b5791] hover:bg-[#ff6b00] cursor-grab'
                }`}
              />
            </div>
            <button
              type="button"
              disabled={!canScrollTimeline || scrollMetrics.scrollLeft >= maxScrollPx - 1}
              onClick={() => nudgeScroll(Math.max(180, Math.round(scrollMetrics.clientWidth * 0.45)))}
              aria-label={locale === 'id' ? 'Geser timeline ke kanan' : 'Scroll timeline right'}
              className="w-5 h-4 rounded bg-[#131d33] hover:bg-[#1e3159] disabled:opacity-30 border border-[#243456] text-[#cbd5e1] inline-flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
