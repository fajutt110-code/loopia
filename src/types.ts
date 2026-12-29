import type { Timestamp } from 'firebase/firestore';

export type NavTab = 'feed' | 'reels' | 'groups' | 'pages' | 'chat' | 'profile' | 'admin';

export type PostType = 'text' | 'poster' | 'video_link';

export type VideoPlatform = 'none' | 'youtube' | 'tiktok' | 'instagram';

export type PosterTheme =
  | 'none'
  | 'cobalt'
  | 'charcoal'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'slate';

export type SpaceType = 'feed' | 'group' | 'page';

export type GroupCategory =
  | 'Creators'
  | 'Entertainment'
  | 'Travel'
  | 'Tech'
  | 'Music'
  | 'Lifestyle'
  | 'Education'
  | 'Gaming';

export type PageCategory =
  | 'Creator'
  | 'Brand'
  | 'Music'
  | 'Travel'
  | 'Tech'
  | 'Education'
  | 'Comedy'
  | 'News';

export interface Profile {
  uid: string;
  displayName: string;
  handle: string;
  bio: string;
  photoURL: string;
  coverUrl?: string;
  youtubeUrl: string;
  tiktokUrl: string;
  instagramUrl: string;
  isPublic: boolean;
  updatedAt?: Timestamp;
}

export type FriendshipStatus = 'pending' | 'accepted';

export interface Friendship {
  id: string;
  participantIds: string[];
  requesterId: string;
  requesterName: string;
  requesterHandle: string;
  requesterPhoto: string;
  recipientId: string;
  recipientName: string;
  recipientHandle: string;
  recipientPhoto: string;
  status: FriendshipStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Post {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorPhoto: string;
  postType: PostType;
  text: string;
  posterTheme: PosterTheme;
  posterImageUrl: string;
  platform: VideoPlatform;
  videoUrl: string;
  videoId: string;
  promoHandle: string;
  spaceType: SpaceType;
  spaceId: string;
  spaceName: string;
  isPublic: boolean;
  likesCount: number;
  commentsCount: number;
  viewsCount?: number;
  sharesCount?: number;
  isFeatured?: boolean;
  featuredUntilMs?: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CommentItem {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorPhoto: string;
  text: string;
  createdAt?: Timestamp;
}

export interface Group {
  id: string;
  name: string;
  description: string;
  category: GroupCategory;
  coverUrl: string;
  creatorId: string;
  creatorName: string;
  isPublic: boolean;
  membersCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Page {
  id: string;
  name: string;
  handle: string;
  description: string;
  category: PageCategory;
  coverUrl: string;
  externalUrl: string;
  ownerId: string;
  ownerName: string;
  isPublic: boolean;
  followersCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  peerAId: string;
  peerAName: string;
  peerAPhoto: string;
  peerBId: string;
  peerBName: string;
  peerBPhoto: string;
  lastMessage: string;
  lastSenderId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  text: string;
  createdAt?: Timestamp;
}

export const GROUP_CATEGORIES: GroupCategory[] = [
  'Creators',
  'Entertainment',
  'Travel',
  'Tech',
  'Music',
  'Lifestyle',
  'Education',
  'Gaming',
];

export const PAGE_CATEGORIES: PageCategory[] = [
  'Creator',
  'Brand',
  'Music',
  'Travel',
  'Tech',
  'Education',
  'Comedy',
  'News',
];

export type PaymentPlan = 'paid_login' | 'creator_pro' | 'featured_post';

export type PaymentStatus = 'pending' | 'approved' | 'rejected';

export interface AppSettings {
  paidLoginEnabled: boolean;
  loginFeeRs: number;
  proFeeRs: number;
  featuredFeeRs: number;
  featuredDays: number;
  proDays: number;
  jazzCashNumber: string;
  jazzCashName: string;
  whatsappNumber: string;
  maxDailySignups: number;
  updatedAt?: Timestamp;
}

export interface UserEntitlement {
  uid: string;
  loginApproved: boolean;
  isPro: boolean;
  proUntilMs: number;
  updatedAt?: Timestamp;
}

export interface PaymentRequest {
  id: string;
  userId: string;
  userName: string;
  userHandle: string;
  plan: PaymentPlan;
  amountRs: number;
  tid: string;
  senderNumber: string;
  targetPostId: string;
  targetPostText: string;
  status: PaymentStatus;
  adminNote: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}
