import { useEffect, useRef, useState, type FormEvent } from 'react';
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
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  BadgeCheck,
  Check,
  Eye,
  Flag,
  Heart,
  Megaphone,
  MessageCircle,
  Send,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { CommentItem, Post, Profile } from '../types';
import { POSTER_THEME_CLASSES } from '../utils/assets';
import {
  getEffectiveLimits,
  getTodayDayKey,
  hasViewedPostInSession,
  isPostCurrentlyFeatured,
  markPostViewedInSession,
  normalizeUserLimits,
  type UserLimits,
} from '../utils/limits';
import { checkContentModeration } from '../utils/moderation';
import {
  formatCompactCount,
  formatRelativeTime,
  platformLabel,
  sanitizeOptionalMediaUrl,
} from '../utils/videoLinks';
import { Avatar } from './Avatar';
import { VideoEmbedCard } from './VideoEmbedCard';

interface PostCardProps {
  post: Post;
  currentProfile: Profile;
  userLimits?: UserLimits;
  isAuthorPro?: boolean;
  isCurrentUserPro?: boolean;
  isAdmin?: boolean;
  onLimitsChanged?: (next: UserLimits) => void;
  onOpenAuthor?: (authorId: string) => void;
  onOpenSpace?: (spaceType: 'group' | 'page', spaceId: string) => void;
  onMessageAuthor?: (authorId: string, authorName: string, authorPhoto: string) => void;
}

export function PostCard({
  post,
  currentProfile,
  userLimits,
  isAuthorPro = false,
  isCurrentUserPro = false,
  isAdmin = false,
  onLimitsChanged,
  onOpenAuthor,
  onOpenSpace,
  onMessageAuthor,
}: PostCardProps) {
  const [liked, setLiked] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [commentError, setCommentError] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const cardRef = useRef<HTMLElement | null>(null);

  const isAuthor = post.authorId === currentProfile.uid;
  const canDeletePost = isAuthor || isAdmin;
  const posterStyle = POSTER_THEME_CLASSES[post.posterTheme] || POSTER_THEME_CLASSES.none;
  const safePosterImg =
    post.posterImageUrl && !imgFailed ? sanitizeOptionalMediaUrl(post.posterImageUrl) : '';

  const viewsCount = post.viewsCount ?? 0;
  const sharesCount = post.sharesCount ?? 0;

  // Lazy view tracking: count once per post per session when >=50% visible for 1.2s
  useEffect(() => {
    if (!cardRef.current || hasViewedPostInSession(post.id)) return;
    let timer: number | undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting) {
          timer = window.setTimeout(() => {
            if (hasViewedPostInSession(post.id)) return;
            markPostViewedInSession(post.id);
            const hasField = typeof post.viewsCount === 'number';
            updateDoc(doc(db, 'posts', post.id), {
              viewsCount: hasField ? increment(1) : 1,
              updatedAt: serverTimestamp(),
            }).catch(() => undefined);
          }, 1200);
        } else if (timer) {
          window.clearTimeout(timer);
        }
      },
      { threshold: 0.5 }
    );

    observer.observe(cardRef.current);
    return () => {
      if (timer) window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [post.id, post.viewsCount]);

  useEffect(() => {
    let active = true;
    getDoc(doc(db, 'posts', post.id, 'likes', currentProfile.uid))
      .then((snap) => {
        if (active) setLiked(snap.exists());
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [post.id, currentProfile.uid]);

  useEffect(() => {
    if (!commentsOpen) return;
    const commentsPath = `posts/${post.id}/comments`;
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
  }, [commentsOpen, post.id]);

  const handleToggleLike = async () => {
    if (likeBusy) return;
    setLikeBusy(true);
    const prev = liked;
    setLiked(!prev);
    const postRef = doc(db, 'posts', post.id);
    const likeRef = doc(db, 'posts', post.id, 'likes', currentProfile.uid);
    try {
      const batch = writeBatch(db);
      if (!prev) {
        batch.set(likeRef, {
          userId: currentProfile.uid,
          createdAt: serverTimestamp(),
        });
        batch.update(postRef, {
          likesCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.delete(likeRef);
        batch.update(postRef, {
          likesCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (err) {
      setLiked(prev);
      handleFirestoreError(err, OperationType.WRITE, `posts/${post.id}/likes`);
    } finally {
      setLikeBusy(false);
    }
  };

  const handleSubmitComment = async (e: FormEvent) => {
    e.preventDefault();
    setCommentError('');
    const cleaned = commentText.trim().slice(0, 500);
    if (!cleaned || commentBusy) return;

    const moderation = checkContentModeration([cleaned]);
    if (!moderation.allowed) {
      setCommentError(moderation.reason || 'Comment blocked by posting rules.');
      return;
    }

    const effectiveLimits = getEffectiveLimits(isCurrentUserPro);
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
      const commentRef = doc(collection(db, 'posts', post.id, 'comments'));
      batch.set(commentRef, {
        postId: post.id,
        authorId: currentProfile.uid,
        authorName: currentProfile.displayName,
        authorHandle: currentProfile.handle,
        authorPhoto: currentProfile.photoURL,
        text: cleaned,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'posts', post.id), {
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
      onLimitsChanged?.(nextLimits);
      setCommentText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `posts/${post.id}/comments`);
    } finally {
      setCommentBusy(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'posts', post.id, 'comments', commentId));
      batch.update(doc(db, 'posts', post.id), {
        commentsCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `posts/${post.id}/comments/${commentId}`);
    }
  };

  const handleDeletePost = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'posts', post.id));
    } catch (err) {
      setDeleting(false);
      handleFirestoreError(err, OperationType.DELETE, `posts/${post.id}`);
    }
  };

  const handleShare = async () => {
    if (shareBusy) return;
    const shareTarget = post.videoUrl || window.location.href;
    const shareTitle = `${post.authorName} on Loopia`;
    setShareBusy(true);
    let didShare = false;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: shareTitle,
          text: post.text.slice(0, 120),
          url: shareTarget,
        });
        didShare = true;
      } else {
        await navigator.clipboard.writeText(shareTarget);
        didShare = true;
      }
    } catch {
      // Fallback to clipboard if share dialog dismissed/unavailable
      try {
        await navigator.clipboard.writeText(shareTarget);
        didShare = true;
      } catch {
        didShare = false;
      }
    }

    if (didShare) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      const hasField = typeof post.sharesCount === 'number';
      updateDoc(doc(db, 'posts', post.id), {
        sharesCount: hasField ? increment(1) : 1,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
    setShareBusy(false);
  };

  const featured = isPostCurrentlyFeatured(post);

  return (
    <article
      ref={cardRef}
      className={`p-4 sm:p-5 transition-colors ${
        featured ? 'surface-card-featured' : 'surface-card'
      }`}
    >
      {featured && (
        <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.02em] text-amber-800 mb-3 pb-2.5 border-b border-amber-200/60">
          <Megaphone className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>Featured Promotion</span>
        </div>
      )}

      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => onOpenAuthor?.(post.authorId)}
            className="shrink-0 cursor-pointer rounded-full transition-transform active:scale-95"
          >
            <Avatar src={post.authorPhoto} name={post.authorName} size="md" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => onOpenAuthor?.(post.authorId)}
                className="inline-flex items-center gap-1 font-display font-semibold text-[14.5px] tracking-[-0.01em] text-[#0B1220] hover:text-[#2563EB] truncate cursor-pointer transition-colors"
              >
                <span className="truncate">{post.authorName}</span>
                {isAuthorPro && (
                  <BadgeCheck className="w-4 h-4 text-[#2563EB] shrink-0" aria-label="Verified Creator" />
                )}
              </button>
              {post.spaceType !== 'feed' && post.spaceId && post.spaceName && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenSpace?.(post.spaceType as 'group' | 'page', post.spaceId)
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline cursor-pointer truncate"
                >
                  <span className="text-[#838FA1]">in</span>
                  {post.spaceType === 'group' ? (
                    <Users className="w-3 h-3 shrink-0" />
                  ) : (
                    <Flag className="w-3 h-3 shrink-0" />
                  )}
                  <span className="truncate max-w-[140px]">{post.spaceName}</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#64748B] flex-wrap mt-0.5">
              <span>@{post.authorHandle}</span>
              <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
              <span>{formatRelativeTime(post.createdAt)}</span>
              {post.platform !== 'none' && (
                <>
                  <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                  <span className="font-medium text-[#525E70]">{platformLabel(post.platform)}</span>
                </>
              )}
              {post.postType === 'poster' && (
                <>
                  <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                  <span className="font-medium text-[#525E70]">Poster</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!isAuthor && onMessageAuthor && (
            <button
              type="button"
              onClick={() =>
                onMessageAuthor(post.authorId, post.authorName, post.authorPhoto)
              }
              className="px-2.5 py-1.5 text-xs font-semibold text-[#525E70] hover:text-[#2563EB] hover:bg-[#EEF4FF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              Message
            </button>
          )}
          {canDeletePost &&
            (confirmDelete ? (
              <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                <span className="text-[11px] font-medium text-rose-700 mr-0.5">Delete?</span>
                <button
                  type="button"
                  onClick={handleDeletePost}
                  disabled={deleting}
                  className="px-1.5 py-0.5 text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer disabled:opacity-50"
                >
                  {deleting ? '...' : 'Yes'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  disabled={deleting}
                  className="px-1.5 py-0.5 text-[11px] font-medium text-[#525E70] hover:text-[#0B1220] cursor-pointer"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                disabled={deleting}
                aria-label="Delete post"
                className="p-2 text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ))}
        </div>
      </div>

      {/* Body */}
      {post.postType === 'poster' ? (
        <div className="space-y-3">
          {safePosterImg ? (
            <div className="relative overflow-hidden rounded-xl border border-[#E5E9F0] bg-slate-100">
              <img
                src={safePosterImg}
                alt="Post poster"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full max-h-[460px] object-cover"
              />
              {post.text && (
                <div className="p-4 bg-white border-t border-[#E5E9F0]">
                  <p className="text-[15px] leading-relaxed text-[#0B1220] whitespace-pre-wrap break-words">
                    {post.text}
                  </p>
                  {post.promoHandle && (
                    <p className="mt-2 text-xs font-medium text-[#525E70]">
                      {post.promoHandle}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div
              className={`${posterStyle.bg} rounded-xl px-6 py-12 sm:py-16 flex flex-col items-center justify-center text-center min-h-[220px] ring-1 ring-inset ring-black/5`}
            >
              <p
                className={`font-display text-xl sm:text-2xl font-semibold tracking-[-0.015em] leading-snug text-balance max-w-xl whitespace-pre-wrap break-words ${posterStyle.text}`}
              >
                {post.text}
              </p>
              {post.promoHandle && (
                <span className={`mt-4 text-xs font-medium ${posterStyle.sub}`}>
                  {post.promoHandle}
                </span>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3.5">
          {post.text && (
            <p className="text-[15px] leading-[1.6] text-[#111827] whitespace-pre-wrap break-words">
              {post.text}
            </p>
          )}
          {post.postType === 'video_link' && post.videoUrl && (
            <VideoEmbedCard
              platform={post.platform}
              videoUrl={post.videoUrl}
              videoId={post.videoId}
              promoHandle={post.promoHandle}
            />
          )}
        </div>
      )}

      {/* Action Bar: Like, Comment, Share + Views Count */}
      <div className="flex items-center justify-between gap-2 pt-3 mt-4 border-t border-[#EEF1F6]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleToggleLike}
            disabled={likeBusy}
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs sm:text-[13px] font-semibold transition-all active:scale-95 cursor-pointer ${
              liked
                ? 'text-rose-600 bg-rose-50'
                : 'text-[#525E70] hover:text-[#0B1220] hover:bg-[#F3F5F8]'
            }`}
          >
            <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
            <span className="tabular-nums">{formatCompactCount(post.likesCount)}</span>
          </button>

          <button
            type="button"
            onClick={() => setCommentsOpen((o) => !o)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs sm:text-[13px] font-semibold transition-all active:scale-95 cursor-pointer ${
              commentsOpen
                ? 'text-[#2563EB] bg-[#EEF4FF]'
                : 'text-[#525E70] hover:text-[#0B1220] hover:bg-[#F3F5F8]'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span className="tabular-nums">{formatCompactCount(post.commentsCount)}</span>
          </button>

          <button
            type="button"
            onClick={handleShare}
            disabled={shareBusy}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl text-xs sm:text-[13px] font-semibold text-[#525E70] hover:text-[#0B1220] hover:bg-[#F3F5F8] transition-all active:scale-95 cursor-pointer whitespace-nowrap"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-emerald-600" />
                <span className="text-emerald-700">Shared</span>
              </>
            ) : (
              <>
                <Share2 className="w-4 h-4" />
                <span className="tabular-nums">{formatCompactCount(sharesCount)}</span>
              </>
            )}
          </button>
        </div>

        <div
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#838FA1] px-2 tabular-nums whitespace-nowrap shrink-0"
          title="Post views"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{formatCompactCount(viewsCount)} views</span>
        </div>
      </div>

      {/* Inline Comments Drawer */}
      {commentsOpen && (
        <div className="pt-3.5 mt-3 border-t border-[#EEF1F6] space-y-3 fade-in-soft">
          {comments.length === 0 ? (
            <p className="text-xs text-[#838FA1] py-1">
              No comments yet. Start the conversation below.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
              {comments.map((comment) => (
                <div key={comment.id} className="flex items-start gap-2.5">
                  <Avatar
                    src={comment.authorPhoto}
                    name={comment.authorName}
                    size="xs"
                    className="mt-0.5"
                  />
                  <div className="flex-1 min-w-0 bg-[#F6F8FB] rounded-xl px-3.5 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-semibold text-[#0B1220] truncate">
                          {comment.authorName}
                        </span>
                        <span className="text-[11px] text-[#838FA1]">
                          {formatRelativeTime(comment.createdAt)}
                        </span>
                      </div>
                      {(comment.authorId === currentProfile.uid || isAdmin) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteComment(comment.id)}
                          aria-label="Delete comment"
                          className="text-[#94A3B8] hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="text-sm text-[#1E293B] mt-0.5 break-words leading-relaxed">
                      {comment.text}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}

          {commentError && (
            <div className="flex items-center gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{commentError}</span>
            </div>
          )}

          <form onSubmit={handleSubmitComment} className="flex items-center gap-2">
            <Avatar
              src={currentProfile.photoURL}
              name={currentProfile.displayName}
              size="xs"
            />
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              maxLength={500}
              placeholder="Write a comment..."
              className="input-pro flex-1 min-w-0 h-10 px-3.5 text-sm"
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
      )}
    </article>
  );
}
