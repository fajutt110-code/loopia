import { useEffect, useMemo, useRef, useState, type FormEvent, type TouchEvent } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Eye,
  Heart,
  MessageCircle,
  Plus,
  Send,
  Share2,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { CommentItem, Friendship, Post, Profile, VideoPlatform } from '../types';
import {
  getEffectiveLimits,
  getTodayDayKey,
  hasViewedPostInSession,
  markPostViewedInSession,
  normalizeUserLimits,
  type UserLimits,
} from '../utils/limits';
import { checkContentModeration } from '../utils/moderation';
import { rankPosts } from '../utils/ranking';
import {
  buildConversationId,
  formatCompactCount,
  formatRelativeTime,
  platformLabel,
  sanitizeHttpsUrl,
} from '../utils/videoLinks';
import { Avatar } from './Avatar';
import { VideoEmbedCard } from './VideoEmbedCard';

interface ReelsViewProps {
  posts: Post[];
  currentProfile: Profile;
  userLimits: UserLimits;
  isPro?: boolean;
  isAdmin?: boolean;
  proUserIds?: Set<string>;
  joinedGroupIds?: Set<string>;
  followedPageIds?: Set<string>;
  friendships?: Friendship[];
  onLimitsChanged: (next: UserLimits) => void;
  onOpenCreateVideo: () => void;
  onOpenAuthor: (authorId: string) => void;
}

export function ReelsView({
  posts,
  currentProfile,
  userLimits,
  isPro = false,
  isAdmin = false,
  proUserIds,
  joinedGroupIds,
  followedPageIds,
  friendships = [],
  onLimitsChanged,
  onOpenCreateVideo,
  onOpenAuthor,
}: ReelsViewProps) {
  const [platformFilter, setPlatformFilter] = useState<'all' | Exclude<VideoPlatform, 'none'>>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [liked, setLiked] = useState(false);
  const [copied, setCopied] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [commentError, setCommentError] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [friendBusy, setFriendBusy] = useState(false);
  const touchStartYRef = useRef<number | null>(null);

  const videoPosts = useMemo(() => {
    const onlyVideos = posts.filter((p) => p.postType === 'video_link' && p.videoUrl);
    const filtered =
      platformFilter === 'all'
        ? onlyVideos
        : onlyVideos.filter((p) => p.platform === platformFilter);
    return rankPosts(filtered, 'for_you', {
      proUserIds,
      joinedGroupIds,
      followedPageIds,
    });
  }, [posts, platformFilter, proUserIds, joinedGroupIds, followedPageIds]);

  const safeIndex = videoPosts.length > 0 ? Math.min(activeIndex, videoPosts.length - 1) : 0;
  const currentPost = videoPosts[safeIndex] || null;

  const currentFriendship = useMemo(() => {
    if (!currentPost || currentPost.authorId === currentProfile.uid) return null;
    const fId = buildConversationId(currentProfile.uid, currentPost.authorId);
    return friendships.find((f) => f.id === fId) || null;
  }, [currentPost, currentProfile.uid, friendships]);

  useEffect(() => {
    setActiveIndex(0);
  }, [platformFilter]);

  useEffect(() => {
    if (!currentPost) return;
    let active = true;
    getDoc(doc(db, 'posts', currentPost.id, 'likes', currentProfile.uid))
      .then((snap) => {
        if (active) setLiked(snap.exists());
      })
      .catch(() => undefined);

    if (!hasViewedPostInSession(currentPost.id)) {
      const timer = window.setTimeout(() => {
        if (hasViewedPostInSession(currentPost.id)) return;
        markPostViewedInSession(currentPost.id);
        const hasField = typeof currentPost.viewsCount === 'number';
        updateDoc(doc(db, 'posts', currentPost.id), {
          viewsCount: hasField ? increment(1) : 1,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }, 1200);
      return () => {
        active = false;
        window.clearTimeout(timer);
      };
    }

    return () => {
      active = false;
    };
  }, [currentPost?.id, currentProfile.uid]);

  useEffect(() => {
    setCopied(false);
    setCommentText('');
    setCommentError('');
    setComments([]);
    setCommentsOpen(false);
  }, [currentPost?.id]);

  useEffect(() => {
    if (!commentsOpen || !currentPost) return;
    const commentsPath = `posts/${currentPost.id}/comments`;
    const q = query(
      collection(db, commentsPath),
      orderBy('createdAt', 'asc'),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: CommentItem[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CommentItem, 'id'>),
        }));
        setComments(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, commentsPath)
    );
    return unsub;
  }, [commentsOpen, currentPost?.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (videoPosts.length <= 1) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        setActiveIndex((i) => Math.min(i + 1, videoPosts.length - 1));
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        setActiveIndex((i) => Math.max(i - 1, 0));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [videoPosts.length]);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (commentsOpen) return;
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    if (commentsOpen || touchStartYRef.current === null || videoPosts.length <= 1) {
      touchStartYRef.current = null;
      return;
    }
    const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
    const deltaY = touchStartYRef.current - endY;
    touchStartYRef.current = null;
    if (deltaY > 55) {
      setActiveIndex((i) => Math.min(i + 1, videoPosts.length - 1));
    } else if (deltaY < -55) {
      setActiveIndex((i) => Math.max(i - 1, 0));
    }
  };

  const handleToggleLike = async () => {
    if (!currentPost) return;
    const prev = liked;
    setLiked(!prev);
    try {
      const batch = writeBatch(db);
      const postRef = doc(db, 'posts', currentPost.id);
      const likeRef = doc(db, 'posts', currentPost.id, 'likes', currentProfile.uid);
      if (!prev) {
        batch.set(likeRef, { userId: currentProfile.uid, createdAt: serverTimestamp() });
        batch.update(postRef, { likesCount: increment(1), updatedAt: serverTimestamp() });
      } else {
        batch.delete(likeRef);
        batch.update(postRef, { likesCount: increment(-1), updatedAt: serverTimestamp() });
      }
      await batch.commit();
    } catch (err) {
      setLiked(prev);
      handleFirestoreError(err, OperationType.WRITE, `posts/${currentPost.id}/likes`);
    }
  };

  const handleQuickFriendAction = async () => {
    if (!currentPost || currentPost.authorId === currentProfile.uid || friendBusy) return;
    const fId = buildConversationId(currentProfile.uid, currentPost.authorId);
    const ref = doc(db, 'friendships', fId);
    setFriendBusy(true);
    try {
      if (!currentFriendship) {
        await setDoc(ref, {
          participantIds: [currentProfile.uid, currentPost.authorId].sort(),
          requesterId: currentProfile.uid,
          requesterName: currentProfile.displayName,
          requesterHandle: currentProfile.handle,
          requesterPhoto: sanitizeHttpsUrl(currentProfile.photoURL),
          recipientId: currentPost.authorId,
          recipientName: currentPost.authorName,
          recipientHandle: currentPost.authorHandle,
          recipientPhoto: sanitizeHttpsUrl(currentPost.authorPhoto),
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (
        currentFriendship.status === 'pending' &&
        currentFriendship.recipientId === currentProfile.uid
      ) {
        await updateDoc(ref, {
          status: 'accepted',
          updatedAt: serverTimestamp(),
        });
      } else if (
        currentFriendship.status === 'pending' &&
        currentFriendship.requesterId === currentProfile.uid
      ) {
        await deleteDoc(ref);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `friendships/${fId}`);
    } finally {
      setFriendBusy(false);
    }
  };

  const handleSubmitComment = async (e: FormEvent) => {
    e.preventDefault();
    if (!currentPost || commentBusy) return;
    setCommentError('');
    const cleaned = commentText.trim().slice(0, 500);
    if (!cleaned) return;

    const moderation = checkContentModeration([cleaned]);
    if (!moderation.allowed) {
      setCommentError(moderation.reason || 'Comment blocked by posting rules.');
      return;
    }

    const effectiveLimits = getEffectiveLimits(isPro);
    const limits = normalizeUserLimits(currentProfile.uid, userLimits);
    if (limits.dailyComments >= effectiveLimits.maxDailyComments) {
      setCommentError(
        `Daily comment limit reached (${effectiveLimits.maxDailyComments}/${effectiveLimits.maxDailyComments}). Try again tomorrow.`
      );
      return;
    }

    setCommentBusy(true);
    try {
      const batch = writeBatch(db);
      const commentRef = doc(collection(db, 'posts', currentPost.id, 'comments'));
      batch.set(commentRef, {
        postId: currentPost.id,
        authorId: currentProfile.uid,
        authorName: currentProfile.displayName,
        authorHandle: currentProfile.handle,
        authorPhoto: currentProfile.photoURL,
        text: cleaned,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'posts', currentPost.id), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      const nextLimits: UserLimits = {
        ...limits,
        dayKey: getTodayDayKey(),
        dailyComments: limits.dailyComments + 1,
      };
      batch.set(doc(db, 'userLimits', currentProfile.uid), {
        ...nextLimits,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      onLimitsChanged(nextLimits);
      setCommentText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `posts/${currentPost.id}/comments`);
    } finally {
      setCommentBusy(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!currentPost) return;
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'posts', currentPost.id, 'comments', commentId));
      batch.update(doc(db, 'posts', currentPost.id), {
        commentsCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `posts/${currentPost.id}/comments/${commentId}`);
    }
  };

  const handleShareReel = async () => {
    if (!currentPost) return;
    const url = currentPost.videoUrl || window.location.href;
    let shared = false;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: `${currentPost.authorName} on Loopia`, url });
        shared = true;
      } else {
        await navigator.clipboard.writeText(url);
        shared = true;
      }
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        shared = true;
      } catch {
        shared = false;
      }
    }
    if (shared) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      const hasField = typeof currentPost.sharesCount === 'number';
      updateDoc(doc(db, 'posts', currentPost.id), {
        sharesCount: hasField ? increment(1) : 1,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  };

  const isAuthorPro =
    currentPost &&
    (proUserIds?.has(currentPost.authorId) ||
      (currentPost.authorId === currentProfile.uid && isPro));

  return (
    <div className="space-y-4">
      {/* Platform Filter Strip */}
      <div className="surface-card p-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {(['all', 'youtube', 'tiktok', 'instagram'] as const).map((plat) => (
            <button
              key={plat}
              type="button"
              onClick={() => setPlatformFilter(plat)}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                platformFilter === plat
                  ? 'bg-[#EEF4FF] text-[#2563EB]'
                  : 'text-[#525E70] hover:bg-[#F3F5F8] hover:text-[#0B1220]'
              }`}
            >
              {plat === 'all' ? 'All Reels' : platformLabel(plat)}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenCreateVideo}
          className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Add Reel Link
        </button>
      </div>

      {!currentPost ? (
        <div className="surface-card p-12 text-center">
          <h3 className="font-display text-lg font-bold text-[#0B1220]">
            No Reels in this filter yet
          </h3>
          <p className="text-sm text-[#525E70] mt-1.5 mb-5 max-w-sm mx-auto leading-relaxed">
            Share a YouTube, TikTok, or Instagram link to appear in the vertical Reels feed.
          </p>
          <button
            type="button"
            onClick={onOpenCreateVideo}
            className="btn-ink inline-flex items-center gap-2 px-5 py-2.5 text-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add First Reel
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Vertical Facebook-Style Reels Theater */}
          <div className="lg:col-span-8 flex flex-col items-center">
            <div
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              className="relative w-full max-w-[440px] rounded-[28px] bg-[#070A10] ring-1 ring-white/10 overflow-hidden shadow-[0_24px_60px_-20px_rgba(7,10,16,0.55)] flex flex-col"
            >
              {/* Top Reel Counter & Swipe Controls */}
              <div className="flex items-center justify-between px-4 py-3.5 bg-gradient-to-b from-black/85 to-transparent text-xs text-slate-300">
                <span className="font-display font-semibold text-white tracking-[-0.01em] tabular-nums">
                  Reels · {safeIndex + 1} / {videoPosts.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeIndex === 0}
                    onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                    aria-label="Previous reel"
                    className="w-8 h-8 rounded-full bg-white/12 text-white hover:bg-white/22 disabled:opacity-30 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={safeIndex >= videoPosts.length - 1}
                    onClick={() => setActiveIndex((i) => Math.min(videoPosts.length - 1, i + 1))}
                    aria-label="Next reel"
                    className="w-8 h-8 rounded-full bg-white/12 text-white hover:bg-white/22 disabled:opacity-30 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Player Area + Right Action Rail */}
              <div className="relative px-3 pb-3">
                <div className="flex items-end gap-2.5">
                  <div className="flex-1 min-w-0">
                    <VideoEmbedCard
                      key={currentPost.id}
                      platform={currentPost.platform}
                      videoUrl={currentPost.videoUrl}
                      videoId={currentPost.videoId}
                      promoHandle={currentPost.promoHandle}
                      autoplay
                      dark
                    />
                  </div>

                  {/* Facebook / TikTok Style Vertical Action Rail */}
                  <div className="flex flex-col items-center gap-3 pb-2 shrink-0 w-12">
                    <button
                      type="button"
                      onClick={() => onOpenAuthor(currentPost.authorId)}
                      className="rounded-full ring-2 ring-white/85 cursor-pointer transition-transform active:scale-95"
                      aria-label={`Open ${currentPost.authorName}'s profile`}
                    >
                      <Avatar src={currentPost.authorPhoto} name={currentPost.authorName} size="sm" />
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleLike}
                      className="flex flex-col items-center gap-1 text-white cursor-pointer"
                      aria-label="Like reel"
                    >
                      <span
                        className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-90 ring-1 ring-inset ${
                          liked
                            ? 'bg-rose-500 ring-rose-400 text-white shadow-[0_6px_16px_-4px_rgba(244,63,94,0.6)]'
                            : 'bg-white/12 ring-white/12 hover:bg-white/22 text-white'
                        }`}
                      >
                        <Heart className={`w-5 h-5 ${liked ? 'fill-current' : ''}`} />
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums text-slate-200">
                        {formatCompactCount(currentPost.likesCount)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCommentsOpen(true)}
                      className="flex flex-col items-center gap-1 text-white cursor-pointer"
                      aria-label="Open comments"
                    >
                      <span className="w-11 h-11 rounded-full bg-white/12 ring-1 ring-inset ring-white/12 hover:bg-white/22 flex items-center justify-center transition-all active:scale-90">
                        <MessageCircle className="w-5 h-5" />
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums text-slate-200">
                        {formatCompactCount(currentPost.commentsCount)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleShareReel}
                      className="flex flex-col items-center gap-1 text-white cursor-pointer"
                      aria-label="Share reel"
                    >
                      <span className="w-11 h-11 rounded-full bg-white/12 ring-1 ring-inset ring-white/12 hover:bg-white/22 flex items-center justify-center transition-all active:scale-90">
                        {copied ? (
                          <Check className="w-5 h-5 text-emerald-400" />
                        ) : (
                          <Share2 className="w-5 h-5" />
                        )}
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums text-slate-200">
                        {formatCompactCount(currentPost.sharesCount ?? 0)}
                      </span>
                    </button>

                    <div className="flex flex-col items-center gap-0.5 text-slate-300" title="Views">
                      <span className="w-9 h-9 rounded-full bg-white/8 flex items-center justify-center">
                        <Eye className="w-4 h-4" />
                      </span>
                      <span className="text-[10px] font-medium tabular-nums">
                        {formatCompactCount(currentPost.viewsCount ?? 0)}
                      </span>
                    </div>

                    {sanitizeHttpsUrl(currentPost.videoUrl) && (
                      <a
                        href={sanitizeHttpsUrl(currentPost.videoUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open original video"
                        className="w-9 h-9 rounded-full bg-white/12 ring-1 ring-inset ring-white/12 hover:bg-white/22 flex items-center justify-center text-white transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* Bottom Creator Info + Quick Add Friend */}
              <div className="px-4 pb-4 pt-3 border-t border-white/10 space-y-2.5 bg-gradient-to-t from-black via-[#0A0E17] to-[#0A0E17]/95">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuthor(currentPost.authorId)}
                    className="flex items-center gap-2 min-w-0 cursor-pointer text-left"
                  >
                    <div className="min-w-0">
                      <p className="font-display text-sm font-semibold text-white hover:text-blue-400 inline-flex items-center gap-1 max-w-full transition-colors">
                        <span className="truncate">{currentPost.authorName}</span>
                        {isAuthorPro && (
                          <BadgeCheck className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        )}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        @{currentPost.authorHandle} · {platformLabel(currentPost.platform)}
                      </p>
                    </div>
                  </button>

                  {currentPost.authorId !== currentProfile.uid && (
                    <button
                      type="button"
                      disabled={friendBusy || currentFriendship?.status === 'accepted'}
                      onClick={handleQuickFriendAction}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 transition-colors cursor-pointer disabled:cursor-default ${
                        currentFriendship?.status === 'accepted'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : currentFriendship?.status === 'pending' &&
                              currentFriendship.requesterId === currentProfile.uid
                            ? 'bg-white/15 text-slate-200 hover:bg-white/25'
                            : 'bg-[#2563EB] text-white hover:bg-blue-700'
                      }`}
                    >
                      {currentFriendship?.status === 'accepted' ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          Friends
                        </>
                      ) : currentFriendship?.status === 'pending' &&
                        currentFriendship.requesterId === currentProfile.uid ? (
                        <>
                          <Clock className="w-3.5 h-3.5" />
                          Requested
                        </>
                      ) : currentFriendship?.status === 'pending' ? (
                        <>
                          <UserCheck className="w-3.5 h-3.5" />
                          Accept
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-3.5 h-3.5" />
                          Add Friend
                        </>
                      )}
                    </button>
                  )}
                </div>

                {currentPost.text && (
                  <p className="text-xs sm:text-[13.5px] text-slate-200 leading-relaxed line-clamp-3">
                    {currentPost.text}
                  </p>
                )}

                <p className="text-[11px] text-slate-500 text-center pt-1">
                  Swipe up / down or use arrow keys to browse Reels
                </p>
              </div>

              {/* Slide-Up Comments Drawer inside Reels Stage */}
              {commentsOpen && (
                <div className="absolute inset-0 z-20 flex flex-col justify-end bg-black/70 backdrop-blur-xs fade-in-soft">
                  <div className="bg-[#0F141F] border-t border-white/12 rounded-t-3xl p-4 space-y-3 max-h-[75%] flex flex-col sheet-enter">
                    <div className="w-10 h-1 bg-white/20 rounded-full mx-auto -mt-1" />
                    <div className="flex items-center justify-between">
                      <h4 className="font-display text-sm font-semibold text-white tabular-nums">
                        Comments · {currentPost.commentsCount}
                      </h4>
                      <button
                        type="button"
                        onClick={() => setCommentsOpen(false)}
                        aria-label="Close comments"
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                      {comments.length === 0 ? (
                        <p className="text-xs text-slate-400 py-6 text-center">
                          No comments yet. Be the first to reply.
                        </p>
                      ) : (
                        comments.map((comment) => (
                          <div key={comment.id} className="flex items-start gap-2.5">
                            <Avatar
                              src={comment.authorPhoto}
                              name={comment.authorName}
                              size="xs"
                              className="mt-0.5"
                            />
                            <div className="flex-1 min-w-0 bg-white/8 rounded-xl px-3 py-2">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-xs font-semibold text-white truncate">
                                    {comment.authorName}
                                  </span>
                                  <span className="text-[11px] text-slate-400">
                                    {formatRelativeTime(comment.createdAt)}
                                  </span>
                                </div>
                                {(comment.authorId === currentProfile.uid || isAdmin) && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteComment(comment.id)}
                                    aria-label="Delete comment"
                                    className="text-slate-400 hover:text-rose-400 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                              <p className="text-sm text-slate-200 mt-0.5 break-words">
                                {comment.text}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {commentError && (
                      <div className="flex items-center gap-2 text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-xl px-3 py-2">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{commentError}</span>
                      </div>
                    )}

                    <form onSubmit={handleSubmitComment} className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        maxLength={500}
                        placeholder="Write a comment..."
                        className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-white/8 border border-white/12 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={!commentText.trim() || commentBusy}
                        aria-label="Send comment"
                        className="btn-primary inline-flex items-center justify-center w-10 h-10 disabled:opacity-40 cursor-pointer shrink-0"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Up Next Queue (Desktop & Tablet) */}
          <div className="lg:col-span-4 surface-card p-4 space-y-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="font-display text-sm font-bold text-[#0B1220]">
                Up Next Reels
              </h3>
              <span className="text-xs font-semibold text-[#838FA1] tabular-nums">
                {videoPosts.length}
              </span>
            </div>
            <div className="space-y-1 max-h-[580px] overflow-y-auto pr-1">
              {videoPosts.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  className={`w-full text-left flex items-start gap-3 p-2.5 rounded-xl transition-colors cursor-pointer ${
                    idx === safeIndex
                      ? 'bg-[#EEF4FF] text-[#0B1220]'
                      : 'hover:bg-[#F3F5F8]'
                  }`}
                >
                  <Avatar src={item.authorPhoto} name={item.authorName} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm truncate ${
                        idx === safeIndex
                          ? 'font-semibold text-[#2563EB]'
                          : 'font-medium text-[#0B1220]'
                      }`}
                    >
                      {item.text || `${platformLabel(item.platform)} reel`}
                    </p>
                    <p className="text-xs text-[#64748B] mt-0.5 truncate tabular-nums">
                      {item.authorName} · {platformLabel(item.platform)} ·{' '}
                      {formatCompactCount(item.viewsCount ?? 0)} views
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
