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
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5B6472] hover:text-[#111827] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          All Groups
        </button>

        <div className="bg-white rounded-2xl border border-[#E8EBF0] overflow-hidden">
          <div className="relative h-44 sm:h-52 bg-slate-200">
            {activeGroup.coverUrl && (
              <img
                src={sanitizeOptionalMediaUrl(activeGroup.coverUrl)}
                alt={activeGroup.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/20 to-transparent" />
            <div className="absolute bottom-4 left-5 right-5 text-white">
              <p className="text-xs text-white/85 mb-1">
                {activeGroup.category} · <span className="tabular-nums">{activeGroup.membersCount}</span> members
              </p>
              <h2 className="font-display text-2xl font-bold leading-tight">
                {activeGroup.name}
              </h2>
            </div>
          </div>

          <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-[#5B6472] max-w-xl leading-relaxed">
              {activeGroup.description || 'Public community group for sharing updates and video links.'}
            </p>
            <div className="flex items-center gap-2 shrink-0">
              {isJoined && (
                <button
                  type="button"
                  onClick={() => onOpenCreatePost(activeGroup)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] text-white text-sm font-medium hover:bg-blue-700 cursor-pointer whitespace-nowrap"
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
                  className={`px-4 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isJoined
                      ? 'bg-[#F3F4F6] text-[#111827] hover:bg-slate-200'
                      : 'bg-[#111827] text-white hover:bg-slate-800'
                  }`}
                >
                  {isJoined ? 'Joined' : 'Join Group'}
                </button>
              )}
              {(isOwner || isAdmin) &&
                (confirmDeleteGroup ? (
                  <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-xl px-2.5 py-2">
                    <span className="text-xs font-medium text-rose-700">Delete?</span>
                    <button
                      type="button"
                      disabled={deletingGroup}
                      onClick={() => handleDeleteGroup(activeGroup)}
                      className="px-2 py-0.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer disabled:opacity-50"
                    >
                      {deletingGroup ? '...' : 'Yes'}
                    </button>
                    <button
                      type="button"
                      disabled={deletingGroup}
                      onClick={() => setConfirmDeleteGroup(false)}
                      className="px-1.5 py-0.5 text-xs font-medium text-[#5B6472] hover:text-[#111827] cursor-pointer"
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
                    className="p-2.5 rounded-xl text-[#94A3B8] hover:text-rose-600 hover:bg-rose-50 border border-[#E8EBF0] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ))}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          {groupPosts.length === 0 ? (
            <div className="bg-white rounded-2xl border border-[#E8EBF0] p-8 text-center">
              <p className="text-sm text-[#5B6472]">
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
          <h2 className="font-display text-2xl font-bold text-[#111827]">Groups</h2>
          <p className="text-sm text-[#5B6472] mt-0.5 tabular-nums">
            {createdByMeCount} / {effectiveLimits.maxGroupsPerProfile} groups created · Join unlimited public groups
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          disabled={!canCreateGroup}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#2563EB] text-white text-sm font-medium hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-600 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          {canCreateGroup ? 'New Group' : `Limit (${effectiveLimits.maxGroupsPerProfile}/${effectiveLimits.maxGroupsPerProfile})`}
        </button>
      </div>

      {groups.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#E8EBF0] p-10 text-center">
          <Users className="w-8 h-8 text-[#94A3B8] mx-auto mb-3" />
          <h3 className="font-display text-base font-semibold text-[#111827]">
            No groups yet
          </h3>
          <p className="text-sm text-[#5B6472] mt-1 mb-5">
            Create a group for your niche so creators can join and post together.
          </p>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="px-5 py-2.5 rounded-xl bg-[#111827] text-white text-sm font-medium hover:bg-slate-800 cursor-pointer"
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
                className="bg-white rounded-2xl border border-[#E8EBF0] overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => onSelectGroup(group.id)}
                  className="relative h-36 bg-slate-200 text-left cursor-pointer group"
                >
                  {group.coverUrl && (
                    <img
                      src={sanitizeOptionalMediaUrl(group.coverUrl)}
                      alt={group.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                </button>
                <div className="p-4 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <p className="text-xs text-[#5B6472]">
                      {group.category} · <span className="tabular-nums">{group.membersCount}</span> members
                    </p>
                    <button
                      type="button"
                      onClick={() => onSelectGroup(group.id)}
                      className="font-display text-base font-semibold text-[#111827] hover:text-[#2563EB] mt-1 text-left cursor-pointer"
                    >
                      {group.name}
                    </button>
                    {group.description && (
                      <p className="text-sm text-[#5B6472] mt-1 line-clamp-2">
                        {group.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-[#F1F5F9]">
                    <button
                      type="button"
                      onClick={() => onSelectGroup(group.id)}
                      className="flex-1 py-2 rounded-xl bg-[#F3F4F6] text-sm font-medium text-[#111827] hover:bg-slate-200 transition-colors cursor-pointer"
                    >
                      Open
                    </button>
                    {!isOwner && (
                      <button
                        type="button"
                        disabled={busyId === group.id}
                        onClick={() => handleToggleMembership(group)}
                        className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                          isJoined
                            ? 'bg-blue-50 text-[#2563EB]'
                            : 'bg-[#111827] text-white hover:bg-slate-800'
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
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-[#E8EBF0] overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#E8EBF0]">
              <h3 className="font-display text-lg font-semibold text-[#111827]">
                Create Group
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-lg text-[#64748B] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateGroup} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
                  Group name
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={60}
                  placeholder="e.g., Pakistan Tech Creators"
                  className="w-full h-11 px-3.5 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as GroupCategory)}
                  className="w-full h-11 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB]"
                >
                  {GROUP_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
                  Description
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  maxLength={300}
                  placeholder="What do members share in this group?"
                  className="w-full p-3.5 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB] focus:bg-white resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1.5">
                  Cover image
                </label>
                <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                  {COVER_PRESETS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() => setCoverUrl(preset.url)}
                      className={`shrink-0 w-16 h-11 rounded-lg overflow-hidden border-2 cursor-pointer ${
                        coverUrl === preset.url ? 'border-[#2563EB]' : 'border-transparent'
                      }`}
                    >
                      <img src={preset.url} alt={preset.label} className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>

              {formError && <p className="text-xs text-rose-600">{formError}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-sm font-medium text-[#5B6472] hover:bg-[#F3F4F6] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2.5 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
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
