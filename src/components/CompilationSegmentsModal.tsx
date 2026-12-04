import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Layers, Plus, Trash2, X } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { ClipSegment } from '../types/clipper';
import { formatClock, formatTimeDecimal } from '../utils/subtitles';

interface CompilationSegmentsModalProps {
  open: boolean;
  clipTitle: string;
  segments: ClipSegment[];
  videoDuration: number;
  currentPlayheadSec: number;
  onClose: () => void;
  onSave: (nextSegments: ClipSegment[]) => void;
}

export function CompilationSegmentsModal({
  open,
  clipTitle,
  segments,
  videoDuration,
  currentPlayheadSec,
  onClose,
  onSave,
}: CompilationSegmentsModalProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<ClipSegment[]>(segments);

  useEffect(() => {
    if (open) {
      setDraft(segments.map((s) => ({ ...s })));
    }
  }, [open, segments]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const maxDur = videoDuration > 0 ? videoDuration : 3600;
  const totalSec = draft.reduce((acc, seg) => acc + Math.max(0, seg.e - seg.s), 0);

  const nudgeSeg = (idx: number, edge: 's' | 'e', delta: number) => {
    setDraft((prev) =>
      prev.map((seg, i) => {
        if (i !== idx) return seg;
        if (edge === 's') {
          const ns = Math.max(0, Math.min(seg.e - 2, seg.s + delta));
          return { ...seg, s: Math.round(ns * 100) / 100 };
        }
        const ne = Math.min(maxDur, Math.max(seg.s + 2, seg.e + delta));
        return { ...seg, e: Math.round(ne * 100) / 100 };
      })
    );
  };

  const moveSeg = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.length) return;
    setDraft((prev) => {
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const removeSeg = (idx: number) => {
    if (draft.length <= 1) return;
    setDraft((prev) => prev.filter((_, i) => i !== idx));
  };

  const addSegAtPlayhead = () => {
    const baseStart = Math.max(
      0,
      Math.min(maxDur - 6, Number.isFinite(currentPlayheadSec) ? currentPlayheadSec : 0)
    );
    const baseEnd = Math.min(maxDur, baseStart + 8);
    setDraft((prev) => [
      ...prev,
      {
        s: Math.round(baseStart * 100) / 100,
        e: Math.round(baseEnd * 100) / 100,
        note: t('compModal.segmentWord', { num: prev.length + 1 }),
      },
    ]);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#040914]/85 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="comp-seg-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-[#101d3d] border border-[#2a4173] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#1e3159] bg-[#0a1329] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Layers className="w-4 h-4 text-[#c7ff55] shrink-0" />
            <div className="min-w-0">
              <h3 id="comp-seg-modal-title" className="text-sm font-bold text-white truncate">
                {t('compModal.title', { count: draft.length })}
              </h3>
              <p className="text-[11px] text-[#93a7cc] truncate">
                {clipTitle} · {t('compModal.totalDuration')}{' '}
                <span className="font-mono text-[#c7ff55]">{formatClock(totalSec)}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('compModal.closeAria')}
            className="p-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] text-[#dce6f7] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-2.5">
          {draft.map((seg, idx) => (
            <div
              key={`${idx}-${seg.s}`}
              className="bg-[#0c1733] border border-[#1e3159] rounded-xl p-3 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-2 py-0.5 rounded bg-[#16264d] border border-[#2a4173] text-[10.5px] font-mono font-bold text-[#c7ff55]">
                    #{idx + 1}
                  </span>
                  <span className="text-xs font-mono tabular-nums text-white">
                    {formatTimeDecimal(seg.s)} - {formatTimeDecimal(seg.e)}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#93a7cc]">
                    ({formatClock(Math.max(0, seg.e - seg.s))})
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveSeg(idx, -1)}
                    title={t('compModal.moveUpTip')}
                    className="p-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#dce6f7] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === draft.length - 1}
                    onClick={() => moveSeg(idx, 1)}
                    title={t('compModal.moveDownTip')}
                    className="p-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#dce6f7] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={draft.length <= 1}
                    onClick={() => removeSeg(idx)}
                    title={t('compModal.deleteTip')}
                    className="p-1 rounded bg-[#16264d] hover:bg-red-950/60 border border-[#2a4173] text-[#dce6f7] hover:text-red-300 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {seg.note && (
                <div className="text-[11px] text-[#b8c7e3] truncate">{seg.note}</div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10.5px] font-mono">
                <span className="text-[#93a7cc]">{t('compModal.startLabel')}</span>
                {[-5, -2, 2, 5].map((d) => (
                  <button
                    key={`s-${d}`}
                    type="button"
                    onClick={() => nudgeSeg(idx, 's', d)}
                    className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#dce6f7] cursor-pointer"
                  >
                    {d > 0 ? `+${d}s` : `${d}s`}
                  </button>
                ))}
                <span className="text-[#2a4173]">|</span>
                <span className="text-[#93a7cc]">{t('compModal.endLabel')}</span>
                {[-5, -2, 2, 5].map((d) => (
                  <button
                    key={`e-${d}`}
                    type="button"
                    onClick={() => nudgeSeg(idx, 'e', d)}
                    className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[#dce6f7] cursor-pointer"
                  >
                    {d > 0 ? `+${d}s` : `${d}s`}
                  </button>
                ))}
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={addSegAtPlayhead}
            className="w-full py-2 px-3 rounded-lg bg-[#0c1733] hover:bg-[#16264d] border border-dashed border-[#2a4173] text-xs font-semibold text-[#c7ff55] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('compModal.addPlayhead', { time: formatClock(Math.max(0, currentPlayheadSec)) })}
          </button>
        </div>

        <div className="px-5 py-3.5 border-t border-[#1e3159] bg-[#0a1329] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] cursor-pointer"
          >
            {t('compModal.cancelBtn')}
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
            className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            {t('compModal.applyBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
