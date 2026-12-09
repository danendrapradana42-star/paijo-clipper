import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface FastDownloadProgress {
  receivedBytes: number;
  totalBytes: number;
  pct: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  connections: number;
  url?: string;
}

export interface FastDownloadResult {
  filePath: string;
  totalBytes: number;
  sha256?: string;
  headerSha256?: string;
  connectionsUsed: number;
}

export interface FastDownloadOptions {
  url: string;
  destPath: string;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  minBytes?: number;
  maxBytes?: number;
  expectedSha256?: string;
  requireExeHeader?: boolean;
  computeSha256?: boolean;
  maxConnections?: number;
  chunkSizeBytes?: number;
  validateUrl?: (url: string) => Promise<unknown> | unknown;
  onProgress?: (progress: FastDownloadProgress) => void;
}

export function formatSpeedText(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

export function formatEtaText(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath, { highWaterMark: 512 * 1024 });
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    rs.on('error', reject);
  });
}

export class SlidingSpeedTracker {
  private readonly startAt = Date.now();
  private totalBytes = 0;
  private readonly samples: Array<{ t: number; bytes: number }> = [];
  private readonly windowMs: number;

  constructor(windowMs = 2500) {
    this.windowMs = windowMs;
  }

  add(bytes: number): void {
    if (bytes <= 0) return;
    const now = Date.now();
    this.totalBytes += bytes;
    this.samples.push({ t: now, bytes });
    const cutoff = now - this.windowMs;
    while (this.samples.length > 0 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
  }

  subtract(bytes: number): void {
    if (bytes <= 0) return;
    this.totalBytes = Math.max(0, this.totalBytes - bytes);
  }

  getTotalBytes(): number {
    return this.totalBytes;
  }

  getSpeedBps(): number {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    while (this.samples.length > 0 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
    if (this.samples.length >= 2) {
      let sum = 0;
      for (const s of this.samples) sum += s.bytes;
      const spanMs = Math.max(250, now - this.samples[0].t);
      return Math.round((sum * 1000) / spanMs);
    }
    const elapsedMs = Math.max(250, now - this.startAt);
    return Math.round((this.totalBytes * 1000) / elapsedMs);
  }
}

async function fetchWithSafeRedirects(
  rawUrl: string,
  init: RequestInit,
  validateUrl?: (url: string) => Promise<unknown> | unknown
): Promise<{ res: Response; finalUrl: string }> {
  let currentUrl = rawUrl;
  if (validateUrl) await validateUrl(currentUrl);

  for (let hop = 0; hop <= 6; hop++) {
    const res = await fetch(currentUrl, {
      ...init,
      redirect: 'manual',
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) return { res, finalUrl: currentUrl };
      await res.body?.cancel().catch(() => {});
      const nextUrl = new URL(location, currentUrl).toString();
      if (validateUrl) await validateUrl(nextUrl);
      currentUrl = nextUrl;
      continue;
    }
    return { res, finalUrl: currentUrl };
  }
  throw new Error('Terlalu banyak pengalihan URL unduhan.');
}

interface ProbeInfo {
  finalUrl: string;
  totalBytes: number;
  supportsRange: boolean;
  headerSha256: string;
  initialFullResponse?: Response;
}

async function probeTarget(
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal | undefined,
  validateUrl?: (u: string) => Promise<unknown> | unknown
): Promise<ProbeInfo> {
  let finalUrl = url;
  let totalBytes = 0;
  let supportsRange = false;
  let headerSha256 = '';

  try {
    const { res, finalUrl: headFinal } = await fetchWithSafeRedirects(
      url,
      { method: 'HEAD', headers, signal },
      validateUrl
    );
    if (res.status === 404 || res.status === 410) {
      await res.body?.cancel().catch(() => {});
      throw new Error(`Server mengembalikan HTTP ${res.status}`);
    }
    if (res.ok) {
      finalUrl = headFinal;
      totalBytes = Number(res.headers.get('content-length') || '0') || 0;
      supportsRange = /bytes/i.test(res.headers.get('accept-ranges') || '');
      const hdrSha = res.headers.get('x-artifact-sha256');
      if (hdrSha) headerSha256 = hdrSha.trim().toLowerCase();
    }
    await res.body?.cancel().catch(() => {});
  } catch (err) {
    if (signal?.aborted) throw err;
    if (err instanceof Error && /Server mengembalikan HTTP (404|410)/.test(err.message)) {
      throw err;
    }
  }

  // If HEAD gave partial or ambiguous info, probe via Range: bytes=0-0 (also resolves CDN GET redirects)
  if (!supportsRange || totalBytes <= 0) {
    try {
      const { res, finalUrl: getFinal } = await fetchWithSafeRedirects(
        url,
        {
          method: 'GET',
          headers: { ...headers, Range: 'bytes=0-0' },
          signal,
        },
        validateUrl
      );
      if (res.status >= 400 && res.status !== 416) {
        await res.body?.cancel().catch(() => {});
        throw new Error(`Server mengembalikan HTTP ${res.status}`);
      }
      if (res.status === 206) {
        finalUrl = getFinal;
        supportsRange = true;
        const cr = res.headers.get('content-range') || '';
        const match = /\/(\d+)\s*$/i.exec(cr);
        if (match) {
          totalBytes = Number(match[1]) || totalBytes;
        }
        const hdrSha = res.headers.get('x-artifact-sha256');
        if (hdrSha && !headerSha256) headerSha256 = hdrSha.trim().toLowerCase();
        await res.body?.cancel().catch(() => {});
        return { finalUrl, totalBytes, supportsRange, headerSha256 };
      }
      if (res.ok && res.status === 200) {
        finalUrl = getFinal;
        const len = Number(res.headers.get('content-length') || '0') || 0;
        if (len > 0) totalBytes = len;
        supportsRange = /bytes/i.test(res.headers.get('accept-ranges') || '');
        const hdrSha = res.headers.get('x-artifact-sha256');
        if (hdrSha && !headerSha256) headerSha256 = hdrSha.trim().toLowerCase();
        if (!supportsRange) {
          // Reuse this already-open 200 OK stream immediately instead of opening a second request
          return { finalUrl, totalBytes, supportsRange: false, headerSha256, initialFullResponse: res };
        }
        await res.body?.cancel().catch(() => {});
        return { finalUrl, totalBytes, supportsRange, headerSha256 };
      }
      await res.body?.cancel().catch(() => {});
    } catch (err) {
      if (signal?.aborted) throw err;
      if (err instanceof Error && /Server mengembalikan HTTP \d+/.test(err.message)) {
        throw err;
      }
    }
  }

  return { finalUrl, totalBytes, supportsRange, headerSha256 };
}

function chooseAdaptivePlan(
  totalBytes: number,
  maxConnectionsCap?: number,
  chunkOverride?: number
): { connections: number; chunkSize: number } {
  let connections = 6;
  let chunkSize = 2 * 1024 * 1024;
  if (totalBytes >= 200 * 1024 * 1024) {
    connections = 10;
    chunkSize = 4 * 1024 * 1024;
  } else if (totalBytes >= 24 * 1024 * 1024) {
    connections = 8;
    chunkSize = 2 * 1024 * 1024;
  } else if (totalBytes >= 4 * 1024 * 1024) {
    connections = 6;
    chunkSize = 1 * 1024 * 1024;
  } else {
    connections = 2;
    chunkSize = 512 * 1024;
  }
  if (chunkOverride && chunkOverride >= 256 * 1024) {
    chunkSize = chunkOverride;
  }
  const totalChunks = Math.max(1, Math.ceil(totalBytes / chunkSize));
  const capped = Math.max(1, Math.min(maxConnectionsCap ?? 10, connections, totalChunks));
  return { connections: capped, chunkSize };
}

async function streamResponseToPath(
  res: Response,
  partPath: string,
  totalBytesHint: number,
  maxBytes: number | undefined,
  signal: AbortSignal | undefined,
  tracker: SlidingSpeedTracker,
  emitProgress: (force?: boolean) => void
): Promise<{ receivedBytes: number; totalBytes: number; headerSha256: string }> {
  const headerLen = Number(res.headers.get('content-length') || '0') || totalBytesHint;
  const headerSha256 = (res.headers.get('x-artifact-sha256') || '').trim().toLowerCase();
  const ws = fs.createWriteStream(partPath, { highWaterMark: 256 * 1024 });
  let received = 0;

  try {
    if (!res.body) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (maxBytes && buf.length > maxBytes) {
        throw new Error(`Ukuran file melebihi batas (${Math.round(maxBytes / (1024 * 1024))} MB).`);
      }
      await new Promise<void>((resolve, reject) => {
        ws.write(buf, (err) => (err ? reject(err) : resolve()));
      });
      received = buf.length;
      tracker.add(buf.length);
      emitProgress(true);
    } else {
      const reader = res.body.getReader();
      while (true) {
        if (signal?.aborted) {
          await reader.cancel().catch(() => {});
          throw new Error('Unduhan dibatalkan.');
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.length > 0) {
          received += value.length;
          if (maxBytes && received > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error(`Ukuran file melebihi batas (${Math.round(maxBytes / (1024 * 1024))} MB).`);
          }
          const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
          if (!ws.write(buf)) {
            await new Promise<void>((resolve, reject) => {
              const onDrain = () => {
                ws.off('error', onError);
                resolve();
              };
              const onError = (err: Error) => {
                ws.off('drain', onDrain);
                reject(err);
              };
              ws.once('drain', onDrain);
              ws.once('error', onError);
            });
          }
          tracker.add(buf.length);
          emitProgress(false);
        }
      }
    }
    await new Promise<void>((resolve, reject) => {
      ws.once('error', reject);
      ws.end(() => resolve());
    });
    return { receivedBytes: received, totalBytes: headerLen || received, headerSha256 };
  } catch (err) {
    try {
      ws.destroy();
    } catch {}
    throw err;
  }
}

export async function downloadFastToFile(opts: FastDownloadOptions): Promise<FastDownloadResult> {
  const headers: Record<string, string> = {
    'User-Agent': 'PaijoClip-FastDownloader/1.6',
    ...(opts.headers || {}),
  };

  const resolvedDir = path.resolve(path.dirname(opts.destPath));
  const resolvedDest = path.resolve(resolvedDir, path.basename(opts.destPath));
  if (!resolvedDest.startsWith(resolvedDir + path.sep)) {
    throw new Error('Lokasi file tujuan unduhan tidak valid.');
  }
  await fs.promises.mkdir(resolvedDir, { recursive: true });
  const partPath = `${resolvedDest}.part-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

  const tracker = new SlidingSpeedTracker(2500);
  let knownTotalBytes = 0;
  let activeConnections = 1;
  let lastEmitAt = 0;

  const emitProgress = (force = false) => {
    if (!opts.onProgress) return;
    const now = Date.now();
    if (!force && now - lastEmitAt < 120) return;
    lastEmitAt = now;
    const received = tracker.getTotalBytes();
    const speed = tracker.getSpeedBps();
    const pct =
      knownTotalBytes > 0
        ? Math.min(98, Math.max(2, Math.round((received / knownTotalBytes) * 98)))
        : received > 0
          ? 40
          : 2;
    const etaSeconds =
      knownTotalBytes > 0 && speed > 0 ? Math.max(0, (knownTotalBytes - received) / speed) : null;
    opts.onProgress({
      receivedBytes: received,
      totalBytes: knownTotalBytes,
      pct,
      speedBytesPerSec: speed,
      etaSeconds,
      connections: activeConnections,
      url: opts.url,
    });
  };

  try {
    const probe = await probeTarget(opts.url, headers, opts.signal, opts.validateUrl);
    knownTotalBytes = probe.totalBytes;
    let serverSha = (opts.expectedSha256 || probe.headerSha256 || '').trim().toLowerCase();

    if (opts.maxBytes && knownTotalBytes > opts.maxBytes) {
      await probe.initialFullResponse?.body?.cancel().catch(() => {});
      throw new Error(
        `Ukuran file (${Math.round(knownTotalBytes / (1024 * 1024))} MB) melebihi batas maksimum.`
      );
    }

    const canParallel =
      probe.supportsRange &&
      knownTotalBytes >= 1.5 * 1024 * 1024 &&
      !probe.initialFullResponse;

    if (canParallel) {
      const { connections, chunkSize } = chooseAdaptivePlan(
        knownTotalBytes,
        opts.maxConnections,
        opts.chunkSizeBytes
      );
      activeConnections = connections;

      const segments: Array<{ index: number; start: number; end: number }> = [];
      let cursor = 0;
      let idx = 0;
      while (cursor < knownTotalBytes) {
        const end = Math.min(knownTotalBytes - 1, cursor + chunkSize - 1);
        segments.push({ index: idx++, start: cursor, end });
        cursor = end + 1;
      }

      const rangeCtrl = new AbortController();
      const onExternalAbort = () => rangeCtrl.abort();
      if (opts.signal) {
        if (opts.signal.aborted) rangeCtrl.abort();
        else opts.signal.addEventListener('abort', onExternalAbort, { once: true });
      }

      const fh = await fs.promises.open(partPath, 'w+');
      let nextSegmentIdx = 0;
      let fallbackToSingle200: Response | null = null;
      let useOriginalUrl = false;

      const runWorker = async () => {
        while (true) {
          if (rangeCtrl.signal.aborted) {
            if (opts.signal?.aborted) throw new Error('Unduhan dibatalkan.');
            return;
          }
          const segPos = nextSegmentIdx++;
          if (segPos >= segments.length) return;
          const seg = segments[segPos];
          const expectedLen = seg.end - seg.start + 1;
          let lastErr: unknown = null;
          let completed = false;

          for (let attempt = 0; attempt < 3; attempt++) {
            let attemptBytes = 0;
            try {
              const targetUrl = useOriginalUrl ? opts.url : probe.finalUrl;
              const { res } = await fetchWithSafeRedirects(
                targetUrl,
                {
                  method: 'GET',
                  headers: {
                    ...headers,
                    Range: `bytes=${seg.start}-${seg.end}`,
                  },
                  signal: rangeCtrl.signal,
                },
                opts.validateUrl
              );

              if ((res.status === 401 || res.status === 403) && !useOriginalUrl && targetUrl !== opts.url) {
                await res.body?.cancel().catch(() => {});
                useOriginalUrl = true;
                continue;
              }

              // Server ignored Range and sent full 200 OK on chunk 0 -> switch seamlessly to single stream
              if (res.status === 200 && seg.start === 0 && !fallbackToSingle200) {
                fallbackToSingle200 = res;
                rangeCtrl.abort();
                return;
              }

              if (res.status !== 206 && res.status !== 200) {
                await res.body?.cancel().catch(() => {});
                throw new Error(`HTTP ${res.status}`);
              }

              let writeOffset = seg.start;
              if (!res.body) {
                const buf = Buffer.from(await res.arrayBuffer());
                if (res.status === 206 && buf.length !== expectedLen) {
                  throw new Error(`Ukuran bagian tidak lengkap (${buf.length}/${expectedLen}).`);
                }
                const slice = res.status === 200 ? buf.subarray(seg.start, seg.end + 1) : buf;
                await fh.write(slice, 0, slice.length, writeOffset);
                attemptBytes += slice.length;
                tracker.add(slice.length);
                emitProgress(false);
              } else if (res.status === 200 && seg.start > 0) {
                await res.body.cancel().catch(() => {});
                throw new Error('Server tidak mendukung permintaan Range paralel.');
              } else {
                const reader = res.body.getReader();
                while (true) {
                  if (rangeCtrl.signal.aborted) {
                    await reader.cancel().catch(() => {});
                    if (opts.signal?.aborted) throw new Error('Unduhan dibatalkan.');
                    return;
                  }
                  const { done, value } = await reader.read();
                  if (done) break;
                  if (value && value.length > 0) {
                    const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
                    await fh.write(buf, 0, buf.length, writeOffset);
                    writeOffset += buf.length;
                    attemptBytes += buf.length;
                    tracker.add(buf.length);
                    emitProgress(false);
                  }
                }
                if (attemptBytes !== expectedLen) {
                  throw new Error(`Ukuran bagian tidak cocok (${attemptBytes}/${expectedLen}).`);
                }
              }

              completed = true;
              break;
            } catch (err) {
              tracker.subtract(attemptBytes);
              if (opts.signal?.aborted) throw new Error('Unduhan dibatalkan.');
              if (rangeCtrl.signal.aborted && !opts.signal?.aborted) return;
              lastErr = err;
              await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
            }
          }

          if (!completed) {
            throw lastErr instanceof Error ? lastErr : new Error('Gagal mengunduh bagian file.');
          }
        }
      };

      try {
        await Promise.all(Array.from({ length: connections }, () => runWorker()));
      } catch (err) {
        await fh.close().catch(() => {});
        throw err;
      } finally {
        if (opts.signal) opts.signal.removeEventListener('abort', onExternalAbort);
      }

      await fh.close();

      if (fallbackToSingle200) {
        activeConnections = 1;
        tracker.subtract(tracker.getTotalBytes());
        await fs.promises.rm(partPath, { force: true }).catch(() => {});
        const single = await streamResponseToPath(
          fallbackToSingle200,
          partPath,
          knownTotalBytes,
          opts.maxBytes,
          opts.signal,
          tracker,
          emitProgress
        );
        knownTotalBytes = single.totalBytes;
        if (!serverSha && single.headerSha256) serverSha = single.headerSha256;
      }
    } else {
      activeConnections = 1;
      let res = probe.initialFullResponse;
      if (!res) {
        const fetched = await fetchWithSafeRedirects(
          probe.finalUrl || opts.url,
          { method: 'GET', headers, signal: opts.signal },
          opts.validateUrl
        );
        res = fetched.res;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        throw new Error(`Server mengembalikan HTTP ${res.status}`);
      }
      const single = await streamResponseToPath(
        res,
        partPath,
        knownTotalBytes,
        opts.maxBytes,
        opts.signal,
        tracker,
        emitProgress
      );
      knownTotalBytes = single.totalBytes;
      if (!serverSha && single.headerSha256) serverSha = single.headerSha256;
    }

    const stat = await fs.promises.stat(partPath);
    if (opts.minBytes && stat.size < opts.minBytes) {
      throw new Error(`File unduhan tidak lengkap (${stat.size} byte).`);
    }
    if (knownTotalBytes > 0 && stat.size !== knownTotalBytes) {
      throw new Error(`Ukuran file tidak cocok (${stat.size}/${knownTotalBytes} byte).`);
    }

    if (opts.requireExeHeader) {
      const hdr = Buffer.alloc(2);
      const fd = await fs.promises.open(partPath, 'r');
      try {
        const { bytesRead } = await fd.read(hdr, 0, 2, 0);
        if (bytesRead < 2 || hdr[0] !== 0x4d || hdr[1] !== 0x5a) {
          throw new Error('File yang diunduh bukan executable Windows (.exe) yang valid.');
        }
      } finally {
        await fd.close();
      }
    }

    let computedSha: string | undefined;
    if (serverSha || opts.computeSha256) {
      computedSha = await computeFileSha256(partPath);
      if (serverSha && computedSha !== serverSha) {
        throw new Error('Verifikasi checksum SHA-256 unduhan gagal.');
      }
    }

    await fs.promises.rm(resolvedDest, { force: true }).catch(() => {});
    await fs.promises.rename(partPath, resolvedDest);
    emitProgress(true);

    return {
      filePath: resolvedDest,
      totalBytes: stat.size,
      sha256: computedSha,
      headerSha256: serverSha || undefined,
      connectionsUsed: activeConnections,
    };
  } catch (err) {
    await fs.promises.rm(partPath, { force: true }).catch(() => {});
    throw err;
  }
}

export async function downloadFastWithFallback(
  candidateUrls: string[],
  opts: Omit<FastDownloadOptions, 'url'>
): Promise<FastDownloadResult> {
  const uniqueUrls = Array.from(
    new Set(candidateUrls.map((u) => String(u || '').trim()).filter(Boolean))
  );
  if (uniqueUrls.length === 0) {
    throw new Error('Tidak ada URL unduhan yang valid.');
  }
  let lastError: unknown = null;
  for (let i = 0; i < uniqueUrls.length; i++) {
    if (opts.signal?.aborted) {
      throw new Error('Unduhan dibatalkan.');
    }
    try {
      return await downloadFastToFile({
        ...opts,
        url: uniqueUrls[i],
      });
    } catch (err) {
      if (opts.signal?.aborted) throw err;
      lastError = err;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Semua server cermin unduhan gagal dijangkau.');
}

