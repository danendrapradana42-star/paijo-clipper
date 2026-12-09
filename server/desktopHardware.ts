import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export type RamCapPercent = 80 | 85 | 90 | 100;

export type GpuComputeBackend = 'cuda' | 'vulkan' | 'rocm' | 'metal' | 'opencl' | 'cpu';

export type GpuArchitecture =
  | 'nvidia-cuda'
  | 'amd-rdna-rocm'
  | 'intel-arc-xe'
  | 'apple-metal'
  | 'arm-adreno-mali'
  | 'generic-vulkan'
  | 'cpu-integrated';

export interface GpuDeviceInfo {
  name: string;
  vramMb: number;
  vramGb: number;
  vendor: 'nvidia' | 'amd' | 'intel' | 'apple' | 'other';
  dedicated: boolean;
  driverVersion?: string;
  architecture?: GpuArchitecture;
  supportedBackends?: GpuComputeBackend[];
  unifiedMemory?: boolean;
}

export interface DesktopHardwareProfile {
  scannedAt: number;
  platform: string;
  arch: string;
  cpuModel: string;
  cpuCores: number;
  totalRamMb: number;
  freeRamMb: number;
  usedRamMb: number;
  totalRamGb: number;
  freeRamGb: number;
  usedRamGb: number;
  ramUsagePct: number;
  gpus: GpuDeviceInfo[];
  primaryGpuName: string;
  primaryGpuVendor: GpuDeviceInfo['vendor'];
  primaryGpuArchitecture?: GpuArchitecture;
  supportedGpuBackends?: GpuComputeBackend[];
  vramMb: number;
  vramGb: number;
  hasDedicatedGpu: boolean;
  freeDiskGb: number;
  totalDiskGb: number;
}

export type LocalAiTierId =
  | 'tier_instant_builtin'
  | 'tier_compact_3b'
  | 'tier_optimal_16g_4g'
  | 'tier_pro_14b';

export type TierCompatibilityStatus = 'optimal' | 'limited' | 'heavy';

export interface TierAddonProfile {
  whisperModelFile: 'ggml-tiny.bin' | 'ggml-base.bin' | 'ggml-small.bin' | 'ggml-medium.bin';
  whisperModelSizeLabel: string;
  whisperBeamSize: number;
  whisperBestOf: number;
  whisperRamGb: number;
  whisperDesc: string;
  ffmpegX264Preset: 'ultrafast' | 'veryfast' | 'medium' | 'slow';
  ffmpegNvencPreset: 'p2' | 'p3' | 'p4' | 'p6';
  ffmpegCrf: number;
  ffmpegVideoBitrate: string;
  ffmpegAudioBitrate: string;
  ffmpegJpegQuality: number;
  ffmpegProfileLabel: string;
  llmAddonModel: string;
  llmAddonSizeLabel: string;
  linkMaxQuality: '360' | '720' | '1080';
  linkQualityLabel: string;
  addonSummary: string;
}

export interface LocalAiTierSpec {
  id: LocalAiTierId;
  shortTierLabel: 'Instant' | 'Tiny' | 'Balanced' | 'Performance';
  name: string;
  badge: string;
  engineProvider: 'local_builtin' | 'local_ollama';
  recommendedModel: string;
  exampleModels: string[];
  minTotalRamGb: number;
  minFreeRamGb: number;
  recommendedVramGb: number;
  estimatedRamGb: number;
  estimatedVramGb: number;
  baseNumCtx: number;
  speedRating: string;
  qualityRating: string;
  ramImpact: string;
  gpuImpact: string;
  systemImpact: string;
  summary: string;
  isReferenceProfile?: boolean;
  addonProfile: TierAddonProfile;
}

export interface EvaluatedLocalAiTier extends LocalAiTierSpec {
  compatibility: TierCompatibilityStatus;
  compatibilityLabel: string;
  reason: string;
  installedMatch?: string;
}

export interface ResourceBudget {
  ramCapPct: RamCapPercent;
  maxAllowedRamGb: number;
  currentRamUsagePct: number;
  currentUsedRamGb: number;
  safeHeadroomRamGb: number;
  maxSafeThreads: number;
  recommendedNumCtx: number;
  recommendedNumGpu: number;
  preferredGpuBackend: GpuComputeBackend;
  gpuExecutionMode: 'gpu_full' | 'gpu_hybrid' | 'cpu_only';
  recommendedMaxOutputTokens: number;
  keepAlive: string;
  isOverRamCap: boolean;
  preFlightBlocked: boolean;
  blockReason?: string;
}

export interface HardwareCompatibilityVerdict {
  level: 'local_llm_optimal' | 'local_light_only' | 'cloud_recommended';
  llmSupported: boolean;
  shouldRecommendCloud: boolean;
  recommendedTierId: LocalAiTierId;
  headline: string;
  summary: string;
}

export const LOCAL_AI_TIER_CATALOG: LocalAiTierSpec[] = [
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
  },
];

export function getTierAddonProfile(tierId: LocalAiTierId = 'tier_optimal_16g_4g'): TierAddonProfile {
  const found = LOCAL_AI_TIER_CATALOG.find((t) => t.id === tierId);
  return (found || LOCAL_AI_TIER_CATALOG[2]).addonProfile;
}

export function normalizeRamCapPct(raw: unknown): RamCapPercent {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 85;
  if (num <= 80) return 80;
  if (num >= 96) return 100;
  if (num >= 88) return 90;
  return 85;
}

export function classifyGpuVendor(name: string): GpuDeviceInfo['vendor'] {
  const lower = name.toLowerCase();
  if (/nvidia|geforce|rtx|gtx|quadro|tesla/i.test(lower)) return 'nvidia';
  if (/amd|radeon|ryzen|vega|rdna/i.test(lower)) return 'amd';
  if (/intel|uhd|iris|arc|xe\b/i.test(lower)) return 'intel';
  if (/apple|m1|m2|m3|m4|m5/i.test(lower)) return 'apple';
  return 'other';
}

export function inferGpuArchitectureAndBackends(params: {
  name: string;
  vendor: GpuDeviceInfo['vendor'];
  platform?: string;
  arch?: string;
  unifiedMemory?: boolean;
}): { architecture: GpuArchitecture; supportedBackends: GpuComputeBackend[] } {
  const plat = params.platform || process.platform;
  const cpuArch = params.arch || process.arch;
  const lower = params.name.toLowerCase();

  if (params.vendor === 'apple' || (plat === 'darwin' && cpuArch === 'arm64')) {
    return {
      architecture: 'apple-metal',
      supportedBackends: ['metal', 'cpu'],
    };
  }
  if (params.vendor === 'nvidia') {
    return {
      architecture: 'nvidia-cuda',
      supportedBackends: plat === 'darwin' ? ['vulkan', 'cpu'] : ['cuda', 'vulkan', 'cpu'],
    };
  }
  if (params.vendor === 'amd') {
    const hasRocm =
      plat === 'linux' ||
      /rx\s*(6|7|9)\d{3}|radeon\s*pro|vega|rdna|instinct/i.test(lower);
    return {
      architecture: 'amd-rdna-rocm',
      supportedBackends:
        plat === 'darwin'
          ? ['metal', 'vulkan', 'cpu']
          : hasRocm && plat === 'linux'
            ? ['vulkan', 'rocm', 'cpu']
            : ['vulkan', 'rocm', 'cpu'],
    };
  }
  if (params.vendor === 'intel') {
    return {
      architecture: 'intel-arc-xe',
      supportedBackends: plat === 'darwin' ? ['metal', 'cpu'] : ['vulkan', 'cpu'],
    };
  }
  if (/adreno|mali|snapdragon|qualcomm|powervr/i.test(lower) || cpuArch === 'arm64') {
    return {
      architecture: 'arm-adreno-mali',
      supportedBackends: plat === 'win32' ? ['opencl', 'vulkan', 'cpu'] : ['vulkan', 'opencl', 'cpu'],
    };
  }
  return {
    architecture: params.unifiedMemory ? 'generic-vulkan' : 'cpu-integrated',
    supportedBackends: ['vulkan', 'cpu'],
  };
}

function isVirtualOrBasicDisplayAdapter(name: string): boolean {
  return /microsoft basic display|virtual desktop|parsec|spacedesk|remote display|citrix|vmware svga|qxl|bochs/i.test(
    name
  );
}

async function detectGpus(): Promise<GpuDeviceInfo[]> {
  if (process.env.VERCEL) return [];
  const gpus: GpuDeviceInfo[] = [];

  const pushUniqueGpu = (gpu: GpuDeviceInfo) => {
    const cleanName = String(gpu.name || '').trim();
    if (!cleanName || isVirtualOrBasicDisplayAdapter(cleanName)) return;
    const existingIdx = gpus.findIndex((g) => g.name.toLowerCase() === cleanName.toLowerCase());
    const meta = inferGpuArchitectureAndBackends({
      name: cleanName,
      vendor: gpu.vendor,
      platform: process.platform,
      arch: process.arch,
      unifiedMemory: gpu.unifiedMemory,
    });
    const enriched: GpuDeviceInfo = {
      ...gpu,
      name: cleanName,
      vramGb: gpu.vramMb > 0 ? Math.round((gpu.vramMb / 1024) * 10) / 10 : gpu.vramGb,
      architecture: gpu.architecture || meta.architecture,
      supportedBackends: gpu.supportedBackends?.length ? gpu.supportedBackends : meta.supportedBackends,
    };
    if (existingIdx >= 0) {
      if (enriched.vramMb > gpus[existingIdx].vramMb) {
        gpus[existingIdx] = { ...gpus[existingIdx], ...enriched };
      }
      return;
    }
    gpus.push(enriched);
  };

  // 1. NVIDIA CUDA/Vulkan exact probe (Windows & Linux)
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total,driver_version', '--format=csv,noheader,nounits'],
      { timeout: 1300 }
    );
    const lines = String(stdout || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      const [nameRaw, memRaw, drvRaw] = line.split(',').map((p) => p.trim());
      if (!nameRaw) continue;
      const vramMb = Math.max(0, Math.round(Number(memRaw) || 0));
      pushUniqueGpu({
        name: nameRaw,
        vramMb,
        vramGb: Math.round((vramMb / 1024) * 10) / 10,
        vendor: 'nvidia',
        dedicated: vramMb >= 1024,
        driverVersion: drvRaw || undefined,
      });
    }
  } catch {
    // nvidia-smi not installed or no NVIDIA GPU
  }

  // 2. Windows multi-vendor WMI + 64-bit Registry qwMemorySize (fixes >4GB AMD/Intel VRAM truncation)
  if (process.platform === 'win32') {
    try {
      const psScript = [
        '$regVram = @{};',
        'Get-ItemProperty "HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*" -ErrorAction SilentlyContinue | ForEach-Object {',
        '  if ($_.DriverDesc -and $_."HardwareInformation.qwMemorySize") { $regVram[$_.DriverDesc] = [double]$_."HardwareInformation.qwMemorySize" }',
        '};',
        'Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM,DriverVersion | ForEach-Object {',
        '  $qw = if ($regVram.ContainsKey($_.Name)) { $regVram[$_.Name] } else { [double]$_.AdapterRAM };',
        '  [PSCustomObject]@{ Name = $_.Name; VramBytes = $qw; DriverVersion = $_.DriverVersion }',
        '} | ConvertTo-Json -Compress',
      ].join(' ');
      const { stdout } = await execFileAsync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', psScript],
        { timeout: 2400 }
      );
      const rawJson = String(stdout || '').trim();
      if (rawJson) {
        const parsed = JSON.parse(rawJson) as
          | { Name?: string; VramBytes?: number; AdapterRAM?: number; DriverVersion?: string }
          | Array<{ Name?: string; VramBytes?: number; AdapterRAM?: number; DriverVersion?: string }>;
        const rows = Array.isArray(parsed) ? parsed : [parsed];
        for (const row of rows) {
          const name = String(row?.Name || '').trim();
          if (!name || isVirtualOrBasicDisplayAdapter(name)) continue;
          const adapterBytes = Number(row?.VramBytes ?? row?.AdapterRAM) || 0;
          const vramMb = adapterBytes > 0 ? Math.round(adapterBytes / (1024 * 1024)) : 0;
          const vendor = classifyGpuVendor(name);
          const dedicated =
            vramMb >= 1536 ||
            (vendor === 'nvidia' && !/integrated/i.test(name)) ||
            (vendor === 'amd' && /\brx\b|radeon pro|xt\b/i.test(name)) ||
            (vendor === 'intel' && /\barc\b/i.test(name));
          pushUniqueGpu({
            name,
            vramMb,
            vramGb: Math.round((vramMb / 1024) * 10) / 10,
            vendor,
            dedicated,
            unifiedMemory: !dedicated && (vendor === 'amd' || vendor === 'intel' || vendor === 'other'),
            driverVersion: row?.DriverVersion ? String(row.DriverVersion).trim() : undefined,
          });
        }
      }
    } catch {
      // Ignore PowerShell WMI probe failures cleanly
    }
  }

  // 3. Linux multi-vendor probe: rocm-smi (AMD ROCm) + DRM sysfs + lspci (AMD, Intel Arc/Iris, ARM, NVIDIA)
  if (process.platform === 'linux') {
    try {
      const { stdout } = await execFileAsync(
        'rocm-smi',
        ['--showproductname', '--showmeminfo', 'vram', '--json'],
        { timeout: 1400 }
      );
      const parsed = JSON.parse(String(stdout || '{}')) as Record<string, Record<string, string | number>>;
      for (const card of Object.values(parsed)) {
        if (!card || typeof card !== 'object') continue;
        const cardTitle = String(card['Card Series'] || card['Card Model'] || card['Product Name'] || '').trim();
        const totalBytes = Number(card['VRAM Total Memory (B)'] || 0);
        if (cardTitle) {
          const vramMb = totalBytes > 0 ? Math.round(totalBytes / (1024 * 1024)) : 0;
          pushUniqueGpu({
            name: cardTitle,
            vramMb,
            vramGb: Math.round((vramMb / 1024) * 10) / 10,
            vendor: 'amd',
            dedicated: vramMb >= 1536 || /\brx\b|radeon|instinct|pro/i.test(cardTitle),
          });
        }
      }
    } catch {
      // rocm-smi optional
    }

    // Sysfs + lspci fallback for AMD/Intel/ARM GPUs without proprietary CLI tools
    try {
      const drmDir = '/sys/class/drm';
      let pciNames: string[] = [];
      try {
        const { stdout } = await execFileAsync('lspci', ['-d', '::03xx'], { timeout: 900 });
        pciNames = String(stdout || '')
          .split(/\r?\n/)
          .map((l) => l.replace(/^[0-9a-f:.]+\s+[^:]+:\s*/i, '').trim())
          .filter(Boolean);
      } catch {
        // lspci optional
      }

      if (fs.existsSync(drmDir)) {
        const cards = fs
          .readdirSync(drmDir)
          .filter((name) => /^card\d+$/.test(name))
          .sort();
        for (let idx = 0; idx < cards.length; idx++) {
          const devDir = path.join(drmDir, cards[idx], 'device');
          if (!fs.existsSync(devDir)) continue;
          const vendorHex = fs.existsSync(path.join(devDir, 'vendor'))
            ? fs.readFileSync(path.join(devDir, 'vendor'), 'utf8').trim().toLowerCase()
            : '';
          const vramBytesRaw = fs.existsSync(path.join(devDir, 'mem_info_vram_total'))
            ? Number(fs.readFileSync(path.join(devDir, 'mem_info_vram_total'), 'utf8').trim())
            : 0;
          const vendor: GpuDeviceInfo['vendor'] =
            vendorHex === '0x10de'
              ? 'nvidia'
              : vendorHex === '0x1002'
                ? 'amd'
                : vendorHex === '0x8086'
                  ? 'intel'
                  : 'other';
          const fallbackName =
            pciNames[idx] ||
            (vendor === 'amd'
              ? 'AMD Radeon GPU'
              : vendor === 'intel'
                ? 'Intel Graphics GPU'
                : vendor === 'nvidia'
                  ? 'NVIDIA GPU'
                  : 'Linux DRM GPU');
          if (vendor !== 'other' || pciNames[idx] || vramBytesRaw > 0) {
            const vramMb = vramBytesRaw > 0 ? Math.round(vramBytesRaw / (1024 * 1024)) : 0;
            const totalRamMb = Math.round(os.totalmem() / (1024 * 1024));
            const effectiveMb = vramMb > 0 ? vramMb : Math.round(totalRamMb * 0.25);
            pushUniqueGpu({
              name: fallbackName,
              vramMb: effectiveMb,
              vramGb: Math.round((effectiveMb / 1024) * 10) / 10,
              vendor,
              dedicated: vramMb >= 1536 || /\brx\b|arc|rtx|gtx/i.test(fallbackName),
              unifiedMemory: vramMb <= 0,
            });
          }
        }
      } else {
        for (const pName of pciNames) {
          const vendor = classifyGpuVendor(pName);
          pushUniqueGpu({
            name: pName,
            vramMb: 0,
            vramGb: 0,
            vendor,
            dedicated: /\brx\b|arc|rtx|gtx/i.test(pName),
            unifiedMemory: true,
          });
        }
      }
    } catch {
      // Non-fatal Linux DRM scan error
    }
  }

  // 4. macOS multi-architecture probe: Apple Silicon (Metal Unified Memory), AMD Radeon Pro, Intel
  if (process.platform === 'darwin') {
    try {
      const { stdout } = await execFileAsync(
        'system_profiler',
        ['SPDisplaysDataType', '-json'],
        { timeout: 2200 }
      );
      const parsed = JSON.parse(String(stdout || '{}')) as {
        SPDisplaysDataType?: Array<Record<string, unknown>>;
      };
      const items = Array.isArray(parsed?.SPDisplaysDataType) ? parsed.SPDisplaysDataType : [];
      const sysRamMb = Math.round(os.totalmem() / (1024 * 1024));
      for (const item of items) {
        const name = String(item.sppci_model || item._name || '').trim();
        if (!name) continue;
        const vendor = classifyGpuVendor(name);
        const vramText = String(item.spdisplays_vram || item.spdisplays_vram_shared || '');
        const gbMatch = vramText.match(/([\d.]+)\s*GB/i);
        const mbMatch = vramText.match(/([\d.]+)\s*MB/i);
        let vramMb = gbMatch
          ? Math.round(Number(gbMatch[1]) * 1024)
          : mbMatch
            ? Math.round(Number(mbMatch[1]))
            : 0;
        const isAppleUnified = vendor === 'apple' || process.arch === 'arm64';
        if (isAppleUnified && vramMb <= 0) {
          // Apple Silicon shares unified RAM flexibly with Metal GPU (~65% usable for compute)
          vramMb = Math.round(sysRamMb * 0.65);
        }
        pushUniqueGpu({
          name,
          vramMb,
          vramGb: Math.round((vramMb / 1024) * 10) / 10,
          vendor: isAppleUnified ? 'apple' : vendor,
          dedicated: isAppleUnified || vramMb >= 2048 || vendor === 'amd',
          unifiedMemory: isAppleUnified,
          driverVersion: item.spdisplays_metal ? String(item.spdisplays_metal) : undefined,
        });
      }
    } catch {
      if (process.arch === 'arm64') {
        const metalBudgetMb = Math.round((os.totalmem() / (1024 * 1024)) * 0.65);
        pushUniqueGpu({
          name: 'Apple Silicon Metal GPU',
          vramMb: metalBudgetMb,
          vramGb: Math.round((metalBudgetMb / 1024) * 10) / 10,
          vendor: 'apple',
          dedicated: true,
          unifiedMemory: true,
        });
      }
    }
  }

  gpus.sort((a, b) => {
    if (a.dedicated !== b.dedicated) return a.dedicated ? -1 : 1;
    return b.vramMb - a.vramMb;
  });
  return gpus;
}

async function detectDiskFreeGb(): Promise<{ freeDiskGb: number; totalDiskGb: number }> {
  const probeDir = process.env.PAIJO_USER_DATA || process.env.PAIJO_EXE_DIR || os.homedir();
  try {
    const resolved = fs.existsSync(probeDir) ? probeDir : path.parse(process.cwd()).root;
    const stats = await fs.promises.statfs(resolved);
    const bsize = Number(stats.bsize) || 4096;
    const freeBytes = Number(stats.bavail) * bsize;
    const totalBytes = Number(stats.blocks) * bsize;
    return {
      freeDiskGb: Math.round((freeBytes / 1024 ** 3) * 10) / 10,
      totalDiskGb: Math.round((totalBytes / 1024 ** 3) * 10) / 10,
    };
  } catch {
    return { freeDiskGb: 0, totalDiskGb: 0 };
  }
}

let cachedGpuList: { expiresAt: number; gpus: GpuDeviceInfo[] } | null = null;
let cachedDiskStats: { expiresAt: number; stats: { freeDiskGb: number; totalDiskGb: number } } | null = null;

export async function scanDesktopHardware(forceRefresh = false): Promise<DesktopHardwareProfile> {
  const cpus = os.cpus();
  const cpuModel = String(cpus[0]?.model || 'CPU Desktop').trim();
  const cpuCores = Math.max(1, cpus.length || 1);

  const totalBytes = os.totalmem();
  const freeBytes = os.freemem();
  const usedBytes = Math.max(0, totalBytes - freeBytes);

  const totalRamMb = Math.round(totalBytes / (1024 * 1024));
  const freeRamMb = Math.round(freeBytes / (1024 * 1024));
  const usedRamMb = Math.round(usedBytes / (1024 * 1024));

  const totalRamGb = Math.round((totalBytes / 1024 ** 3) * 10) / 10;
  const freeRamGb = Math.round((freeBytes / 1024 ** 3) * 10) / 10;
  const usedRamGb = Math.round((usedBytes / 1024 ** 3) * 10) / 10;
  const ramUsagePct =
    totalBytes > 0 ? Math.min(100, Math.max(0, Math.round((usedBytes / totalBytes) * 100))) : 0;

  let gpus: GpuDeviceInfo[];
  if (!forceRefresh && cachedGpuList && cachedGpuList.expiresAt > Date.now()) {
    gpus = cachedGpuList.gpus;
  } else {
    gpus = await detectGpus();
    cachedGpuList = { expiresAt: Date.now() + 90_000, gpus };
  }

  let diskStats: { freeDiskGb: number; totalDiskGb: number };
  if (!forceRefresh && cachedDiskStats && cachedDiskStats.expiresAt > Date.now()) {
    diskStats = cachedDiskStats.stats;
  } else {
    diskStats = await detectDiskFreeGb();
    cachedDiskStats = { expiresAt: Date.now() + 30_000, stats: diskStats };
  }

  const primaryGpu = gpus[0];
  return {
    scannedAt: Date.now(),
    platform: process.platform,
    arch: process.arch,
    cpuModel,
    cpuCores,
    totalRamMb,
    freeRamMb,
    usedRamMb,
    totalRamGb,
    freeRamGb,
    usedRamGb,
    ramUsagePct,
    gpus,
    primaryGpuName: primaryGpu?.name || 'Grafis Terintegrasi / CPU',
    primaryGpuVendor: primaryGpu?.vendor || 'other',
    primaryGpuArchitecture: primaryGpu?.architecture || 'cpu-integrated',
    supportedGpuBackends: primaryGpu?.supportedBackends || ['cpu'],
    vramMb: primaryGpu?.vramMb || 0,
    vramGb: primaryGpu?.vramGb || 0,
    hasDedicatedGpu: Boolean(primaryGpu?.dedicated),
    freeDiskGb: diskStats.freeDiskGb,
    totalDiskGb: diskStats.totalDiskGb,
  };
}

function findInstalledModelMatch(tier: LocalAiTierSpec, installedModels: string[]): string | undefined {
  if (tier.id === 'tier_instant_builtin') return 'paijo-story-builtin';
  if (!installedModels.length) return undefined;
  const lowerList = installedModels.map((m) => ({ raw: m, low: m.toLowerCase() }));

  for (const example of tier.exampleModels) {
    const family = example.toLowerCase().split(':')[0];
    const sizeHint = example.toLowerCase().split(':')[1]?.replace(/-.*/, '') || '';
    const exact = lowerList.find((m) => m.low === example.toLowerCase());
    if (exact) return exact.raw;
    const partial = lowerList.find(
      (m) => m.low.includes(family) && (!sizeHint || m.low.includes(sizeHint))
    );
    if (partial) return partial.raw;
  }
  return undefined;
}

export function evaluateHardwareTiers(
  hw: DesktopHardwareProfile,
  ramCapPct: RamCapPercent,
  installedModels: string[] = []
): EvaluatedLocalAiTier[] {
  const maxAllowedRamGb = (ramCapPct / 100) * hw.totalRamGb;
  const headroomRamGb = Math.max(0, Math.round((maxAllowedRamGb - hw.usedRamGb) * 10) / 10);

  return LOCAL_AI_TIER_CATALOG.map((tier) => {
    const installedMatch = findInstalledModelMatch(tier, installedModels);

    if (tier.id === 'tier_instant_builtin') {
      return {
        ...tier,
        compatibility: 'optimal',
        compatibilityLabel: 'Optimal · Siap Kapan Saja',
        reason: 'Berjalan instan di CPU tanpa membebani RAM maupun VRAM GPU.',
        installedMatch,
      };
    }

    if (hw.totalRamGb < tier.minTotalRamGb - 0.5) {
      return {
        ...tier,
        compatibility: 'heavy',
        compatibilityLabel: 'Terlalu Berat',
        reason: `Butuh minimal ~${tier.minTotalRamGb} GB RAM sistem (perangkat Anda ${hw.totalRamGb} GB).`,
        installedMatch,
      };
    }

    const ramLimitExceeded =
      ramCapPct === 100 ? hw.ramUsagePct >= 99 && hw.freeRamGb < 0.7 : hw.ramUsagePct >= ramCapPct;
    if (ramLimitExceeded) {
      return {
        ...tier,
        compatibility: 'heavy',
        compatibilityLabel: `Melewati Plafon ${ramCapPct}%`,
        reason: `RAM sedang terpakai ${hw.ramUsagePct}% (batas ${ramCapPct}%). Tutup aplikasi lain atau pakai Bawaan / Cloud.`,
        installedMatch,
      };
    }

    // Special check for reference 16 GB RAM + 4 GB VRAM tier
    if (tier.id === 'tier_optimal_16g_4g') {
      const hasEnoughGpu = hw.vramGb >= 3.5;
      const enoughHeadroom = headroomRamGb >= 3.0;
      if (hasEnoughGpu && enoughHeadroom) {
        return {
          ...tier,
          compatibility: 'optimal',
          compatibilityLabel: 'Optimal · Cocok Spek 16GB/4GB',
          reason: `GPU ${hw.vramGb} GB VRAM & headroom RAM ${headroomRamGb} GB sangat ideal di bawah plafon ${ramCapPct}%.`,
          installedMatch,
        };
      }
      if (hw.totalRamGb >= 14 && enoughHeadroom) {
        return {
          ...tier,
          compatibility: 'limited',
          compatibilityLabel: 'Bisa Jalan (CPU/Hybrid)',
          reason: hasEnoughGpu
            ? `Sisa RAM sebelum plafon ${ramCapPct}% tinggal ${headroomRamGb} GB; konteks dikecilkan agar tetap lancar.`
            : `VRAM GPU (${hw.vramGb} GB) di bawah 4 GB; dijalankan di RAM dengan pembatasan layer & thread.`,
          installedMatch,
        };
      }
      return {
        ...tier,
        compatibility: 'heavy',
        compatibilityLabel: 'Headroom RAM Ketat',
        reason: `Sisa ruang aman di bawah plafon ${ramCapPct}% hanya ${headroomRamGb} GB. Pilih Mode Ringan 3B atau Cloud.`,
        installedMatch,
      };
    }

    if (tier.id === 'tier_compact_3b') {
      if (headroomRamGb >= 2.2 || hw.vramGb >= 2.0) {
        return {
          ...tier,
          compatibility: 'optimal',
          compatibilityLabel: 'Optimal · Hemat RAM',
          reason: `Ringan untuk ${hw.totalRamGb} GB RAM & menjaga pemakaian di bawah batas ${ramCapPct}%.`,
          installedMatch,
        };
      }
      return {
        ...tier,
        compatibility: 'limited',
        compatibilityLabel: 'Bisa Jalan (Terbatas)',
        reason: `Ruang bebas sebelum batas ${ramCapPct}% ketat (${headroomRamGb} GB); gunakan konteks pendek.`,
        installedMatch,
      };
    }

    // tier_pro_14b
    if (hw.totalRamGb >= 24 && hw.vramGb >= 7.5 && headroomRamGb >= 6.5) {
      return {
        ...tier,
        compatibility: 'optimal',
        compatibilityLabel: 'Optimal · Workstation Pro',
        reason: `RAM ${hw.totalRamGb} GB & VRAM ${hw.vramGb} GB memadai untuk model 12B–14B.`,
        installedMatch,
      };
    }
    if (hw.totalRamGb >= 22 && headroomRamGb >= 5.5) {
      return {
        ...tier,
        compatibility: 'limited',
        compatibilityLabel: 'Bisa Jalan (Lambat di CPU)',
        reason: `VRAM ${hw.vramGb} GB di bawah 8 GB; inferensi akan lebih lambat karena memakai RAM utama.`,
        installedMatch,
      };
    }
    return {
      ...tier,
      compatibility: 'heavy',
      compatibilityLabel: 'Terlalu Berat',
      reason: `Disarankan >= 24 GB RAM & >= 8 GB VRAM. Untuk 16 GB + 4 GB VRAM gunakan Mode 3 Standar Optimal.`,
      installedMatch,
    };
  });
}

export function computeResourceBudget(
  hw: DesktopHardwareProfile,
  ramCapPct: RamCapPercent,
  tierId: LocalAiTierId,
  modelName = ''
): ResourceBudget {
  const maxAllowedRamGb = Math.round((ramCapPct / 100) * hw.totalRamGb * 10) / 10;
  const safeHeadroomRamGb = Math.max(0, Math.round((maxAllowedRamGb - hw.usedRamGb) * 10) / 10);
  const fullPowerMode = ramCapPct === 100;
  const isOverRamCap = fullPowerMode ? hw.ramUsagePct >= 99 && hw.freeRamGb < 0.7 : hw.ramUsagePct >= ramCapPct;

  // At 100% limit allow all CPU cores; otherwise leave 1-2 threads for UI & compositor smoothness
  const maxSafeThreads = fullPowerMode
    ? hw.cpuCores
    : hw.cpuCores <= 2
      ? hw.cpuCores
      : hw.cpuCores <= 4
        ? hw.cpuCores - 1
        : Math.max(3, Math.min(hw.cpuCores - 2, Math.floor(hw.cpuCores * 0.72)));

  // Detect model parameter scale hint if user typed custom Ollama model
  const lowerModel = modelName.toLowerCase();
  const isLargeModel = /\b(12b|13b|14b|27b|32b|70b)\b/.test(lowerModel) || tierId === 'tier_pro_14b';
  const isSmallModel =
    /\b(1b|1\.5b|2b|3b)\b/.test(lowerModel) || tierId === 'tier_compact_3b';

  // Multi-vendor / multi-architecture GPU backend selection + layer offload calibration
  const primaryGpu = hw.gpus[0];
  const gpuVram = hw.vramGb;
  const preferredGpuBackend: GpuComputeBackend = !primaryGpu
    ? 'cpu'
    : primaryGpu.vendor === 'apple' || (hw.platform === 'darwin' && hw.arch === 'arm64')
      ? 'metal'
      : primaryGpu.vendor === 'nvidia' && hw.platform !== 'darwin'
        ? 'cuda'
        : primaryGpu.supportedBackends?.includes('vulkan')
          ? 'vulkan'
          : primaryGpu.supportedBackends?.[0] || 'cpu';

  let recommendedNumGpu = 0;
  const gpuUsableForOffload = Boolean(
    primaryGpu &&
      (hw.hasDedicatedGpu || gpuVram >= 1.5 || primaryGpu.unifiedMemory)
  );
  if (gpuUsableForOffload) {
    if (gpuVram >= 10) {
      recommendedNumGpu = fullPowerMode ? 50 : 45;
    } else if (gpuVram >= 7.5) {
      recommendedNumGpu = isLargeModel ? (fullPowerMode ? 36 : 30) : fullPowerMode ? 45 : 40;
    } else if (gpuVram >= 3.5) {
      recommendedNumGpu = isLargeModel
        ? fullPowerMode ? 18 : 14
        : isSmallModel
          ? fullPowerMode ? 36 : 32
          : fullPowerMode ? 28 : 24;
    } else if (gpuVram >= 1.8) {
      recommendedNumGpu = isSmallModel ? (fullPowerMode ? 28 : 22) : fullPowerMode ? 16 : 12;
    } else if (gpuVram >= 0.9 || primaryGpu.unifiedMemory) {
      // Integrated APU / Apple / Intel Iris Xe shared memory offload for tiny/small models
      recommendedNumGpu = isSmallModel ? (fullPowerMode ? 18 : 12) : 8;
    }
  }

  const gpuExecutionMode: ResourceBudget['gpuExecutionMode'] =
    recommendedNumGpu >= 32
      ? 'gpu_full'
      : recommendedNumGpu > 0
        ? 'gpu_hybrid'
        : 'cpu_only';

  // Context window calibrated to RAM limit (80–100%)
  let recommendedNumCtx = 3072;
  if (tierId === 'tier_instant_builtin') {
    recommendedNumCtx = 2048;
  } else if (safeHeadroomRamGb < (fullPowerMode ? 1.5 : 2.2)) {
    recommendedNumCtx = 2048;
  } else if (isLargeModel && hw.totalRamGb >= 24 && safeHeadroomRamGb >= (fullPowerMode ? 5.5 : 7)) {
    recommendedNumCtx = 4096;
  } else if (isSmallModel) {
    recommendedNumCtx = safeHeadroomRamGb >= (fullPowerMode ? 2.6 : 3.5) ? 3072 : 2048;
  } else {
    recommendedNumCtx = safeHeadroomRamGb >= (fullPowerMode ? 3.2 : 4.2) ? 3584 : 2560;
  }

  const needsExternalLlm = tierId !== 'tier_instant_builtin';
  let preFlightBlocked = false;
  let blockReason: string | undefined;

  if (needsExternalLlm) {
    if (isOverRamCap) {
      preFlightBlocked = true;
      blockReason = `Pemakaian RAM saat ini ${hw.ramUsagePct}% sudah mencapai batas ${ramCapPct}% (${hw.usedRamGb}/${hw.totalRamGb} GB). Gunakan AI Bawaan Ringan atau beralih ke AI Cloud agar perangkat tetap stabil.`;
    } else if (fullPowerMode && hw.freeRamGb < 0.7) {
      preFlightBlocked = true;
      blockReason = `Sisa RAM fisik tinggal ${hw.freeRamGb} GB (< 0.7 GB). Kosongkan sedikit memori agar model LLM lokal tidak crash.`;
    } else if (!fullPowerMode && safeHeadroomRamGb < 1.3) {
      preFlightBlocked = true;
      blockReason = `Sisa ruang RAM di bawah batas ${ramCapPct}% tinggal ${safeHeadroomRamGb} GB. Tidak cukup aman untuk memuat model LLM lokal tanpa mengganggu Windows (atau naikkan limit ke 100%).`;
    }
  }

  return {
    ramCapPct,
    maxAllowedRamGb,
    currentRamUsagePct: hw.ramUsagePct,
    currentUsedRamGb: hw.usedRamGb,
    safeHeadroomRamGb,
    maxSafeThreads,
    recommendedNumCtx,
    recommendedNumGpu,
    preferredGpuBackend,
    gpuExecutionMode,
    recommendedMaxOutputTokens: recommendedNumCtx <= 2048 ? 1800 : 2800,
    keepAlive: fullPowerMode ? '120s' : safeHeadroomRamGb < 4 ? '45s' : '90s',
    isOverRamCap,
    preFlightBlocked,
    blockReason,
  };
}

export function buildHardwareVerdict(
  hw: DesktopHardwareProfile,
  tiers: EvaluatedLocalAiTier[],
  ramCapPct: RamCapPercent
): HardwareCompatibilityVerdict {
  const proTier = tiers.find((t) => t.id === 'tier_pro_14b');
  const optimalTier = tiers.find((t) => t.id === 'tier_optimal_16g_4g');
  const compactTier = tiers.find((t) => t.id === 'tier_compact_3b');

  if (hw.totalRamGb < 7.5) {
    return {
      level: 'cloud_recommended',
      llmSupported: false,
      shouldRecommendCloud: true,
      recommendedTierId: 'tier_instant_builtin',
      headline: `RAM ${hw.totalRamGb} GB Kurang Memadai untuk LLM Lokal`,
      summary:
        'Untuk kualitas naskah terbaik tanpa membebani PC, disarankan menggunakan AI Cloud (API Key) atau Mode 1 Ultra-Ringan Bawaan.',
    };
  }

  if (ramCapPct < 100 && hw.ramUsagePct >= ramCapPct) {
    return {
      level: 'cloud_recommended',
      llmSupported: false,
      shouldRecommendCloud: true,
      recommendedTierId: 'tier_instant_builtin',
      headline: `Pemakaian RAM ${hw.ramUsagePct}% Mencapai Batas Aman (${ramCapPct}%)`,
      summary:
        'Agar komputer tetap lancar dipakai multitasking, AI Cloud atau AI Bawaan Instan disarankan sementara RAM masih padat (atau naikkan limit hingga 100%).',
    };
  }

  if (proTier?.compatibility === 'optimal') {
    return {
      level: 'local_llm_optimal',
      llmSupported: true,
      shouldRecommendCloud: false,
      recommendedTierId: 'tier_pro_14b',
      headline: `Perangkat Siap AI Lokal Maksimal (${hw.totalRamGb} GB RAM · ${hw.vramGb} GB VRAM)`,
      summary: `Seluruh opsi AI Lokal termasuk Mode Pro & Standar Optimal dapat berjalan lancar di bawah plafon RAM ${ramCapPct}%.`,
    };
  }

  if (optimalTier?.compatibility === 'optimal') {
    return {
      level: 'local_llm_optimal',
      llmSupported: true,
      shouldRecommendCloud: false,
      recommendedTierId: 'tier_optimal_16g_4g',
      headline: `Perangkat Memenuhi Patokan Optimal (${hw.totalRamGb} GB RAM · ${hw.vramGb} GB VRAM)`,
      summary: `AI Lokal Mode 3 Standar Optimal cocok untuk spek Anda dengan batas pemakaian RAM ${ramCapPct}% dan pembatasan thread/VRAM.`,
    };
  }

  if (compactTier?.compatibility !== 'heavy') {
    return {
      level: 'local_light_only',
      llmSupported: true,
      shouldRecommendCloud: false,
      recommendedTierId: 'tier_compact_3b',
      headline: `Siap untuk AI Lokal Ringan (${hw.totalRamGb} GB RAM · ${hw.vramGb} GB VRAM)`,
      summary:
        `Gunakan Mode 2 Model Ringkas 3B atau Mode 1 Bawaan agar RAM tetap aman di bawah batas ${ramCapPct}%. Untuk model lebih besar Anda juga dapat memakai AI Cloud.`,
    };
  }

  return {
    level: 'cloud_recommended',
    llmSupported: false,
    shouldRecommendCloud: true,
    recommendedTierId: 'tier_instant_builtin',
    headline: 'Sisa Ruang RAM Terbatas untuk LLM Lokal',
    summary:
      'Gunakan Mode 1 Ultra-Ringan Bawaan (0 MB model) atau aktifkan AI Cloud dengan API Key lokal Anda.',
  };
}

export interface LiveCpuTelemetry {
  usagePct: number;
  cores: number;
  model: string;
  loadAvg1m: number;
  processCpuPct: number;
}

export interface LiveRamTelemetry {
  usagePct: number;
  usedGb: number;
  totalGb: number;
  freeGb: number;
  processRssMb: number;
  ramCapPct: RamCapPercent;
  maxAllowedGb: number;
  safeHeadroomGb: number;
  isOverCap: boolean;
}

export interface LiveGpuTelemetry {
  name: string;
  vendor: GpuDeviceInfo['vendor'];
  dedicated: boolean;
  vramTotalGb: number;
  vramTotalMb: number;
  vramUsedMb: number | null;
  vramUsagePct: number | null;
  usagePct: number | null;
  temperatureC: number | null;
  sensorAvailable: boolean;
  sensorSource: 'nvidia-smi' | 'linux-drm' | 'windows-counter' | 'none';
}

export interface LiveHardwareTelemetry {
  timestamp: number;
  serverless: boolean;
  cpu: LiveCpuTelemetry;
  ram: LiveRamTelemetry;
  gpu: LiveGpuTelemetry;
  budget: {
    maxSafeThreads: number;
    recommendedNumCtx: number;
    recommendedNumGpu: number;
    preferredGpuBackend: GpuComputeBackend;
    gpuExecutionMode: 'gpu_full' | 'gpu_hybrid' | 'cpu_only';
    keepAlive: string;
    preFlightBlocked: boolean;
  };
}

interface CpuTickTotals {
  idle: number;
  total: number;
}

function readCpuTickTotals(): CpuTickTotals {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    const t = cpu.times;
    const sum = t.user + t.nice + t.sys + t.irq + t.idle;
    idle += t.idle;
    total += sum;
  }
  return { idle, total };
}

let prevCpuTicks: CpuTickTotals | null = null;
let prevProcessUsage: { ts: number; usage: NodeJS.CpuUsage } | null = null;
let lastComputedCpuPct = 0;
let lastComputedProcessCpuPct = 0;

interface LiveGpuSample {
  usagePct: number | null;
  vramUsedMb: number | null;
  vramTotalMb: number | null;
  temperatureC: number | null;
  sensorAvailable: boolean;
  sensorSource: 'nvidia-smi' | 'linux-drm' | 'windows-counter' | 'none';
}

let cachedLiveGpuSample: { expiresAt: number; sample: LiveGpuSample } | null = null;

async function probeGpuLiveMetrics(primaryGpu: GpuDeviceInfo | undefined): Promise<LiveGpuSample> {
  if (process.env.VERCEL) {
    return {
      usagePct: null,
      vramUsedMb: null,
      vramTotalMb: primaryGpu?.vramMb ?? null,
      temperatureC: null,
      sensorAvailable: false,
      sensorSource: 'none',
    };
  }

  if (cachedLiveGpuSample && cachedLiveGpuSample.expiresAt > Date.now()) {
    return cachedLiveGpuSample.sample;
  }

  // 1. NVIDIA live utilization, VRAM used & temperature
  if (!primaryGpu || primaryGpu.vendor === 'nvidia') {
    try {
      const { stdout } = await execFileAsync(
        'nvidia-smi',
        [
          '--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu',
          '--format=csv,noheader,nounits',
        ],
        { timeout: 850 }
      );
      const firstLine = String(stdout || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean);
      if (firstLine) {
        const [utilRaw, usedRaw, totalRaw, tempRaw] = firstLine.split(',').map((s) => s.trim());
        const usagePct = Number.isFinite(Number(utilRaw))
          ? Math.max(0, Math.min(100, Math.round(Number(utilRaw))))
          : null;
        const vramUsedMb = Number.isFinite(Number(usedRaw)) ? Math.max(0, Math.round(Number(usedRaw))) : null;
        const vramTotalMb = Number.isFinite(Number(totalRaw))
          ? Math.max(0, Math.round(Number(totalRaw)))
          : primaryGpu?.vramMb ?? null;
        const temperatureC = Number.isFinite(Number(tempRaw)) ? Math.round(Number(tempRaw)) : null;

        const sample: LiveGpuSample = {
          usagePct,
          vramUsedMb,
          vramTotalMb,
          temperatureC,
          sensorAvailable: usagePct !== null || vramUsedMb !== null,
          sensorSource: 'nvidia-smi',
        };
        cachedLiveGpuSample = { expiresAt: Date.now() + 950, sample };
        return sample;
      }
    } catch {
      // nvidia-smi unavailable
    }
  }

  // 2. Linux DRM sysfs metrics for AMD Radeon / Intel GPU
  if (process.platform === 'linux') {
    try {
      const busyPath = '/sys/class/drm/card0/device/gpu_busy_percent';
      const vramUsedPath = '/sys/class/drm/card0/device/mem_info_vram_used';
      const vramTotalPath = '/sys/class/drm/card0/device/mem_info_vram_total';
      const hasBusy = fs.existsSync(busyPath);
      const hasUsed = fs.existsSync(vramUsedPath);
      if (hasBusy || hasUsed) {
        const usagePct = hasBusy
          ? Math.max(0, Math.min(100, Math.round(Number(fs.readFileSync(busyPath, 'utf8').trim()))))
          : null;
        const vramUsedMb = hasUsed
          ? Math.round(Number(fs.readFileSync(vramUsedPath, 'utf8').trim()) / (1024 * 1024))
          : null;
        const vramTotalMb = fs.existsSync(vramTotalPath)
          ? Math.round(Number(fs.readFileSync(vramTotalPath, 'utf8').trim()) / (1024 * 1024))
          : primaryGpu?.vramMb ?? null;
        const sample: LiveGpuSample = {
          usagePct: Number.isFinite(usagePct as number) ? usagePct : null,
          vramUsedMb: Number.isFinite(vramUsedMb as number) ? vramUsedMb : null,
          vramTotalMb,
          temperatureC: null,
          sensorAvailable: usagePct !== null || vramUsedMb !== null,
          sensorSource: 'linux-drm',
        };
        cachedLiveGpuSample = { expiresAt: Date.now() + 1200, sample };
        return sample;
      }
    } catch {
      // Linux DRM live counters unavailable
    }
  }

  // 3. Windows Performance Counter fallback for AMD / Intel GPUs
  if (process.platform === 'win32') {
    try {
      const { stdout } = await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "(Get-Counter '\\GPU Engine(*)\\Utilization Percentage' -ErrorAction SilentlyContinue).CounterSamples | Measure-Object -Property CookedValue -Sum | Select-Object -ExpandProperty Sum",
        ],
        { timeout: 1400 }
      );
      const val = Number(String(stdout || '').trim());
      if (Number.isFinite(val)) {
        const sample: LiveGpuSample = {
          usagePct: Math.max(0, Math.min(100, Math.round(val))),
          vramUsedMb: null,
          vramTotalMb: primaryGpu?.vramMb ?? null,
          temperatureC: null,
          sensorAvailable: true,
          sensorSource: 'windows-counter',
        };
        cachedLiveGpuSample = { expiresAt: Date.now() + 1800, sample };
        return sample;
      }
    } catch {
      // GPU performance counter unavailable
    }
  }

  const emptySample: LiveGpuSample = {
    usagePct: null,
    vramUsedMb: null,
    vramTotalMb: primaryGpu?.vramMb ?? null,
    temperatureC: null,
    sensorAvailable: false,
    sensorSource: 'none',
  };
  cachedLiveGpuSample = { expiresAt: Date.now() + 3000, sample: emptySample };
  return emptySample;
}

export async function sampleLiveHardwareTelemetry(
  ramCapPct: RamCapPercent = 85,
  tierId: LocalAiTierId = 'tier_optimal_16g_4g'
): Promise<LiveHardwareTelemetry> {
  const cpus = os.cpus();
  const cpuCores = Math.max(1, cpus.length || 1);
  const cpuModel = String(cpus[0]?.model || 'CPU Desktop').trim();

  // Initialize baseline sample on very first probe
  if (!prevCpuTicks) {
    prevCpuTicks = readCpuTickTotals();
    await new Promise((r) => setTimeout(r, 75));
  }

  const nowCpu = readCpuTickTotals();
  const deltaTotal = nowCpu.total - prevCpuTicks.total;
  const deltaIdle = nowCpu.idle - prevCpuTicks.idle;
  if (deltaTotal > 0) {
    const busyPct = ((deltaTotal - deltaIdle) / deltaTotal) * 100;
    lastComputedCpuPct = Math.max(0, Math.min(100, Math.round(busyPct * 10) / 10));
    prevCpuTicks = nowCpu;
  }

  const nowTs = Date.now();
  const nowProc = process.cpuUsage();
  if (prevProcessUsage) {
    const elapsedUs = Math.max(1000, (nowTs - prevProcessUsage.ts) * 1000);
    const procUs =
      nowProc.user - prevProcessUsage.usage.user + (nowProc.system - prevProcessUsage.usage.system);
    const pct = (procUs / (elapsedUs * cpuCores)) * 100;
    lastComputedProcessCpuPct = Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
  }
  prevProcessUsage = { ts: nowTs, usage: nowProc };

  const hw = await scanDesktopHardware(false);
  const budget = computeResourceBudget(hw, ramCapPct, tierId);
  const primaryGpu = hw.gpus[0];
  const gpuLive = await probeGpuLiveMetrics(primaryGpu);

  const vramTotalMb = gpuLive.vramTotalMb ?? hw.vramMb;
  const vramUsagePct =
    gpuLive.vramUsedMb !== null && vramTotalMb > 0
      ? Math.max(0, Math.min(100, Math.round((gpuLive.vramUsedMb / vramTotalMb) * 1000) / 10))
      : null;

  const processRssMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  const loadAvg1m = Math.round((os.loadavg()[0] || 0) * 100) / 100;

  return {
    timestamp: nowTs,
    serverless: Boolean(process.env.VERCEL),
    cpu: {
      usagePct: lastComputedCpuPct,
      cores: cpuCores,
      model: cpuModel,
      loadAvg1m,
      processCpuPct: lastComputedProcessCpuPct,
    },
    ram: {
      usagePct: hw.ramUsagePct,
      usedGb: hw.usedRamGb,
      totalGb: hw.totalRamGb,
      freeGb: hw.freeRamGb,
      processRssMb,
      ramCapPct,
      maxAllowedGb: budget.maxAllowedRamGb,
      safeHeadroomGb: budget.safeHeadroomRamGb,
      isOverCap: budget.isOverRamCap,
    },
    gpu: {
      name: hw.primaryGpuName,
      vendor: hw.primaryGpuVendor,
      dedicated: hw.hasDedicatedGpu,
      vramTotalGb: hw.vramGb,
      vramTotalMb,
      vramUsedMb: gpuLive.vramUsedMb,
      vramUsagePct,
      usagePct: gpuLive.usagePct,
      temperatureC: gpuLive.temperatureC,
      sensorAvailable: gpuLive.sensorAvailable,
      sensorSource: gpuLive.sensorSource,
    },
    budget: {
      maxSafeThreads: budget.maxSafeThreads,
      recommendedNumCtx: budget.recommendedNumCtx,
      recommendedNumGpu: budget.recommendedNumGpu,
      preferredGpuBackend: budget.preferredGpuBackend,
      gpuExecutionMode: budget.gpuExecutionMode,
      keepAlive: budget.keepAlive,
      preFlightBlocked: budget.preFlightBlocked,
    },
  };
}

