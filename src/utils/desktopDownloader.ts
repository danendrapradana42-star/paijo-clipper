import { tActive } from '../i18n/translations';

export interface DesktopArtifactInfo {
  id: 'setup-exe' | 'portable-exe' | 'android-apk' | string;
  kind: 'installer' | 'portable' | 'android_apk';
  source?: 'local' | 'github' | 'firestore';
  version?: string;
  filename: string;
  sizeBytes: number;
  sha256?: string;
  downloadUrl: string;
  updatedAtMs?: number;
}

export const CHUNK_SIZE_BYTES = 8 * 1024 * 1024; // 8 MiB per request (safely below Cloud Run 32 MiB limit)

export function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export function formatTransferSpeed(bytesPerSec?: number): string {
  if (!bytesPerSec || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${Math.max(1, Math.round(bytesPerSec / 1024))} KB/s`;
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface ChunkedDownloadCallbacks {
  signal: AbortSignal;
  onProgress: (
    downloadedBytes: number,
    totalBytes: number,
    stage: 'downloading' | 'verifying',
    speedBytesPerSec?: number
  ) => void;
}

export async function downloadVerifiedChunkedExe(
  artifact: Pick<DesktopArtifactInfo, 'downloadUrl' | 'filename' | 'sizeBytes' | 'sha256'>,
  callbacks: ChunkedDownloadCallbacks
): Promise<void> {
  const totalSize = artifact.sizeBytes;
  if (!totalSize || totalSize <= 0) {
    window.location.assign(artifact.downloadUrl);
    return;
  }

  const segments: Array<{ index: number; start: number; end: number; expectedLen: number }> = [];
  for (let offset = 0, idx = 0; offset < totalSize; offset += CHUNK_SIZE_BYTES, idx++) {
    const end = Math.min(totalSize - 1, offset + CHUNK_SIZE_BYTES - 1);
    segments.push({ index: idx, start: offset, end, expectedLen: end - offset + 1 });
  }

  const parts: ArrayBuffer[] = new Array(segments.length);
  let downloadedBytes = 0;
  let nextSegIdx = 0;
  const startedAt = Date.now();
  let fellBackToFull = false;

  const workers = Math.min(4, segments.length);
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (true) {
        if (callbacks.signal.aborted) {
          throw new DOMException(tActive('utils.dlAborted'), 'AbortError');
        }
        if (fellBackToFull) return;
        const pos = nextSegIdx++;
        if (pos >= segments.length) return;
        const seg = segments[pos];

        let chunkBuf: ArrayBuffer | null = null;
        let lastErr: unknown = null;

        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const res = await fetch(artifact.downloadUrl, {
              method: 'GET',
              headers: {
                Range: `bytes=${seg.start}-${seg.end}`,
              },
              cache: 'no-store',
              signal: callbacks.signal,
            });

            if (res.status !== 206 && res.status !== 200) {
              throw new Error(`HTTP ${res.status}`);
            }

            const buf = await res.arrayBuffer();
            if (res.status === 200 && buf.byteLength === totalSize) {
              if (seg.index === 0) {
                fellBackToFull = true;
                parts.length = 1;
                parts[0] = buf;
                downloadedBytes = buf.byteLength;
                const elapsedSec = Math.max(0.25, (Date.now() - startedAt) / 1000);
                callbacks.onProgress(totalSize, totalSize, 'downloading', Math.round(downloadedBytes / elapsedSec));
                return;
              }
              chunkBuf = buf.slice(seg.start, seg.end + 1);
              break;
            }
            if (buf.byteLength !== seg.expectedLen) {
              throw new Error(tActive('utils.dlPartMismatch', { got: buf.byteLength, expected: seg.expectedLen }));
            }

            chunkBuf = buf;
            break;
          } catch (err) {
            if ((err as { name?: string })?.name === 'AbortError' || callbacks.signal.aborted) {
              throw err;
            }
            lastErr = err;
            await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
          }
        }

        if (!chunkBuf) {
          throw lastErr instanceof Error ? lastErr : new Error(tActive('utils.dlPartFail'));
        }

        parts[seg.index] = chunkBuf;
        downloadedBytes = Math.min(totalSize, downloadedBytes + seg.expectedLen);
        const elapsedSec = Math.max(0.25, (Date.now() - startedAt) / 1000);
        callbacks.onProgress(
          downloadedBytes,
          totalSize,
          'downloading',
          Math.round(downloadedBytes / elapsedSec)
        );
      }
    })
  );

  callbacks.onProgress(totalSize, totalSize, 'verifying');
  const mimeType = artifact.filename.toLowerCase().endsWith('.apk')
    ? 'application/vnd.android.package-archive'
    : 'application/vnd.microsoft.portable-executable';
  const finalBlob = new Blob(parts, {
    type: mimeType,
  });
  parts.length = 0;

  if (finalBlob.size !== totalSize) {
    throw new Error(tActive('utils.dlIncomplete', { got: finalBlob.size, total: totalSize }));
  }

  if (artifact.sha256 && typeof crypto !== 'undefined' && crypto.subtle) {
    const fullBuffer = await finalBlob.arrayBuffer();
    const actualHash = await computeSha256Hex(fullBuffer);
    if (actualHash.toLowerCase() !== artifact.sha256.toLowerCase()) {
      throw new Error(tActive('utils.dlShaFail'));
    }
  }

  const blobUrl = URL.createObjectURL(finalBlob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = artifact.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
}
