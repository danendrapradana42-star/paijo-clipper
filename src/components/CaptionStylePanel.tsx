import { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Check, ChevronDown, ChevronUp, Film, X } from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import type {
  CaptionSettings,
  CustomCaptionPreset,
  SubtitlePosition,
  SubtitleStyleId,
} from '../types/clipper';
import {
  CAPTION_PRESETS,
  FONT_CATEGORIES,
  FONT_CATALOG,
  HIGHLIGHT_SWATCHES,
  STYLE_OPTIONS,
  ensureFontLoaded,
  findFontEntry,
  type FontCategory,
} from '../utils/fontCatalog';
import {
  SubtitleAllStylesGallery,
  SubtitlePresetPreviewGrid,
  SubtitleStyleLiveCanvas,
} from './EffectPreviewCards';

interface CaptionStylePanelProps {
  settings: CaptionSettings;
  onChange: (patch: Partial<CaptionSettings>) => void;
  compact?: boolean;
  onFontReady?: () => void;
}

const CUSTOM_CAPTION_PRESETS_KEY = 'paijoclip.caption.customPresets.v1';

function loadCustomPresets(): CustomCaptionPreset[] {
  try {
    const raw = localStorage.getItem(CUSTOM_CAPTION_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function CaptionStylePanel({
  settings,
  onChange,
  compact = false,
  onFontReady,
}: CaptionStylePanelProps) {
  const { t } = useTranslation();
  const [fontCategory, setFontCategory] = useState<FontCategory>('all');
  const [showAllStyleVideos, setShowAllStyleVideos] = useState(false);
  const [showPresetSaver, setShowPresetSaver] = useState(false);
  const [customPresets, setCustomPresets] = useState<CustomCaptionPreset[]>(() => loadCustomPresets());
  const [newPresetName, setNewPresetName] = useState('');
  const onFontReadyRef = useRef(onFontReady);
  onFontReadyRef.current = onFontReady;

  const saveCustomPreset = () => {
    const clean = newPresetName.trim().slice(0, 32);
    if (!clean) return;
    const entry: CustomCaptionPreset = {
      id: `preset-${Date.now()}`,
      name: clean,
      settings: { ...settings },
      createdAt: Date.now(),
    };
    const next = [entry, ...customPresets.filter((p) => p.name.toLowerCase() !== clean.toLowerCase())].slice(0, 12);
    setCustomPresets(next);
    setNewPresetName('');
    try {
      localStorage.setItem(CUSTOM_CAPTION_PRESETS_KEY, JSON.stringify(next));
    } catch {}
  };

  const deleteCustomPreset = (id: string) => {
    const next = customPresets.filter((p) => p.id !== id);
    setCustomPresets(next);
    try {
      localStorage.setItem(CUSTOM_CAPTION_PRESETS_KEY, JSON.stringify(next));
    } catch {}
  };

  useEffect(() => {
    let active = true;
    ensureFontLoaded(
      settings.fontFamily,
      Boolean(settings.italic),
      settings.fontWeight || '800'
    ).then(() => {
      if (active) onFontReadyRef.current?.();
    });
    return () => {
      active = false;
    };
  }, [settings.fontFamily, settings.italic, settings.fontWeight]);

  const filteredFonts =
    fontCategory === 'all'
      ? FONT_CATALOG
      : FONT_CATALOG.filter((f) => f.category === fontCategory);

  const activeFont = findFontEntry(settings.fontFamily);
  const dropdownFonts =
    activeFont && !filteredFonts.some((f) => f.value === activeFont.value)
      ? [activeFont, ...filteredFonts]
      : filteredFonts;

  const swatchTitle = (color: string) => {
    switch (color.toLowerCase()) {
      case '#c7ff55':
        return t('swatch.lime');
      case '#ffe45c':
        return t('swatch.gold');
      case '#38bdf8':
        return t('swatch.cyan');
      case '#ff6ad5':
        return t('swatch.pink');
      case '#ff5436':
        return t('swatch.coral');
      case '#ffffff':
        return t('swatch.white');
      default:
        return color;
    }
  };

  const activeStyleMeta =
    STYLE_OPTIONS.find((s) => s.value === settings.style) || STYLE_OPTIONS[0];

  return (
    <div className={compact ? 'space-y-3.5 pt-2 border-t border-[#1e3159]' : 'space-y-5'}>
      {/* Quick Presets with Animated Video Previews */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-[#b8c7e3] font-medium">
            {t('style.presetsTitle')}
          </span>
          <span className="text-[11px] text-[#8ca3cf]">
            {t('style.catalogCount', { fonts: FONT_CATALOG.length, styles: STYLE_OPTIONS.length })}
          </span>
        </div>
        <SubtitlePresetPreviewGrid
          presets={CAPTION_PRESETS}
          settings={settings}
          onSelect={(patch) => onChange(patch)}
        />

        {/* Custom User Presets */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {customPresets.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {customPresets.map((preset) => (
                <div
                  key={preset.id}
                  className="inline-flex items-center rounded-md border border-[#2a4173] bg-[#101d3d] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => onChange(preset.settings)}
                    className="px-2 py-1 text-[11px] font-semibold text-[#dce6f7] hover:bg-[#16264d] cursor-pointer"
                    title={t('style.presetApplyTitle', { name: preset.name })}
                  >
                    {preset.name}
                  </button>
                  <button
                    type="button"
                    aria-label={t('style.presetDeleteAria', { name: preset.name })}
                    onClick={() => deleteCustomPreset(preset.id)}
                    className="px-1.5 py-1 text-[#93a7cc] hover:text-red-300 hover:bg-[#16264d] border-l border-[#1e3159] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <span className="text-[11px] text-[#8ca3cf]">{t('style.noCustomPresets')}</span>
          )}
          <button
            type="button"
            onClick={() => setShowPresetSaver((v) => !v)}
            className="text-[11px] font-semibold text-[#c7ff55] hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>{showPresetSaver ? t('style.closeBtn') : t('style.saveCustomPreset')}</span>
          </button>
        </div>

        {showPresetSaver && (
          <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-2.5 flex flex-wrap items-center gap-2">
            <input
              type="text"
              maxLength={32}
              value={newPresetName}
              onChange={(e) => setNewPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  saveCustomPreset();
                }
              }}
              placeholder={t('style.customPresetPlaceholder')}
              className="flex-1 min-w-[160px] bg-[#070e20] text-[#f1f5fc] border border-[#2a4173] rounded-md px-2.5 py-1 text-xs focus:border-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff8224]"
            />
            <button
              type="button"
              disabled={!newPresetName.trim()}
              onClick={() => {
                saveCustomPreset();
                setShowPresetSaver(false);
              }}
              className="px-2.5 py-1 rounded-md bg-[#ff6b00] hover:bg-[#ff8224] disabled:opacity-45 text-[11px] font-bold text-[#070e20] inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed shrink-0"
            >
              {t('style.saveBtn')}
            </button>
          </div>
        )}
      </div>

      {/* Category Tabs for Font Library */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs text-[#b8c7e3] font-medium">
            {t('style.fontLibrary', { count: dropdownFonts.length })}
          </label>
          <div className="flex flex-wrap gap-1">
            {FONT_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setFontCategory(cat.id);
                  const firstInCat =
                    cat.id === 'all'
                      ? null
                      : FONT_CATALOG.find((f) => f.category === cat.id);
                  if (firstInCat) {
                    ensureFontLoaded(firstInCat.value, Boolean(settings.italic), settings.fontWeight);
                  }
                }}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors ${
                  fontCategory === cat.id
                    ? 'bg-[#ff6b00] text-[#070e20]'
                    : 'bg-[#0c1733] text-[#93a7cc] hover:text-white border border-[#1e3159]'
                }`}
              >
                {cat.id === 'all'
                  ? t('fontCat.all', { count: FONT_CATALOG.length })
                  : t(`fontCat.${cat.id}`)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <select
              aria-label={t('style.fontLibrary', { count: dropdownFonts.length })}
              value={settings.fontFamily}
              onChange={(e) => onChange({ fontFamily: e.target.value })}
              className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-2 text-xs"
            >
              {dropdownFonts.map((opt) => (
                <option key={opt.id} value={opt.value}>
                  {t(`fontTag.${opt.id}` as TranslationKey)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label={t('studio.tabStyle')}
              value={settings.style}
              onChange={(e) => onChange({ style: e.target.value as SubtitleStyleId })}
              className="flex-1 min-w-0 bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-2 text-xs"
            >
              {STYLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {t(`capStyle.${opt.value}.label`)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowAllStyleVideos((prev) => !prev)}
              className={`px-2.5 py-2 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 whitespace-nowrap cursor-pointer transition-colors ${
                showAllStyleVideos
                  ? 'bg-[#16264d] border-[#c7ff55] text-[#c7ff55]'
                  : 'bg-[#0c1733] hover:bg-[#16264d] border-[#2a4173] text-[#e4ecfa]'
              }`}
              title={t('style.previewAllTitle')}
            >
              <Film className="w-3.5 h-3.5 text-[#ff8224]" />
              <span>{t('style.previewBtn', { count: STYLE_OPTIONS.length })}</span>
              {showAllStyleVideos ? (
                <ChevronUp className="w-3 h-3" />
              ) : (
                <ChevronDown className="w-3 h-3" />
              )}
            </button>
          </div>
        </div>

        <SubtitleStyleLiveCanvas
          settings={settings}
          sampleLabel={`${t(`capStyle.${activeStyleMeta.value}.label`)} · ${t(`capStyle.${activeStyleMeta.value}.desc`)}`}
        />

        {showAllStyleVideos && (
          <div className="pt-1 space-y-1.5">
            <div className="text-[11px] text-[#93a7cc]">
              {t('style.galleryInstruction')}
            </div>
            <SubtitleAllStylesGallery
              settings={settings}
              onSelectStyle={(style) => onChange({ style })}
            />
          </div>
        )}
      </div>

      {/* Size, Position, Weight */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs text-[#b8c7e3] font-medium mb-1.5">{t('style.fontSize')}</label>
          <select
            value={settings.fontSize}
            onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
            className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-2 text-xs"
          >
            <option value={36}>{t('style.sizeSmall')}</option>
            <option value={43}>{t('style.sizeMedium')}</option>
            <option value={52}>{t('style.sizeLarge')}</option>
            <option value={60}>{t('style.sizeXLarge')}</option>
          </select>
        </div>

        <div>
          <label className="block text-xs text-[#b8c7e3] font-medium mb-1.5">{t('style.verticalPos')}</label>
          <select
            value={settings.position}
            onChange={(e) => onChange({ position: e.target.value as SubtitlePosition })}
            className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-2 text-xs"
          >
            <option value="bottom">{t('style.posBottom')}</option>
            <option value="lower">{t('style.posLower')}</option>
            <option value="center">{t('style.posCenter')}</option>
            <option value="top">{t('style.posTop')}</option>
          </select>
        </div>

        <div>
          <label className="block text-xs text-[#b8c7e3] font-medium mb-1.5">{t('style.fontWeight')}</label>
          <select
            disabled={Boolean(activeFont?.singleDisplayWeight)}
            value={settings.fontWeight || '800'}
            onChange={(e) => onChange({ fontWeight: e.target.value as '700' | '800' | '900' })}
            className="w-full bg-[#0c1733] text-[#f1f5fc] border border-[#2a4173] rounded-lg px-3 py-2 text-xs disabled:opacity-45"
          >
            <option value="700">{t('style.weightBold')}</option>
            <option value="800">{t('style.weightExtraBold')}</option>
            <option value="900">{t('style.weightBlack')}</option>
          </select>
        </div>
      </div>

      {/* Swatches & Toggles */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[#1e3159]">
        <div className="space-y-2">
          <span className="block text-xs text-[#b8c7e3] font-medium">{t('style.highlightColor')}</span>
          <div className="flex items-center gap-2 flex-wrap">
            {HIGHLIGHT_SWATCHES.map((sw) => {
              const active = settings.highlightColor === sw.color;
              return (
                <button
                  key={sw.color}
                  type="button"
                  title={swatchTitle(sw.color)}
                  onClick={() => onChange({ highlightColor: sw.color })}
                  className={`w-7 h-7 rounded-lg border-2 transition-transform cursor-pointer flex items-center justify-center ${
                    active ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: sw.color }}
                >
                  {active && <Check className="w-3.5 h-3.5 text-black" />}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#e4ecfa] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(settings.italic)}
              disabled={Boolean(activeFont?.singleDisplayWeight)}
              onChange={(e) => onChange({ italic: e.target.checked })}
            />
            <span className={activeFont?.singleDisplayWeight ? 'opacity-50' : 'italic'}>
              {t('style.italic')}
            </span>
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#e4ecfa] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={settings.caps}
              onChange={(e) => onChange({ caps: e.target.checked })}
            />
            <span>{t('style.uppercase')}</span>
          </label>
          <label
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#e4ecfa] cursor-pointer select-none"
            title={t('style.dualSpeakerTip')}
          >
            <input
              type="checkbox"
              checked={Boolean(settings.dualSpeakerColors)}
              onChange={(e) =>
                onChange({
                  dualSpeakerColors: e.target.checked,
                  speaker2HighlightColor: settings.speaker2HighlightColor || '#ff8224',
                })
              }
            />
            <span>{t('style.dualSpeakerLabel')}</span>
          </label>
        </div>
      </div>

      {settings.dualSpeakerColors && (
        <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg px-3 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <span className="text-xs font-semibold text-[#f1f5fc]">{t('style.speaker2Title')}</span>
            <p className="text-[11px] text-[#93a7cc]">
              {t('style.speaker2Desc')}
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {HIGHLIGHT_SWATCHES.map((sw) => {
              const active2 = (settings.speaker2HighlightColor || '#ff8224') === sw.color;
              return (
                <button
                  key={`sp2-${sw.color}`}
                  type="button"
                  title={t('style.speaker2ColorTitle', { color: swatchTitle(sw.color) })}
                  onClick={() => onChange({ speaker2HighlightColor: sw.color })}
                  className={`w-6 h-6 rounded-md border-2 transition-transform cursor-pointer flex items-center justify-center ${
                    active2 ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: sw.color }}
                >
                  {active2 && <Check className="w-3 h-3 text-black" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
