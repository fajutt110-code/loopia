import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { Profile } from '../types';
import { APP_IMAGES } from './assets';

/**
 * Explicitly user-triggered starter pack (10 docs total) showcasing
 * a Group, a Page, YouTube/TikTok/Instagram video links, styled posters, and a text post.
 */
export async function loadSampleCommunity(profile: Profile): Promise<void> {
  try {
    const batch = writeBatch(db);
    const ts = serverTimestamp();
    const uid = profile.uid;

    // 1. Sample Group (2 docs: group + creator owner membership)
    const groupId = `group_creators_${uid.slice(0, 8)}`;
    batch.set(doc(db, 'groups', groupId), {
      name: 'Creators Studio Hub',
      description:
        'Share your latest YouTube, TikTok, and Instagram uploads, exchange editing feedback, and collaborate with fellow creators.',
      category: 'Creators',
      coverUrl: APP_IMAGES.coverTech,
      creatorId: uid,
      creatorName: profile.displayName,
      isPublic: true,
      membersCount: 1,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'groups', groupId, 'members', uid), {
      userId: uid,
      displayName: profile.displayName,
      role: 'owner',
      joinedAt: ts,
    });

    // 2. Sample Page (2 docs: page + owner follower)
    const pageId = `page_trails_${uid.slice(0, 8)}`;
    batch.set(doc(db, 'pages', pageId), {
      name: 'Northern Trails Vlogs',
      handle: 'northerntrails',
      description:
        'Short travel reels, road-trip guides, and mountain cinematography linked straight from our creator channels.',
      category: 'Travel',
      coverUrl: APP_IMAGES.coverTravel,
      externalUrl: 'https://www.youtube.com',
      ownerId: uid,
      ownerName: profile.displayName,
      isPublic: true,
      followersCount: 1,
      createdAt: ts,
      updatedAt: ts,
    });
    batch.set(doc(db, 'pages', pageId, 'followers', uid), {
      userId: uid,
      displayName: profile.displayName,
      followedAt: ts,
    });

    // 3. Five diverse sample posts (6 docs total -> 10 docs overall)
    const p1 = doc(db, 'posts', `sample_yt_${uid.slice(0, 8)}`);
    batch.set(p1, {
      authorId: uid,
      authorName: profile.displayName,
      authorHandle: profile.handle,
      authorPhoto: profile.photoURL,
      postType: 'video_link',
      text: 'Kicking off the feed! Paste any YouTube video or Short link here so everyone can watch inline and subscribe to your channel.',
      posterTheme: 'none',
      posterImageUrl: '',
      platform: 'youtube',
      videoUrl: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      videoId: 'aqz-KE-bpKQ',
      promoHandle: `@${profile.handle}`,
      spaceType: 'feed',
      spaceId: '',
      spaceName: '',
      isPublic: true,
      likesCount: 0,
      commentsCount: 0,
      viewsCount: 0,
      sharesCount: 0,
      createdAt: ts,
      updatedAt: ts,
    });

    const p2 = doc(db, 'posts', `sample_poster_cobalt_${uid.slice(0, 8)}`);
    batch.set(p2, {
      authorId: uid,
      authorName: profile.displayName,
      authorHandle: profile.handle,
      authorPhoto: profile.photoURL,
      postType: 'poster',
      text: 'Drop your best YouTube, TikTok, or Instagram link in the comments so the community can discover and support your work.',
      posterTheme: 'cobalt',
      posterImageUrl: '',
      platform: 'none',
      videoUrl: '',
      videoId: '',
      promoHandle: '',
      spaceType: 'feed',
      spaceId: '',
      spaceName: '',
      isPublic: true,
      likesCount: 0,
      commentsCount: 0,
      viewsCount: 0,
      sharesCount: 0,
      createdAt: ts,
      updatedAt: ts,
    });

    const p3 = doc(db, 'posts', `sample_poster_photo_${uid.slice(0, 8)}`);
    batch.set(p3, {
      authorId: uid,
      authorName: profile.displayName,
      authorHandle: profile.handle,
      authorPhoto: profile.photoURL,
      postType: 'poster',
      text: 'Morning coffee, camera lens ready, new reel dropping tonight. Follow along on our page for behind-the-scenes clips.',
      posterTheme: 'slate',
      posterImageUrl: APP_IMAGES.posterLifestyle,
      platform: 'none',
      videoUrl: '',
      videoId: '',
      promoHandle: `@${profile.handle}`,
      spaceType: 'feed',
      spaceId: '',
      spaceName: '',
      isPublic: true,
      likesCount: 0,
      commentsCount: 0,
      viewsCount: 0,
      sharesCount: 0,
      createdAt: ts,
      updatedAt: ts,
    });

    const p4 = doc(db, 'posts', `sample_tt_${uid.slice(0, 8)}`);
    batch.set(p4, {
      authorId: uid,
      authorName: profile.displayName,
      authorHandle: profile.handle,
      authorPhoto: profile.photoURL,
      postType: 'video_link',
      text: 'TikTok creators can share profile or video links directly to grow followers without heavy uploads.',
      posterTheme: 'none',
      posterImageUrl: '',
      platform: 'tiktok',
      videoUrl: 'https://www.tiktok.com/@tiktok',
      videoId: '',
      promoHandle: '@tiktok',
      spaceType: 'feed',
      spaceId: '',
      spaceName: '',
      isPublic: true,
      likesCount: 0,
      commentsCount: 0,
      viewsCount: 0,
      sharesCount: 0,
      createdAt: ts,
      updatedAt: ts,
    });

    const p5 = doc(db, 'posts', `sample_ig_${uid.slice(0, 8)}`);
    batch.set(p5, {
      authorId: uid,
      authorName: profile.displayName,
      authorHandle: profile.handle,
      authorPhoto: profile.photoURL,
      postType: 'video_link',
      text: 'Promoting an Instagram reel or profile? Share the link here with a quick caption so viewers jump straight to your account.',
      posterTheme: 'none',
      posterImageUrl: '',
      platform: 'instagram',
      videoUrl: 'https://www.instagram.com/instagram/',
      videoId: '',
      promoHandle: '@instagram',
      spaceType: 'feed',
      spaceId: '',
      spaceName: '',
      isPublic: true,
      likesCount: 0,
      commentsCount: 0,
      viewsCount: 0,
      sharesCount: 0,
      createdAt: ts,
      updatedAt: ts,
    });

    const p6 = doc(db, 'posts', `sample_text_${uid.slice(0, 8)}`);
    batch.set(p6, {
      authorId: uid,
      authorName: profile.displayName,
      authorHandle: profile.handle,
      authorPhoto: profile.photoURL,
      postType: 'text',
      text: 'Welcome to Loopia. Create a group for your niche, launch a creator page, or message another creator in real-time chat anytime.',
      posterTheme: 'none',
      posterImageUrl: '',
      platform: 'none',
      videoUrl: '',
      videoId: '',
      promoHandle: '',
      spaceType: 'feed',
      spaceId: '',
      spaceName: '',
      isPublic: true,
      likesCount: 0,
      commentsCount: 0,
      viewsCount: 0,
      sharesCount: 0,
      createdAt: ts,
      updatedAt: ts,
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'sample_community');
  }
}
