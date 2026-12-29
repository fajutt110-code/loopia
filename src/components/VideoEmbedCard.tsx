import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, Play, Video, ArrowUpRight, AtSign } from 'lucide-react';
import type { VideoPlatform } from '../types';
import {
  buildCreatorProfileUrl,
  buildTikTokEmbedUrl,
  fetchYouTubeAuthor,
  isTikTokShortLink,
  parseSocialVideoLink,
  platformLabel,
  resolveTikTokShortLink,
} from '../utils/videoLinks';

interface VideoEmbedCardProps {
  platform: VideoPlatform;
  videoUrl: string;
  videoId?: string;
  promoHandle?: string;
  autoplay?: boolean;
  dark?: boolean;
}

const PLATFORM_STYLES: Record<
  Exclude<VideoPlatform, 'none'>,
  { bg: string; accent: string; hint: string }
> = {
  youtube: {
    bg: 'from-[#18181B] via-[#27272A] to-[#7F1D1D]',
    accent: 'text-red-400',
    hint: 'Watch inline or tap the creator handle to open their channel on YouTube',
  },
  tiktok: {
    bg: 'from-[#09090B] via-[#18181B] to-[#0F172A]',
    accent: 'text-slate-200',
    hint: 'Watch inline or tap the creator handle to open their profile on TikTok',
  },
  instagram: {
    bg: 'from-[#3B0764] via-[#831843] to-[#9A3412]',
    accent: 'text-rose-200',
    hint: 'Watch inline or tap the creator handle to open their account on Instagram',
  },
};

export function VideoEmbedCard({
  platform,
  videoUrl,
  videoId,
  promoHandle,
  autoplay = false,
  dark = false,
}: VideoEmbedCardProps) {
  const [activated, setActivated] = useState(autoplay);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [resolvedTikTok, setResolvedTikTok] = useState<{
    videoId: string;
    embedUrl: string;
    videoUrl: string;
    promoHandle: string;
  } | null>(null);
  const [ytAuthor, setYtAuthor] = useState<{
    authorName: string;
    authorUrl: string;
    handle: string;
  } | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolveFailed, setResolveFailed] = useState(false);

  const parsed = parseSocialVideoLink(videoUrl);
  const safeUrl = resolvedTikTok?.videoUrl || (parsed.isValid ? parsed.videoUrl : '');
  const activePlatform: VideoPlatform =
    platform !== 'none' ? platform : parsed.platform;

  const directVideoId =
    resolvedTikTok?.videoId ||
    parsed.videoId ||
    (activePlatform === 'tiktok' && videoId && /^\d{6,25}$/.test(videoId) ? videoId : '');

  const embedUrl =
    resolvedTikTok?.embedUrl ||
    parsed.embedUrl ||
    (activePlatform === 'tiktok' && directVideoId
      ? buildTikTokEmbedUrl(directVideoId)
      : null);

  const needsTikTokResolve =
    activePlatform === 'tiktok' && !embedUrl && isTikTokShortLink(videoUrl);

  useEffect(() => {
    setResolvedTikTok(null);
    setYtAuthor(null);
    setResolveFailed(false);
    setResolving(false);
    setActivated(autoplay);
  }, [videoUrl, autoplay]);

  // Auto-resolve short TikTok share links (vt.tiktok.com / vm.tiktok.com)
  // so existing posts also play inline right inside Loopia.
  useEffect(() => {
    if (!needsTikTokResolve || resolveFailed) return;
    let active = true;
    setResolving(true);
    resolveTikTokShortLink(videoUrl).then((res) => {
      if (!active) return;
      setResolving(false);
      if (res?.videoId && res.embedUrl) {
        setResolvedTikTok({
          videoId: res.videoId,
          embedUrl: res.embedUrl,
          videoUrl: res.videoUrl,
          promoHandle: res.promoHandle,
        });
      } else {
        setResolveFailed(true);
      }
    });
    return () => {
      active = false;
    };
  }, [needsTikTokResolve, resolveFailed, videoUrl]);

  // Auto-fetch source YouTube channel mention via public oEmbed (supports CORS)
  useEffect(() => {
    if (activePlatform !== 'youtube' || !parsed.videoId) return;
    let active = true;
    fetchYouTubeAuthor(videoUrl).then((info) => {
      if (active && info) setYtAuthor(info);
    });
    return () => {
      active = false;
    };
  }, [activePlatform, parsed.videoId, videoUrl]);

  if (!safeUrl || activePlatform === 'none') {
    return null;
  }

  const label = platformLabel(activePlatform);
  const style = PLATFORM_STYLES[activePlatform];

  // Prioritize the real source account handle from the pasted URL / resolver
  const sourceHandle = (
    resolvedTikTok?.promoHandle ||
    parsed.promoHandle ||
    ytAuthor?.handle ||
    ''
  ).trim();
  const displayHandle = (sourceHandle || promoHandle || '').trim();
  const creatorLabel = ytAuthor?.authorName && !sourceHandle.startsWith('@')
    ? ytAuthor.authorName
    : displayHandle;
  const creatorProfileUrl =
    (activePlatform === 'youtube' && ytAuthor?.authorUrl) ||
    buildCreatorProfileUrl(activePlatform, displayHandle) ||
    null;

  const canInlineEmbed = Boolean(embedUrl);
  const isTikTok = activePlatform === 'tiktok';
  const isInstagram = activePlatform === 'instagram';

  const handlePlayTikTokShort = async () => {
    if (embedUrl) {
      setActivated(true);
      return;
    }
    setResolving(true);
    setResolveFailed(false);
    const res = await resolveTikTokShortLink(videoUrl);
    setResolving(false);
    if (res?.videoId && res.embedUrl) {
      setResolvedTikTok({
        videoId: res.videoId,
        embedUrl: res.embedUrl,
        videoUrl: res.videoUrl,
        promoHandle: res.promoHandle,
      });
      setActivated(true);
    } else {
      setResolveFailed(true);
    }
  };

  if (activated && embedUrl) {
    return (
      <div
        className={`w-full overflow-hidden rounded-xl border ${
          dark ? 'border-slate-700 bg-black' : 'border-[#E8EBF0] bg-black'
        }`}
      >
        <div
          className={`relative w-full ${
            isTikTok
              ? 'aspect-[9/16] max-h-[580px] max-w-[360px] mx-auto bg-black'
              : isInstagram
                ? 'aspect-[9/12] max-h-[540px] mx-auto bg-white'
                : 'aspect-video'
          }`}
        >
          <iframe
            src={embedUrl}
            title={`${label} video embed`}
            loading="lazy"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
            className="w-full h-full border-0"
          />
        </div>
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 text-xs ${
            dark
              ? 'bg-slate-900 text-slate-300'
              : 'bg-[#F8FAFC] text-[#5B6472] border-t border-[#E8EBF0]'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="shrink-0 font-medium">{label}</span>
            {creatorLabel && creatorProfileUrl ? (
              <a
                href={creatorProfileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex items-center gap-0.5 font-semibold truncate hover:underline ${
                  dark ? 'text-blue-400' : 'text-[#2563EB]'
                }`}
                title={`Open ${creatorLabel} on ${label}`}
              >
                <span>·</span>
                <span className="truncate">{creatorLabel}</span>
              </a>
            ) : creatorLabel ? (
              <span className="truncate">· {creatorLabel}</span>
            ) : null}
          </div>
          <a
            href={creatorProfileUrl || safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1 font-medium whitespace-nowrap shrink-0 hover:underline ${
              dark ? 'text-blue-400' : 'text-[#2563EB]'
            }`}
          >
            Open on {label}
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border ${
        dark ? 'border-slate-700' : 'border-[#E8EBF0]'
      }`}
    >
      <div
        className={`relative w-full ${
          activePlatform === 'youtube' && parsed.thumbnailUrl && !thumbFailed
            ? 'aspect-video bg-slate-900'
            : 'min-h-[210px] sm:min-h-[240px]'
        } bg-gradient-to-br ${style.bg} flex flex-col justify-between p-5`}
      >
        {activePlatform === 'youtube' && parsed.thumbnailUrl && !thumbFailed && (
          <img
            src={parsed.thumbnailUrl}
            alt={`${label} video thumbnail`}
            referrerPolicy="no-referrer"
            onError={() => setThumbFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/25 pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-white/95 tracking-wide shrink-0">
              <Video className={`w-3.5 h-3.5 ${style.accent}`} />
              {label}
            </span>
            {creatorLabel && creatorProfileUrl ? (
              <a
                href={creatorProfileUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold backdrop-blur-sm truncate transition-colors"
                title={`Open ${creatorLabel} on ${label}`}
              >
                <AtSign className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {creatorLabel.replace(/^@+/, '')}
                </span>
              </a>
            ) : creatorLabel ? (
              <span className="text-xs text-white/85 truncate">
                · {creatorLabel}
              </span>
            ) : null}
          </div>
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open link on ${label}`}
            className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors backdrop-blur-sm shrink-0"
          >
            <ArrowUpRight className="w-4 h-4" />
          </a>
        </div>

        <div className="relative z-10 flex flex-col items-start gap-3 mt-6">
          <div className="flex flex-wrap items-center gap-2">
            {canInlineEmbed ? (
              <button
                type="button"
                onClick={() => setActivated(true)}
                className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl bg-white text-[#111827] text-sm font-semibold hover:bg-slate-100 active:scale-[0.98] transition-all cursor-pointer shadow-sm"
              >
                <Play className="w-4 h-4 fill-current" />
                Play {label} Video
              </button>
            ) : needsTikTokResolve && resolving ? (
              <button
                type="button"
                disabled
                className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl bg-white/90 text-[#111827] text-sm font-semibold shadow-sm"
              >
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading TikTok Player...
              </button>
            ) : needsTikTokResolve && !resolveFailed ? (
              <button
                type="button"
                onClick={handlePlayTikTokShort}
                className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl bg-white text-[#111827] text-sm font-semibold hover:bg-slate-100 active:scale-[0.98] transition-all cursor-pointer shadow-sm"
              >
                <Play className="w-4 h-4 fill-current" />
                Play TikTok Video
              </button>
            ) : (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-xl bg-white text-[#111827] text-sm font-semibold hover:bg-slate-100 active:scale-[0.98] transition-all shadow-sm"
              >
                Visit {creatorLabel || label}
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
          </div>
          <p className="text-xs text-white/80 leading-snug max-w-md">
            {resolveFailed && needsTikTokResolve
              ? 'This short TikTok link opens on TikTok. Paste a full tiktok.com/@user/video/... link to play inside Loopia.'
              : style.hint}
          </p>
        </div>
      </div>
    </div>
  );
}
