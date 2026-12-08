import { useEffect, useRef } from 'react';
import { Check, Play, RefreshCw, RotateCcw, Type } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type {
  HookOverlaySettings,
  IntroTypographyPosition,
  IntroTypographyPresetId,
} from '../types/clipper';
import { ensureFontLoaded, FONT_CATALOG } from '../utils/fontCatalog';
import {
  INTRO_ACCENT_SWATCHES,
  INTRO_TYPOGRAPHY_PRESETS,
  resolveEffectiveHookOverlay,
} from '../utils/introTypography';

import { formatClock } from '../utils/subtitles';

interface IntroTypographyPanelProps {
  settings: HookOverlaySettings;
  onChange: (patch: Partial<HookOverlaySettings>) => void;
  titleValue: string;
  onChangeTitle: (nextTitle: string) => void;
  titleDisabled?: boolean;
  titleLabel?: string;
  titlePlaceholder?: string;
  onRewriteAiTitle?: () => void;
  rewritingTitle?: boolean;
  defaultTitleFallback?: string;
  maxDurationSec?: number;
  onFontReady?: () => void;
  onPreviewAtStart?: () => void;
  compact?: boolean;
}

function renderPresetMiniPreview(
  id: IntroTypographyPresetId,
  sampleText: string,
  accent: string,
  fontFamily: string
) {
  if (id === 'bold_card') {
    return (
      <span
        className="inline-block px-2 py-0.5 rounded bg-[#070e20] text-white text-[11px] font-extrabold leading-tight truncate max-w-full"
        style={{ border: `1.5px solid ${accent}`, fontFamily }}
      >
        {sampleText}
      </span>
    );
  }
  if (id === 'banner') {
    return (
      <span
        className="inline-block px-2 py-0.5 rounded bg-[#0a0e18]/90 text-white text-[11px] font-bold leading-tight truncate max-w-full"
        style={{
          borderTop: `1.5px solid ${accent}`,
          borderBottom: `1.5px solid ${accent}`,
          fontFamily,
        }}
      >
        {sampleText}
      </span>
    );
  }
  if (id === 'kinetic_impact') {
    return (
      <span className="inline-flex flex-col items-center max-w-full">
        <span
          className="text-[12px] font-black tracking-wide leading-none text-white truncate max-w-full"
          style={{
            fontFamily,
            textShadow: '0 1.5px 0 #050811, 0 2px 6px rgba(0,0,0,0.8)',
          }}
        >
          {sampleText}
        </span>
        <span className="mt-1 h-[2.5px] w-10 rounded-full" style={{ backgroundColor: accent }} />
      </span>
    );
  }
  if (id === 'marker_highlight') {
    return (
      <span
        className="inline-block px-2 py-0.5 rounded text-[11px] font-extrabold text-[#070e20] leading-tight -rotate-1 truncate max-w-full"
        style={{ backgroundColor: accent, fontFamily }}
      >
        {sampleText}
      </span>
    );
  }
  if (id === 'neon_glow') {
    return (
      <span
        className="text-[12px] font-extrabold tracking-wide text-white leading-tight truncate max-w-full"
        style={{
          fontFamily,
          textShadow: `0 0 8px ${accent}, 0 0 16px ${accent}`,
        }}
      >
        {sampleText}
      </span>
    );
  }
  if (id === 'editorial_serif') {
    return (
      <span
        className="inline-block px-2 py-0.5 text-[12px] font-bold text-[#f8fafc] leading-tight truncate max-w-full"
        style={{
          fontFamily,
          borderTop: `1px solid ${accent}`,
          borderBottom: `1px solid ${accent}`,
        }}
      >
        {sampleText}
      </span>
    );
  }
  if (id === 'comic_pop') {
    return (
      <span
        className="inline-block text-[12px] font-black text-white leading-tight -rotate-2 truncate max-w-full"
        style={{
          fontFamily,
          textShadow: `2px 2px 0 ${accent}, -1px -1px 0 #050811, 1px -1px 0 #050811, -1px 1px 0 #050811`,
        }}
      >
        {sampleText}
      </span>
    );
  }
  return (
    <span
      className="text-[12px] font-black tracking-wide leading-tight bg-clip-text text-transparent truncate max-w-full"
      style={{
        fontFamily,
        backgroundImage: `linear-gradient(110deg, #ffffff 10%, ${accent} 55%, #ffffff 95%)`,
      }}
    >
      {sampleText}
    </span>
  );
}

export function IntroTypographyPanel({
  settings,
  onChange,
  titleValue,
  onChangeTitle,
  titleDisabled = false,
  titleLabel,
  titlePlaceholder,
  onRewriteAiTitle,
  rewritingTitle = false,
  defaultTitleFallback,
  maxDurationSec = 60,
  onFontReady,
  onPreviewAtStart,
  compact = false,
}: IntroTypographyPanelProps) {
  const { t } = useTranslation();
  const cfg = resolveEffectiveHookOverlay(settings);
  const safeMaxEnd = Math.max(1, Math.round(maxDurationSec * 10) / 10);
  const clampedStart = Math.max(0, Math.min(Math.max(0, safeMaxEnd - 0.5), cfg.startSec));
  const clampedEnd = Math.min(safeMaxEnd, Math.max(clampedStart + 0.5, clampedStart + cfg.durationSec));
  const effectiveDur = Math.round((clampedEnd - clampedStart) * 10) / 10;
  const onFontReadyRef = useRef(onFontReady);
  onFontReadyRef.current = onFontReady;

  useEffect(() => {
    let active = true;
    ensureFontLoaded(cfg.fontFamily, false, '800').then(() => {
      if (active) onFontReadyRef.current?.();
    });
    return () => {
      active = false;
    };
  }, [cfg.fontFamily]);

  const swatchTitle = (key: string, fallback: string) => {
    if (key === 'orange') return t('introTypo.swatchOrange');
    const mapped = t(`swatch.${key}` as TranslationKey);
    return mapped || fallback;
  };

  return (
    <div className={`bg-[#070c17] border border-[#1e3159] rounded-xl space-y-3 ${compact ? 'p-2.5' : 'p-3'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Type className="w-3.5 h-3.5 text-[#ff6b00] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">
              {t('studio.hookOverlayTitle')}
            </div>
            {!compact && (
              <p className="text-[10.5px] text-[#8ca3cf] leading-snug mt-0.5">
                {t('studio.hookOverlayDesc')}
              </p>
            )}
          </div>
        </div>
        {onPreviewAtStart && cfg.enabled && (
          <button
            type="button"
            onClick={onPreviewAtStart}
            className="px-2 py-0.5 rounded bg-[#16264d] hover:bg-[#1e3363] border border-[#2a4173] text-[10px] font-semibold text-[#c7ff55] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-2.5 h-2.5 fill-current" />
            <span>{t('introTypo.previewWindowBtn', { time: formatClock(clampedStart) })}</span>
          </button>
        )}
      </div>

      {/* Explicit Use / Do Not Use segmented toggle */}
      <div
        role="group"
        aria-label={t('studio.hookOverlayTitle')}
        className="grid grid-cols-2 gap-1 p-0.5 bg-[#0a1329] border border-[#1e3159] rounded-lg"
      >
        <button
          type="button"
          onClick={() => onChange({ enabled: false })}
          className={`py-1.5 px-2 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap truncate ${
            !cfg.enabled
              ? 'bg-[#16264d] text-white border border-[#2a4173]'
              : 'text-[#8ca3cf] hover:text-white border border-transparent'
          }`}
        >
          {t('introTypo.modeOff')}
        </button>
        <button
          type="button"
          onClick={() => onChange({ enabled: true })}
          className={`py-1.5 px-2 rounded-md text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap truncate ${
            cfg.enabled
              ? 'bg-[#ff6b00] text-[#070e20]'
              : 'text-[#8ca3cf] hover:text-white'
          }`}
        >
          {t('introTypo.modeOn')}
        </button>
      </div>

      {!cfg.enabled ? (
        <p className="text-[11px] text-[#8ca3cf] leading-relaxed">
          {t('introTypo.offHint')}
        </p>
      ) : (
        <div className="space-y-3">
          {/* Title text input */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-medium text-[#b8c7e3]">
                {titleLabel || t('introTypo.titleInputLabel')}
              </label>
              {defaultTitleFallback &&
                titleValue.trim() !== defaultTitleFallback.trim() && (
                  <button
                    type="button"
                    onClick={() => onChangeTitle(defaultTitleFallback)}
                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#c7ff55] hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>{t('introTypo.useProjectTitle')}</span>
                  </button>
                )}
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                disabled={titleDisabled}
                value={titleValue}
                onChange={(e) => onChangeTitle(e.target.value)}
                placeholder={titlePlaceholder || t('studio.hookInputPh')}
                className="flex-1 min-w-0 bg-[#0a1329] text-white border border-[#2a4173] rounded-lg px-2.5 py-1.5 text-xs focus:border-[#ff6b00] focus-visible:outline-none"
              />
              {onRewriteAiTitle && (
                <button
                  type="button"
                  disabled={titleDisabled || rewritingTitle}
                  onClick={onRewriteAiTitle}
                  title={t('studio.hookAiBtn')}
                  className="px-2.5 py-1.5 rounded-lg bg-[#16264d] border border-[#2a4173] text-[11px] font-semibold text-[#c7ff55] cursor-pointer disabled:opacity-45 shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${rewritingTitle ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>
          </div>

          {/* 8 Typography Presets Grid */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[#b8c7e3]">
                {t('introTypo.stylesHeading')}
              </span>
              <span className="text-[10.5px] text-[#8ca3cf] tabular-nums">
                {INTRO_TYPOGRAPHY_PRESETS.length} {t('introTypo.stylesUnit')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {INTRO_TYPOGRAPHY_PRESETS.map((preset) => {
                const isActive = cfg.style === preset.id;
                const previewAccent = isActive ? cfg.accentColor : preset.defaultAccentColor;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      void ensureFontLoaded(preset.defaultFontFamily, false, '800').then(() => {
                        onFontReadyRef.current?.();
                      });
                      onChange({
                        enabled: true,
                        style: preset.id,
                        fontFamily: preset.defaultFontFamily,
                        accentColor: preset.defaultAccentColor,
                        caps: preset.defaultCaps,
                      });
                    }}
                    className={`rounded-lg border px-2 py-2 text-left transition-colors cursor-pointer flex flex-col gap-1.5 ${
                      isActive
                        ? 'bg-[#16264d] border-[#ff6b00]'
                        : 'bg-[#0a1329] border-[#1e3159] hover:border-[#2a4173]'
                    }`}
                  >
                    <div className="h-7 w-full rounded bg-[#050914] border border-[#1a2b52]/70 px-1.5 flex items-center justify-center overflow-hidden">
                      {renderPresetMiniPreview(
                        preset.id,
                        preset.sampleText,
                        previewAccent,
                        preset.defaultFontFamily
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-white truncate">
                        {t(preset.labelKey as TranslationKey)}
                      </div>
                      <div className="text-[10px] text-[#8ca3cf] truncate">
                        {t(preset.descKey as TranslationKey)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Display Timing Window (Start + End + Quick Presets) */}
          <div className="bg-[#0a1329] border border-[#1e3159] rounded-lg p-2 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold text-[#b8c7e3]">
                {t('introTypo.timingLabel')}
              </span>
              <span className="text-[10px] font-mono tabular-nums text-[#c7ff55] font-bold">
                {formatClock(clampedStart)}–{formatClock(clampedEnd)} ({effectiveDur.toFixed(1)}s)
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-0.5">
                <label className="block text-[10px] text-[#8ca3cf]">
                  {t('introTypo.startSecLabel')}
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={0}
                  max={Math.max(0, Math.round((safeMaxEnd - 0.5) * 10) / 10)}
                  value={clampedStart}
                  onChange={(e) => {
                    const nextStart = Math.max(
                      0,
                      Math.min(Math.max(0, safeMaxEnd - 0.5), Number(e.target.value) || 0)
                    );
                    const nextDur = Math.max(0.5, Math.min(safeMaxEnd - nextStart, effectiveDur));
                    onChange({
                      startSec: Math.round(nextStart * 10) / 10,
                      durationSec: Math.round(nextDur * 10) / 10,
                    });
                  }}
                  className="w-full bg-[#070c17] text-white border border-[#2a4173] rounded px-2 py-1 text-[11px] font-mono tabular-nums focus:border-[#ff6b00] focus-visible:outline-none"
                />
              </div>
              <div className="space-y-0.5">
                <label className="block text-[10px] text-[#8ca3cf]">
                  {t('introTypo.endSecLabel')}
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={Math.round((clampedStart + 0.5) * 10) / 10}
                  max={safeMaxEnd}
                  value={Math.round(clampedEnd * 10) / 10}
                  onChange={(e) => {
                    const rawEnd = Number(e.target.value);
                    const nextEnd = Math.min(
                      safeMaxEnd,
                      Math.max(clampedStart + 0.5, Number.isFinite(rawEnd) ? rawEnd : clampedStart + 3)
                    );
                    onChange({
                      durationSec: Math.round((nextEnd - clampedStart) * 10) / 10,
                    });
                  }}
                  className="w-full bg-[#070c17] text-white border border-[#2a4173] rounded px-2 py-1 text-[11px] font-mono tabular-nums focus:border-[#ff6b00] focus-visible:outline-none"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {[
                { s: 0, d: 3, label: '0–3s' },
                { s: 0, d: 5, label: '0–5s' },
                { s: 2, d: 4, label: '2–6s' },
              ].map((win) => {
                const winEnd = Math.min(safeMaxEnd, win.s + win.d);
                const winStart = Math.min(win.s, Math.max(0, winEnd - 0.5));
                const active =
                  Math.abs(clampedStart - winStart) < 0.25 &&
                  Math.abs(clampedEnd - winEnd) < 0.25;
                return (
                  <button
                    key={win.label}
                    type="button"
                    onClick={() =>
                      onChange({
                        startSec: winStart,
                        durationSec: Math.max(0.5, Math.round((winEnd - winStart) * 10) / 10),
                      })
                    }
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold cursor-pointer border transition-colors ${
                      active
                        ? 'bg-[#ff6b00] text-[#070e20] border-[#ff6b00]'
                        : 'bg-[#070c17] text-[#93a7cc] hover:text-white border-[#1e3159]'
                    }`}
                  >
                    {win.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Font Family */}
          <div className="space-y-1">
            <label className="block text-[10.5px] font-medium text-[#b8c7e3]">
              {t('introTypo.fontLabel')}
            </label>
            <select
              value={cfg.fontFamily}
              onChange={(e) => {
                const nextFont = e.target.value;
                void ensureFontLoaded(nextFont, false, '800').then(() => {
                  onFontReadyRef.current?.();
                });
                onChange({ fontFamily: nextFont });
              }}
              className="w-full bg-[#0a1329] text-white border border-[#2a4173] rounded-lg px-2 py-1.5 text-[11px]"
            >
              {FONT_CATALOG.map((opt) => (
                <option key={opt.id} value={opt.value}>
                  {t(`fontTag.${opt.id}` as TranslationKey)}
                </option>
              ))}
            </select>
          </div>

          {/* Vertical Position */}
          <div className="space-y-1">
            <span className="block text-[10.5px] font-medium text-[#b8c7e3]">
              {t('introTypo.positionLabel')}
            </span>
            <div className="grid grid-cols-3 gap-1 p-0.5 bg-[#0a1329] border border-[#1e3159] rounded-lg">
              {(
                [
                  { id: 'top', label: t('introTypo.posTop') },
                  { id: 'upper_third', label: t('introTypo.posUpper') },
                  { id: 'center', label: t('introTypo.posCenter') },
                ] as Array<{ id: IntroTypographyPosition; label: string }>
              ).map((pos) => (
                <button
                  key={pos.id}
                  type="button"
                  onClick={() => onChange({ position: pos.id })}
                  className={`py-1 px-1.5 rounded-md text-[10.5px] font-semibold truncate cursor-pointer ${
                    cfg.position === pos.id
                      ? 'bg-white text-[#070e20]'
                      : 'text-[#93a7cc] hover:text-white'
                  }`}
                >
                  {pos.label}
                </button>
              ))}
            </div>
          </div>

          {/* Scale % & ALL CAPS */}
          <div className="grid grid-cols-[1fr_auto] items-center gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-[#b8c7e3]">{t('introTypo.sizeLabel')}</span>
                <span className="font-mono tabular-nums text-white">{cfg.scalePct}%</span>
              </div>
              <input
                type="range"
                min={75}
                max={135}
                step={5}
                value={cfg.scalePct}
                onChange={(e) => onChange({ scalePct: Number(e.target.value) })}
                className="w-full cursor-pointer"
              />
            </div>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#dce6f7] cursor-pointer pt-3 select-none">
              <input
                type="checkbox"
                checked={cfg.caps}
                onChange={(e) => onChange({ caps: e.target.checked })}
              />
              <span>{t('style.uppercase')}</span>
            </label>
          </div>

          {/* Accent Color Swatches */}
          <div className="space-y-1.5 pt-1 border-t border-[#1e3159]">
            <span className="block text-[10.5px] font-medium text-[#b8c7e3]">
              {t('introTypo.accentLabel')}
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {INTRO_ACCENT_SWATCHES.map((sw) => {
                const active = cfg.accentColor.toLowerCase() === sw.color.toLowerCase();
                return (
                  <button
                    key={sw.color}
                    type="button"
                    title={swatchTitle(sw.key, sw.color)}
                    onClick={() => onChange({ accentColor: sw.color })}
                    className={`w-6 h-6 rounded-md border-2 transition-transform cursor-pointer flex items-center justify-center ${
                      active ? 'border-white scale-110' : 'border-transparent opacity-85 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: sw.color }}
                  >
                    {active && <Check className="w-3 h-3 text-black" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
