import type { AppSettings, Post, UserEntitlement } from '../types';

export const ADMIN_EMAIL = 'fajutt110@gmail.com';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  paidLoginEnabled: false,
  loginFeeRs: 100,
  proFeeRs: 300,
  featuredFeeRs: 200,
  featuredDays: 3,
  proDays: 30,
  jazzCashNumber: '03087703660',
  jazzCashName: 'Faisal Saeed',
  whatsappNumber: '03430639086',
  maxDailySignups: 50,
};

export const APP_LIMITS = {
  maxDailySignups: 50,
  maxDailyProfilePosts: 2,
  maxDailyPagePosts: 2,
  maxPagesPerProfile: 1,
  maxGroupsPerProfile: 2,
  maxDailyComments: 20,
  maxDailyMessages: 50,
} as const;

export const PRO_LIMITS = {
  maxDailyProfilePosts: 10,
  maxDailyPagePosts: 10,
  maxPagesPerProfile: 3,
  maxGroupsPerProfile: 5,
  maxDailyComments: 50,
  maxDailyMessages: 100,
} as const;

export function getEffectiveLimits(isPro: boolean) {
  return isPro
    ? { maxDailySignups: APP_LIMITS.maxDailySignups, ...PRO_LIMITS }
    : { ...APP_LIMITS };
}

export function isProActive(entitlement?: UserEntitlement | null): boolean {
  if (!entitlement || !entitlement.isPro) return false;
  if (!entitlement.proUntilMs) return false;
  return entitlement.proUntilMs > Date.now();
}

export function isPostCurrentlyFeatured(post: Post): boolean {
  if (!post.isFeatured || !post.featuredUntilMs) return false;
  return post.featuredUntilMs > Date.now();
}

export function buildWhatsAppLink(phone: string, message: string): string {
  const digits = phone.replace(/\D/g, '');
  const intl = digits.startsWith('0')
    ? `92${digits.slice(1)}`
    : digits.startsWith('92')
      ? digits
      : `92${digits}`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(message)}`;
}

export function getTodayDayKey(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isSameUtcDay(
  ts?: { toDate?: () => Date } | null,
  dayKey: string = getTodayDayKey()
): boolean {
  if (!ts || typeof ts.toDate !== 'function') return false;
  const d = ts.toDate();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}` === dayKey;
}

export interface UserLimits {
  uid: string;
  dayKey: string;
  dailyPosts: number;
  dailyComments: number;
  dailyMessages: number;
  pagesCreated: number;
  groupsCreated: number;
}

export function normalizeUserLimits(
  uid: string,
  raw?: Partial<UserLimits> | null
): UserLimits {
  const today = getTodayDayKey();
  const isToday = raw?.dayKey === today;
  return {
    uid,
    dayKey: today,
    dailyPosts: isToday ? Number(raw?.dailyPosts || 0) : 0,
    dailyComments: isToday ? Number(raw?.dailyComments || 0) : 0,
    dailyMessages: isToday ? Number(raw?.dailyMessages || 0) : 0,
    pagesCreated: Number(raw?.pagesCreated || 0),
    groupsCreated: Number(raw?.groupsCreated || 0),
  };
}

const VIEWED_STORAGE_KEY = 'loopia_viewed_posts_v1';

export function hasViewedPostInSession(postId: string): boolean {
  try {
    const raw = sessionStorage.getItem(VIEWED_STORAGE_KEY);
    if (!raw) return false;
    const list: string[] = JSON.parse(raw);
    return Array.isArray(list) && list.includes(postId);
  } catch {
    return false;
  }
}

export function markPostViewedInSession(postId: string): void {
  try {
    const raw = sessionStorage.getItem(VIEWED_STORAGE_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    const safeList = Array.isArray(list) ? list : [];
    if (!safeList.includes(postId)) {
      safeList.push(postId);
      // Keep bounded in session storage
      const trimmed = safeList.slice(-200);
      sessionStorage.setItem(VIEWED_STORAGE_KEY, JSON.stringify(trimmed));
    }
  } catch {
    // ignore storage errors
  }
}
