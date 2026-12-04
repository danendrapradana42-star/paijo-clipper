import { useCallback, useEffect, useState } from 'react';
import type { ByokAiPrefs, CloudAiProviderId } from '../types/clipper';
import { tActive } from '../i18n/translations';
import { readApiJson } from './safeApiJson';

export interface ProviderPresetMeta {
  id: CloudAiProviderId;
  label: string;
  shortLabel: string;
  keyPlaceholder: string;
  defaultModel: string;
  defaultImageModel?: string;
  defaultTtsModel?: string;
  defaultTtsVoice?: string;
  needsBaseUrl?: boolean;
  capabilities: {
    script: boolean;
    image: boolean;
    tts: boolean;
    transcribe: boolean;
  };
  helperNote: string;
}

export const BYOK_PROVIDER_PRESETS: ProviderPresetMeta[] = [
  {
    id: 'server_default',
    label: 'Default Server (Jika Tersedia)',
    shortLabel: 'Default Server',
    keyPlaceholder: 'Kosongkan untuk pakai kuota bawaan server jika tersedia',
    defaultModel: 'gemini-4-hydrogen',
    capabilities: { script: true, image: true, tts: true, transcribe: true },
    helperNote: 'Memakai konfigurasi server bawaan bila admin mengaturnya; tidak perlu mengisi kunci.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini (AI Studio)',
    shortLabel: 'Gemini',
    keyPlaceholder: 'AIzaSy…',
    defaultModel: 'gemini-4-hydrogen',
    defaultTtsModel: 'gemini-3.8-flash-lite-tts',
    capabilities: { script: true, image: true, tts: true, transcribe: true },
    helperNote: 'Mendukung Naskah AI, SVG Vector Adegan, TTS Narasi, Transkrip Audio, dan Sorotan Viral.',
  },
  {
    id: 'openai',
    label: 'OpenAI (ChatGPT / DALL-E / Whisper / TTS)',
    shortLabel: 'OpenAI',
    keyPlaceholder: 'sk-proj-… atau sk-…',
    defaultModel: 'gpt-4o-mini',
    defaultImageModel: 'gpt-image-1',
    defaultTtsModel: 'tts-1',
    defaultTtsVoice: 'onyx',
    capabilities: { script: true, image: true, tts: true, transcribe: true },
    helperNote: 'Penuh: GPT Naskah & Sorotan, gpt-image-1 / DALL-E Gambar, OpenAI TTS, dan Whisper Transkrip.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    shortLabel: 'Claude',
    keyPlaceholder: 'sk-ant-api03-…',
    defaultModel: 'claude-3-5-haiku-latest',
    capabilities: { script: true, image: true, tts: false, transcribe: false },
    helperNote: 'Unggul untuk Naskah panjang, Sorotan Viral, dan Ilustrasi Vector SVG (TTS gunakan lokal/mikrofon).',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (100+ Model)',
    shortLabel: 'OpenRouter',
    keyPlaceholder: 'sk-or-v1-…',
    defaultModel: 'openai/gpt-4o-mini',
    capabilities: { script: true, image: true, tts: false, transcribe: false },
    helperNote: 'Akses banyak model (Claude, GPT, Qwen, DeepSeek, Llama) dengan satu API Key OpenRouter.',
  },
  {
    id: 'groq',
    label: 'Groq (Llama + Whisper Ultra Cepat)',
    shortLabel: 'Groq',
    keyPlaceholder: 'gsk_…',
    defaultModel: 'llama-3.3-70b-versatile',
    capabilities: { script: true, image: true, tts: false, transcribe: true },
    helperNote: 'Mendukung Naskah AI, Sorotan Viral, SVG Vector, serta Transkrip Audio Whisper Turbo.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    shortLabel: 'DeepSeek',
    keyPlaceholder: 'sk-…',
    defaultModel: 'deepseek-chat',
    capabilities: { script: true, image: true, tts: false, transcribe: false },
    helperNote: 'Hemat biaya untuk penyusunan Naskah AI, Sorotan Viral, dan Ilustrasi Vector SVG.',
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    shortLabel: 'Grok',
    keyPlaceholder: 'xai-…',
    defaultModel: 'grok-3-mini',
    defaultImageModel: 'grok-2-image',
    capabilities: { script: true, image: true, tts: false, transcribe: false },
    helperNote: 'Mendukung Naskah AI, Sorotan Viral, dan Gambar Adegan Grok.',
  },
  {
    id: 'custom',
    label: 'Custom OpenAI-Compatible API',
    shortLabel: 'Custom API',
    keyPlaceholder: 'Masukkan API Key endpoint pilihan Anda…',
    defaultModel: 'gpt-4o-mini',
    needsBaseUrl: true,
    capabilities: { script: true, image: true, tts: true, transcribe: true },
    helperNote: 'Hubungkan Together, Fireworks, Mistral, Perplexity, atau gateway OpenAI-compatible HTTPS Anda.',
  },
];

export function getProviderPreset(id: CloudAiProviderId): ProviderPresetMeta {
  return BYOK_PROVIDER_PRESETS.find((p) => p.id === id) || BYOK_PROVIDER_PRESETS[0];
}

const PREFS_STORAGE_KEY = 'paijoclip.byok.prefs.v1';

const DEFAULT_PREFS: ByokAiPrefs = {
  provider: 'server_default',
  model: '',
  imageModel: '',
  ttsModel: '',
  ttsVoice: '',
  baseUrl: '',
};

function loadNonSecretPrefs(): ByokAiPrefs {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<ByokAiPrefs>;
    return {
      provider: (parsed.provider as CloudAiProviderId) || 'server_default',
      model: String(parsed.model || ''),
      imageModel: String(parsed.imageModel || ''),
      ttsModel: String(parsed.ttsModel || ''),
      ttsVoice: String(parsed.ttsVoice || ''),
      baseUrl: String(parsed.baseUrl || ''),
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function saveNonSecretPrefs(next: ByokAiPrefs): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

// Secret API key stays strictly in JS memory for the active Web browser tab
// (never persisted to localStorage or sessionStorage). On Desktop it is encrypted in OS Vault.
let inMemoryApiKey = '';
let cachedPrefs: ByokAiPrefs = typeof window !== 'undefined' ? loadNonSecretPrefs() : { ...DEFAULT_PREFS };

const listeners = new Set<() => void>();
function notifyListeners() {
  for (const fn of listeners) fn();
}

export function getByokStateSnapshot(): { prefs: ByokAiPrefs; apiKey: string } {
  return { prefs: { ...cachedPrefs }, apiKey: inMemoryApiKey };
}

export function updateByokState(patch: {
  prefs?: Partial<ByokAiPrefs>;
  apiKey?: string;
}): { prefs: ByokAiPrefs; apiKey: string } {
  if (patch.prefs) {
    cachedPrefs = { ...cachedPrefs, ...patch.prefs };
    saveNonSecretPrefs(cachedPrefs);
  }
  if (patch.apiKey !== undefined) {
    inMemoryApiKey = patch.apiKey.trim();
  }
  notifyListeners();
  return getByokStateSnapshot();
}

export function clearByokApiKey(): void {
  inMemoryApiKey = '';
  if (cachedPrefs.provider !== 'server_default') {
    cachedPrefs = { ...cachedPrefs, provider: 'server_default' };
    saveNonSecretPrefs(cachedPrefs);
  }
  notifyListeners();
}

export function getByokFetchHeaders(
  baseHeaders: Record<string, string> = {}
): Record<string, string> {
  const out: Record<string, string> = { ...baseHeaders };
  out['X-Paijo-AI-Provider'] = cachedPrefs.provider;
  if (inMemoryApiKey) {
    out['X-Paijo-AI-Key'] = inMemoryApiKey;
  }
  if (cachedPrefs.model.trim()) {
    out['X-Paijo-AI-Model'] = cachedPrefs.model.trim();
  }
  if (cachedPrefs.imageModel.trim()) {
    out['X-Paijo-AI-Image-Model'] = cachedPrefs.imageModel.trim();
  }
  if (cachedPrefs.ttsModel.trim()) {
    out['X-Paijo-AI-Tts-Model'] = cachedPrefs.ttsModel.trim();
  }
  if (cachedPrefs.ttsVoice.trim()) {
    out['X-Paijo-AI-Tts-Voice'] = cachedPrefs.ttsVoice.trim();
  }
  if (cachedPrefs.baseUrl.trim()) {
    out['X-Paijo-AI-Base-Url'] = cachedPrefs.baseUrl.trim();
  }
  return out;
}

export async function testByokConnection(params?: {
  provider?: CloudAiProviderId;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
  clientMode?: 'desktop' | 'web';
}): Promise<{
  ok: boolean;
  provider: CloudAiProviderId;
  providerLabel: string;
  model: string;
  reply: string;
}> {
  const provider = params?.provider ?? cachedPrefs.provider;
  const apiKey = params?.apiKey ?? inMemoryApiKey;
  const model = params?.model ?? cachedPrefs.model;
  const baseUrl = params?.baseUrl ?? cachedPrefs.baseUrl;
  const clientMode =
    params?.clientMode ??
    (typeof window !== 'undefined' && window.paijoDesktop?.isDesktop ? 'desktop' : 'web');

  const res = await fetch('/api/ai/test-connection', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Paijo-AI-Provider': provider,
      ...(apiKey ? { 'X-Paijo-AI-Key': apiKey } : {}),
      ...(model ? { 'X-Paijo-AI-Model': model } : {}),
      ...(baseUrl ? { 'X-Paijo-AI-Base-Url': baseUrl } : {}),
    },
    body: JSON.stringify({ provider, model, baseUrl, clientMode }),
  });

  return readApiJson<{
    ok: boolean;
    provider: CloudAiProviderId;
    providerLabel: string;
    model: string;
    reply: string;
  }>(res, tActive('byok.errTestConn'));
}

export function useByokAiConfig() {
  const [snapshot, setSnapshot] = useState(() => getByokStateSnapshot());

  useEffect(() => {
    const sync = () => setSnapshot(getByokStateSnapshot());
    listeners.add(sync);
    return () => {
      listeners.delete(sync);
    };
  }, []);

  const setPrefs = useCallback((patch: Partial<ByokAiPrefs>) => {
    updateByokState({ prefs: patch });
  }, []);

  const setApiKey = useCallback((apiKey: string) => {
    updateByokState({ apiKey });
  }, []);

  const clearKey = useCallback(() => {
    clearByokApiKey();
  }, []);

  const activePreset = getProviderPreset(snapshot.prefs.provider);
  const hasUserKey = Boolean(snapshot.apiKey.trim());

  return {
    prefs: snapshot.prefs,
    apiKey: snapshot.apiKey,
    hasUserKey,
    activePreset,
    setPrefs,
    setApiKey,
    clearKey,
  };
}
