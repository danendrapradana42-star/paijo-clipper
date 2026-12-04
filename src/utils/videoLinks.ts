import { tActive } from '../i18n/translations';
import type { AiAspectRatio } from '../types/clipper';

export type VideoLinkPlatformId =
  | 'youtube'
  | 'tiktok'
  | 'instagram'
  | 'facebook'
  | 'x'
  | 'threads'
  | 'vimeo'
  | 'reddit'
  | 'twitch'
  | 'dailymotion'
  | 'bilibili'
  | 'direct'
  | 'other';

export interface ParsedVideoLink {
  valid: boolean;
  rawUrl: string;
  canonicalUrl: string;
  platform: VideoLinkPlatformId;
  platformLabel: string;
  idHint: string;
  isDirectMedia: boolean;
  suggestedAspect: AiAspectRatio;
}

const TRACKING_QUERY_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'igsh',
  'igshid',
  'si',
  'pp',
  'feature',
  '_r',
  '_t',
  'is_from_webapp',
  'sender_device',
  'sender_web_id',
  'share_app_id',
  'share_link_id',
  'tt_from',
  'u_code',
  'refer',
  's',
]);

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^(www\.|m\.|mobile\.)/, '');
}

function cleanTrackingParams(u: URL, keepOnly?: string[]): string {
  const next = new URL(u.toString());
  if (keepOnly && keepOnly.length > 0) {
    const keep = new Set(keepOnly);
    for (const key of Array.from(next.searchParams.keys())) {
      if (!keep.has(key)) next.searchParams.delete(key);
    }
  } else {
    for (const key of Array.from(next.searchParams.keys())) {
      if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        next.searchParams.delete(key);
      }
    }
  }
  return next.toString();
}

function extractYoutubeVideoId(u: URL): string {
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') {
    return (u.pathname.split('/').filter(Boolean)[0] || '').slice(0, 24);
  }
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const v = u.searchParams.get('v');
    if (v) return v.slice(0, 24);
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') {
      return (parts[1] || '').slice(0, 24);
    }
  }
  return '';
}

export function detectVideoPlatform(rawInput: string): ParsedVideoLink {
  const trimmed = String(rawInput || '').trim();
  const invalid: ParsedVideoLink = {
    valid: false,
    rawUrl: trimmed,
    canonicalUrl: '',
    platform: 'other',
    platformLabel: tActive('utils.canvasVideoFallback'),
    idHint: '',
    isDirectMedia: false,
    suggestedAspect: '9:16',
  };

  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return invalid;

  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return invalid;
  }

  if (u.protocol !== 'http:' && u.protocol !== 'https:') return invalid;
  if (!u.hostname || !u.hostname.includes('.')) return invalid;
  if (u.username || u.password) return invalid;

  const fullHost = u.hostname.toLowerCase();
  const host = normalizeHost(fullHost);
  const path = u.pathname;

  if (
    host === 'youtu.be' ||
    host === 'youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const ytId = extractYoutubeVideoId(u);
    if (!ytId) return invalid;
    const isShort = path.toLowerCase().includes('/shorts/');
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: isShort
        ? `https://www.youtube.com/shorts/${ytId}`
        : `https://www.youtube.com/watch?v=${ytId}`,
      platform: 'youtube',
      platformLabel: isShort ? 'YouTube Shorts' : 'YouTube',
      idHint: ytId,
      isDirectMedia: false,
      suggestedAspect: isShort ? '9:16' : '16:9',
    };
  }

  if (
    host === 'tiktok.com' ||
    host === 'vm.tiktok.com' ||
    host === 'vt.tiktok.com' ||
    fullHost.endsWith('.tiktok.com')
  ) {
    const parts = path.split('/').filter(Boolean);
    const idHint = parts[parts.length - 1] || 'tiktok';
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: cleanTrackingParams(u),
      platform: 'tiktok',
      platformLabel: 'TikTok',
      idHint: idHint.slice(0, 32),
      isDirectMedia: false,
      suggestedAspect: '9:16',
    };
  }

  if (host === 'instagram.com' || host === 'instagr.am' || fullHost.endsWith('.instagram.com')) {
    const parts = path.split('/').filter(Boolean);
    const isReel = parts[0] === 'reel' || parts[0] === 'reels';
    const idHint = parts[1] || parts[0] || 'instagram';
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: cleanTrackingParams(u),
      platform: 'instagram',
      platformLabel: isReel ? 'Instagram Reels' : 'Instagram',
      idHint: idHint.slice(0, 32),
      isDirectMedia: false,
      suggestedAspect: isReel ? '9:16' : '4:5',
    };
  }

  if (
    host === 'facebook.com' ||
    host === 'fb.watch' ||
    host === 'fb.com' ||
    fullHost.endsWith('.facebook.com')
  ) {
    const isReel = path.toLowerCase().includes('/reel');
    const parts = path.split('/').filter(Boolean);
    const idHint = u.searchParams.get('v') || parts[parts.length - 1] || 'fb';
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: cleanTrackingParams(u, u.searchParams.has('v') ? ['v'] : undefined),
      platform: 'facebook',
      platformLabel: isReel ? 'Facebook Reels' : 'Facebook',
      idHint: idHint.slice(0, 32),
      isDirectMedia: false,
      suggestedAspect: isReel ? '9:16' : '16:9',
    };
  }

  if (host === 'x.com' || host === 'twitter.com' || host === 't.co') {
    const parts = path.split('/').filter(Boolean);
    const idHint = parts[parts.length - 1] || 'x';
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: cleanTrackingParams(u),
      platform: 'x',
      platformLabel: 'X / Twitter',
      idHint: idHint.slice(0, 32),
      isDirectMedia: false,
      suggestedAspect: '16:9',
    };
  }

  if (host === 'threads.net' || host === 'threads.com') {
    const parts = path.split('/').filter(Boolean);
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: cleanTrackingParams(u),
      platform: 'threads',
      platformLabel: 'Threads',
      idHint: (parts[parts.length - 1] || 'threads').slice(0, 32),
      isDirectMedia: false,
      suggestedAspect: '9:16',
    };
  }

  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const parts = path.split('/').filter(Boolean);
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: cleanTrackingParams(u),
      platform: 'vimeo',
      platformLabel: 'Vimeo',
      idHint: (parts[parts.length - 1] || 'vimeo').slice(0, 32),
      isDirectMedia: false,
      suggestedAspect: '16:9',
    };
  }

  if (host === 'reddit.com' || host === 'redd.it' || host === 'v.redd.it') {
    const parts = path.split('/').filter(Boolean);
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: cleanTrackingParams(u),
      platform: 'reddit',
      platformLabel: 'Reddit',
      idHint: (parts[parts.length - 1] || 'reddit').slice(0, 32),
      isDirectMedia: false,
      suggestedAspect: '9:16',
    };
  }

  if (host === 'twitch.tv' || host === 'clips.twitch.tv') {
    const parts = path.split('/').filter(Boolean);
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: cleanTrackingParams(u),
      platform: 'twitch',
      platformLabel: 'Twitch',
      idHint: (parts[parts.length - 1] || 'twitch').slice(0, 32),
      isDirectMedia: false,
      suggestedAspect: '16:9',
    };
  }

  if (host === 'dailymotion.com' || host === 'dai.ly') {
    const parts = path.split('/').filter(Boolean);
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: cleanTrackingParams(u),
      platform: 'dailymotion',
      platformLabel: 'Dailymotion',
      idHint: (parts[parts.length - 1] || 'dailymotion').slice(0, 32),
      isDirectMedia: false,
      suggestedAspect: '16:9',
    };
  }

  if (host === 'bilibili.com' || host === 'b23.tv' || host === 'bilibili.tv') {
    const parts = path.split('/').filter(Boolean);
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: cleanTrackingParams(u),
      platform: 'bilibili',
      platformLabel: 'Bilibili',
      idHint: (parts[parts.length - 1] || 'bilibili').slice(0, 32),
      isDirectMedia: false,
      suggestedAspect: '16:9',
    };
  }

  if (/\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(path)) {
    const parts = path.split('/').filter(Boolean);
    return {
      valid: true,
      rawUrl: trimmed,
      canonicalUrl: u.toString(),
      platform: 'direct',
      platformLabel: tActive('utils.linkDirectLabel'),
      idHint: (parts[parts.length - 1] || 'video').replace(/\.[^.]+$/, '').slice(0, 32),
      isDirectMedia: true,
      suggestedAspect: '9:16',
    };
  }

  const parts = path.split('/').filter(Boolean);
  const prettyHost = host.split('.')[0] || 'Video';
  const label = prettyHost.charAt(0).toUpperCase() + prettyHost.slice(1);
  return {
    valid: true,
    rawUrl: trimmed,
    canonicalUrl: cleanTrackingParams(u),
    platform: 'other',
    platformLabel: label,
    idHint: (parts[parts.length - 1] || prettyHost).slice(0, 32),
    isDirectMedia: false,
    suggestedAspect: '9:16',
  };
}

export function extractMultipleVideoUrls(rawInput: string): string[] {
  const tokens = String(rawInput || '')
    .split(/[\s\r\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of tokens) {
    const parsed = detectVideoPlatform(token);
    if (!parsed.valid) continue;
    const key = parsed.canonicalUrl || parsed.rawUrl;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed.rawUrl);
  }
  return out;
}
