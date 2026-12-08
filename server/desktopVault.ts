import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  normalizeRamCapPct,
  type LocalAiTierId,
  type RamCapPercent,
} from './desktopHardware';
import type { CloudAiProviderId } from '../src/types/clipper';

export interface DesktopCryptoBridge {
  isAvailable: () => boolean;
  encrypt: (plainText: string) => string; // base64 encrypted blob
  decrypt: (cipherBase64: string) => string;
}

export interface TokenUsageBucket {
  requests: number;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export type CloudTokenFeature = 'script' | 'voice' | 'transcribe' | 'highlights' | 'test';

export interface TokenUsageLogItem {
  id: string;
  feature: CloudTokenFeature;
  model: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  timestamp: number;
}

export interface DesktopTokenLedger {
  session: TokenUsageBucket;
  lifetime: TokenUsageBucket & { sinceIso: string };
  byFeature: Record<CloudTokenFeature, TokenUsageBucket>;
  recent: TokenUsageLogItem[];
}

export interface DesktopResourcePolicy {
  ramCapPct: RamCapPercent;
  selectedTierId: LocalAiTierId;
}

export interface DesktopCloudCredentials {
  provider: Exclude<CloudAiProviderId, 'server_default'>;
  apiKey: string;
  model: string;
  imageModel: string;
  ttsModel: string;
  ttsVoice: string;
  baseUrl: string;
}

export interface DesktopCloudConfigSummary {
  configured: boolean;
  source: 'vault' | 'env' | 'none';
  provider: CloudAiProviderId;
  model: string;
  imageModel: string;
  ttsModel: string;
  ttsVoice: string;
  baseUrl: string;
  maskedKey: string;
  vaultConfigured: boolean;
  envFallbackConfigured: boolean;
  storageMode: 'os-safeStorage' | 'machine-aes256';
  tokenLedger: DesktopTokenLedger;
}

let customCryptoBridge: DesktopCryptoBridge | null = null;

export function registerDesktopCryptoBridge(bridge: DesktopCryptoBridge): void {
  customCryptoBridge = bridge;
}

export function getVaultBaseDir(): string {
  const userDir = process.env.PAIJO_USER_DATA || process.env.PAIJO_EXE_DIR || '';
  if (userDir) return userDir;
  return path.join(os.homedir(), '.paijoclip');
}

export function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function deriveFallbackSecretKey(): Buffer {
  const machineSeed = [
    os.hostname(),
    os.userInfo().username || 'paijo-user',
    process.platform,
    process.arch,
    'paijo-clip-desktop-vault-v1',
  ].join('|');
  return crypto.createHash('sha256').update(machineSeed).digest();
}

function fallbackEncrypt(plain: string): string {
  const key = deriveFallbackSecretKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

function fallbackDecrypt(payloadB64: string): string {
  const buf = Buffer.from(payloadB64, 'base64');
  if (buf.length < 28) return '';
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const data = buf.subarray(28);
  const key = deriveFallbackSecretKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

function isOsSafeStorageActive(): boolean {
  try {
    return Boolean(customCryptoBridge && customCryptoBridge.isAvailable());
  } catch {
    return false;
  }
}

export function encryptSecret(plain: string): { mode: 'os-safeStorage' | 'machine-aes256'; cipher: string } {
  if (isOsSafeStorageActive() && customCryptoBridge) {
    return {
      mode: 'os-safeStorage',
      cipher: customCryptoBridge.encrypt(plain),
    };
  }
  return {
    mode: 'machine-aes256',
    cipher: fallbackEncrypt(plain),
  };
}

export function decryptSecret(mode: string, cipher: string): string {
  try {
    if (mode === 'os-safeStorage' && isOsSafeStorageActive() && customCryptoBridge) {
      return customCryptoBridge.decrypt(cipher);
    }
    if (mode === 'machine-aes256') {
      return fallbackDecrypt(cipher);
    }
  } catch {
    return '';
  }
  return '';
}

export function maskApiKey(key: string): string {
  const trimmed = String(key || '').trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  const head = trimmed.slice(0, 4);
  const tail = trimmed.slice(-4);
  return `${head}••••••${tail}`;
}

interface StoredVaultRecord {
  mode: 'os-safeStorage' | 'machine-aes256';
  cipher: string;
  masked: string;
  updatedAt: number;
}

function getKeyVaultPath(): string {
  return path.join(getVaultBaseDir(), 'paijo-cloud-vault.json');
}

function readStoredVaultRecord(): StoredVaultRecord | null {
  try {
    const file = getKeyVaultPath();
    if (!fs.existsSync(file)) return null;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<StoredVaultRecord>;
    if (!raw.cipher || !raw.mode) return null;
    return {
      mode: raw.mode === 'os-safeStorage' ? 'os-safeStorage' : 'machine-aes256',
      cipher: String(raw.cipher),
      masked: String(raw.masked || '••••••'),
      updatedAt: Number(raw.updatedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

let inMemoryDesktopCreds: DesktopCloudCredentials | null = null;

const VALID_VAULT_PROVIDERS = new Set<Exclude<CloudAiProviderId, 'server_default'>>([
  'gemini',
  'openai',
  'anthropic',
  'openrouter',
  'groq',
  'deepseek',
  'xai',
  'custom',
]);

function normalizeVaultProvider(raw: unknown): Exclude<CloudAiProviderId, 'server_default'> {
  const s = String(raw || '').trim().toLowerCase() as Exclude<CloudAiProviderId, 'server_default'>;
  return VALID_VAULT_PROVIDERS.has(s) ? s : 'gemini';
}

function parseDecryptedVaultPayload(decoded: string): DesktopCloudCredentials | null {
  const trimmed = String(decoded || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as Partial<DesktopCloudCredentials>;
      const apiKey = String(obj.apiKey || '').trim();
      if (!apiKey) return null;
      return {
        provider: normalizeVaultProvider(obj.provider),
        apiKey,
        model: String(obj.model || '').trim(),
        imageModel: String(obj.imageModel || '').trim(),
        ttsModel: String(obj.ttsModel || '').trim(),
        ttsVoice: String(obj.ttsVoice || '').trim(),
        baseUrl: String(obj.baseUrl || '').trim(),
      };
    } catch {
      return null;
    }
  }
  return {
    provider: 'gemini',
    apiKey: trimmed,
    model: '',
    imageModel: '',
    ttsModel: '',
    ttsVoice: '',
    baseUrl: '',
  };
}

export function getActiveDesktopCloudCreds(): DesktopCloudCredentials | null {
  if (process.env.VERCEL) return null;
  if (inMemoryDesktopCreds) return { ...inMemoryDesktopCreds };
  const rec = readStoredVaultRecord();
  if (!rec) return null;
  const parsed = parseDecryptedVaultPayload(decryptSecret(rec.mode, rec.cipher));
  if (parsed) {
    inMemoryDesktopCreds = parsed;
    return { ...parsed };
  }
  return null;
}

export function getActiveDesktopGeminiKey(): string | null {
  const creds = getActiveDesktopCloudCreds();
  if (!creds || creds.provider !== 'gemini') return null;
  return creds.apiKey;
}

export function saveDesktopCloudCreds(
  input: Partial<DesktopCloudCredentials> & { apiKey?: string }
): DesktopCloudConfigSummary {
  const existing = getActiveDesktopCloudCreds();
  const nextKey = String(input.apiKey !== undefined ? input.apiKey : existing?.apiKey || '').trim();
  if (nextKey.length < 12 || /\s/.test(nextKey)) {
    throw new Error('Format API Key tidak valid. Pastikan tidak ada spasi dan panjangnya sesuai.');
  }

  const creds: DesktopCloudCredentials = {
    provider:
      input.provider !== undefined
        ? normalizeVaultProvider(input.provider)
        : existing?.provider || 'gemini',
    apiKey: nextKey,
    model: String(input.model !== undefined ? input.model : existing?.model || '').trim(),
    imageModel: String(
      input.imageModel !== undefined ? input.imageModel : existing?.imageModel || ''
    ).trim(),
    ttsModel: String(input.ttsModel !== undefined ? input.ttsModel : existing?.ttsModel || '').trim(),
    ttsVoice: String(input.ttsVoice !== undefined ? input.ttsVoice : existing?.ttsVoice || '').trim(),
    baseUrl: String(input.baseUrl !== undefined ? input.baseUrl : existing?.baseUrl || '').trim(),
  };

  const encrypted = encryptSecret(JSON.stringify(creds));
  const masked = maskApiKey(creds.apiKey);
  const dir = getVaultBaseDir();
  ensureDir(dir);
  const record: StoredVaultRecord = {
    mode: encrypted.mode,
    cipher: encrypted.cipher,
    masked,
    updatedAt: Date.now(),
  };
  fs.writeFileSync(getKeyVaultPath(), JSON.stringify(record, null, 2), { mode: 0o600 });
  inMemoryDesktopCreds = creds;
  return getDesktopCloudConfigSummary();
}

export function saveDesktopGeminiKey(rawKey: string): DesktopCloudConfigSummary {
  return saveDesktopCloudCreds({ provider: 'gemini', apiKey: rawKey });
}

export function clearDesktopGeminiKey(): DesktopCloudConfigSummary {
  inMemoryDesktopCreds = null;
  try {
    const file = getKeyVaultPath();
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  } catch {
    // Ignore delete failure
  }
  return getDesktopCloudConfigSummary();
}

// ---------- Token Usage Ledger ----------

function emptyBucket(): TokenUsageBucket {
  return { requests: 0, promptTokens: 0, outputTokens: 0, totalTokens: 0 };
}

function createEmptyLedger(): DesktopTokenLedger {
  return {
    session: emptyBucket(),
    lifetime: { ...emptyBucket(), sinceIso: new Date().toISOString() },
    byFeature: {
      script: emptyBucket(),
      voice: emptyBucket(),
      transcribe: emptyBucket(),
      highlights: emptyBucket(),
      test: emptyBucket(),
    },
    recent: [],
  };
}

function getLedgerPath(): string {
  return path.join(getVaultBaseDir(), 'paijo-token-ledger.json');
}

let cachedLedger: DesktopTokenLedger | null = null;

function loadLedger(): DesktopTokenLedger {
  if (cachedLedger) return cachedLedger;
  const base = createEmptyLedger();
  try {
    const file = getLedgerPath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<DesktopTokenLedger>;
      if (parsed.lifetime) {
        base.lifetime = {
          requests: Math.max(0, Number(parsed.lifetime.requests) || 0),
          promptTokens: Math.max(0, Number(parsed.lifetime.promptTokens) || 0),
          outputTokens: Math.max(0, Number(parsed.lifetime.outputTokens) || 0),
          totalTokens: Math.max(0, Number(parsed.lifetime.totalTokens) || 0),
          sinceIso: String(parsed.lifetime.sinceIso || base.lifetime.sinceIso),
        };
      }
      if (parsed.byFeature) {
        for (const feat of ['script', 'voice', 'transcribe', 'highlights', 'test'] as const) {
          const b = parsed.byFeature[feat];
          if (b) {
            base.byFeature[feat] = {
              requests: Math.max(0, Number(b.requests) || 0),
              promptTokens: Math.max(0, Number(b.promptTokens) || 0),
              outputTokens: Math.max(0, Number(b.outputTokens) || 0),
              totalTokens: Math.max(0, Number(b.totalTokens) || 0),
            };
          }
        }
      }
      if (Array.isArray(parsed.recent)) {
        base.recent = parsed.recent.slice(0, 12);
      }
    }
  } catch {
    // Use fresh ledger
  }
  cachedLedger = base;
  return base;
}

function persistLedger(ledger: DesktopTokenLedger): void {
  if (process.env.VERCEL) return;
  try {
    const dir = getVaultBaseDir();
    ensureDir(dir);
    fs.writeFileSync(
      getLedgerPath(),
      JSON.stringify(
        {
          lifetime: ledger.lifetime,
          byFeature: ledger.byFeature,
          recent: ledger.recent.slice(0, 12),
        },
        null,
        2
      )
    );
  } catch {
    // Non-fatal persistence error
  }
}

export interface RecordedTokenDelta {
  feature: CloudTokenFeature;
  model: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export function extractGeminiTokenCounts(usageMetadata: unknown): {
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
} {
  const meta = (usageMetadata ?? {}) as Record<string, unknown>;
  const promptTokens = Math.max(0, Math.round(Number(meta.promptTokenCount) || 0));
  const candidatesTokens = Math.max(0, Math.round(Number(meta.candidatesTokenCount) || 0));
  const thoughtsTokens = Math.max(0, Math.round(Number(meta.thoughtsTokenCount) || 0));
  const outputTokens = candidatesTokens + thoughtsTokens;
  const rawTotal = Math.max(0, Math.round(Number(meta.totalTokenCount) || 0));
  const totalTokens = rawTotal > 0 ? rawTotal : promptTokens + outputTokens;
  return { promptTokens, outputTokens, totalTokens };
}

export function recordCloudTokenUsage(params: {
  feature: CloudTokenFeature;
  model: string;
  usageMetadata: unknown;
}): RecordedTokenDelta | null {
  if (process.env.VERCEL) return null;
  const counts = extractGeminiTokenCounts(params.usageMetadata);
  const ledger = loadLedger();

  const applyToBucket = (b: TokenUsageBucket) => {
    b.requests += 1;
    b.promptTokens += counts.promptTokens;
    b.outputTokens += counts.outputTokens;
    b.totalTokens += counts.totalTokens;
  };

  applyToBucket(ledger.session);
  applyToBucket(ledger.lifetime);
  applyToBucket(ledger.byFeature[params.feature]);

  ledger.recent.unshift({
    id: `tok-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    feature: params.feature,
    model: params.model,
    promptTokens: counts.promptTokens,
    outputTokens: counts.outputTokens,
    totalTokens: counts.totalTokens,
    timestamp: Date.now(),
  });
  ledger.recent = ledger.recent.slice(0, 12);

  persistLedger(ledger);
  return {
    feature: params.feature,
    model: params.model,
    ...counts,
  };
}

export function getCloudTokenLedger(): DesktopTokenLedger {
  const ledger = loadLedger();
  return JSON.parse(JSON.stringify(ledger)) as DesktopTokenLedger;
}

export function resetCloudTokenLedger(): DesktopTokenLedger {
  const fresh = createEmptyLedger();
  cachedLedger = fresh;
  persistLedger(fresh);
  return getCloudTokenLedger();
}

export function getDesktopCloudConfigSummary(): DesktopCloudConfigSummary {
  const vaultCreds = getActiveDesktopCloudCreds();
  const envKey = process.env.GEMINI_API_KEY;
  const envValid = Boolean(envKey && envKey !== 'MY_GEMINI_API_KEY');
  const rec = readStoredVaultRecord();

  return {
    configured: Boolean(vaultCreds || envValid),
    source: vaultCreds ? 'vault' : envValid ? 'env' : 'none',
    provider: vaultCreds ? vaultCreds.provider : envValid ? 'gemini' : 'server_default',
    model: vaultCreds?.model || '',
    imageModel: vaultCreds?.imageModel || '',
    ttsModel: vaultCreds?.ttsModel || '',
    ttsVoice: vaultCreds?.ttsVoice || '',
    baseUrl: vaultCreds?.baseUrl || '',
    maskedKey: vaultCreds ? maskApiKey(vaultCreds.apiKey) : envValid ? maskApiKey(envKey!) : '',
    vaultConfigured: Boolean(vaultCreds),
    envFallbackConfigured: envValid,
    storageMode: rec?.mode || (isOsSafeStorageActive() ? 'os-safeStorage' : 'machine-aes256'),
    tokenLedger: getCloudTokenLedger(),
  };
}

// ---------- Desktop Resource Policy (80-90% RAM Ceiling + Preferred Tier) ----------

function getPolicyPath(): string {
  return path.join(getVaultBaseDir(), 'paijo-ai-prefs.json');
}

const VALID_TIERS = new Set<LocalAiTierId>([
  'tier_instant_builtin',
  'tier_compact_3b',
  'tier_optimal_16g_4g',
  'tier_pro_14b',
]);

let cachedPolicy: DesktopResourcePolicy | null = null;

export function getDesktopResourcePolicy(): DesktopResourcePolicy {
  if (cachedPolicy) return { ...cachedPolicy };
  let ramCapPct: RamCapPercent = 85;
  let selectedTierId: LocalAiTierId = 'tier_optimal_16g_4g';

  try {
    const file = getPolicyPath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<DesktopResourcePolicy>;
      if (parsed.ramCapPct !== undefined) {
        ramCapPct = normalizeRamCapPct(parsed.ramCapPct);
      }
      if (parsed.selectedTierId && VALID_TIERS.has(parsed.selectedTierId)) {
        selectedTierId = parsed.selectedTierId;
      }
    }
  } catch {
    // Use defaults
  }

  cachedPolicy = { ramCapPct, selectedTierId };
  return { ...cachedPolicy };
}

export function saveDesktopResourcePolicy(
  patch: Partial<{ ramCapPct: number; selectedTierId: string }>
): DesktopResourcePolicy {
  const cur = getDesktopResourcePolicy();
  const next: DesktopResourcePolicy = {
    ramCapPct: patch.ramCapPct !== undefined ? normalizeRamCapPct(patch.ramCapPct) : cur.ramCapPct,
    selectedTierId:
      patch.selectedTierId && VALID_TIERS.has(patch.selectedTierId as LocalAiTierId)
        ? (patch.selectedTierId as LocalAiTierId)
        : cur.selectedTierId,
  };
  cachedPolicy = next;
  if (!process.env.VERCEL) {
    try {
      const dir = getVaultBaseDir();
      ensureDir(dir);
      fs.writeFileSync(getPolicyPath(), JSON.stringify(next, null, 2));
    } catch {
      // Ignore write error cleanly
    }
  }
  return { ...next };
}
