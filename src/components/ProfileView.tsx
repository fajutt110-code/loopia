import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Camera,
  Check,
  Clock,
  ExternalLink,
  Eye,
  Heart,
  LogOut,
  MessageCircle,
  Play,
  Plus,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { AppSettings, Friendship, Post, Profile, UserEntitlement } from '../types';
import { COVER_PRESETS } from '../utils/assets';
import { isProActive, type UserLimits } from '../utils/limits';
import { checkContentModeration } from '../utils/moderation';
import {
  buildConversationId,
  formatCompactCount,
  platformLabel,
  sanitizeHandle,
  sanitizeHttpsUrl,
  sanitizeOptionalMediaUrl,
} from '../utils/videoLinks';
import { Avatar } from './Avatar';
import { CreatorDashboard } from './CreatorDashboard';
import { PostCard } from './PostCard';
import { ProPromotionSection } from './ProPromotionSection';
import { PWAInstallButton } from './PWAInstallButton';

type ProfileTab = 'posts' | 'reels' | 'friends' | 'about' | 'dashboard' | 'pro';

interface ProfileViewProps {
  profileId: string;
  currentProfile: Profile;
  posts: Post[];
  userLimits: UserLimits;
  appSettings: AppSettings;
  myEntitlement: UserEntitlement | null;
  proUserIds: Set<string>;
  friendships?: Friendship[];
  isAdmin?: boolean;
  ownedPagesCount: number;
  createdGroupsCount: number;
  onLimitsChanged: (next: UserLimits) => void;
  onOpenRules: () => void;
  onOpenCreatePost?: (type?: 'video_link' | 'poster' | 'text') => void;
  onProfileUpdated: (profile: Profile) => void;
  onSignOut: () => Promise<void>;
  onBack?: () => void;
  onOpenProfile?: (uid: string) => void;
  onMessageUser: (peer: { uid: string; displayName: string; photoURL: string }) => void;
  onOpenSpace: (spaceType: 'group' | 'page', spaceId: string) => void;
}

export function ProfileView({
  profileId,
  currentProfile,
  posts,
  userLimits,
  appSettings,
  myEntitlement,
  proUserIds,
  friendships = [],
  isAdmin = false,
  ownedPagesCount,
  createdGroupsCount,
  onLimitsChanged,
  onOpenRules,
  onOpenCreatePost,
  onProfileUpdated,
  onSignOut,
  onBack,
  onOpenProfile,
  onMessageUser,
  onOpenSpace,
}: ProfileViewProps) {
  const isMe = profileId === currentProfile.uid;
  const isCurrentUserPro = isProActive(myEntitlement);
  const isViewedPro = isMe ? isCurrentUserPro : proUserIds.has(profileId);

  const [viewedProfile, setViewedProfile] = useState<Profile | null>(
    isMe ? currentProfile : null
  );
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');
  const [editing, setEditing] = useState(false);

  const [displayName, setDisplayName] = useState(currentProfile.displayName);
  const [handle, setHandle] = useState(currentProfile.handle);
  const [bio, setBio] = useState(currentProfile.bio);
  const [photoURL, setPhotoURL] = useState(currentProfile.photoURL);
  const [coverUrl, setCoverUrl] = useState(currentProfile.coverUrl || '');
  const [youtubeUrl, setYoutubeUrl] = useState(currentProfile.youtubeUrl);
  const [tiktokUrl, setTiktokUrl] = useState(currentProfile.tiktokUrl);
  const [instagramUrl, setInstagramUrl] = useState(currentProfile.instagramUrl);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [formError, setFormError] = useState('');

  const [friendBusy, setFriendBusy] = useState(false);
  const [confirmUnfriend, setConfirmUnfriend] = useState(false);

  useEffect(() => {
    setActiveTab('posts');
    setConfirmUnfriend(false);
    setEditing(false);
  }, [profileId]);

  useEffect(() => {
    if (isMe) {
      setViewedProfile(currentProfile);
      setDisplayName(currentProfile.displayName);
      setHandle(currentProfile.handle);
      setBio(currentProfile.bio);
      setPhotoURL(currentProfile.photoURL);
      setCoverUrl(currentProfile.coverUrl || '');
      setYoutubeUrl(currentProfile.youtubeUrl);
      setTiktokUrl(currentProfile.tiktokUrl);
      setInstagramUrl(currentProfile.instagramUrl);
      return;
    }
    let active = true;
    getDoc(doc(db, 'profiles', profileId))
      .then((snap) => {
        if (active && snap.exists()) {
          setViewedProfile(snap.data() as Profile);
        }
      })
      .catch((err) => handleFirestoreError(err, OperationType.GET, `profiles/${profileId}`));
    return () => {
      active = false;
    };
  }, [profileId, isMe, currentProfile]);

  const friendshipWithViewed = useMemo(() => {
    if (isMe || !viewedProfile) return null;
    const fId = buildConversationId(currentProfile.uid, viewedProfile.uid);
    return friendships.find((f) => f.id === fId) || null;
  }, [isMe, viewedProfile, currentProfile.uid, friendships]);

  const incomingRequests = useMemo(
    () =>
      friendships.filter(
        (f) => f.status === 'pending' && f.recipientId === currentProfile.uid
      ),
    [friendships, currentProfile.uid]
  );

  const acceptedFriends = useMemo(() => {
    const uid = viewedProfile?.uid || currentProfile.uid;
    if (!isMe) return [];
    return friendships
      .filter((f) => f.status === 'accepted' && f.participantIds.includes(uid))
      .map((f) => {
        const isReq = f.requesterId === uid;
        return {
          friendshipId: f.id,
          uid: isReq ? f.recipientId : f.requesterId,
          displayName: isReq ? f.recipientName : f.requesterName,
          handle: isReq ? f.recipientHandle : f.requesterHandle,
          photoURL: isReq ? f.recipientPhoto : f.requesterPhoto,
        };
      });
  }, [friendships, isMe, viewedProfile?.uid, currentProfile.uid]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!isMe) return;
    setFormError('');

    const mod = checkContentModeration([
      displayName,
      bio,
      photoURL,
      coverUrl,
      youtubeUrl,
      tiktokUrl,
      instagramUrl,
    ]);
    if (!mod.allowed) {
      setFormError(mod.reason || 'Profile content blocked by posting rules.');
      return;
    }

    const cleanPhoto = sanitizeHttpsUrl(photoURL);
    const cleanCover = sanitizeOptionalMediaUrl(coverUrl);
    if (photoURL.trim() && !cleanPhoto) {
      setFormError('DP photo URL must be a valid https:// image link.');
      return;
    }
    if (coverUrl.trim() && !cleanCover) {
      setFormError('Cover photo URL must be a valid https:// image link or preset.');
      return;
    }

    setSaving(true);
    const updatedFields = {
      displayName: displayName.trim().slice(0, 60) || currentProfile.displayName,
      handle: sanitizeHandle(handle || currentProfile.handle),
      bio: bio.trim().slice(0, 240),
      photoURL: cleanPhoto,
      coverUrl: cleanCover,
      youtubeUrl: sanitizeHttpsUrl(youtubeUrl),
      tiktokUrl: sanitizeHttpsUrl(tiktokUrl),
      instagramUrl: sanitizeHttpsUrl(instagramUrl),
    };
    try {
      await updateDoc(doc(db, 'profiles', currentProfile.uid), {
        ...updatedFields,
        updatedAt: serverTimestamp(),
      });
      onProfileUpdated({ ...currentProfile, ...updatedFields });
      setEditing(false);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2000);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `profiles/${currentProfile.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSendFriendRequest = async () => {
    if (!viewedProfile || isMe || friendBusy) return;
    const fId = buildConversationId(currentProfile.uid, viewedProfile.uid);
    setFriendBusy(true);
    try {
      await setDoc(doc(db, 'friendships', fId), {
        participantIds: [currentProfile.uid, viewedProfile.uid].sort(),
        requesterId: currentProfile.uid,
        requesterName: currentProfile.displayName,
        requesterHandle: currentProfile.handle,
        requesterPhoto: sanitizeHttpsUrl(currentProfile.photoURL),
        recipientId: viewedProfile.uid,
        recipientName: viewedProfile.displayName,
        recipientHandle: viewedProfile.handle,
        recipientPhoto: sanitizeHttpsUrl(viewedProfile.photoURL),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `friendships/${fId}`);
    } finally {
      setFriendBusy(false);
    }
  };

  const handleAcceptRequest = async (friendshipId: string) => {
    setFriendBusy(true);
    try {
      await updateDoc(doc(db, 'friendships', friendshipId), {
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `friendships/${friendshipId}`);
    } finally {
      setFriendBusy(false);
    }
  };

  const handleRemoveFriendship = async (friendshipId: string) => {
    setFriendBusy(true);
    try {
      await deleteDoc(doc(db, 'friendships', friendshipId));
      setConfirmUnfriend(false);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `friendships/${friendshipId}`);
    } finally {
      setFriendBusy(false);
    }
  };

  if (!viewedProfile) {
    return (
      <div className="surface-card p-10 text-center text-sm text-[#64748B]">
        Loading profile...
      </div>
    );
  }

  const userPosts = posts.filter((p) => p.authorId === viewedProfile.uid);
  const userReels = userPosts.filter((p) => p.postType === 'video_link' && p.videoUrl);
  const totalViews = userPosts.reduce((sum, p) => sum + (p.viewsCount ?? 0), 0);
  const totalLikes = userPosts.reduce((sum, p) => sum + p.likesCount, 0);
  const safeCover = sanitizeOptionalMediaUrl(viewedProfile.coverUrl || '');

  const socialLinks = [
    { label: 'YouTube', url: sanitizeHttpsUrl(viewedProfile.youtubeUrl) },
    { label: 'TikTok', url: sanitizeHttpsUrl(viewedProfile.tiktokUrl) },
    { label: 'Instagram', url: sanitizeHttpsUrl(viewedProfile.instagramUrl) },
  ].filter((l) => Boolean(l.url));

  const tabs: Array<{ id: ProfileTab; label: string; count?: number }> = [
    { id: 'posts', label: 'Posts', count: userPosts.length },
    { id: 'reels', label: 'Reels', count: userReels.length },
    ...(isMe
      ? [
          {
            id: 'friends' as ProfileTab,
            label: 'Friends',
            count: incomingRequests.length || acceptedFriends.length,
          },
        ]
      : []),
    { id: 'about', label: 'About' },
    ...(isMe
      ? [
          { id: 'dashboard' as ProfileTab, label: 'Dashboard' },
          { id: 'pro' as ProfileTab, label: 'Pro & Promo' },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5B6472] hover:text-[#111827] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
      )}

      {/* Facebook-Style Pro Profile Card */}
      <div className="surface-card overflow-hidden">
        {/* Cover Photo Banner */}
        <div className="relative h-40 sm:h-56 w-full bg-gradient-to-br from-[#0F172A] via-[#1E3A8A] to-[#2563EB]">
          {safeCover && (
            <img
              src={safeCover}
              alt={`${viewedProfile.displayName} cover`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/10" />
          {isMe && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/92 backdrop-blur-md text-xs font-semibold text-[#0B1220] hover:bg-white shadow-sm cursor-pointer transition-colors"
            >
              <Camera className="w-3.5 h-3.5" />
              Edit Cover / DP
            </button>
          )}
        </div>

        {/* DP + Identity + Actions */}
        <div className="px-4 sm:px-6 pb-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 sm:-mt-16 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3 sm:gap-4">
              <div className="relative inline-block w-24 h-24 sm:w-32 sm:h-32 rounded-full ring-4 ring-white bg-white shadow-lg shrink-0">
                <Avatar
                  src={viewedProfile.photoURL}
                  name={viewedProfile.displayName}
                  size="xl"
                  className="w-full h-full text-2xl sm:text-3xl"
                />
                {isMe && (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    aria-label="Change profile photo"
                    className="absolute bottom-0.5 right-0.5 w-8 h-8 rounded-full bg-[#0B1220] text-white border-2 border-white flex items-center justify-center hover:bg-slate-800 cursor-pointer shadow-sm transition-colors"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="pb-1">
                <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-[#0B1220] inline-flex items-center gap-1.5 flex-wrap">
                  <span>{viewedProfile.displayName}</span>
                  {isViewedPro && (
                    <BadgeCheck
                      className="w-5 h-5 text-[#2563EB] shrink-0"
                      aria-label="Verified Creator"
                    />
                  )}
                </h2>
                <p className="text-sm text-[#64748B]">@{viewedProfile.handle}</p>
                {viewedProfile.bio && (
                  <p className="text-sm text-[#1E293B] mt-2 max-w-lg leading-relaxed">
                    {viewedProfile.bio}
                  </p>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 pb-1 shrink-0">
              {isMe ? (
                <>
                  {onOpenCreatePost && (
                    <button
                      type="button"
                      onClick={() => onOpenCreatePost('video_link')}
                      className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Add Post
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setEditing((v) => !v)}
                    className="px-4 py-2 rounded-xl bg-[#F3F5F8] text-sm font-semibold text-[#0B1220] hover:bg-[#E5E9F0] transition-colors cursor-pointer"
                  >
                    {editing ? 'Close' : 'Edit Profile'}
                  </button>
                  <PWAInstallButton variant="pill" />
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E9F0] text-sm font-medium text-[#525E70] hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50/50 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                </>
              ) : (
                <>
                  {/* Add Friend / Requested / Confirm / Friends */}
                  {!friendshipWithViewed && (
                    <button
                      type="button"
                      disabled={friendBusy}
                      onClick={handleSendFriendRequest}
                      className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm disabled:opacity-50 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      Add Friend
                    </button>
                  )}

                  {friendshipWithViewed?.status === 'pending' &&
                    friendshipWithViewed.requesterId === currentProfile.uid && (
                      <button
                        type="button"
                        disabled={friendBusy}
                        onClick={() => handleRemoveFriendship(friendshipWithViewed.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F3F5F8] text-[#0B1220] text-sm font-semibold hover:bg-[#E5E9F0] disabled:opacity-50 cursor-pointer transition-colors"
                        title="Tap to cancel friend request"
                      >
                        <Clock className="w-4 h-4 text-[#525E70]" />
                        Requested
                      </button>
                    )}

                  {friendshipWithViewed?.status === 'pending' &&
                    friendshipWithViewed.recipientId === currentProfile.uid && (
                      <>
                        <button
                          type="button"
                          disabled={friendBusy}
                          onClick={() => handleAcceptRequest(friendshipWithViewed.id)}
                          className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm disabled:opacity-50 cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4" />
                          Confirm
                        </button>
                        <button
                          type="button"
                          disabled={friendBusy}
                          onClick={() => handleRemoveFriendship(friendshipWithViewed.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F3F5F8] text-[#525E70] text-sm font-medium hover:bg-rose-50 hover:text-rose-600 cursor-pointer transition-colors"
                        >
                          Delete
                        </button>
                      </>
                    )}

                  {friendshipWithViewed?.status === 'accepted' && (
                    confirmUnfriend ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={friendBusy}
                          onClick={() => handleRemoveFriendship(friendshipWithViewed.id)}
                          className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
                        >
                          <UserMinus className="w-3.5 h-3.5" />
                          Unfriend
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmUnfriend(false)}
                          className="p-2 rounded-xl bg-[#F3F5F8] text-[#525E70] hover:bg-[#E5E9F0] cursor-pointer"
                          aria-label="Cancel unfriend"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmUnfriend(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-sm font-semibold hover:bg-emerald-100 cursor-pointer transition-colors"
                      >
                        <UserCheck className="w-4 h-4" />
                        Friends
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      onMessageUser({
                        uid: viewedProfile.uid,
                        displayName: viewedProfile.displayName,
                        photoURL: viewedProfile.photoURL,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F3F5F8] text-[#0B1220] text-sm font-semibold hover:bg-[#E5E9F0] cursor-pointer transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Message
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Stats Strip */}
          <div className="mt-5 pt-3.5 border-t border-[#EEF1F6] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-[#64748B]">
            {isMe && (
              <span>
                <strong className="text-[#0B1220] font-semibold tabular-nums">{acceptedFriends.length}</strong>{' '}
                Friends
              </span>
            )}
            <span>
              <strong className="text-[#0B1220] font-semibold tabular-nums">{userPosts.length}</strong> Posts
            </span>
            <span>
              <strong className="text-[#0B1220] font-semibold tabular-nums">{userReels.length}</strong> Reels
            </span>
            <span className="inline-flex items-center gap-1">
              <Eye className="w-3.5 h-3.5 text-[#838FA1]" />
              <strong className="text-[#0B1220] font-semibold tabular-nums">
                {formatCompactCount(totalViews)}
              </strong>{' '}
              Views
            </span>
            <span className="inline-flex items-center gap-1">
              <Heart className="w-3.5 h-3.5 text-[#838FA1]" />
              <strong className="text-[#0B1220] font-semibold tabular-nums">
                {formatCompactCount(totalLikes)}
              </strong>{' '}
              Likes
            </span>
          </div>

          {savedNotice && (
            <p className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 fade-in-soft">
              <Check className="w-3.5 h-3.5" />
              Profile updated
            </p>
          )}

          {/* Edit DP, Cover & Profile Form */}
          {isMe && editing && (
            <form onSubmit={handleSave} className="mt-5 pt-5 border-t border-[#EEF1F6] space-y-4 fade-in-soft">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                    DP / Profile Photo URL (https)
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    value={photoURL}
                    onChange={(e) => setPhotoURL(e.target.value)}
                    maxLength={500}
                    placeholder="https://... (free via imgbb.com / postimages.org)"
                    className="input-pro w-full h-10 px-3 text-sm"
                  />
                  <p className="text-[11px] text-[#838FA1] mt-1">
                    Gallery photo? Upload free on imgbb.com or postimages.org and paste Direct link.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                    Cover Photo URL (https) or pick preset below
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    value={coverUrl}
                    onChange={(e) => setCoverUrl(e.target.value)}
                    maxLength={500}
                    placeholder="https://... or select preset"
                    className="input-pro w-full h-10 px-3 text-sm"
                  />
                  <div className="flex items-center gap-2 mt-2 overflow-x-auto no-scrollbar pb-1">
                    {COVER_PRESETS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => setCoverUrl(preset.url)}
                        title={preset.label}
                        className={`shrink-0 w-14 h-9 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                          coverUrl === preset.url ? 'border-[#2563EB] scale-[1.03]' : 'border-transparent opacity-80 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={preset.url}
                          alt={preset.label}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                    {coverUrl && (
                      <button
                        type="button"
                        onClick={() => setCoverUrl('')}
                        className="shrink-0 px-2 py-1 text-xs font-medium text-[#525E70] hover:bg-[#F3F5F8] rounded-lg cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                    Display name
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={60}
                    className="input-pro w-full h-10 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                    Handle
                  </label>
                  <input
                    type="text"
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    maxLength={30}
                    className="input-pro w-full h-10 px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#525E70] mb-1.5">Bio</label>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  rows={2}
                  maxLength={240}
                  placeholder="Tell the community what you create..."
                  className="input-pro w-full p-3 text-sm resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                    YouTube URL
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    maxLength={300}
                    placeholder="youtube.com/@..."
                    className="input-pro w-full h-10 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                    TikTok URL
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    value={tiktokUrl}
                    onChange={(e) => setTiktokUrl(e.target.value)}
                    maxLength={300}
                    placeholder="tiktok.com/@..."
                    className="input-pro w-full h-10 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#525E70] mb-1.5">
                    Instagram URL
                  </label>
                  <input
                    type="text"
                    inputMode="url"
                    value={instagramUrl}
                    onChange={(e) => setInstagramUrl(e.target.value)}
                    maxLength={300}
                    placeholder="instagram.com/..."
                    className="input-pro w-full h-10 px-3 text-sm"
                  />
                </div>
              </div>

              {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#EEF1F6]">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-[#0B1220] bg-[#F3F5F8] hover:bg-[#E5E9F0] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="btn-primary px-5 py-2 text-sm disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Facebook-Style Profile Tabs */}
        <div className="px-2 sm:px-4 border-t border-[#EEF1F6] flex items-center gap-1 overflow-x-auto no-scrollbar">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            const showReqDot = tab.id === 'friends' && isMe && incomingRequests.length > 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative inline-flex items-center gap-1.5 px-3.5 py-3.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'text-[#2563EB]'
                    : 'text-[#525E70] hover:text-[#0B1220]'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span
                    className={`text-[11px] tabular-nums font-semibold ${
                      showReqDot
                        ? 'text-rose-600'
                        : isActive
                          ? 'text-[#2563EB]/75'
                          : 'text-[#838FA1]'
                    }`}
                  >
                    {showReqDot ? `· ${tab.count}` : tab.count}
                  </span>
                )}
                {isActive && (
                  <span className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full bg-[#2563EB]" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === 'posts' && (
        <div className="space-y-4">
          {userPosts.length === 0 ? (
            <div className="surface-card p-10 text-center text-sm text-[#64748B]">
              No posts yet.
            </div>
          ) : (
            userPosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentProfile={currentProfile}
                userLimits={userLimits}
                isAuthorPro={
                  proUserIds.has(post.authorId) ||
                  (post.authorId === currentProfile.uid && isCurrentUserPro)
                }
                isCurrentUserPro={isCurrentUserPro}
                isAdmin={isAdmin}
                onLimitsChanged={onLimitsChanged}
                onOpenSpace={onOpenSpace}
              />
            ))
          )}
        </div>
      )}

      {activeTab === 'reels' && (
        <div className="surface-card p-4">
          {userReels.length === 0 ? (
            <p className="text-sm text-[#64748B] py-8 text-center">
              No video Reels shared yet.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {userReels.map((reel) => (
                <a
                  key={reel.id}
                  href={sanitizeHttpsUrl(reel.videoUrl) || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group relative aspect-[9/14] rounded-xl overflow-hidden bg-gradient-to-br from-[#0B1220] via-[#1E293B] to-[#1D4ED8] p-3.5 flex flex-col justify-between text-white ring-1 ring-inset ring-black/10 transition-transform duration-200 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-white/85">
                    <Play className="w-3 h-3 fill-current" />
                    {platformLabel(reel.platform)}
                  </span>
                  <div className="space-y-1">
                    {reel.text && (
                      <p className="text-xs font-medium line-clamp-2 leading-snug">
                        {reel.text}
                      </p>
                    )}
                    <p className="inline-flex items-center gap-1 text-[11px] text-white/80 tabular-nums">
                      <Eye className="w-3 h-3" />
                      {formatCompactCount(reel.viewsCount ?? 0)}
                    </p>
                  </div>
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'friends' && isMe && (
        <div className="space-y-4">
          {incomingRequests.length > 0 && (
            <div className="surface-card p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-[#0B1220] tabular-nums">
                Friend Requests · {incomingRequests.length}
              </h3>
              <div className="divide-y divide-[#EEF1F6]">
                {incomingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(req.requesterId)}
                      className="flex items-center gap-3 min-w-0 cursor-pointer text-left group"
                    >
                      <Avatar src={req.requesterPhoto} name={req.requesterName} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0B1220] group-hover:text-[#2563EB] truncate transition-colors">
                          {req.requesterName}
                        </p>
                        <p className="text-xs text-[#64748B] truncate">@{req.requesterHandle}</p>
                      </div>
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={friendBusy}
                        onClick={() => handleAcceptRequest(req.id)}
                        className="btn-primary px-3.5 py-2 text-xs disabled:opacity-50 cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        disabled={friendBusy}
                        onClick={() => handleRemoveFriendship(req.id)}
                        className="px-3.5 py-2 rounded-xl bg-[#F3F5F8] text-xs font-semibold text-[#525E70] hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="surface-card p-5 space-y-3">
            <h3 className="font-display text-sm font-bold text-[#0B1220] tabular-nums">
              Friends · {acceptedFriends.length}
            </h3>
            {acceptedFriends.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <Users className="w-8 h-8 text-[#94A3B8] mx-auto" />
                <p className="text-sm text-[#525E70]">
                  No friends yet. Open any creator profile and tap <strong className="text-[#0B1220]">Add Friend</strong>.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {acceptedFriends.map((friend) => (
                  <div
                    key={friend.friendshipId}
                    className="flex items-center justify-between gap-2.5 p-3 rounded-xl bg-[#F6F8FB] hover:bg-[#EFF2F7] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(friend.uid)}
                      className="flex items-center gap-2.5 min-w-0 cursor-pointer text-left group"
                    >
                      <Avatar src={friend.photoURL} name={friend.displayName} size="md" />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0B1220] group-hover:text-[#2563EB] truncate transition-colors">
                          {friend.displayName}
                        </p>
                        <p className="text-xs text-[#64748B] truncate">@{friend.handle}</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onMessageUser({
                          uid: friend.uid,
                          displayName: friend.displayName,
                          photoURL: friend.photoURL,
                        })
                      }
                      aria-label={`Message ${friend.displayName}`}
                      className="p-2 rounded-xl bg-white text-[#0B1220] hover:bg-[#EEF4FF] hover:text-[#2563EB] shadow-xs cursor-pointer shrink-0 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'about' && (
        <div className="surface-card p-5 space-y-5">
          <div>
            <h3 className="font-display text-sm font-bold text-[#0B1220]">Bio</h3>
            <p className="text-sm text-[#525E70] mt-1.5 leading-relaxed">
              {viewedProfile.bio || 'No bio added yet.'}
            </p>
          </div>

          <div className="pt-4 border-t border-[#EEF1F6]">
            <h3 className="font-display text-sm font-bold text-[#0B1220]">
              Connected Channels
            </h3>
            {socialLinks.length === 0 ? (
              <p className="text-sm text-[#64748B] mt-1.5">No channel links added yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2 mt-2.5">
                {socialLinks.map((link) => (
                  <a
                    key={link.label}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F6F8FB] border border-[#E5E9F0] text-xs font-semibold text-[#2563EB] hover:bg-[#EEF4FF] transition-colors"
                  >
                    {link.label}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'dashboard' && isMe && (
        <CreatorDashboard
          title="Profile Dashboard"
          subtitle="Total views, likes, comments, shares, engagement, and daily fair-use limits"
          posts={userPosts}
          mode="profile"
          isPro={isCurrentUserPro}
          userLimits={userLimits}
          ownedPagesCount={ownedPagesCount}
          createdGroupsCount={createdGroupsCount}
          onOpenRules={onOpenRules}
        />
      )}

      {activeTab === 'pro' && isMe && (
        <ProPromotionSection
          currentProfile={currentProfile}
          userPosts={userPosts}
          appSettings={appSettings}
          entitlement={myEntitlement}
        />
      )}
    </div>
  );
}
