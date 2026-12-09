import crypto from 'node:crypto';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import {
  computeResourceBudget,
  scanDesktopHardware,
  type DesktopHardwareProfile,
  type GpuComputeBackend,
  type LocalAiTierId,
} from './desktopHardware';
import { getDesktopResourcePolicy } from './desktopVault';
import { downloadFastWithFallback, formatSpeedText } from './fastDownload';

const execFileAsync = promisify(execFile);

export const EMBEDDED_LLAMA_ENDPOINT = 'embedded://paijo-llama';

export interface EmbeddedGgufModelSpec {
  tierId: Exclude<LocalAiTierId, 'tier_instant_builtin'>;
  alias: string;
  fileName: string;
  minBytes: number;
  sizeLabel: string;
  urls: string[];
}

export const EMBEDDED_GGUF_SPECS: Record<
  Exclude<LocalAiTierId, 'tier_instant_builtin'>,
  EmbeddedGgufModelSpec
> = {
  tier_compact_3b: {
    tierId: 'tier_compact_3b',
    alias: 'qwen2.5:3b',
    fileName: 'Qwen2.5-3B-Instruct-Q4_K_M.gguf',
    minBytes: 1_750_000_000,
    sizeLabel: '~1.9 GB (Mandiri)',
    urls: [
      'https://huggingface.co/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q4_K_M.gguf',
      'https://hf-mirror.com/bartowski/Qwen2.5-3B-Instruct-GGUF/resolve/main/Qwen2.5-3B-Instruct-Q4_K_M.gguf',
      'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
    ],
  },
  tier_optimal_16g_4g: {
    tierId: 'tier_optimal_16g_4g',
    alias: 'gemma3:4b',
    fileName: 'gemma-3-4b-it-Q4_K_M.gguf',
    minBytes: 2_200_000_000,
    sizeLabel: '~2.5 GB (Mandiri)',
    urls: [
      'https://huggingface.co/unsloth/gemma-3-4b-it-GGUF/resolve/main/gemma-3-4b-it-Q4_K_M.gguf',
      'https://hf-mirror.com/unsloth/gemma-3-4b-it-GGUF/resolve/main/gemma-3-4b-it-Q4_K_M.gguf',
      'https://huggingface.co/bartowski/google_gemma-3-4b-it-GGUF/resolve/main/google_gemma-3-4b-it-Q4_K_M.gguf',
    ],
  },
  tier_pro_14b: {
    tierId: 'tier_pro_14b',
    alias: 'qwen2.5:14b',
    fileName: 'Qwen2.5-14B-Instruct-Q4_K_M.gguf',
    minBytes: 8_200_000_000,
    sizeLabel: '~9.0 GB (Mandiri)',
    urls: [
      'https://huggingface.co/bartowski/Qwen2.5-14B-Instruct-GGUF/resolve/main/Qwen2.5-14B-Instruct-Q4_K_M.gguf',
      'https://hf-mirror.com/bartowski/Qwen2.5-14B-Instruct-GGUF/resolve/main/Qwen2.5-14B-Instruct-Q4_K_M.gguf',
    ],
  },
};

export interface InstalledGgufModel {
  alias: string;
  fileName: string;
  path: string;
  sizeBytes: number;
}

export interface EmbeddedLlmStatus {
  available: boolean;
  enginePath?: string;
  running: boolean;
  endpoint: string;
  activeModel?: string;
  models: InstalledGgufModel[];
  backendUsed?: GpuComputeBackend;
  gpuDevices?: string[];
  gpuOffloadLayers?: number;
  usedGpu?: boolean;
  gpuFallbackReason?: string;
}

export interface LlamaBackendCapabilities {
  backends: GpuComputeBackend[];
  primaryBackend: GpuComputeBackend;
  devices: string[];
  supportsGpu: boolean;
  probedAt: number;
}

export interface HardwareOptimizationReport {
  status: 'gpu_optimized' | 'cpu_fallback_with_notice' | 'cpu_only_no_gpu';
  platformArch: string;
  gpuDetected: boolean;
  gpuName: string;
  gpuVendor: string;
  gpuArchitecture: string;
  vramGb: number;
  activeComputeBackend: GpuComputeBackend;
  availableGpuBackends: GpuComputeBackend[];
  recommendedNumGpu: number;
  maxSafeThreads: number;
  recommendedNumCtx: number;
  llamaServerInstalled: boolean;
  llamaSupportsGpu: boolean;
  attemptedSteps: string[];
  userNotice: string;
}

const LLAMA_PINNED_FALLBACK_TAGS = ['b12843', 'b12842', 'b12840'] as const;

let llamaReleasesCache: {
  expiresAt: number;
  releases: Array<{ tag: string; assets: Array<{ name: string; url: string }> }>;
} | null = null;

function resolveBaseSearchDirs(): string[] {
  return [
    process.env.PAIJO_USER_DATA || '',
    process.env.PAIJO_EXE_DIR || '',
    process.env.PAIJO_RESOURCES_DIR || '',
    process.env.PAIJO_APP_ROOT || '',
    process.cwd(),
  ].filter(Boolean);
}

export function resolveManagedBinDirForLlm(): string {
  const base =
    process.env.PAIJO_USER_DATA ||
    process.env.PAIJO_EXE_DIR ||
    process.env.PAIJO_APP_ROOT ||
    process.cwd();
  return path.join(base, 'bin');
}

function buildLlamaServerSpawnEnv(cmd: string): NodeJS.ProcessEnv {
  const cmdDir = path.isAbsolute(cmd) || cmd.includes(path.sep) ? path.dirname(path.resolve(cmd)) : '';
  if (!cmdDir) return process.env;
  if (process.platform === 'linux') {
    const prev = process.env.LD_LIBRARY_PATH ? `:${process.env.LD_LIBRARY_PATH}` : '';
    return { ...process.env, LD_LIBRARY_PATH: `${cmdDir}${prev}` };
  }
  if (process.platform === 'darwin') {
    const prev = process.env.DYLD_LIBRARY_PATH ? `:${process.env.DYLD_LIBRARY_PATH}` : '';
    return { ...process.env, DYLD_LIBRARY_PATH: `${cmdDir}${prev}` };
  }
  return process.env;
}

export function resolveLlamaServerCommand(): string | null {
  if (process.env.VERCEL) return null;
  const exeName = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  const candidates: string[] = [];
  for (const dir of resolveBaseSearchDirs()) {
    candidates.push(
      path.join(dir, 'bin', 'llama', exeName),
      path.join(dir, 'llama', exeName),
      path.join(dir, 'bin', exeName),
      path.join(dir, exeName)
    );
  }
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) {
        return c;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function getGgufSpecForTier(tierId: LocalAiTierId): EmbeddedGgufModelSpec | null {
  if (tierId === 'tier_instant_builtin') return null;
  return EMBEDDED_GGUF_SPECS[tierId] || null;
}

export function findExactGgufModelPath(fileName: string): string | null {
  const clean = path.basename(String(fileName || '').trim());
  if (!clean) return null;
  for (const dir of resolveBaseSearchDirs()) {
    for (const candidate of [
      path.join(dir, 'bin', 'models', clean),
      path.join(dir, 'models', clean),
    ]) {
      try {
        if (
          fs.existsSync(candidate) &&
          fs.statSync(candidate).isFile() &&
          fs.statSync(candidate).size > 100_000_000
        ) {
          return candidate;
        }
      } catch {
        // ignore
      }
    }
  }
  return null;
}

function mapGgufFilenameToAlias(fileName: string): string {
  const lower = fileName.toLowerCase();
  for (const spec of Object.values(EMBEDDED_GGUF_SPECS)) {
    if (spec.fileName.toLowerCase() === lower) {
      return spec.alias;
    }
  }
  return fileName.replace(/\.gguf$/i, '');
}

export function listInstalledGgufModels(): InstalledGgufModel[] {
  const found: InstalledGgufModel[] = [];
  const seenFiles = new Set<string>();

  for (const dir of resolveBaseSearchDirs()) {
    for (const modelsDir of [path.join(dir, 'bin', 'models'), path.join(dir, 'models')]) {
      try {
        if (!fs.existsSync(modelsDir)) continue;
        const entries = fs.readdirSync(modelsDir, { withFileTypes: true });
        for (const ent of entries) {
          if (!ent.isFile() || !ent.name.toLowerCase().endsWith('.gguf')) continue;
          const lower = ent.name.toLowerCase();
          if (seenFiles.has(lower)) continue;
          const full = path.join(modelsDir, ent.name);
          const stat = fs.statSync(full);
          if (stat.size <= 100_000_000) continue;
          seenFiles.add(lower);
          found.push({
            alias: mapGgufFilenameToAlias(ent.name),
            fileName: ent.name,
            path: full,
            sizeBytes: stat.size,
          });
        }
      } catch {
        // ignore
      }
    }
  }
  return found;
}

export interface RankedLlamaAssetPlan {
  backend: GpuComputeBackend;
  suffixes: string[];
  pattern: RegExp;
  label: string;
}

export function getRankedLlamaAssetPlansForHardware(
  hw: Pick<DesktopHardwareProfile, 'platform' | 'arch' | 'gpus' | 'primaryGpuVendor'>
): RankedLlamaAssetPlan[] {
  const plat = hw.platform || process.platform;
  const cpuArch = hw.arch || process.arch;
  const hasAnyGpu = hw.gpus.length > 0;
  const hasNvidia = hw.gpus.some((g) => g.vendor === 'nvidia');
  const hasAmdOrIntel = hw.gpus.some((g) => g.vendor === 'amd' || g.vendor === 'intel');

  if (plat === 'win32') {
    if (cpuArch === 'arm64') {
      return [
        {
          backend: 'opencl',
          suffixes: ['-bin-win-opencl-arm64.zip'],
          pattern: /win.*opencl.*arm64\.zip$/i,
          label: 'Windows ARM64 OpenCL GPU',
        },
        {
          backend: 'cpu',
          suffixes: ['-bin-win-cpu-arm64.zip'],
          pattern: /win.*cpu.*arm64\.zip$/i,
          label: 'Windows ARM64 CPU',
        },
      ];
    }

    const plans: RankedLlamaAssetPlan[] = [];
    // Vulkan on Windows is self-contained (links system vulkan-1.dll) and works across NVIDIA, AMD, and Intel GPUs!
    // For NVIDIA, also list CUDA 12.x alongside Vulkan fallback (Vulkan first if user has mixed/missing CUDA Toolkit, CUDA if NVIDIA dedicated).
    if (hasNvidia) {
      plans.push({
        backend: 'vulkan',
        suffixes: ['-bin-win-vulkan-x64.zip'],
        pattern: /llama-.*-bin-win-vulkan-x64\.zip$/i,
        label: 'Windows x64 Vulkan GPU (NVIDIA/Multi-Vendor)',
      });
      plans.push({
        backend: 'cuda',
        suffixes: ['-bin-win-cuda-12.4-x64.zip', '-bin-win-cuda-cu12.4-x64.zip', '-bin-win-cuda-12.2-x64.zip'],
        pattern: /llama-.*-bin-win-cuda-(?:cu)?1[23]\.\d+-x64\.zip$/i,
        label: 'Windows x64 NVIDIA CUDA',
      });
    } else if (hasAnyGpu || hasAmdOrIntel) {
      plans.push({
        backend: 'vulkan',
        suffixes: ['-bin-win-vulkan-x64.zip'],
        pattern: /llama-.*-bin-win-vulkan-x64\.zip$/i,
        label: 'Windows x64 Vulkan GPU (AMD/Intel)',
      });
    }
    plans.push({
      backend: 'cpu',
      suffixes: ['-bin-win-cpu-x64.zip'],
      pattern: /llama-.*-bin-win-cpu-x64\.zip$/i,
      label: 'Windows x64 CPU AVX2',
    });
    return plans;
  }

  if (plat === 'darwin') {
    if (cpuArch === 'arm64') {
      return [
        {
          backend: 'metal',
          suffixes: ['-bin-macos-arm64.tar.gz'],
          pattern: /llama-.*-bin-macos-arm64\.tar\.gz$/i,
          label: 'macOS Apple Silicon Metal GPU',
        },
      ];
    }
    return [
      {
        backend: 'vulkan',
        suffixes: ['-bin-macos-x64.tar.gz'],
        pattern: /llama-.*-bin-macos-x64\.tar\.gz$/i,
        label: 'macOS x64',
      },
    ];
  }

  if (plat === 'linux') {
    if (cpuArch === 'arm64') {
      return [
        {
          backend: 'cpu',
          suffixes: ['-bin-ubuntu-arm64.tar.gz'],
          pattern: /llama-.*-bin-ubuntu-arm64\.tar\.gz$/i,
          label: 'Linux ARM64',
        },
      ];
    }
    const plans: RankedLlamaAssetPlan[] = [];
    if (hasAnyGpu) {
      plans.push({
        backend: 'vulkan',
        suffixes: ['-bin-ubuntu-vulkan-x64.tar.gz'],
        pattern: /llama-.*-bin-ubuntu-vulkan-x64\.tar\.gz$/i,
        label: 'Linux x64 Vulkan GPU (NVIDIA/AMD/Intel)',
      });
      if (hasNvidia) {
        plans.push({
          backend: 'cuda',
          suffixes: ['-bin-ubuntu-cuda-x64.tar.gz'],
          pattern: /llama-.*-bin-ubuntu-cuda.*x64\.tar\.gz$/i,
          label: 'Linux x64 NVIDIA CUDA',
        });
      }
      plans.push({
        backend: 'rocm',
        suffixes: ['-bin-ubuntu-rocm-x64.tar.gz'],
        pattern: /llama-.*-bin-ubuntu-rocm.*x64\.tar\.gz$/i,
        label: 'Linux x64 AMD ROCm GPU',
      });
    }
    plans.push({
      backend: 'cpu',
      suffixes: ['-bin-ubuntu-x64.tar.gz'],
      pattern: /llama-.*-bin-ubuntu-x64\.tar\.gz$/i,
      label: 'Linux x64 CPU',
    });
    return plans;
  }

  return [];
}

async function fetchRecentLlamaReleases(): Promise<
  Array<{ tag: string; assets: Array<{ name: string; url: string }> }>
> {
  if (llamaReleasesCache && llamaReleasesCache.expiresAt > Date.now()) {
    return llamaReleasesCache.releases;
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    try {
      const res = await fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=8', {
        headers: { 'User-Agent': 'PaijoClip-AddonBundle-Installer' },
        signal: ctrl.signal,
      });
      if (!res.ok) return llamaReleasesCache?.releases || [];
      const raw = (await res.json()) as Array<{
        tag_name?: string;
        draft?: boolean;
        assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
      }>;
      const releases = (Array.isArray(raw) ? raw : [])
        .filter((r) => !r.draft && Array.isArray(r.assets) && r.assets.length > 0)
        .map((r) => ({
          tag: String(r.tag_name || ''),
          assets: (r.assets || [])
            .filter((a) => a.name && a.browser_download_url && (a.size || 0) > 2_000_000)
            .map((a) => ({
              name: String(a.name),
              url: String(a.browser_download_url),
            })),
        }))
        .filter((r) => r.assets.length > 0);
      llamaReleasesCache = {
        expiresAt: Date.now() + 30 * 60 * 1000,
        releases,
      };
      return releases;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return llamaReleasesCache?.releases || [];
  }
}

export interface LlamaCandidateWithBackend {
  url: string;
  backend: GpuComputeBackend;
  label: string;
}

export async function resolveLlamaServerCandidatePlans(): Promise<LlamaCandidateWithBackend[]> {
  const hw = await scanDesktopHardware(false);
  const plans = getRankedLlamaAssetPlansForHardware(hw);
  if (plans.length === 0) return [];

  const candidates: LlamaCandidateWithBackend[] = [];
  const seen = new Set<string>();
  const releases = await fetchRecentLlamaReleases();

  const pushCandidate = (url: string, backend: GpuComputeBackend, label: string) => {
    const clean = url.trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    candidates.push({ url: clean, backend, label });
  };

  for (const plan of plans) {
    for (const rel of releases) {
      const match =
        rel.assets.find((a) => plan.suffixes.some((s) => a.name.endsWith(s))) ||
        rel.assets.find((a) => plan.pattern.test(a.name));
      if (match?.url) {
        pushCandidate(match.url, plan.backend, plan.label);
      }
    }
    for (const tag of LLAMA_PINNED_FALLBACK_TAGS) {
      for (const suffix of plan.suffixes) {
        pushCandidate(
          `https://github.com/ggml-org/llama.cpp/releases/download/${tag}/llama-${tag}${suffix}`,
          plan.backend,
          plan.label
        );
      }
    }
  }
  return candidates;
}

export async function resolveLlamaServerCandidateUrls(): Promise<string[]> {
  const plans = await resolveLlamaServerCandidatePlans();
  return plans.map((p) => p.url);
}

let cachedLlamaCapabilities: { cmd: string; caps: LlamaBackendCapabilities } | null = null;

function manifestPathForLlamaCmd(cmd: string): string {
  return path.join(path.dirname(path.resolve(cmd)), 'backend-manifest.json');
}

export async function probeInstalledLlamaCapabilities(
  cmdOverride?: string | null,
  forceRefresh = false
): Promise<LlamaBackendCapabilities> {
  const cmd = cmdOverride || resolveLlamaServerCommand();
  if (!cmd) {
    return {
      backends: ['cpu'],
      primaryBackend: 'cpu',
      devices: [],
      supportsGpu: false,
      probedAt: Date.now(),
    };
  }
  if (!forceRefresh && cachedLlamaCapabilities && cachedLlamaCapabilities.cmd === cmd) {
    return cachedLlamaCapabilities.caps;
  }

  let manifestBackend: GpuComputeBackend | null = null;
  try {
    const mf = manifestPathForLlamaCmd(cmd);
    if (fs.existsSync(mf)) {
      const parsed = JSON.parse(fs.readFileSync(mf, 'utf8')) as { backend?: GpuComputeBackend };
      if (parsed?.backend) manifestBackend = parsed.backend;
    }
  } catch {
    // ignore corrupt manifest
  }

  const backends = new Set<GpuComputeBackend>(['cpu']);
  const devices: string[] = [];

  try {
    const { stdout, stderr } = await execFileAsync(cmd, ['--list-devices'], {
      timeout: 2500,
      env: buildLlamaServerSpawnEnv(cmd),
    });
    const combined = `${stdout || ''}\n${stderr || ''}`;
    const lines = combined
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      if (/^(?:Available devices:|ggml_|CUDA\d*|Vulkan\d*|Metal|ROCm\d*|HIP\d*|OpenCL\d*|SYCL\d*)/i.test(line)) {
        if (/Available devices:/i.test(line)) continue;
        devices.push(line);
      }
      if (/\bcuda\b|\bcublas\b/i.test(line)) backends.add('cuda');
      if (/\bvulkan\b/i.test(line)) backends.add('vulkan');
      if (/\bmetal\b|\bapple\b/i.test(line)) backends.add('metal');
      if (/\brocm\b|\bhip\b/i.test(line)) backends.add('rocm');
      if (/\bopencl\b/i.test(line)) backends.add('opencl');
    }
  } catch {
    if (manifestBackend && manifestBackend !== 'cpu') {
      backends.add(manifestBackend);
    }
  }

  const orderedBackends: GpuComputeBackend[] = (
    ['cuda', 'metal', 'vulkan', 'rocm', 'opencl', 'cpu'] as GpuComputeBackend[]
  ).filter((b) => backends.has(b));
  const primaryBackend = orderedBackends.find((b) => b !== 'cpu') || 'cpu';
  const caps: LlamaBackendCapabilities = {
    backends: orderedBackends,
    primaryBackend,
    devices,
    supportsGpu: primaryBackend !== 'cpu',
    probedAt: Date.now(),
  };
  cachedLlamaCapabilities = { cmd, caps };
  return caps;
}

export async function installEmbeddedLlamaEngine(opts: {
  maxConnections: number;
  signal: AbortSignal;
  validateUrl?: (u: string) => void;
  forceUpgrade?: boolean;
  onProgress: (receivedBytes: number, totalBytes: number, pct: number, speedBps: number) => void;
}): Promise<string> {
  const existing = resolveLlamaServerCommand();
  if (existing && !opts.forceUpgrade) return existing;

  const candidatePlans = await resolveLlamaServerCandidatePlans();
  if (candidatePlans.length === 0) {
    throw new Error('Platform ini belum mendukung mesin llama.cpp otomatis.');
  }

  const binDir = path.resolve(resolveManagedBinDirForLlm());
  const llamaDir = path.resolve(binDir, 'llama');
  await fs.promises.mkdir(llamaDir, { recursive: true });

  let lastErr: unknown = null;
  for (const cand of candidatePlans) {
    if (opts.signal.aborted) {
      throw new Error('Unduhan dibatalkan.');
    }

    const isZip = cand.url.toLowerCase().endsWith('.zip');
    const tmpArchive = path.join(
      os.tmpdir(),
      `paijo-llama-${cand.backend}-${Date.now()}${isZip ? '.zip' : '.tar.gz'}`
    );

    try {
      await downloadFastWithFallback([cand.url], {
        destPath: tmpArchive,
        signal: opts.signal,
        headers: { 'User-Agent': 'PaijoClip-AddonBundle-Installer' },
        minBytes: 4_000_000,
        maxConnections: opts.maxConnections,
        validateUrl: opts.validateUrl,
        onProgress: (prog) => {
          opts.onProgress(prog.receivedBytes, prog.totalBytes, Math.min(92, prog.pct), prog.speedBytesPerSec);
        },
      });

      if (isZip) {
        const zipBuf = await fs.promises.readFile(tmpArchive);
        const zip = await JSZip.loadAsync(zipBuf);
        for (const name of Object.keys(zip.files)) {
          const entry = zip.files[name];
          if (entry.dir) continue;
          const base = path.basename(name);
          const lower = base.toLowerCase();
          if (!lower.endsWith('.dll') && lower !== 'llama-server.exe') continue;
          const dest = path.resolve(llamaDir, base);
          if (!dest.startsWith(llamaDir + path.sep)) continue;
          await fs.promises.writeFile(dest, await entry.async('nodebuffer'));
        }
        const serverExe = path.join(llamaDir, 'llama-server.exe');
        if (!fs.existsSync(serverExe)) {
          throw new Error('llama-server.exe tidak ditemukan di arsip unduhan.');
        }
        await execFileAsync(serverExe, ['--version'], {
          timeout: 4000,
          env: buildLlamaServerSpawnEnv(serverExe),
        });
        cachedLlamaCapabilities = null;
        const caps = await probeInstalledLlamaCapabilities(serverExe, true);
        if (cand.backend !== 'cpu' && !caps.supportsGpu && cand.backend === 'cuda') {
          // CUDA binary without local cudart/CUDA GPU -> try next candidate (Vulkan!)
          throw new Error('Binary CUDA tidak menemukan GPU/runtime CUDA aktif; beralih ke cermin Vulkan/CPU.');
        }
        await fs.promises.writeFile(
          manifestPathForLlamaCmd(serverExe),
          JSON.stringify({
            backend: caps.supportsGpu ? caps.primaryBackend : cand.backend,
            devices: caps.devices,
            url: cand.url,
            updatedAt: Date.now(),
          })
        );
        opts.onProgress(zipBuf.length, zipBuf.length, 100, 0);
        return serverExe;
      }

      const { stdout: listing } = await execFileAsync('tar', ['-tzf', tmpArchive], { timeout: 15_000 });
      const entries = String(listing || '')
        .split(/\r?\n/)
        .map((s) => s.trim().replace(/^\.\//, ''))
        .filter(Boolean);
      if (entries.some((e) => e.startsWith('/') || e.includes('..'))) {
        throw new Error('Arsip llama.cpp berisi path tidak aman.');
      }
      const topDirs = new Set(entries.map((e) => e.split('/')[0]).filter(Boolean));
      const stripSingleRoot = topDirs.size === 1 && entries.some((e) => e.includes('/'));
      const tarArgs = stripSingleRoot
        ? ['-xzf', tmpArchive, '--strip-components=1', '-C', llamaDir]
        : ['-xzf', tmpArchive, '-C', llamaDir];
      await execFileAsync('tar', tarArgs, { timeout: 30_000 });

      const serverBin = path.join(llamaDir, 'llama-server');
      if (!fs.existsSync(serverBin)) {
        throw new Error('Binary llama-server tidak ditemukan setelah ekstraksi.');
      }
      await fs.promises.chmod(serverBin, 0o755).catch(() => {});
      await execFileAsync(serverBin, ['--version'], {
        timeout: 4000,
        env: buildLlamaServerSpawnEnv(serverBin),
      });
      cachedLlamaCapabilities = null;
      const caps = await probeInstalledLlamaCapabilities(serverBin, true);
      await fs.promises.writeFile(
        manifestPathForLlamaCmd(serverBin),
        JSON.stringify({
          backend: caps.supportsGpu ? caps.primaryBackend : cand.backend,
          devices: caps.devices,
          url: cand.url,
          updatedAt: Date.now(),
        })
      );
      const st = await fs.promises.stat(tmpArchive).catch(() => null);
      opts.onProgress(st?.size || 0, st?.size || 0, 100, 0);
      return serverBin;
    } catch (err) {
      if (opts.signal.aborted) throw err;
      lastErr = err;
    } finally {
      await fs.promises.rm(tmpArchive, { force: true }).catch(() => {});
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error('Gagal memasang binary llama-server lokal.');
}

interface ActiveEmbeddedServer {
  proc: ChildProcess;
  port: number;
  endpoint: string;
  modelPath: string;
  modelAlias: string;
  backendUsed: GpuComputeBackend;
  gpuDevices: string[];
  gpuOffloadLayers: number;
  usedGpu: boolean;
  gpuFallbackReason?: string;
  idleTimer?: NodeJS.Timeout;
}

export interface EmbeddedServerEnsureResult {
  endpoint: string;
  model: string;
  usedGpu: boolean;
  backendUsed: GpuComputeBackend;
  gpuOffloadLayers: number;
  gpuFallbackReason?: string;
}

let activeServer: ActiveEmbeddedServer | null = null;
let startServerLock: Promise<EmbeddedServerEnsureResult> | null = null;

async function findFreeLoopbackPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('Gagal mencari port lokal kosong.')));
      }
    });
  });
}

function refreshIdleTimer(idleMs = 180_000) {
  if (!activeServer) return;
  if (activeServer.idleTimer) {
    clearTimeout(activeServer.idleTimer);
  }
  activeServer.idleTimer = setTimeout(() => {
    void stopEmbeddedLlamaServer();
  }, idleMs);
  activeServer.idleTimer.unref();
}

export async function stopEmbeddedLlamaServer(): Promise<void> {
  const current = activeServer;
  activeServer = null;
  if (!current) return;
  if (current.idleTimer) {
    clearTimeout(current.idleTimer);
  }
  try {
    if (!current.proc.killed) {
      current.proc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 800));
      if (!current.proc.killed && current.proc.exitCode === null) {
        current.proc.kill('SIGKILL');
      }
    }
  } catch {
    // ignore shutdown error
  }
}

function resolveModelForRequest(tierId?: LocalAiTierId, preferredModel?: string): InstalledGgufModel | null {
  const installed = listInstalledGgufModels();
  if (installed.length === 0) return null;

  const cleanPref = String(preferredModel || '').trim().toLowerCase();
  if (cleanPref) {
    const exact = installed.find(
      (m) => m.alias.toLowerCase() === cleanPref || m.fileName.toLowerCase() === cleanPref
    );
    if (exact) return exact;
    const partial = installed.find(
      (m) => m.alias.toLowerCase().includes(cleanPref) || m.fileName.toLowerCase().includes(cleanPref)
    );
    if (partial) return partial;
  }

  if (tierId && tierId !== 'tier_instant_builtin') {
    const spec = getGgufSpecForTier(tierId);
    if (spec) {
      const exactTier = installed.find(
        (m) => m.fileName.toLowerCase() === spec.fileName.toLowerCase()
      );
      if (exactTier) return exactTier;
    }
  }

  return installed[0];
}

export function getEmbeddedLlmStatus(): EmbeddedLlmStatus {
  const enginePath = resolveLlamaServerCommand() || undefined;
  const models = listInstalledGgufModels();
  const running = Boolean(activeServer && activeServer.proc.exitCode === null && !activeServer.proc.killed);
  const cachedCaps = enginePath && cachedLlamaCapabilities?.cmd === enginePath ? cachedLlamaCapabilities.caps : null;
  return {
    available: Boolean(enginePath && models.length > 0),
    enginePath,
    running,
    endpoint: running && activeServer ? activeServer.endpoint : EMBEDDED_LLAMA_ENDPOINT,
    activeModel: running && activeServer ? activeServer.modelAlias : models[0]?.alias,
    models,
    backendUsed: running && activeServer ? activeServer.backendUsed : cachedCaps?.primaryBackend,
    gpuDevices: running && activeServer ? activeServer.gpuDevices : cachedCaps?.devices,
    gpuOffloadLayers: running && activeServer ? activeServer.gpuOffloadLayers : undefined,
    usedGpu: running && activeServer ? activeServer.usedGpu : undefined,
    gpuFallbackReason: running && activeServer ? activeServer.gpuFallbackReason : undefined,
  };
}

export async function ensureEmbeddedLlamaServerRunning(opts?: {
  tierId?: LocalAiTierId;
  preferredModel?: string;
  numCtx?: number;
  numThread?: number;
  numGpu?: number;
}): Promise<EmbeddedServerEnsureResult> {
  if (process.env.VERCEL) {
    throw new Error('Mesin LLM mandiri hanya tersedia pada aplikasi Desktop.');
  }

  const doEnsure = async (): Promise<EmbeddedServerEnsureResult> => {
    const cmd = resolveLlamaServerCommand();
    if (!cmd) {
      throw new Error('Mesin LLM bawaan belum terpasang. Pasang lewat Kelengkapan Addon.');
    }

    const policy = getDesktopResourcePolicy();
    const targetTier = opts?.tierId || policy.selectedTierId;
    const chosen = resolveModelForRequest(targetTier, opts?.preferredModel);
    if (!chosen) {
      throw new Error('Model GGUF lokal belum terpasang. Unduh terlebih dahulu di Kelengkapan Addon.');
    }

    if (
      activeServer &&
      activeServer.proc.exitCode === null &&
      !activeServer.proc.killed &&
      activeServer.modelPath === chosen.path
    ) {
      try {
        const res = await fetch(`${activeServer.endpoint}/models`, {
          signal: AbortSignal.timeout(1200),
        });
        if (res.ok) {
          refreshIdleTimer();
          return {
            endpoint: activeServer.endpoint,
            model: activeServer.modelAlias,
            usedGpu: activeServer.usedGpu,
            backendUsed: activeServer.backendUsed,
            gpuOffloadLayers: activeServer.gpuOffloadLayers,
            gpuFallbackReason: activeServer.gpuFallbackReason,
          };
        }
      } catch {
        // restart stale server below
      }
    }

    await stopEmbeddedLlamaServer();

    const hw = await scanDesktopHardware(false);
    const budget = computeResourceBudget(hw, policy.ramCapPct, targetTier, chosen.alias);
    const caps = await probeInstalledLlamaCapabilities(cmd);
    const numCtx = Math.max(1536, Math.round(opts?.numCtx || budget.recommendedNumCtx));
    const numThread = Math.max(1, Math.round(opts?.numThread || budget.maxSafeThreads));
    const desiredGpuLayers = Math.max(0, Math.round(opts?.numGpu ?? budget.recommendedNumGpu));

    const tryLaunch = async (
      ngl: number
    ): Promise<{ endpoint: string; serverEntry: ActiveEmbeddedServer; stderrTail: string }> => {
      const port = await findFreeLoopbackPort();
      const baseEndpoint = `http://127.0.0.1:${port}/v1`;
      const args = [
        '-m',
        chosen.path,
        '--host',
        '127.0.0.1',
        '--port',
        String(port),
        '-c',
        String(numCtx),
        '-t',
        String(numThread),
        '-ngl',
        String(ngl),
        ...(ngl > 0 ? ['--flash-attn', 'auto'] : []),
        '--alias',
        chosen.alias,
        '--no-webui',
      ];

      const proc = spawn(cmd, args, {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
        env: buildLlamaServerSpawnEnv(cmd),
      });

      let stderrTail = '';
      proc.stderr?.on('data', (chunk) => {
        stderrTail = `${stderrTail}${String(chunk || '')}`.slice(-1800);
      });

      const backendUsed: GpuComputeBackend =
        ngl > 0 && caps.supportsGpu ? caps.primaryBackend : 'cpu';

      const serverEntry: ActiveEmbeddedServer = {
        proc,
        port,
        endpoint: baseEndpoint,
        modelPath: chosen.path,
        modelAlias: chosen.alias,
        backendUsed,
        gpuDevices: caps.devices,
        gpuOffloadLayers: ngl,
        usedGpu: ngl > 0 && caps.supportsGpu,
      };
      activeServer = serverEntry;

      proc.once('exit', () => {
        if (activeServer === serverEntry) {
          if (serverEntry.idleTimer) clearTimeout(serverEntry.idleTimer);
          activeServer = null;
        }
      });

      const startedAt = Date.now();
      const timeoutMs = 40_000;
      while (Date.now() - startedAt < timeoutMs) {
        if (proc.exitCode !== null || proc.killed) {
          activeServer = null;
          throw new Error(
            `Mesin LLM lokal berhenti mendadak (${stderrTail.trim().slice(-220) || `exit ${proc.exitCode}`}).`
          );
        }
        try {
          const probe = await fetch(`http://127.0.0.1:${port}/health`, {
            signal: AbortSignal.timeout(900),
          });
          if (probe.ok) {
            refreshIdleTimer();
            return { endpoint: baseEndpoint, serverEntry, stderrTail };
          }
        } catch {
          // still loading GGUF into memory
        }
        await new Promise((r) => setTimeout(r, 250));
      }

      await stopEmbeddedLlamaServer();
      throw new Error('Waktu tunggu memuat model LLM lokal habis.');
    };

    const initialNgl = caps.supportsGpu ? desiredGpuLayers : 0;
    let fallbackReason: string | undefined;

    if (!caps.supportsGpu && hw.gpus.length > 0 && desiredGpuLayers > 0) {
      fallbackReason =
        `GPU ${hw.primaryGpuName} terdeteksi, namun binary llama-server saat ini berjalan dalam mode CPU-only. Jalankan Optimalkan Hardware untuk memasang backend ${budget.preferredGpuBackend.toUpperCase()} / Vulkan.`;
    }

    try {
      const launched = await tryLaunch(initialNgl);
      const offloadedMatch = launched.stderrTail.match(/offloaded\s+(\d+)\/\d+\s+layers\s+to\s+GPU/i);
      const actualLayers = offloadedMatch ? Number(offloadedMatch[1]) : launched.serverEntry.gpuOffloadLayers;
      launched.serverEntry.gpuOffloadLayers = actualLayers;
      launched.serverEntry.usedGpu = actualLayers > 0 && caps.supportsGpu;
      if (fallbackReason) {
        launched.serverEntry.gpuFallbackReason = fallbackReason;
      }
      return {
        endpoint: launched.endpoint,
        model: chosen.alias,
        usedGpu: launched.serverEntry.usedGpu,
        backendUsed: launched.serverEntry.usedGpu ? launched.serverEntry.backendUsed : 'cpu',
        gpuOffloadLayers: actualLayers,
        gpuFallbackReason: fallbackReason,
      };
    } catch (gpuErr) {
      if (initialNgl <= 0) {
        throw gpuErr instanceof Error
          ? gpuErr
          : new Error('Gagal menyalakan model LLM lokal. Gunakan AI Bawaan CPU atau API Key.');
      }
      // Automatic fallback from GPU offload -> CPU optimized threads
      const errMsg = gpuErr instanceof Error ? gpuErr.message : String(gpuErr);
      fallbackReason = `Offload GPU (${caps.primaryBackend.toUpperCase()} · ${initialNgl} layer) gagal diinisialisasi (${errMsg}); otomatis dialihkan ke CPU (${numThread} thread).`;
      const cpuLaunched = await tryLaunch(0);
      cpuLaunched.serverEntry.usedGpu = false;
      cpuLaunched.serverEntry.backendUsed = 'cpu';
      cpuLaunched.serverEntry.gpuOffloadLayers = 0;
      cpuLaunched.serverEntry.gpuFallbackReason = fallbackReason;
      return {
        endpoint: cpuLaunched.endpoint,
        model: chosen.alias,
        usedGpu: false,
        backendUsed: 'cpu',
        gpuOffloadLayers: 0,
        gpuFallbackReason: fallbackReason,
      };
    }
  };

  if (startServerLock) {
    return startServerLock;
  }
  startServerLock = doEnsure().finally(() => {
    startServerLock = null;
  });
  return startServerLock;
}

// ---------- Direct Qwen2.5:3B GGUF Download, Verification & Management Utilities ----------

export interface GgufVerificationResult {
  valid: boolean;
  reason?: string;
  filePath?: string;
  fileName: string;
  sizeBytes: number;
  minBytes: number;
  version?: number;
  tensorCount?: number;
  kvCount?: number;
  fingerprint?: string;
  checkedAt: number;
}

export interface Qwen3bDownloadJobState {
  stage: 'idle' | 'downloading_engine' | 'downloading_model' | 'verifying' | 'done' | 'error' | 'cancelled';
  pct: number;
  receivedBytes: number;
  totalBytes: number;
  speedBytesPerSec?: number;
  speedText?: string;
  activeMirror?: string;
  error?: string;
  updatedAt: number;
}

export interface Qwen3bManagementStatus {
  alias: string;
  fileName: string;
  sizeLabel: string;
  minBytes: number;
  engineReady: boolean;
  enginePath?: string;
  modelInstalled: boolean;
  modelPath?: string;
  modelSizeBytes: number;
  running: boolean;
  endpoint: string;
  independentOfOllama: boolean;
  mirrors: string[];
  verification: GgufVerificationResult | null;
  downloadJob: Qwen3bDownloadJobState;
}

const ALLOWED_LLM_DOWNLOAD_HOSTS = new Set([
  'huggingface.co',
  'hf-mirror.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

export function validateSafeModelDownloadUrl(rawUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL unduhan model LLM tidak valid.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('URL unduhan model LLM wajib menggunakan protokol HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^169\.254\./.test(host)
  ) {
    throw new Error('Alamat jaringan privat/lokal tidak diizinkan untuk unduhan eksternal.');
  }
  const isAllowed =
    ALLOWED_LLM_DOWNLOAD_HOSTS.has(host) ||
    host.endsWith('.huggingface.co') ||
    host.endsWith('.hf.co') ||
    host.endsWith('.githubusercontent.com') ||
    host.endsWith('.hf-mirror.com');
  if (!isAllowed) {
    throw new Error(`Host unduhan model tidak terdaftar di allowlist: ${host}`);
  }
}

export async function verifyGgufFileIntegrity(
  filePath: string,
  minBytes = EMBEDDED_GGUF_SPECS.tier_compact_3b.minBytes
): Promise<GgufVerificationResult> {
  const checkedAt = Date.now();
  const cleanName = path.basename(filePath || EMBEDDED_GGUF_SPECS.tier_compact_3b.fileName);

  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile()) {
      return {
        valid: false,
        reason: 'Path target bukan berkas GGUF reguler.',
        filePath,
        fileName: cleanName,
        sizeBytes: 0,
        minBytes,
        checkedAt,
      };
    }

    if (stat.size < minBytes) {
      return {
        valid: false,
        reason: `Ukuran berkas GGUF tidak lengkap (${(stat.size / (1024 * 1024)).toFixed(1)} MB < ${(minBytes / (1024 * 1024)).toFixed(0)} MB).`,
        filePath,
        fileName: cleanName,
        sizeBytes: stat.size,
        minBytes,
        checkedAt,
      };
    }

    const fh = await fs.promises.open(filePath, 'r');
    try {
      const header = Buffer.alloc(24);
      const { bytesRead } = await fh.read(header, 0, 24, 0);
      if (bytesRead < 24 || header.subarray(0, 4).toString('ascii') !== 'GGUF') {
        return {
          valid: false,
          reason: 'Header magic GGUF tidak valid (bukan berkas GGUF yang sah).',
          filePath,
          fileName: cleanName,
          sizeBytes: stat.size,
          minBytes,
          checkedAt,
        };
      }

      const version = header.readUInt32LE(4);
      const tensorCountBig = header.readBigUInt64LE(8);
      const kvCountBig = header.readBigUInt64LE(16);

      if (version < 1 || version > 10) {
        return {
          valid: false,
          reason: `Versi format GGUF tidak didukung (${version}).`,
          filePath,
          fileName: cleanName,
          sizeBytes: stat.size,
          minBytes,
          version,
          checkedAt,
        };
      }

      if (tensorCountBig <= 0n || tensorCountBig > 500_000n || kvCountBig > 500_000n) {
        return {
          valid: false,
          reason: 'Metadata tensor atau key-value header GGUF korup.',
          filePath,
          fileName: cleanName,
          sizeBytes: stat.size,
          minBytes,
          version,
          checkedAt,
        };
      }

      const sampleSize = Math.min(4096, stat.size);
      const headChunk = Buffer.alloc(sampleSize);
      const midChunk = Buffer.alloc(sampleSize);
      const tailChunk = Buffer.alloc(sampleSize);
      const midOffset = Math.max(0, Math.floor(stat.size / 2 - sampleSize / 2));
      const tailOffset = Math.max(0, stat.size - sampleSize);

      await fh.read(headChunk, 0, sampleSize, 0);
      await fh.read(midChunk, 0, sampleSize, midOffset);
      await fh.read(tailChunk, 0, sampleSize, tailOffset);

      const fingerprint = crypto
        .createHash('sha256')
        .update(String(stat.size))
        .update(headChunk)
        .update(midChunk)
        .update(tailChunk)
        .digest('hex')
        .slice(0, 16);

      return {
        valid: true,
        filePath,
        fileName: cleanName,
        sizeBytes: stat.size,
        minBytes,
        version,
        tensorCount: Number(tensorCountBig),
        kvCount: Number(kvCountBig),
        fingerprint,
        checkedAt,
      };
    } finally {
      await fh.close().catch(() => {});
    }
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : 'Gagal membaca berkas GGUF.',
      filePath,
      fileName: cleanName,
      sizeBytes: 0,
      minBytes,
      checkedAt,
    };
  }
}

function resolveConfinedModelsDir(): string {
  const binDir = path.resolve(resolveManagedBinDirForLlm());
  return path.resolve(binDir, 'models');
}

function resolveConfinedQwen3bDestPath(): string {
  const modelsDir = resolveConfinedModelsDir();
  const dest = path.resolve(modelsDir, EMBEDDED_GGUF_SPECS.tier_compact_3b.fileName);
  if (!dest.startsWith(modelsDir + path.sep)) {
    throw new Error('Path tujuan bobot GGUF berada di luar direktori yang diizinkan.');
  }
  return dest;
}

let qwen3bAbortCtrl: AbortController | null = null;
let qwen3bLastVerification: GgufVerificationResult | null = null;
let qwen3bJobState: Qwen3bDownloadJobState = {
  stage: 'idle',
  pct: 0,
  receivedBytes: 0,
  totalBytes: 0,
  updatedAt: Date.now(),
};

export async function getQwen3bManagementStatus(opts?: {
  verify?: boolean;
}): Promise<Qwen3bManagementStatus> {
  const spec = EMBEDDED_GGUF_SPECS.tier_compact_3b;
  const embedded = getEmbeddedLlmStatus();
  const modelPath = findExactGgufModelPath(spec.fileName) || undefined;
  let modelSizeBytes = 0;

  if (modelPath) {
    try {
      modelSizeBytes = fs.statSync(modelPath).size;
    } catch {
      modelSizeBytes = 0;
    }
    if (
      opts?.verify ||
      !qwen3bLastVerification ||
      qwen3bLastVerification.filePath !== modelPath ||
      qwen3bLastVerification.sizeBytes !== modelSizeBytes
    ) {
      qwen3bLastVerification = await verifyGgufFileIntegrity(modelPath, spec.minBytes);
    }
  } else {
    qwen3bLastVerification = null;
  }

  return {
    alias: spec.alias,
    fileName: spec.fileName,
    sizeLabel: spec.sizeLabel,
    minBytes: spec.minBytes,
    engineReady: Boolean(embedded.enginePath),
    enginePath: embedded.enginePath,
    modelInstalled: Boolean(modelPath && (!qwen3bLastVerification || qwen3bLastVerification.valid)),
    modelPath,
    modelSizeBytes,
    running: embedded.running && embedded.activeModel === spec.alias,
    endpoint: embedded.endpoint,
    independentOfOllama: true,
    mirrors: [...spec.urls],
    verification: qwen3bLastVerification,
    downloadJob: { ...qwen3bJobState },
  };
}

export async function startQwen3bDirectDownload(opts?: {
  includeEngine?: boolean;
}): Promise<Qwen3bManagementStatus> {
  if (process.env.VERCEL) {
    throw new Error('Pengunduhan model GGUF mandiri hanya tersedia di aplikasi Desktop.');
  }

  if (
    qwen3bJobState.stage === 'downloading_engine' ||
    qwen3bJobState.stage === 'downloading_model' ||
    qwen3bJobState.stage === 'verifying'
  ) {
    return getQwen3bManagementStatus();
  }

  const spec = EMBEDDED_GGUF_SPECS.tier_compact_3b;
  const includeEngine = opts?.includeEngine !== false;
  const ctrl = new AbortController();
  qwen3bAbortCtrl = ctrl;

  qwen3bJobState = {
    stage: includeEngine && !resolveLlamaServerCommand() ? 'downloading_engine' : 'downloading_model',
    pct: 0,
    receivedBytes: 0,
    totalBytes: 0,
    speedBytesPerSec: 0,
    speedText: '',
    updatedAt: Date.now(),
  };

  void (async () => {
    const modelsDir = resolveConfinedModelsDir();
    const destPath = resolveConfinedQwen3bDestPath();
    const partPath = `${destPath}.part-${Date.now()}`;

    try {
      await fs.promises.mkdir(modelsDir, { recursive: true });

      if (includeEngine && !resolveLlamaServerCommand()) {
        qwen3bJobState = {
          ...qwen3bJobState,
          stage: 'downloading_engine',
          pct: 0,
          updatedAt: Date.now(),
        };
        await installEmbeddedLlamaEngine({
          maxConnections: 6,
          signal: ctrl.signal,
          validateUrl: validateSafeModelDownloadUrl,
          onProgress: (receivedBytes, totalBytes, pct, speedBps) => {
            qwen3bJobState = {
              stage: 'downloading_engine',
              pct: Math.round(pct * 0.12),
              receivedBytes,
              totalBytes,
              speedBytesPerSec: speedBps,
              speedText: speedBps > 0 ? formatSpeedText(speedBps) : '',
              updatedAt: Date.now(),
            };
          },
        });
      }

      const existingPath = findExactGgufModelPath(spec.fileName);
      if (existingPath) {
        qwen3bJobState = {
          ...qwen3bJobState,
          stage: 'verifying',
          pct: 96,
          updatedAt: Date.now(),
        };
        const existingCheck = await verifyGgufFileIntegrity(existingPath, spec.minBytes);
        qwen3bLastVerification = existingCheck;
        if (existingCheck.valid) {
          qwen3bJobState = {
            stage: 'done',
            pct: 100,
            receivedBytes: existingCheck.sizeBytes,
            totalBytes: existingCheck.sizeBytes,
            speedBytesPerSec: 0,
            speedText: '',
            updatedAt: Date.now(),
          };
          return;
        }
      }

      qwen3bJobState = {
        ...qwen3bJobState,
        stage: 'downloading_model',
        pct: includeEngine ? 12 : 0,
        updatedAt: Date.now(),
      };

      await downloadFastWithFallback(spec.urls, {
        destPath: partPath,
        signal: ctrl.signal,
        headers: { 'User-Agent': 'PaijoClip-Qwen3B-GGUF-Manager' },
        minBytes: spec.minBytes,
        maxConnections: 8,
        validateUrl: validateSafeModelDownloadUrl,
        onProgress: (prog) => {
          const base = includeEngine ? 12 : 0;
          const span = 84 - base;
          qwen3bJobState = {
            stage: 'downloading_model',
            pct: Math.min(94, Math.round(base + (prog.pct / 100) * span)),
            receivedBytes: prog.receivedBytes,
            totalBytes: prog.totalBytes,
            speedBytesPerSec: prog.speedBytesPerSec,
            speedText: prog.speedBytesPerSec > 0 ? formatSpeedText(prog.speedBytesPerSec) : '',
            activeMirror: prog.url,
            updatedAt: Date.now(),
          };
        },
      });

      qwen3bJobState = {
        ...qwen3bJobState,
        stage: 'verifying',
        pct: 96,
        speedBytesPerSec: 0,
        speedText: '',
        updatedAt: Date.now(),
      };

      const verified = await verifyGgufFileIntegrity(partPath, spec.minBytes);
      if (!verified.valid) {
        throw new Error(verified.reason || 'Verifikasi bobot GGUF gagal setelah pengunduhan.');
      }

      if (fs.existsSync(destPath)) {
        await fs.promises.rm(destPath, { force: true }).catch(() => {});
      }
      await fs.promises.rename(partPath, destPath);

      const finalVerification = await verifyGgufFileIntegrity(destPath, spec.minBytes);
      qwen3bLastVerification = finalVerification;
      if (!finalVerification.valid) {
        throw new Error(finalVerification.reason || 'Berkas GGUF akhir gagal verifikasi.');
      }

      qwen3bJobState = {
        stage: 'done',
        pct: 100,
        receivedBytes: finalVerification.sizeBytes,
        totalBytes: finalVerification.sizeBytes,
        speedBytesPerSec: 0,
        speedText: '',
        activeMirror: qwen3bJobState.activeMirror,
        updatedAt: Date.now(),
      };
    } catch (err) {
      await fs.promises.rm(partPath, { force: true }).catch(() => {});
      if (ctrl.signal.aborted) {
        qwen3bJobState = {
          ...qwen3bJobState,
          stage: 'cancelled',
          speedBytesPerSec: 0,
          speedText: '',
          updatedAt: Date.now(),
        };
      } else {
        qwen3bJobState = {
          ...qwen3bJobState,
          stage: 'error',
          speedBytesPerSec: 0,
          speedText: '',
          error: err instanceof Error ? err.message : String(err),
          updatedAt: Date.now(),
        };
      }
    } finally {
      if (qwen3bAbortCtrl === ctrl) {
        qwen3bAbortCtrl = null;
      }
    }
  })();

  return getQwen3bManagementStatus();
}

export async function cancelQwen3bDirectDownload(): Promise<Qwen3bManagementStatus> {
  if (qwen3bAbortCtrl) {
    qwen3bAbortCtrl.abort();
    qwen3bAbortCtrl = null;
  }
  qwen3bJobState = {
    ...qwen3bJobState,
    stage: 'cancelled',
    speedBytesPerSec: 0,
    speedText: '',
    updatedAt: Date.now(),
  };
  return getQwen3bManagementStatus();
}

export async function deleteQwen3bWeights(): Promise<Qwen3bManagementStatus> {
  const spec = EMBEDDED_GGUF_SPECS.tier_compact_3b;
  if (activeServer && activeServer.modelAlias === spec.alias) {
    await stopEmbeddedLlamaServer();
  }
  const allowedRoots = resolveBaseSearchDirs().map((dir) => path.resolve(dir));
  const candidates: string[] = [];
  for (const root of allowedRoots) {
    candidates.push(
      path.resolve(root, 'bin', 'models', spec.fileName),
      path.resolve(root, 'models', spec.fileName)
    );
  }
  for (const filePath of candidates) {
    const parent = path.dirname(filePath);
    if (!filePath.startsWith(parent + path.sep)) continue;
    await fs.promises.rm(filePath, { force: true }).catch(() => {});
    try {
      const entries = await fs.promises.readdir(parent);
      for (const entry of entries) {
        if (entry.startsWith(`${spec.fileName}.part-`)) {
          const partFull = path.resolve(parent, entry);
          if (partFull.startsWith(parent + path.sep)) {
            await fs.promises.rm(partFull, { force: true }).catch(() => {});
          }
        }
      }
    } catch {
      // ignore missing directory
    }
  }
  qwen3bLastVerification = null;
  qwen3bJobState = {
    stage: 'idle',
    pct: 0,
    receivedBytes: 0,
    totalBytes: 0,
    updatedAt: Date.now(),
  };
  return getQwen3bManagementStatus();
}

export async function startAndVerifyQwen3bStandalone(): Promise<{
  ok: boolean;
  endpoint: string;
  model: string;
  usedGpu: boolean;
  backendUsed: GpuComputeBackend;
  gpuOffloadLayers: number;
  gpuFallbackReason?: string;
  verification: GgufVerificationResult;
}> {
  const spec = EMBEDDED_GGUF_SPECS.tier_compact_3b;
  const modelPath = findExactGgufModelPath(spec.fileName);
  if (!modelPath) {
    throw new Error('Model Qwen2.5:3B GGUF belum terpasang. Unduh terlebih dahulu.');
  }
  const verification = await verifyGgufFileIntegrity(modelPath, spec.minBytes);
  qwen3bLastVerification = verification;
  if (!verification.valid) {
    throw new Error(verification.reason || 'Verifikasi file GGUF gagal.');
  }
  if (!resolveLlamaServerCommand()) {
    throw new Error('Mesin llama-server belum terpasang. Jalankan pengunduhan paket Qwen2.5:3B mandiri.');
  }
  const live = await ensureEmbeddedLlamaServerRunning({
    tierId: 'tier_compact_3b',
    preferredModel: spec.alias,
  });
  return {
    ok: true,
    endpoint: live.endpoint,
    model: live.model,
    usedGpu: live.usedGpu,
    backendUsed: live.backendUsed,
    gpuOffloadLayers: live.gpuOffloadLayers,
    gpuFallbackReason: live.gpuFallbackReason,
    verification,
  };
}

export async function optimizeDesktopHardwareForAi(opts?: {
  allowBinaryUpgrade?: boolean;
  tierId?: LocalAiTierId;
}): Promise<HardwareOptimizationReport> {
  const hw = await scanDesktopHardware(true);
  const policy = getDesktopResourcePolicy();
  const targetTier = opts?.tierId || policy.selectedTierId;
  const budget = computeResourceBudget(hw, policy.ramCapPct, targetTier, 'qwen2.5:3b');
  const attemptedSteps: string[] = [
    `Memindai arsitektur ${hw.platform}/${hw.arch} · CPU ${hw.cpuCores} core (${hw.cpuModel}) · RAM ${hw.usedRamGb}/${hw.totalRamGb} GB.`,
  ];

  const primaryGpu = hw.gpus[0];
  const gpuDetected = hw.gpus.length > 0;
  const gpuVendor = hw.primaryGpuVendor || 'other';
  const gpuArchitecture = hw.primaryGpuArchitecture || 'cpu-integrated';
  const availableBackends = hw.supportedGpuBackends || ['cpu'];

  if (gpuDetected) {
    attemptedSteps.push(
      `GPU terdeteksi: ${hw.primaryGpuName} (${gpuVendor.toUpperCase()} · ${gpuArchitecture} · ${hw.vramGb} GB VRAM · Backend: ${availableBackends.join(', ')}).`
    );
  } else {
    attemptedSteps.push('Tidak ditemukan GPU akselerasi terpisah; menyiapkan optimalisasi thread CPU.');
  }

  let llamaCmd = resolveLlamaServerCommand();
  let llamaCaps = await probeInstalledLlamaCapabilities(llamaCmd, true);

  if (gpuDetected && budget.recommendedNumGpu > 0 && llamaCmd && !llamaCaps.supportsGpu) {
    attemptedSteps.push(
      `Binary llama-server saat ini hanya mendukung CPU; diperlukan build GPU (${budget.preferredGpuBackend.toUpperCase()}/Vulkan).`
    );
    if (opts?.allowBinaryUpgrade) {
      try {
        await stopEmbeddedLlamaServer();
        const ctrl = new AbortController();
        llamaCmd = await installEmbeddedLlamaEngine({
          maxConnections: 8,
          signal: ctrl.signal,
          validateUrl: validateSafeModelDownloadUrl,
          forceUpgrade: true,
          onProgress: () => {},
        });
        llamaCaps = await probeInstalledLlamaCapabilities(llamaCmd, true);
        if (llamaCaps.supportsGpu) {
          attemptedSteps.push(
            `Berhasil meningkatkan llama-server ke mode akselerasi GPU (${llamaCaps.primaryBackend.toUpperCase()}).`
          );
        } else {
          attemptedSteps.push(
            'Binary llama-server diperbarui tetapi belum menemukan device GPU aktif; driver Vulkan/CUDA/Metal belum merespons.'
          );
        }
      } catch (err) {
        attemptedSteps.push(
          `Pembaruan otomatis binary GPU gagal (${err instanceof Error ? err.message : String(err)}); mempertahankan runtime CPU.`
        );
      }
    }
  } else if (gpuDetected && !llamaCmd && opts?.allowBinaryUpgrade) {
    try {
      const ctrl = new AbortController();
      llamaCmd = await installEmbeddedLlamaEngine({
        maxConnections: 8,
        signal: ctrl.signal,
        validateUrl: validateSafeModelDownloadUrl,
        onProgress: () => {},
      });
      llamaCaps = await probeInstalledLlamaCapabilities(llamaCmd, true);
      attemptedSteps.push(
        llamaCaps.supportsGpu
          ? `Mesin llama-server terpasang dengan akselerasi GPU (${llamaCaps.primaryBackend.toUpperCase()}).`
          : 'Mesin llama-server terpasang dalam mode CPU karena driver GPU belum mendukung offload.'
      );
    } catch (err) {
      attemptedSteps.push(
        `Pemasangan llama-server otomatis gagal (${err instanceof Error ? err.message : String(err)}).`
      );
    }
  }

  // Decide final status & user notice
  if (!gpuDetected) {
    return {
      status: 'cpu_only_no_gpu',
      platformArch: `${hw.platform}/${hw.arch}`,
      gpuDetected: false,
      gpuName: hw.primaryGpuName,
      gpuVendor,
      gpuArchitecture,
      vramGb: hw.vramGb,
      activeComputeBackend: 'cpu',
      availableGpuBackends: ['cpu'],
      recommendedNumGpu: 0,
      maxSafeThreads: budget.maxSafeThreads,
      recommendedNumCtx: budget.recommendedNumCtx,
      llamaServerInstalled: Boolean(llamaCmd),
      llamaSupportsGpu: false,
      attemptedSteps,
      userNotice: `Perangkat tidak memiliki GPU akselerasi terpisah; sistem otomatis mengoptimalkan ${budget.maxSafeThreads}/${hw.cpuCores} thread CPU untuk generasi naskah.`,
    };
  }

  const gpuReadyInRuntime = llamaCmd ? llamaCaps.supportsGpu : budget.recommendedNumGpu > 0;
  if (gpuReadyInRuntime && budget.recommendedNumGpu > 0) {
    const activeBackend: GpuComputeBackend =
      llamaCmd && llamaCaps.supportsGpu ? llamaCaps.primaryBackend : budget.preferredGpuBackend;
    attemptedSteps.push(
      `Konfigurasi offload diatur ke ${budget.recommendedNumGpu} layer pada backend ${activeBackend.toUpperCase()} (${hw.primaryGpuName}).`
    );
    return {
      status: 'gpu_optimized',
      platformArch: `${hw.platform}/${hw.arch}`,
      gpuDetected: true,
      gpuName: hw.primaryGpuName,
      gpuVendor,
      gpuArchitecture,
      vramGb: hw.vramGb,
      activeComputeBackend: activeBackend,
      availableGpuBackends: Array.from(new Set([...availableBackends, ...(llamaCaps.supportsGpu ? llamaCaps.backends : [])])),
      recommendedNumGpu: budget.recommendedNumGpu,
      maxSafeThreads: budget.maxSafeThreads,
      recommendedNumCtx: budget.recommendedNumCtx,
      llamaServerInstalled: Boolean(llamaCmd),
      llamaSupportsGpu: llamaCaps.supportsGpu,
      attemptedSteps,
      userNotice: `Akselerasi GPU aktif: ${hw.primaryGpuName} (${activeBackend.toUpperCase()} · ${budget.recommendedNumGpu} layer offload) siap dipakai untuk LLM lokal & video.`,
    };
  }

  return {
    status: 'cpu_fallback_with_notice',
    platformArch: `${hw.platform}/${hw.arch}`,
    gpuDetected: true,
    gpuName: hw.primaryGpuName,
    gpuVendor,
    gpuArchitecture,
    vramGb: hw.vramGb,
    activeComputeBackend: 'cpu',
    availableGpuBackends: availableBackends,
    recommendedNumGpu: 0,
    maxSafeThreads: budget.maxSafeThreads,
    recommendedNumCtx: budget.recommendedNumCtx,
    llamaServerInstalled: Boolean(llamaCmd),
    llamaSupportsGpu: false,
    attemptedSteps,
    userNotice: !llamaCmd
      ? `GPU ${hw.primaryGpuName} terdeteksi, namun runtime llama-server GPU (${budget.preferredGpuBackend.toUpperCase()}/Vulkan) belum terpasang. Klik Optimalkan GPU & Hardware atau unduh model Qwen2.5:3B untuk memakai GPU; sementara ini sistem memakai ${budget.maxSafeThreads} thread CPU.`
      : !llamaCaps.supportsGpu
        ? `GPU ${hw.primaryGpuName} terdeteksi, namun binary llama-server saat ini hanya berjalan CPU-only atau driver Vulkan/CUDA/ROCm belum merespons. Sistem otomatis mengoptimalkan ${budget.maxSafeThreads} thread CPU.`
        : `GPU ${hw.primaryGpuName} memiliki VRAM terbatas untuk model saat ini; sistem mengoptimalkan ${budget.maxSafeThreads} thread CPU dan mode hybrid agar stabil.`,
  };
}


