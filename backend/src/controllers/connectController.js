const mongoose = require('mongoose');
const ConnectPage = require('../models/ConnectPage');
const ConnectFollow = require('../models/ConnectFollow');
const ConnectPageView = require('../models/ConnectPageView');
const Chat = require('../models/Chat');
const User = require('../models/User');
const Follow = require('../models/Follow');
const Subscription = require('../models/Subscription');
const Order = require('../models/Order');
const cashfreeService = require('../services/cashfreeService');
const { sendError, sendSuccess } = require('../utils/errorCodes');
const logger = require('../utils/logger');
const { uploadObject, buildMediaKey } = require('../services/storage');
const { generateSignedUrl, isSignedUrl, extractStorageKeyFromUrl } = require('../services/mediaService');
const { escapeRegex } = require('../utils/regexEscape');
const Notification = require('../models/Notification');
const { notifyUsersOnce } = require('../utils/notifyOnce');
const { ownerAdminEntry } = require('../utils/connectGroupAdmins');
const { canManageCommunity } = require('../utils/communityRoles');
const {
  settleTeamPendingCommunityApproval,
} = require('../utils/communityTeamCommunityGate');

/** Audience-restricted Connect page types (profile-like privacy). */
const isAudienceRestrictedType = (type) => type === 'private' || type === 'followers';

/**
 * Redact Connect page fields for viewers who are not owner / active follower.
 * Card fields (name, bio, images, counts, feature flags) remain for lock UI.
 * Never leak content bodies, chatRoomId, buyItems, or payout secrets.
 */
const sanitizeConnectPageForViewer = (page, { isOwner = false, isFollowing = false } = {}) => {
  if (!page) return page;
  const locked = isAudienceRestrictedType(page.type) && !isOwner && !isFollowing;
  if (!isOwner) {
    page.creatorPayoutInfo = undefined;
  }
  if (locked) {
    page.websiteContent = [];
    page.subscriptionContent = [];
    page.chatRoomId = null;
    page.buyItems = [];
    page.isPrivateLocked = true;
  } else if (page.isPrivateLocked === undefined) {
    page.isPrivateLocked = false;
  }
  return page;
};

/** True when viewer may access gated Connect content / group chat. */
const canAccessConnectAudience = async (page, userId) => {
  if (!page) return false;
  const ownerId = page.userId?._id || page.userId;
  if (userId && ownerId && ownerId.toString() === userId.toString()) return true;
  if (!isAudienceRestrictedType(page.type)) return true;
  if (!userId) return false;
  const follow = await ConnectFollow.findOne({
    followerId: userId,
    connectPageId: page._id,
    status: 'active',
  }).select('_id').lean();
  return !!follow;
};

/**
 * Subscription content gate — true when the viewer is allowed to see paid
 * content on this page. Owners always pass; everyone else must have an
 * active Subscription row. The check lives here so every read path that
 * surfaces `subscriptionContent` (page detail, dedicated content endpoint,
 * future endpoints) can apply the same rule.
 *
 * Returns false for unauthenticated callers — never throws.
 */
// Normalize a user-entered URL: prepend `https://` when no scheme is
// present so "taatom.com" works on mobile (Linking.openURL needs a scheme)
// and on web (<a href="taatom.com"> would otherwise resolve relative to
// the current origin).
const normalizeButtonUrl = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed; // already has a scheme
  return `https://${trimmed}`;
};

// Clamp 12-grid column width to [1, 12]. Anything missing defaults to
// full-width (12) so legacy blocks keep their old single-column-per-row
// layout after this field is added.
const normalizeCol = (raw) => {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 12;
  return Math.max(1, Math.min(12, Math.round(n)));
};

// Validate a hex / CSS-named color. Returns '' for anything we don't
// recognize so the renderer falls back to page-level / theme defaults
// rather than rendering with arbitrary user-supplied strings.
const ALLOWED_NAMED_COLORS = new Set([
  'transparent', 'white', 'black', 'red', 'green', 'blue', 'yellow',
  'orange', 'purple', 'pink', 'gray', 'grey', 'brown', 'cyan', 'magenta'
]);
const normalizeColor = (raw) => {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) return trimmed;
  if (/^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:,\s*(?:\d*\.?\d+))?\s*\)$/i.test(trimmed)) return trimmed;
  if (ALLOWED_NAMED_COLORS.has(trimmed.toLowerCase())) return trimmed.toLowerCase();
  return '';
};

// Shared sanitizer for websiteContent / subscriptionContent. Drops empty
// blocks (except buttons with only a URL and dividers), strips _id to avoid
// Mongoose subdocument conflicts, restores storage keys from signed URLs
// on image blocks, normalizes button URLs, clamps grid column width, and
// validates color overrides.
const sanitizeContentBlocks = (content) =>
  content
    .filter(block => {
      if (!block || !block.type) return false;
      if (block.type === 'button') {
        return (block.content && block.content.trim() !== '') || (block.url && block.url.trim() !== '');
      }
      if (block.type === 'divider') return true;
      return block.content && block.content.trim() !== '';
    })
    .map((block, idx) => {
      let blockContent = block.content;
      if (block.type === 'image' && blockContent && isSignedUrl(blockContent)) {
        const storageKey = extractStorageKeyFromUrl(blockContent);
        if (storageKey) blockContent = storageKey;
      }
      const clean = {
        type: block.type,
        content: blockContent || '',
        order: idx,
        col: normalizeCol(block.col),
        backgroundColor: normalizeColor(block.backgroundColor),
        color: normalizeColor(block.color),
        bold: !!block.bold,
        align: ['left', 'center', 'right'].includes(block.align) ? block.align : '',
        fontSize: ['small', 'normal', 'large'].includes(block.fontSize) ? block.fontSize : '',
        stacked: !!block.stacked,
      };
      if (block.type === 'button') clean.url = normalizeButtonUrl(block.url);
      else if (block.url) clean.url = block.url;
      if (block.embedType) clean.embedType = block.embedType;
      return clean;
    });

const userCanReadSubscriptionContent = async (currentUserId, pageOwnerId, pageId) => {
  if (!currentUserId) return false;
  if (pageOwnerId && currentUserId.toString() === pageOwnerId.toString()) return true;
  try {
    const sub = await Subscription.exists({
      userId: currentUserId,
      connectPageId: pageId,
      status: 'active',
    });
    return !!sub;
  } catch (err) {
    logger.warn('userCanReadSubscriptionContent check failed:', err.message);
    return false;
  }
};

// Helper: resolve storage keys to signed URLs for page images
const resolvePageImages = async (page) => {
  if (page.profileImage && !page.profileImage.startsWith('http')) {
    try {
      const url = await generateSignedUrl(page.profileImage, 'PROFILE');
      if (url) page.profileImage = url;
      else page.profileImage = '';
    } catch {
      page.profileImage = '';
    }
  }
  if (page.bannerImage && !page.bannerImage.startsWith('http')) {
    try {
      const url = await generateSignedUrl(page.bannerImage, 'PROFILE');
      if (url) page.bannerImage = url;
      else page.bannerImage = '';
    } catch {
      page.bannerImage = '';
    }
  }
  if (page.buyItems && Array.isArray(page.buyItems)) {
    for (const item of page.buyItems) {
      if (item.imageUrl && !item.imageUrl.startsWith('http')) {
        try {
          const url = await generateSignedUrl(item.imageUrl, 'DEFAULT');
          if (url) item.imageUrl = url;
        } catch (e) {
          logger.warn(`Failed to resolve signed URL for buy item image: ${item.imageUrl}`, e.message);
        }
      }
    }
  }
  return page;
};

// ─────────────────────────────────────────────
// CRUD — Connect Pages
// ─────────────────────────────────────────────

const { evaluateCommunityCreateQuota } = require('../utils/communityLimits');

/**
 * Create a new community (Connect page)
 * POST /api/v1/connect/create
 */
const createPage = async (req, res) => {
  try {
    const userId = req.user._id;
    const { name, type, category, bio, features, subscriptionPrice, subscriptionCurrency, country, payoutInfo } = req.body;
    const { getCurrencyFromCountry, validatePrice } = require('../utils/currencyConfig');

    // Merged Community surface: users may host up to 3 non-archived communities.
    // Host delete or SuperAdmin delete (archived) frees a slot so + can be used again.
    const ownedActiveCount = await ConnectPage.countDocuments({
      userId,
      status: { $ne: 'archived' },
    });
    const createQuota = evaluateCommunityCreateQuota(ownedActiveCount);
    if (!createQuota.canCreate) {
      return sendError(res, 'BUSINESS_LIMIT_EXCEEDED', createQuota.blockedMessage);
    }

    // Product is a unified community surface. Missing/legacy values must not
    // silently become `connect` — that hid Events/CommunityHub for app creates
    // that omitted `category` from FormData.
    const targetCategory =
      category === 'connect' ? 'connect' : 'community';

    if (!name || name.trim().length < 3 || name.trim().length > 50) {
      return sendError(res, 'VALIDATION_FAILED', 'Community name must be 3-50 characters');
    }

    if (bio && String(bio).trim().length > 300) {
      return sendError(res, 'VALIDATION_FAILED', 'Bio cannot exceed 300 characters');
    }

    // Parse features (may come as JSON string from FormData)
    let parsedFeatures = features;
    if (typeof features === 'string') {
      try { parsedFeatures = JSON.parse(features); } catch { parsedFeatures = {}; }
    }

    let profileImageStorageKey = '';
    let bannerImageStorageKey = '';

    // Handle profile image upload
    const profileFile = req.files?.profileImage?.[0];
    if (profileFile) {
      try {
        const extension = profileFile.originalname?.split('.').pop() || 'jpg';
        profileImageStorageKey = buildMediaKey({
          type: 'connect',
          userId: userId.toString(),
          filename: profileFile.originalname || 'profile.jpg',
          extension
        });
        await uploadObject(profileFile.buffer, profileImageStorageKey, profileFile.mimetype);
      } catch (uploadError) {
        logger.error('Connect page profile image upload error:', uploadError);
      }
    }

    // Handle banner image upload
    const bannerFile = req.files?.bannerImage?.[0];
    if (bannerFile) {
      try {
        const extension = bannerFile.originalname?.split('.').pop() || 'jpg';
        bannerImageStorageKey = buildMediaKey({
          type: 'connect',
          userId: userId.toString(),
          filename: bannerFile.originalname || 'banner.jpg',
          extension
        });
        await uploadObject(bannerFile.buffer, bannerImageStorageKey, bannerFile.mimetype);
      } catch (uploadError) {
        logger.error('Connect page banner image upload error:', uploadError);
      }
    }

    const pageData = {
      userId,
      name: name.trim(),
      category: targetCategory,
      type: type || 'public',
      bio: bio ? bio.trim() : '',
      profileImage: profileImageStorageKey,
      bannerImage: bannerImageStorageKey,
      features: {
        website: parsedFeatures?.website === true || parsedFeatures?.website === 'true' || false,
        groupChat: parsedFeatures?.groupChat === true || parsedFeatures?.groupChat === 'true' || false,
        subscription: parsedFeatures?.subscription === true || parsedFeatures?.subscription === 'true' || false
      }
    };

    // Determine currency from country or explicit selection
    const resolvedCurrency = subscriptionCurrency || getCurrencyFromCountry(country || 'IN');
    pageData.subscriptionCurrency = resolvedCurrency;

    // Set creator payout info from country + bank details
    if (country) {
      const { isInternational } = require('../utils/currencyConfig');
      pageData.creatorPayoutInfo = {
        country: country.toUpperCase(),
        isInternational: isInternational(country),
      };
    }

    // Merge payout/bank details if provided
    if (payoutInfo) {
      let parsedPayout = payoutInfo;
      if (typeof payoutInfo === 'string') {
        try { parsedPayout = JSON.parse(payoutInfo); } catch { parsedPayout = {}; }
      }
      if (!pageData.creatorPayoutInfo) pageData.creatorPayoutInfo = {};
      if (parsedPayout.bankAccountName) pageData.creatorPayoutInfo.bankAccountName = parsedPayout.bankAccountName;
      if (parsedPayout.bankAccountNumber) pageData.creatorPayoutInfo.bankAccountNumber = parsedPayout.bankAccountNumber;
      if (parsedPayout.bankIfsc) pageData.creatorPayoutInfo.bankIfsc = parsedPayout.bankIfsc;
      if (parsedPayout.upiId) pageData.creatorPayoutInfo.upiId = parsedPayout.upiId;
      if (parsedPayout.wiseEmail) pageData.creatorPayoutInfo.wiseEmail = parsedPayout.wiseEmail;
      if (parsedPayout.payoutMethod) pageData.creatorPayoutInfo.payoutMethod = parsedPayout.payoutMethod;
      if (parsedPayout.bankName) pageData.creatorPayoutInfo.bankName = parsedPayout.bankName;
      if (parsedPayout.bankCountry) pageData.creatorPayoutInfo.bankCountry = parsedPayout.bankCountry;
      if (parsedPayout.swiftCode) pageData.creatorPayoutInfo.swiftCode = parsedPayout.swiftCode;
      if (parsedPayout.iban) pageData.creatorPayoutInfo.iban = parsedPayout.iban;
      if (parsedPayout.routingNumber) pageData.creatorPayoutInfo.routingNumber = parsedPayout.routingNumber;
    }

    // Set subscription price if provided — democratized: approved instantly
    if (pageData.features.subscription && subscriptionPrice) {
      const price = parseFloat(subscriptionPrice);
      const priceValidation = validatePrice(price, resolvedCurrency);
      if (priceValidation.valid) {
        pageData.subscriptionPrice = price;
        pageData.subscriptionApproval = {
          status: 'approved',
          requestedPrice: price,
          approvedAt: new Date(),
        };
      }
    }

    const page = new ConnectPage(pageData);

    // If groupChat is enabled, create a Chat room
    if (pageData.features.groupChat) {
      // Save page first to get _id for the chat reference
      await page.save();
      const chatRoom = new Chat({
        participants: [userId],
        type: 'connect_page',
        connectPageId: page._id,
        messages: [],
        status: 'open',
        admins: [ownerAdminEntry(userId)],
      });
      await chatRoom.save();
      page.chatRoomId = chatRoom._id;
    }

    await page.save();

    const afterCreate = evaluateCommunityCreateQuota(ownedActiveCount + 1);
    return sendSuccess(res, 201, 'Community created successfully', {
      page,
      ownedCount: afterCreate.ownedCount,
      maxCommunities: afterCreate.maxCommunities,
      canCreate: afterCreate.canCreate,
    });
  } catch (error) {
    logger.error('Error creating connect page:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to create community');
  }
};

/**
 * Get all communities created by current user (excludes archived/deleted)
 * GET /api/v1/connect/my-pages
 */
const getMyPages = async (req, res) => {
  try {
    const userId = req.user._id;
    const pages = await ConnectPage.find({ userId, status: { $ne: 'archived' } })
      .sort({ createdAt: -1 })
      .lean();

    // Resolve signed URLs for profile images
    for (const p of pages) {
      await resolvePageImages(p);
    }

    const quota = evaluateCommunityCreateQuota(pages.length);
    return sendSuccess(res, 200, 'My pages fetched', {
      pages,
      ownedCount: quota.ownedCount,
      maxCommunities: quota.maxCommunities,
      canCreate: quota.canCreate,
    });
  } catch (error) {
    logger.error('Error fetching my pages:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch pages');
  }
};

const maskSubscriptionContent = (content) => {
  if (!content || !Array.isArray(content)) return [];
  return content.map(block => {
    const masked = { ...block };
    if (block.type === 'heading') {
      masked.content = 'Premium Section';
    } else if (block.type === 'text') {
      masked.content = 'This premium content is locked. Subscribe to unlock this section and access all premium services, links, and exclusive content.';
    } else if (block.type === 'image') {
      masked.content = 'https://images.unsplash.com/photo-1508739773434-c26b3d09e071?auto=format&fit=crop&q=80&w=600';
    } else if (block.type === 'video') {
      masked.content = '';
    } else if (block.type === 'button') {
      masked.content = 'Unlock Content';
      masked.url = '';
    } else if (block.type === 'embed') {
      masked.content = '';
    }
    return masked;
  });
};

/**
 * Get single page detail
 * GET /api/v1/connect/page/:pageId
 */
const getPageDetail = async (req, res) => {
  try {
    const { pageId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(pageId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid page ID');
    }

    const page = await ConnectPage.findById(pageId)
      .populate('userId', 'username fullName profilePic')
      .lean();

    if (!page || page.status === 'archived') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }

    // Self-heal any existing drift from the historical $inc/$max bug
    // (counts could go stale or even negative). Mutations now sync from
    // the active follow set on every state change, but pre-existing rows
    // still need this corrective read on first detail-view.
    const liveFollowerCount = await ConnectFollow.countDocuments({
      connectPageId: pageId,
      status: 'active'
    });
    if (page.followerCount !== liveFollowerCount) {
      page.followerCount = liveFollowerCount;
      ConnectPage.findByIdAndUpdate(pageId, { $set: { followerCount: liveFollowerCount } })
        .catch((e) => logger.warn('Failed to persist self-healed followerCount:', e));
    }

    // Self-heal legacy app creates that omitted FormData `category` and landed
    // as `connect`, which hid Events/CommunityHub in prod binaries.
    if (page.category === 'connect' && page.isAdminPage !== true) {
      page.category = 'community';
      ConnectPage.findByIdAndUpdate(pageId, { $set: { category: 'community' } }).catch((e) =>
        logger.warn('Failed to persist self-healed connect category:', e)
      );
    }

    // Check if current user is the owner
    const currentUserId = req.user?._id;
    const pageOwnerId = page.userId?._id || page.userId;
    const isOwner = currentUserId && pageOwnerId && pageOwnerId.toString() === currentUserId.toString();

    // Check if current user follows this page
    let isFollowing = false;
    if (currentUserId && !isOwner) {
      const follow = await ConnectFollow.findOne({
        followerId: currentUserId,
        connectPageId: pageId,
        status: 'active'
      });
      isFollowing = !!follow;
    }

    await resolvePageImages(page);

    // Resolve image storage keys in content blocks
    // Also handle corrupted data: expired signed URLs stored in DB
    for (const block of (page.websiteContent || [])) {
      if (block.type === 'image' && block.content) {
        if (!block.content.startsWith('http')) {
          try {
            const url = await generateSignedUrl(block.content, 'DEFAULT');
            if (url) block.content = url;
          } catch { /* keep original key */ }
        } else if (isSignedUrl(block.content)) {
          const storageKey = extractStorageKeyFromUrl(block.content);
          if (storageKey) {
            try {
              const url = await generateSignedUrl(storageKey, 'DEFAULT');
              if (url) block.content = url;
            } catch { /* keep existing URL */ }
          }
        }
      }
    }
    for (const block of (page.subscriptionContent || [])) {
      if (block.type === 'image' && block.content) {
        if (!block.content.startsWith('http')) {
          try {
            const url = await generateSignedUrl(block.content, 'DEFAULT');
            if (url) block.content = url;
          } catch { /* keep original key */ }
        } else if (isSignedUrl(block.content)) {
          const storageKey = extractStorageKeyFromUrl(block.content);
          if (storageKey) {
            try {
              const url = await generateSignedUrl(storageKey, 'DEFAULT');
              if (url) block.content = url;
            } catch { /* keep existing URL */ }
          }
        }
      }
    }
    // Compute localized display prices for the subscription, if priced.
    // INR stays the source of truth (Cashfree only charges INR); the rest are
    // approximate conversions for fan-facing UI. Failure here must NEVER block
    // returning the page — wrap it tightly.
    let subscriptionDisplayPrices = null;
    try {
      const inrPrice = page.subscriptionPrice || page.subscriptionApproval?.requestedPrice;
      if (inrPrice && inrPrice > 0) {
        const { buildDisplayPrices } = require('../services/fxRateService');
        subscriptionDisplayPrices = await buildDisplayPrices(inrPrice);
      }
    } catch (e) {
      logger.warn('[connect.getPageDetail] FX display prices failed (non-fatal):', e.message);
    }

    // Privacy gate: followers/private — only *active* follow unlocks. Pending
    // requests stay locked. Card fields remain for the lock UI.
    let followRequestPending = false;
    if (currentUserId && !isOwner && !isFollowing && isAudienceRestrictedType(page.type)) {
      const pending = await ConnectFollow.findOne({
        followerId: currentUserId,
        connectPageId: pageId,
        status: 'pending',
      }).select('_id').lean();
      followRequestPending = !!pending;
    }
    sanitizeConnectPageForViewer(page, { isOwner: !!isOwner, isFollowing });
    const isPrivateLocked = !!page.isPrivateLocked;
    page.followRequestPending = followRequestPending;

    // Paid content gate: subscriptionContent only for owner / active subscriber.
    // Skip when already audience-locked (content already cleared).
    const isSubscribed = isPrivateLocked
      ? false
      : await userCanReadSubscriptionContent(currentUserId, pageOwnerId, pageId);
    if (!isOwner && !isSubscribed && !isPrivateLocked) {
      page.subscriptionContent = maskSubscriptionContent(page.subscriptionContent);
    }

    return sendSuccess(res, 200, 'Page detail fetched', {
      page,
      isOwner,
      isFollowing,
      isSubscribed,
      isPrivateLocked,
      followRequestPending,
      subscriptionDisplayPrices: isPrivateLocked ? null : subscriptionDisplayPrices,
    });
  } catch (error) {
    logger.error('Error fetching page detail:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch page detail');
  }
};

/**
 * Update page info (owner only)
 * PUT /api/v1/connect/page/:pageId
 */
const updatePage = async (req, res) => {
  try {
    const { pageId } = req.params;
    const userId = req.user._id;

    const page = await ConnectPage.findById(pageId);
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }
    if (page.userId.toString() !== userId.toString()) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the owner can edit this page');
    }

    const allowedFields = ['name', 'type', 'category', 'bio', 'profileImage', 'features', 'creatorPayoutInfo'];
    const updates = {};
    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    if (updates.type !== undefined && !['public', 'followers', 'private'].includes(updates.type)) {
      return sendError(res, 'VALIDATION_FAILED', 'Visibility must be public, followers, or private');
    }

    // Handle currency update from country change
    if (req.body.subscriptionCurrency) {
      updates['subscriptionCurrency'] = req.body.subscriptionCurrency;
    } else if (req.body.country) {
      const { getCurrencyFromCountry } = require('../utils/currencyConfig');
      updates['subscriptionCurrency'] = getCurrencyFromCountry(req.body.country);
    }

    // Handle country in creatorPayoutInfo
    if (req.body.country) {
      const { isInternational } = require('../utils/currencyConfig');
      if (!updates['creatorPayoutInfo']) {
        updates['creatorPayoutInfo'] = page.creatorPayoutInfo?.toObject?.() || {};
      }
      updates['creatorPayoutInfo'].country = req.body.country.toUpperCase();
      updates['creatorPayoutInfo'].isInternational = isInternational(req.body.country);
    }

    // Merge payout/bank details if provided via payoutInfo field
    if (req.body.payoutInfo) {
      let parsedPayout = req.body.payoutInfo;
      if (typeof parsedPayout === 'string') {
        try { parsedPayout = JSON.parse(parsedPayout); } catch { parsedPayout = {}; }
      }
      if (!updates['creatorPayoutInfo']) {
        updates['creatorPayoutInfo'] = page.creatorPayoutInfo?.toObject?.() || {};
      }
      if (parsedPayout.bankAccountName !== undefined) updates['creatorPayoutInfo'].bankAccountName = parsedPayout.bankAccountName;
      if (parsedPayout.bankAccountNumber !== undefined) updates['creatorPayoutInfo'].bankAccountNumber = parsedPayout.bankAccountNumber;
      if (parsedPayout.bankIfsc !== undefined) updates['creatorPayoutInfo'].bankIfsc = parsedPayout.bankIfsc;
      if (parsedPayout.upiId !== undefined) updates['creatorPayoutInfo'].upiId = parsedPayout.upiId;
      if (parsedPayout.wiseEmail !== undefined) updates['creatorPayoutInfo'].wiseEmail = parsedPayout.wiseEmail;
      if (parsedPayout.payoutMethod !== undefined) updates['creatorPayoutInfo'].payoutMethod = parsedPayout.payoutMethod;
      if (parsedPayout.bankName !== undefined) updates['creatorPayoutInfo'].bankName = parsedPayout.bankName;
      if (parsedPayout.bankCountry !== undefined) updates['creatorPayoutInfo'].bankCountry = parsedPayout.bankCountry;
      if (parsedPayout.swiftCode !== undefined) updates['creatorPayoutInfo'].swiftCode = parsedPayout.swiftCode;
      if (parsedPayout.iban !== undefined) updates['creatorPayoutInfo'].iban = parsedPayout.iban;
      if (parsedPayout.routingNumber !== undefined) updates['creatorPayoutInfo'].routingNumber = parsedPayout.routingNumber;
    }

    // Handle subscription price change — democratized: approved instantly
    if (req.body.subscriptionPrice !== undefined) {
      const { validatePrice, getCurrencyConfig } = require('../utils/currencyConfig');
      const currency = updates['subscriptionCurrency'] || page.subscriptionCurrency || 'INR';
      const price = parseFloat(req.body.subscriptionPrice);
      const priceValidation = validatePrice(price, currency);
      if (priceValidation.valid) {
        updates['subscriptionPrice'] = price;
        updates['subscriptionApproval'] = {
          status: 'approved',
          requestedPrice: price,
          approvedAt: new Date(),
          rejectedAt: null,
          rejectionReason: '',
          reviewedBy: null
        };
      } else {
        const config = getCurrencyConfig(currency);
        return sendError(res, 'VALIDATION_FAILED', `Price must be between ${config.symbol}${config.minPrice} and ${config.symbol}${config.maxPrice}`);
      }
    }

    // If groupChat was just enabled and no chat room exists, create one
    if (updates.features?.groupChat && !page.chatRoomId) {
      const chatRoom = new Chat({
        participants: [userId],
        type: 'connect_page',
        connectPageId: pageId,
        messages: [],
        status: 'open',
        admins: [ownerAdminEntry(userId)],
      });
      await chatRoom.save();
      updates.chatRoomId = chatRoom._id;

      // Add existing followers to the chat
      const followers = await ConnectFollow.find({
        connectPageId: pageId,
        status: 'active'
      }).select('followerId');
      if (followers.length > 0) {
        const followerIds = followers.map(f => f.followerId);
        await Chat.findByIdAndUpdate(chatRoom._id, {
          $addToSet: { participants: { $each: followerIds } }
        });
      }
    }

    // Multipart profile / banner uploads (same fields as create)
    const profileFile = req.files?.profileImage?.[0];
    if (profileFile?.buffer) {
      try {
        const extension = profileFile.originalname?.split('.').pop() || 'jpg';
        const profileImageStorageKey = buildMediaKey({
          type: 'connect',
          userId: userId.toString(),
          filename: profileFile.originalname || 'profile.jpg',
          extension,
        });
        await uploadObject(profileFile.buffer, profileImageStorageKey, profileFile.mimetype);
        updates.profileImage = profileImageStorageKey;
      } catch (uploadError) {
        logger.error('Connect page profile image update error:', uploadError);
        return sendError(res, 'SERVER_ERROR', 'Failed to upload profile image');
      }
    }
    const bannerFile = req.files?.bannerImage?.[0];
    if (bannerFile?.buffer) {
      try {
        const extension = bannerFile.originalname?.split('.').pop() || 'jpg';
        const bannerImageStorageKey = buildMediaKey({
          type: 'connect',
          userId: userId.toString(),
          filename: bannerFile.originalname || 'banner.jpg',
          extension,
        });
        await uploadObject(bannerFile.buffer, bannerImageStorageKey, bannerFile.mimetype);
        updates.bannerImage = bannerImageStorageKey;
      } catch (uploadError) {
        logger.error('Connect page banner image update error:', uploadError);
        return sendError(res, 'SERVER_ERROR', 'Failed to upload banner image');
      }
    }

    const updatedPage = await ConnectPage.findByIdAndUpdate(pageId, updates, { new: true, runValidators: true });

    return sendSuccess(res, 200, 'Page updated successfully', { page: updatedPage });
  } catch (error) {
    logger.error('Error updating page:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to update page');
  }
};

/**
 * Soft delete a page (owner only)
 * DELETE /api/v1/connect/page/:pageId
 */
const deletePage = async (req, res) => {
  try {
    const { pageId } = req.params;
    const userId = req.user._id;

    const page = await ConnectPage.findById(pageId);
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }
    if (page.userId.toString() !== userId.toString()) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the owner can delete this page');
    }

    page.status = 'archived';
    await page.save();

    // Cancel open events so they leave the global Events feed (parity with admin delete).
    let openEvents = [];
    try {
      const {
        cancelOpenEventsForCommunity,
        removeChatsForDeletedCommunity,
      } = require('../utils/adminCommunityModeration');
      openEvents = await cancelOpenEventsForCommunity(page);
      // Remove all chats tied to this community so they don't linger in Chats
      await removeChatsForDeletedCommunity(page, openEvents);
    } catch (chatErr) {
      logger.warn('[deletePage] Failed to cancel events / purge community chats:', chatErr.message);
      if (page.chatRoomId) {
        try {
          await Chat.findByIdAndDelete(page.chatRoomId);
        } catch (_) {
          /* non-critical */
        }
      }
    }

    return sendSuccess(res, 200, 'Page deleted successfully', {
      eventsCancelled: openEvents.length,
    });
  } catch (error) {
    logger.error('Error deleting page:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to delete page');
  }
};

// ─────────────────────────────────────────────
// DISCOVERY
// ─────────────────────────────────────────────

/**
 * Shared discovery for Community hub — platform + user communities in one list.
 * Rank: own → following → recent. Used by GET /communities and /connect-pages.
 */
const fetchUnifiedCommunities = async (req, res, successMessage) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    // No isAdminPage split — Communities and Pages are the same Community surface.
    const matchStage = { status: 'active' };
    const currentUserId = req.user?._id;

    let pages;
    let total;
    if (currentUserId) {
      const followDocs = await ConnectFollow.find({
        followerId: currentUserId,
        status: { $in: ['active', 'pending'] },
      })
        .select('connectPageId status')
        .lean();
      const followedIdStrings = followDocs
        .filter((f) => f.status === 'active')
        .map((f) => f.connectPageId.toString());
      const pendingIdStrings = followDocs
        .filter((f) => f.status === 'pending')
        .map((f) => f.connectPageId.toString());
      const currentUserIdString = currentUserId.toString();

      const aggPipeline = [
        { $match: matchStage },
        {
          $addFields: {
            isOwn: { $eq: [{ $toString: '$userId' }, currentUserIdString] },
            isFollowing: { $in: [{ $toString: '$_id' }, followedIdStrings] },
            followRequestPending: { $in: [{ $toString: '$_id' }, pendingIdStrings] },
          }
        },
        { $sort: { isOwn: -1, isFollowing: -1, createdAt: -1, _id: -1 } },
        { $skip: skip },
        { $limit: limit }
      ];

      try {
        [pages, total] = await Promise.all([
          ConnectPage.aggregate(aggPipeline),
          ConnectPage.countDocuments(matchStage)
        ]);
        await ConnectPage.populate(pages, {
          path: 'userId',
          select: 'username fullName profilePic'
        });
      } catch (aggErr) {
        logger.warn('Communities aggregation failed, falling back to recency sort:', aggErr?.message || aggErr);
        [pages, total] = await Promise.all([
          ConnectPage.find(matchStage)
            .populate('userId', 'username fullName profilePic')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
          ConnectPage.countDocuments(matchStage)
        ]);
        const followedIdSet = new Set(followedIdStrings);
        const pendingIdSet = new Set(pendingIdStrings);
        pages.forEach((p) => {
          p.isFollowing = followedIdSet.has(p._id.toString());
          p.followRequestPending = pendingIdSet.has(p._id.toString());
          const ownerId = p.userId?._id?.toString?.() || (typeof p.userId === 'string' ? p.userId : '');
          p.isOwn = ownerId === currentUserIdString;
        });
      }
    } else {
      [pages, total] = await Promise.all([
        ConnectPage.find(matchStage)
          .populate('userId', 'username fullName profilePic')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        ConnectPage.countDocuments(matchStage)
      ]);
    }

    for (const p of pages) {
      await resolvePageImages(p);
      const ownerId = p.userId?._id?.toString?.() || (typeof p.userId === 'string' ? p.userId : p.userId?.toString?.());
      const isOwner = !!(currentUserId && ownerId === currentUserId.toString()) || !!p.isOwn;
      p.isOwn = isOwner;
      p.followRequestPending = !isOwner && !!p.followRequestPending && !p.isFollowing;
      sanitizeConnectPageForViewer(p, {
        isOwner,
        isFollowing: !!p.isFollowing,
      });
    }

    return sendSuccess(res, 200, successMessage, {
      pages,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    });
  } catch (error) {
    logger.error('Error fetching communities:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch communities');
  }
};

/**
 * Get all communities (platform + user) for Community tab
 * GET /api/v1/connect/communities
 */
const getCommunities = async (req, res) => {
  return fetchUnifiedCommunities(req, res, 'Communities fetched');
};

/**
 * Same unified Community list (legacy path kept for clients that still call it).
 * GET /api/v1/connect/connect-pages
 */
const getConnectPages = async (req, res) => {
  return fetchUnifiedCommunities(req, res, 'Connect pages fetched');
};

/**
 * Search Connect pages by name (for Search icon)
 * GET /api/v1/connect/search-by-name?q=...
 */
const searchByName = async (req, res) => {
  try {
    const { q } = req.query;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    if (!q || q.trim().length < 1) {
      return sendSuccess(res, 200, 'No query provided', { pages: [], pagination: { page, limit, total: 0, totalPages: 0 } });
    }

    const query = {
      status: 'active',
      name: { $regex: escapeRegex(q.trim()), $options: 'i' }
    };

    const [pages, total] = await Promise.all([
      ConnectPage.find(query)
        .populate('userId', 'username fullName profilePic')
        .sort({ followerCount: -1, createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ConnectPage.countDocuments(query)
    ]);

    // Resolve storage keys to signed URLs for images
    for (const p of pages) {
      await resolvePageImages(p);
    }

    // Check follow status + ownership (hide Follow on own pages in search)
    const currentUserId = req.user?._id;
    if (currentUserId) {
      const follows = await ConnectFollow.find({
        followerId: currentUserId,
        connectPageId: { $in: pages.map(p => p._id) },
        status: { $in: ['active', 'pending'] },
      }).select('connectPageId status');
      const followedIds = new Set(
        follows.filter((f) => f.status === 'active').map((f) => f.connectPageId.toString())
      );
      const pendingIds = new Set(
        follows.filter((f) => f.status === 'pending').map((f) => f.connectPageId.toString())
      );
      const uid = currentUserId.toString();
      pages.forEach(p => {
        p.isFollowing = followedIds.has(p._id.toString());
        const ownerId =
          p.userId?._id?.toString?.() ||
          (typeof p.userId === 'string' ? p.userId : p.userId?.toString?.());
        p.isOwn = !!(ownerId && ownerId === uid);
        p.followRequestPending = !p.isOwn && pendingIds.has(p._id.toString()) && !p.isFollowing;
        sanitizeConnectPageForViewer(p, {
          isOwner: !!p.isOwn,
          isFollowing: !!p.isFollowing,
        });
      });
    } else {
      pages.forEach(p => {
        p.isOwn = false;
        p.followRequestPending = false;
        sanitizeConnectPageForViewer(p, { isOwner: false, isFollowing: false });
      });
    }

    return sendSuccess(res, 200, 'Search results', {
      pages,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    });
  } catch (error) {
    logger.error('Error searching pages by name:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to search pages');
  }
};

/**
 * Find users with similar interests (for Find tab)
 * Uses existing User model — returns users, not Connect pages
 * Follow from here uses existing profile follow system
 * GET /api/v1/connect/find-users?target_country=X&current_country=Y&lang=Z
 */
const findUsers = async (req, res) => {
  try {
    const {
      target_country,
      current_country,
      lang,
      travel_style,
      user_location,
      state,
      city,
      pageId,
    } = req.query;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;
    const currentUserId = req.user._id;

    if (!lang) {
      return sendError(res, 'VALIDATION_FAILED', 'Language is required');
    }

    // Optional community scope: only return people in this Connect/community page.
    let communityMemberIds = null;
    if (pageId) {
      if (!mongoose.Types.ObjectId.isValid(pageId)) {
        return sendError(res, 'VALIDATION_FAILED', 'Invalid community id');
      }
      const communityPage = await ConnectPage.findById(pageId)
        .select('userId type communityRoles')
        .lean();
      if (!communityPage) {
        return sendError(res, 'RESOURCE_NOT_FOUND', 'Community not found');
      }
      const { ownerIdOf } = require('../utils/communityRoles');
      const ownerId = ownerIdOf(communityPage);
      const viewerId = currentUserId.toString();
      const isOwner = ownerId && ownerId === viewerId;
      const isStaff = (communityPage.communityRoles || []).some((r) => {
        const id = (r.userId?._id || r.userId)?.toString?.();
        return id === viewerId;
      });
      const isFollower = !!(await ConnectFollow.exists({
        connectPageId: pageId,
        followerId: currentUserId,
        status: 'active',
      }));
      if (communityPage.type === 'private' && !isOwner && !isStaff && !isFollower) {
        return sendError(
          res,
          'BUSINESS_INSUFFICIENT_PERMISSIONS',
          'Join this community to find members'
        );
      }

      const memberIdSet = new Set();
      if (ownerId) memberIdSet.add(ownerId);
      (communityPage.communityRoles || []).forEach((r) => {
        const id = (r.userId?._id || r.userId)?.toString?.();
        if (id) memberIdSet.add(id);
      });
      const follows = await ConnectFollow.find({
        connectPageId: pageId,
        status: 'active',
      })
        .select('followerId')
        .lean();
      follows.forEach((f) => {
        const id = (f.followerId?._id || f.followerId)?.toString?.();
        if (id) memberIdSet.add(id);
      });
      communityMemberIds = [...memberIdSet]
        .filter((id) => id !== viewerId)
        .map((id) => new mongoose.Types.ObjectId(id));
      if (communityMemberIds.length === 0) {
        return sendSuccess(res, 200, 'Users found', {
          users: [],
          pagination: { page, limit, total: 0, totalPages: 0 },
        });
      }
    }

    // Interests + pending outbound follow requests (so Find can show Requested).
    const currentUser = await User.findById(currentUserId).select(
      'interests languagesKnown nationality sentFollowRequests'
    );
    const pendingFollowRequestIds = new Set(
      (currentUser?.sentFollowRequests || [])
        .filter((req) => req.status === 'pending' && req.user)
        .map((req) => req.user.toString())
    );

    // Resolve country codes to names so we can match against the
    // free-text `nationality` field (e.g. "IN" → "India").
    const countriesList = require('../data/countries.json');
    const codeToName = {};
    for (const c of countriesList) {
      codeToName[c.code.toUpperCase()] = c.name;
    }

    // Resolve language codes to names so we can match against the
    // free-text `languagesKnown` array / account settings (e.g. "ta" → "Tamil").
    const languagesList = require('../data/languages.json');
    const langCodeToName = {};
    for (const l of languagesList) {
      langCodeToName[l.code.toLowerCase()] = l.name.toLowerCase();
    }

    // Build user query based on strict filters using $and
    const queryAnd = [
      { _id: { $ne: currentUserId } }
    ];
    if (communityMemberIds) {
      queryAnd.push({ _id: { $in: communityMemberIds } });
    }

    // Filter by language: must be explicitly mapped in languagesKnown or settings
    if (lang) {
      const langLower = lang.toLowerCase();
      const langName = langCodeToName[langLower] || langLower;
      const langNameEscaped = langName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

      queryAnd.push({
        $or: [
          { 'settings.account.language': langLower },
          { languagesKnown: langLower },
          { languagesKnown: { $regex: `^${langNameEscaped}$`, $options: 'i' } }
        ]
      });
    }

    // Filter by travel style
    if (travel_style) {
      queryAnd.push({ travelStyle: travel_style });
    }

    // Filter by target country (people-from) — match nationality
    if (target_country) {
      const countryName = codeToName[target_country.toUpperCase()] || target_country;
      const escaped = countryName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const codeEscaped = target_country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      queryAnd.push({
        $or: [
          { nationality: { $regex: `^${escaped}$`, $options: 'i' } },
          { nationality: { $regex: `^${codeEscaped}$`, $options: 'i' } }
        ]
      });
    }

    // Filter by current_country — match currentCountry (only if showLocation is enabled)
    if (current_country) {
      const countryName = codeToName[current_country.toUpperCase()] || current_country;
      const escaped = countryName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const codeEscaped = current_country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      queryAnd.push({
        'settings.privacy.showLocation': { $ne: false },
        $or: [
          { currentCountry: { $regex: `^${escaped}$`, $options: 'i' } },
          { currentCountry: { $regex: `^${codeEscaped}$`, $options: 'i' } }
        ]
      });
    }

    // Filter by state — match currentLocation (only if showLocation is enabled)
    if (state) {
      const escapedState = state.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      queryAnd.push({
        'settings.privacy.showLocation': { $ne: false },
        currentLocation: { $regex: escapedState, $options: 'i' }
      });
    }

    // Filter by city — match currentLocation (only if showLocation is enabled)
    if (city) {
      const escapedCity = city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      queryAnd.push({
        'settings.privacy.showLocation': { $ne: false },
        currentLocation: { $regex: escapedCity, $options: 'i' }
      });
    }

    const userQuery = { $and: queryAnd };

    // If geocoding/proximity search is requested
    const { geocodeAddress } = require('../utils/geocoder');
    const searchCoords = user_location ? await geocodeAddress(user_location) : null;

    if (searchCoords) {
      queryAnd.push({ 'settings.privacy.showLocation': { $ne: false } });
    }

    let matchedUsers = [];
    let total = 0;
    if (searchCoords) {
      // Fetch matching users to perform proximity sorting
      matchedUsers = await User.find(userQuery)
        .select('username fullName profilePic bio interests travelStyle nationality languagesKnown settings.account.language settings.privacy currentLocation currentCountry')
        .limit(500)
        .lean();
      total = matchedUsers.length;
    } else {
      // Regular paginated query
      [matchedUsers, total] = await Promise.all([
        User.find(userQuery)
          .select('username fullName profilePic bio interests travelStyle nationality languagesKnown settings.account.language settings.privacy currentLocation currentCountry')
          .sort({ lastLogin: -1 })
          .skip(skip)
          .limit(limit)
          .lean(),
        User.countDocuments(userQuery)
      ]);
    }

    // Calculate shared interests count with the current user and sort/compute distances
    const currentUserInterests = currentUser?.interests || [];
    let usersWithFollowStatus = await Promise.all(matchedUsers.map(async (user) => {
      const sharedInterests = (user.interests || []).filter(interest => 
        currentUserInterests.some(ci => ci.toLowerCase() === interest.toLowerCase())
      );

      const showLocation = user.settings?.privacy?.showLocation !== false;
      let distance = Infinity;
      if (showLocation && searchCoords && user.currentLocation) {
        const userCoords = await geocodeAddress(user.currentLocation);
        if (userCoords && typeof userCoords.lat === 'number' && typeof userCoords.lng === 'number') {
          const R = 6371; // km
          const dLat = ((userCoords.lat - searchCoords.lat) * Math.PI) / 180;
          const dLon = ((userCoords.lng - searchCoords.lng) * Math.PI) / 180;
          const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos((searchCoords.lat * Math.PI) / 180) *
              Math.cos((userCoords.lat * Math.PI) / 180) *
              Math.sin(dLon / 2) *
              Math.sin(dLon / 2);
          const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
          distance = R * c;
        }
      }

      const userIdStr = user._id.toString();
      const profileVisibility = user.settings?.privacy?.profileVisibility || 'public';
      const isFollowing = !!(await Follow.exists({ follower: currentUserId, following: user._id }));
      return {
        _id: user._id,
        username: user.username,
        fullName: user.fullName,
        profilePic: user.profilePic,
        bio: user.bio,
        language: user.settings?.account?.language || 'en',
        travelStyle: user.travelStyle || '',
        sharedInterestsCount: sharedInterests.length,
        isFollowing,
        followRequestSent: !isFollowing && pendingFollowRequestIds.has(userIdStr),
        profileVisibility,
        distance,
        currentLocation: showLocation ? (user.currentLocation || '') : ''
      };
    }));

    if (searchCoords) {
      // Sort by proximity distance first, then by shared interests count descending
      usersWithFollowStatus.sort((a, b) => {
        if (a.distance !== b.distance) {
          return a.distance - b.distance;
        }
        return b.sharedInterestsCount - a.sharedInterestsCount;
      });

      // Apply pagination in JS
      usersWithFollowStatus = usersWithFollowStatus.slice(skip, skip + limit);
    } else {
      // Sort by shared interests count descending
      usersWithFollowStatus.sort((a, b) => b.sharedInterestsCount - a.sharedInterestsCount);
    }

    return sendSuccess(res, 200, 'Users found', {
      users: usersWithFollowStatus,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    });
  } catch (error) {
    logger.error('Error finding users:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to find users');
  }
};

// ─────────────────────────────────────────────
// FOLLOW SYSTEM (ConnectFollow — for Connect pages)
// ─────────────────────────────────────────────

/**
 * Sync the cached `followerCount` on a ConnectPage with the actual count of
 * active ConnectFollow records. Use this from every follow-state mutation
 * (follow / unfollow / archive / unarchive) instead of $inc/$dec arithmetic.
 *
 * Why: the previous arithmetic approach drifted out of sync whenever the
 * archive/unarchive paths skipped a counter update, then compounded with
 * the re-follow-restore-archived branch double-incrementing. Combined with
 * MongoDB's non-deterministic handling of `$inc + $max` on the same field
 * across versions, some pages even ended up with a negative `followerCount`.
 * Re-deriving from `countDocuments` is cheap (indexed lookup) and makes
 * drift mathematically impossible.
 */
const syncFollowerCount = async (connectPageId) => {
  try {
    const liveCount = await ConnectFollow.countDocuments({
      connectPageId,
      status: 'active'
    });
    await ConnectPage.findByIdAndUpdate(connectPageId, {
      $set: { followerCount: liveCount }
    });
    return liveCount;
  } catch (e) {
    logger.error('Failed to sync followerCount:', e);
    return null;
  }
};

/**
 * Follow a Connect page.
 * - public / followers → active follow (instant unlock for followers-only)
 * - private → pending request until owner accepts
 * POST /api/v1/connect/follow
 */
const followPage = async (req, res) => {
  try {
    const { connectPageId } = req.body;
    const followerId = req.user._id;

    if (!mongoose.Types.ObjectId.isValid(connectPageId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid page ID');
    }

    const page = await ConnectPage.findById(connectPageId);
    if (!page || page.status !== 'active') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }

    // Own page: idempotent no-op (avoid 400 flash when UI briefly shows Follow)
    if (page.userId.toString() === followerId.toString()) {
      return sendSuccess(res, 200, 'You own this page', {
        status: 'owner',
        isOwn: true,
        isFollowing: false,
        followRequestPending: false,
      });
    }

    const wantsPending = page.type === 'private';
    const nextStatus = wantsPending ? 'pending' : 'active';

    const existingFollow = await ConnectFollow.findOne({ followerId, connectPageId });

    if (existingFollow) {
      if (existingFollow.status === 'active') {
        return sendSuccess(res, 200, 'Already following this page', {
          status: 'active',
          followRequestPending: false,
          isFollowing: true,
        });
      }
      if (existingFollow.status === 'pending') {
        return sendSuccess(res, 200, 'Follow request already pending', {
          status: 'pending',
          followRequestPending: true,
          isFollowing: false,
        });
      }
      // Restore archived → apply audience rules again
      existingFollow.status = nextStatus;
      existingFollow.archivedAt = null;
      existingFollow.followedAt = new Date();
      await existingFollow.save();
    } else {
      await ConnectFollow.create({ followerId, connectPageId, status: nextStatus });
    }

    if (nextStatus === 'active') {
      await syncFollowerCount(connectPageId);
      if (page.chatRoomId) {
        await Chat.findByIdAndUpdate(page.chatRoomId, {
          $addToSet: { participants: followerId },
        });
      }
      return sendSuccess(res, 200, 'Followed successfully', {
        status: 'active',
        followRequestPending: false,
        isFollowing: true,
      });
    }

    // Notify page owner of join request (reuse follow_request type + metadata).
    // Push title/body MUST match in-app copy for this kind.
    try {
      const ownerId = page.userId;
      if (ownerId) {
        const fromUser = await User.findById(followerId).select('username fullName').lean();
        const actorName = fromUser?.fullName || fromUser?.username || 'Someone';
        const pageName = page.name || 'community';
        const body = `${actorName} requested to join ${pageName}`;
        await notifyUsersOnce({
          type: 'follow_request',
          fromUser: followerId,
          userIds: [ownerId],
          matchFromUser: true,
          metadata: {
            connectPageId: page._id.toString(),
            pageName,
            kind: 'connect_page_follow',
          },
          title: 'Community join request',
          body,
          data: {
            type: 'connect_follow_request',
            connectPageId: page._id.toString(),
            pageName,
            kind: 'connect_page_follow',
          },
        });
      }
    } catch (notifyErr) {
      logger.warn('Connect follow-request notify failed (non-fatal):', notifyErr?.message || notifyErr);
    }

    return sendSuccess(res, 200, 'Follow request sent', {
      status: 'pending',
      followRequestPending: true,
      isFollowing: false,
    });
  } catch (error) {
    if (error.code === 11000) {
      return sendError(res, 'RESOURCE_ALREADY_EXISTS', 'Already following this page');
    }
    logger.error('Error following page:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to follow page');
  }
};

/**
 * Unfollow a Connect page (also cancels a pending join request)
 * POST /api/v1/connect/unfollow
 */
const unfollowPage = async (req, res) => {
  try {
    const { connectPageId } = req.body;
    const followerId = req.user._id;

    const follow = await ConnectFollow.findOne({
      followerId,
      connectPageId,
      status: { $in: ['active', 'pending'] },
    });
    if (!follow) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Not following this page');
    }

    const wasActive = follow.status === 'active';
    await ConnectFollow.deleteOne({ _id: follow._id });

    if (wasActive) {
      await syncFollowerCount(connectPageId);
      const page = await ConnectPage.findById(connectPageId).select('chatRoomId');
      if (page?.chatRoomId) {
        await Chat.findByIdAndUpdate(page.chatRoomId, {
          $pull: { participants: followerId },
        });
        // Explicitly strip admin / pending-admin seats (nested $pull by userId is unreliable)
        const groupChat = await Chat.findById(page.chatRoomId).select('admins');
        if (groupChat && Array.isArray(groupChat.admins) && groupChat.admins.length) {
          const before = groupChat.admins.length;
          groupChat.admins = groupChat.admins.filter(
            (a) => (a.userId?._id || a.userId)?.toString() !== followerId.toString()
          );
          if (groupChat.admins.length !== before) {
            groupChat.markModified('admins');
            await groupChat.save();
          }
        }
      }
    }

    return sendSuccess(res, 200, 'Unfollowed successfully');
  } catch (error) {
    logger.error('Error unfollowing page:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to unfollow page');
  }
};

/**
 * Owner accepts a pending Connect follow request
 * POST /api/v1/connect/follow/accept
 */
const acceptFollowRequest = async (req, res) => {
  try {
    const { connectPageId, followerId } = req.body;
    const ownerId = req.user._id;

    if (!mongoose.Types.ObjectId.isValid(connectPageId) || !mongoose.Types.ObjectId.isValid(followerId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid page or follower ID');
    }

    const page = await ConnectPage.findById(connectPageId);
    if (!page || page.status !== 'active') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }
    if (page.userId.toString() !== ownerId.toString()) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the page owner can accept requests');
    }

    const follow = await ConnectFollow.findOne({
      followerId,
      connectPageId,
      status: 'pending',
    });
    if (!follow) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'No pending follow request');
    }

    follow.status = 'active';
    follow.followedAt = new Date();
    await follow.save();
    await syncFollowerCount(connectPageId);

    if (page.chatRoomId) {
      await Chat.findByIdAndUpdate(page.chatRoomId, {
        $addToSet: { participants: followerId },
      });
    }

    try {
      await settleTeamPendingCommunityApproval({
        connectPageId,
        followerId,
        approved: true,
      });
    } catch (settleErr) {
      logger.warn(
        'Team community-approval settle on accept failed (non-fatal):',
        settleErr?.message || settleErr
      );
    }

    const pageName = page.name || 'community';
    try {
      // Flip owner's pending join-request notifications so Members + Notifications stay in sync
      await Notification.updateMany(
        {
          toUser: ownerId,
          fromUser: followerId,
          type: 'follow_request',
          'metadata.kind': 'connect_page_follow',
          'metadata.connectPageId': page._id.toString(),
        },
        {
          $set: {
            isRead: true,
            type: 'follow_request_accepted',
            'metadata.kind': 'connect_page_follow',
            'metadata.connectPageId': page._id.toString(),
            'metadata.pageName': pageName,
            'metadata.audience': 'owner',
          },
        }
      );

      const ownerUser = await User.findById(ownerId).select('fullName username').lean();
      const ownerName = ownerUser?.fullName || ownerUser?.username || 'The owner';
      const body = `${ownerName} accepted your request to join ${pageName}`;
      await notifyUsersOnce({
        type: 'follow_approved',
        fromUser: ownerId,
        userIds: [followerId],
        matchFromUser: true,
        metadata: {
          connectPageId: page._id.toString(),
          pageName,
          kind: 'connect_page_follow',
          audience: 'requester',
        },
        title: 'Join request accepted',
        body,
        data: {
          type: 'connect_follow_accepted',
          connectPageId: page._id.toString(),
          pageName,
          kind: 'connect_page_follow',
        },
      });
    } catch (notifyErr) {
      logger.warn('Connect accept notify failed (non-fatal):', notifyErr?.message || notifyErr);
    }

    return sendSuccess(res, 200, 'Follow request accepted', {
      status: 'active',
      isFollowing: true,
      followRequestPending: false,
    });
  } catch (error) {
    logger.error('Error accepting connect follow request:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to accept follow request');
  }
};

/**
 * Owner rejects a pending Connect follow request
 * POST /api/v1/connect/follow/reject
 */
const rejectFollowRequest = async (req, res) => {
  try {
    const { connectPageId, followerId } = req.body;
    const ownerId = req.user._id;

    if (!mongoose.Types.ObjectId.isValid(connectPageId) || !mongoose.Types.ObjectId.isValid(followerId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid page or follower ID');
    }

    const page = await ConnectPage.findById(connectPageId).select('userId name');
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }
    if (page.userId.toString() !== ownerId.toString()) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the page owner can reject requests');
    }

    const follow = await ConnectFollow.findOneAndDelete({
      followerId,
      connectPageId,
      status: 'pending',
    });
    if (!follow) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'No pending follow request');
    }

    try {
      await settleTeamPendingCommunityApproval({
        connectPageId,
        followerId,
        approved: false,
      });
    } catch (settleErr) {
      logger.warn(
        'Team community-approval settle on reject failed (non-fatal):',
        settleErr?.message || settleErr
      );
    }

    try {
      await Notification.updateMany(
        {
          toUser: ownerId,
          fromUser: followerId,
          type: 'follow_request',
          'metadata.kind': 'connect_page_follow',
          'metadata.connectPageId': connectPageId.toString(),
        },
        {
          $set: {
            isRead: true,
            type: 'follow_request_rejected',
            'metadata.kind': 'connect_page_follow',
            'metadata.connectPageId': connectPageId.toString(),
            'metadata.pageName': page.name || 'community',
            'metadata.audience': 'owner',
          },
        }
      );
    } catch (notifErr) {
      logger.warn('Connect reject notify update failed (non-fatal):', notifErr?.message || notifErr);
    }

    return sendSuccess(res, 200, 'Follow request rejected', {
      status: 'rejected',
      followRequestPending: false,
    });
  } catch (error) {
    logger.error('Error rejecting connect follow request:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to reject follow request');
  }
};

/**
 * Archive a followed page (swipe gesture)
 * POST /api/v1/connect/archive
 */
const archivePage = async (req, res) => {
  try {
    const { connectPageId } = req.body;
    const followerId = req.user._id;

    const follow = await ConnectFollow.findOne({ followerId, connectPageId, status: 'active' });
    if (!follow) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Not following this page');
    }

    follow.status = 'archived';
    follow.archivedAt = new Date();
    await follow.save();

    // Re-derive the cached count from the active follow set.
    await syncFollowerCount(connectPageId);

    return sendSuccess(res, 200, 'Page archived');
  } catch (error) {
    logger.error('Error archiving page:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to archive page');
  }
};

/**
 * Unarchive a followed page
 * POST /api/v1/connect/unarchive
 */
const unarchivePage = async (req, res) => {
  try {
    const { connectPageId } = req.body;
    const followerId = req.user._id;

    const follow = await ConnectFollow.findOne({ followerId, connectPageId, status: 'archived' });
    if (!follow) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'No archived follow found');
    }

    follow.status = 'active';
    follow.archivedAt = null;
    await follow.save();

    // Re-derive the cached count from the active follow set.
    await syncFollowerCount(connectPageId);

    return sendSuccess(res, 200, 'Page unarchived');
  } catch (error) {
    logger.error('Error unarchiving page:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to unarchive page');
  }
};

/**
 * Get all pages user follows (active)
 * GET /api/v1/connect/following
 */
const getFollowing = async (req, res) => {
  try {
    const followerId = req.user._id;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    const [follows, total] = await Promise.all([
      ConnectFollow.find({ followerId, status: 'active' })
        .populate({
          path: 'connectPageId',
          populate: { path: 'userId', select: 'username fullName profilePic' }
        })
        .sort({ followedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ConnectFollow.countDocuments({ followerId, status: 'active' })
    ]);

    const pages = follows
      .filter(f => f.connectPageId && f.connectPageId.status === 'active')
      .map(f => ({ ...f.connectPageId, isFollowing: true }));

    // Resolve storage keys to signed URLs for images
    for (const p of pages) {
      await resolvePageImages(p);
      // Active followers already unlock; still strip payout secrets
      sanitizeConnectPageForViewer(p, { isOwner: false, isFollowing: true });
    }

    return sendSuccess(res, 200, 'Following list fetched', {
      pages,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    });
  } catch (error) {
    logger.error('Error fetching following:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch following list');
  }
};

/**
 * Get all archived follows
 * GET /api/v1/connect/archived
 */
const getArchived = async (req, res) => {
  try {
    const followerId = req.user._id;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    const [follows, total] = await Promise.all([
      ConnectFollow.find({ followerId, status: 'archived' })
        .populate({
          path: 'connectPageId',
          populate: { path: 'userId', select: 'username fullName profilePic' }
        })
        .sort({ archivedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ConnectFollow.countDocuments({ followerId, status: 'archived' })
    ]);

    const pages = follows
      .filter(f => f.connectPageId)
      .map(f => ({ ...f.connectPageId, isFollowing: false }));

    // Resolve storage keys to signed URLs for images
    for (const p of pages) {
      await resolvePageImages(p);
      // Archived = not active follow → treat as locked for restricted pages
      sanitizeConnectPageForViewer(p, { isOwner: false, isFollowing: false });
    }

    return sendSuccess(res, 200, 'Archived list fetched', {
      pages,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
    });
  } catch (error) {
    logger.error('Error fetching archived:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch archived list');
  }
};

/**
 * Get followers of a page
 * GET /api/v1/connect/page/:pageId/followers
 */
const getPageFollowers = async (req, res) => {
  try {
    const { pageId } = req.params;
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    // Get the page to find the creator AND check audience privacy.
    const connectPage = await ConnectPage.findById(pageId)
      .populate('userId', 'username fullName profilePic profilePicStorageKey')
      .select('userId type category chatRoomId')
      .lean();

    if (!connectPage) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }

    // Privacy gate: followers/private pages don't expose their follower roster
    // to non-followers / non-owners. Match the rest of the connect surface.
    if (connectPage.type === 'private' || connectPage.type === 'followers') {
      const currentUserId = req.user?._id;
      const ownerId = connectPage.userId?._id || connectPage.userId;
      const isOwner = !!(currentUserId && ownerId && ownerId.toString() === currentUserId.toString());
      let isFollower = false;
      if (currentUserId && !isOwner) {
        const follow = await ConnectFollow.findOne({
          followerId: currentUserId,
          connectPageId: pageId,
          status: 'active'
        }).lean();
        isFollower = !!follow;
      }
      if (!isOwner && !isFollower) {
        return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Followers are private for this page');
      }
    }

    const currentUserIdForOwner = req.user?._id;
    const ownerIdForList = connectPage.userId?._id || connectPage.userId;
    const viewerIsOwner = !!(
      currentUserIdForOwner &&
      ownerIdForList &&
      ownerIdForList.toString() === currentUserIdForOwner.toString()
    );

    const [follows, total, pendingFollows] = await Promise.all([
      ConnectFollow.find({ connectPageId: pageId, status: 'active' })
        .populate('followerId', 'username fullName profilePic profilePicStorageKey')
        .sort({ followedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ConnectFollow.countDocuments({ connectPageId: pageId, status: 'active' }),
      viewerIsOwner && page === 1
        ? ConnectFollow.find({ connectPageId: pageId, status: 'pending' })
            .populate('followerId', 'username fullName profilePic profilePicStorageKey')
            .sort({ createdAt: -1 })
            .limit(50)
            .lean()
        : Promise.resolve([]),
    ]);

    const followers = follows.map(f => f.followerId).filter(Boolean);

    // Resolve signed URLs for follower profile pics
    for (const follower of followers) {
      if (follower.profilePicStorageKey) {
        try {
          follower.profilePic = await generateSignedUrl(follower.profilePicStorageKey, 'PROFILE');
        } catch (e) {
          // keep existing profilePic
        }
      }
    }

    const pendingUsers = (pendingFollows || []).map((f) => f.followerId).filter(Boolean);
    for (const pendingUser of pendingUsers) {
      if (pendingUser.profilePicStorageKey) {
        try {
          pendingUser.profilePic = await generateSignedUrl(pendingUser.profilePicStorageKey, 'PROFILE');
        } catch (e) {
          // keep existing profilePic
        }
      }
    }

    // Build creator entry with admin flag
    const creator = connectPage.userId;
    if (creator) {
      if (creator.profilePicStorageKey) {
        try {
          creator.profilePic = await generateSignedUrl(creator.profilePicStorageKey, 'PROFILE');
        } catch (e) {
          // keep existing
        }
      }
    }

    // Resolve group admin roles from Chat.admins (Owner / Admin / Pending admin).
    // Page owners can manage admins from Members — lazily create the connect
    // group chat if the page never had groupChat enabled.
    const { ensureOwnerAdmin, resolveGroupRole } = require('../utils/connectGroupAdmins');
    let chatAdmins = [];
    let myGroupRole = viewerIsOwner ? 'owner' : 'member';
    let resolvedChatRoomId = connectPage.chatRoomId || null;

    if (viewerIsOwner && !resolvedChatRoomId) {
      try {
        const ownerId = ownerIdForList;
        const chatRoom = new Chat({
          participants: [ownerId],
          type: 'connect_page',
          connectPageId: pageId,
          messages: [],
          status: 'open',
          admins: [ownerAdminEntry(ownerId)],
        });
        await chatRoom.save();
        const followerIds = follows
          .map((f) => f.followerId?._id || f.followerId)
          .filter(Boolean);
        if (followerIds.length > 0) {
          await Chat.findByIdAndUpdate(chatRoom._id, {
            $addToSet: { participants: { $each: followerIds } },
          });
        }
        await ConnectPage.findByIdAndUpdate(pageId, {
          $set: {
            chatRoomId: chatRoom._id,
            'features.groupChat': true,
          },
        });
        resolvedChatRoomId = chatRoom._id;
        chatAdmins = chatRoom.admins || [];
        myGroupRole = 'owner';
      } catch (ensureErr) {
        logger.warn('[getPageFollowers] Failed to ensure group chat:', ensureErr?.message);
      }
    }

    if (resolvedChatRoomId && chatAdmins.length === 0) {
      const groupChat = await Chat.findById(resolvedChatRoomId).select('admins type participants').lean();
      if (groupChat) {
        if (!Array.isArray(groupChat.admins)) groupChat.admins = [];
        const ownerId = connectPage.userId?._id || connectPage.userId;
        if (ownerId && ensureOwnerAdmin(groupChat, ownerId)) {
          await Chat.updateOne(
            { _id: resolvedChatRoomId },
            { $set: { admins: groupChat.admins } }
          ).catch(() => {});
        }
        chatAdmins = groupChat.admins || [];
        if (currentUserIdForOwner) {
          myGroupRole = resolveGroupRole(chatAdmins, currentUserIdForOwner);
          if (viewerIsOwner) myGroupRole = 'owner';
        }

        // Keep chat participants in sync with active followers so promote works
        if (viewerIsOwner) {
          const participantIds = new Set(
            (groupChat.participants || []).map((p) => p?.toString()).filter(Boolean)
          );
          const missingFollowerIds = follows
            .map((f) => f.followerId?._id || f.followerId)
            .filter((fid) => fid && !participantIds.has(fid.toString()));
          if (ownerId && !participantIds.has(ownerId.toString())) {
            missingFollowerIds.push(ownerId);
          }
          if (missingFollowerIds.length > 0) {
            await Chat.findByIdAndUpdate(resolvedChatRoomId, {
              $addToSet: { participants: { $each: missingFollowerIds } },
            }).catch(() => {});
          }
        }
      }
    }

    const mapGroupRole = (userId) => {
      const gr = resolveGroupRole(chatAdmins, userId);
      if (gr === 'owner') return 'owner';
      if (gr === 'admin') return 'admin';
      if (gr === 'pending_admin') return 'pending_admin';
      return 'member';
    };

    const membersWithRole = followers.map(f => ({
      _id: f._id,
      username: f.username,
      fullName: f.fullName,
      profilePic: f.profilePic,
      role: mapGroupRole(f._id),
    }));

    // Follow-request pending (private page join), not admin nomination
    const pendingMembers = pendingUsers.map((u) => ({
      _id: u._id,
      username: u.username,
      fullName: u.fullName,
      profilePic: u.profilePic,
      role: 'pending',
    }));

    let members = membersWithRole;
    // Always include the host/owner in Members (communities + connect pages).
    // followerCount itself stays as non-owner follows; UI adds +1 for headcount.
    if (page === 1 && creator) {
      const creatorId = creator._id.toString();
      members = members.filter(m => m._id.toString() !== creatorId);
      members.unshift({
        _id: creator._id,
        username: creator.username,
        fullName: creator.fullName,
        profilePic: creator.profilePic,
        role: 'owner',
      });
    }

    // Pending admin nominations (from Chat.admins) — show for owner/admins
    const pendingAdminEntries = (chatAdmins || []).filter((a) => a.status === 'pending');
    if (page === 1 && pendingAdminEntries.length) {
      const User = require('../models/User');
      const pendingAdminIds = pendingAdminEntries.map((a) => a.userId);
      const pendingAdminUsers = await User.find({ _id: { $in: pendingAdminIds } })
        .select('username fullName profilePic profilePicStorageKey')
        .lean();
      for (const u of pendingAdminUsers) {
        if (u.profilePicStorageKey) {
          try {
            u.profilePic = await generateSignedUrl(u.profilePicStorageKey, 'PROFILE');
          } catch { /* keep */ }
        }
      }
      const pendingAdminMembers = pendingAdminUsers.map((u) => ({
        _id: u._id,
        username: u.username,
        fullName: u.fullName,
        profilePic: u.profilePic,
        role: 'pending_admin',
      }));
      // Drop duplicates if they also appear as members
      const pendingAdminIdSet = new Set(pendingAdminMembers.map((m) => m._id.toString()));
      members = members.filter((m) => !pendingAdminIdSet.has(m._id.toString()));
      const ownerRow = members[0]?.role === 'owner' ? [members[0]] : [];
      const rest = ownerRow.length ? members.slice(1) : members;
      members = [...ownerRow, ...pendingAdminMembers, ...rest];
    }

    if (page === 1 && pendingMembers.length) {
      const ownerRow = members[0]?.role === 'owner' ? [members[0]] : [];
      const rest = ownerRow.length ? members.slice(1) : members;
      members = [...ownerRow, ...pendingMembers, ...rest];
    }

    const finalTotal = (page === 1 && creator) ? total + 1 : total;
    return sendSuccess(res, 200, 'Followers fetched', {
      followers: members,
      myGroupRole,
      chatRoomId: resolvedChatRoomId || null,
      pagination: { page, limit, total: finalTotal, totalPages: Math.ceil(finalTotal / limit) }
    });
  } catch (error) {
    logger.error('Error fetching page followers:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch followers');
  }
};

// ─────────────────────────────────────────────
// WEBSITE & SUBSCRIPTION CONTENT
// ─────────────────────────────────────────────

/**
 * Update website content (owner only)
 * PUT /api/v1/connect/page/:pageId/website
 */
const updateWebsiteContent = async (req, res) => {
  try {
    const { pageId } = req.params;
    const userId = req.user._id;
    const { content, background, textColor } = req.body;

    const page = await ConnectPage.findById(pageId);
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }
    if (page.userId.toString() !== userId.toString()) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the owner can edit website content');
    }
    if (!page.features.website) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Website feature is not enabled on this page');
    }

    if (!Array.isArray(content)) {
      return sendError(res, 'VALIDATION_FAILED', 'Content must be an array of blocks');
    }

    page.websiteContent = sanitizeContentBlocks(content);
    if (typeof background !== 'undefined') page.websiteBackground = normalizeColor(background);
    if (typeof textColor !== 'undefined') page.websiteTextColor = normalizeColor(textColor);
    await page.save();

    return sendSuccess(res, 200, 'Website content updated', {
      websiteContent: page.websiteContent,
      websiteBackground: page.websiteBackground,
      websiteTextColor: page.websiteTextColor,
    });
  } catch (error) {
    logger.error('Error updating website content:', error);
    logger.error('Validation details:', error.errors || error.message);
    return sendError(res, 'SERVER_ERROR', 'Failed to update website content');
  }
};

/**
 * Get website content
 * GET /api/v1/connect/page/:pageId/website
 */
const getWebsiteContent = async (req, res) => {
  try {
    const { pageId } = req.params;

    const page = await ConnectPage.findById(pageId).select('websiteContent websiteBackground websiteTextColor type features userId').lean();
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }

    // If followers/private, check if user is a follower or owner
    if (page.type === 'private' || page.type === 'followers') {
      const currentUserId = req.user?._id;
      const isOwner = currentUserId && page.userId.toString() === currentUserId.toString();
      if (!isOwner) {
        const follow = await ConnectFollow.findOne({
          followerId: currentUserId,
          connectPageId: pageId,
          status: 'active'
        });
        if (!follow) {
          return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'This content is private');
        }
      }
    }

    // Resolve image storage keys to signed URLs
    // Also handle corrupted data: if a signed URL was previously stored (now expired),
    // extract the storage key and re-generate a fresh signed URL
    for (const block of (page.websiteContent || [])) {
      if (block.type === 'image' && block.content) {
        if (!block.content.startsWith('http')) {
          // Storage key — generate signed URL
          try {
            const url = await generateSignedUrl(block.content, 'DEFAULT');
            if (url) block.content = url;
          } catch { /* keep original key */ }
        } else if (isSignedUrl(block.content)) {
          // Expired signed URL stored in DB — extract key and re-sign
          const storageKey = extractStorageKeyFromUrl(block.content);
          if (storageKey) {
            try {
              const url = await generateSignedUrl(storageKey, 'DEFAULT');
              if (url) block.content = url;
            } catch { /* keep existing URL */ }
          }
        }
      }
    }

    return sendSuccess(res, 200, 'Website content fetched', {
      websiteContent: page.websiteContent || [],
      websiteBackground: page.websiteBackground || '',
      websiteTextColor: page.websiteTextColor || '',
    });
  } catch (error) {
    logger.error('Error fetching website content:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch website content');
  }
};

/**
 * Update subscription content (owner only)
 * PUT /api/v1/connect/page/:pageId/subscription
 */
const updateSubscriptionContent = async (req, res) => {
  try {
    const { pageId } = req.params;
    const userId = req.user._id;
    const { content, background, textColor } = req.body;

    const page = await ConnectPage.findById(pageId);
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }
    if (page.userId.toString() !== userId.toString()) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the owner can edit subscription content');
    }
    if (!page.features.subscription) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Subscription feature is not enabled on this page');
    }

    if (!Array.isArray(content)) {
      return sendError(res, 'VALIDATION_FAILED', 'Content must be an array of blocks');
    }

    page.subscriptionContent = sanitizeContentBlocks(content);
    if (typeof background !== 'undefined') page.subscriptionBackground = normalizeColor(background);
    if (typeof textColor !== 'undefined') page.subscriptionTextColor = normalizeColor(textColor);
    await page.save();

    return sendSuccess(res, 200, 'Subscription content updated', {
      subscriptionContent: page.subscriptionContent,
      subscriptionBackground: page.subscriptionBackground,
      subscriptionTextColor: page.subscriptionTextColor,
    });
  } catch (error) {
    logger.error('Error updating subscription content:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to update subscription content');
  }
};

/**
 * Get subscription content
 * GET /api/v1/connect/page/:pageId/subscription
 */
const getSubscriptionContent = async (req, res) => {
  try {
    const { pageId } = req.params;

    // Need userId to gate access; lean+select must include it.
    const page = await ConnectPage.findById(pageId).select('subscriptionContent subscriptionBackground subscriptionTextColor features userId').lean();
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }

    // Paid content gate: only the owner or an active subscriber can read this.
    // Return 200 with empty content + isSubscribed=false rather than 403 so the
    // client can render the existing "Subscribe to view" UI without special
    // error handling.
    const currentUserId = req.user?._id;
    const isOwner = !!(currentUserId && page.userId && page.userId.toString() === currentUserId.toString());
    const isSubscribed = isOwner
      ? true
      : await userCanReadSubscriptionContent(currentUserId, page.userId, pageId);
    if (!isOwner && !isSubscribed) {
      // Map and obfuscate blocks to show a blurred preview layout without leaking sensitive data
      const obfuscatedContent = (page.subscriptionContent || []).map((block, idx) => {
        const clean = {
          _id: block._id || idx,
          type: block.type,
          order: block.order !== undefined ? block.order : idx,
          col: block.col,
          backgroundColor: block.backgroundColor,
          color: block.color,
          bold: block.bold,
          align: block.align,
          fontSize: block.fontSize,
          stacked: block.stacked,
          padding: block.padding,
          borderRadius: block.borderRadius,
          verticalAlign: block.verticalAlign,
          aspectRatio: block.aspectRatio,
        };

        if (block.type === 'heading' || block.type === 'text') {
          // Replace each word with block characters of equal length to preserve layout/visual flow
          clean.content = (block.content || '')
            .split(' ')
            .map(word => '█'.repeat(word.length || 3))
            .join(' ');
        } else if (block.type === 'image') {
          // Abstract colorful image from unsplash that looks great when blurred
          clean.content = 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=300&q=80';
        } else if (block.type === 'button') {
          clean.content = block.content || 'Premium Link';
          clean.url = ''; // Strip redirect URL
        } else if (block.type === 'video') {
          clean.content = '';
        } else if (block.type === 'embed') {
          clean.content = '';
          clean.embedType = block.embedType;
        } else {
          clean.content = '';
        }
        return clean;
      });

      return sendSuccess(res, 200, 'Subscription content gated', {
        subscriptionContent: obfuscatedContent,
        isSubscribed: false,
        gated: true,
      });
    }

    // Resolve image storage keys to signed URLs
    // Also handle corrupted data: expired signed URLs stored in DB
    for (const block of (page.subscriptionContent || [])) {
      if (block.type === 'image' && block.content) {
        if (!block.content.startsWith('http')) {
          try {
            const url = await generateSignedUrl(block.content, 'DEFAULT');
            if (url) block.content = url;
          } catch { /* keep original key */ }
        } else if (isSignedUrl(block.content)) {
          const storageKey = extractStorageKeyFromUrl(block.content);
          if (storageKey) {
            try {
              const url = await generateSignedUrl(storageKey, 'DEFAULT');
              if (url) block.content = url;
            } catch { /* keep existing URL */ }
          }
        }
      }
    }

    return sendSuccess(res, 200, 'Subscription content fetched', {
      subscriptionContent: page.subscriptionContent || [],
      subscriptionBackground: page.subscriptionBackground || '',
      subscriptionTextColor: page.subscriptionTextColor || '',
      isSubscribed: true,
      gated: false,
    });
  } catch (error) {
    logger.error('Error fetching subscription content:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch subscription content');
  }
};

// ─────────────────────────────────────────────
// VIEWS
// ─────────────────────────────────────────────

/**
 * Record a page view (8-hour dedup)
 * POST /api/v1/connect/page/:pageId/view
 */
const recordView = async (req, res) => {
  try {
    const { pageId } = req.params;
    const userId = req.user._id;

    // Check for existing view within 8 hours
    const eightHoursAgo = new Date(Date.now() - 8 * 60 * 60 * 1000);
    const recentView = await ConnectPageView.findOne({
      userId,
      connectPageId: pageId,
      viewedAt: { $gte: eightHoursAgo }
    });

    if (recentView) {
      return sendSuccess(res, 200, 'View already counted within 8-hour window');
    }

    await ConnectPageView.create({ userId, connectPageId: pageId });

    // Increment denormalized view count
    await ConnectPage.findByIdAndUpdate(pageId, { $inc: { viewCount: 1 } });

    return sendSuccess(res, 200, 'View recorded');
  } catch (error) {
    logger.error('Error recording view:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to record view');
  }
};

// ─────────────────────────────────────────────
// GEO (for Advanced Discovery)
// ─────────────────────────────────────────────

/**
 * Get list of all countries
 * GET /api/v1/geo/countries
 */
const getCountries = async (req, res) => {
  try {
    // Static list of countries with ISO codes
    const countries = require('../data/countries.json');
    return sendSuccess(res, 200, 'Countries fetched', { countries });
  } catch (error) {
    logger.error('Error fetching countries:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch countries');
  }
};

/**
 * Get list of supported languages
 * GET /api/v1/geo/languages
 */
const getLanguages = async (req, res) => {
  try {
    const languages = require('../data/languages.json');
    return sendSuccess(res, 200, 'Languages fetched', { languages });
  } catch (error) {
    logger.error('Error fetching languages:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch languages');
  }
};

/**
 * Get analytics for a Connect page (owner only)
 * GET /api/v1/connect/page/:pageId/analytics
 */
const getPageAnalytics = async (req, res) => {
  try {
    const { pageId } = req.params;
    const userId = req.user._id;

    const page = await ConnectPage.findById(pageId);
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Page not found');
    }
    if (page.userId.toString() !== userId.toString()) {
      return sendError(res, 'FORBIDDEN', 'Only the page owner can view analytics');
    }

    // Get follower growth (last 30 days, grouped by day)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const followerGrowth = await ConnectFollow.aggregate([
      {
        $match: {
          connectPageId: new mongoose.Types.ObjectId(pageId),
          followedAt: { $gte: thirtyDaysAgo },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$followedAt' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    // Get view growth (last 30 days, grouped by day)
    const viewGrowth = await ConnectPageView.aggregate([
      {
        $match: {
          connectPageId: new mongoose.Types.ObjectId(pageId),
          viewedAt: { $gte: thirtyDaysAgo },
        },
      },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$viewedAt' } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    // Total counts
    const totalFollowers = page.followerCount || 0;
    const totalViews = page.viewCount || 0;

    return sendSuccess(res, 200, 'Analytics fetched', {
      totalFollowers,
      totalViews,
      followerGrowth: followerGrowth.map(g => ({ date: g._id, count: g.count })),
      viewGrowth: viewGrowth.map(g => ({ date: g._id, count: g.count })),
    });
  } catch (error) {
    logger.error('Error fetching page analytics:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch analytics');
  }
};

/**
 * Upload a content block image to R2 storage
 * POST /api/v1/connect/page/:pageId/content-image
 * Expects multer file in req.file (field: 'image')
 * Returns { storageKey, signedUrl }
 */
const uploadContentImage = async (req, res) => {
  try {
    const { pageId } = req.params;
    const userId = req.user._id;

    const page = await ConnectPage.findById(pageId).select('userId communityRoles');
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }
    if (!canManageCommunity(page, userId)) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Only owner/admins can upload images'
      );
    }

    const file = req.file;
    if (!file) {
      return sendError(res, 'VALIDATION_FAILED', 'No image file provided');
    }

    const extension = file.originalname?.split('.').pop() || 'jpg';
    const storageKey = buildMediaKey({
      type: 'connect-content',
      userId: userId.toString(),
      filename: file.originalname || 'content.jpg',
      extension
    });
    await uploadObject(file.buffer, storageKey, file.mimetype);

    const signedUrl = await generateSignedUrl(storageKey, 'DEFAULT');

    return sendSuccess(res, 200, 'Image uploaded', { storageKey, signedUrl });
  } catch (error) {
    logger.error('Error uploading content block image:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to upload image');
  }
};

/**
 * Create a Cashfree one-time payment order for a buy item.
 * POST /api/v1/connect/page/:pageId/buy-order
 */
const createBuyOrder = async (req, res) => {
  try {
    const { pageId } = req.params;
    const userId = req.user._id;
    const { itemId, buyerName, buyerPhone, deliveryAddress } = req.body;

    if (!itemId || !buyerName || !buyerPhone || !deliveryAddress) {
      return sendError(res, 'VALIDATION_FAILED', 'Fields itemId, buyerName, buyerPhone, deliveryAddress are required');
    }

    const page = await ConnectPage.findById(pageId);
    if (!page || page.status === 'archived') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Community page not found');
    }

    if (!(await canAccessConnectAudience(page, userId))) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Follow this community to purchase');
    }

    const item = page.buyItems.id(itemId);
    if (!item || !item.active) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Item not found or is inactive');
    }

    const user = await (require('../models/User')).findById(userId).select('fullName email phone username').lean();
    if (!user) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'User not found');
    }

    const currency = page.subscriptionCurrency || 'INR';
    const existingPending = await Order.findOne({
      userId,
      connectPageId: pageId,
      itemId: item._id,
      paymentStatus: 'pending',
    }).sort({ createdAt: -1 });
    if (existingPending?.paymentSessionId) {
      return sendSuccess(res, 200, 'Existing payment order found', {
        orderId: existingPending._id,
        cashfreeOrderId: existingPending.cashfreeOrderId,
        paymentSessionId: existingPending.paymentSessionId,
        amount: existingPending.price,
        currency: existingPending.currency,
        cashfreeEnvironment: existingPending.cashfreeEnvironment,
        itemName: existingPending.itemName,
        idempotent: true,
      });
    }
    const ts = Date.now();
    const cashfreeOrderId = `item_ord_${userId}_${ts}`;

    // Build return URL
    const webBase = (process.env.WEB_FRONTEND_URL || process.env.FRONTEND_URL || '').trim().replace(/\/$/, '');
    const apiBase = (process.env.API_BASE_URL || '').trim().replace(/\/$/, '');
    let returnUrl = `${apiBase}/api/v1/connect/order/return?pageId=${encodeURIComponent(pageId)}`;
    if (webBase) {
      returnUrl = `${webBase}/connect/page/${pageId}?order_return=1`;
    }

    // Create Cashfree order
    const cfResult = await cashfreeService.createOrder({
      orderId: cashfreeOrderId,
      amount: item.price,
      currency,
      customer: {
        id: userId.toString(),
        name: user.fullName || user.username || 'User',
        email: user.email || `${user.username}@taatom.app`,
        phone: user.phone || buyerPhone || '9999999999',
      },
      returnUrl,
      orderNote: `${item.name} - ${page.name}`,
    });

    // Save a pending order in DB
    const order = new Order({
      userId,
      connectPageId: pageId,
      itemId: item._id,
      itemName: item.name,
      price: item.price,
      currency,
      buyerName: buyerName.trim(),
      buyerPhone: buyerPhone.trim(),
      deliveryAddress: deliveryAddress.trim(),
      cashfreeOrderId: cfResult.orderId,
      paymentSessionId: cfResult.paymentSessionId,
      cashfreeEnvironment: (process.env.CASHFREE_ENV || 'sandbox').toLowerCase() === 'production' ? 'production' : 'sandbox',
      paymentStatus: 'pending',
      deliveryStatus: 'pending',
    });
    try {
      await order.save();
    } catch (saveErr) {
      if (saveErr?.code === 11000) {
        const raced = await Order.findOne({
          userId,
          connectPageId: pageId,
          itemId: item._id,
          paymentStatus: 'pending',
        }).sort({ createdAt: -1 });
        if (raced) {
          return sendSuccess(res, 200, 'Existing payment order found', {
            orderId: raced._id,
            cashfreeOrderId: raced.cashfreeOrderId,
            paymentSessionId: raced.paymentSessionId,
            amount: raced.price,
            currency: raced.currency,
            cashfreeEnvironment: raced.cashfreeEnvironment,
            itemName: raced.itemName,
            idempotent: true,
          });
        }
      }
      throw saveErr;
    }

    return sendSuccess(res, 201, 'Payment order created', {
      orderId: order._id,
      cashfreeOrderId: cfResult.orderId,
      paymentSessionId: cfResult.paymentSessionId,
      amount: item.price,
      currency,
      cashfreeEnvironment: order.cashfreeEnvironment,
      itemName: item.name,
    });
  } catch (error) {
    logger.error('Error creating buy order:', error);
    return sendError(res, 'SERVER_ERROR', error.message || 'Failed to create payment order');
  }
};

/**
 * Verify and complete a buy item payment after Cashfree SDK callback.
 * POST /api/v1/connect/page/:pageId/buy-verify
 */
const verifyBuyOrder = async (req, res) => {
  try {
    const { pageId } = req.params;
    const userId = req.user._id;
    const { orderId, cashfreeOrderId, cashfreePaymentId } = req.body;

    if (!orderId && !cashfreeOrderId) {
      return sendError(res, 'VALIDATION_FAILED', 'orderId or cashfreeOrderId is required');
    }

    // Find order
    const query = orderId
      ? { _id: orderId, userId, connectPageId: pageId }
      : { cashfreeOrderId, userId, connectPageId: pageId };
    const order = await Order.findOne(query);
    if (!order) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Order not found');
    }

    if (order.paymentStatus === 'paid') {
      return sendSuccess(res, 200, 'Order already verified', { order });
    }

    // Optionally verify with Cashfree (best-effort — don't fail if Cashfree is unreachable)
    let cfVerified = false;
    if (cashfreeService.isCashfreeConfigured()) {
      try {
        const cfOrder = await cashfreeService.getOrderStatus(order.cashfreeOrderId);
        const cfStatus = String(cfOrder?.order_status || '').toUpperCase();
        cfVerified = cfStatus === 'PAID';
      } catch (cfErr) {
        logger.warn('Cashfree order status check failed (non-blocking):', cfErr.message);
        // If Cashfree is unreachable, trust the SDK callback
        cfVerified = true;
      }
    } else {
      // Cashfree not configured (dev/sandbox without creds) — trust SDK
      cfVerified = true;
    }

    if (!cfVerified) {
      return sendError(res, 'PAYMENT_FAILED', 'Payment has not been completed for this order');
    }

    order.paymentStatus = 'paid';
    if (cashfreePaymentId) order.cashfreePaymentId = cashfreePaymentId;
    await order.save();

    return sendSuccess(res, 200, 'Payment verified and order confirmed', { order });
  } catch (error) {
    logger.error('Error verifying buy order:', error);
    return sendError(res, 'SERVER_ERROR', error.message || 'Failed to verify payment');
  }
};

/**
 * Get orders for a page (page owner only)
 * GET /api/v1/connect/page/:pageId/orders
 */
const getPageOrders = async (req, res) => {
  try {
    const { pageId } = req.params;
    const userId = req.user._id;

    const page = await ConnectPage.findById(pageId).select('userId');
    if (!page) return sendError(res, 'RESOURCE_NOT_FOUND', 'Page not found');
    if (page.userId.toString() !== userId.toString()) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the page owner can view orders');
    }

    const orders = await Order.find({ connectPageId: pageId })
      .populate('userId', 'username fullName profilePic')
      .sort({ createdAt: -1 })
      .lean();

    return sendSuccess(res, 200, 'Orders fetched', { orders });
  } catch (error) {
    logger.error('Error fetching page orders:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch orders');
  }
};


module.exports = {
  // CRUD
  createPage,
  getMyPages,
  getPageDetail,
  updatePage,
  deletePage,
  // Discovery
  getCommunities,
  getConnectPages,
  searchByName,
  findUsers,
  // Follow
  followPage,
  unfollowPage,
  acceptFollowRequest,
  rejectFollowRequest,
  archivePage,
  unarchivePage,
  getFollowing,
  getArchived,
  getPageFollowers,
  // Content
  updateWebsiteContent,
  getWebsiteContent,
  updateSubscriptionContent,
  getSubscriptionContent,
  uploadContentImage,
  // Views
  recordView,
  // Analytics
  getPageAnalytics,
  // Geo
  getCountries,
  getLanguages,
  // Shared helpers used by SuperAdmin routes
  sanitizeContentBlocks,
  normalizeColor,
  // Buy Items (Cashfree one-time payment)
  createBuyOrder,
  verifyBuyOrder,
  getPageOrders,
};

