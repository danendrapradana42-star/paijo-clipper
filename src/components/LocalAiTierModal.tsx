import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  MonitorCheck,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useTranslation } from '../i18n/LanguageContext';
import type {
  DesktopHardwareProfile,
  EvaluatedLocalAiTier,
  LocalAiTierId,
  RamCapPercent,
} from '../utils/localAiEngine';

function tierSlug(id: LocalAiTierId): 'instant' | 'compact' | 'optimal' | 'pro' {
  switch (id) {
    case 'tier_instant_builtin':
      return 'instant';
    case 'tier_compact_3b':
      return 'compact';
    case 'tier_pro_14b':
      return 'pro';
    default:
      return 'optimal';
  }
}

interface LocalAiTierModalProps {
  open: boolean;
  onClose: () => void;
  isDesktop: boolean;
  tiers: EvaluatedLocalAiTier[];
  hardware?: DesktopHardwareProfile;
  ramCapPct: RamCapPercent;
  activeTierId: LocalAiTierId;
  activeModel: string;
  onApplyTier: (tier: EvaluatedLocalAiTier, selectedModel: string) => Promise<void> | void;
  onSwitchToCloud?: () => void;
}

type PreviewPresetId = 'laptop_8g' | 'ref_16g_4g' | 'pro_24g_8g';

const PREVIEW_HARDWARE_PRESETS: Record<
  PreviewPresetId,
  {
    label: string;
    totalRamGb: number;
    usedRamGb: number;
    vramGb: number;
    gpuName: string;
    cpuCores: number;
  }
> = {
  laptop_8g: {
    label: 'Laptop 8 GB (Integrated)',
    totalRamGb: 8,
    usedRamGb: 3.6,
    vramGb: 0,
    gpuName: 'Integrated Graphics',
    cpuCores: 8,
  },
  ref_16g_4g: {
    label: 'Reference 16 GB + 4 GB VRAM',
    totalRamGb: 16,
    usedRamGb: 6.2,
    vramGb: 4,
    gpuName: 'Dedicated GPU 4 GB VRAM',
    cpuCores: 12,
  },
  pro_24g_8g: {
    label: 'Workstation 24 GB + 8 GB VRAM',
    totalRamGb: 24,
    usedRamGb: 7.5,
    vramGb: 8,
    gpuName: 'Dedicated GPU 8 GB VRAM',
    cpuCores: 16,
  },
};

const FALLBACK_CATALOG: EvaluatedLocalAiTier[] = [
  {
    id: 'tier_instant_builtin',
    shortTierLabel: 'Instant',
    name: 'Instant · Built-in Desktop AI (Zero Heavy Models)',
    badge: 'Desktop Built-in',
    engineProvider: 'local_builtin',
    recommendedModel: 'paijo-story-builtin',
    exampleModels: ['Paijo Built-in Story AI'],
    minTotalRamGb: 4,
    minFreeRamGb: 0.4,
    recommendedVramGb: 0,
    estimatedRamGb: 0.2,
    estimatedVramGb: 0,
    baseNumCtx: 2048,
    speedRating: 'Very Fast (< 1s)',
    qualityRating: 'Standard Structured',
    ramImpact: 'Ultra low (~0.2 GB RAM), virtually zero impact on other apps.',
    gpuImpact: 'Uses 0 GPU VRAM; full VRAM stays reserved for video preview & export.',
    systemImpact: 'Device stays 100% responsive for browsing, editing, and heavy multitasking.',
    summary: 'Runs 100% offline on CPU immediately, zero tokens & near-zero RAM load.',
    addonProfile: {
      whisperModelFile: 'ggml-tiny.bin',
      whisperModelSizeLabel: '~74 MB',
      whisperBeamSize: 1,
      whisperBestOf: 1,
      whisperRamGb: 0.4,
      whisperDesc: 'Tiny Model (~74 MB, beam 1): ultra-fast offline transcription with minimal RAM.',
      ffmpegX264Preset: 'ultrafast',
      ffmpegNvencPreset: 'p2',
      ffmpegCrf: 22,
      ffmpegVideoBitrate: '4M',
      ffmpegAudioBitrate: '128k',
      ffmpegJpegQuality: 0.84,
      ffmpegProfileLabel: 'x264 Ultrafast / NVENC P2 · CRF 22 · 128k',
      llmAddonModel: 'paijo-story-builtin',
      llmAddonSizeLabel: '0 MB (CPU Built-in)',
      linkMaxQuality: '720',
      linkQualityLabel: '720p RAM Saver',
      addonSummary: 'Whisper Tiny (~74 MB) + Built-in AI (0 MB) + Render Ultrafast CRF 22',
    },
    compatibility: 'optimal',
    compatibilityLabel: 'Optimal · Always Ready',
    reason: 'Runs instantly on CPU without loading RAM or GPU VRAM.',
  },
  {
    id: 'tier_compact_3b',
    shortTierLabel: 'Tiny',
    name: 'Tiny · Compact Model 1.5B–3B Q4',
    badge: 'Tiny · RAM Saver',
    engineProvider: 'local_ollama',
    recommendedModel: 'qwen2.5:3b',
    exampleModels: ['qwen2.5:3b', 'llama3.2:3b', 'gemma3:1b'],
    minTotalRamGb: 8,
    minFreeRamGb: 2.6,
    recommendedVramGb: 2,
    estimatedRamGb: 2.6,
    estimatedVramGb: 2.2,
    baseNumCtx: 2560,
    speedRating: 'Fast (10–25s)',
    qualityRating: 'Good & Compact',
    ramImpact: 'Moderate usage (~2.6 GB RAM) with a 2560-token context window safe for 8 GB laptops.',
    gpuImpact: 'Needs ~2 GB VRAM; without a dedicated GPU, CPU load stays light with auto thread caps.',
    systemImpact: 'Light multitasking stays smooth; ideal alongside browsers or productivity apps.',
    summary: 'Ideal for 8 GB RAM laptops or multitasking while running a local LLM.',
    addonProfile: {
      whisperModelFile: 'ggml-base.bin',
      whisperModelSizeLabel: '~141 MB',
      whisperBeamSize: 2,
      whisperBestOf: 2,
      whisperRamGb: 0.5,
      whisperDesc: 'Base Model (~141 MB, beam 2): better speech accuracy than Tiny without straining 8 GB laptops.',
      ffmpegX264Preset: 'veryfast',
      ffmpegNvencPreset: 'p3',
      ffmpegCrf: 20,
      ffmpegVideoBitrate: '5M',
      ffmpegAudioBitrate: '160k',
      ffmpegJpegQuality: 0.88,
      ffmpegProfileLabel: 'x264 Veryfast / NVENC P3 · CRF 20 · 160k',
      llmAddonModel: 'qwen2.5:3b',
      llmAddonSizeLabel: '~1.9 GB (Standalone)',
      linkMaxQuality: '720',
      linkQualityLabel: '720p Fast & Sharp',
      addonSummary: 'Whisper Base (~141 MB) + Qwen2.5 3B + Render Veryfast CRF 20',
    },
    compatibility: 'optimal',
    compatibilityLabel: 'Optimal · RAM Saver',
    reason: 'Lightweight for 8 GB+ laptops and keeps RAM usage under the 85% ceiling.',
  },
  {
    id: 'tier_optimal_16g_4g',
    shortTierLabel: 'Balanced',
    name: 'Balanced · Optimal Standard (16 GB RAM + 4 GB VRAM)',
    badge: 'Balanced · 16GB/4GB Ref',
    engineProvider: 'local_ollama',
    recommendedModel: 'gemma3:4b',
    exampleModels: ['gemma3:4b', 'qwen2.5:7b-instruct-q4_0', 'llama3.1:8b'],
    minTotalRamGb: 14,
    minFreeRamGb: 4.5,
    recommendedVramGb: 3.5,
    estimatedRamGb: 5.0,
    estimatedVramGb: 3.6,
    baseNumCtx: 3584,
    speedRating: 'Balanced (20–45s)',
    qualityRating: 'High & Natural',
    ramImpact: 'Uses ~5.0 GB RAM with automatic capping so system RAM stays within the 80–100% limit.',
    gpuImpact: 'Partial offload of ~22 layers to 4 GB VRAM while keeping ~500 MB free for OS & canvas.',
    systemImpact: 'Ideal balance: detailed documentary scripts without stuttering or disk swapping.',
    summary:
      'Reference profile for 16 GB RAM & 4 GB VRAM: sharp script quality with safe GPU offload without slowing down your PC.',
    isReferenceProfile: true,
    addonProfile: {
      whisperModelFile: 'ggml-small.bin',
      whisperModelSizeLabel: '~465 MB',
      whisperBeamSize: 4,
      whisperBestOf: 4,
      whisperRamGb: 1.1,
      whisperDesc: 'Small Model (~465 MB, beam 4): high precision for technical terms, brand names, and natural phrasing.',
      ffmpegX264Preset: 'medium',
      ffmpegNvencPreset: 'p4',
      ffmpegCrf: 18,
      ffmpegVideoBitrate: '7M',
      ffmpegAudioBitrate: '192k',
      ffmpegJpegQuality: 0.92,
      ffmpegProfileLabel: 'x264 Medium / NVENC P4 · CRF 18 · 192k',
      llmAddonModel: 'gemma3:4b',
      llmAddonSizeLabel: '~2.5 GB (Standalone)',
      linkMaxQuality: '1080',
      linkQualityLabel: '1080p HD Balanced',
      addonSummary: 'Whisper Small (~465 MB) + Gemma3 4B + Render Medium CRF 18',
    },
    compatibility: 'optimal',
    compatibilityLabel: 'Optimal · Matches 16GB/4GB Spec',
    reason: 'Ideal for 16 GB RAM & 4 GB VRAM hardware within safe resource limits.',
  },
  {
    id: 'tier_pro_14b',
    shortTierLabel: 'Performance',
    name: 'Performance · High Quality 12B–14B',
    badge: 'Performance · Pro',
    engineProvider: 'local_ollama',
    recommendedModel: 'qwen2.5:14b',
    exampleModels: ['qwen2.5:14b', 'gemma3:12b', 'mistral-nemo:12b'],
    minTotalRamGb: 24,
    minFreeRamGb: 9.0,
    recommendedVramGb: 7.5,
    estimatedRamGb: 9.8,
    estimatedVramGb: 7.8,
    baseNumCtx: 4096,
    speedRating: 'Slower (45–120s)',
    qualityRating: 'Maximum & Deep',
    ramImpact: 'Heavy RAM footprint (~9.8 GB). On 16 GB PCs this may push total RAM near the 80–100% cap.',
    gpuImpact: 'Needs >= 8 GB VRAM for speed; on 4 GB GPUs most layers fall back to system RAM/CPU.',
    systemImpact: 'Closing heavy browser tabs is recommended unless using a workstation with >= 24 GB RAM.',
    summary: 'Maximum writing quality for workstations with >= 24 GB RAM and >= 8 GB VRAM.',
    addonProfile: {
      whisperModelFile: 'ggml-medium.bin',
      whisperModelSizeLabel: '~1.43 GB',
      whisperBeamSize: 5,
      whisperBestOf: 5,
      whisperRamGb: 2.6,
      whisperDesc: 'Medium Model (~1.43 GB, beam 5): pro-studio transcription accuracy for long dialogues & multiple accents.',
      ffmpegX264Preset: 'slow',
      ffmpegNvencPreset: 'p6',
      ffmpegCrf: 16,
      ffmpegVideoBitrate: '10M',
      ffmpegAudioBitrate: '256k',
      ffmpegJpegQuality: 0.96,
      ffmpegProfileLabel: 'x264 Slow / NVENC P6 · CRF 16 · 256k',
      llmAddonModel: 'qwen2.5:14b',
      llmAddonSizeLabel: '~9.0 GB (Standalone)',
      linkMaxQuality: '1080',
      linkQualityLabel: '1080p+ Max Bitrate',
      addonSummary: 'Whisper Medium (~1.43 GB) + Qwen2.5 14B + Render Slow CRF 16',
    },
    compatibility: 'heavy',
    compatibilityLabel: 'Too Heavy',
    reason: 'Recommended >= 24 GB RAM & >= 8 GB VRAM to avoid disk swapping.',
  },
];

export function LocalAiTierModal({
  open,
  onClose,
  isDesktop,
  tiers,
  hardware,
  ramCapPct,
  activeTierId,
  activeModel,
  onApplyTier,
  onSwitchToCloud,
}: LocalAiTierModalProps) {
  const { t } = useTranslation();
  const [previewPreset, setPreviewPreset] = useState<PreviewPresetId>('ref_16g_4g');
  const [selectedId, setSelectedId] = useState<LocalAiTierId>(activeTierId);
  const [chosenModel, setChosenModel] = useState<string>(activeModel);
  const [applying, setApplying] = useState(false);

  const effectiveTiers = useMemo<EvaluatedLocalAiTier[]>(() => {
    const source = tiers.length > 0 ? tiers : FALLBACK_CATALOG;
    const sim = PREVIEW_HARDWARE_PRESETS[previewPreset];
    const hwTotal = isDesktop && hardware ? hardware.totalRamGb : sim.totalRamGb;
    const hwUsed = isDesktop && hardware ? hardware.usedRamGb : sim.usedRamGb;
    const hwVram = isDesktop && hardware ? hardware.vramGb : sim.vramGb;
    const maxAllowed = (ramCapPct / 100) * hwTotal;
    const headroom = Math.max(0, Math.round((maxAllowed - hwUsed) * 10) / 10);

    return source.map((tierItem) => {
      const slug = tierSlug(tierItem.id);
      const localizedBase: EvaluatedLocalAiTier = {
        ...tierItem,
        name: t(`tier.${slug}.name`),
        badge: t(`tier.${slug}.badge`),
        speedRating: t(`tier.${slug}.speed`),
        qualityRating: t(`tier.${slug}.quality`),
        ramImpact: t(`tier.${slug}.ramImpact`),
        gpuImpact: t(`tier.${slug}.gpuImpact`),
        systemImpact: t(`tier.${slug}.sysImpact`),
        summary: t(`tier.${slug}.summary`),
        addonProfile: tierItem.addonProfile
          ? {
              ...tierItem.addonProfile,
              whisperDesc: t(`tier.${slug}.whisperDesc`),
              llmAddonSizeLabel:
                slug === 'instant' ? t('tier.instant.llmSize') : t(`tier.${slug}.llmSize`),
              linkQualityLabel: t(`tier.${slug}.linkQuality`),
              addonSummary: t(`tier.${slug}.addonSummary`),
            }
          : undefined,
      };

      if (isDesktop && hardware) {
        let compatLabel = localizedBase.compatibilityLabel;
        let reason = t(`tier.${slug}.reason`);
        if (tierItem.compatibility === 'optimal') {
          compatLabel =
            slug === 'instant'
              ? t('tier.compat.optimalFull')
              : slug === 'compact'
                ? t('tier.compat.optimalCompact')
                : slug === 'pro'
                  ? t('tier.compat.optimalPro')
                  : t('tier.compat.optimalBalanced');
        } else if (tierItem.compatibility === 'limited') {
          compatLabel = hwVram < tierItem.recommendedVramGb ? t('tier.compat.limitedCpu') : t('tier.compat.limitedCap');
          reason = t('tier.sim.balancedLim', { headroom, vram: hwVram });
        } else {
          compatLabel = hwTotal < tierItem.minTotalRamGb ? t('tier.compat.heavyRam') : t('tier.compat.heavyOverCap', { cap: ramCapPct });
          reason =
            slug === 'pro'
              ? t('tier.sim.proHeavy')
              : t('tier.sim.tooHeavyRam', { min: tierItem.minTotalRamGb, sim: hwTotal });
        }
        return {
          ...localizedBase,
          compatibilityLabel: compatLabel,
          reason,
        };
      }

      if (tierItem.id === 'tier_instant_builtin') {
        return {
          ...localizedBase,
          compatibility: 'optimal',
          compatibilityLabel: t('tier.compat.optimalFull'),
          reason: t('tier.sim.instant'),
        };
      }
      if (sim.totalRamGb < tierItem.minTotalRamGb - 0.5) {
        return {
          ...localizedBase,
          compatibility: 'heavy',
          compatibilityLabel: t('tier.compat.heavyRam'),
          reason: t('tier.sim.tooHeavyRam', { min: tierItem.minTotalRamGb, sim: sim.totalRamGb }),
        };
      }
      if (tierItem.id === 'tier_optimal_16g_4g') {
        if (sim.vramGb >= 3.5 && headroom >= 3.0) {
          return {
            ...localizedBase,
            compatibility: 'optimal',
            compatibilityLabel: t('tier.compat.optimalBalanced'),
            reason: t('tier.sim.balancedOk', { vram: sim.vramGb, headroom, cap: ramCapPct }),
          };
        }
        return {
          ...localizedBase,
          compatibility: 'limited',
          compatibilityLabel: t('tier.compat.limitedCap'),
          reason: t('tier.sim.balancedLim', { headroom, vram: sim.vramGb }),
        };
      }
      if (tierItem.id === 'tier_compact_3b') {
        return {
          ...localizedBase,
          compatibility: headroom >= 2.2 ? 'optimal' : 'limited',
          compatibilityLabel: headroom >= 2.2 ? t('tier.compat.optimalCompact') : t('tier.compat.limitedCap'),
          reason: t('tier.sim.compact', { est: tierItem.estimatedRamGb, headroom }),
        };
      }
      if (sim.totalRamGb >= 24 && sim.vramGb >= 7.5 && headroom >= 6.5) {
        return {
          ...localizedBase,
          compatibility: 'optimal',
          compatibilityLabel: t('tier.compat.optimalPro'),
          reason: t('tier.sim.proOk', { ram: sim.totalRamGb, vram: sim.vramGb }),
        };
      }
      return {
        ...localizedBase,
        compatibility: 'heavy',
        compatibilityLabel: t('tier.compat.heavyRam'),
        reason: t('tier.sim.proHeavy'),
      };
    });
  }, [tiers, isDesktop, hardware, previewPreset, ramCapPct, t]);

  useEffect(() => {
    if (!open) return;
    setSelectedId(activeTierId);
    const matched = effectiveTiers.find((t) => t.id === activeTierId);
    setChosenModel(activeModel || matched?.installedMatch || matched?.recommendedModel || '');
  }, [open, activeTierId, activeModel, effectiveTiers]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedTier =
    effectiveTiers.find((t) => t.id === selectedId) || effectiveTiers[0];

  const activeHwSummary = isDesktop && hardware
    ? {
        totalRamGb: hardware.totalRamGb,
        usedRamGb: hardware.usedRamGb,
        vramGb: hardware.vramGb,
        gpuName: hardware.primaryGpuName,
        cpuCores: hardware.cpuCores,
      }
    : PREVIEW_HARDWARE_PRESETS[previewPreset];

  const baseRamPct =
    activeHwSummary.totalRamGb > 0
      ? Math.min(100, Math.round((activeHwSummary.usedRamGb / activeHwSummary.totalRamGb) * 100))
      : 0;
  const modelRamAddedPct =
    activeHwSummary.totalRamGb > 0
      ? Math.min(
          100 - baseRamPct,
          Math.round((selectedTier.estimatedRamGb / activeHwSummary.totalRamGb) * 100)
        )
      : 0;
  const projectedRamGb =
    Math.round((activeHwSummary.usedRamGb + selectedTier.estimatedRamGb) * 10) / 10;
  const projectedRamPct =
    activeHwSummary.totalRamGb > 0
      ? Math.min(100, Math.round((projectedRamGb / activeHwSummary.totalRamGb) * 100))
      : 0;
  const exceedsRamCap =
    selectedTier.id !== 'tier_instant_builtin' && projectedRamPct > ramCapPct;

  const handleConfirm = async () => {
    setApplying(true);
    try {
      await onApplyTier(
        selectedTier,
        chosenModel.trim() || selectedTier.installedMatch || selectedTier.recommendedModel
      );
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="local-ai-tier-modal-title"
        className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-[#0c1733] border border-[#1e3159] rounded-xl text-[#dce6f7] overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-[#1e3159] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="local-ai-tier-modal-title"
              className="text-base font-bold text-white tracking-tight truncate"
            >
              {t('tierModal.title')}
            </h2>
            <p className="text-xs text-[#93a7cc] mt-0.5 truncate">
              {t('tierModal.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('tierModal.close')}
            className="w-9 h-9 rounded-lg border border-[#2a4173] bg-[#070e20] hover:bg-[#16264d] text-[#dce6f7] inline-flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Hardware Context Bar */}
        <div className="px-5 py-3 bg-[#070e20] border-b border-[#1e3159] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-white">
              <MemoryStick className="w-3.5 h-3.5 text-[#c7ff55]" />
              RAM: {activeHwSummary.usedRamGb}/{activeHwSummary.totalRamGb} GB
            </span>
            <span className="text-[#4a6294]" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 text-white">
              <MonitorCheck className="w-3.5 h-3.5 text-[#c7ff55]" />
              GPU: {activeHwSummary.vramGb > 0 ? `${activeHwSummary.vramGb} GB VRAM` : t('tierModal.integrated')}
            </span>
            <span className="text-[#4a6294]" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 text-white">
              <Cpu className="w-3.5 h-3.5 text-[#c7ff55]" />
              {t('tierModal.cpuCoreUnit', { count: activeHwSummary.cpuCores })}
            </span>
            <span className="text-[#4a6294]" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 text-[#ff6b00]">
              <Gauge className="w-3.5 h-3.5" />
              {t('tierModal.ramCeiling', { cap: ramCapPct })}
            </span>
          </div>

          {!isDesktop && (
            <div className="flex items-center gap-1 bg-[#101d3d] p-1 rounded-lg border border-[#1e3159]">
              {(Object.keys(PREVIEW_HARDWARE_PRESETS) as PreviewPresetId[]).map((presetKey) => {
                const active = previewPreset === presetKey;
                return (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => setPreviewPreset(presetKey)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#ff6b00] text-[#070e20]'
                        : 'text-[#93a7cc] hover:text-white'
                    }`}
                  >
                    {t(`tierModal.preset.${presetKey}`)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Body: Split Tier List + Resource Impact Inspector */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-[1.05fr_1fr] gap-5">
          {/* Left Column: Selectable Tier List */}
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-[#93a7cc]">
              {t('tierModal.listTitle')}
            </div>

            <div className="space-y-2">
              {effectiveTiers.map((tier) => {
                const isSelected = tier.id === selectedTier.id;
                const statusColor =
                  tier.compatibility === 'optimal'
                    ? 'text-emerald-400'
                    : tier.compatibility === 'limited'
                      ? 'text-amber-300'
                      : 'text-red-400';

                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(tier.id);
                      setChosenModel(tier.installedMatch || tier.recommendedModel);
                    }}
                    className={`w-full text-left rounded-lg border p-3.5 transition-colors cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-[#132550] border-[#c7ff55]'
                        : 'bg-[#070e20] border-[#1e3159] hover:border-[#2a4173]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white">
                          {tier.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] font-mono tabular-nums text-[#93a7cc]">
                          <span>{t('desktopAi.minRamOnly', { min: tier.minTotalRamGb })}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {tier.recommendedVramGb > 0
                              ? `${tier.recommendedVramGb} GB VRAM`
                              : t('tierModal.cpuOnly')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{t('tierModal.loadPrefix', { gb: tier.estimatedRamGb })}</span>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 whitespace-nowrap ${statusColor}`}
                      >
                        {tier.compatibility === 'optimal' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5" />
                        )}
                        {tier.compatibilityLabel}
                      </span>
                    </div>

                    <p className="text-xs text-[#b8c7e3] leading-relaxed">
                      {tier.summary}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Column: Detailed Resource Impact Inspector */}
          <div className="bg-[#070e20] border border-[#1e3159] rounded-lg p-4 flex flex-col justify-between gap-4">
            <div className="space-y-4">
              {/* Selected Model Header */}
              <div className="pb-3 border-b border-[#1e3159]">
                <div className="text-[11px] font-semibold text-[#c7ff55]">
                  {t('tierModal.inspectorHeader', { tier: selectedTier.shortTierLabel })}
                </div>
                <h3 className="text-sm font-bold text-white mt-0.5">
                  {selectedTier.name}
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#93a7cc]">
                  <span>{t('tierModal.speedPrefix', { val: selectedTier.speedRating })}</span>
                  <span aria-hidden="true">·</span>
                  <span>{t('tierModal.qualityPrefix', { val: selectedTier.qualityRating })}</span>
                </div>
              </div>

              {/* RAM Ceiling Impact Projection Meter */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    {t('tierModal.ramProjectionTitle')}
                  </span>
                  <span
                    className={`font-mono tabular-nums font-bold ${
                      exceedsRamCap ? 'text-red-400' : 'text-emerald-400'
                    }`}
                  >
                    {projectedRamGb} / {activeHwSummary.totalRamGb} GB ({projectedRamPct}%)
                  </span>
                </div>

                <div className="relative h-2.5 w-full rounded-full bg-[#16264d] overflow-hidden flex">
                  <div
                    className="h-full bg-[#3b82f6]"
                    style={{ width: `${baseRamPct}%` }}
                    title={t('tierModal.currentRamTip', { gb: activeHwSummary.usedRamGb })}
                  />
                  <div
                    className={`h-full ${exceedsRamCap ? 'bg-red-500' : 'bg-[#c7ff55]'}`}
                    style={{ width: `${modelRamAddedPct}%` }}
                    title={t('tierModal.addedModelTip', { gb: selectedTier.estimatedRamGb })}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-white"
                    style={{ left: `min(${ramCapPct}%, calc(100% - 2px))` }}
                    title={t('tierModal.capTip', { cap: ramCapPct })}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#93a7cc]">
                  <span>
                    {t('tierModal.currentPlusModel', { base: baseRamPct, model: selectedTier.estimatedRamGb })}
                  </span>
                  <span>{t('tierModal.safeLimit', { cap: ramCapPct })}</span>
                </div>

                {exceedsRamCap && (
                  <div className="rounded-md border border-amber-600/60 bg-amber-950/35 px-3 py-2 flex items-start gap-2 text-xs text-amber-200">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      {t('tierModal.exceedsWarning', { proj: projectedRamPct, cap: ramCapPct })}
                    </div>
                  </div>
                )}
              </div>

              {/* Resource Impact Breakdown Rows */}
              <div className="divide-y divide-[#1e3159] border-t border-b border-[#1e3159] text-xs">
                <div className="py-2.5 flex items-start gap-2.5">
                  <MemoryStick className="w-4 h-4 text-[#c7ff55] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold text-white">{t('tierModal.ramImpactTitle')}</div>
                    <p className="text-[#b8c7e3] leading-relaxed">{selectedTier.ramImpact}</p>
                  </div>
                </div>
                <div className="py-2.5 flex items-start gap-2.5">
                  <MonitorCheck className="w-4 h-4 text-[#c7ff55] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold text-white">{t('tierModal.gpuImpactTitle')}</div>
                    <p className="text-[#b8c7e3] leading-relaxed">{selectedTier.gpuImpact}</p>
                  </div>
                </div>
                <div className="py-2.5 flex items-start gap-2.5">
                  <HardDrive className="w-4 h-4 text-[#c7ff55] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold text-white">{t('tierModal.systemImpactTitle')}</div>
                    <p className="text-[#b8c7e3] leading-relaxed">{selectedTier.systemImpact}</p>
                  </div>
                </div>
              </div>

              {/* Tier-Scaled Addons Stack */}
              {selectedTier.addonProfile && (
                <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#ff8224]">
                      {t('tierModal.addonsStackTitle', { tier: selectedTier.shortTierLabel })}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#c7ff55]">
                      {selectedTier.addonProfile.linkQualityLabel}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-[#070e20] border border-[#1e3159] rounded p-2 space-y-0.5">
                      <div className="text-[#93a7cc]">{t('tierModal.whisperTitle')}</div>
                      <div className="font-mono font-bold text-white">
                        {selectedTier.addonProfile.whisperModelFile} ({selectedTier.addonProfile.whisperModelSizeLabel})
                      </div>
                      <div className="text-[#c7ff55]">
                        Beam {selectedTier.addonProfile.whisperBeamSize} · ~{selectedTier.addonProfile.whisperRamGb} GB RAM
                      </div>
                    </div>
                    <div className="bg-[#070e20] border border-[#1e3159] rounded p-2 space-y-0.5">
                      <div className="text-[#93a7cc]">{t('tierModal.ffmpegTitle')}</div>
                      <div className="font-mono font-bold text-white truncate">
                        {selectedTier.addonProfile.ffmpegProfileLabel}
                      </div>
                      <div className="text-[#c7ff55] truncate">
                        LLM: {selectedTier.addonProfile.llmAddonModel} ({selectedTier.addonProfile.llmAddonSizeLabel})
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Model Choice for Selected Tier */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-white">
                  {t('tierModal.targetModelTitle', { tier: selectedTier.shortTierLabel })}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {selectedTier.exampleModels.map((modelOpt) => {
                    const active = chosenModel === modelOpt;
                    return (
                      <button
                        key={modelOpt}
                        type="button"
                        onClick={() => setChosenModel(modelOpt)}
                        className={`px-2.5 py-1.5 rounded-md border text-xs font-mono cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#16264d] border-[#c7ff55] text-[#c7ff55] font-semibold'
                            : 'bg-[#0c1733] border-[#2a4173] text-[#dce6f7] hover:border-[#4a6294]'
                        }`}
                      >
                        {modelOpt}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-[#93a7cc] pt-2 border-t border-[#1e3159]">
              {t('tierModal.reasonPrefix', { reason: selectedTier.reason })}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-[#1e3159] bg-[#070e20] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#93a7cc] min-w-0">
            {isDesktop ? (
              <span>
                {t('tierModal.activeSelection')}{' '}
                <strong className="text-white">{selectedTier.shortTierLabel}</strong> (
                <span className="font-mono text-[#c7ff55]">
                  {chosenModel || selectedTier.recommendedModel}
                </span>
                )
              </span>
            ) : (
              <span>
                {t('tierModal.webNotice')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onSwitchToCloud && (
              <button
                type="button"
                onClick={() => {
                  onSwitchToCloud();
                  onClose();
                }}
                className="px-3.5 py-2 rounded-lg border border-[#2a4173] bg-[#101d3d] hover:bg-[#16264d] text-xs font-semibold text-[#dce6f7] cursor-pointer whitespace-nowrap"
              >
                {t('tierModal.useCloud')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#2a4173] bg-[#0c1733] hover:bg-[#16264d] text-xs font-semibold text-[#dce6f7] cursor-pointer whitespace-nowrap"
            >
              {t('tierModal.cancel')}
            </button>
            <button
              type="button"
              disabled={applying}
              onClick={() => void handleConfirm()}
              className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-xs font-bold text-[#070e20] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {isDesktop
                ? applying
                  ? t('tierModal.applying')
                  : t('tierModal.applyDesktop')
                : t('tierModal.savePreview')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
