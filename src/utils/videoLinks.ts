import type { VideoPlatform } from '../types';

export interface ParsedVideoLink {
  platform: VideoPlatform;
  videoUrl: string;
  videoId: string;
  embedUrl: string | null;
  thumbnailUrl: string | null;
  promoHandle: string;
  isValid: boolean;
}

export function sanitizeHttpsUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) return '';
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    if (!parsed.hostname.includes('.')) return '';
    parsed.protocol = 'https:';
    return parsed.toString().slice(0, 500);
  } catch {
    return '';
  }
}

export function sanitizeOptionalMediaUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^\/src\/assets\/images\/[a-zA-Z0-9_-]+\.jpg$/.test(trimmed)) {
    return trimmed;
  }
  return sanitizeHttpsUrl(trimmed);
}

export function sanitizeHandle(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '').toLowerCase();
  if (cleaned.length < 2) return `creator${cleaned}`;
  return cleaned.slice(0, 30);
}

export function parseSocialVideoLink(rawUrl: string): ParsedVideoLink {
  const fallback: ParsedVideoLink = {
    platform: 'none',
    videoUrl: '',
    videoId: '',
    embedUrl: null,
    thumbnailUrl: null,
    promoHandle: '',
    isValid: false,
  };

  const trimmed = rawUrl.trim();
  if (!trimmed) return fallback;

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return fallback;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return fallback;
  }
  // Always normalize to https for storage and safety
  parsed.protocol = 'https:';
  const normalized = parsed.toString().slice(0, 500);
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  const pathname = parsed.pathname;

  // YouTube (watch, shorts, youtu.be, embed, live)
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'youtube-nocookie.com') {
    let id = '';
    let handle = '';

    if (host === 'youtu.be') {
      id = pathname.split('/').filter(Boolean)[0] || '';
    } else if (pathname.startsWith('/shorts/')) {
      id = pathname.split('/')[2] || '';
    } else if (pathname.startsWith('/embed/')) {
      id = pathname.split('/')[2] || '';
    } else if (pathname.startsWith('/live/')) {
      id = pathname.split('/')[2] || '';
    } else if (pathname.startsWith('/@')) {
      handle = pathname.split('/')[1] || '';
    } else {
      id = parsed.searchParams.get('v') || '';
    }

    const validId = /^[a-zA-Z0-9_-]{6,20}$/.test(id) ? id : '';
    return {
      platform: 'youtube',
      videoUrl: normalized,
      videoId: validId,
      embedUrl: validId ? `https://www.youtube-nocookie.com/embed/${validId}?rel=0` : null,
      thumbnailUrl: validId ? `https://i.ytimg.com/vi/${validId}/hqdefault.jpg` : null,
      promoHandle: handle,
      isValid: true,
    };
  }

  // TikTok (full video, mobile/embed/v/item_id, short share link, or profile promo link)
  if (host === 'tiktok.com' || host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
    const withHandle = pathname.match(/\/@([^/]+)\/(?:video|photo)\/(\d{6,25})/);
    const genericVideo =
      pathname.match(/\/(?:video|photo|v)\/(\d{6,25})/) ||
      pathname.match(/\/embed\/(?:v2\/)?(\d{6,25})/) ||
      pathname.match(/\/player\/v1\/(\d{6,25})/);
    const queryItemId = parsed.searchParams.get('item_id') || '';
    const validQueryId = /^\d{6,25}$/.test(queryItemId) ? queryItemId : '';
    const shortProfileMatch = pathname.match(/^\/@([a-zA-Z0-9_.-]+)/);

    const videoId = withHandle
      ? withHandle[2]
      : genericVideo
        ? genericVideo[1]
        : validQueryId;
    const promoHandle = withHandle
      ? `@${withHandle[1]}`
      : shortProfileMatch
        ? `@${shortProfileMatch[1]}`
        : '';

    return {
      platform: 'tiktok',
      videoUrl: normalized,
      videoId,
      embedUrl: videoId ? buildTikTokEmbedUrl(videoId) : null,
      thumbnailUrl: null,
      promoHandle,
      isValid: true,
    };
  }

  // Instagram (reel, reels, post, profile promo link)
  if (host === 'instagram.com') {
    const mediaMatch = pathname.match(/^\/(?:reel|reels|p|tv)\/([a-zA-Z0-9_-]+)/);
    const videoId = mediaMatch ? mediaMatch[1] : '';
    const firstSeg = pathname.split('/').filter(Boolean)[0] || '';
    const reserved = new Set(['reel', 'reels', 'p', 'tv', 'explore', 'stories', 'direct']);
    const promoHandle = !reserved.has(firstSeg) && firstSeg ? `@${firstSeg}` : '';

    return {
      platform: 'instagram',
      videoUrl: normalized,
      videoId,
      embedUrl: videoId ? `https://www.instagram.com/p/${videoId}/embed/` : null,
      thumbnailUrl: null,
      promoHandle,
      isValid: true,
    };
  }

  return fallback;
}

export function platformLabel(platform: VideoPlatform): string {
  switch (platform) {
    case 'youtube':
      return 'YouTube';
    case 'tiktok':
      return 'TikTok';
    case 'instagram':
      return 'Instagram';
    default:
      return '';
  }
}

export function formatRelativeTime(dateInput?: { toDate?: () => Date } | null): string {
  if (!dateInput || typeof dateInput.toDate !== 'function') return 'Just now';
  const date = dateInput.toDate();
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatCompactCount(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}K`;
  return String(count);
}

export function buildTikTokEmbedUrl(videoId: string): string {
  return `https://www.tiktok.com/player/v1/${videoId}?rel=0&music_info=0&description=0&controls=1&progress_bar=1&fullscreen_button=1&play_button=1&volume_control=1`;
}

export function isTikTokShortLink(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') return true;
    if (host === 'tiktok.com' && /^\/t\/[a-zA-Z0-9_-]+/.test(parsed.pathname)) return true;
    return false;
  } catch {
    return false;
  }
}

const tiktokResolveCache = new Map<string, ParsedVideoLink | null>();

export async function resolveTikTokShortLink(
  rawUrl: string
): Promise<ParsedVideoLink | null> {
  const normalized = sanitizeHttpsUrl(rawUrl);
  if (!normalized || !isTikTokShortLink(normalized)) return null;

  if (tiktokResolveCache.has(normalized)) {
    return tiktokResolveCache.get(normalized) ?? null;
  }

  try {
    const res = await fetch(
      `/api/resolve-tiktok?url=${encodeURIComponent(normalized)}`,
      { method: 'GET' }
    );
    if (!res.ok) {
      tiktokResolveCache.set(normalized, null);
      return null;
    }
    const data = (await res.json()) as {
      videoId?: string;
      promoHandle?: string;
      canonicalUrl?: string;
    };
    const videoId = data.videoId && /^\d{6,25}$/.test(data.videoId) ? data.videoId : '';
    if (!videoId) {
      tiktokResolveCache.set(normalized, null);
      return null;
    }
    const result: ParsedVideoLink = {
      platform: 'tiktok',
      videoUrl: sanitizeHttpsUrl(data.canonicalUrl || normalized) || normalized,
      videoId,
      embedUrl: buildTikTokEmbedUrl(videoId),
      thumbnailUrl: null,
      promoHandle: (data.promoHandle || '').slice(0, 100),
      isValid: true,
    };
    tiktokResolveCache.set(normalized, result);
    return result;
  } catch {
    tiktokResolveCache.set(normalized, null);
    return null;
  }
}

export function buildCreatorProfileUrl(
  platform: VideoPlatform,
  rawHandle?: string
): string | null {
  if (!rawHandle) return null;
  const trimmed = rawHandle.trim();
  if (!trimmed) return null;

  // Allow direct safe profile URLs for the matching platform
  if (/^https?:\/\//i.test(trimmed)) {
    const safe = sanitizeHttpsUrl(trimmed);
    if (!safe) return null;
    try {
      const host = new URL(safe).hostname.toLowerCase().replace(/^www\./, '');
      if (platform === 'youtube' && host.endsWith('youtube.com')) return safe;
      if (platform === 'tiktok' && host.endsWith('tiktok.com')) return safe;
      if (platform === 'instagram' && host.endsWith('instagram.com')) return safe;
    } catch {
      return null;
    }
    return null;
  }

  const clean = trimmed.replace(/^@+/, '').trim();
  if (!/^[a-zA-Z0-9_.-]{1,60}$/.test(clean)) return null;

  switch (platform) {
    case 'youtube':
      return `https://www.youtube.com/@${encodeURIComponent(clean)}`;
    case 'tiktok':
      return `https://www.tiktok.com/@${encodeURIComponent(clean)}`;
    case 'instagram':
      return `https://www.instagram.com/${encodeURIComponent(clean)}/`;
    default:
      return null;
  }
}

export interface YouTubeAuthorInfo {
  authorName: string;
  authorUrl: string;
  handle: string;
}

const ytAuthorCache = new Map<string, YouTubeAuthorInfo | null>();

export async function fetchYouTubeAuthor(
  rawUrl: string
): Promise<YouTubeAuthorInfo | null> {
  const parsed = parseSocialVideoLink(rawUrl);
  if (!parsed.isValid || parsed.platform !== 'youtube' || !parsed.videoId) {
    return null;
  }
  const cacheKey = parsed.videoId;
  if (ytAuthorCache.has(cacheKey)) {
    return ytAuthorCache.get(cacheKey) ?? null;
  }

  try {
    const target = `https://www.youtube.com/watch?v=${parsed.videoId}`;
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(target)}&format=json`,
      { method: 'GET' }
    );
    if (!res.ok) {
      ytAuthorCache.set(cacheKey, null);
      return null;
    }
    const data = (await res.json()) as {
      author_name?: string;
      author_url?: string;
    };
    const safeUrl = sanitizeHttpsUrl(data.author_url || '');
    if (!safeUrl) {
      ytAuthorCache.set(cacheKey, null);
      return null;
    }
    let host = '';
    let handle = '';
    try {
      const u = new URL(safeUrl);
      host = u.hostname.toLowerCase().replace(/^www\./, '');
      const m = u.pathname.match(/^\/@([a-zA-Z0-9_.-]+)/);
      if (m) handle = `@${m[1]}`;
    } catch {
      ytAuthorCache.set(cacheKey, null);
      return null;
    }
    if (host !== 'youtube.com' && !host.endsWith('.youtube.com')) {
      ytAuthorCache.set(cacheKey, null);
      return null;
    }
    const info: YouTubeAuthorInfo = {
      authorName: (data.author_name || '').slice(0, 80),
      authorUrl: safeUrl,
      handle: handle || (data.author_name ? `@${data.author_name.replace(/\s+/g, '')}`.slice(0, 40) : ''),
    };
    ytAuthorCache.set(cacheKey, info);
    return info;
  } catch {
    ytAuthorCache.set(cacheKey, null);
    return null;
  }
}

export function buildConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}
