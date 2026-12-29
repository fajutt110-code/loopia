import { useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  getDoc,
  increment,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { ArrowLeft, ExternalLink, Flag, Plus, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { PAGE_CATEGORIES, type Page, type PageCategory, type Post, type Profile } from '../types';
import { APP_IMAGES, COVER_PRESETS } from '../utils/assets';
import { getEffectiveLimits, getTodayDayKey, normalizeUserLimits, type UserLimits } from '../utils/limits';
import { checkContentModeration } from '../utils/moderation';
import { sanitizeHandle, sanitizeHttpsUrl, sanitizeOptionalMediaUrl } from '../utils/videoLinks';
import { CreatorDashboard } from './CreatorDashboard';
import { PostCard } from './PostCard';

interface PagesViewProps {
  pages: Page[];
  followedPageIds: Set<string>;
  posts: Post[];
  currentProfile: Profile;
  userLimits: UserLimits;
  isPro?: boolean;
  proUserIds?: Set<string>;
  isAdmin?: boolean;
  onLimitsChanged: (next: UserLimits) => void;
  onOpenRules: () => void;
  selectedPageId: string | null;
  onSelectPage: (pageId: string | null) => void;
  onRefreshFollows: () => void;
  onOpenCreatePost: (page: Page) => void;
  onOpenAuthor: (authorId: string) => void;
  onMessageAuthor: (authorId: string, authorName: string, authorPhoto: string) => void;
}

export function PagesView({
  pages,
  followedPageIds,
  posts,
  currentProfile,
  userLimits,
  isPro = false,
  proUserIds,
  isAdmin = false,
  onLimitsChanged,
  onOpenRules,
  selectedPageId,
  onSelectPage,
  onRefreshFollows,
  onOpenCreatePost,
  onOpenAuthor,
  onMessageAuthor,
}: PagesViewProps) {
  const effectiveLimits = getEffectiveLimits(isPro);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<PageCategory>('Creator');
  const [externalUrl, setExternalUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState<string>(APP_IMAGES.coverMusic);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDeletePage, setConfirmDeletePage] = useState(false);
  const [deletingPage, setDeletingPage] = useState(false);

  const ownedByMeCount = pages.filter((p) => p.ownerId === currentProfile.uid).length;
  const normalizedLimits = normalizeUserLimits(currentProfile.uid, userLimits);
  const canCreatePage =
    Math.max(normalizedLimits.pagesCreated, ownedByMeCount) < effectiveLimits.maxPagesPerProfile;

  const activePage = selectedPageId
    ? pages.find((p) => p.id === selectedPageId) || null
    : null;

  const handleCreatePage = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!canCreatePage) {
      setFormError(`Limit reached: only ${effectiveLimits.maxPagesPerProfile} page(s) allowed on your plan.`);
      return;
    }
    const cleanName = name.trim().slice(0, 60);
    const cleanDesc = description.trim().slice(0, 300);
    if (cleanName.length < 2) {
      setFormError('Page name must be at least 2 characters.');
      return;
    }
    const mod = checkContentModeration([cleanName, cleanDesc, externalUrl]);
    if (!mod.allowed) {
      setFormError(mod.reason || 'Page content blocked by posting rules.');
      return;
    }
    const cleanHandle = sanitizeHandle(handle || cleanName);
    setCreating(true);
    try {
      const pageRef = doc(collection(db, 'pages'));
      const batch = writeBatch(db);
      batch.set(pageRef, {
        name: cleanName,
        handle: cleanHandle,
        description: cleanDesc,
        category,
        coverUrl: sanitizeOptionalMediaUrl(coverUrl) || APP_IMAGES.coverMusic,
        externalUrl: sanitizeHttpsUrl(externalUrl),
        ownerId: currentProfile.uid,
        ownerName: currentProfile.displayName,
        isPublic: true,
        followersCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'pages', pageRef.id, 'followers', currentProfile.uid), {
        userId: currentProfile.uid,
        displayName: currentProfile.displayName,
        followedAt: serverTimestamp(),
      });
      const nextLimits: UserLimits = {
        ...normalizedLimits,
        dayKey: getTodayDayKey(),
        pagesCreated: Math.min(effectiveLimits.maxPagesPerProfile, ownedByMeCount + 1),
      };
      batch.set(doc(db, 'userLimits', currentProfile.uid), {
        ...nextLimits,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      onLimitsChanged(nextLimits);
      setName('');
      setHandle('');
      setDescription('');
      setExternalUrl('');
      setModalOpen(false);
      onRefreshFollows();
      onSelectPage(pageRef.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'pages');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleFollow = async (page: Page) => {
    if (busyId || page.ownerId === currentProfile.uid) return;
    setBusyId(page.id);
    const isFollowed = followedPageIds.has(page.id);
    try {
      const batch = writeBatch(db);
      const pageRef = doc(db, 'pages', page.id);
      const followerRef = doc(db, 'pages', page.id, 'followers', currentProfile.uid);
      if (isFollowed) {
        batch.delete(followerRef);
        batch.update(pageRef, {
          followersCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(followerRef, {
          userId: currentProfile.uid,
          displayName: currentProfile.displayName,
          followedAt: serverTimestamp(),
        });
        batch.update(pageRef, {
          followersCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      onRefreshFollows();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `pages/${page.id}/followers`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePage = async (page: Page) => {
    const isPageOwner = page.ownerId === currentProfile.uid;
    if (deletingPage || (!isPageOwner && !isAdmin)) return;
    setDeletingPage(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'pages', page.id));
      let nextLimits: UserLimits | null = null;
      if (isPageOwner) {
        const pageLimitRef = doc(db, 'pageLimits', page.id);
        const pageLimitSnap = await getDoc(pageLimitRef);
        if (pageLimitSnap.exists()) {
          batch.delete(pageLimitRef);
        }
        const nextPagesCount = Math.max(0, ownedByMeCount - 1);
        nextLimits = {
          ...normalizedLimits,
          dayKey: getTodayDayKey(),
          pagesCreated: Math.min(effectiveLimits.maxPagesPerProfile, nextPagesCount),
        };
        batch.set(doc(db, 'userLimits', currentProfile.uid), {
          ...nextLimits,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      if (nextLimits) onLimitsChanged(nextLimits);
      setConfirmDeletePage(false);
      onRefreshFollows();
      onSelectPage(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `pages/${page.id}`);
    } finally {
      setDeletingPage(false);
    }
  };

  if (activePage) {
    const isOwner = activePage.ownerId === currentProfile.uid;
    const isFollowed = followedPageIds.has(activePage.id);
    const pagePosts = posts.filter(
      (p) => p.spaceType === 'page' && p.spaceId === activePage.id
    );
    const safeLink = sanitizeHttpsUrl(activePage.externalUrl);

    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => {
            setConfirmDeletePage(false);
            onSelectPage(null);
          }}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#525E70] hover:text-[#0B1220] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          All Pages
        </button>

        <div className="surface-card overflow-hidden">
          <div className="relative h-44 sm:h-56 bg-[#0B1220]">
            {activePage.coverUrl && (
              <img
                src={sanitizeOptionalMediaUrl(activePage.coverUrl)}
                alt={activePage.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#070B14]/80 via-[#070B14]/25 to-transparent" />
            <div className="absolute bottom-4 left-5 right-5 text-white">
              <p className="text-xs font-medium text-white/85 mb-1">
                @{activePage.handle} · {activePage.category} ·{' '}
                <span className="tabular-nums">{activePage.followersCount}</span> followers
              </p>
              <h2 className="font-display text-2xl sm:text-[26px] font-bold tracking-[-0.02em] leading-tight">
                {activePage.name}
              </h2>
            </div>
          </div>

          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2 max-w-xl">
              <p className="text-sm text-[#525E70] leading-relaxed">
                {activePage.description || 'Public creator page.'}
              </p>
              {safeLink && (
                <a
                  href={safeLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:underline"
                >
                  {safeLink.replace(/^https:\/\//, '')}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isOwner ? (
                <button
                  type="button"
                  onClick={() => onOpenCreatePost(activePage)}
                  className="btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 text-sm cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Publish to Page
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyId === activePage.id}
                  onClick={() => handleToggleFollow(activePage)}
                  className={`px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isFollowed
                      ? 'bg-[#EEF4FF] text-[#2563EB] hover:bg-[#E0ECFF]'
                      : 'btn-ink'
                  }`}
                >
                  {isFollowed ? 'Following' : 'Follow Page'}
                </button>
              )}
              {(isOwner || isAdmin) &&
                (confirmDeletePage ? (
                  <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-2">
                    <span className="text-xs font-medium text-rose-700">Delete?</span>
                    <button
                      type="button"
                      disabled={deletingPage}
                      onClick={() => handleDeletePage(activePage)}
                      className="px-2 py-0.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      {deletingPage ? '...' : 'Yes'}
                    </button>
                    <button
                      type="button"
                      disabled={deletingPage}
                      onClick={() => setConfirmDeletePage(false)}
                      className="px-1.5 py-0.5 text-xs font-medium text-[#525E70] hover:text-[#0B1220] cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeletePage(true)}
                    aria-label="Delete page"
                    title="Delete page"
                    className="p-2.5 rounded-xl text-[#838FA1] hover:text-rose-600 hover:bg-rose-50 border border-[#E5E9F0] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ))}
            </div>
          </div>
        </div>

        {isOwner && (
          <CreatorDashboard
            title="Page Dashboard"
            subtitle={`Insights for ${activePage.name}`}
            posts={pagePosts}
            mode="page"
            isPro={isPro}
            followersCount={activePage.followersCount}
            onOpenRules={onOpenRules}
          />
        )}

        <div className="space-y-4">
          {pagePosts.length === 0 ? (
            <div className="surface-card p-8 text-center">
              <p className="text-sm text-[#525E70]">
                {isOwner
                  ? 'No posts published on this page yet.'
                  : 'This page has not posted updates yet.'}
              </p>
            </div>
          ) : (
            pagePosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentProfile={currentProfile}
                userLimits={userLimits}
                isAuthorPro={Boolean(proUserIds?.has(post.authorId)) || (post.authorId === currentProfile.uid && isPro)}
                isCurrentUserPro={isPro}
                isAdmin={isAdmin}
                onLimitsChanged={onLimitsChanged}
                onOpenAuthor={onOpenAuthor}
                onMessageAuthor={onMessageAuthor}
              />
            ))
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#0B1220]">Pages</h2>
          <p className="text-sm text-[#525E70] mt-0.5 tabular-nums">
            {ownedByMeCount} / {effectiveLimits.maxPagesPerProfile} page(s) created · Max {effectiveLimits.maxDailyPagePosts} posts/day per page
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          disabled={!canCreatePage}
          title={canCreatePage ? 'Create a creator page' : `Limit reached: ${effectiveLimits.maxPagesPerProfile} page(s) on your plan`}
          className="btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 text-sm disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {canCreatePage ? 'New Page' : `Page Limit (${ownedByMeCount}/${effectiveLimits.maxPagesPerProfile})`}
        </button>
      </div>

      {pages.length === 0 ? (
        <div className="surface-card p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center mx-auto mb-3.5">
            <Flag className="w-6 h-6" />
          </div>
          <h3 className="font-display text-base font-semibold text-[#0B1220]">
            No pages yet
          </h3>
          <p className="text-sm text-[#525E70] mt-1 mb-5 max-w-xs mx-auto">
            Create a page for your channel, business, or brand and gain followers.
          </p>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="btn-ink px-5 py-2.5 text-sm cursor-pointer"
          >
            Create First Page
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pages.map((page) => {
            const isOwner = page.ownerId === currentProfile.uid;
            const isFollowed = followedPageIds.has(page.id);
            return (
              <div
                key={page.id}
                className="surface-card-interactive overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => onSelectPage(page.id)}
                  className="relative h-36 bg-[#0B1220] text-left cursor-pointer group overflow-hidden"
                >
                  {page.coverUrl && (
                    <img
                      src={sanitizeOptionalMediaUrl(page.coverUrl)}
                      alt={page.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#070B14]/65 via-transparent to-transparent" />
                </button>
                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-[#525E70]">
                      @{page.handle} · {page.category} ·{' '}
                      <span className="tabular-nums">{page.followersCount}</span> followers
                    </p>
                    <button
                      type="button"
                      onClick={() => onSelectPage(page.id)}
                      className="font-display text-base font-bold tracking-[-0.015em] text-[#0B1220] hover:text-[#2563EB] transition-colors mt-1 text-left cursor-pointer"
                    >
                      {page.name}
                    </button>
                    {page.description && (
                      <p className="text-sm text-[#525E70] mt-1 line-clamp-2 leading-relaxed">
                        {page.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-[#EEF1F6]">
                    <button
                      type="button"
                      onClick={() => onSelectPage(page.id)}
                      className="flex-1 py-2 rounded-xl bg-[#F3F5F8] text-sm font-semibold text-[#0B1220] hover:bg-[#E5E9F0] transition-colors cursor-pointer"
                    >
                      View Page
                    </button>
                    {!isOwner && (
                      <button
                        type="button"
                        disabled={busyId === page.id}
                        onClick={() => handleToggleFollow(page)}
                        className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                          isFollowed
                            ? 'bg-[#EEF4FF] text-[#2563EB] hover:bg-[#E0ECFF]'
                            : 'btn-ink'
                        }`}
                      >
                        {isFollowed ? 'Following' : 'Follow'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Page Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1220]/55 backdrop-blur-sm p-0 sm:p-4 fade-in-soft"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#E5E9F0] max-h-[92vh] flex flex-col overflow-hidden shadow-2xl sheet-enter">
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mt-2.5 sm:hidden" />
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#EEF1F6]">
              <h3 className="font-display text-lg font-bold tracking-[-0.015em] text-[#0B1220]">
                Create Page
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-xl text-[#838FA1] hover:text-[#0B1220] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePage} className="overflow-y-auto p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                  Page name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                  placeholder="e.g., Bilal Vlogs Official"
                  className="input-pro w-full h-11 px-3.5 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                    Handle
                  </label>
                  <input
                    type="text"
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    maxLength={30}
                    placeholder="bilalvlogs"
                    className="input-pro w-full h-11 px-3.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as PageCategory)}
                    className="input-pro w-full h-11 px-3 text-sm"
                  >
                    {PAGE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                  External channel URL (optional)
                </label>
                <input
                  type="text"
                  inputMode="url"
                  value={externalUrl}
                  onChange={(e) => setExternalUrl(e.target.value)}
                  maxLength={300}
                  placeholder="youtube.com/@yourchannel"
                  className="input-pro w-full h-11 px-3.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                  Bio / description
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  maxLength={300}
                  placeholder="Tell followers what your page shares."
                  className="input-pro w-full p-3.5 text-sm resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                  Cover image
                </label>
                <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                  {COVER_PRESETS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => setCoverUrl(preset.url)}
                      className={`shrink-0 w-16 h-11 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                        coverUrl === preset.url ? 'border-[#2563EB] scale-[1.03]' : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                    >
                      <img src={preset.url} alt={preset.label} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>

              {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}

              <div className="flex justify-end gap-2 pt-3 border-t border-[#EEF1F6]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-sm font-semibold text-[#525E70] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="btn-primary px-5 py-2.5 text-sm disabled:opacity-50 cursor-pointer"
                >
                  {creating ? 'Creating...' : 'Create Page'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
