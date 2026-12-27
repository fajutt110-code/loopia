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

  // TikTok (video or profile promo link)
  if (host === 'tiktok.com' || host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
    const videoMatch = pathname.match(/\/@([^/]+)\/video\/(\d+)/);
    const shortProfileMatch = pathname.match(/^\/@([a-zA-Z0-9_.-]+)/);
    const videoId = videoMatch ? videoMatch[2] : '';
    const promoHandle = videoMatch
      ? `@${videoMatch[1]}`
      : shortProfileMatch
        ? `@${shortProfileMatch[1]}`
        : '';

    return {
      platform: 'tiktok',
      videoUrl: normalized,
      videoId,
      embedUrl: videoId ? `https://www.tiktok.com/embed/v2/${videoId}` : null,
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

export function buildConversationId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('_');
}
