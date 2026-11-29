import { execFile, spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';
import { computeResourceBudget, scanDesktopHardware, type LocalAiTierId } from './desktopHardware';
import { getDesktopResourcePolicy } from './desktopVault';
import { downloadFastWithFallback } from './fastDownload';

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

function getLlamaCppAssetSuffixes(): string[] {
  if (process.platform === 'win32') {
    return process.arch === 'arm64' ? ['-bin-win-cpu-arm64.zip'] : ['-bin-win-cpu-x64.zip'];
  }
  if (process.platform === 'linux') {
    return process.arch === 'arm64' ? ['-bin-ubuntu-arm64.tar.gz'] : ['-bin-ubuntu-x64.tar.gz'];
  }
  if (process.platform === 'darwin') {
    return process.arch === 'arm64' ? ['-bin-macos-arm64.tar.gz'] : ['-bin-macos-x64.tar.gz'];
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

export async function resolveLlamaServerCandidateUrls(): Promise<string[]> {
  const suffixes = getLlamaCppAssetSuffixes();
  if (suffixes.length === 0) return [];

  const urls: string[] = [];
  const releases = await fetchRecentLlamaReleases();
  for (const suffix of suffixes) {
    for (const rel of releases) {
      const match = rel.assets.find((a) => a.name.endsWith(suffix));
      if (match?.url) urls.push(match.url);
    }
  }
  for (const tag of LLAMA_PINNED_FALLBACK_TAGS) {
    for (const suffix of suffixes) {
      urls.push(`https://github.com/ggml-org/llama.cpp/releases/download/${tag}/llama-${tag}${suffix}`);
    }
  }
  return Array.from(new Set(urls));
}

export async function installEmbeddedLlamaEngine(opts: {
  maxConnections: number;
  signal: AbortSignal;
  validateUrl?: (u: string) => void;
  onProgress: (receivedBytes: number, totalBytes: number, pct: number, speedBps: number) => void;
}): Promise<string> {
  const existing = resolveLlamaServerCommand();
  if (existing) return existing;

  const candidateUrls = await resolveLlamaServerCandidateUrls();
  if (candidateUrls.length === 0) {
    throw new Error('Platform ini belum mendukung mesin llama.cpp otomatis.');
  }

  const binDir = path.resolve(resolveManagedBinDirForLlm());
  const llamaDir = path.resolve(binDir, 'llama');
  await fs.promises.mkdir(llamaDir, { recursive: true });

  if (process.platform === 'win32') {
    const tmpZip = path.join(os.tmpdir(), `paijo-llama-${Date.now()}.zip`);
    try {
      await downloadFastWithFallback(candidateUrls, {
        destPath: tmpZip,
        signal: opts.signal,
        headers: { 'User-Agent': 'PaijoClip-AddonBundle-Installer' },
        minBytes: 4_000_000,
        maxConnections: opts.maxConnections,
        validateUrl: opts.validateUrl,
        onProgress: (prog) => {
          opts.onProgress(prog.receivedBytes, prog.totalBytes, Math.min(92, prog.pct), prog.speedBytesPerSec);
        },
      });
      const zipBuf = await fs.promises.readFile(tmpZip);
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
      opts.onProgress(zipBuf.length, zipBuf.length, 100, 0);
      return serverExe;
    } finally {
      await fs.promises.rm(tmpZip, { force: true }).catch(() => {});
    }
  }

  const tmpTar = path.join(os.tmpdir(), `paijo-llama-${Date.now()}.tar.gz`);
  try {
    await downloadFastWithFallback(candidateUrls, {
      destPath: tmpTar,
      signal: opts.signal,
      headers: { 'User-Agent': 'PaijoClip-AddonBundle-Installer' },
      minBytes: 4_000_000,
      maxConnections: opts.maxConnections,
      validateUrl: opts.validateUrl,
      onProgress: (prog) => {
        opts.onProgress(prog.receivedBytes, prog.totalBytes, Math.min(92, prog.pct), prog.speedBytesPerSec);
      },
    });
    const { stdout: listing } = await execFileAsync('tar', ['-tzf', tmpTar], { timeout: 15_000 });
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
      ? ['-xzf', tmpTar, '--strip-components=1', '-C', llamaDir]
      : ['-xzf', tmpTar, '-C', llamaDir];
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
    const st = await fs.promises.stat(tmpTar).catch(() => null);
    opts.onProgress(st?.size || 0, st?.size || 0, 100, 0);
    return serverBin;
  } finally {
    await fs.promises.rm(tmpTar, { force: true }).catch(() => {});
  }
}

interface ActiveEmbeddedServer {
  proc: ChildProcess;
  port: number;
  endpoint: string;
  modelPath: string;
  modelAlias: string;
  idleTimer?: NodeJS.Timeout;
}

let activeServer: ActiveEmbeddedServer | null = null;
let startServerLock: Promise<{ endpoint: string; model: string }> | null = null;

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
  return {
    available: Boolean(enginePath && models.length > 0),
    enginePath,
    running,
    endpoint: running && activeServer ? activeServer.endpoint : EMBEDDED_LLAMA_ENDPOINT,
    activeModel: running && activeServer ? activeServer.modelAlias : models[0]?.alias,
    models,
  };
}

export async function ensureEmbeddedLlamaServerRunning(opts?: {
  tierId?: LocalAiTierId;
  preferredModel?: string;
  numCtx?: number;
  numThread?: number;
  numGpu?: number;
}): Promise<{ endpoint: string; model: string }> {
  if (process.env.VERCEL) {
    throw new Error('Mesin LLM mandiri hanya tersedia pada aplikasi Desktop.');
  }

  const doEnsure = async (): Promise<{ endpoint: string; model: string }> => {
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
          return { endpoint: activeServer.endpoint, model: activeServer.modelAlias };
        }
      } catch {
        // restart stale server below
      }
    }

    await stopEmbeddedLlamaServer();

    const hw = await scanDesktopHardware(false);
    const budget = computeResourceBudget(hw, policy.ramCapPct, targetTier, chosen.alias);
    const numCtx = Math.max(1536, Math.round(opts?.numCtx || budget.recommendedNumCtx));
    const numThread = Math.max(1, Math.round(opts?.numThread || budget.maxSafeThreads));
    const numGpu = Math.max(0, Math.round(opts?.numGpu ?? 0));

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
      String(numGpu),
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
      stderrTail = `${stderrTail}${String(chunk || '')}`.slice(-1200);
    });

    const serverEntry: ActiveEmbeddedServer = {
      proc,
      port,
      endpoint: baseEndpoint,
      modelPath: chosen.path,
      modelAlias: chosen.alias,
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
          return { endpoint: baseEndpoint, model: chosen.alias };
        }
      } catch {
        // still loading GGUF into memory
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    await stopEmbeddedLlamaServer();
    throw new Error('Waktu tunggu memuat model LLM lokal habis. Gunakan AI Bawaan CPU atau API Key.');
  };

  if (startServerLock) {
    return startServerLock;
  }
  startServerLock = doEnsure().finally(() => {
    startServerLock = null;
  });
  return startServerLock;
}
