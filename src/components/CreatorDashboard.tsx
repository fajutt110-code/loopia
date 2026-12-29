import { useMemo } from 'react';
import {
  Eye,
  Heart,
  MessageCircle,
  Share2,
  TrendingUp,
  ShieldCheck,
} from 'lucide-react';
import type { Post } from '../types';
import { getEffectiveLimits, isSameUtcDay, type UserLimits } from '../utils/limits';
import { formatCompactCount, platformLabel } from '../utils/videoLinks';

interface CreatorDashboardProps {
  title: string;
  subtitle?: string;
  posts: Post[];
  mode: 'profile' | 'page';
  isPro?: boolean;
  userLimits?: UserLimits;
  followersCount?: number;
  ownedPagesCount?: number;
  createdGroupsCount?: number;
  onOpenRules?: () => void;
}

export function CreatorDashboard({
  title,
  subtitle,
  posts,
  mode,
  isPro = false,
  userLimits,
  followersCount,
  ownedPagesCount = 0,
  createdGroupsCount = 0,
  onOpenRules,
}: CreatorDashboardProps) {
  const effectiveLimits = getEffectiveLimits(isPro);
  const stats = useMemo(() => {
    let totalViews = 0;
    let totalLikes = 0;
    let totalComments = 0;
    let totalShares = 0;
    let postsToday = 0;

    for (const p of posts) {
      totalViews += p.viewsCount ?? 0;
      totalLikes += p.likesCount ?? 0;
      totalComments += p.commentsCount ?? 0;
      totalShares += p.sharesCount ?? 0;
      if (isSameUtcDay(p.createdAt)) postsToday += 1;
    }

    const totalEngaged = totalLikes + totalComments + totalShares;
    const engagementRate =
      totalViews > 0 ? Math.min(100, (totalEngaged / totalViews) * 100) : 0;

    const topPosts = [...posts]
      .sort((a, b) => {
        const aScore = (a.viewsCount ?? 0) + a.likesCount * 2 + a.commentsCount * 3 + (a.sharesCount ?? 0) * 3;
        const bScore = (b.viewsCount ?? 0) + b.likesCount * 2 + b.commentsCount * 3 + (b.sharesCount ?? 0) * 3;
        return bScore - aScore;
      })
      .slice(0, 3);

    return {
      totalViews,
      totalLikes,
      totalComments,
      totalShares,
      totalEngaged,
      engagementRate,
      postsToday,
      topPosts,
    };
  }, [posts]);

  const metrics = [
    { label: 'Total Views', value: formatCompactCount(stats.totalViews), icon: Eye },
    { label: 'Total Likes', value: formatCompactCount(stats.totalLikes), icon: Heart },
    { label: 'Engaged', value: formatCompactCount(stats.totalEngaged), icon: TrendingUp },
    { label: 'Comments', value: formatCompactCount(stats.totalComments), icon: MessageCircle },
    { label: 'Shares', value: formatCompactCount(stats.totalShares), icon: Share2 },
    {
      label: mode === 'page' ? 'Followers' : 'Engagement',
      value:
        mode === 'page'
          ? formatCompactCount(followersCount ?? 0)
          : `${stats.engagementRate.toFixed(1)}%`,
      icon: TrendingUp,
    },
  ];

  const todayPostCount =
    mode === 'page'
      ? stats.postsToday
      : Math.max(userLimits?.dailyPosts ?? 0, 0);

  const postLimitMax =
    mode === 'page' ? effectiveLimits.maxDailyPagePosts : effectiveLimits.maxDailyProfilePosts;

  return (
    <section className="surface-card p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold tracking-[-0.015em] text-[#0B1220]">
            {title}
          </h3>
          <p className="text-xs text-[#525E70] mt-0.5">
            {subtitle || `Insights across ${posts.length} published ${posts.length === 1 ? 'post' : 'posts'}`}
          </p>
        </div>

        {onOpenRules && (
          <button
            type="button"
            onClick={onOpenRules}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F6F8FB] border border-[#E5E9F0] text-xs font-semibold text-[#0B1220] hover:bg-[#EEF1F6] transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB]" />
            Posting Rules
          </button>
        )}
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {metrics.map((m) => {
          const Icon = m.icon;
          return (
            <div
              key={m.label}
              className="rounded-xl bg-[#F6F8FB] px-3.5 py-3 flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-1 text-[#525E70]">
                <span className="text-[11px] font-medium truncate">{m.label}</span>
                <Icon className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
              </div>
              <p className="font-display text-xl font-bold tracking-[-0.02em] text-[#0B1220] tabular-nums">
                {m.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Fair-Use Limit Bars */}
      <div className="pt-4 border-t border-[#EEF1F6] space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="font-display text-xs font-bold tracking-[-0.01em] text-[#0B1220]">
            Daily &amp; Account Limits
          </h4>
          <span className="text-[11px] text-[#838FA1]">Resets daily (UTC)</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
          <QuotaBar
            label={mode === 'page' ? 'Page posts today' : 'Profile posts today'}
            used={todayPostCount}
            max={postLimitMax}
          />
          {mode === 'profile' && (
            <>
              <QuotaBar
                label="Pages created"
                used={Math.max(userLimits?.pagesCreated ?? 0, ownedPagesCount)}
                max={effectiveLimits.maxPagesPerProfile}
              />
              <QuotaBar
                label="Groups created"
                used={Math.max(userLimits?.groupsCreated ?? 0, createdGroupsCount)}
                max={effectiveLimits.maxGroupsPerProfile}
              />
              <QuotaBar
                label="Comments today"
                used={userLimits?.dailyComments ?? 0}
                max={effectiveLimits.maxDailyComments}
              />
            </>
          )}
          {mode === 'page' && (
            <QuotaBar
              label="Engagement rate"
              used={Math.round(stats.engagementRate)}
              max={100}
              suffix="%"
            />
          )}
        </div>
      </div>

      {/* Top Posts */}
      {stats.topPosts.length > 0 && (
        <div className="pt-4 border-t border-[#EEF1F6] space-y-2.5">
          <h4 className="font-display text-xs font-bold tracking-[-0.01em] text-[#0B1220]">
            Top Performing Posts
          </h4>
          <div className="divide-y divide-[#EEF1F6]">
            {stats.topPosts.map((post) => {
              const engaged = post.likesCount + post.commentsCount + (post.sharesCount ?? 0);
              return (
                <div
                  key={post.id}
                  className="py-2.5 flex items-center justify-between gap-4 text-xs"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0B1220] truncate">
                      {post.text || `${platformLabel(post.platform) || 'Poster'} post`}
                    </p>
                    <p className="text-[#838FA1] mt-0.5">
                      {post.platform !== 'none'
                        ? platformLabel(post.platform)
                        : post.postType === 'poster'
                          ? 'Poster'
                          : 'Text post'}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0 text-[#525E70] tabular-nums font-medium">
                    <span>{formatCompactCount(post.viewsCount ?? 0)} views</span>
                    <span>{formatCompactCount(post.likesCount)} likes</span>
                    <span className="hidden sm:inline">{formatCompactCount(engaged)} engaged</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function QuotaBar({
  label,
  used,
  max,
  suffix = '',
}: {
  label: string;
  used: number;
  max: number;
  suffix?: string;
}) {
  const safeUsed = Math.min(Math.max(0, used), max);
  const pct = max > 0 ? Math.min(100, (safeUsed / max) * 100) : 0;
  const atLimit = !suffix && used >= max;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[#525E70] truncate">{label}</span>
        <span
          className={`font-semibold tabular-nums whitespace-nowrap ${
            atLimit ? 'text-rose-600' : 'text-[#0B1220]'
          }`}
        >
          {suffix ? `${used}${suffix}` : `${used} / ${max}`}
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-[#E8ECF2] overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            atLimit ? 'bg-rose-500' : 'bg-[#2563EB]'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
