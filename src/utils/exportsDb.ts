import type { ExportedClipRecord } from '../types/clipper';

const DB_NAME = 'paijoclip.persistent.v1';
const DB_VERSION = 1;
const EXPORTS_STORE = 'exports';

interface StoredExportEntry extends Omit<ExportedClipRecord, 'url'> {
  blob?: Blob;
}

function openExportsDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(EXPORTS_STORE)) {
          const store = db.createObjectStore(EXPORTS_STORE, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
          store.createIndex('projectId', 'projectId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveExportRecordToDb(
  record: ExportedClipRecord,
  blob?: Blob
): Promise<void> {
  const db = await openExportsDb();
  if (!db) return;
  try {
    let resolvedBlob = blob;
    if (!resolvedBlob && record.url) {
      try {
        const res = await fetch(record.url);
        resolvedBlob = await res.blob();
      } catch {
        // Store metadata only if blob fetch fails
      }
    }
    const entry: StoredExportEntry = {
      id: record.id,
      projectId: record.projectId,
      projectName: record.projectName,
      filename: record.filename,
      ext: record.ext,
      rangeText: record.rangeText,
      durationSec: record.durationSec,
      sizeBytes: record.sizeBytes,
      label: record.label,
      sourceLabel: record.sourceLabel,
      hook: record.hook,
      captionText: record.captionText,
      aspectRatio: record.aspectRatio,
      renderSpeedFactor: record.renderSpeedFactor,
      ...(record.thumbnailDataUrl ? { thumbnailDataUrl: record.thumbnailDataUrl } : {}),
      ...(record.thumbnailFilename ? { thumbnailFilename: record.thumbnailFilename } : {}),
      ...(typeof record.thumbnailPeakSec === 'number'
        ? { thumbnailPeakSec: record.thumbnailPeakSec }
        : {}),
      ...(typeof record.thumbnailContrastScore === 'number'
        ? { thumbnailContrastScore: record.thumbnailContrastScore }
        : {}),
      createdAt: record.createdAt,
      ...(resolvedBlob ? { blob: resolvedBlob } : {}),
    };
    await new Promise<void>((resolve) => {
      const tx = db.transaction(EXPORTS_STORE, 'readwrite');
      tx.objectStore(EXPORTS_STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}

export async function loadAllExportRecordsFromDb(): Promise<ExportedClipRecord[]> {
  const db = await openExportsDb();
  if (!db) return [];
  try {
    const rows = await new Promise<StoredExportEntry[]>((resolve) => {
      const tx = db.transaction(EXPORTS_STORE, 'readonly');
      const req = tx.objectStore(EXPORTS_STORE).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as StoredExportEntry[]) : []);
      req.onerror = () => resolve([]);
    });

    const records: ExportedClipRecord[] = [];
    for (const row of rows) {
      if (!row.blob || !(row.blob instanceof Blob) || row.blob.size === 0) continue;
      const url = URL.createObjectURL(row.blob);
      records.push({
        id: row.id,
        projectId: row.projectId,
        projectName: row.projectName,
        url,
        filename: row.filename,
        ext: row.ext,
        rangeText: row.rangeText,
        durationSec: row.durationSec,
        sizeBytes: row.sizeBytes || row.blob.size,
        label: row.label,
        sourceLabel: row.sourceLabel,
        hook: row.hook,
        captionText: row.captionText,
        aspectRatio: row.aspectRatio,
        renderSpeedFactor: row.renderSpeedFactor,
        thumbnailDataUrl: row.thumbnailDataUrl,
        thumbnailFilename: row.thumbnailFilename,
        thumbnailPeakSec: row.thumbnailPeakSec,
        thumbnailContrastScore: row.thumbnailContrastScore,
        createdAt: row.createdAt,
      });
    }
    return records.sort((a, b) => b.createdAt - a.createdAt);
  } finally {
    db.close();
  }
}

export async function deleteExportRecordFromDb(id: string): Promise<void> {
  const db = await openExportsDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(EXPORTS_STORE, 'readwrite');
      tx.objectStore(EXPORTS_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}

export async function deleteProjectFromDb(projectId: string): Promise<void> {
  const db = await openExportsDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(EXPORTS_STORE, 'readwrite');
      const store = tx.objectStore(EXPORTS_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as StoredExportEntry[]) : [];
        for (const item of list) {
          if (item.projectId === projectId) store.delete(item.id);
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}

export async function clearAllExportsFromDb(): Promise<void> {
  const db = await openExportsDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(EXPORTS_STORE, 'readwrite');
      tx.objectStore(EXPORTS_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}
