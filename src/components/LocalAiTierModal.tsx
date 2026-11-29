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
import type {
  DesktopHardwareProfile,
  EvaluatedLocalAiTier,
  LocalAiTierId,
  RamCapPercent,
} from '../utils/localAiEngine';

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
    label: 'Laptop 8 GB (Integrasi)',
    totalRamGb: 8,
    usedRamGb: 3.6,
    vramGb: 0,
    gpuName: 'Grafis Terintegrasi',
    cpuCores: 8,
  },
  ref_16g_4g: {
    label: 'Patokan 16 GB + 4 GB VRAM',
    totalRamGb: 16,
    usedRamGb: 6.2,
    vramGb: 4,
    gpuName: 'GPU Dedikasi 4 GB VRAM',
    cpuCores: 12,
  },
  pro_24g_8g: {
    label: 'Workstation 24 GB + 8 GB VRAM',
    totalRamGb: 24,
    usedRamGb: 7.5,
    vramGb: 8,
    gpuName: 'GPU Dedikasi 8 GB VRAM',
    cpuCores: 16,
  },
};

const FALLBACK_CATALOG: EvaluatedLocalAiTier[] = [
  {
    id: 'tier_instant_builtin',
    shortTierLabel: 'Instant',
    name: 'Instant · AI Bawaan Desktop (Tanpa Model Berat)',
    badge: 'Bawaan Desktop',
    engineProvider: 'local_builtin',
    recommendedModel: 'paijo-story-builtin',
    exampleModels: ['Paijo Built-in Story AI'],
    minTotalRamGb: 4,
    minFreeRamGb: 0.4,
    recommendedVramGb: 0,
    estimatedRamGb: 0.2,
    estimatedVramGb: 0,
    baseNumCtx: 2048,
    speedRating: 'Sangat Cepat (< 1 dtk)',
    qualityRating: 'Terstruktur Standar',
    ramImpact: 'Sangat rendah (~0.2 GB RAM), nyaris tanpa dampak ke aplikasi lain.',
    gpuImpact: 'Tidak memakai VRAM GPU sama sekali; VRAM utuh untuk preview & ekspor video.',
    systemImpact: 'Perangkat tetap 100% responsif untuk browser, editing, dan multitasking berat.',
    summary: 'Langsung jalan 100% offline di CPU, bebas token & hampir 0 beban RAM.',
    addonProfile: {
      whisperModelFile: 'ggml-tiny.bin',
      whisperModelSizeLabel: '~74 MB',
      whisperBeamSize: 1,
      whisperBestOf: 1,
      whisperRamGb: 0.4,
      whisperDesc: 'Model Tiny (~74 MB, beam 1): transkrip offline super cepat dengan RAM minimal.',
      ffmpegX264Preset: 'ultrafast',
      ffmpegNvencPreset: 'p2',
      ffmpegCrf: 22,
      ffmpegVideoBitrate: '4M',
      ffmpegAudioBitrate: '128k',
      ffmpegJpegQuality: 0.84,
      ffmpegProfileLabel: 'x264 Ultrafast / NVENC P2 · CRF 22 · 128k',
      llmAddonModel: 'paijo-story-builtin',
      llmAddonSizeLabel: '0 MB (Bawaan CPU)',
      linkMaxQuality: '720',
      linkQualityLabel: '720p Hemat RAM',
      addonSummary: 'Whisper Tiny (~74 MB) + AI Bawaan (0 MB) + Render Ultrafast CRF 22',
    },
    compatibility: 'optimal',
    compatibilityLabel: 'Optimal · Siap Kapan Saja',
    reason: 'Berjalan instan di CPU tanpa membebani RAM maupun VRAM GPU.',
  },
  {
    id: 'tier_compact_3b',
    shortTierLabel: 'Tiny',
    name: 'Tiny · Model Ringkas 1.5B–3B Q4',
    badge: 'Tiny · Hemat RAM',
    engineProvider: 'local_ollama',
    recommendedModel: 'qwen2.5:3b',
    exampleModels: ['qwen2.5:3b', 'llama3.2:3b', 'gemma3:1b'],
    minTotalRamGb: 8,
    minFreeRamGb: 2.6,
    recommendedVramGb: 2,
    estimatedRamGb: 2.6,
    estimatedVramGb: 2.2,
    baseNumCtx: 2560,
    speedRating: 'Cepat (10–25 dtk)',
    qualityRating: 'Baik & Ringkas',
    ramImpact: 'Konsumsi moderat (~2.6 GB RAM) dengan jendela konteks 2560 token agar aman di laptop 8 GB.',
    gpuImpact: 'Butuh ~2 GB VRAM; jika tanpa GPU khusus, beban CPU masih ringan dengan batas thread otomatis.',
    systemImpact: 'Multitasking ringan tetap lancar; cocok ketika membuka browser atau aplikasi kerja bersamaan.',
    summary: 'Cocok untuk laptop 8 GB RAM atau saat multitasking padat tetap butuh LLM lokal.',
    addonProfile: {
      whisperModelFile: 'ggml-base.bin',
      whisperModelSizeLabel: '~141 MB',
      whisperBeamSize: 2,
      whisperBestOf: 2,
      whisperRamGb: 0.5,
      whisperDesc: 'Model Base (~141 MB, beam 2): akurasi pengenalan kata Indonesia & Inggris lebih baik dari Tiny tanpa membebani laptop 8 GB.',
      ffmpegX264Preset: 'veryfast',
      ffmpegNvencPreset: 'p3',
      ffmpegCrf: 20,
      ffmpegVideoBitrate: '5M',
      ffmpegAudioBitrate: '160k',
      ffmpegJpegQuality: 0.88,
      ffmpegProfileLabel: 'x264 Veryfast / NVENC P3 · CRF 20 · 160k',
      llmAddonModel: 'qwen2.5:3b',
      llmAddonSizeLabel: '~1.9 GB (Mandiri)',
      linkMaxQuality: '720',
      linkQualityLabel: '720p Cepat & Tajam',
      addonSummary: 'Whisper Base (~141 MB) + Qwen2.5 3B + Render Veryfast CRF 20',
    },
    compatibility: 'optimal',
    compatibilityLabel: 'Optimal · Hemat RAM',
    reason: 'Ringan untuk laptop 8 GB+ dan menjaga pemakaian RAM di bawah batas 85%.',
  },
  {
    id: 'tier_optimal_16g_4g',
    shortTierLabel: 'Balanced',
    name: 'Balanced · Standar Optimal (16 GB RAM + 4 GB VRAM)',
    badge: 'Balanced · Patokan 16GB/4GB',
    engineProvider: 'local_ollama',
    recommendedModel: 'gemma3:4b',
    exampleModels: ['gemma3:4b', 'qwen2.5:7b-instruct-q4_0', 'llama3.1:8b'],
    minTotalRamGb: 14,
    minFreeRamGb: 4.5,
    recommendedVramGb: 3.5,
    estimatedRamGb: 5.0,
    estimatedVramGb: 3.6,
    baseNumCtx: 3584,
    speedRating: 'Seimbang (20–45 dtk)',
    qualityRating: 'Tinggi & Natural',
    ramImpact: 'Menggunakan ~5.0 GB RAM dengan pembatasan otomatis agar total RAM sistem tetap di bawah plafon 80–100%.',
    gpuImpact: 'Offload parsial ~22 layer ke 4 GB VRAM sambil menyisakan ~500 MB VRAM untuk tampilan Windows & kanvas.',
    systemImpact: 'Keseimbangan ideal: naskah dokumenter detail tanpa membuat PC patah-patah atau swap disk.',
    summary:
      'Profil acuan 16 GB RAM & 4 GB GPU VRAM: kualitas naskah tajam dengan offload GPU aman tanpa bikin PC lemot.',
    isReferenceProfile: true,
    addonProfile: {
      whisperModelFile: 'ggml-small.bin',
      whisperModelSizeLabel: '~465 MB',
      whisperBeamSize: 4,
      whisperBestOf: 4,
      whisperRamGb: 1.1,
      whisperDesc: 'Model Small (~465 MB, beam 4): akurasi tinggi untuk istilah teknis, nama brand, dan jeda kalimat natural.',
      ffmpegX264Preset: 'medium',
      ffmpegNvencPreset: 'p4',
      ffmpegCrf: 18,
      ffmpegVideoBitrate: '7M',
      ffmpegAudioBitrate: '192k',
      ffmpegJpegQuality: 0.92,
      ffmpegProfileLabel: 'x264 Medium / NVENC P4 · CRF 18 · 192k',
      llmAddonModel: 'gemma3:4b',
      llmAddonSizeLabel: '~2.5 GB (Mandiri)',
      linkMaxQuality: '1080',
      linkQualityLabel: '1080p HD Seimbang',
      addonSummary: 'Whisper Small (~465 MB) + Gemma3 4B + Render Medium CRF 18',
    },
    compatibility: 'optimal',
    compatibilityLabel: 'Optimal · Cocok Spek 16GB/4GB',
    reason: 'Ideal untuk patokan 16 GB RAM & 4 GB VRAM di bawah plafon aman.',
  },
  {
    id: 'tier_pro_14b',
    shortTierLabel: 'Performance',
    name: 'Performance · Kualitas Tinggi 12B–14B',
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
    speedRating: 'Lebih Lambat (45–120 dtk)',
    qualityRating: 'Maksimal & Mendalam',
    ramImpact: 'Beban RAM besar (~9.8 GB). Pada PC 16 GB dapat mendorong penggunaan mendekati batas 80–100%.',
    gpuImpact: 'Membutuhkan >= 8 GB VRAM agar cepat; pada GPU 4 GB sebagian besar layer jatuh ke RAM/CPU.',
    systemImpact: 'Disarankan menutup tab berat saat proses berlangsung kecuali memakai workstation >= 24 GB RAM.',
    summary: 'Kualitas penulisan maksimal untuk workstation dengan >= 24 GB RAM dan >= 8 GB VRAM.',
    addonProfile: {
      whisperModelFile: 'ggml-medium.bin',
      whisperModelSizeLabel: '~1.43 GB',
      whisperBeamSize: 5,
      whisperBestOf: 5,
      whisperRamGb: 2.6,
      whisperDesc: 'Model Medium (~1.43 GB, beam 5): presisi transkripsi kelas studio pro untuk dialog panjang & multi-aksen.',
      ffmpegX264Preset: 'slow',
      ffmpegNvencPreset: 'p6',
      ffmpegCrf: 16,
      ffmpegVideoBitrate: '10M',
      ffmpegAudioBitrate: '256k',
      ffmpegJpegQuality: 0.96,
      ffmpegProfileLabel: 'x264 Slow / NVENC P6 · CRF 16 · 256k',
      llmAddonModel: 'qwen2.5:14b',
      llmAddonSizeLabel: '~9.0 GB (Mandiri)',
      linkMaxQuality: '1080',
      linkQualityLabel: '1080p+ Bitrate Maksimal',
      addonSummary: 'Whisper Medium (~1.43 GB) + Qwen2.5 14B + Render Slow CRF 16',
    },
    compatibility: 'heavy',
    compatibilityLabel: 'Terlalu Berat',
    reason: 'Disarankan >= 24 GB RAM & >= 8 GB VRAM agar tidak memicu swap disk.',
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
  const [previewPreset, setPreviewPreset] = useState<PreviewPresetId>('ref_16g_4g');
  const [selectedId, setSelectedId] = useState<LocalAiTierId>(activeTierId);
  const [chosenModel, setChosenModel] = useState<string>(activeModel);
  const [applying, setApplying] = useState(false);

  const effectiveTiers = useMemo<EvaluatedLocalAiTier[]>(() => {
    const source = tiers.length > 0 ? tiers : FALLBACK_CATALOG;
    if (isDesktop && hardware) return source;

    const sim = PREVIEW_HARDWARE_PRESETS[previewPreset];
    const maxAllowed = (ramCapPct / 100) * sim.totalRamGb;
    const headroom = Math.max(0, Math.round((maxAllowed - sim.usedRamGb) * 10) / 10);

    return source.map((t) => {
      if (t.id === 'tier_instant_builtin') {
        return {
          ...t,
          compatibility: 'optimal',
          compatibilityLabel: 'Optimal · Siap Kapan Saja',
          reason: 'Berjalan instan di CPU tanpa membebani RAM maupun VRAM.',
        };
      }
      if (sim.totalRamGb < t.minTotalRamGb - 0.5) {
        return {
          ...t,
          compatibility: 'heavy',
          compatibilityLabel: 'Terlalu Berat',
          reason: `Butuh minimal ~${t.minTotalRamGb} GB RAM (simulasi: ${sim.totalRamGb} GB).`,
        };
      }
      if (t.id === 'tier_optimal_16g_4g') {
        if (sim.vramGb >= 3.5 && headroom >= 3.0) {
          return {
            ...t,
            compatibility: 'optimal',
            compatibilityLabel: 'Optimal · Cocok Spek 16GB/4GB',
            reason: `GPU ${sim.vramGb} GB VRAM & headroom ${headroom} GB aman di bawah plafon ${ramCapPct}%.`,
          };
        }
        return {
          ...t,
          compatibility: 'limited',
          compatibilityLabel: 'Bisa Jalan (Terbatas)',
          reason: `Headroom RAM ${headroom} GB atau VRAM ${sim.vramGb} GB terbatas; layer di-offload ke CPU.`,
        };
      }
      if (t.id === 'tier_compact_3b') {
        return {
          ...t,
          compatibility: headroom >= 2.2 ? 'optimal' : 'limited',
          compatibilityLabel: headroom >= 2.2 ? 'Optimal · Hemat RAM' : 'Bisa Jalan (Terbatas)',
          reason: `Memakai ~${t.estimatedRamGb} GB dari ${headroom} GB headroom RAM aman.`,
        };
      }
      if (sim.totalRamGb >= 24 && sim.vramGb >= 7.5 && headroom >= 6.5) {
        return {
          ...t,
          compatibility: 'optimal',
          compatibilityLabel: 'Optimal · Workstation Pro',
          reason: `Memadai untuk ${sim.totalRamGb} GB RAM & ${sim.vramGb} GB VRAM.`,
        };
      }
      return {
        ...t,
        compatibility: 'heavy',
        compatibilityLabel: 'Terlalu Berat',
        reason: `Butuh >= 24 GB RAM & >= 8 GB VRAM agar tidak membebani sistem.`,
      };
    });
  }, [tiers, isDesktop, hardware, previewPreset, ramCapPct]);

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
              Local AI Tier Selector
            </h2>
            <p className="text-xs text-[#93a7cc] mt-0.5 truncate">
              Pilih model AI lokal (Instant, Tiny, Balanced, Performance) sesuai kapasitas RAM, GPU VRAM, dan dampak ke sistem Anda.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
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
              GPU: {activeHwSummary.vramGb > 0 ? `${activeHwSummary.vramGb} GB VRAM` : 'Integrasi'}
            </span>
            <span className="text-[#4a6294]" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 text-white">
              <Cpu className="w-3.5 h-3.5 text-[#c7ff55]" />
              {activeHwSummary.cpuCores} Core CPU
            </span>
            <span className="text-[#4a6294]" aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 text-[#ff6b00]">
              <Gauge className="w-3.5 h-3.5" />
              Plafon RAM: {ramCapPct}%
            </span>
          </div>

          {!isDesktop && (
            <div className="flex items-center gap-1 bg-[#101d3d] p-1 rounded-lg border border-[#1e3159]">
              {(Object.keys(PREVIEW_HARDWARE_PRESETS) as PreviewPresetId[]).map((presetKey) => {
                const preset = PREVIEW_HARDWARE_PRESETS[presetKey];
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
                    {preset.label}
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
              Daftar Tingkat Model AI Lokal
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
                          <span>Min {tier.minTotalRamGb} GB RAM</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {tier.recommendedVramGb > 0
                              ? `${tier.recommendedVramGb} GB VRAM`
                              : 'CPU Only'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Beban ~{tier.estimatedRamGb} GB</span>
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
                  Analisis Dampak Penggunaan Resource · {selectedTier.shortTierLabel}
                </div>
                <h3 className="text-sm font-bold text-white mt-0.5">
                  {selectedTier.name}
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#93a7cc]">
                  <span>Kecepatan: {selectedTier.speedRating}</span>
                  <span aria-hidden="true">·</span>
                  <span>Kualitas: {selectedTier.qualityRating}</span>
                </div>
              </div>

              {/* RAM Ceiling Impact Projection Meter */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    Proyeksi Total RAM Saat Aktif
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
                    title={`RAM Terpakai Saat Ini: ${activeHwSummary.usedRamGb} GB`}
                  />
                  <div
                    className={`h-full ${exceedsRamCap ? 'bg-red-500' : 'bg-[#c7ff55]'}`}
                    style={{ width: `${modelRamAddedPct}%` }}
                    title={`Tambahan Model: +${selectedTier.estimatedRamGb} GB`}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-white"
                    style={{ left: `min(${ramCapPct}%, calc(100% - 2px))` }}
                    title={`Plafon ${ramCapPct}%`}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#93a7cc]">
                  <span>
                    Saat ini {baseRamPct}% + Model ~{selectedTier.estimatedRamGb} GB
                  </span>
                  <span>Batas Aman {ramCapPct}%</span>
                </div>

                {exceedsRamCap && (
                  <div className="rounded-md border border-amber-600/60 bg-amber-950/35 px-3 py-2 flex items-start gap-2 text-xs text-amber-200">
                    <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      Proyeksi RAM ({projectedRamPct}%) melewati batas aman {ramCapPct}%. Pertimbangkan mode{' '}
                      <span className="font-semibold text-white">Tiny</span>,{' '}
                      <span className="font-semibold text-white">Instant</span>, atau{' '}
                      <span className="font-semibold text-white">AI Cloud</span> agar komputer tidak melambat.
                    </div>
                  </div>
                )}
              </div>

              {/* Resource Impact Breakdown Rows */}
              <div className="divide-y divide-[#1e3159] border-t border-b border-[#1e3159] text-xs">
                <div className="py-2.5 flex items-start gap-2.5">
                  <MemoryStick className="w-4 h-4 text-[#c7ff55] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold text-white">Dampak Memori (RAM)</div>
                    <p className="text-[#b8c7e3] leading-relaxed">{selectedTier.ramImpact}</p>
                  </div>
                </div>
                <div className="py-2.5 flex items-start gap-2.5">
                  <MonitorCheck className="w-4 h-4 text-[#c7ff55] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold text-white">Dampak GPU &amp; VRAM</div>
                    <p className="text-[#b8c7e3] leading-relaxed">{selectedTier.gpuImpact}</p>
                  </div>
                </div>
                <div className="py-2.5 flex items-start gap-2.5">
                  <HardDrive className="w-4 h-4 text-[#c7ff55] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold text-white">Responsivitas &amp; Multitasking</div>
                    <p className="text-[#b8c7e3] leading-relaxed">{selectedTier.systemImpact}</p>
                  </div>
                </div>
              </div>

              {/* Tier-Scaled Addons Stack */}
              {selectedTier.addonProfile && (
                <div className="bg-[#0c1733] border border-[#1e3159] rounded-lg p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#ff8224]">
                      Paket Addon &amp; Optimasi Tier {selectedTier.shortTierLabel}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#c7ff55]">
                      {selectedTier.addonProfile.linkQualityLabel}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-[#070e20] border border-[#1e3159] rounded p-2 space-y-0.5">
                      <div className="text-[#93a7cc]">Whisper Offline (STT)</div>
                      <div className="font-mono font-bold text-white">
                        {selectedTier.addonProfile.whisperModelFile} ({selectedTier.addonProfile.whisperModelSizeLabel})
                      </div>
                      <div className="text-[#c7ff55]">
                        Beam {selectedTier.addonProfile.whisperBeamSize} · ~{selectedTier.addonProfile.whisperRamGb} GB RAM
                      </div>
                    </div>
                    <div className="bg-[#070e20] border border-[#1e3159] rounded p-2 space-y-0.5">
                      <div className="text-[#93a7cc]">Render FFmpeg &amp; LLM</div>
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
                  Model Target untuk Tier {selectedTier.shortTierLabel}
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
              Catatan Kecocokan: {selectedTier.reason}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t border-[#1e3159] bg-[#070e20] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#93a7cc] min-w-0">
            {isDesktop ? (
              <span>
                Pilihan aktif:{' '}
                <strong className="text-white">{selectedTier.shortTierLabel}</strong> (
                <span className="font-mono text-[#c7ff55]">
                  {chosenModel || selectedTier.recommendedModel}
                </span>
                )
              </span>
            ) : (
              <span>
                Mode Web: Gunakan aplikasi Desktop Windows untuk menjalankan model AI lokal secara langsung di PC Anda.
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
                Gunakan AI Cloud
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-[#2a4173] bg-[#0c1733] hover:bg-[#16264d] text-xs font-semibold text-[#dce6f7] cursor-pointer whitespace-nowrap"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={applying}
              onClick={() => void handleConfirm()}
              className="px-4 py-2 rounded-lg bg-[#ff6b00] hover:bg-[#ff8224] text-xs font-bold text-[#070e20] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {isDesktop
                ? applying
                  ? 'Menerapkan…'
                  : 'Terapkan Pilihan Model'
                : 'Simpan Pilihan Pratinjau'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
