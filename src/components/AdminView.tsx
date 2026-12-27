import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BadgeCheck,
  Check,
  Megaphone,
  MessageCircle,
  Search,
  Settings,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AppSettings,
  PaymentPlan,
  PaymentRequest,
  Post,
  Profile,
  UserEntitlement,
} from '../types';
import {
  ADMIN_EMAIL,
  buildWhatsAppLink,
  getTodayDayKey,
  isPostCurrentlyFeatured,
  isProActive,
} from '../utils/limits';
import { formatCompactCount, formatRelativeTime, platformLabel } from '../utils/videoLinks';
import { Avatar } from './Avatar';

interface AdminViewProps {
  posts: Post[];
  appSettings: AppSettings;
  onSettingsUpdated: (next: AppSettings) => void;
  onOpenAuthor?: (authorId: string) => void;
}

const PLAN_LABELS: Record<PaymentPlan, string> = {
  paid_login: 'Paid Login',
  creator_pro: 'Creator Pro',
  featured_post: 'Featured Post',
};

export function AdminView({
  posts,
  appSettings,
  onSettingsUpdated,
  onOpenAuthor,
}: AdminViewProps) {
  const [section, setSection] = useState<'requests' | 'posts' | 'accounts' | 'pro' | 'settings'>('requests');
  const [statusFilter, setStatusFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [requests, setRequests] = useState<PaymentRequest[]>([]);
  const [entitlements, setEntitlements] = useState<UserEntitlement[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [totalAccounts, setTotalAccounts] = useState<number>(0);
  const [totalPostsCount, setTotalPostsCount] = useState<number>(posts.length);
  const [signupsToday, setSignupsToday] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeletePostId, setConfirmDeletePostId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  // Editable settings form state
  const [paidLoginEnabled, setPaidLoginEnabled] = useState(appSettings.paidLoginEnabled);
  const [loginFeeRs, setLoginFeeRs] = useState(String(appSettings.loginFeeRs));
  const [proFeeRs, setProFeeRs] = useState(String(appSettings.proFeeRs));
  const [featuredFeeRs, setFeaturedFeeRs] = useState(String(appSettings.featuredFeeRs));
  const [featuredDays, setFeaturedDays] = useState(String(appSettings.featuredDays));
  const [proDays, setProDays] = useState(String(appSettings.proDays));
  const [jazzCashNumber, setJazzCashNumber] = useState(appSettings.jazzCashNumber);
  const [jazzCashName, setJazzCashName] = useState(appSettings.jazzCashName);
  const [whatsappNumber, setWhatsappNumber] = useState(appSettings.whatsappNumber);
  const [maxDailySignups, setMaxDailySignups] = useState(String(appSettings.maxDailySignups));
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    setPaidLoginEnabled(appSettings.paidLoginEnabled);
    setLoginFeeRs(String(appSettings.loginFeeRs));
    setProFeeRs(String(appSettings.proFeeRs));
    setFeaturedFeeRs(String(appSettings.featuredFeeRs));
    setFeaturedDays(String(appSettings.featuredDays));
    setProDays(String(appSettings.proDays));
    setJazzCashNumber(appSettings.jazzCashNumber);
    setJazzCashName(appSettings.jazzCashName);
    setWhatsappNumber(appSettings.whatsappNumber);
    setMaxDailySignups(String(appSettings.maxDailySignups));
  }, [appSettings]);

  useEffect(() => {
    // Live requests & entitlements listeners (admin only)
    const reqQuery = query(collection(db, 'paymentRequests'), limit(100));
    const unsubReqs = onSnapshot(
      reqQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentRequest, 'id'>) }))
          .sort((a, b) => {
            const am = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
            const bm = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
            return bm - am;
          });
        setRequests(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'paymentRequests')
    );

    const entQuery = query(collection(db, 'entitlements'), limit(100));
    const unsubEnts = onSnapshot(
      entQuery,
      (snap) => {
        const items = snap.docs.map((d) => d.data() as UserEntitlement);
        setEntitlements(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'entitlements')
    );

    const profilesQuery = query(
      collection(db, 'profiles'),
      where('isPublic', '==', true),
      limit(100)
    );
    const unsubProfiles = onSnapshot(
      profilesQuery,
      (snap) => {
        const items = snap.docs.map((d) => d.data() as Profile);
        setProfiles(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'profiles')
    );

    // Quota-friendly aggregate counts & today's signup stat
    getCountFromServer(query(collection(db, 'profiles'), where('isPublic', '==', true)))
      .then((snap) => setTotalAccounts(snap.data().count))
      .catch(() => undefined);

    getCountFromServer(query(collection(db, 'posts'), where('isPublic', '==', true)))
      .then((snap) => setTotalPostsCount(snap.data().count))
      .catch(() => setTotalPostsCount(posts.length));

    getDoc(doc(db, 'signupStats', getTodayDayKey()))
      .then((snap) => {
        if (snap.exists()) {
          setSignupsToday(Number((snap.data() as { count?: number }).count || 0));
        }
      })
      .catch(() => undefined);

    return () => {
      unsubReqs();
      unsubEnts();
      unsubProfiles();
    };
  }, []);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3500);
  };

  const entitlementMap = useMemo(() => {
    const map = new Map<string, UserEntitlement>();
    entitlements.forEach((e) => map.set(e.uid, e));
    return map;
  }, [entitlements]);

  const profileMap = useMemo(() => {
    const map = new Map<string, Profile>();
    profiles.forEach((p) => map.set(p.uid, p));
    return map;
  }, [profiles]);

  const handleApprove = async (req: PaymentRequest) => {
    if (busyId || req.status !== 'pending') return;
    setBusyId(req.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'paymentRequests', req.id), {
        status: 'approved',
        adminNote: 'Verified by admin',
        updatedAt: serverTimestamp(),
      });

      if (req.plan === 'paid_login' || req.plan === 'creator_pro') {
        const entRef = doc(db, 'entitlements', req.userId);
        const entSnap = await getDoc(entRef);
        const existingEnt = entSnap.exists() ? (entSnap.data() as UserEntitlement) : null;
        const now = Date.now();
        const baseProMs =
          existingEnt?.proUntilMs && existingEnt.proUntilMs > now
            ? existingEnt.proUntilMs
            : now;

        batch.set(entRef, {
          uid: req.userId,
          loginApproved: req.plan === 'paid_login' ? true : Boolean(existingEnt?.loginApproved),
          isPro: req.plan === 'creator_pro' ? true : Boolean(existingEnt?.isPro),
          proUntilMs:
            req.plan === 'creator_pro'
              ? baseProMs + appSettings.proDays * 86_400_000
              : Number(existingEnt?.proUntilMs || 0),
          updatedAt: serverTimestamp(),
        });
      } else if (req.plan === 'featured_post' && req.targetPostId) {
        const postRef = doc(db, 'posts', req.targetPostId);
        const postSnap = await getDoc(postRef);
        if (postSnap.exists()) {
          batch.update(postRef, {
            isFeatured: true,
            featuredUntilMs: Date.now() + appSettings.featuredDays * 86_400_000,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      flashNotice(`Approved ${PLAN_LABELS[req.plan]} for @${req.userHandle}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `paymentRequests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (req: PaymentRequest) => {
    if (busyId || req.status !== 'pending') return;
    setBusyId(req.id);
    try {
      await updateDoc(doc(db, 'paymentRequests', req.id), {
        status: 'rejected',
        adminNote: 'TID could not be verified. Contact WhatsApp support.',
        updatedAt: serverTimestamp(),
      });
      flashNotice(`Rejected request from @${req.userHandle}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `paymentRequests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (busyId) return;
    setBusyId(postId);
    try {
      await deleteDoc(doc(db, 'posts', postId));
      setConfirmDeletePostId(null);
      setTotalPostsCount((c) => Math.max(0, c - 1));
      flashNotice('Post deleted permanently.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `posts/${postId}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleFeatured = async (post: Post) => {
    if (busyId) return;
    setBusyId(post.id);
    const currentlyFeatured = isPostCurrentlyFeatured(post);
    try {
      await updateDoc(doc(db, 'posts', post.id), {
        isFeatured: !currentlyFeatured,
        featuredUntilMs: !currentlyFeatured
          ? Date.now() + appSettings.featuredDays * 86_400_000
          : 0,
        updatedAt: serverTimestamp(),
      });
      flashNotice(
        !currentlyFeatured
          ? `Pinned post for ${appSettings.featuredDays} days.`
          : 'Removed featured highlight.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleGrantPro = async (uid: string, handle: string) => {
    if (busyId) return;
    setBusyId(uid);
    try {
      const existingEnt = entitlementMap.get(uid);
      const now = Date.now();
      const baseMs = existingEnt?.proUntilMs && existingEnt.proUntilMs > now ? existingEnt.proUntilMs : now;
      await setDoc(doc(db, 'entitlements', uid), {
        uid,
        loginApproved: Boolean(existingEnt?.loginApproved ?? true),
        isPro: true,
        proUntilMs: baseMs + appSettings.proDays * 86_400_000,
        updatedAt: serverTimestamp(),
      });
      flashNotice(`Granted Creator Pro (+${appSettings.proDays}d) to @${handle}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `entitlements/${uid}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokePro = async (uid: string, label?: string) => {
    if (busyId) return;
    setBusyId(uid);
    try {
      const existingEnt = entitlementMap.get(uid);
      await setDoc(doc(db, 'entitlements', uid), {
        uid,
        loginApproved: Boolean(existingEnt?.loginApproved),
        isPro: false,
        proUntilMs: 0,
        updatedAt: serverTimestamp(),
      });
      flashNotice(`Revoked Pro status${label ? ` for ${label}` : ''}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `entitlements/${uid}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    const nextSettings: AppSettings = {
      paidLoginEnabled,
      loginFeeRs: Math.min(10000, Math.max(0, Math.round(Number(loginFeeRs) || 0))),
      proFeeRs: Math.min(50000, Math.max(0, Math.round(Number(proFeeRs) || 0))),
      featuredFeeRs: Math.min(50000, Math.max(0, Math.round(Number(featuredFeeRs) || 0))),
      featuredDays: Math.min(30, Math.max(1, Math.round(Number(featuredDays) || 3))),
      proDays: Math.min(365, Math.max(1, Math.round(Number(proDays) || 30))),
      jazzCashNumber: jazzCashNumber.trim().slice(0, 20) || '03087703660',
      jazzCashName: jazzCashName.trim().slice(0, 60) || 'Faisal Saeed',
      whatsappNumber: whatsappNumber.trim().slice(0, 20) || '03430639086',
      maxDailySignups: Math.min(500, Math.max(1, Math.round(Number(maxDailySignups) || 50))),
    };
    try {
      await setDoc(doc(db, 'appSettings', 'config'), {
        ...nextSettings,
        updatedAt: serverTimestamp(),
      });
      onSettingsUpdated(nextSettings);
      flashNotice('App settings saved live.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'appSettings/config');
    } finally {
      setSavingSettings(false);
    }
  };

  const filteredRequests =
    statusFilter === 'all'
      ? requests
      : requests.filter((r) => r.status === statusFilter);

  const normalizedSearch = searchQuery.trim().toLowerCase();

  const filteredPosts = useMemo(() => {
    if (!normalizedSearch) return posts;
    return posts.filter(
      (p) =>
        p.authorName.toLowerCase().includes(normalizedSearch) ||
        p.authorHandle.toLowerCase().includes(normalizedSearch) ||
        p.text.toLowerCase().includes(normalizedSearch) ||
        p.platform.toLowerCase().includes(normalizedSearch)
    );
  }, [posts, normalizedSearch]);

  const filteredProfiles = useMemo(() => {
    if (!normalizedSearch) return profiles;
    return profiles.filter(
      (u) =>
        u.displayName.toLowerCase().includes(normalizedSearch) ||
        u.handle.toLowerCase().includes(normalizedSearch) ||
        u.uid.toLowerCase().includes(normalizedSearch)
    );
  }, [profiles, normalizedSearch]);

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const approvedRevenue = requests
    .filter((r) => r.status === 'approved')
    .reduce((sum, r) => sum + r.amountRs, 0);
  const activeProList = entitlements.filter((e) => isProActive(e));
  const displayedAccountsCount = Math.max(totalAccounts, profiles.length);
  const displayedPostsCount = Math.max(totalPostsCount, posts.length);

  return (
    <div className="space-y-5">
      {/* Header + KPIs */}
      <div className="bg-white rounded-2xl border border-[#E8EBF0] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#111827] flex items-center gap-2">
              <Shield className="w-5 h-5 text-[#2563EB]" />
              Admin Panel
            </h2>
            <p className="text-xs text-[#5B6472] mt-0.5">
              Visible &amp; unlocked only for {ADMIN_EMAIL}
            </p>
          </div>
          <span className="text-xs font-medium text-[#5B6472] tabular-nums">
            Login Mode:{' '}
            <strong className={appSettings.paidLoginEnabled ? 'text-[#2563EB]' : 'text-emerald-700'}>
              {appSettings.paidLoginEnabled ? `Paid (Rs. ${appSettings.loginFeeRs})` : 'Free'}
            </strong>
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="rounded-xl bg-[#F7F8FA] px-3.5 py-3">
            <p className="text-[#64748B]">Total Accounts</p>
            <p className="font-display text-xl font-bold text-[#111827] tabular-nums mt-0.5">
              {formatCompactCount(displayedAccountsCount)}
            </p>
          </div>
          <div className="rounded-xl bg-[#F7F8FA] px-3.5 py-3">
            <p className="text-[#64748B]">Signups Today</p>
            <p className="font-display text-xl font-bold text-[#111827] tabular-nums mt-0.5">
              {signupsToday}
              <span className="text-xs font-normal text-[#64748B]">/{appSettings.maxDailySignups}</span>
            </p>
          </div>
          <div className="rounded-xl bg-[#F7F8FA] px-3.5 py-3">
            <p className="text-[#64748B]">Total Posts</p>
            <p className="font-display text-xl font-bold text-[#111827] tabular-nums mt-0.5">
              {formatCompactCount(displayedPostsCount)}
            </p>
          </div>
          <div className="rounded-xl bg-[#F7F8FA] px-3.5 py-3">
            <p className="text-[#64748B]">Pending TIDs</p>
            <p className="font-display text-xl font-bold text-amber-700 tabular-nums mt-0.5">
              {pendingCount}
            </p>
          </div>
          <div className="rounded-xl bg-[#F7F8FA] px-3.5 py-3">
            <p className="text-[#64748B]">Approved</p>
            <p className="font-display text-xl font-bold text-emerald-700 tabular-nums mt-0.5">
              Rs. {approvedRevenue}
            </p>
          </div>
          <div className="rounded-xl bg-[#F7F8FA] px-3.5 py-3">
            <p className="text-[#64748B]">Active Pro</p>
            <p className="font-display text-xl font-bold text-[#2563EB] tabular-nums mt-0.5">
              {activeProList.length}
            </p>
          </div>
        </div>
      </div>

      {notice && (
        <div className="flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5">
          <Check className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Section Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-[#EAECEF] overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setSection('requests')}
          className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer whitespace-nowrap shrink-0 ${
            section === 'requests' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#5B6472]'
          }`}
        >
          Payments ({pendingCount})
        </button>
        <button
          type="button"
          onClick={() => {
            setSection('posts');
            setSearchQuery('');
          }}
          className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer whitespace-nowrap shrink-0 ${
            section === 'posts' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#5B6472]'
          }`}
        >
          Posts ({posts.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setSection('accounts');
            setSearchQuery('');
          }}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer whitespace-nowrap shrink-0 ${
            section === 'accounts' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#5B6472]'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          Accounts ({displayedAccountsCount})
        </button>
        <button
          type="button"
          onClick={() => setSection('pro')}
          className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer whitespace-nowrap shrink-0 ${
            section === 'pro' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#5B6472]'
          }`}
        >
          Active Pro ({activeProList.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('settings')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer whitespace-nowrap shrink-0 ${
            section === 'settings' ? 'bg-white text-[#111827] shadow-sm' : 'text-[#5B6472]'
          }`}
        >
          <Settings className="w-3.5 h-3.5" />
          Settings
        </button>
      </div>

      {/* PAYMENTS QUEUE */}
      {section === 'requests' && (
        <div className="bg-white rounded-2xl border border-[#E8EBF0] p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize cursor-pointer ${
                  statusFilter === st
                    ? 'bg-[#111827] text-white'
                    : 'bg-[#F3F4F6] text-[#5B6472] hover:text-[#111827]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>

          {filteredRequests.length === 0 ? (
            <p className="text-sm text-[#64748B] py-8 text-center">
              No {statusFilter === 'all' ? '' : statusFilter} payment requests.
            </p>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {filteredRequests.map((req) => (
                <div
                  key={req.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-semibold text-[#111827]">
                        {req.userName}
                      </span>
                      <span className="text-xs text-[#64748B]">@{req.userHandle}</span>
                      <span className="text-xs font-medium text-[#2563EB]">
                        {PLAN_LABELS[req.plan]}
                      </span>
                      <span className="text-xs font-bold text-[#111827] tabular-nums">
                        Rs. {req.amountRs}
                      </span>
                    </div>
                    <p className="text-xs text-[#374151] tabular-nums">
                      TID: <span className="font-semibold">{req.tid}</span> · Sender:{' '}
                      {req.senderNumber} · {formatRelativeTime(req.createdAt)}
                    </p>
                    {req.targetPostId && (
                      <p className="text-xs text-[#64748B] truncate max-w-lg">
                        Post: {req.targetPostText || req.targetPostId}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={buildWhatsAppLink(
                        req.senderNumber,
                        `Assalam o Alaikum ${req.userName}, regarding your Loopia ${PLAN_LABELS[req.plan]} request (TID: ${req.tid}).`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      title="Message sender on WhatsApp"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </a>
                    {req.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleApprove(req)}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleReject(req)}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-semibold hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </>
                    ) : (
                      <span
                        className={`text-xs font-semibold capitalize px-2.5 py-1.5 rounded-lg ${
                          req.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-600'
                        }`}
                      >
                        {req.status}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* POSTS MODERATION TAB */}
      {section === 'posts' && (
        <div className="bg-white rounded-2xl border border-[#E8EBF0] p-5 space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search posts by creator, @handle, text, or platform..."
              className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
            />
          </div>

          {filteredPosts.length === 0 ? (
            <p className="text-sm text-[#64748B] py-8 text-center">No matching posts found.</p>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {filteredPosts.map((post) => {
                const featured = isPostCurrentlyFeatured(post);
                return (
                  <div
                    key={post.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <Avatar src={post.authorPhoto} name={post.authorName} size="sm" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-semibold text-[#111827]">{post.authorName}</span>
                          <span className="text-[#64748B]">@{post.authorHandle}</span>
                          <span className="text-[#94A3B8]">·</span>
                          <span className="text-[#64748B]">
                            {post.platform !== 'none'
                              ? platformLabel(post.platform)
                              : post.postType === 'poster'
                                ? 'Poster'
                                : 'Text'}
                          </span>
                          <span className="text-[#94A3B8]">·</span>
                          <span className="text-[#64748B]">{formatRelativeTime(post.createdAt)}</span>
                          {featured && (
                            <span className="inline-flex items-center gap-1 text-amber-700 font-semibold">
                              <Megaphone className="w-3 h-3" />
                              Featured
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-[#1F2937] mt-0.5 line-clamp-2 break-words">
                          {post.text || post.videoUrl || 'Media poster'}
                        </p>
                        <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                          {formatCompactCount(post.viewsCount ?? 0)} views ·{' '}
                          {formatCompactCount(post.likesCount)} likes ·{' '}
                          {formatCompactCount(post.commentsCount)} comments ·{' '}
                          {formatCompactCount(post.sharesCount ?? 0)} shares
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === post.id}
                        onClick={() => handleToggleFeatured(post)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-50 ${
                          featured
                            ? 'bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100'
                            : 'bg-[#F3F4F6] text-[#374151] hover:bg-slate-200'
                        }`}
                      >
                        <Megaphone className="w-3.5 h-3.5" />
                        {featured ? 'Unpin' : `Pin ${appSettings.featuredDays}d`}
                      </button>

                      {confirmDeletePostId === post.id ? (
                        <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                          <span className="text-[11px] font-medium text-rose-700">Delete?</span>
                          <button
                            type="button"
                            disabled={busyId === post.id}
                            onClick={() => handleDeletePost(post.id)}
                            className="px-1.5 py-0.5 text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer disabled:opacity-50"
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePostId(null)}
                            className="px-1 text-[11px] text-[#5B6472] hover:text-[#111827] cursor-pointer"
                          >
                            No
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePostId(post.id)}
                          aria-label="Delete post"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-medium hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ACCOUNTS DIRECTORY TAB */}
      {section === 'accounts' && (
        <div className="bg-white rounded-2xl border border-[#E8EBF0] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5B6472]">
            <span>
              Total registered accounts: <strong className="text-[#111827] tabular-nums">{displayedAccountsCount}</strong>
            </span>
            <span className="tabular-nums">
              New today: <strong className="text-[#111827]">{signupsToday} / {appSettings.maxDailySignups}</strong>
            </span>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search accounts by name or @handle..."
              className="w-full h-10 pl-10 pr-3.5 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
            />
          </div>

          {filteredProfiles.length === 0 ? (
            <p className="text-sm text-[#64748B] py-8 text-center">No accounts found.</p>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {filteredProfiles.map((user) => {
                const ent = entitlementMap.get(user.uid);
                const userPro = isProActive(ent);
                const userPostCount = posts.filter((p) => p.authorId === user.uid).length;
                return (
                  <div
                    key={user.uid}
                    className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenAuthor?.(user.uid)}
                      className="flex items-center gap-3 min-w-0 text-left cursor-pointer group"
                    >
                      <Avatar src={user.photoURL} name={user.displayName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#111827] group-hover:text-[#2563EB] inline-flex items-center gap-1">
                          <span className="truncate">{user.displayName}</span>
                          {userPro && <BadgeCheck className="w-4 h-4 text-[#2563EB] shrink-0" />}
                        </p>
                        <p className="text-[#64748B] tabular-nums">
                          @{user.handle} · {userPostCount} {userPostCount === 1 ? 'post' : 'posts'}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-2 shrink-0">
                      {userPro ? (
                        <button
                          type="button"
                          disabled={busyId === user.uid}
                          onClick={() => handleRevokePro(user.uid, `@${user.handle}`)}
                          className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-medium hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                        >
                          Revoke Pro
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === user.uid}
                          onClick={() => handleGrantPro(user.uid, user.handle)}
                          className="px-3 py-1.5 rounded-lg bg-blue-50 text-[#2563EB] border border-blue-200 font-medium hover:bg-blue-100 cursor-pointer disabled:opacity-50"
                        >
                          Give Pro {appSettings.proDays}d
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ACTIVE PRO TAB */}
      {section === 'pro' && (
        <div className="bg-white rounded-2xl border border-[#E8EBF0] p-5 space-y-3">
          <h3 className="font-display text-sm font-semibold text-[#111827]">
            Verified Creator Pro Members
          </h3>
          {activeProList.length === 0 ? (
            <p className="text-sm text-[#64748B] py-6 text-center">
              No active Creator Pro members yet.
            </p>
          ) : (
            <div className="divide-y divide-[#F1F5F9]">
              {activeProList.map((ent) => {
                const prof = profileMap.get(ent.uid);
                return (
                  <div
                    key={ent.uid}
                    className="py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <BadgeCheck className="w-4 h-4 text-[#2563EB] shrink-0" />
                      <span className="font-medium text-[#111827] truncate">
                        {prof ? `${prof.displayName} (@${prof.handle})` : ent.uid}
                      </span>
                      <span className="text-[#64748B] shrink-0">
                        until {new Date(ent.proUntilMs).toLocaleDateString()}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === ent.uid}
                      onClick={() => handleRevokePro(ent.uid, prof ? `@${prof.handle}` : undefined)}
                      className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-medium hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                    >
                      Revoke Pro
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SETTINGS TAB */}
      {section === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white rounded-2xl border border-[#E8EBF0] p-5 space-y-5"
        >
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-[#F1F5F9]">
            <div>
              <h3 className="font-display text-sm font-semibold text-[#111827]">
                Paid Login Mode (Rs. {loginFeeRs})
              </h3>
              <p className="text-xs text-[#5B6472] mt-0.5">
                Turn ON when you want new users to pay via JazzCash and wait for your approval before entering.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPaidLoginEnabled((v) => !v)}
              className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                paidLoginEnabled ? 'bg-[#2563EB]' : 'bg-slate-300'
              }`}
              aria-pressed={paidLoginEnabled}
              aria-label="Toggle Paid Login Mode"
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                  paidLoginEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs">
            <div>
              <label className="block font-medium text-[#5B6472] mb-1">
                Paid Login Fee (Rs.)
              </label>
              <input
                type="number"
                min={0}
                max={10000}
                value={loginFeeRs}
                onChange={(e) => setLoginFeeRs(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-[#5B6472] mb-1">
                Creator Pro Fee (Rs.)
              </label>
              <input
                type="number"
                min={0}
                max={50000}
                value={proFeeRs}
                onChange={(e) => setProFeeRs(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-[#5B6472] mb-1">
                Featured Post Fee (Rs.)
              </label>
              <input
                type="number"
                min={0}
                max={50000}
                value={featuredFeeRs}
                onChange={(e) => setFeaturedFeeRs(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs">
            <div>
              <label className="block font-medium text-[#5B6472] mb-1">
                Pro Duration (Days)
              </label>
              <input
                type="number"
                min={1}
                max={365}
                value={proDays}
                onChange={(e) => setProDays(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-[#5B6472] mb-1">
                Featured Duration (Days)
              </label>
              <input
                type="number"
                min={1}
                max={30}
                value={featuredDays}
                onChange={(e) => setFeaturedDays(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-[#5B6472] mb-1">
                Daily Signup Cap
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={maxDailySignups}
                onChange={(e) => setMaxDailySignups(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-xs">
            <div>
              <label className="block font-medium text-[#5B6472] mb-1">
                JazzCash Number
              </label>
              <input
                type="text"
                value={jazzCashNumber}
                onChange={(e) => setJazzCashNumber(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-[#5B6472] mb-1">
                JazzCash Account Name
              </label>
              <input
                type="text"
                value={jazzCashName}
                onChange={(e) => setJazzCashName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm"
              />
            </div>
            <div>
              <label className="block font-medium text-[#5B6472] mb-1">
                WhatsApp Support Number
              </label>
              <input
                type="text"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-[#F1F5F9]">
            <button
              type="submit"
              disabled={savingSettings}
              className="px-5 py-2.5 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {savingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
