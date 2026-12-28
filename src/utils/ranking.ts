import type { Post } from '../types';
import { isPostCurrentlyFeatured } from './limits';

export type FeedSortMode = 'for_you' | 'latest';

export interface RankingContext {
  proUserIds?: Set<string>;
  joinedGroupIds?: Set<string>;
  followedPageIds?: Set<string>;
  nowMs?: number;
}

function getPostTimestampMs(post: Post): number {
  const ts = post.createdAt;
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof (ts as { seconds?: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return 0;
}

/**
 * Lightweight client-side ranking score (zero extra Firestore reads).
 * Balances engagement quality, freshness decay, gentle Creator Pro lift,
 * and subtle affinity for groups/pages the user follows.
 */
export function computePostRankScore(post: Post, ctx: RankingContext = {}): number {
  const nowMs = ctx.nowMs ?? Date.now();
  const createdMs = getPostTimestampMs(post);
  const ageHours = createdMs > 0 ? Math.max(0, (nowMs - createdMs) / 3_600_000) : 24;

  const likes = Math.max(0, Number(post.likesCount || 0));
  const comments = Math.max(0, Number(post.commentsCount || 0));
  const shares = Math.max(0, Number(post.sharesCount || 0));
  const views = Math.max(0, Math.min(2000, Number(post.viewsCount || 0)));

  const engagement = likes * 3 + comments * 5 + shares * 6 + views * 0.25;
  const baseQuality = 10 + engagement;

  // Gravity decay keeps engaging posts visible while giving new posts fair reach
  let score = baseQuality / Math.pow(ageHours + 2, 1.15);

  // Subtle boost for Creator Pro authors
  if (ctx.proUserIds?.has(post.authorId)) {
    score *= 1.25;
  }

  // Subtle interest boost for communities the user chose to join/follow
  if (
    (post.spaceType === 'group' && post.spaceId && ctx.joinedGroupIds?.has(post.spaceId)) ||
    (post.spaceType === 'page' && post.spaceId && ctx.followedPageIds?.has(post.spaceId))
  ) {
    score *= 1.2;
  }

  // Slight media variety boost so video links & posters shine in discovery
  if (post.postType === 'video_link') {
    score *= 1.08;
  } else if (post.postType === 'poster') {
    score *= 1.04;
  }

  return score;
}

/**
 * Prevents one author from dominating consecutive slots in the For You stream.
 */
function applyAuthorDiversity(sorted: Post[]): Post[] {
  const remaining = [...sorted];
  const result: Post[] = [];
  let lastAuthorId = '';

  while (remaining.length > 0) {
    let pickIndex = 0;
    if (lastAuthorId) {
      const differentAuthorIdx = remaining.findIndex((p) => p.authorId !== lastAuthorId);
      // Only swap if another author's post is within the next few slots
      if (differentAuthorIdx > 0 && differentAuthorIdx <= 3) {
        pickIndex = differentAuthorIdx;
      }
    }
    const [picked] = remaining.splice(pickIndex, 1);
    result.push(picked);
    lastAuthorId = picked.authorId;
  }

  return result;
}

export function rankPosts(
  posts: Post[],
  mode: FeedSortMode,
  ctx: RankingContext = {}
): Post[] {
  const featured: Post[] = [];
  const regular: Post[] = [];

  for (const post of posts) {
    if (isPostCurrentlyFeatured(post)) {
      featured.push(post);
    } else {
      regular.push(post);
    }
  }

  featured.sort((a, b) => getPostTimestampMs(b) - getPostTimestampMs(a));

  if (mode === 'latest') {
    regular.sort((a, b) => getPostTimestampMs(b) - getPostTimestampMs(a));
    return [...featured, ...regular];
  }

  const scored = regular.map((post) => ({
    post,
    score: computePostRankScore(post, ctx),
    createdMs: getPostTimestampMs(post),
  }));

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.createdMs - a.createdMs;
  });

  const diversified = applyAuthorDiversity(scored.map((s) => s.post));
  return [...featured, ...diversified];
}
