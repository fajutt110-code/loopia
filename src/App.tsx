import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  Clock,
  Compass,
  Flag,
  Flame,
  Home,
  MessageCircle,
  PlaySquare,
  Plus,
  Shield,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  User as UserIcon,
  Users,
  Video,
  Image as ImageIcon,
  FileText,
} from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './firebase';
import type {
  AppSettings,
  Friendship,
  Group,
  NavTab,
  Page,
  Post,
  PostType,
  Profile,
  SpaceType,
  UserEntitlement,
} from './types';
import {
  ADMIN_EMAIL,
  APP_LIMITS,
  DEFAULT_APP_SETTINGS,
  getEffectiveLimits,
  getTodayDayKey,
  isProActive,
  normalizeUserLimits,
  type UserLimits,
} from './utils/limits';
import { loadSampleCommunity } from './utils/seedData';
import { rankPosts, type FeedSortMode } from './utils/ranking';
import { buildConversationId, sanitizeHandle, sanitizeHttpsUrl } from './utils/videoLinks';
import { AdminView } from './components/AdminView';
import { Avatar } from './components/Avatar';
import { ChatView } from './components/ChatView';
import { CreatePostModal } from './components/CreatePostModal';
import { GroupsView } from './components/GroupsView';
import { LandingView } from './components/LandingView';
import { PagesView } from './components/PagesView';
import { PaidLoginGate } from './components/PaidLoginGate';
import { PostCard } from './components/PostCard';
import { PostingRulesModal } from './components/PostingRulesModal';
import { ProfileView } from './components/ProfileView';
import { ReelsView } from './components/ReelsView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';

type FeedFilter = 'all' | 'video_link' | 'poster' | 'youtube' | 'tiktok' | 'instagram';

type NavSnapshot = {
  tab: NavTab;
  groupId: string | null;
  pageId: string | null;
  profileId: string | null;
  conversationId: string | null;
};

const NAV_STORAGE_KEY = 'loopia_nav_state';
const FEED_PREFS_STORAGE_KEY = 'loopia_feed_prefs';
const VALID_TABS: readonly NavTab[] = ['feed', 'reels', 'groups', 'pages', 'chat', 'profile', 'admin'];
const VALID_FEED_FILTERS: readonly FeedFilter[] = ['all', 'video_link', 'poster', 'youtube', 'tiktok', 'instagram'];
const VALID_SORT_MODES: readonly FeedSortMode[] = ['for_you', 'latest'];

const DEFAULT_NAV_SNAPSHOT: NavSnapshot = {
  tab: 'feed',
  groupId: null,
  pageId: null,
  profileId: null,
  conversationId: null,
};

function sanitizeNavId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 120) return null;
  return /^[A-Za-z0-9_-]+$/.test(trimmed) ? trimmed : null;
}

function normalizeNavSnapshot(raw: unknown): NavSnapshot {
  if (!raw || typeof raw !== 'object') return DEFAULT_NAV_SNAPSHOT;
  const candidate = raw as Partial<NavSnapshot>;
  const tab = VALID_TABS.includes(candidate.tab as NavTab)
    ? (candidate.tab as NavTab)
    : 'feed';
  return {
    tab,
    groupId: sanitizeNavId(candidate.groupId),
    pageId: sanitizeNavId(candidate.pageId),
    profileId: sanitizeNavId(candidate.profileId),
    conversationId: sanitizeNavId(candidate.conversationId),
  };
}

function parseNavHash(hash: string): NavSnapshot | null {
  const clean = hash.replace(/^#\/?/, '').trim();
  if (!clean) return null;
  const parts = clean.split('/').filter(Boolean);
  const first = parts[0] as NavTab;
  if (!VALID_TABS.includes(first)) return null;
  const second = parts[1] ? sanitizeNavId(decodeURIComponent(parts[1])) : null;
  return {
    tab: first,
    groupId: first === 'groups' ? second : null,
    pageId: first === 'pages' ? second : null,
    profileId: first === 'profile' ? second : null,
    conversationId: first === 'chat' ? second : null,
  };
}

function buildNavHash(snap: NavSnapshot): string {
  if (snap.tab === 'groups' && snap.groupId) return `#/groups/${encodeURIComponent(snap.groupId)}`;
  if (snap.tab === 'pages' && snap.pageId) return `#/pages/${encodeURIComponent(snap.pageId)}`;
  if (snap.tab === 'profile' && snap.profileId) return `#/profile/${encodeURIComponent(snap.profileId)}`;
  if (snap.tab === 'chat' && snap.conversationId) return `#/chat/${encodeURIComponent(snap.conversationId)}`;
  if (snap.tab === 'feed') return '#/feed';
  return `#/${snap.tab}`;
}

function readInitialNavSnapshot(): NavSnapshot {
  try {
    const fromHash = parseNavHash(window.location.hash);
    if (fromHash) return fromHash;
  } catch {
    // ignore
  }
  try {
    const histState = window.history.state as { loopiaNav?: unknown } | null;
    if (histState?.loopiaNav) return normalizeNavSnapshot(histState.loopiaNav);
  } catch {
    // ignore
  }
  try {
    const saved = window.sessionStorage.getItem(NAV_STORAGE_KEY);
    if (saved) return normalizeNavSnapshot(JSON.parse(saved));
  } catch {
    // ignore
  }
  return DEFAULT_NAV_SNAPSHOT;
}

function persistNavSnapshot(snap: NavSnapshot) {
  try {
    window.sessionStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(snap));
  } catch {
    // ignore
  }
}

function readInitialFeedPrefs(): { filter: FeedFilter; sort: FeedSortMode } {
  try {
    const raw = window.sessionStorage.getItem(FEED_PREFS_STORAGE_KEY);
    if (!raw) return { filter: 'all', sort: 'for_you' };
    const parsed = JSON.parse(raw) as { filter?: FeedFilter; sort?: FeedSortMode };
    return {
      filter: VALID_FEED_FILTERS.includes(parsed.filter as FeedFilter)
        ? (parsed.filter as FeedFilter)
        : 'all',
      sort: VALID_SORT_MODES.includes(parsed.sort as FeedSortMode)
        ? (parsed.sort as FeedSortMode)
        : 'for_you',
    };
  } catch {
    return { filter: 'all', sort: 'for_you' };
  }
}

export default function App() {
  const initialNavRef = useRef<NavSnapshot | null>(null);
  if (initialNavRef.current === null) {
    initialNavRef.current = readInitialNavSnapshot();
  }
  const initialFeedPrefsRef = useRef<{ filter: FeedFilter; sort: FeedSortMode } | null>(null);
  if (initialFeedPrefsRef.current === null) {
    initialFeedPrefsRef.current = readInitialFeedPrefs();
  }

  const [authReady, setAuthReady] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authEmailVerified, setAuthEmailVerified] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authError, setAuthError] = useState('');

  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [myEntitlement, setMyEntitlement] = useState<UserEntitlement | null>(null);
  const [entitlementLoaded, setEntitlementLoaded] = useState(false);
  const [proUserIds, setProUserIds] = useState<Set<string>>(new Set());

  const [activeTab, setActiveTab] = useState<NavTab>(initialNavRef.current.tab);
  const [feedFilter, setFeedFilter] = useState<FeedFilter>(initialFeedPrefsRef.current.filter);
  const [feedSortMode, setFeedSortMode] = useState<FeedSortMode>(initialFeedPrefsRef.current.sort);

  const [posts, setPosts] = useState<Post[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [pages, setPages] = useState<Page[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [joinedGroupIds, setJoinedGroupIds] = useState<Set<string>>(new Set());
  const [followedPageIds, setFollowedPageIds] = useState<Set<string>>(new Set());
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [seeding, setSeeding] = useState(false);

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(initialNavRef.current.groupId);
  const [selectedPageId, setSelectedPageId] = useState<string | null>(initialNavRef.current.pageId);
  const [viewedProfileId, setViewedProfileId] = useState<string | null>(initialNavRef.current.profileId);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(initialNavRef.current.conversationId);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [userLimits, setUserLimits] = useState<UserLimits>(() =>
    normalizeUserLimits('pending')
  );
  const [createDefaultType, setCreateDefaultType] = useState<PostType>('video_link');
  const [createDefaultSpace, setCreateDefaultSpace] = useState<
    { type: SpaceType; id: string; name: string } | undefined
  >(undefined);

  const isPoppingRef = useRef(false);
  const hasSeededHistoryRef = useRef(false);
  const lastSnapKeyRef = useRef('');
  const historyStackRef = useRef<NavSnapshot[]>([]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(
        FEED_PREFS_STORAGE_KEY,
        JSON.stringify({ filter: feedFilter, sort: feedSortMode })
      );
    } catch {
      // ignore
    }
  }, [feedFilter, feedSortMode]);

  useEffect(() => {
    if (!profile) {
      hasSeededHistoryRef.current = false;
      historyStackRef.current = [];
      lastSnapKeyRef.current = '';
      return;
    }
    const snap: NavSnapshot = {
      tab: activeTab,
      groupId: selectedGroupId,
      pageId: selectedPageId,
      profileId: viewedProfileId,
      conversationId: activeConversationId,
    };
    const key = JSON.stringify(snap);
    const nextHash = buildNavHash(snap);

    persistNavSnapshot(snap);

    if (!hasSeededHistoryRef.current) {
      hasSeededHistoryRef.current = true;
      lastSnapKeyRef.current = key;
      historyStackRef.current = [snap];
      try {
        window.history.replaceState({ loopiaNav: snap }, '', nextHash);
      } catch {
        // Ignore history restrictions in sandboxed frames
      }
      return;
    }

    if (isPoppingRef.current) {
      isPoppingRef.current = false;
      lastSnapKeyRef.current = key;
      return;
    }

    if (key === lastSnapKeyRef.current) return;
    lastSnapKeyRef.current = key;
    historyStackRef.current.push(snap);
    if (historyStackRef.current.length > 40) {
      historyStackRef.current.shift();
    }
    try {
      window.history.pushState({ loopiaNav: snap }, '', nextHash);
    } catch {
      // Ignore history restrictions in sandboxed frames
    }
  }, [profile, activeTab, selectedGroupId, selectedPageId, viewedProfileId, activeConversationId]);

  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      const state = event.state as { loopiaNav?: unknown } | null;
      const target: NavSnapshot = state?.loopiaNav
        ? normalizeNavSnapshot(state.loopiaNav)
        : parseNavHash(window.location.hash) || DEFAULT_NAV_SNAPSHOT;
      if (historyStackRef.current.length > 1) {
        historyStackRef.current.pop();
      } else {
        historyStackRef.current = [target];
      }
      isPoppingRef.current = true;
      persistNavSnapshot(target);
      setCreateModalOpen(false);
      setRulesModalOpen(false);
      setActiveTab(target.tab);
      setSelectedGroupId(target.groupId);
      setSelectedPageId(target.pageId);
      setViewedProfileId(target.profileId);
      setActiveConversationId(target.conversationId);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    testConnection();
  }, []);

  // Auth readiness gate, daily signup cap, and profile/limits provisioning
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setAuthEmail('');
        setAuthEmailVerified(false);
        setProfile(null);
        setMyEntitlement(null);
        setSettingsLoaded(false);
        setEntitlementLoaded(false);
        setAuthReady(true);
        return;
      }
      setAuthEmail((user.email || '').toLowerCase());
      setAuthEmailVerified(Boolean(user.emailVerified));

      try {
        const profileRef = doc(db, 'profiles', user.uid);
        const privateRef = doc(db, 'userPrivate', user.uid);
        const limitsRef = doc(db, 'userLimits', user.uid);
        const todayKey = getTodayDayKey();
        const snap = await getDoc(profileRef);

        if (snap.exists()) {
          setProfile(snap.data() as Profile);
          // Load fair-use limits for existing user
          try {
            const limitSnap = await getDoc(limitsRef);
            if (limitSnap.exists()) {
              setUserLimits(normalizeUserLimits(user.uid, limitSnap.data() as Partial<UserLimits>));
            } else {
              const initLimits = normalizeUserLimits(user.uid);
              await setDoc(limitsRef, { ...initLimits, updatedAt: serverTimestamp() });
              setUserLimits(initLimits);
            }
          } catch {
            setUserLimits(normalizeUserLimits(user.uid));
          }
        } else {
          // Enforce global daily new account signup cap (25/day)
          const signupStatsRef = doc(db, 'signupStats', todayKey);
          const signupSnap = await getDoc(signupStatsRef);
          const currentSignups = signupSnap.exists()
            ? Number((signupSnap.data() as { count?: number }).count || 0)
            : 0;

          if (currentSignups >= APP_LIMITS.maxDailySignups) {
            setAuthError(
              `Daily signup limit reached (${APP_LIMITS.maxDailySignups}/${APP_LIMITS.maxDailySignups} new accounts today). Please try again tomorrow.`
            );
            await signOutUser();
            setProfile(null);
            setAuthReady(true);
            return;
          }

          const fallbackName = (user.displayName || user.email?.split('@')[0] || 'Creator')
            .trim()
            .slice(0, 60);
          const rawHandle = (user.email?.split('@')[0] || fallbackName).replace(/\s+/g, '');
          const newProfile: Profile = {
            uid: user.uid,
            displayName: fallbackName,
            handle: sanitizeHandle(rawHandle),
            bio: '',
            photoURL: sanitizeHttpsUrl(user.photoURL || ''),
            youtubeUrl: '',
            tiktokUrl: '',
            instagramUrl: '',
            isPublic: true,
          };
          const initLimits = normalizeUserLimits(user.uid);

          const batch = writeBatch(db);
          batch.set(profileRef, {
            ...newProfile,
            updatedAt: serverTimestamp(),
          });
          batch.set(privateRef, {
            uid: user.uid,
            email: (user.email || 'unknown@example.com').slice(0, 200),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(limitsRef, {
            ...initLimits,
            updatedAt: serverTimestamp(),
          });
          if (signupSnap.exists()) {
            batch.update(signupStatsRef, {
              count: currentSignups + 1,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(signupStatsRef, {
              dayKey: todayKey,
              count: 1,
              maxDaily: APP_LIMITS.maxDailySignups,
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
          setProfile(newProfile);
          setUserLimits(initLimits);
        }
        setAuthError('');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `profiles/${user.uid}`);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // Live public posts, groups, and pages listeners (gated on authReady & profile)
  useEffect(() => {
    if (!authReady || !profile) return;

    const getMillis = (ts?: { toMillis?: () => number }) =>
      ts && typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now();

    const postsQuery = query(
      collection(db, 'posts'),
      where('isPublic', '==', true),
      limit(50)
    );
    const unsubPosts = onSnapshot(
      postsQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Post, 'id'>),
          }))
          .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt));
        setPosts(items);
        setLoadingPosts(false);
      },
      (err) => {
        setLoadingPosts(false);
        handleFirestoreError(err, OperationType.LIST, 'posts');
      }
    );

    const groupsQuery = query(
      collection(db, 'groups'),
      where('isPublic', '==', true),
      limit(30)
    );
    const unsubGroups = onSnapshot(
      groupsQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Group, 'id'>),
          }))
          .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt));
        setGroups(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'groups')
    );

    const pagesQuery = query(
      collection(db, 'pages'),
      where('isPublic', '==', true),
      limit(30)
    );
    const unsubPages = onSnapshot(
      pagesQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Page, 'id'>),
          }))
          .sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt));
        setPages(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'pages')
    );

    const unsubSettings = onSnapshot(
      doc(db, 'appSettings', 'config'),
      (snap) => {
        if (snap.exists()) {
          setAppSettings({
            ...DEFAULT_APP_SETTINGS,
            ...(snap.data() as Partial<AppSettings>),
          });
        } else {
          setAppSettings(DEFAULT_APP_SETTINGS);
        }
        setSettingsLoaded(true);
      },
      () => {
        setAppSettings(DEFAULT_APP_SETTINGS);
        setSettingsLoaded(true);
      }
    );

    const unsubMyEnt = onSnapshot(
      doc(db, 'entitlements', profile.uid),
      (snap) => {
        setMyEntitlement(snap.exists() ? (snap.data() as UserEntitlement) : null);
        setEntitlementLoaded(true);
      },
      () => {
        setMyEntitlement(null);
        setEntitlementLoaded(true);
      }
    );

    const proQuery = query(
      collection(db, 'entitlements'),
      where('isPro', '==', true),
      limit(50)
    );
    const unsubPro = onSnapshot(
      proQuery,
      (snap) => {
        const active = new Set<string>();
        snap.docs.forEach((d) => {
          const ent = d.data() as UserEntitlement;
          if (isProActive(ent)) active.add(ent.uid);
        });
        setProUserIds(active);
      },
      () => undefined
    );

    const friendshipsQuery = query(
      collection(db, 'friendships'),
      where('participantIds', 'array-contains', profile.uid),
      limit(100)
    );
    const unsubFriendships = onSnapshot(
      friendshipsQuery,
      (snap) => {
        const items: Friendship[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Friendship, 'id'>),
          }))
          .sort((a, b) => getMillis(b.updatedAt) - getMillis(a.updatedAt));
        setFriendships(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'friendships')
    );

    return () => {
      unsubPosts();
      unsubGroups();
      unsubPages();
      unsubSettings();
      unsubMyEnt();
      unsubPro();
      unsubFriendships();
    };
  }, [authReady, profile?.uid]);

  const refreshMemberships = useCallback(async () => {
    if (!profile || groups.length === 0) return;
    const next = new Set<string>();
    await Promise.all(
      groups.map(async (g) => {
        if (g.creatorId === profile.uid) {
          next.add(g.id);
          return;
        }
        try {
          const snap = await getDoc(doc(db, 'groups', g.id, 'members', profile.uid));
          if (snap.exists()) next.add(g.id);
        } catch {
          // ignore
        }
      })
    );
    setJoinedGroupIds(next);
  }, [profile?.uid, groups]);

  const refreshFollows = useCallback(async () => {
    if (!profile || pages.length === 0) return;
    const next = new Set<string>();
    await Promise.all(
      pages.map(async (p) => {
        if (p.ownerId === profile.uid) {
          next.add(p.id);
          return;
        }
        try {
          const snap = await getDoc(doc(db, 'pages', p.id, 'followers', profile.uid));
          if (snap.exists()) next.add(p.id);
        } catch {
          // ignore
        }
      })
    );
    setFollowedPageIds(next);
  }, [profile?.uid, pages]);

  useEffect(() => {
    refreshMemberships();
  }, [refreshMemberships]);

  useEffect(() => {
    refreshFollows();
  }, [refreshFollows]);

  const joinedGroups = useMemo(
    () => groups.filter((g) => joinedGroupIds.has(g.id)),
    [groups, joinedGroupIds]
  );

  const ownedPages = useMemo(
    () => (profile ? pages.filter((p) => p.ownerId === profile.uid) : []),
    [pages, profile]
  );

  const createdGroups = useMemo(
    () => (profile ? groups.filter((g) => g.creatorId === profile.uid) : []),
    [groups, profile]
  );

  const isAdmin = authEmailVerified && authEmail === ADMIN_EMAIL;

  useEffect(() => {
    if (authReady && profile && activeTab === 'admin' && !isAdmin) {
      setActiveTab('feed');
    }
  }, [authReady, profile, activeTab, isAdmin]);

  const isCurrentUserPro = isProActive(myEntitlement);
  const effectiveLimits = getEffectiveLimits(isCurrentUserPro);

  const normalizedLimits = useMemo(
    () => (profile ? normalizeUserLimits(profile.uid, userLimits) : normalizeUserLimits('pending')),
    [profile, userLimits]
  );

  const filteredFeedPosts = useMemo(() => {
    const base =
      feedFilter === 'all'
        ? posts
        : feedFilter === 'video_link' || feedFilter === 'poster'
          ? posts.filter((p) => p.postType === feedFilter)
          : posts.filter((p) => p.platform === feedFilter);
    return rankPosts(base, feedSortMode, {
      proUserIds,
      joinedGroupIds,
      followedPageIds,
    });
  }, [posts, feedFilter, feedSortMode, proUserIds, joinedGroupIds, followedPageIds]);

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Sign-in was cancelled or failed.'
      );
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    try {
      window.sessionStorage.removeItem(NAV_STORAGE_KEY);
      window.sessionStorage.removeItem(FEED_PREFS_STORAGE_KEY);
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    } catch {
      // ignore
    }
    setActiveTab('feed');
    setFeedFilter('all');
    setFeedSortMode('for_you');
    setSelectedGroupId(null);
    setSelectedPageId(null);
    setViewedProfileId(null);
    setActiveConversationId(null);
    setFriendships([]);
  };

  const openCreateModal = (
    type: PostType = 'video_link',
    space?: { type: SpaceType; id: string; name: string }
  ) => {
    setCreateDefaultType(type);
    setCreateDefaultSpace(space);
    setCreateModalOpen(true);
  };

  const handleStartChatWithUser = async (peer: {
    uid: string;
    displayName: string;
    photoURL: string;
  }) => {
    if (!profile || peer.uid === profile.uid) return;
    const convId = buildConversationId(profile.uid, peer.uid);
    const convRef = doc(db, 'conversations', convId);
    try {
      const snap = await getDoc(convRef);
      if (!snap.exists()) {
        const sortedIds = [profile.uid, peer.uid].sort();
        const isMeA = sortedIds[0] === profile.uid;
        await setDoc(convRef, {
          participantIds: sortedIds,
          peerAId: isMeA ? profile.uid : peer.uid,
          peerAName: isMeA ? profile.displayName : peer.displayName,
          peerAPhoto: sanitizeHttpsUrl(isMeA ? profile.photoURL : peer.photoURL),
          peerBId: isMeA ? peer.uid : profile.uid,
          peerBName: isMeA ? peer.displayName : profile.displayName,
          peerBPhoto: sanitizeHttpsUrl(isMeA ? peer.photoURL : profile.photoURL),
          lastMessage: '',
          lastSenderId: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setActiveConversationId(convId);
      setActiveTab('chat');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
    }
  };

  const handleOpenSpace = (spaceType: 'group' | 'page', spaceId: string) => {
    if (spaceType === 'group') {
      setSelectedGroupId(spaceId);
      setActiveTab('groups');
    } else {
      setSelectedPageId(spaceId);
      setActiveTab('pages');
    }
  };

  const handleOpenAuthor = (authorId: string) => {
    setViewedProfileId(authorId);
    setActiveTab('profile');
  };

  const handleLoadSample = async () => {
    if (!profile || seeding) return;
    setSeeding(true);
    try {
      await loadSampleCommunity(profile);
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F3F5F8] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 fade-in-soft">
          <img
            src="/pwa-192x192.png"
            alt=""
            className="w-12 h-12 rounded-2xl shadow-md ring-1 ring-black/5"
          />
          <span className="font-display text-xl font-bold text-[#0B1220] tracking-[-0.025em]">
            Loopia
          </span>
        </div>
      </div>
    );
  }

  if (!profile) {
    return <LandingView onSignIn={handleSignIn} errorMessage={authError} />;
  }

  if (
    settingsLoaded &&
    entitlementLoaded &&
    appSettings.paidLoginEnabled &&
    !isAdmin &&
    !myEntitlement?.loginApproved
  ) {
    return (
      <PaidLoginGate
        profile={profile}
        appSettings={appSettings}
        onSignOut={handleSignOut}
      />
    );
  }

  const navItems: { id: NavTab; label: string; icon: typeof Home }[] = [
    { id: 'feed', label: 'Feed', icon: Home },
    { id: 'reels', label: 'Reels', icon: PlaySquare },
    { id: 'groups', label: 'Groups', icon: Users },
    { id: 'pages', label: 'Pages', icon: Flag },
    { id: 'chat', label: 'Chat', icon: MessageCircle },
  ];

  const handleNavClick = (id: NavTab) => {
    setActiveTab(id);
    if (id === 'profile') setViewedProfileId(profile.uid);
    if (id === 'groups') setSelectedGroupId(null);
    if (id === 'pages') setSelectedPageId(null);
  };

  const canGoBack =
    activeTab !== 'feed' ||
    Boolean(selectedGroupId) ||
    Boolean(selectedPageId) ||
    Boolean(activeConversationId);

  const handleGoBack = () => {
    if (createModalOpen) {
      setCreateModalOpen(false);
      return;
    }
    if (rulesModalOpen) {
      setRulesModalOpen(false);
      return;
    }
    if (historyStackRef.current.length > 1) {
      try {
        window.history.back();
        return;
      } catch {
        // Fallback to manual step back below
      }
    }
    if (selectedGroupId) {
      setSelectedGroupId(null);
    } else if (selectedPageId) {
      setSelectedPageId(null);
    } else if (activeConversationId) {
      setActiveConversationId(null);
    } else {
      setActiveTab('feed');
      setViewedProfileId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F5F8] pb-22 md:pb-12">
      {/* Top Bar Contract: [Brand] — [5 single-line nav links] — [1 primary action] */}
      <header className="sticky top-0 z-30 bg-white/88 backdrop-blur-xl border-b border-[#E5E9F0]/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[54px] md:h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-1.5 min-w-0 shrink-0">
            {canGoBack && (
              <button
                type="button"
                onClick={handleGoBack}
                aria-label="Go back"
                className="p-2 -ml-1.5 rounded-xl text-[#0B1220] hover:bg-[#F3F5F8] active:scale-95 transition-all cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => handleNavClick('feed')}
              className="inline-flex items-center gap-2.5 font-display text-[19px] font-bold tracking-[-0.025em] text-[#0B1220] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <img
                src="/pwa-192x192.png"
                alt=""
                className="w-7 h-7 md:w-8 md:h-8 rounded-[9px] shadow-xs ring-1 ring-black/5 shrink-0"
              />
              Loopia
            </button>
          </div>

          <nav className="hidden md:flex items-center gap-1 text-sm font-medium text-[#525E70]">
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  className={`relative px-4 py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-[#0B1220] font-semibold'
                      : 'hover:text-[#0B1220]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute bottom-0 left-3 right-3 h-[2px] rounded-full bg-[#2563EB]" />
                  )}
                </button>
              );
            })}
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleNavClick('admin')}
                className={`relative inline-flex items-center gap-1.5 px-4 py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'admin'
                    ? 'text-[#0B1220] font-semibold'
                    : 'hover:text-[#0B1220]'
                }`}
              >
                <Shield className="w-3.5 h-3.5 text-[#2563EB]" />
                Admin
                {activeTab === 'admin' && (
                  <span className="absolute bottom-0 left-3 right-3 h-[2px] rounded-full bg-[#2563EB]" />
                )}
              </button>
            )}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {isAdmin && (
              <button
                type="button"
                onClick={() => handleNavClick('admin')}
                aria-label="Open Admin Panel"
                className="md:hidden p-2 rounded-xl text-[#2563EB] hover:bg-[#EEF4FF] cursor-pointer"
              >
                <Shield className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => handleNavClick('profile')}
              aria-label="Open profile"
              className="md:hidden relative p-1 rounded-full cursor-pointer"
            >
              <Avatar src={profile.photoURL} name={profile.displayName} size="xs" />
              {friendships.some(
                (f) => f.status === 'pending' && f.recipientId === profile.uid
              ) && (
                <span className="absolute top-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white" />
              )}
            </button>
            <button
              type="button"
              onClick={() => openCreateModal('video_link')}
              className="btn-primary inline-flex items-center gap-1.5 px-3.5 md:px-4 py-2 text-xs md:text-sm whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 md:pt-7">
        {activeTab === 'feed' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Rail (Desktop) */}
            <aside className="hidden lg:block lg:col-span-3 sticky top-24 space-y-4">
              <div className="surface-card overflow-hidden">
                <div className="h-14 bg-gradient-to-br from-[#0F172A] via-[#1E3A8A] to-[#2563EB]" />
                <div className="px-4 pb-4 -mt-7">
                  <button
                    type="button"
                    onClick={() => {
                      setViewedProfileId(profile.uid);
                      setActiveTab('profile');
                    }}
                    className="w-full text-left flex flex-col gap-2 cursor-pointer group"
                  >
                    <div className="w-14 h-14 rounded-full ring-[3px] ring-white bg-white shadow-sm overflow-hidden">
                      <Avatar src={profile.photoURL} name={profile.displayName} size="lg" className="w-full h-full" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-[15px] font-bold text-[#0B1220] group-hover:text-[#2563EB] inline-flex items-center gap-1 max-w-full transition-colors">
                        <span className="truncate">{profile.displayName}</span>
                        {isCurrentUserPro && (
                          <BadgeCheck className="w-4 h-4 text-[#2563EB] shrink-0" />
                        )}
                      </p>
                      <p className="text-xs text-[#64748B] truncate">@{profile.handle}</p>
                    </div>
                  </button>
                  <div className="mt-4 pt-3.5 border-t border-[#EEF1F6] grid grid-cols-2 gap-2 text-center">
                    <button
                      type="button"
                      onClick={() => setActiveTab('groups')}
                      className="py-2 rounded-xl hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                    >
                      <p className="font-display text-base font-bold text-[#0B1220] tabular-nums">
                        {joinedGroups.length}
                      </p>
                      <p className="text-[11px] font-medium text-[#64748B]">Groups</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('pages')}
                      className="py-2 rounded-xl hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                    >
                      <p className="font-display text-base font-bold text-[#0B1220] tabular-nums">
                        {ownedPages.length}
                      </p>
                      <p className="text-[11px] font-medium text-[#64748B]">My Pages</p>
                    </button>
                  </div>
                </div>
              </div>

              <div className="surface-card p-2.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => openCreateModal('video_link')}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-medium text-[#0B1220] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                >
                  <Video className="w-4 h-4 text-[#2563EB] shrink-0" />
                  Share Video Link
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal('poster')}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-medium text-[#0B1220] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                >
                  <ImageIcon className="w-4 h-4 text-emerald-600 shrink-0" />
                  Design Text Poster
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('profile')}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-medium text-[#0B1220] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                >
                  <TrendingUp className="w-4 h-4 text-[#2563EB] shrink-0" />
                  Creator Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('profile')}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-medium text-[#0B1220] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                  Pro &amp; Promotion
                </button>
                <button
                  type="button"
                  onClick={() => handleNavClick('profile')}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-medium text-[#525E70] hover:bg-[#F3F5F8] hover:text-[#0B1220] transition-colors cursor-pointer"
                >
                  <UserIcon className="w-4 h-4 shrink-0" />
                  Edit Channel Links
                </button>
                <button
                  type="button"
                  onClick={() => setRulesModalOpen(true)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-medium text-[#525E70] hover:bg-[#F3F5F8] hover:text-[#0B1220] transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  Posting Rules
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => handleNavClick('admin')}
                    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-semibold text-[#2563EB] hover:bg-[#EEF4FF] transition-colors cursor-pointer"
                  >
                    <Shield className="w-4 h-4 shrink-0" />
                    Admin Panel
                  </button>
                )}
                <PWAInstallButton variant="menu" />
              </div>

              <div className="surface-card px-4 py-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#525E70]">Posts today</span>
                  <span className="font-semibold text-[#0B1220] tabular-nums">
                    {normalizedLimits.dailyPosts} / {effectiveLimits.maxDailyProfilePosts}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[#E8ECF2] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      normalizedLimits.dailyPosts >= effectiveLimits.maxDailyProfilePosts
                        ? 'bg-rose-500'
                        : 'bg-[#2563EB]'
                    }`}
                    style={{
                      width: `${Math.min(
                        100,
                        (normalizedLimits.dailyPosts / Math.max(1, effectiveLimits.maxDailyProfilePosts)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            </aside>

            {/* Center Stream */}
            <section className="lg:col-span-6 space-y-4">
              {/* Quick Composer Card */}
              <div className="surface-card p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <Avatar src={profile.photoURL} name={profile.displayName} size="md" />
                  <button
                    type="button"
                    onClick={() => openCreateModal('text')}
                    className="flex-1 text-left h-11 px-4 rounded-xl bg-[#F6F8FB] border border-[#E5E9F0] hover:border-[#CFD6E2] hover:bg-[#EFF2F7] text-sm text-[#64748B] transition-colors cursor-pointer truncate"
                  >
                    Share a video link, poster, or update...
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5 pt-2.5 border-t border-[#EEF1F6]">
                  <button
                    type="button"
                    onClick={() => openCreateModal('video_link')}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs sm:text-[13px] font-semibold text-[#525E70] hover:bg-[#EEF4FF] hover:text-[#2563EB] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Video className="w-4 h-4 text-[#2563EB]" />
                    Video Link
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateModal('poster')}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs sm:text-[13px] font-semibold text-[#525E70] hover:bg-emerald-50 hover:text-emerald-700 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ImageIcon className="w-4 h-4 text-emerald-600" />
                    Poster
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateModal('text')}
                    className="flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs sm:text-[13px] font-semibold text-[#525E70] hover:bg-amber-50 hover:text-amber-700 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-4 h-4 text-amber-600" />
                    Text Post
                  </button>
                </div>
              </div>

              {/* Unified Ranking & Category Filter Bar */}
              <div className="surface-card p-1.5 space-y-1.5">
                <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F3F5F8]">
                  <button
                    type="button"
                    onClick={() => setFeedSortMode('for_you')}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      feedSortMode === 'for_you'
                        ? 'bg-[#2563EB] text-white shadow-xs'
                        : 'text-[#525E70] hover:text-[#0B1220]'
                    }`}
                  >
                    <Flame className="w-3.5 h-3.5" />
                    For You
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeedSortMode('latest')}
                    className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      feedSortMode === 'latest'
                        ? 'bg-[#0B1220] text-white shadow-xs'
                        : 'text-[#525E70] hover:text-[#0B1220]'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Latest
                  </button>
                </div>

                <div className="flex items-center gap-1 px-0.5 pt-0.5 overflow-x-auto no-scrollbar">
                  {(
                    [
                      ['all', 'All'],
                      ['video_link', 'Videos'],
                      ['poster', 'Posters'],
                      ['youtube', 'YouTube'],
                      ['tiktok', 'TikTok'],
                      ['instagram', 'Instagram'],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setFeedFilter(value)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        feedFilter === value
                          ? 'bg-[#EEF4FF] text-[#2563EB]'
                          : 'text-[#64748B] hover:bg-[#F3F5F8] hover:text-[#0B1220]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Feed Posts */}
              {loadingPosts ? (
                <div className="space-y-4">
                  {[0, 1].map((n) => (
                    <div key={n} className="surface-card p-5 space-y-3 animate-pulse">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-[#E8ECF2]" />
                        <div className="space-y-1.5 flex-1">
                          <div className="h-3.5 w-32 rounded bg-[#E8ECF2]" />
                          <div className="h-3 w-44 rounded bg-[#F1F4F8]" />
                        </div>
                      </div>
                      <div className="h-4 w-5/6 rounded bg-[#F1F4F8]" />
                      <div className="h-44 w-full rounded-xl bg-[#EEF1F6]" />
                    </div>
                  ))}
                </div>
              ) : filteredFeedPosts.length === 0 ? (
                <div className="surface-card p-10 text-center space-y-4">
                  <div className="w-12 h-12 rounded-2xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center mx-auto">
                    <Compass className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-bold text-[#0B1220]">
                      {posts.length === 0 ? 'Your feed is ready' : 'No matching posts'}
                    </h3>
                    <p className="text-sm text-[#525E70] mt-1 max-w-sm mx-auto leading-relaxed">
                      {posts.length === 0
                        ? 'Publish your first YouTube, TikTok, or Instagram link, or load a starter sample pack to preview everything.'
                        : 'Try switching filters or share the first post in this category.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => openCreateModal('video_link')}
                      className="btn-primary inline-flex items-center gap-1.5 px-5 py-2.5 text-sm cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Create First Post
                    </button>
                    {posts.length === 0 && (
                      <button
                        type="button"
                        disabled={seeding}
                        onClick={handleLoadSample}
                        className="btn-ink inline-flex items-center gap-1.5 px-5 py-2.5 text-sm disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkles className="w-4 h-4" />
                        {seeding ? 'Loading...' : 'Load Sample Community'}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredFeedPosts.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      currentProfile={profile}
                      userLimits={normalizedLimits}
                      isAuthorPro={proUserIds.has(post.authorId) || (post.authorId === profile.uid && isCurrentUserPro)}
                      isCurrentUserPro={isCurrentUserPro}
                      isAdmin={isAdmin}
                      onLimitsChanged={setUserLimits}
                      onOpenAuthor={handleOpenAuthor}
                      onOpenSpace={handleOpenSpace}
                      onMessageAuthor={(authorId, authorName, authorPhoto) =>
                        handleStartChatWithUser({
                          uid: authorId,
                          displayName: authorName,
                          photoURL: authorPhoto,
                        })
                      }
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Right Rail (Desktop Discovery) */}
            <aside className="hidden lg:block lg:col-span-3 sticky top-24 space-y-4">
              <div className="surface-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-[#0B1220]">
                    Groups
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleNavClick('groups')}
                    className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    See all
                  </button>
                </div>
                {groups.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No groups created yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {groups.slice(0, 3).map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setSelectedGroupId(g.id);
                          setActiveTab('groups');
                        }}
                        className="w-full text-left flex items-center gap-3 p-1.5 -mx-1.5 rounded-xl hover:bg-[#F3F5F8] transition-colors group cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-slate-200 to-slate-300 overflow-hidden shrink-0 ring-1 ring-inset ring-black/5">
                          {g.coverUrl && (
                            <img src={g.coverUrl} alt={g.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0B1220] group-hover:text-[#2563EB] truncate transition-colors">
                            {g.name}
                          </p>
                          <p className="text-xs text-[#64748B] tabular-nums">
                            {g.membersCount} members
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="surface-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-bold text-[#0B1220]">
                    Creator Pages
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleNavClick('pages')}
                    className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    See all
                  </button>
                </div>
                {pages.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No pages created yet.</p>
                ) : (
                  <div className="space-y-2.5">
                    {pages.slice(0, 3).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSelectedPageId(p.id);
                          setActiveTab('pages');
                        }}
                        className="w-full text-left flex items-center gap-3 p-1.5 -mx-1.5 rounded-xl hover:bg-[#F3F5F8] transition-colors group cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-slate-200 to-slate-300 overflow-hidden shrink-0 ring-1 ring-inset ring-black/5">
                          {p.coverUrl && (
                            <img src={p.coverUrl} alt={p.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#0B1220] group-hover:text-[#2563EB] truncate transition-colors">
                            {p.name}
                          </p>
                          <p className="text-xs text-[#64748B] tabular-nums">
                            {p.followersCount} followers
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </aside>
          </div>
        )}

        {activeTab === 'reels' && (
          <div className="max-w-5xl mx-auto">
            <ReelsView
              posts={posts}
              currentProfile={profile}
              userLimits={normalizedLimits}
              isPro={isCurrentUserPro}
              isAdmin={isAdmin}
              proUserIds={proUserIds}
              joinedGroupIds={joinedGroupIds}
              followedPageIds={followedPageIds}
              friendships={friendships}
              onLimitsChanged={setUserLimits}
              onOpenCreateVideo={() => openCreateModal('video_link')}
              onOpenAuthor={handleOpenAuthor}
            />
          </div>
        )}

        {activeTab === 'groups' && (
          <div className="max-w-4xl mx-auto">
            <GroupsView
              groups={groups}
              joinedGroupIds={joinedGroupIds}
              posts={posts}
              currentProfile={profile}
              userLimits={normalizedLimits}
              isPro={isCurrentUserPro}
              proUserIds={proUserIds}
              isAdmin={isAdmin}
              onLimitsChanged={setUserLimits}
              selectedGroupId={selectedGroupId}
              onSelectGroup={setSelectedGroupId}
              onRefreshMemberships={refreshMemberships}
              onOpenCreatePost={(grp) =>
                openCreateModal('video_link', { type: 'group', id: grp.id, name: grp.name })
              }
              onOpenAuthor={handleOpenAuthor}
              onMessageAuthor={(authorId, authorName, authorPhoto) =>
                handleStartChatWithUser({
                  uid: authorId,
                  displayName: authorName,
                  photoURL: authorPhoto,
                })
              }
            />
          </div>
        )}

        {activeTab === 'pages' && (
          <div className="max-w-4xl mx-auto">
            <PagesView
              pages={pages}
              followedPageIds={followedPageIds}
              posts={posts}
              currentProfile={profile}
              userLimits={normalizedLimits}
              isPro={isCurrentUserPro}
              proUserIds={proUserIds}
              isAdmin={isAdmin}
              onLimitsChanged={setUserLimits}
              onOpenRules={() => setRulesModalOpen(true)}
              selectedPageId={selectedPageId}
              onSelectPage={setSelectedPageId}
              onRefreshFollows={refreshFollows}
              onOpenCreatePost={(pg) =>
                openCreateModal('video_link', { type: 'page', id: pg.id, name: pg.name })
              }
              onOpenAuthor={handleOpenAuthor}
              onMessageAuthor={(authorId, authorName, authorPhoto) =>
                handleStartChatWithUser({
                  uid: authorId,
                  displayName: authorName,
                  photoURL: authorPhoto,
                })
              }
            />
          </div>
        )}

        {activeTab === 'chat' && (
          <div className="max-w-5xl mx-auto">
            <ChatView
              currentProfile={profile}
              userLimits={normalizedLimits}
              isPro={isCurrentUserPro}
              onLimitsChanged={setUserLimits}
              activeConversationId={activeConversationId}
              onSelectConversation={setActiveConversationId}
              onStartChatWithUser={handleStartChatWithUser}
            />
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="max-w-3xl mx-auto">
            <ProfileView
              profileId={viewedProfileId || profile.uid}
              currentProfile={profile}
              posts={posts}
              userLimits={normalizedLimits}
              appSettings={appSettings}
              myEntitlement={myEntitlement}
              proUserIds={proUserIds}
              friendships={friendships}
              isAdmin={isAdmin}
              ownedPagesCount={ownedPages.length}
              createdGroupsCount={createdGroups.length}
              onLimitsChanged={setUserLimits}
              onOpenRules={() => setRulesModalOpen(true)}
              onOpenCreatePost={(type) => openCreateModal(type || 'video_link')}
              onProfileUpdated={(updated) => setProfile(updated)}
              onSignOut={handleSignOut}
              onBack={handleGoBack}
              onOpenProfile={handleOpenAuthor}
              onMessageUser={handleStartChatWithUser}
              onOpenSpace={handleOpenSpace}
            />
          </div>
        )}

        {activeTab === 'admin' && isAdmin && (
          <div className="max-w-4xl mx-auto">
            <AdminView
              posts={posts}
              appSettings={appSettings}
              onSettingsUpdated={setAppSettings}
              onOpenAuthor={handleOpenAuthor}
            />
          </div>
        )}
      </main>

      {/* Fixed Mobile Bottom Tab Bar (58px + 54px header <= 15% mobile sticky cap) */}
      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-[58px] pb-safe bg-white/92 backdrop-blur-xl border-t border-[#E5E9F0] grid grid-cols-5 items-center shadow-[0_-4px_20px_-10px_rgba(11,18,32,0.08)]"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`relative flex flex-col items-center justify-center h-full transition-colors cursor-pointer ${
                isActive ? 'text-[#2563EB]' : 'text-[#64748B]'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-[2.5px] rounded-full bg-[#2563EB]" />
              )}
              <Icon className="w-5 h-5" strokeWidth={isActive ? 2.4 : 1.85} />
              <span className={`text-[10px] mt-0.5 leading-none ${isActive ? 'font-semibold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Create Post Modal */}
      {createModalOpen && (
        <CreatePostModal
          open={createModalOpen}
          onClose={() => setCreateModalOpen(false)}
          currentProfile={profile}
          joinedGroups={joinedGroups}
          ownedPages={ownedPages}
          userLimits={normalizedLimits}
          isPro={isCurrentUserPro}
          onLimitsChanged={setUserLimits}
          onOpenRules={() => setRulesModalOpen(true)}
          defaultType={createDefaultType}
          defaultSpace={createDefaultSpace}
        />
      )}

      {/* Posting Rules & Limits Modal */}
      <PostingRulesModal
        open={rulesModalOpen}
        onClose={() => setRulesModalOpen(false)}
      />

      <OfflineIndicator />
    </div>
  );
}
