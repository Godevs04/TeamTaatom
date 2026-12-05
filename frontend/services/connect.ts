import api from './api';
import logger from '../utils/logger';
import { parseError } from '../utils/errorCodes';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface ContentBlock {
  _id?: string;
  type: 'heading' | 'text' | 'image' | 'video' | 'button' | 'divider' | 'embed';
  content: string;
  order: number;
  url?: string;
  embedType?: 'youtube' | 'map' | 'custom' | '';
  // Layout: 12-column grid width. 12 = full row, 6 = half, 4 = third.
  col?: number;
  // Per-block color overrides ('' / undefined = inherit page default)
  backgroundColor?: string;
  color?: string;
  // Bold text override: true = fontWeight '700' for text, '800' for heading
  bold?: boolean;
  // Text alignment (heading defaults to center, text defaults to left)
  align?: 'left' | 'center' | 'right';
  // Font size tier (small / normal / large)
  fontSize?: 'small' | 'normal' | 'large';
  // When true, this block stacks inside the last column of the previous row
  // instead of starting a new row. Enables tall-left + two-stacked-right layouts.
  stacked?: boolean;
  // Padding tier per block (controls inner spacing)
  padding?: 'none' | 'small' | 'medium' | 'large' | '';
  // Border radius tier per block
  borderRadius?: 'none' | 'small' | 'medium' | 'large' | '';
  // Image aspect ratio override
  aspectRatio?: 'original' | 'square' | 'landscape' | 'portrait' | '';
  // Vertical alignment in multi-column rows
  verticalAlign?: 'top' | 'center' | 'bottom' | '';
}

export interface BuyItem {
  _id?: string;
  name: string;
  description: string;
  price: number;
  imageUrl: string;
  active: boolean;
}

export interface SubscriptionApproval {
  status: 'none' | 'pending' | 'approved' | 'rejected';
  requestedPrice: number | null;
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string;
}

export interface ConnectPageType {
  _id: string;
  userId: {
    _id: string;
    username: string;
    fullName: string;
    profilePic: string;
  } | string;
  name: string;
  category?: 'connect' | 'community';
  type: 'public' | 'followers' | 'private';
  profileImage: string;
  bannerImage: string;
  bio: string;
  features: {
    website: boolean;
    groupChat: boolean;
    subscription: boolean;
  };
  websiteContent: ContentBlock[];
  subscriptionContent: ContentBlock[];
  websiteBackground?: string;
  websiteTextColor?: string;
  subscriptionBackground?: string;
  subscriptionTextColor?: string;
  subscriptionPrice: number | null;
  subscriptionCurrency: string;
  subscriptionApproval?: SubscriptionApproval;
  chatRoomId: string | null;
  followerCount: number;
  viewCount: number;
  isAdminPage: boolean;
  isDefault: boolean;
  buyItems: BuyItem[];
  status: string;
  isFollowing?: boolean;
  /** Audience lock: private/followers page without active follow */
  isPrivateLocked?: boolean;
  /** Viewer has a pending join request on a private page */
  followRequestPending?: boolean;
  // True for pages created by the current viewer. Set server-side by
  // /connect-pages so the client can hide the Follow button without an
  // extra getMyPages round-trip.
  isOwn?: boolean;
  creatorPayoutInfo?: {
    country: string;
    isInternational: boolean;
    bankAccountNumber?: string;
    bankIfsc?: string;
    bankAccountName?: string;
    upiId?: string;
    wiseEmail?: string;
    wiseCurrency?: string;
    payoutMethod?: 'wise_email' | 'international_bank';
    bankName?: string;
    bankCountry?: string;
    swiftCode?: string;
    iban?: string;
    routingNumber?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export interface PaginationType {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ConnectPagesResponse {
  pages: ConnectPageType[];
  pagination: PaginationType;
}

export type ConnectGroupRole = 'owner' | 'admin' | 'member' | 'pending' | 'pending_admin';

export interface ConnectFollowerUser {
  _id: string;
  username: string;
  fullName: string;
  profilePic: string;
  role: ConnectGroupRole;
}

export interface ConnectFollowersResponse {
  followers: ConnectFollowerUser[];
  pagination: PaginationType;
  myGroupRole?: 'owner' | 'admin' | 'member' | 'pending_admin';
  chatRoomId?: string | null;
}

export interface FindUsersResponse {
  users: Array<{
    _id: string;
    username: string;
    fullName: string;
    profilePic: string;
    bio: string;
    language: string;
    isFollowing: boolean;
    followRequestSent?: boolean;
    profileVisibility?: 'public' | 'followers' | 'private';
  }>;
  pagination: PaginationType;
}

export interface GeoItem {
  code: string;
  name: string;
}

// ─────────────────────────────────────────────
// CRUD
// ─────────────────────────────────────────────

export const createConnectPage = async (data: {
  name: string;
  type: 'public' | 'followers' | 'private';
  /** Unified community surface — always send `community` from create UI. */
  category?: 'connect' | 'community';
  bio?: string;
  features: { website: boolean; groupChat: boolean; subscription: boolean };
  subscriptionPrice?: number;
  subscriptionCurrency?: string;
  country?: string;
  payoutInfo?: Record<string, unknown>;
  profileImage?: { uri: string; type?: string; name?: string } | null;
  bannerImage?: { uri: string; type?: string; name?: string } | null;
}): Promise<{ page: ConnectPageType }> => {
  try {
    const formData = new FormData();
    formData.append('name', data.name);
    formData.append('type', data.type);
    // Critical: without this the API defaults to `connect` and Events/CommunityHub never mounts.
    formData.append('category', data.category === 'connect' ? 'connect' : 'community');
    if (data.bio) formData.append('bio', data.bio);
    formData.append('features', JSON.stringify(data.features));
    if (data.subscriptionPrice) formData.append('subscriptionPrice', String(data.subscriptionPrice));
    if (data.subscriptionCurrency) formData.append('subscriptionCurrency', data.subscriptionCurrency);
    if (data.country) formData.append('country', data.country);
    if (data.payoutInfo) formData.append('payoutInfo', JSON.stringify(data.payoutInfo));

    if (data.profileImage) {
      formData.append('profileImage', {
        uri: data.profileImage.uri,
        type: data.profileImage.type || 'image/jpeg',
        name: data.profileImage.name || `connect_${Date.now()}.jpg`,
      } as any);
    }

    if (data.bannerImage) {
      formData.append('bannerImage', {
        uri: data.bannerImage.uri,
        type: data.bannerImage.type || 'image/jpeg',
        name: data.bannerImage.name || `banner_${Date.now()}.jpg`,
      } as any);
    }

    const response = await api.post('/api/v1/connect/create', formData, {
      timeout: 120000, // 2 minutes timeout for page creation (banner image upload)
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const MAX_COMMUNITIES_PER_USER = 3;

export const getMyPages = async (): Promise<{
  pages: ConnectPageType[];
  ownedCount?: number;
  maxCommunities?: number;
  canCreate?: boolean;
}> => {
  try {
    const response = await api.get('/api/v1/connect/my-pages');
    const data = response.data || {};
    const pages = data.pages || [];
    const ownedCount =
      typeof data.ownedCount === 'number' ? data.ownedCount : pages.length;
    const maxCommunities =
      typeof data.maxCommunities === 'number'
        ? data.maxCommunities
        : MAX_COMMUNITIES_PER_USER;
    return {
      pages,
      ownedCount,
      maxCommunities,
      canCreate:
        typeof data.canCreate === 'boolean'
          ? data.canCreate
          : ownedCount < maxCommunities,
    };
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const getPageDetail = async (pageId: string): Promise<{
  page: ConnectPageType;
  isOwner: boolean;
  isFollowing: boolean;
  isPrivateLocked?: boolean;
  followRequestPending?: boolean;
  isSubscribed?: boolean;
}> => {
  try {
    const response = await api.get(`/api/v1/connect/page/${pageId}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const updateConnectPage = async (
  pageId: string,
  data: Partial<ConnectPageType> & {
    profileImageFile?: { uri: string; type?: string; name?: string } | null;
    bannerImageFile?: { uri: string; type?: string; name?: string } | null;
  }
): Promise<{ page: ConnectPageType }> => {
  try {
    const { profileImageFile, bannerImageFile, ...jsonFields } = data;
    if (profileImageFile || bannerImageFile) {
      const formData = new FormData();
      Object.entries(jsonFields).forEach(([key, value]) => {
        if (value === undefined || value === null) return;
        if (typeof value === 'object') {
          formData.append(key, JSON.stringify(value));
        } else {
          formData.append(key, String(value));
        }
      });
      if (profileImageFile) {
        formData.append('profileImage', {
          uri: profileImageFile.uri,
          type: profileImageFile.type || 'image/jpeg',
          name: profileImageFile.name || `connect_${Date.now()}.jpg`,
        } as any);
      }
      if (bannerImageFile) {
        formData.append('bannerImage', {
          uri: bannerImageFile.uri,
          type: bannerImageFile.type || 'image/jpeg',
          name: bannerImageFile.name || `banner_${Date.now()}.jpg`,
        } as any);
      }
      const response = await api.put(`/api/v1/connect/page/${pageId}`, formData, {
        timeout: 120000,
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return response.data;
    }
    const response = await api.put(`/api/v1/connect/page/${pageId}`, jsonFields);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const deleteConnectPage = async (pageId: string): Promise<void> => {
  try {
    await api.delete(`/api/v1/connect/page/${pageId}`);
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// ─────────────────────────────────────────────
// Discovery
// ─────────────────────────────────────────────

export const getCommunities = async (page = 1, limit = 20): Promise<ConnectPagesResponse> => {
  try {
    const response = await api.get(`/api/v1/connect/communities?page=${page}&limit=${limit}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// User-created (non-admin) Connect pages — drives the Connect tab. Backend
// places followed entries first per fetched page so pagination stays stable.
export const getConnectPages = async (page = 1, limit = 20): Promise<ConnectPagesResponse> => {
  try {
    const response = await api.get(`/api/v1/connect/connect-pages?page=${page}&limit=${limit}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const searchByName = async (query: string, page = 1, limit = 20): Promise<ConnectPagesResponse> => {
  try {
    const response = await api.get(`/api/v1/connect/search-by-name?q=${encodeURIComponent(query)}&page=${page}&limit=${limit}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const findUsers = async (params: {
  target_country?: string;
  current_country?: string;
  lang: string;
  travel_style?: string;
  user_location?: string;
  state?: string;
  city?: string;
  /** When set, results are limited to members of this community/page. */
  pageId?: string;
  page?: number;
  limit?: number;
}): Promise<FindUsersResponse> => {
  try {
    const query = new URLSearchParams();
    if (params.target_country) query.append('target_country', params.target_country);
    if (params.current_country) query.append('current_country', params.current_country);
    if (params.travel_style) query.append('travel_style', params.travel_style);
    if (params.user_location) query.append('user_location', params.user_location);
    if (params.state) query.append('state', params.state);
    if (params.city) query.append('city', params.city);
    if (params.pageId) query.append('pageId', params.pageId);
    query.append('lang', params.lang);
    query.append('page', String(params.page || 1));
    query.append('limit', String(params.limit || 20));
    const response = await api.get(`/api/v1/connect/find-users?${query.toString()}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// ─────────────────────────────────────────────
// Follow System (ConnectFollow)
// ─────────────────────────────────────────────

/** Resolve page owner user id whether userId is populated or a raw id. */
export const getConnectPageOwnerId = (page: {
  userId?: string | { _id?: string } | null;
  isOwn?: boolean;
}): string => {
  const raw = page?.userId;
  if (!raw) return '';
  if (typeof raw === 'string') return raw;
  return String(raw._id || '');
};

export const isConnectPageOwnedByViewer = (
  page: { userId?: string | { _id?: string } | null; isOwn?: boolean },
  viewerUserId?: string | null
): boolean => {
  if (page?.isOwn) return true;
  if (!viewerUserId) return false;
  const ownerId = getConnectPageOwnerId(page);
  return !!(ownerId && ownerId === String(viewerUserId));
};

export const followConnectPage = async (connectPageId: string): Promise<{
  status?: 'active' | 'pending' | 'owner';
  followRequestPending?: boolean;
  isFollowing?: boolean;
  isOwn?: boolean;
}> => {
  try {
    const response = await api.post('/api/v1/connect/follow', { connectPageId });
    // Prefer unwrapped `data` when present (sendSuccess envelope).
    const payload = response.data?.data ?? response.data ?? {};
    return payload;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage || 'Could not follow this page');
  }
};

export const unfollowConnectPage = async (connectPageId: string): Promise<void> => {
  try {
    await api.post('/api/v1/connect/unfollow', { connectPageId });
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const acceptConnectFollowRequest = async (
  connectPageId: string,
  followerId: string,
): Promise<void> => {
  try {
    await api.post('/api/v1/connect/follow/accept', { connectPageId, followerId });
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const rejectConnectFollowRequest = async (
  connectPageId: string,
  followerId: string,
): Promise<void> => {
  try {
    await api.post('/api/v1/connect/follow/reject', { connectPageId, followerId });
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const archiveConnectPage = async (connectPageId: string): Promise<void> => {
  try {
    await api.post('/api/v1/connect/archive', { connectPageId });
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const unarchiveConnectPage = async (connectPageId: string): Promise<void> => {
  try {
    await api.post('/api/v1/connect/unarchive', { connectPageId });
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const getFollowing = async (page = 1, limit = 20): Promise<ConnectPagesResponse> => {
  try {
    const response = await api.get(`/api/v1/connect/following?page=${page}&limit=${limit}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const getArchived = async (page = 1, limit = 20): Promise<ConnectPagesResponse> => {
  try {
    const response = await api.get(`/api/v1/connect/archived?page=${page}&limit=${limit}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const getPageFollowers = async (pageId: string, page = 1, limit = 20): Promise<ConnectFollowersResponse> => {
  try {
    const response = await api.get(`/api/v1/connect/page/${pageId}/followers?page=${page}&limit=${limit}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// ─────────────────────────────────────────────
// Content (Website & Subscription)
// ─────────────────────────────────────────────

export const uploadContentImage = async (pageId: string, imageUri: string): Promise<{ storageKey: string; signedUrl: string }> => {
  try {
    const formData = new FormData();
    formData.append('image', {
      uri: imageUri,
      type: 'image/jpeg',
      name: `content_${Date.now()}.jpg`,
    } as any);

    const response = await api.post(`/api/v1/connect/page/${pageId}/content-image`, formData, {
      timeout: 120000, // 2 minutes timeout for content image upload
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    const payload = response.data?.data || response.data || {};
    return {
      storageKey: payload.storageKey || '',
      signedUrl: payload.signedUrl || '',
    };
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const updateWebsiteContent = async (
  pageId: string,
  content: ContentBlock[],
  options?: { background?: string; textColor?: string }
): Promise<{ websiteContent: ContentBlock[]; websiteBackground?: string; websiteTextColor?: string }> => {
  try {
    const body: Record<string, unknown> = { content };
    if (options?.background !== undefined) body.background = options.background;
    if (options?.textColor !== undefined) body.textColor = options.textColor;
    const response = await api.put(`/api/v1/connect/page/${pageId}/website`, body);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const getWebsiteContent = async (
  pageId: string
): Promise<{ websiteContent: ContentBlock[]; websiteBackground?: string; websiteTextColor?: string }> => {
  try {
    const response = await api.get(`/api/v1/connect/page/${pageId}/website`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const updateSubscriptionContent = async (
  pageId: string,
  content: ContentBlock[],
  options?: { background?: string; textColor?: string }
): Promise<{ subscriptionContent: ContentBlock[]; subscriptionBackground?: string; subscriptionTextColor?: string }> => {
  try {
    const body: Record<string, unknown> = { content };
    if (options?.background !== undefined) body.background = options.background;
    if (options?.textColor !== undefined) body.textColor = options.textColor;
    const response = await api.put(`/api/v1/connect/page/${pageId}/subscription`, body);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const getSubscriptionContent = async (
  pageId: string
): Promise<{ subscriptionContent: ContentBlock[]; subscriptionBackground?: string; subscriptionTextColor?: string }> => {
  try {
    const response = await api.get(`/api/v1/connect/page/${pageId}/subscription`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// ─────────────────────────────────────────────
// Views
// ─────────────────────────────────────────────

export const recordPageView = async (pageId: string): Promise<void> => {
  try {
    await api.post(`/api/v1/connect/page/${pageId}/view`);
  } catch (error: any) {
    // View recording is non-critical, don't throw
    logger.warn('Failed to record page view:', error);
  }
};

// ─────────────────────────────────────────────
// Analytics
// ─────────────────────────────────────────────

export interface AnalyticsGrowthPoint {
  date: string;
  count: number;
}

export interface PageAnalyticsResponse {
  totalFollowers: number;
  totalViews: number;
  followerGrowth: AnalyticsGrowthPoint[];
  viewGrowth: AnalyticsGrowthPoint[];
}

export const getPageAnalytics = async (pageId: string): Promise<PageAnalyticsResponse> => {
  try {
    const response = await api.get(`/api/v1/connect/page/${pageId}/analytics`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// ─────────────────────────────────────────────
// Subscriptions (Payment)
// ─────────────────────────────────────────────

export interface CurrencyConfig {
  code: string;
  symbol: string;
  name: string;
  minPrice: number;
  maxPrice: number;
  decimals: number;
}

export interface CurrencyConfigResponse {
  currencies: Record<string, CurrencyConfig>;
  countryToCurrency: Record<string, string>;
  supportedCurrencies: string[];
}

export interface SubscriptionResponse {
  subscriptionId: string;
  cashfreeSubscriptionId: string;
  paymentSessionId: string;
  subscriptionSessionId?: string;
  amount: number;
  currency: string;
  /** Matches backend CASHFREE_ENV — use for CFSubscriptionSession, not __DEV__. */
  cashfreeEnvironment?: 'sandbox' | 'production';
}

export interface SubscriptionStatus {
  isSubscribed: boolean;
  subscription: {
    _id: string;
    status: string;
    amount: number;
    activatedAt: string | null;
    currentPeriodEnd: string | null;
  } | null;
}

export const createSubscription = async (connectPageId: string): Promise<SubscriptionResponse> => {
  try {
    const response = await api.post('/api/v1/connect/subscribe', { connectPageId });
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const getSubscriptionStatus = async (connectPageId: string): Promise<SubscriptionStatus> => {
  try {
    const response = await api.get(`/api/v1/connect/subscription/status/${connectPageId}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const cancelSubscription = async (subscriptionId: string): Promise<void> => {
  try {
    await api.post('/api/v1/connect/subscription/cancel', { subscriptionId });
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const getMySubscriptions = async (): Promise<{ subscriptions: any[] }> => {
  try {
    const response = await api.get('/api/v1/connect/my-subscriptions');
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const getPageSubscribers = async (pageId: string, status?: string): Promise<{
  subscribers: any[];
  totalActiveSubscribers: number;
  monthlyRevenue: number;
  stats?: { total: number; active: number; initialized: number; cancelled: number; expired: number };
}> => {
  try {
    const params: any = {};
    if (status && status !== 'all') params.status = status;
    const response = await api.get(`/api/v1/connect/page/${pageId}/subscribers`, { params });
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// ─────────────────────────────────────────────
// Payout Preview
// ─────────────────────────────────────────────

export interface PayoutPreview {
  grossAmount: number;
  gatewayFee: number;
  gatewayFeePercent: number;
  fxCharge: number;
  netAfterGateway: number;
  commissionPercent: number;
  commissionAmount: number;
  gstPercent: number;
  gstAmount: number;
  taatoKeeps: number;
  wiseFee: number;
  wiseFeePercent: number;
  creatorPayout: number;
  currency: string;
  currencySymbol: string;
  isInternational: boolean;
  feeStructure: {
    gatewayFeePercent: number;
    fxChargePercent: number;
    commissionPercent: number;
    gstPercent: number;
    wiseFeePercent: number;
  };
  note: string;
}

export const getPayoutPreview = async (connectPageId: string): Promise<{ preview: PayoutPreview | null }> => {
  try {
    const response = await api.get(`/api/v1/connect/subscription/payout-preview/${connectPageId}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// ─────────────────────────────────────────────
// My Payouts (creator-facing payout history)
// ─────────────────────────────────────────────

export type PayoutStatus = 'calculated' | 'pending' | 'processing' | 'completed' | 'failed';

export interface MyPayout {
  _id: string;
  periodMonth: number;
  periodYear: number;
  pageId: string;
  pageName: string;
  pageCategory: string;
  currency: string;
  isInternational: boolean;
  // Full breakdown
  grossAmount: number;
  gatewayFee: number;
  gatewayFeePercent: number;
  fxCharge: number;
  netAfterGateway: number;
  commissionPercent: number;
  commissionAmount: number;
  gstPercent: number;
  gstAmount: number;
  wiseFee: number;
  wiseFeePercent: number;
  creatorPayout: number;
  subscriberCount: number;
  // State
  status: PayoutStatus;
  payoutMethod: 'cashfree_bank' | 'cashfree_upi' | 'wise' | 'wise_bank';
  payoutReference: string;
  processedAt: string | null;
  failureReason: string;
  createdAt: string;
}

export interface MyPayoutsResponse {
  payouts: MyPayout[];
  summary: {
    totalEarned: number;
    totalPending: number;
    payoutCount: number;
  };
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const getMyPayouts = async (
  { page = 1, limit = 20, status }: { page?: number; limit?: number; status?: PayoutStatus } = {}
): Promise<MyPayoutsResponse> => {
  try {
    const params: Record<string, any> = { page, limit };
    if (status) params.status = status;
    const response = await api.get('/api/v1/connect/my-payouts', { params });
    return response.data?.data || response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// ─────────────────────────────────────────────
// Currency Config
// ─────────────────────────────────────────────

export const fetchCurrencyConfig = async (): Promise<CurrencyConfigResponse> => {
  try {
    const response = await api.get('/api/v1/connect/currency-config');
    return response.data?.data || response.data;
  } catch (error: any) {
    logger.warn('Failed to fetch currency config, using fallback');
    // Fallback with basic INR/USD
    return {
      currencies: {
        INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', minPrice: 100, maxPrice: 10000, decimals: 2 },
        USD: { code: 'USD', symbol: '$', name: 'US Dollar', minPrice: 1, maxPrice: 200, decimals: 2 },
        EUR: { code: 'EUR', symbol: '€', name: 'Euro', minPrice: 1, maxPrice: 200, decimals: 2 },
        GBP: { code: 'GBP', symbol: '£', name: 'British Pound', minPrice: 1, maxPrice: 200, decimals: 2 },
      },
      countryToCurrency: { IN: 'INR', US: 'USD', GB: 'GBP', DE: 'EUR' },
      supportedCurrencies: ['INR', 'USD', 'EUR', 'GBP'],
    };
  }
};

/**
 * Get currency symbol for a currency code
 */
export const getCurrencySymbol = (code: string): string => {
  const symbols: Record<string, string> = {
    INR: '₹', USD: '$', EUR: '€', GBP: '£',
    AUD: 'A$', CAD: 'C$', SGD: 'S$', AED: 'د.إ',
    JPY: '¥', KRW: '₩', THB: '฿',
  };
  return symbols[code] || code;
};

/** Safe money display — never renders NaN, null, or undefined in UI. */
export const formatConnectMoney = (
  amount: number | null | undefined,
  currency = 'INR',
): string => {
  const sym = getCurrencySymbol(currency || 'INR');
  const n = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  return `${sym}${n.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

// ─────────────────────────────────────────────
// Geo
// ─────────────────────────────────────────────

export const getCountries = async (): Promise<{ countries: GeoItem[] }> => {
  try {
    const response = await api.get('/api/v1/geo/countries');
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const getLanguages = async (): Promise<{ languages: GeoItem[] }> => {
  try {
    const response = await api.get('/api/v1/geo/languages');
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};


export interface BuyOrderResponse {
  orderId: string;
  cashfreeOrderId: string;
  paymentSessionId: string;
  amount: number;
  currency: string;
  cashfreeEnvironment: 'sandbox' | 'production';
  itemName: string;
}

export const createBuyOrder = async (
  pageId: string,
  body: {
    itemId: string;
    buyerName: string;
    buyerPhone: string;
    deliveryAddress: string;
  }
): Promise<BuyOrderResponse> => {
  try {
    const response = await api.post(`/api/v1/connect/page/${pageId}/buy-order`, body);
    return response.data.data || response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

export const verifyBuyOrder = async (
  pageId: string,
  body: {
    orderId?: string;
    cashfreeOrderId?: string;
    cashfreePaymentId?: string;
  }
): Promise<any> => {
  try {
    const response = await api.post(`/api/v1/connect/page/${pageId}/buy-verify`, body);
    return response.data.data || response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};
