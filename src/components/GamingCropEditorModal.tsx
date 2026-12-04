import React, { useEffect, useRef, useState } from 'react';
import { Check, CopyCheck, RotateCcw, ScanFace, SplitSquareVertical, X } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { GamingSplitConfig, NormalizedCropRect } from '../types/clipper';
import { DEFAULT_GAMING_SPLIT_CONFIG } from '../utils/clipTimeline';
import { detectGamingFacecamBox } from '../utils/faceAnalyzer';

interface GamingCropEditorModalProps {
  open: boolean;
  videoEl: HTMLVideoElement | null;
  value: GamingSplitConfig;
  clipTitle?: string;
  clipCount: number;
  onClose: () => void;
  onApplyCurrent: (next: GamingSplitConfig) => void;
  onApplyAllClips: (next: GamingSplitConfig) => void;
}

type DragTarget =
  | { box: 'facecam' | 'gameplay'; mode: 'move' | 'resize'; startX: number; startY: number; orig: NormalizedCropRect }
  | null;

export function GamingCropEditorModal({
  open,
  videoEl,
  value,
  clipTitle,
  clipCount,
  onClose,
  onApplyCurrent,
  onApplyAllClips,
}: GamingCropEditorModalProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<GamingSplitConfig>(value || DEFAULT_GAMING_SPLIT_CONFIG);
  const [detectStatus, setDetectStatus] = useState('');
  const [detecting, setDetecting] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const srcCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragTarget>(null);

  useEffect(() => {
    if (open) {
      setDraft(value || DEFAULT_GAMING_SPLIT_CONFIG);
      setDetectStatus('');
    }
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // Draw captured video snapshot into source stage & live 9:16 split preview
  useEffect(() => {
    if (!open) return;
    const srcCvs = srcCanvasRef.current;
    const prevCvs = previewCanvasRef.current;
    if (!srcCvs || !prevCvs) return;

    const srcCtx = srcCvs.getContext('2d');
    const prevCtx = prevCvs.getContext('2d');
    if (!srcCtx || !prevCtx) return;

    const vw = videoEl && videoEl.videoWidth > 0 ? videoEl.videoWidth : 1280;
    const vh = videoEl && videoEl.videoHeight > 0 ? videoEl.videoHeight : 720;

    srcCvs.width = 640;
    srcCvs.height = Math.max(240, Math.round((640 * vh) / Math.max(1, vw)));
    srcCtx.fillStyle = '#070e20';
    srcCtx.fillRect(0, 0, srcCvs.width, srcCvs.height);

    if (videoEl && videoEl.readyState >= 2) {
      srcCtx.drawImage(videoEl, 0, 0, srcCvs.width, srcCvs.height);
    } else {
      srcCtx.fillStyle = '#101d3d';
      srcCtx.fillRect(0, 0, srcCvs.width, srcCvs.height);
      srcCtx.fillStyle = '#93a7cc';
      srcCtx.font = '600 16px "Plus Jakarta Sans", sans-serif';
      srcCtx.textAlign = 'center';
      srcCtx.fillText(t('gamingCrop.previewPlaceholder'), srcCvs.width / 2, srcCvs.height / 2);
    }

    // Render live 9:16 split preview
    const W = prevCvs.width;
    const H = prevCvs.height;
    const topH = Math.round(H * Math.max(0.25, Math.min(0.55, draft.splitRatio)));
    const botH = H - topH;

    const fillBox = (norm: NormalizedCropRect, destY: number, destH: number) => {
      const rx = Math.max(0, Math.min(0.95, norm.x)) * srcCvs.width;
      const ry = Math.max(0, Math.min(0.95, norm.y)) * srcCvs.height;
      const rw = Math.max(0.08 * srcCvs.width, Math.min(srcCvs.width - rx, norm.w * srcCvs.width));
      const rh = Math.max(0.08 * srcCvs.height, Math.min(srcCvs.height - ry, norm.h * srcCvs.height));
      const cx = rx + rw / 2;
      const cy = ry + rh / 2;
      const destAsp = W / Math.max(1, destH);
      let sw = rw;
      let sh = rh;
      if (rw / Math.max(1, rh) > destAsp) {
        sh = rh;
        sw = sh * destAsp;
      } else {
        sw = rw;
        sh = sw / Math.max(0.1, destAsp);
      }
      sw = Math.min(srcCvs.width, Math.max(10, sw));
      sh = Math.min(srcCvs.height, Math.max(10, sh));
      const sx = Math.max(0, Math.min(srcCvs.width - sw, cx - sw / 2));
      const sy = Math.max(0, Math.min(srcCvs.height - sh, cy - sh / 2));
      prevCtx.drawImage(srcCvs, sx, sy, sw, sh, 0, destY, W, destH);
    };

    prevCtx.fillStyle = '#070e20';
    prevCtx.fillRect(0, 0, W, H);
    fillBox(draft.facecam, 0, topH);
    fillBox(draft.gameplay, topH, botH);
    prevCtx.fillStyle = 'rgba(255,255,255,0.28)';
    prevCtx.fillRect(0, topH - 1, W, 2);
  }, [open, videoEl, draft, t]);

  useEffect(() => {
    if (!open) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      const stage = stageRef.current;
      if (!d || !stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dx = (e.clientX - d.startX) / rect.width;
      const dy = (e.clientY - d.startY) / rect.height;

      setDraft((prev) => {
        const cur = { ...d.orig };
        if (d.mode === 'move') {
          cur.x = Math.max(0, Math.min(1 - cur.w, cur.x + dx));
          cur.y = Math.max(0, Math.min(1 - cur.h, cur.y + dy));
        } else {
          cur.w = Math.max(0.12, Math.min(1 - cur.x, cur.w + dx));
          cur.h = Math.max(0.12, Math.min(1 - cur.y, cur.h + dy));
        }
        return {
          ...prev,
          [d.box]: {
            x: Math.round(cur.x * 1000) / 1000,
            y: Math.round(cur.y * 1000) / 1000,
            w: Math.round(cur.w * 1000) / 1000,
            h: Math.round(cur.h * 1000) / 1000,
          },
        };
      });
    };

    const onUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [open]);

  if (!open) return null;

  const startDrag = (
    box: 'facecam' | 'gameplay',
    mode: 'move' | 'resize',
    e: React.PointerEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();
    dragRef.current = {
      box,
      mode,
      startX: e.clientX,
      startY: e.clientY,
      orig: { ...draft[box] },
    };
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#040914]/85 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gaming-crop-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-[#101d3d] border border-[#2a4173] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#1e3159] flex items-center justify-between gap-3 bg-[#0a1329]">
          <div className="flex items-center gap-2.5 min-w-0">
            <SplitSquareVertical className="w-4 h-4 text-[#c7ff55] shrink-0" />
            <div className="min-w-0">
              <h3 id="gaming-crop-modal-title" className="text-sm font-bold text-white truncate">
                {t('gamingCrop.title')}
              </h3>
              <p className="text-[11px] text-[#93a7cc] truncate">
                {clipTitle
                  ? t('gamingCrop.activeClipPrefix', { title: clipTitle })
                  : t('gamingCrop.dragHint')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('gamingCrop.closeAria')}
            className="p-1.5 rounded-lg bg-[#16264d] hover:bg-[#1e3363] text-[#dce6f7] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto grid grid-cols-1 lg:grid-cols-[1fr_200px] gap-5 items-start">
          {/* Interactive Crop Stage */}
          <div className="space-y-3">
            <div
              ref={stageRef}
              className="relative w-full rounded-xl overflow-hidden border border-[#2a4173] bg-[#070e20] select-none touch-none"
            >
              <canvas ref={srcCanvasRef} className="w-full h-auto block" />

              {/* Gameplay Crop Box (Orange) */}
              <div
                onPointerDown={(e) => startDrag('gameplay', 'move', e)}
                style={{
                  left: `${draft.gameplay.x * 100}%`,
                  top: `${draft.gameplay.y * 100}%`,
                  width: `${draft.gameplay.w * 100}%`,
                  height: `${draft.gameplay.h * 100}%`,
                }}
                className="absolute border-2 border-[#ff6b00] bg-[#ff6b00]/10 cursor-move z-10"
              >
                <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold bg-[#ff6b00] text-[#070e20]">
                  {t('gamingCrop.gameplayBox')}
                </span>
                <button
                  type="button"
                  aria-label={t('gamingCrop.gameplayResizeAria')}
                  onPointerDown={(e) => startDrag('gameplay', 'resize', e)}
                  className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-sm bg-[#ff6b00] border border-[#070e20] cursor-nwse-resize"
                />
              </div>

              {/* Facecam Crop Box (Lime) */}
              <div
                onPointerDown={(e) => startDrag('facecam', 'move', e)}
                style={{
                  left: `${draft.facecam.x * 100}%`,
                  top: `${draft.facecam.y * 100}%`,
                  width: `${draft.facecam.w * 100}%`,
                  height: `${draft.facecam.h * 100}%`,
                }}
                className="absolute border-2 border-[#c7ff55] bg-[#c7ff55]/15 cursor-move z-20"
              >
                <span className="inline-block px-1.5 py-0.5 text-[10px] font-bold bg-[#c7ff55] text-[#070e20]">
                  {t('gamingCrop.facecamBox')}
                </span>
                <button
                  type="button"
                  aria-label={t('gamingCrop.facecamResizeAria')}
                  onPointerDown={(e) => startDrag('facecam', 'resize', e)}
                  className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-sm bg-[#c7ff55] border border-[#070e20] cursor-nwse-resize"
                />
              </div>
            </div>

            {/* Split Ratio & Quick Presets */}
            <div className="bg-[#0c1733] border border-[#1e3159] rounded-xl p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#dce6f7]">
                  {t('gamingCrop.topHeightLabel')}{' '}
                  <span className="font-mono tabular-nums text-[#c7ff55]">
                    {Math.round(draft.splitRatio * 100)}%
                  </span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={!videoEl || detecting}
                    onClick={async () => {
                      if (!videoEl || detecting) return;
                      setDetecting(true);
                      try {
                        const res = await detectGamingFacecamBox(videoEl);
                        setDraft((d) => ({
                          ...d,
                          facecam: res.facecam,
                          gameplay: res.gameplay,
                        }));
                        setDetectStatus(t('gamingCrop.detectedStatus', { corner: res.cornerLabel }));
                      } finally {
                        setDetecting(false);
                      }
                    }}
                    className="px-2.5 py-1 rounded bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-45 text-[#070e20] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                    title={t('gamingCrop.autoDetectTip')}
                  >
                    <ScanFace className="w-3.5 h-3.5" />
                    {detecting ? t('gamingCrop.detecting') : t('gamingCrop.autoDetectBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({ ...d, facecam: { x: 0.03, y: 0.04, w: 0.28, h: 0.36 } }))
                    }
                    className="px-2 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] cursor-pointer"
                  >
                    {t('gamingCrop.camTL')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({ ...d, facecam: { x: 0.69, y: 0.04, w: 0.28, h: 0.36 } }))
                    }
                    className="px-2 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] cursor-pointer"
                  >
                    {t('gamingCrop.camTR')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((d) => ({ ...d, facecam: { x: 0.03, y: 0.58, w: 0.28, h: 0.36 } }))
                    }
                    className="px-2 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] cursor-pointer"
                  >
                    {t('gamingCrop.camBL')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(DEFAULT_GAMING_SPLIT_CONFIG);
                      setDetectStatus('');
                    }}
                    className="px-2 py-1 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[11px] font-semibold text-[#dce6f7] inline-flex items-center gap-1 cursor-pointer"
                    title={t('gamingCrop.resetTip')}
                  >
                    <RotateCcw className="w-3 h-3" />
                    {t('gamingCrop.resetBtn')}
                  </button>
                </div>
              </div>
              {detectStatus && (
                <div className="text-[11px] text-[#c7ff55] font-medium">{detectStatus}</div>
              )}
              <input
                type="range"
                min={25}
                max={55}
                value={Math.round(draft.splitRatio * 100)}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    splitRatio: Number(e.target.value) / 100,
                  }))
                }
                className="w-full cursor-pointer"
              />
            </div>
          </div>

          {/* Right Live 9:16 Preview */}
          <div className="space-y-2 flex flex-col items-center">
            <div className="text-[11px] font-semibold text-[#c7ff55]">{t('gamingCrop.preview916')}</div>
            <canvas
              ref={previewCanvasRef}
              width={180}
              height={320}
              className="w-[180px] h-[320px] rounded-xl border border-[#2a4173] bg-[#070e20] shadow-lg"
            />
            <p className="text-[10.5px] text-[#93a7cc] text-center leading-relaxed">
              {t('gamingCrop.aspectNote')}
            </p>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[#1e3159] bg-[#0a1329] flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-xs font-semibold text-[#dce6f7] cursor-pointer"
          >
            {t('gamingCrop.cancelBtn')}
          </button>
          {clipCount > 1 && (
            <button
              type="button"
              onClick={() => {
                onApplyAllClips(draft);
                onClose();
              }}
              className="px-3.5 py-2 rounded-lg bg-[#16264d] hover:bg-[#1e3363] border border-[#c7ff55]/60 text-xs font-bold text-[#c7ff55] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <CopyCheck className="w-3.5 h-3.5" />
              {t('gamingCrop.applyAllBtn', { count: clipCount })}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              onApplyCurrent(draft);
              onClose();
            }}
            className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-[#070e20] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            {t('gamingCrop.saveClipBtn')}
          </button>
        </div>
      </div>
    </div>
  );
}
