import { useEffect, useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  FileText,
  Image as ImageIcon,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Group, Page, PosterTheme, PostType, Profile, SpaceType } from '../types';
import { COVER_PRESETS, POSTER_THEME_CLASSES } from '../utils/assets';
import {
  getEffectiveLimits,
  getTodayDayKey,
  normalizeUserLimits,
  type UserLimits,
} from '../utils/limits';
import { checkContentModeration } from '../utils/moderation';
import {
  fetchYouTubeAuthor,
  isTikTokShortLink,
  parseSocialVideoLink,
  platformLabel,
  resolveTikTokShortLink,
  sanitizeOptionalMediaUrl,
} from '../utils/videoLinks';
import { VideoEmbedCard } from './VideoEmbedCard';

interface CreatePostModalProps {
  open: boolean;
  onClose: () => void;
  currentProfile: Profile;
  joinedGroups: Group[];
  ownedPages: Page[];
  userLimits: UserLimits;
  isPro?: boolean;
  onLimitsChanged: (next: UserLimits) => void;
  onOpenRules: () => void;
  defaultSpace?: { type: SpaceType; id: string; name: string };
  defaultType?: PostType;
  onCreated?: () => void;
}

const POSTER_THEMES: PosterTheme[] = [
  'cobalt',
  'charcoal',
  'emerald',
  'amber',
  'rose',
  'slate',
];

export function CreatePostModal({
  open,
  onClose,
  currentProfile,
  joinedGroups,
  ownedPages,
  userLimits,
  isPro = false,
  onLimitsChanged,
  onOpenRules,
  defaultSpace,
  defaultType = 'video_link',
  onCreated,
}: CreatePostModalProps) {
  const [postType, setPostType] = useState<PostType>(defaultType);
  const [text, setText] = useState('');
  const [videoUrlInput, setVideoUrlInput] = useState('');
  const [promoHandle, setPromoHandle] = useState(`@${currentProfile.handle}`);
  const [promoTouched, setPromoTouched] = useState(false);
  const [posterTheme, setPosterTheme] = useState<PosterTheme>('cobalt');
  const [posterImageUrl, setPosterImageUrl] = useState('');
  const [destinationKey, setDestinationKey] = useState<string>(
    defaultSpace && defaultSpace.type !== 'feed'
      ? `${defaultSpace.type}:${defaultSpace.id}`
      : 'feed:'
  );
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resolvedTikTok, setResolvedTikTok] = useState<ReturnType<typeof parseSocialVideoLink> | null>(null);
  const [resolvingShort, setResolvingShort] = useState(false);

  const rawParsedVideo = parseSocialVideoLink(videoUrlInput);
  const parsedVideo =
    resolvedTikTok && resolvedTikTok.videoId ? resolvedTikTok : rawParsedVideo;

  useEffect(() => {
    if (!open || postType !== 'video_link') {
      setResolvedTikTok(null);
      setResolvingShort(false);
      return;
    }
    if (!rawParsedVideo.isValid || rawParsedVideo.videoId || !isTikTokShortLink(videoUrlInput)) {
      setResolvedTikTok(null);
      setResolvingShort(false);
      return;
    }
    let active = true;
    setResolvingShort(true);
    const timer = window.setTimeout(() => {
      resolveTikTokShortLink(videoUrlInput).then((res) => {
        if (!active) return;
        setResolvingShort(false);
        setResolvedTikTok(res);
      });
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, postType, videoUrlInput, rawParsedVideo.isValid, rawParsedVideo.videoId]);

  // Auto-fill source account mention from pasted video link (unless user edited it)
  useEffect(() => {
    if (!open || postType !== 'video_link' || promoTouched) return;
    if (!parsedVideo.isValid) return;

    if (parsedVideo.promoHandle) {
      setPromoHandle(parsedVideo.promoHandle);
      return;
    }

    if (parsedVideo.platform === 'youtube' && parsedVideo.videoId) {
      let active = true;
      fetchYouTubeAuthor(videoUrlInput).then((info) => {
        if (active && info?.handle) {
          setPromoHandle(info.handle);
        }
      });
      return () => {
        active = false;
      };
    }
  }, [open, postType, promoTouched, parsedVideo.isValid, parsedVideo.promoHandle, parsedVideo.platform, parsedVideo.videoId, videoUrlInput]);

  if (!open) return null;

  const selectedTheme = POSTER_THEME_CLASSES[posterTheme] || POSTER_THEME_CLASSES.cobalt;
  const safePreviewImage = sanitizeOptionalMediaUrl(posterImageUrl);
  const normalizedLimits = normalizeUserLimits(currentProfile.uid, userLimits);

  const resolveSpace = (): { spaceType: SpaceType; spaceId: string; spaceName: string } => {
    if (defaultSpace && destinationKey === `${defaultSpace.type}:${defaultSpace.id}`) {
      return {
        spaceType: defaultSpace.type,
        spaceId: defaultSpace.id,
        spaceName: defaultSpace.name.slice(0, 80),
      };
    }
    const [type, id] = destinationKey.split(':');
    if (type === 'group' && id) {
      const grp = joinedGroups.find((g) => g.id === id);
      if (grp) return { spaceType: 'group', spaceId: grp.id, spaceName: grp.name.slice(0, 80) };
    }
    if (type === 'page' && id) {
      const pg = ownedPages.find((p) => p.id === id);
      if (pg) return { spaceType: 'page', spaceId: pg.id, spaceName: pg.name.slice(0, 80) };
    }
    return { spaceType: 'feed', spaceId: '', spaceName: '' };
  };

  const effectiveLimits = getEffectiveLimits(isPro);
  const activeSpace = resolveSpace();
  const isPageTarget = activeSpace.spaceType === 'page' && Boolean(activeSpace.spaceId);
  const remainingProfilePosts = Math.max(
    0,
    effectiveLimits.maxDailyProfilePosts - normalizedLimits.dailyPosts
  );

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanText = text.trim().slice(0, 1500);
    const cleanPromo = promoHandle.trim().slice(0, 100);
    const cleanImage = sanitizeOptionalMediaUrl(posterImageUrl);

    if (postType === 'video_link') {
      if (!parsedVideo.isValid || parsedVideo.platform === 'none') {
        setError('Please enter a valid YouTube, TikTok, or Instagram link.');
        return;
      }
    } else if (postType === 'poster') {
      if (!cleanText && !cleanImage) {
        setError('Add a poster message or select an image.');
        return;
      }
    } else if (!cleanText) {
      setError('Write something to share with the feed.');
      return;
    }

    // Automated safety moderation: bold/glamorous fashion OK, nudity/porn auto-blocked
    const modResult = checkContentModeration([
      cleanText,
      videoUrlInput,
      cleanPromo,
      posterImageUrl,
    ]);
    if (!modResult.allowed) {
      setError(
        modResult.reason ||
          'This post was automatically blocked by our content guidelines.'
      );
      return;
    }

    const todayKey = getTodayDayKey();
    const space = resolveSpace();
    setSubmitting(true);

    let effectiveVideo = parsedVideo;
    if (
      postType === 'video_link' &&
      effectiveVideo.platform === 'tiktok' &&
      !effectiveVideo.videoId &&
      isTikTokShortLink(videoUrlInput)
    ) {
      const resolved = await resolveTikTokShortLink(videoUrlInput);
      if (resolved?.videoId) {
        effectiveVideo = resolved;
      }
    }

    try {
      const postRef = doc(collection(db, 'posts'));
      const batch = writeBatch(db);

      if (space.spaceType === 'page' && space.spaceId) {
        // Enforce 2 posts/day per Page via /pageLimits/{pageId}
        const pageLimitRef = doc(db, 'pageLimits', space.spaceId);
        const pageLimitSnap = await getDoc(pageLimitRef);
        let pagePostsToday = 0;
        if (pageLimitSnap.exists()) {
          const data = pageLimitSnap.data() as { dayKey?: string; dailyPosts?: number };
          if (data.dayKey === todayKey) {
            pagePostsToday = Number(data.dailyPosts || 0);
          }
        }
        if (pagePostsToday >= effectiveLimits.maxDailyPagePosts) {
          setError(
            `Daily page limit reached (${effectiveLimits.maxDailyPagePosts}/${effectiveLimits.maxDailyPagePosts} posts today for ${space.spaceName}). Try again tomorrow.`
          );
          setSubmitting(false);
          return;
        }
        batch.set(pageLimitRef, {
          pageId: space.spaceId,
          ownerId: currentProfile.uid,
          dayKey: todayKey,
          dailyPosts: pagePostsToday + 1,
          updatedAt: serverTimestamp(),
        });
      } else {
        // Enforce daily posts/day per Profile via /userLimits/{uid}
        if (normalizedLimits.dailyPosts >= effectiveLimits.maxDailyProfilePosts) {
          setError(
            `Daily profile post limit reached (${effectiveLimits.maxDailyProfilePosts}/${effectiveLimits.maxDailyProfilePosts} posts today). Try again tomorrow.`
          );
          setSubmitting(false);
          return;
        }
        const nextLimits: UserLimits = {
          ...normalizedLimits,
          dayKey: todayKey,
          dailyPosts: normalizedLimits.dailyPosts + 1,
        };
        batch.set(doc(db, 'userLimits', currentProfile.uid), {
          ...nextLimits,
          updatedAt: serverTimestamp(),
        });
        batch.set(postRef, {
          authorId: currentProfile.uid,
          authorName: currentProfile.displayName,
          authorHandle: currentProfile.handle,
          authorPhoto: currentProfile.photoURL,
          postType,
          text: cleanText,
          posterTheme: postType === 'poster' ? posterTheme : 'none',
          posterImageUrl: postType === 'poster' ? cleanImage : '',
          platform: postType === 'video_link' ? effectiveVideo.platform : 'none',
          videoUrl: postType === 'video_link' ? effectiveVideo.videoUrl : '',
          videoId: postType === 'video_link' ? effectiveVideo.videoId : '',
          promoHandle:
            postType === 'video_link'
              ? cleanPromo || effectiveVideo.promoHandle
              : postType === 'poster'
                ? cleanPromo
                : '',
          spaceType: space.spaceType,
          spaceId: space.spaceId,
          spaceName: space.spaceName,
          isPublic: true,
          likesCount: 0,
          commentsCount: 0,
          viewsCount: 0,
          sharesCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        onLimitsChanged(nextLimits);
        setText('');
        setVideoUrlInput('');
        setPosterImageUrl('');
        onCreated?.();
        onClose();
        return;
      }

      // Page post write
      batch.set(postRef, {
        authorId: currentProfile.uid,
        authorName: currentProfile.displayName,
        authorHandle: currentProfile.handle,
        authorPhoto: currentProfile.photoURL,
        postType,
        text: cleanText,
        posterTheme: postType === 'poster' ? posterTheme : 'none',
        posterImageUrl: postType === 'poster' ? cleanImage : '',
        platform: postType === 'video_link' ? effectiveVideo.platform : 'none',
        videoUrl: postType === 'video_link' ? effectiveVideo.videoUrl : '',
        videoId: postType === 'video_link' ? effectiveVideo.videoId : '',
        promoHandle:
          postType === 'video_link'
            ? cleanPromo || effectiveVideo.promoHandle
            : postType === 'poster'
              ? cleanPromo
              : '',
        spaceType: space.spaceType,
        spaceId: space.spaceId,
        spaceName: space.spaceName,
        isPublic: true,
        likesCount: 0,
        commentsCount: 0,
        viewsCount: 0,
        sharesCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setText('');
      setVideoUrlInput('');
      setPosterImageUrl('');
      onCreated?.();
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'posts');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create post"
    >
      <div className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-2xl border border-[#E8EBF0] max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mt-2.5 sm:hidden" />

        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E8EBF0]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#111827]">
              Create Post
            </h2>
            <p className="text-xs text-[#5B6472] mt-0.5 tabular-nums">
              {isPageTarget
                ? `Page limit: ${effectiveLimits.maxDailyPagePosts} posts/day`
                : `Profile posts remaining today: ${remainingProfilePosts} / ${effectiveLimits.maxDailyProfilePosts}`}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onOpenRules}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#2563EB] hover:bg-blue-50 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Rules
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="p-2 rounded-lg text-[#64748B] hover:bg-[#F3F4F6] hover:text-[#111827] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 space-y-4">
          {/* Post type segmented control */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F3F4F6]">
            <button
              type="button"
              onClick={() => {
                setPostType('video_link');
                setError('');
              }}
              className={`flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                postType === 'video_link'
                  ? 'bg-white text-[#111827] shadow-sm'
                  : 'text-[#5B6472] hover:text-[#111827]'
              }`}
            >
              <Video className="w-4 h-4 shrink-0" />
              Video Link
            </button>
            <button
              type="button"
              onClick={() => {
                setPostType('poster');
                setError('');
              }}
              className={`flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                postType === 'poster'
                  ? 'bg-white text-[#111827] shadow-sm'
                  : 'text-[#5B6472] hover:text-[#111827]'
              }`}
            >
              <ImageIcon className="w-4 h-4 shrink-0" />
              Poster
            </button>
            <button
              type="button"
              onClick={() => {
                setPostType('text');
                setError('');
              }}
              className={`flex items-center justify-center gap-1.5 py-2.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                postType === 'text'
                  ? 'bg-white text-[#111827] shadow-sm'
                  : 'text-[#5B6472] hover:text-[#111827]'
              }`}
            >
              <FileText className="w-4 h-4 shrink-0" />
              Text
            </button>
          </div>

          {/* Destination selector */}
          <div>
            <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
              Post destination
            </label>
            <select
              value={destinationKey}
              onChange={(e) => setDestinationKey(e.target.value)}
              className="w-full h-11 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm text-[#111827] focus:outline-none focus:border-[#2563EB]"
            >
              <option value="feed:">Public Feed</option>
              {joinedGroups.map((g) => (
                <option key={g.id} value={`group:${g.id}`}>
                  Group: {g.name}
                </option>
              ))}
              {ownedPages.map((p) => (
                <option key={p.id} value={`page:${p.id}`}>
                  Page: {p.name}
                </option>
              ))}
            </select>
          </div>

          {/* Video Link Fields */}
          {postType === 'video_link' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
                  YouTube, TikTok, or Instagram URL
                </label>
                <input
                  type="text"
                  inputMode="url"
                  value={videoUrlInput}
                  onChange={(e) => setVideoUrlInput(e.target.value)}
                  maxLength={500}
                  placeholder="youtube.com/watch?v=... or TikTok / Instagram link"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:bg-white"
                />
                {videoUrlInput.trim() && (
                  <p
                    className={`mt-1.5 text-xs font-medium ${
                      parsedVideo.isValid ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {resolvingShort
                      ? 'Resolving TikTok short link for inline playback...'
                      : parsedVideo.isValid
                        ? `Detected ${platformLabel(parsedVideo.platform)}${
                            parsedVideo.videoId
                              ? ' video (inline player ready)'
                              : isTikTokShortLink(videoUrlInput)
                                ? ' short link (will play on TikTok if unresolvable)'
                                : ' profile link'
                          }`
                        : 'Enter a valid https YouTube, TikTok, or Instagram URL.'}
                  </p>
                )}
              </div>

              {parsedVideo.isValid && (
                <VideoEmbedCard
                  platform={parsedVideo.platform}
                  videoUrl={parsedVideo.videoUrl}
                  videoId={parsedVideo.videoId}
                  promoHandle={promoHandle || parsedVideo.promoHandle}
                />
              )}

              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
                  Source account mention / promo handle (clickable)
                </label>
                <input
                  type="text"
                  value={promoHandle}
                  onChange={(e) => {
                    setPromoTouched(true);
                    setPromoHandle(e.target.value);
                  }}
                  maxLength={100}
                  placeholder="@sourcechannel"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:bg-white"
                />
              </div>
            </div>
          )}

          {/* Poster Options */}
          {postType === 'poster' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
                  Poster theme
                </label>
                <div className="flex flex-wrap gap-2">
                  {POSTER_THEMES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setPosterTheme(t)}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        posterTheme === t
                          ? 'border-[#2563EB] bg-blue-50 text-[#1E3A8A]'
                          : 'border-[#E8EBF0] bg-white text-[#5B6472] hover:border-slate-300'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full ${POSTER_THEME_CLASSES[t].swatch}`} />
                      {POSTER_THEME_CLASSES[t].label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
                  Optional poster photo URL (https) or pick a preset
                </label>
                <input
                  type="text"
                  value={posterImageUrl}
                  onChange={(e) => setPosterImageUrl(e.target.value)}
                  maxLength={500}
                  placeholder="https://... (leave empty for color quote poster)"
                  className="w-full h-10 px-3.5 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:bg-white"
                />
                <div className="flex items-center gap-2 mt-2 overflow-x-auto no-scrollbar pb-1">
                  {COVER_PRESETS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => setPosterImageUrl(preset.url)}
                      className={`shrink-0 w-16 h-11 rounded-lg overflow-hidden border-2 transition-colors cursor-pointer ${
                        posterImageUrl === preset.url
                          ? 'border-[#2563EB]'
                          : 'border-transparent'
                      }`}
                      title={preset.label}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                  {posterImageUrl && (
                    <button
                      type="button"
                      onClick={() => setPosterImageUrl('')}
                      className="shrink-0 px-2.5 py-1.5 rounded-lg text-xs text-[#5B6472] hover:bg-[#F3F4F6] cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {!safePreviewImage && (
                <div
                  className={`${selectedTheme.bg} rounded-xl px-6 py-8 text-center min-h-[140px] flex flex-col items-center justify-center`}
                >
                  <p className={`font-display text-lg font-semibold text-balance ${selectedTheme.text}`}>
                    {text.trim() || 'Your poster headline preview'}
                  </p>
                  {promoHandle.trim() && (
                    <span className={`mt-2 text-xs ${selectedTheme.sub}`}>
                      {promoHandle.trim()}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Main text / caption */}
          <div>
            <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
              {postType === 'video_link'
                ? 'Caption (optional)'
                : postType === 'poster'
                  ? 'Poster text'
                  : 'Write your post'}
            </label>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={postType === 'text' ? 4 : 3}
              maxLength={1500}
              placeholder={
                postType === 'video_link'
                  ? 'Tell viewers why they should watch or follow your channel...'
                  : postType === 'poster'
                    ? 'Write a bold message for your poster...'
                    : 'Share an update, question, or announcement...'
              }
              className="w-full p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm text-[#111827] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#2563EB] focus:bg-white resize-none"
            />
            <div className="flex items-center justify-between text-[11px] text-[#64748B] mt-1">
              <span>Bold &amp; glamorous fashion allowed · No nudity or explicit content</span>
              <span className="tabular-nums">{text.length}/1500</span>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F1F5F9]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-sm font-medium text-[#5B6472] hover:bg-[#F3F4F6] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-blue-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              {submitting ? 'Publishing...' : 'Publish Post'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
