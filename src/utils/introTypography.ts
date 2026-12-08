import type { HookOverlaySettings, IntroTypographyPresetId } from '../types/clipper';

export interface IntroTypographyPresetMeta {
  id: IntroTypographyPresetId;
  labelKey: string;
  descKey: string;
  sampleText: string;
  defaultFontFamily: string;
  defaultAccentColor: string;
  defaultCaps: boolean;
}

export const INTRO_TYPOGRAPHY_PRESETS: IntroTypographyPresetMeta[] = [
  {
    id: 'bold_card',
    labelKey: 'introTypo.style.bold_card.label',
    descKey: 'introTypo.style.bold_card.desc',
    sampleText: 'HOOK KARTU',
    defaultFontFamily: '"Montserrat", "Plus Jakarta Sans", sans-serif',
    defaultAccentColor: '#ff6b00',
    defaultCaps: false,
  },
  {
    id: 'banner',
    labelKey: 'introTypo.style.banner.label',
    descKey: 'introTypo.style.banner.desc',
    sampleText: 'GLASS BANNER',
    defaultFontFamily: '"Plus Jakarta Sans", sans-serif',
    defaultAccentColor: '#38bdf8',
    defaultCaps: false,
  },
  {
    id: 'kinetic_impact',
    labelKey: 'introTypo.style.kinetic_impact.label',
    descKey: 'introTypo.style.kinetic_impact.desc',
    sampleText: 'VIRAL IMPACT',
    defaultFontFamily: '"Anton", Impact, sans-serif',
    defaultAccentColor: '#c7ff55',
    defaultCaps: true,
  },
  {
    id: 'marker_highlight',
    labelKey: 'introTypo.style.marker_highlight.label',
    descKey: 'introTypo.style.marker_highlight.desc',
    sampleText: 'STABILO INK',
    defaultFontFamily: '"Rubik", "Plus Jakarta Sans", sans-serif',
    defaultAccentColor: '#ffe45c',
    defaultCaps: true,
  },
  {
    id: 'neon_glow',
    labelKey: 'introTypo.style.neon_glow.label',
    descKey: 'introTypo.style.neon_glow.desc',
    sampleText: 'NEON GLOW',
    defaultFontFamily: '"Outfit", "Plus Jakarta Sans", sans-serif',
    defaultAccentColor: '#38bdf8',
    defaultCaps: true,
  },
  {
    id: 'editorial_serif',
    labelKey: 'introTypo.style.editorial_serif.label',
    descKey: 'introTypo.style.editorial_serif.desc',
    sampleText: 'Editorial',
    defaultFontFamily: '"Playfair Display", Georgia, serif',
    defaultAccentColor: '#ffe45c',
    defaultCaps: false,
  },
  {
    id: 'comic_pop',
    labelKey: 'introTypo.style.comic_pop.label',
    descKey: 'introTypo.style.comic_pop.desc',
    sampleText: 'COMIC POP!',
    defaultFontFamily: '"Bangers", cursive',
    defaultAccentColor: '#ff6b00',
    defaultCaps: true,
  },
  {
    id: 'gradient_flare',
    labelKey: 'introTypo.style.gradient_flare.label',
    descKey: 'introTypo.style.gradient_flare.desc',
    sampleText: 'GRADIENT',
    defaultFontFamily: '"Syne", "Plus Jakarta Sans", sans-serif',
    defaultAccentColor: '#ff6ad5',
    defaultCaps: true,
  },
];

export const INTRO_ACCENT_SWATCHES = [
  { color: '#ff6b00', key: 'orange' },
  { color: '#c7ff55', key: 'lime' },
  { color: '#ffe45c', key: 'gold' },
  { color: '#38bdf8', key: 'cyan' },
  { color: '#ff6ad5', key: 'pink' },
  { color: '#ff5436', key: 'coral' },
  { color: '#ffffff', key: 'white' },
] as const;

export function getIntroTypographyPresetMeta(
  style?: HookOverlaySettings['style']
): IntroTypographyPresetMeta {
  return (
    INTRO_TYPOGRAPHY_PRESETS.find((item) => item.id === style) ||
    INTRO_TYPOGRAPHY_PRESETS[0]
  );
}

export function resolveEffectiveHookOverlay(
  settings?: HookOverlaySettings
): Required<HookOverlaySettings> {
  const preset = getIntroTypographyPresetMeta(settings?.style);
  const rawStart = Number(settings?.startSec);
  const startSec = Number.isFinite(rawStart) ? Math.max(0, Math.round(rawStart * 100) / 100) : 0;
  const rawDur = Number(settings?.durationSec);
  const durationSec = Number.isFinite(rawDur) && rawDur > 0
    ? Math.max(0.5, Math.min(60, Math.round(rawDur * 100) / 100))
    : 3;
  return {
    enabled: Boolean(settings?.enabled),
    startSec,
    durationSec,
    customTitle: typeof settings?.customTitle === 'string' ? settings.customTitle : '',
    style: preset.id,
    fontFamily: settings?.fontFamily || preset.defaultFontFamily,
    accentColor: settings?.accentColor || preset.defaultAccentColor,
    position: settings?.position || 'upper_third',
    scalePct: Math.max(70, Math.min(140, Number(settings?.scalePct) || 100)),
    caps: settings?.caps !== undefined ? Boolean(settings.caps) : preset.defaultCaps,
  };
}
