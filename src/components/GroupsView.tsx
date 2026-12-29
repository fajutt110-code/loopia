import { useState, type FormEvent } from 'react';
import {
  collection,
  doc,
  increment,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { ArrowLeft, Plus, Trash2, Users, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { GROUP_CATEGORIES, type Group, type GroupCategory, type Post, type Profile } from '../types';
import { APP_IMAGES, COVER_PRESETS } from '../utils/assets';
import { getEffectiveLimits, getTodayDayKey, normalizeUserLimits, type UserLimits } from '../utils/limits';
import { checkContentModeration } from '../utils/moderation';
import { sanitizeOptionalMediaUrl } from '../utils/videoLinks';
import { PostCard } from './PostCard';

interface GroupsViewProps {
  groups: Group[];
  joinedGroupIds: Set<string>;
  posts: Post[];
  currentProfile: Profile;
  userLimits: UserLimits;
  isPro?: boolean;
  proUserIds?: Set<string>;
  isAdmin?: boolean;
  onLimitsChanged: (next: UserLimits) => void;
  selectedGroupId: string | null;
  onSelectGroup: (groupId: string | null) => void;
  onRefreshMemberships: () => void;
  onOpenCreatePost: (group: Group) => void;
  onOpenAuthor: (authorId: string) => void;
  onMessageAuthor: (authorId: string, authorName: string, authorPhoto: string) => void;
}

export function GroupsView({
  groups,
  joinedGroupIds,
  posts,
  currentProfile,
  userLimits,
  isPro = false,
  proUserIds,
  isAdmin = false,
  onLimitsChanged,
  selectedGroupId,
  onSelectGroup,
  onRefreshMemberships,
  onOpenCreatePost,
  onOpenAuthor,
  onMessageAuthor,
}: GroupsViewProps) {
  const effectiveLimits = getEffectiveLimits(isPro);
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<GroupCategory>('Creators');
  const [coverUrl, setCoverUrl] = useState<string>(APP_IMAGES.coverTech);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const [deletingGroup, setDeletingGroup] = useState(false);

  const createdByMeCount = groups.filter((g) => g.creatorId === currentProfile.uid).length;
  const normalizedLimits = normalizeUserLimits(currentProfile.uid, userLimits);
  const canCreateGroup =
    Math.max(normalizedLimits.groupsCreated, createdByMeCount) < effectiveLimits.maxGroupsPerProfile;

  const activeGroup = selectedGroupId
    ? groups.find((g) => g.id === selectedGroupId) || null
    : null;

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!canCreateGroup) {
      setFormError(`Limit reached: max ${effectiveLimits.maxGroupsPerProfile} groups on your plan.`);
      return;
    }
    const cleanName = name.trim().slice(0, 60);
    const cleanDesc = description.trim().slice(0, 300);
    if (cleanName.length < 2) {
      setFormError('Group name must be at least 2 characters.');
      return;
    }
    const mod = checkContentModeration([cleanName, cleanDesc]);
    if (!mod.allowed) {
      setFormError(mod.reason || 'Group content blocked by posting rules.');
      return;
    }
    setCreating(true);
    try {
      const groupRef = doc(collection(db, 'groups'));
      const batch = writeBatch(db);
      batch.set(groupRef, {
        name: cleanName,
        description: cleanDesc,
        category,
        coverUrl: sanitizeOptionalMediaUrl(coverUrl) || APP_IMAGES.coverTech,
        creatorId: currentProfile.uid,
        creatorName: currentProfile.displayName,
        isPublic: true,
        membersCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'groups', groupRef.id, 'members', currentProfile.uid), {
        userId: currentProfile.uid,
        displayName: currentProfile.displayName,
        role: 'owner',
        joinedAt: serverTimestamp(),
      });
      const nextLimits: UserLimits = {
        ...normalizedLimits,
        dayKey: getTodayDayKey(),
        groupsCreated: Math.min(
          effectiveLimits.maxGroupsPerProfile,
          Math.max(normalizedLimits.groupsCreated, createdByMeCount) + 1
        ),
      };
      batch.set(doc(db, 'userLimits', currentProfile.uid), {
        ...nextLimits,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      onLimitsChanged(nextLimits);
      setName('');
      setDescription('');
      setModalOpen(false);
      onRefreshMemberships();
      onSelectGroup(groupRef.id);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'groups');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleMembership = async (group: Group) => {
    if (busyId || group.creatorId === currentProfile.uid) return;
    setBusyId(group.id);
    const isJoined = joinedGroupIds.has(group.id);
    try {
      const batch = writeBatch(db);
      const groupRef = doc(db, 'groups', group.id);
      const memberRef = doc(db, 'groups', group.id, 'members', currentProfile.uid);
      if (isJoined) {
        batch.delete(memberRef);
        batch.update(groupRef, {
          membersCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(memberRef, {
          userId: currentProfile.uid,
          displayName: currentProfile.displayName,
          role: 'member',
          joinedAt: serverTimestamp(),
        });
        batch.update(groupRef, {
          membersCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      onRefreshMemberships();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `groups/${group.id}/members`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteGroup = async (group: Group) => {
    const isGroupOwner = group.creatorId === currentProfile.uid;
    if (deletingGroup || (!isGroupOwner && !isAdmin)) return;
    setDeletingGroup(true);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'groups', group.id));
      let nextLimits: UserLimits | null = null;
      if (isGroupOwner) {
        const nextGroupsCount = Math.max(0, createdByMeCount - 1);
        nextLimits = {
          ...normalizedLimits,
          dayKey: getTodayDayKey(),
          groupsCreated: Math.min(effectiveLimits.maxGroupsPerProfile, nextGroupsCount),
        };
        batch.set(doc(db, 'userLimits', currentProfile.uid), {
          ...nextLimits,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      if (nextLimits) onLimitsChanged(nextLimits);
      setConfirmDeleteGroup(false);
      onRefreshMemberships();
      onSelectGroup(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `groups/${group.id}`);
    } finally {
      setDeletingGroup(false);
    }
  };

  if (activeGroup) {
    const isJoined = joinedGroupIds.has(activeGroup.id);
    const isOwner = activeGroup.creatorId === currentProfile.uid;
    const groupPosts = posts.filter(
      (p) => p.spaceType === 'group' && p.spaceId === activeGroup.id
    );

    return (
      <div className="space-y-5">
        <button
          type="button"
          onClick={() => {
            setConfirmDeleteGroup(false);
            onSelectGroup(null);
          }}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#525E70] hover:text-[#0B1220] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          All Groups
        </button>

        <div className="surface-card overflow-hidden">
          <div className="relative h-44 sm:h-56 bg-[#0B1220]">
            {activeGroup.coverUrl && (
              <img
                src={sanitizeOptionalMediaUrl(activeGroup.coverUrl)}
                alt={activeGroup.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#070B14]/80 via-[#070B14]/25 to-transparent" />
            <div className="absolute bottom-4 left-5 right-5 text-white">
              <p className="text-xs font-medium text-white/85 mb-1">
                {activeGroup.category} · <span className="tabular-nums">{activeGroup.membersCount}</span> members
              </p>
              <h2 className="font-display text-2xl sm:text-[26px] font-bold tracking-[-0.02em] leading-tight">
                {activeGroup.name}
              </h2>
            </div>
          </div>

          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-[#525E70] max-w-xl leading-relaxed">
              {activeGroup.description || 'Public community group for sharing updates and video links.'}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              {isJoined && (
                <button
                  type="button"
                  onClick={() => onOpenCreatePost(activeGroup)}
                  className="btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 text-sm cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Post in Group
                </button>
              )}
              {!isOwner && (
                <button
                  type="button"
                  disabled={busyId === activeGroup.id}
                  onClick={() => handleToggleMembership(activeGroup)}
                  className={`px-4 py-2.5 rounded-xl text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isJoined
                      ? 'bg-[#EEF4FF] text-[#2563EB] hover:bg-[#E0ECFF]'
                      : 'btn-ink'
                  }`}
                >
                  {isJoined ? 'Joined' : 'Join Group'}
                </button>
              )}
              {(isOwner || isAdmin) &&
                (confirmDeleteGroup ? (
                  <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-2">
                    <span className="text-xs font-medium text-rose-700">Delete?</span>
                    <button
                      type="button"
                      disabled={deletingGroup}
                      onClick={() => handleDeleteGroup(activeGroup)}
                      className="px-2 py-0.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer disabled:opacity-50"
                    >
                      {deletingGroup ? '...' : 'Yes'}
                    </button>
                    <button
                      type="button"
                      disabled={deletingGroup}
                      onClick={() => setConfirmDeleteGroup(false)}
                      className="px-1.5 py-0.5 text-xs font-medium text-[#525E70] hover:text-[#0B1220] cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteGroup(true)}
                    aria-label="Delete group"
                    title="Delete group"
                    className="p-2.5 rounded-xl text-[#838FA1] hover:text-rose-600 hover:bg-rose-50 border border-[#E5E9F0] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ))}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {groupPosts.length === 0 ? (
            <div className="surface-card p-8 text-center">
              <p className="text-sm text-[#525E70]">
                {isJoined
                  ? 'No posts in this group yet. Share the first video link or update.'
                  : 'Join this group to share posts and video links with members.'}
              </p>
            </div>
          ) : (
            groupPosts.map((post) => (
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
          <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#0B1220]">Groups</h2>
          <p className="text-sm text-[#525E70] mt-0.5 tabular-nums">
            {createdByMeCount} / {effectiveLimits.maxGroupsPerProfile} groups created · Join unlimited public groups
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          disabled={!canCreateGroup}
          className="btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 text-sm disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {canCreateGroup ? 'New Group' : `Limit (${effectiveLimits.maxGroupsPerProfile}/${effectiveLimits.maxGroupsPerProfile})`}
        </button>
      </div>

      {groups.length === 0 ? (
        <div className="surface-card p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center mx-auto mb-3.5">
            <Users className="w-6 h-6" />
          </div>
          <h3 className="font-display text-base font-semibold text-[#0B1220]">
            No groups yet
          </h3>
          <p className="text-sm text-[#525E70] mt-1 mb-5 max-w-xs mx-auto">
            Create a group for your niche so creators can join and post together.
          </p>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="btn-ink px-5 py-2.5 text-sm cursor-pointer"
          >
            Create First Group
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {groups.map((group) => {
            const isJoined = joinedGroupIds.has(group.id);
            const isOwner = group.creatorId === currentProfile.uid;
            return (
              <div
                key={group.id}
                className="surface-card-interactive overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => onSelectGroup(group.id)}
                  className="relative h-36 bg-[#0B1220] text-left cursor-pointer group overflow-hidden"
                >
                  {group.coverUrl && (
                    <img
                      src={sanitizeOptionalMediaUrl(group.coverUrl)}
                      alt={group.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#070B14]/65 via-transparent to-transparent" />
                </button>
                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-[#525E70]">
                      {group.category} · <span className="tabular-nums">{group.membersCount}</span> members
                    </p>
                    <button
                      type="button"
                      onClick={() => onSelectGroup(group.id)}
                      className="font-display text-base font-bold tracking-[-0.015em] text-[#0B1220] hover:text-[#2563EB] transition-colors mt-1 text-left cursor-pointer"
                    >
                      {group.name}
                    </button>
                    {group.description && (
                      <p className="text-sm text-[#525E70] mt-1 line-clamp-2 leading-relaxed">
                        {group.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-[#EEF1F6]">
                    <button
                      type="button"
                      onClick={() => onSelectGroup(group.id)}
                      className="flex-1 py-2 rounded-xl bg-[#F3F5F8] text-sm font-semibold text-[#0B1220] hover:bg-[#E5E9F0] transition-colors cursor-pointer"
                    >
                      Open
                    </button>
                    {!isOwner && (
                      <button
                        type="button"
                        disabled={busyId === group.id}
                        onClick={() => handleToggleMembership(group)}
                        className={`px-4 py-2 rounded-xl text-sm font-semibold transition-colors cursor-pointer ${
                          isJoined
                            ? 'bg-[#EEF4FF] text-[#2563EB] hover:bg-[#E0ECFF]'
                            : 'btn-ink'
                        }`}
                      >
                        {isJoined ? 'Joined' : 'Join'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Group Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#0B1220]/55 backdrop-blur-sm p-0 sm:p-4 fade-in-soft"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#E5E9F0] overflow-hidden shadow-2xl sheet-enter">
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mt-2.5 sm:hidden" />
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#EEF1F6]">
              <h3 className="font-display text-lg font-bold tracking-[-0.015em] text-[#0B1220]">
                Create Group
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-xl text-[#838FA1] hover:text-[#0B1220] hover:bg-[#F3F5F8] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateGroup} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                  Group name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                  placeholder="e.g., Pakistan Tech Creators"
                  className="input-pro w-full h-11 px-3.5 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as GroupCategory)}
                  className="input-pro w-full h-11 px-3 text-sm"
                >
                  {GROUP_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                  Description
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  maxLength={300}
                  placeholder="What do members share in this group?"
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
                  {creating ? 'Creating...' : 'Create Group'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
