import dns from 'node:dns/promises';
import net from 'node:net';
import type express from 'express';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { CloudAiProviderId } from '../src/types/clipper';
import { getActiveDesktopCloudCreds } from './desktopVault';
import { normalizeTextForNaturalSpeech } from './localTts';
import { buildStickmanArtDirectionPrompt } from './imageStylePrompts';
import { buildStickmanSvgArtPrompt } from '../src/utils/stickmanPromptKnowledge';

export interface ResolvedCloudCredentials {
  provider: Exclude<CloudAiProviderId, 'server_default'>;
  apiKey: string;
  model: string;
  imageModel: string;
  ttsModel: string;
  ttsVoice: string;
  baseUrl: string;
  source: 'request_byok' | 'desktop_vault' | 'server_env';
}

export interface ProviderDefaults {
  label: string;
  baseUrl: string;
  textModel: string;
  imageModel?: string;
  ttsModel?: string;
  ttsVoice?: string;
  transcribeModel?: string;
}

export const CLOUD_PROVIDER_DEFAULTS: Record<
  Exclude<CloudAiProviderId, 'server_default'>,
  ProviderDefaults
> = {
  gemini: {
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    textModel: 'gemini-4-hydrogen',
    ttsModel: 'gemini-3.8-flash-lite-tts',
    ttsVoice: 'Kore',
    transcribeModel: 'gemini-3.5-transcribe',
  },
  openai: {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    textModel: 'gpt-4o-mini',
    imageModel: 'gpt-image-1',
    ttsModel: 'tts-1',
    ttsVoice: 'onyx',
    transcribeModel: 'whisper-1',
  },
  anthropic: {
    label: 'Anthropic Claude',
    baseUrl: 'https://api.anthropic.com/v1',
    textModel: 'claude-3-5-haiku-latest',
  },
  openrouter: {
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    textModel: 'openai/gpt-4o-mini',
  },
  groq: {
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    textModel: 'llama-3.3-70b-versatile',
    transcribeModel: 'whisper-large-v3-turbo',
  },
  deepseek: {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    textModel: 'deepseek-chat',
  },
  xai: {
    label: 'xAI Grok',
    baseUrl: 'https://api.x.ai/v1',
    textModel: 'grok-3-mini',
    imageModel: 'grok-2-image',
  },
  custom: {
    label: 'Custom OpenAI-Compatible',
    baseUrl: '',
    textModel: 'gpt-4o-mini',
  },
};

const VALID_PROVIDERS = new Set<Exclude<CloudAiProviderId, 'server_default'>>([
  'gemini',
  'openai',
  'anthropic',
  'openrouter',
  'groq',
  'deepseek',
  'xai',
  'custom',
]);

export function normalizeCloudProvider(raw: unknown): CloudAiProviderId {
  const s = String(raw || '').trim().toLowerCase() as CloudAiProviderId;
  if (s === 'server_default') return 'server_default';
  return VALID_PROVIDERS.has(s as Exclude<CloudAiProviderId, 'server_default'>)
    ? s
    : 'server_default';
}

function isPrivateOrDisallowedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '').trim().toLowerCase();
  if (!clean) return true;
  if (clean === '::1' || clean === '::' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
    return true;
  }
  const parts = clean.split('.').map((n) => parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return net.isIP(clean) === 6;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  return false;
}

export async function assertSafeExternalBaseUrl(
  rawUrl: string,
  allowLocalDesktop: boolean
): Promise<string> {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Base URL endpoint Custom AI wajib diisi.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Format Base URL endpoint AI tidak valid.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('URL endpoint tidak boleh menyertakan kredensial.');
  }

  const host = parsed.hostname.toLowerCase();
  const isExplicitLocalHost =
    host === 'localhost' || host === '127.0.0.1' || host === '::1';

  if (parsed.protocol !== 'https:') {
    if (!(allowLocalDesktop && parsed.protocol === 'http:' && isExplicitLocalHost)) {
      throw new Error(
        allowLocalDesktop
          ? 'Endpoint eksternal wajib menggunakan HTTPS (HTTP hanya untuk localhost Desktop).'
          : 'Endpoint Custom AI di Web wajib menggunakan HTTPS publik yang aman.'
      );
    }
  }

  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    throw new Error('Alamat metadata internal diblokir.');
  }

  if (!allowLocalDesktop) {
    if (
      isExplicitLocalHost ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost')
    ) {
      throw new Error('Alamat localhost atau jaringan lokal tidak dapat dipanggil dari server Web.');
    }
    if (net.isIP(host)) {
      if (isPrivateOrDisallowedIp(host)) {
        throw new Error('Alamat IP privat atau internal diblokir oleh kebijakan keamanan.');
      }
    } else {
      try {
        const records = await dns.lookup(host, { all: true });
        if (!records.length || records.some((r) => isPrivateOrDisallowedIp(r.address))) {
          throw new Error('Host tujuan mengarah ke alamat jaringan privat yang diblokir.');
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('diblokir')) {
          throw err;
        }
        throw new Error(`Host "${host}" tidak dapat dijangkau atau DNS gagal diselesaikan.`);
      }
    }
  }

  return parsed.toString().replace(/\/+$/, '');
}

export function resolveRequestCloudAi(
  req: express.Request,
  opts?: { allowDesktopVault?: boolean; allowServerEnvFallback?: boolean }
): ResolvedCloudCredentials | null {
  const allowDesktopVault = opts?.allowDesktopVault !== false && !process.env.VERCEL;
  const allowServerEnvFallback = opts?.allowServerEnvFallback !== false;
  const headerKey = String(req.headers['x-paijo-ai-key'] || '').trim();
  const bodyByok = (req.body?.byok && typeof req.body.byok === 'object'
    ? req.body.byok
    : {}) as Record<string, unknown>;

  const reqProviderRaw = req.headers['x-paijo-ai-provider'] ?? bodyByok.provider;
  const reqProvider = normalizeCloudProvider(reqProviderRaw);
  const reqKey = headerKey || String(bodyByok.apiKey || '').trim();
  const reqModel = String(req.headers['x-paijo-ai-model'] ?? bodyByok.model ?? '').trim();
  const reqImageModel = String(
    req.headers['x-paijo-ai-image-model'] ?? bodyByok.imageModel ?? ''
  ).trim();
  const reqTtsModel = String(req.headers['x-paijo-ai-tts-model'] ?? bodyByok.ttsModel ?? '').trim();
  const reqTtsVoice = String(req.headers['x-paijo-ai-tts-voice'] ?? bodyByok.ttsVoice ?? '').trim();
  const reqBaseUrl = String(req.headers['x-paijo-ai-base-url'] ?? bodyByok.baseUrl ?? '').trim();

  if (reqProvider !== 'server_default' && reqKey) {
    return {
      provider: reqProvider,
      apiKey: reqKey,
      model: reqModel,
      imageModel: reqImageModel,
      ttsModel: reqTtsModel,
      ttsVoice: reqTtsVoice,
      baseUrl: reqBaseUrl,
      source: 'request_byok',
    };
  }

  if (allowDesktopVault && reqProvider !== 'server_default') {
    const vault = getActiveDesktopCloudCreds();
    if (vault && vault.apiKey) {
      return {
        provider: vault.provider,
        apiKey: vault.apiKey,
        model: reqModel || vault.model,
        imageModel: reqImageModel || vault.imageModel,
        ttsModel: reqTtsModel || vault.ttsModel,
        ttsVoice: reqTtsVoice || vault.ttsVoice,
        baseUrl: reqBaseUrl || vault.baseUrl,
        source: 'desktop_vault',
      };
    }
  }

  // If user selected server_default but sent no key, use desktop vault if present
  if (allowDesktopVault && reqProvider === 'server_default') {
    const vault = getActiveDesktopCloudCreds();
    if (vault && vault.apiKey) {
      return {
        ...vault,
        source: 'desktop_vault',
      };
    }
  }

  if (allowServerEnvFallback) {
    const envKey = String(process.env.GEMINI_API_KEY || '').trim();
    if (envKey && envKey !== 'MY_GEMINI_API_KEY') {
      return {
        provider: 'gemini',
        apiKey: envKey,
        model: reqProvider === 'gemini' ? reqModel : '',
        imageModel: reqProvider === 'gemini' ? reqImageModel : '',
        ttsModel: reqProvider === 'gemini' ? reqTtsModel : '',
        ttsVoice: reqProvider === 'gemini' ? reqTtsVoice : '',
        baseUrl: '',
        source: 'server_env',
      };
    }
  }

  return null;
}

export function extractJsonFromLlmText(rawText: string): unknown {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    if (startObj >= 0 && endObj > startObj) {
      return JSON.parse(cleaned.slice(startObj, endObj + 1));
    }
    const startArr = cleaned.indexOf('[');
    const endArr = cleaned.lastIndexOf(']');
    if (startArr >= 0 && endArr > startArr) {
      return JSON.parse(cleaned.slice(startArr, endArr + 1));
    }
    throw new Error('Model AI tidak mengembalikan JSON yang valid.');
  }
}

async function resolveProviderEndpoint(
  creds: ResolvedCloudCredentials,
  allowLocalDesktop: boolean
): Promise<string> {
  if (creds.provider === 'custom') {
    return assertSafeExternalBaseUrl(creds.baseUrl, allowLocalDesktop);
  }
  return CLOUD_PROVIDER_DEFAULTS[creds.provider].baseUrl;
}

export interface ExternalTextResult {
  rawText: string;
  model: string;
  usage: { promptTokens: number; outputTokens: number; totalTokens: number };
}

export async function callExternalChatText(params: {
  creds: ResolvedCloudCredentials;
  systemInstruction: string;
  userPrompt: string;
  jsonMode?: boolean;
  maxTokens?: number;
  allowLocalDesktop?: boolean;
}): Promise<ExternalTextResult> {
  const { creds, systemInstruction, userPrompt, jsonMode = false, maxTokens = 4096 } = params;
  const allowLocalDesktop = Boolean(params.allowLocalDesktop) && !process.env.VERCEL;
  const defaults = CLOUD_PROVIDER_DEFAULTS[creds.provider];
  const model = creds.model || defaults.textModel;

  if (creds.provider === 'anthropic') {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90_000);
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': creds.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          system: jsonMode
            ? `${systemInstruction}\nOutput strictly valid JSON only with no markdown fences or commentary.`
            : systemInstruction,
          messages: [{ role: 'user', content: userPrompt }],
        }),
        signal: ctrl.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(data.error?.message || `Anthropic API error (${res.status})`);
      }
      const rawText = (data.content || [])
        .map((c) => (c.type === 'text' ? c.text || '' : ''))
        .join('')
        .trim();
      const promptTokens = Number(data.usage?.input_tokens) || 0;
      const outputTokens = Number(data.usage?.output_tokens) || 0;
      return {
        rawText,
        model,
        usage: { promptTokens, outputTokens, totalTokens: promptTokens + outputTokens },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  const baseUrl = await resolveProviderEndpoint(creds, allowLocalDesktop);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${creds.apiKey}`,
  };
  if (creds.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://paijoclip.app';
    headers['X-Title'] = 'Paijo Clip Studio';
  }

  const body: Record<string, unknown> = {
    model,
    messages: [
      {
        role: 'system',
        content: jsonMode
          ? `${systemInstruction}\nRespond strictly with valid JSON.`
          : systemInstruction,
      },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.7,
    max_tokens: maxTokens,
  };

  if (
    jsonMode &&
    (creds.provider === 'openai' ||
      creds.provider === 'groq' ||
      creds.provider === 'deepseek' ||
      creds.provider === 'openrouter' ||
      creds.provider === 'xai')
  ) {
    body.response_format = { type: 'json_object' };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(data.error?.message || `${defaults.label} API error (${res.status})`);
    }
    const rawText = String(data.choices?.[0]?.message?.content || '').trim();
    const promptTokens = Number(data.usage?.prompt_tokens) || 0;
    const outputTokens = Number(data.usage?.completion_tokens) || 0;
    const totalTokens = Number(data.usage?.total_tokens) || promptTokens + outputTokens;
    return {
      rawText,
      model,
      usage: { promptTokens, outputTokens, totalTokens },
    };
  } finally {
    clearTimeout(timer);
  }
}

function sanitizeAndValidateSvg(
  rawText: string,
  width: number,
  height: number,
  options?: { isStickman?: boolean }
): {
  svg: string | null;
  reason?: string;
} {
  const isStickman = Boolean(options?.isStickman);
  const svgMatch = /<svg[\s\S]*<\/svg>/i.exec(rawText);
  if (!svgMatch?.[0]) {
    return { svg: null, reason: 'missing_svg_tag' };
  }
  let sanitized = svgMatch[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
    .replace(/https?:\/\/[^\s"'<>]+/gi, '')
    .trim();
  if (isStickman) {
    // Strictly enforce zero text/digits inside stickman scene artwork
    sanitized = sanitized.replace(/<text\b[\s\S]*?<\/text>/gi, '');
  }

  if (sanitized.length < (isStickman ? 1100 : 650)) {
    return { svg: null, reason: 'svg_too_simple' };
  }
  const primitiveCount = (
    sanitized.match(/<(path|rect|circle|ellipse|polygon|polyline|line|g)\b/gi) || []
  ).length;
  if (primitiveCount < (isStickman ? 18 : 8)) {
    return { svg: null, reason: 'too_few_elements' };
  }
  if (!isStickman) {
    const hasDefs = /<(linearGradient|radialGradient)\b/i.test(sanitized);
    if (!hasDefs) {
      return { svg: null, reason: 'missing_gradients' };
    }
  }

  // Ensure exact viewBox matches requested dimensions
  const withViewBox = /viewBox\s*=/i.test(sanitized)
    ? sanitized
    : sanitized.replace(/<svg/i, `<svg viewBox="0 0 ${width} ${height}"`);

  return { svg: withViewBox };
}

export async function generateExternalSceneVisual(params: {
  creds: ResolvedCloudCredentials;
  visualTitle: string;
  imagePrompt: string;
  narration?: string;
  timestampLabel?: string;
  durationSec?: number;
  sceneIndex?: number;
  totalScenes?: number;
  videoTitle?: string;
  prevVisualTitle?: string;
  nextVisualTitle?: string;
  width: number;
  height: number;
  aspectRatio: string;
  theme: string;
  imageStyle?: string;
  preferRaster?: boolean;
  allowLocalDesktop?: boolean;
}): Promise<{ imageDataUrl: string; source: 'ai_raster' | 'ai_vector'; model: string }> {
  const {
    creds,
    visualTitle,
    imagePrompt,
    narration = '',
    timestampLabel = '',
    durationSec,
    sceneIndex,
    totalScenes,
    videoTitle = '',
    prevVisualTitle = '',
    nextVisualTitle = '',
    width,
    height,
    aspectRatio,
    theme,
    imageStyle = 'stickman',
  } = params;
  const allowLocalDesktop = Boolean(params.allowLocalDesktop) && !process.env.VERCEL;

  const scenePositionHint =
    typeof sceneIndex === 'number' && typeof totalScenes === 'number' && totalScenes > 0
      ? `Scene ${sceneIndex + 1} of ${totalScenes}`
      : '';
  const tsHint = timestampLabel ? `at timestamp ${timestampLabel}` : '';
  const durHint = durationSec ? `(~${Math.round(durationSec)}s)` : '';
  const groundedRasterPrompt =
    imageStyle === 'stickman'
      ? buildStickmanArtDirectionPrompt({
          videoTitle,
          sceneIndex,
          totalScenes,
          timestampLabel,
          visualTitle,
          narration,
          imagePrompt,
          prevVisualTitle,
          aspectRatio,
        })
      : [
          videoTitle ? `Video topic: "${videoTitle.slice(0, 120)}".` : '',
          scenePositionHint || tsHint ? `${scenePositionHint} ${tsHint} ${durHint}.`.trim() : '',
          visualTitle ? `Scene headline: "${visualTitle.slice(0, 100)}".` : '',
          narration ? `Exact spoken narration for this moment: "${narration.slice(0, 380)}".` : '',
          `Concrete visual direction: ${imagePrompt.slice(0, 420)}.`,
          prevVisualTitle ? `Visual continuity after: "${prevVisualTitle.slice(0, 60)}".` : '',
          `Style: ${theme}, framing ${aspectRatio}, crisp editorial documentary composition directly illustrating every key subject in the narration, dramatic lighting, no random filler, no watermarks, no garbled text overlays.`,
        ]
          .filter(Boolean)
          .join(' ');

  // Raster Image API path for OpenAI / xAI (or Custom if explicit imageModel set)
  const supportsRasterImage =
    creds.provider === 'openai' ||
    creds.provider === 'xai' ||
    (creds.provider === 'custom' && Boolean(creds.imageModel));

  if (supportsRasterImage && params.preferRaster !== false) {
    const defaults = CLOUD_PROVIDER_DEFAULTS[creds.provider];
    const baseUrl = await resolveProviderEndpoint(creds, allowLocalDesktop);
    const chosenImageModel = creds.imageModel || defaults.imageModel || 'gpt-image-1';
    const isPortrait = height > width;
    const isLandscape = width > height;

    const sizeForOpenAi =
      chosenImageModel === 'dall-e-3'
        ? isPortrait
          ? '1024x1792'
          : isLandscape
            ? '1792x1024'
            : '1024x1024'
        : isPortrait
          ? '1024x1536'
          : isLandscape
            ? '1536x1024'
            : '1024x1024';

    const requestImage = async (modelId: string, size: string) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 75_000);
      try {
        const reqBody: Record<string, unknown> = {
          model: modelId,
          prompt: groundedRasterPrompt,
          n: 1,
        };
        if (creds.provider !== 'xai') {
          reqBody.size = size;
          if (modelId !== 'gpt-image-1') {
            reqBody.response_format = 'b64_json';
          }
        }
        const imgRes = await fetch(`${baseUrl}/images/generations`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${creds.apiKey}`,
          },
          body: JSON.stringify(reqBody),
          signal: ctrl.signal,
        });
        if (!imgRes.ok) {
          const errPayload = (await imgRes.json().catch(() => ({}))) as { error?: { message?: string } };
          throw new Error(errPayload.error?.message || `Image API error (${imgRes.status})`);
        }
        const payload = (await imgRes.json()) as {
          data?: Array<{ b64_json?: string; url?: string }>;
        };
        const item = payload.data?.[0];
        if (item?.b64_json) {
          return `data:image/png;base64,${item.b64_json}`;
        }
        if (item?.url && /^https:\/\//i.test(item.url)) {
          const safeUrl = await assertSafeExternalBaseUrl(item.url, false);
          const dlRes = await fetch(safeUrl);
          if (dlRes.ok) {
            const buf = Buffer.from(await dlRes.arrayBuffer());
            const mime = dlRes.headers.get('content-type') || 'image/png';
            return `data:${mime};base64,${buf.toString('base64')}`;
          }
        }
        throw new Error('Respons gambar AI kosong.');
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const dataUrl = await requestImage(chosenImageModel, sizeForOpenAi);
      return { imageDataUrl: dataUrl, source: 'ai_raster', model: chosenImageModel };
    } catch {
      if (creds.provider === 'openai' && chosenImageModel === 'gpt-image-1') {
        try {
          const fallbackSize = isPortrait ? '1024x1792' : isLandscape ? '1792x1024' : '1024x1024';
          const dataUrl = await requestImage('dall-e-3', fallbackSize);
          return { imageDataUrl: dataUrl, source: 'ai_raster', model: 'dall-e-3' };
        } catch {
          // Fall through cleanly to SVG synthesis via chat text model
        }
      }
    }
  }

  const isStickmanSvg = imageStyle === 'stickman';
  const buildSvgPrompt = (retryHint?: string) =>
    isStickmanSvg
      ? buildStickmanSvgArtPrompt({
          videoTitle,
          sceneIndex,
          totalScenes,
          timestampLabel,
          visualTitle,
          narration,
          imagePrompt,
          aspectRatio,
          width,
          height,
          retryHint,
        })
      : `You are an elite documentary art director & vector illustrator.
Create a rich, story-accurate, layered SVG illustration that EXACTLY visualizes the narration spoken at this timestamp — NO generic backgrounds, NO random abstract circles.

Video Title: "${videoTitle.slice(0, 120) || visualTitle.slice(0, 80)}"
${scenePositionHint || tsHint ? `Timeline Position: ${scenePositionHint} ${tsHint} ${durHint}`.trim() : ''}
Scene Headline: "${visualTitle.slice(0, 90)}"
Spoken Narration (MUST illustrate what is literally happening/mentioned here): "${narration.slice(0, 460) || imagePrompt.slice(0, 320)}"
Concrete Art Direction: "${imagePrompt.slice(0, 360)}"
${prevVisualTitle ? `Previous Scene: "${prevVisualTitle.slice(0, 60)}"` : ''}
${nextVisualTitle ? `Next Scene: "${nextVisualTitle.slice(0, 60)}"` : ''}
Aspect Ratio: ${aspectRatio}, exact viewBox="0 0 ${width} ${height}".
Theme Mood: ${theme}.
${retryHint ? `\nFix previous issue: ${retryHint}. Make the illustration far richer with 22+ layered shapes, concrete focal objects, gradients, depth shadows, and visual storytelling.` : ''}

Strict rules:
- Output ONLY raw valid <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">...</svg>.
- Include <defs> with at least 3 linearGradient/radialGradient definitions.
- Keep visual composition balanced inside the ${aspectRatio} safe area (leave bottom 20% cleaner for subtitles).
- Do NOT include <script>, <foreignObject>, inline event handlers, or external URLs.`;

  let svgRes = await callExternalChatText({
    creds,
    allowLocalDesktop,
    systemInstruction:
      'You are an expert 2D cartoon & vector illustrator. Output ONLY valid standalone <svg>...</svg> markup with zero markdown fences and zero commentary.',
    userPrompt: buildSvgPrompt(),
    maxTokens: 4200,
  });

  let check = sanitizeAndValidateSvg(svgRes.rawText, width, height, { isStickman: isStickmanSvg });
  if (!check.svg) {
    svgRes = await callExternalChatText({
      creds,
      allowLocalDesktop,
      systemInstruction:
        'You are an expert 2D cartoon & vector illustrator. Output ONLY valid standalone <svg>...</svg> markup with zero markdown fences and zero commentary.',
      userPrompt: buildSvgPrompt(check.reason || 'incomplete_svg'),
      maxTokens: 4800,
    });
    check = sanitizeAndValidateSvg(svgRes.rawText, width, height, { isStickman: isStickmanSvg });
  }
  if (!check.svg) {
    throw new Error('Model tidak menghasilkan ilustrasi SVG yang cukup detail dan valid.');
  }

  const b64Svg = Buffer.from(check.svg, 'utf8').toString('base64');
  return {
    imageDataUrl: `data:image/svg+xml;base64,${b64Svg}`,
    source: 'ai_vector',
    model: svgRes.model,
  };
}

const OPENAI_TTS_VOICES = new Set([
  'alloy',
  'ash',
  'coral',
  'echo',
  'fable',
  'onyx',
  'nova',
  'sage',
  'shimmer',
]);

function mapVoiceToOpenAi(voiceName: string, overrideVoice?: string): string {
  const cleanOverride = String(overrideVoice || '').trim().toLowerCase();
  if (OPENAI_TTS_VOICES.has(cleanOverride)) return cleanOverride;
  const key = String(voiceName || '').trim().toLowerCase();
  if (OPENAI_TTS_VOICES.has(key)) return key;
  if (/(ricky)/.test(key)) return 'ash';
  if (/(sikedewo)/.test(key)) return 'sage';
  if (/(nichalia)/.test(key)) return 'nova';
  if (/(todd)/.test(key)) return 'echo';
  if (/(kore|aoede|zephyr|leda|despina|erinome|risa|maya|nina|sari|nadia)/i.test(key)) return 'nova';
  if (/(puck|orus|fenrir|alnilam|gacrux|bima|arjun)/i.test(key)) return 'echo';
  if (/(charon|umbriel|iapetus|rasalgethi|dimas|arya)/i.test(key)) return 'onyx';
  if (/(sulafat|laomedeia|callirrhoe)/i.test(key)) return 'shimmer';
  return 'alloy';
}

export async function generateExternalSpeech(params: {
  creds: ResolvedCloudCredentials;
  text: string;
  voiceName: string;
  style?: string;
  language?: string;
  allowLocalDesktop?: boolean;
}): Promise<{
  audioDataUrl: string;
  engineUsed: string;
  engineQuality: 'studio_neural';
  isFallbackTone: false;
}> {
  const { creds, text, voiceName, style = '', language = 'id' } = params;
  const allowLocalDesktop = Boolean(params.allowLocalDesktop) && !process.env.VERCEL;
  if (creds.provider !== 'openai' && creds.provider !== 'custom') {
    throw new Error(
      `Provider ${CLOUD_PROVIDER_DEFAULTS[creds.provider].label} belum menyediakan API suara TTS bawaan. Pilih Google Gemini atau OpenAI di kotak API AI, atau gunakan Voice Studio / Mikrofon.`
    );
  }
  const baseUrl = await resolveProviderEndpoint(creds, allowLocalDesktop);
  const model = creds.ttsModel || 'tts-1';
  const voice = mapVoiceToOpenAi(voiceName, creds.ttsVoice);
  const normalizedInput = normalizeTextForNaturalSpeech(text, language).slice(0, 4000);
  const cleanStyle = String(style || '').trim();
  const speed = /energetic|fast/i.test(cleanStyle)
    ? 1.07
    : /bright|friendly/i.test(cleanStyle)
      ? 1.02
      : /calm|warm|storyteller|documentary|tender|soft/i.test(cleanStyle)
        ? 0.94
        : 1.0;

  const payloadBody: Record<string, unknown> = {
    model,
    voice,
    input: normalizedInput,
    speed,
    response_format: 'wav',
  };
  if (cleanStyle && /gpt-4o/i.test(model)) {
    payloadBody.instructions = cleanStyle;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45_000);
  try {
    const res = await fetch(`${baseUrl}/audio/speech`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${creds.apiKey}`,
      },
      body: JSON.stringify(payloadBody),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(errJson.error?.message || `TTS API error (${res.status})`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return {
      audioDataUrl: `data:audio/wav;base64,${buf.toString('base64')}`,
      engineUsed: `${creds.provider}:${model}:${voice}`,
      engineQuality: 'studio_neural',
      isFallbackTone: false,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeExternalAudio(params: {
  creds: ResolvedCloudCredentials;
  audioBase64: string;
  mimeType: string;
  language: string;
  allowLocalDesktop?: boolean;
}): Promise<Array<{ start: number; end: number; text: string }>> {
  const { creds, audioBase64, mimeType, language } = params;
  const allowLocalDesktop = Boolean(params.allowLocalDesktop) && !process.env.VERCEL;
  if (creds.provider !== 'openai' && creds.provider !== 'groq' && creds.provider !== 'custom') {
    throw new Error(
      `Transkripsi audio otomatis mendukung Google Gemini, OpenAI (Whisper), atau Groq (Whisper Turbo). Provider ${CLOUD_PROVIDER_DEFAULTS[creds.provider].label} tidak menyediakan endpoint audio-to-text.`
    );
  }

  const baseUrl = await resolveProviderEndpoint(creds, allowLocalDesktop);
  const model =
    creds.provider === 'groq'
      ? 'whisper-large-v3-turbo'
      : creds.model && /whisper|transcribe/i.test(creds.model)
        ? creds.model
        : 'whisper-1';

  const buf = Buffer.from(audioBase64, 'base64');
  const ext = mimeType.includes('mp3')
    ? 'mp3'
    : mimeType.includes('webm')
      ? 'webm'
      : mimeType.includes('ogg')
        ? 'ogg'
        : 'wav';

  const form = new FormData();
  form.append('file', new Blob([buf], { type: mimeType || 'audio/wav' }), `audio.${ext}`);
  form.append('model', model);
  form.append('response_format', 'verbose_json');
  if (language && language !== 'auto') {
    form.append('language', language.slice(0, 8));
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  try {
    const res = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.apiKey}`,
      },
      body: form,
      signal: ctrl.signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      text?: string;
      segments?: Array<{ start?: number; end?: number; text?: string }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(data.error?.message || `Transcribe API error (${res.status})`);
    }
    if (Array.isArray(data.segments) && data.segments.length > 0) {
      return data.segments
        .map((seg) => ({
          start: Math.max(0, Number(seg.start) || 0),
          end: Math.max(0.2, Number(seg.end) || 0),
          text: String(seg.text || '').trim(),
        }))
        .filter((s) => s.text && s.end > s.start);
    }
    const plain = String(data.text || '').trim();
    return plain ? [{ start: 0, end: 5, text: plain }] : [];
  } finally {
    clearTimeout(timer);
  }
}

export async function testExternalAiConnection(
  creds: ResolvedCloudCredentials,
  allowLocalDesktop = false
): Promise<{
  ok: boolean;
  provider: Exclude<CloudAiProviderId, 'server_default'>;
  model: string;
  reply: string;
  usage: { promptTokens: number; outputTokens: number; totalTokens: number };
}> {
  if (creds.provider === 'gemini') {
    const model = creds.model || 'gemini-4-hydrogen';
    const ai = new GoogleGenAI({
      apiKey: creds.apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const response = await ai.models.generateContent({
      model,
      contents: 'Reply with one word: READY',
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        maxOutputTokens: 16,
      },
    });
    const meta = (response as { usageMetadata?: Record<string, unknown> }).usageMetadata || {};
    const promptTokens = Number(meta.promptTokenCount) || 0;
    const outputTokens =
      (Number(meta.candidatesTokenCount) || 0) + (Number(meta.thoughtsTokenCount) || 0);
    const totalTokens = Number(meta.totalTokenCount) || promptTokens + outputTokens;
    return {
      ok: true,
      provider: 'gemini',
      model,
      reply: String(response.text || 'READY').trim(),
      usage: { promptTokens, outputTokens, totalTokens },
    };
  }

  const out = await callExternalChatText({
    creds,
    allowLocalDesktop,
    systemInstruction: 'Respond concisely.',
    userPrompt: 'Reply with one word: READY',
    maxTokens: 24,
  });
  return {
    ok: true,
    provider: creds.provider,
    model: out.model,
    reply: out.rawText.slice(0, 40) || 'READY',
    usage: out.usage,
  };
}
