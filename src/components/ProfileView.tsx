import { useEffect, useState, type FormEvent } from 'react';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  ExternalLink,
  LogOut,
  MessageCircle,
  Check,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { AppSettings, Post, Profile, UserEntitlement } from '../types';
import { isProActive, type UserLimits } from '../utils/limits';
import { checkContentModeration } from '../utils/moderation';
import { sanitizeHandle, sanitizeHttpsUrl } from '../utils/videoLinks';
import { Avatar } from './Avatar';
import { CreatorDashboard } from './CreatorDashboard';
import { PostCard } from './PostCard';
import { ProPromotionSection } from './ProPromotionSection';
import { PWAInstallButton } from './PWAInstallButton';

interface ProfileViewProps {
  profileId: string;
  currentProfile: Profile;
  posts: Post[];
  userLimits: UserLimits;
  appSettings: AppSettings;
  myEntitlement: UserEntitlement | null;
  proUserIds: Set<string>;
  isAdmin?: boolean;
  ownedPagesCount: number;
  createdGroupsCount: number;
  onLimitsChanged: (next: UserLimits) => void;
  onOpenRules: () => void;
  onProfileUpdated: (profile: Profile) => void;
  onSignOut: () => Promise<void>;
  onBack?: () => void;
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
  isAdmin = false,
  ownedPagesCount,
  createdGroupsCount,
  onLimitsChanged,
  onOpenRules,
  onProfileUpdated,
  onSignOut,
  onBack,
  onMessageUser,
  onOpenSpace,
}: ProfileViewProps) {
  const isMe = profileId === currentProfile.uid;
  const isCurrentUserPro = isProActive(myEntitlement);
  const isViewedPro = isMe ? isCurrentUserPro : proUserIds.has(profileId);
  const [viewedProfile, setViewedProfile] = useState<Profile | null>(
    isMe ? currentProfile : null
  );
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(currentProfile.displayName);
  const [handle, setHandle] = useState(currentProfile.handle);
  const [bio, setBio] = useState(currentProfile.bio);
  const [youtubeUrl, setYoutubeUrl] = useState(currentProfile.youtubeUrl);
  const [tiktokUrl, setTiktokUrl] = useState(currentProfile.tiktokUrl);
  const [instagramUrl, setInstagramUrl] = useState(currentProfile.instagramUrl);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (isMe) {
      setViewedProfile(currentProfile);
      setDisplayName(currentProfile.displayName);
      setHandle(currentProfile.handle);
      setBio(currentProfile.bio);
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

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!isMe) return;
    setFormError('');

    const mod = checkContentModeration([
      displayName,
      bio,
      youtubeUrl,
      tiktokUrl,
      instagramUrl,
    ]);
    if (!mod.allowed) {
      setFormError(mod.reason || 'Profile content blocked by posting rules.');
      return;
    }

    setSaving(true);
    const updatedFields = {
      displayName: displayName.trim().slice(0, 60) || currentProfile.displayName,
      handle: sanitizeHandle(handle || currentProfile.handle),
      bio: bio.trim().slice(0, 240),
      photoURL: sanitizeHttpsUrl(currentProfile.photoURL),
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

  if (!viewedProfile) {
    return (
      <div className="bg-white rounded-2xl border border-[#E8EBF0] p-10 text-center text-sm text-[#64748B]">
        Loading profile...
      </div>
    );
  }

  const userPosts = posts.filter((p) => p.authorId === viewedProfile.uid);
  const socialLinks = [
    { label: 'YouTube', url: sanitizeHttpsUrl(viewedProfile.youtubeUrl) },
    { label: 'TikTok', url: sanitizeHttpsUrl(viewedProfile.tiktokUrl) },
    { label: 'Instagram', url: sanitizeHttpsUrl(viewedProfile.instagramUrl) },
  ].filter((l) => Boolean(l.url));

  return (
    <div className="space-y-5">
      {!isMe && onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5B6472] hover:text-[#111827] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
      )}

      <div className="bg-white rounded-2xl border border-[#E8EBF0] p-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <Avatar src={viewedProfile.photoURL} name={viewedProfile.displayName} size="xl" />
            <div>
              <h2 className="font-display text-2xl font-bold text-[#111827] inline-flex items-center gap-1.5 flex-wrap">
                <span>{viewedProfile.displayName}</span>
                {isViewedPro && (
                  <BadgeCheck className="w-5 h-5 text-[#2563EB] shrink-0" aria-label="Verified Creator" />
                )}
              </h2>
              <p className="text-sm text-[#5B6472]">@{viewedProfile.handle}</p>
              {viewedProfile.bio && (
                <p className="text-sm text-[#1F2937] mt-2.5 max-w-md leading-relaxed">
                  {viewedProfile.bio}
                </p>
              )}
              {socialLinks.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-3">
                  {socialLinks.map((link) => (
                    <a
                      key={link.label}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] hover:underline"
                    >
                      {link.label}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isMe ? (
              <>
                <PWAInstallButton variant="pill" />
                <button
                  type="button"
                  onClick={() => setEditing((v) => !v)}
                  className="px-4 py-2 rounded-xl bg-[#F3F4F6] text-sm font-medium text-[#111827] hover:bg-slate-200 cursor-pointer"
                >
                  {editing ? 'Close' : 'Edit Profile'}
                </button>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E8EBF0] text-sm font-medium text-[#5B6472] hover:text-rose-600 hover:border-rose-200 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() =>
                  onMessageUser({
                    uid: viewedProfile.uid,
                    displayName: viewedProfile.displayName,
                    photoURL: viewedProfile.photoURL,
                  })
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] text-white text-sm font-medium hover:bg-blue-700 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4" />
                Message
              </button>
            )}
          </div>
        </div>

        {savedNotice && (
          <p className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <Check className="w-3.5 h-3.5" />
            Profile saved
          </p>
        )}

        {isMe && editing && (
          <form onSubmit={handleSave} className="mt-5 pt-5 border-t border-[#F1F5F9] space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1">
                  Display name
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={60}
                  className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1">
                  Handle
                </label>
                <input
                  type="text"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  maxLength={30}
                  className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5B6472] mb-1">
                Bio
              </label>
              <textarea
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                rows={2}
                maxLength={240}
                placeholder="Tell the community what you create..."
                className="w-full p-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB] resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1">
                  YouTube URL
                </label>
                <input
                  type="text"
                  inputMode="url"
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  maxLength={300}
                  placeholder="youtube.com/@..."
                  className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1">
                  TikTok URL
                </label>
                <input
                  type="text"
                  inputMode="url"
                  value={tiktokUrl}
                  onChange={(e) => setTiktokUrl(e.target.value)}
                  maxLength={300}
                  placeholder="tiktok.com/@..."
                  className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5B6472] mb-1">
                  Instagram URL
                </label>
                <input
                  type="text"
                  inputMode="url"
                  value={instagramUrl}
                  onChange={(e) => setInstagramUrl(e.target.value)}
                  maxLength={300}
                  placeholder="instagram.com/..."
                  className="w-full h-10 px-3 rounded-xl bg-[#F7F8FA] border border-[#E8EBF0] text-sm focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            {formError && <p className="text-xs text-rose-600">{formError}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-xl text-sm text-[#5B6472] hover:bg-[#F3F4F6] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </div>

      {isMe && (
        <>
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
          <ProPromotionSection
            currentProfile={currentProfile}
            userPosts={userPosts}
            appSettings={appSettings}
            entitlement={myEntitlement}
          />
        </>
      )}

      <div className="space-y-4">
        <h3 className="font-display text-sm font-semibold text-[#111827] px-1">
          Posts ({userPosts.length})
        </h3>
        {userPosts.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#E8EBF0] p-8 text-center text-sm text-[#5B6472]">
            No posts yet.
          </div>
        ) : (
          userPosts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentProfile={currentProfile}
              userLimits={userLimits}
              isAuthorPro={proUserIds.has(post.authorId) || (post.authorId === currentProfile.uid && isCurrentUserPro)}
              isCurrentUserPro={isCurrentUserPro}
              isAdmin={isAdmin}
              onLimitsChanged={onLimitsChanged}
              onOpenSpace={onOpenSpace}
            />
          ))
        )}
      </div>
    </div>
  );
}
