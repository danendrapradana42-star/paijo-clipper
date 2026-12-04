import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Captions,
  ChevronDown,
  ChevronUp,
  Film,
  Magnet,
  Scissors,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { SubtitleCue } from '../types/clipper';
import { formatClock } from '../utils/subtitles';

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

interface NleTimelineProps {
  duration: number;
  currentTime: number;
  cues: SubtitleCue[];
  videoBlocks: NleVideoBlock[];
  selectedBlockId: string | null;
  selectedCueIndex: number | null;
  audioBars: number[];
  silences?: Array<{ a: number; b: number }>;
  snapEnabled: boolean;
  zoom: number;
  videoTrackLabel: string;
  audioTrackLabel: string;
  canSplit: boolean;
  canDelete: boolean;
  removingSilences?: boolean;
  onSeek: (seconds: number) => void;
  onSelectBlock: (blockId: string, startSec: number) => void;
  onTrimBlock: (blockId: string, nextStart: number, nextEnd: number) => void;
  onSelectCue: (cueIndex: number | null) => void;
  onUpdateCueText: (cueIndex: number, text: string) => void;
  onTrimCue: (cueIndex: number, nextStart: number, nextEnd: number) => void;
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
  | { kind: 'cue-end'; cueIndex: number; origStart: number; origEnd: number };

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
  selectedBlockId,
  selectedCueIndex,
  audioBars,
  silences,
  snapEnabled,
  zoom,
  videoTrackLabel,
  audioTrackLabel,
  canSplit,
  canDelete,
  removingSilences = false,
  onSeek,
  onSelectBlock,
  onTrimBlock,
  onSelectCue,
  onUpdateCueText,
  onTrimCue,
  onSplitAtPlayhead,
  onDeleteSelected,
  onRemoveSilences,
  onToggleSnap,
  onChangeZoom,
}: NleTimelineProps) {
  const { t } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackAreaRef = useRef<HTMLDivElement>(null);
  const [viewportW, setViewportW] = useState(800);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [snapGuideSec, setSnapGuideSec] = useState<number | null>(null);
  const [cueDraft, setCueDraft] = useState('');
  const [collapsed, setCollapsed] = useState(false);

  const safeDuration = Math.max(1, duration || 1);
  const clampedTime = Math.max(0, Math.min(safeDuration, currentTime || 0));
  const innerWidthPx = Math.max(viewportW, Math.round(viewportW * Math.max(1, Math.min(12, zoom))));

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      if (el.clientWidth > 0) setViewportW(el.clientWidth);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const selectedCue =
    selectedCueIndex !== null && cues[selectedCueIndex] ? cues[selectedCueIndex] : null;

  useEffect(() => {
    setCueDraft(selectedCue?.text || '');
  }, [selectedCueIndex, selectedCue?.text]);

  // Keep playhead comfortably in view when playing/zoomed
  useEffect(() => {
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

  const snapTargets = useMemo(() => {
    const pts = new Set<number>([0, safeDuration, clampedTime]);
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
  }, [cues, videoBlocks, silences, safeDuration, clampedTime]);

  const clientXToSeconds = useCallback(
    (clientX: number): number => {
      const area = trackAreaRef.current;
      if (!area) return clampedTime;
      const rect = area.getBoundingClientRect();
      const rel = Math.max(0, Math.min(rect.width, clientX - rect.left));
      return (rel / Math.max(1, rect.width)) * safeDuration;
    },
    [safeDuration, clampedTime]
  );

  const applyMagneticSnap = useCallback(
    (rawSec: number, ignoreSec?: number, disableAlt?: boolean): { time: number; snappedTo: number | null } => {
      if (!snapEnabled || disableAlt) {
        return { time: rawSec, snappedTo: null };
      }
      const pxPerSec = innerWidthPx / safeDuration;
      const toleranceSec = 8 / Math.max(0.5, pxPerSec);
      let best = rawSec;
      let bestDist = toleranceSec;
      let matched: number | null = null;
      for (const pt of snapTargets) {
        if (ignoreSec !== undefined && Math.abs(pt - ignoreSec) < 0.01) continue;
        const d = Math.abs(pt - rawSec);
        if (d <= bestDist) {
          bestDist = d;
          best = pt;
          matched = pt;
        }
      }
      return { time: best, snappedTo: matched };
    },
    [snapEnabled, innerWidthPx, safeDuration, snapTargets]
  );

  useEffect(() => {
    if (!dragState) return;
    const handleMove = (ev: PointerEvent) => {
      const raw = clientXToSeconds(ev.clientX);
      if (dragState.kind === 'playhead') {
        const { time, snappedTo } = applyMagneticSnap(raw, clampedTime, ev.altKey);
        setSnapGuideSec(snappedTo);
        onSeek(Math.max(0, Math.min(safeDuration, time)));
        return;
      }
      if (dragState.kind === 'block-start') {
        const { time, snappedTo } = applyMagneticSnap(raw, dragState.origStart, ev.altKey);
        setSnapGuideSec(snappedTo);
        const clampedStart = Math.max(0, Math.min(dragState.origEnd - 0.4, time));
        onTrimBlock(dragState.blockId, Math.round(clampedStart * 100) / 100, dragState.origEnd);
        return;
      }
      if (dragState.kind === 'block-end') {
        const { time, snappedTo } = applyMagneticSnap(raw, dragState.origEnd, ev.altKey);
        setSnapGuideSec(snappedTo);
        const clampedEnd = Math.min(safeDuration, Math.max(dragState.origStart + 0.4, time));
        onTrimBlock(dragState.blockId, dragState.origStart, Math.round(clampedEnd * 100) / 100);
        return;
      }
      if (dragState.kind === 'cue-start') {
        const { time, snappedTo } = applyMagneticSnap(raw, dragState.origStart, ev.altKey);
        setSnapGuideSec(snappedTo);
        const clampedStart = Math.max(0, Math.min(dragState.origEnd - 0.25, time));
        onTrimCue(dragState.cueIndex, Math.round(clampedStart * 100) / 100, dragState.origEnd);
        return;
      }
      if (dragState.kind === 'cue-end') {
        const { time, snappedTo } = applyMagneticSnap(raw, dragState.origEnd, ev.altKey);
        setSnapGuideSec(snappedTo);
        const clampedEnd = Math.min(safeDuration, Math.max(dragState.origStart + 0.25, time));
        onTrimCue(dragState.cueIndex, dragState.origStart, Math.round(clampedEnd * 100) / 100);
      }
    };
    const handleUp = () => {
      setDragState(null);
      setSnapGuideSec(null);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [
    dragState,
    clientXToSeconds,
    applyMagneticSnap,
    clampedTime,
    safeDuration,
    onSeek,
    onTrimBlock,
    onTrimCue,
  ]);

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
                  onUpdateCueText(selectedCueIndex, cueDraft.trim());
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (cueDraft.trim() && cueDraft !== selectedCue.text) {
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
        /* Compact Mini-Scrubber Strip when collapsed so canvas gets maximum viewport */
        <div
          onPointerDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const rel = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
            onSeek((rel / Math.max(1, rect.width)) * safeDuration);
          }}
          className="h-3 bg-[#070b14] relative cursor-ew-resize"
        >
          <div
            style={{ width: `${playheadPct}%` }}
            className="h-full bg-[#ff6b00]/35 border-r-2 border-white transition-[width] duration-75"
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
            onWheel={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.5 : -0.5;
                onChangeZoom(Math.max(1, Math.min(8, Math.round((zoom + delta) * 10) / 10)));
              }
            }}
            className="flex-1 overflow-x-auto overflow-y-hidden bg-[#070b14] relative"
          >
            <div
              ref={trackAreaRef}
              style={{ width: `${innerWidthPx}px` }}
              className={`relative min-w-full ${zoom > 1 ? 'pb-1.5' : ''}`}
            >
              {/* Time Ruler */}
              <div
                onPointerDown={(e) => {
                  const targetSec = clientXToSeconds(e.clientX);
                  onSeek(Math.max(0, Math.min(safeDuration, targetSec)));
                  setDragState({ kind: 'playhead' });
                }}
                className="h-6 border-b border-[#1e2d4a] bg-[#0a0f1c] relative cursor-ew-resize overflow-hidden"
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

              {/* T1 Captions Track */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    onSelectCue(null);
                    onSeek(clientXToSeconds(e.clientX));
                  }
                }}
                className="h-8 border-b border-[#18243d] relative bg-[#080d17]"
              >
                {visibleCues.map(({ cue, index }) => {
                  const s = Math.max(0, cue.start);
                  const e = Math.min(safeDuration, cue.end);
                  const leftPct = (s / safeDuration) * 100;
                  const widthPct = Math.max(0.4, ((e - s) / safeDuration) * 100);
                  const isSel = selectedCueIndex === index;
                  return (
                    <div
                      key={`${index}-${cue.start}`}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onSelectCue(index);
                        onSeek(cue.start);
                      }}
                      title={`${formatClock(cue.start)}–${formatClock(cue.end)} · ${cue.text}`}
                      className={`group absolute top-1 bottom-1 rounded-[4px] border px-1.5 flex items-center overflow-hidden cursor-pointer transition-colors ${
                        isSel
                          ? 'bg-[#1c2e4f] border-[#c7ff55] text-white z-20'
                          : 'bg-[#131c2e] hover:bg-[#19253d] border-[#263654] text-[#cbd5e1]'
                      }`}
                    >
                      <div
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          onSelectCue(index);
                          setDragState({
                            kind: 'cue-start',
                            cueIndex: index,
                            origStart: cue.start,
                            origEnd: cue.end,
                          });
                        }}
                        className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/0 group-hover:bg-white/35"
                      />
                      <span className="text-[10px] font-medium truncate pointer-events-none">
                        {cue.text}
                      </span>
                      <div
                        onPointerDown={(ev) => {
                          ev.stopPropagation();
                          onSelectCue(index);
                          setDragState({
                            kind: 'cue-end',
                            cueIndex: index,
                            origStart: cue.start,
                            origEnd: cue.end,
                          });
                        }}
                        className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize bg-white/0 group-hover:bg-white/35"
                      />
                    </div>
                  );
                })}
              </div>

              {/* V1 Video / Scenes Track */}
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    onSeek(clientXToSeconds(e.clientX));
                  }
                }}
                className="h-10 border-b border-[#18243d] relative bg-[#090e1a]"
              >
                {videoBlocks.map((block) => {
                  const s = Math.max(0, block.start);
                  const e = Math.min(safeDuration, block.end);
                  if (e <= s) return null;
                  const leftPct = (s / safeDuration) * 100;
                  const widthPct = Math.max(0.8, ((e - s) / safeDuration) * 100);
                  const isSelected = block.selected || block.id === selectedBlockId;
                  return (
                    <div
                      key={block.id}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onSelectBlock(block.id, block.start);
                      }}
                      title={`${block.label} (${formatClock(block.start)}–${formatClock(block.end)})`}
                      className={`group absolute top-1 bottom-1 rounded-md flex items-center px-2 overflow-hidden cursor-pointer transition-colors ${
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
                            setDragState({
                              kind: 'block-start',
                              blockId: block.id,
                              origStart: block.start,
                              origEnd: block.end,
                            });
                          }}
                          className={`absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize flex items-center justify-center ${
                            isSelected ? 'bg-white' : 'bg-white/0 group-hover:bg-white/40'
                          }`}
                        >
                          {isSelected && <span className="w-0.5 h-3 bg-[#090d16] rounded-full" />}
                        </div>
                      )}
                      <div className="min-w-0 flex items-center gap-1.5 px-1 pointer-events-none">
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
                          setDragState({
                            kind: 'block-end',
                            blockId: block.id,
                            origStart: block.start,
                            origEnd: block.end,
                          });
                        }}
                        className={`absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize flex items-center justify-center ${
                          isSelected ? 'bg-white' : 'bg-white/0 group-hover:bg-white/40'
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
                  onSeek(clientXToSeconds(e.clientX));
                  setDragState({ kind: 'playhead' });
                }}
                className="h-9 relative bg-[#070b14] cursor-pointer overflow-hidden"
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

              {/* Full-Height Playhead Line */}
              <div
                style={{ left: `clamp(6px, ${playheadPct}%, calc(100% - 6px))` }}
                className="absolute top-0 bottom-0 -translate-x-1/2 z-30 pointer-events-none flex flex-col items-center"
              >
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragState({ kind: 'playhead' });
                  }}
                  className="w-3 h-3 mt-0.5 rounded-full bg-white border-2 border-[#070b14] shadow cursor-ew-resize pointer-events-auto"
                />
                <div className="w-[2px] flex-1 bg-white/95" />
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
