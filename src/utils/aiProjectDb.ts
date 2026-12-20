import type {
  AiAspectRatio,
  AiImageEngineMode,
  AiImageStyle,
  AiScene,
  AiTheme,
  AiTransitionStyle,
  AiVisualEffect,
  ExportFormat,
  ExportResolution,
} from '../types/clipper';
import type { AppLocale } from '../i18n/translations';

const DB_NAME = 'paijoclip.aiDraft.v1';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';
const ACTIVE_KEY = 'active-ai-video';

export interface PersistedAiProjectDraft {
  id: string;
  updatedAt: number;
  title: string;
  introTitle?: string;
  prompt: string;
  durationMinutes: number;
  videoType: string;
  theme: AiTheme;
  aspectRatio: AiAspectRatio;
  language: AppLocale;
  voiceName: string;
  voiceStyle: string;
  visualEffect: AiVisualEffect;
  transitionStyle: AiTransitionStyle;
  imageEngineMode: AiImageEngineMode;
  imageStyle?: AiImageStyle;
  audioGainPct: number;
  enhanceAudio: boolean;
  includeCaptions: boolean;
  exportFormat: ExportFormat;
  exportResolution?: ExportResolution;
  scenes: AiScene[];
}

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveAiProjectDraft(
  draft: Omit<PersistedAiProjectDraft, 'id' | 'updatedAt'>
): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  try {
    const cleanScenes: AiScene[] = draft.scenes.map((sc) => ({
      ...sc,
      // Convert blob URLs only if data URLs (blob URLs become stale after reload, data URLs persist safely)
      customImageUrl:
        sc.customImageUrl && !sc.customImageUrl.startsWith('blob:')
          ? sc.customImageUrl
          : undefined,
    }));
    const record: PersistedAiProjectDraft = {
      ...draft,
      scenes: cleanScenes,
      id: ACTIVE_KEY,
      updatedAt: Date.now(),
    };
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}

export async function loadAiProjectDraft(): Promise<PersistedAiProjectDraft | null> {
  const db = await openDraftDb();
  if (!db) return null;
  try {
    return await new Promise<PersistedAiProjectDraft | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
      req.onsuccess = () => resolve((req.result as PersistedAiProjectDraft | undefined) || null);
      req.onerror = () => resolve(null);
    });
  } finally {
    db.close();
  }
}

export async function clearAiProjectDraft(): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}
