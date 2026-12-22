const mongoose = require('mongoose');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Post = require('../models/Post');
const Like = require('../models/Like');
const User = require('../models/User');
const Follow = require('../models/Follow');
const { sendSuccess, sendError } = require('../utils/errorCodes');
const logger = require('../utils/logger');
const { getRequestHost } = require('../utils/requestHost');
const { buildMediaKey, uploadObject, getDownloadUrl } = require('../services/storage');
const {
  generateSignedUrl,
  extractStorageKeyFromUrl,
  resolveProfilePic,
} = require('../services/mediaService');
const { buildLongVideoAdSchedule } = require('../services/longVideoAdSchedule');
const { findRecentAdShown, LONG_VIDEO_VIEW_WINDOW_MS } = require('../services/viewWindow');
const { deleteCache, deleteCacheByPattern, CacheKeys } = require('../utils/cache');
const { cascadeDeletePost } = require('../utils/cascadeDelete');
const { readClientRequestId } = require('../utils/clientRequestId');
const { getFollowers } = require('../utils/socketBus');
const { getIO } = require('../socket');
const {
  getAllowedPostAuthorIds,
  getBidirectionalBlockedIds,
} = require('./postController');

const LONG_VIDEO = 'long_video';
const MAX_DURATION_SECONDS = 60 * 60;
const MAX_FILE_BYTES = 500 * 1024 * 1024;
/** Long-form playback needs longer than the default 15m short TTL. */
const LONG_VIDEO_URL_TTL_SECONDS = 4 * 60 * 60;

function toAuthorObjectIds(ids) {
  return (ids || [])
    .filter((id) => mongoose.Types.ObjectId.isValid(id))
    .map((id) => (id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(id)));
}

/** Same rule as posts/shorts: public always; followers/private only for followers (and the owner). */
async function canViewerSeeAuthorContent(authorId, viewerId) {
  if (!authorId) return false;
  const authorStr = String(authorId);
  const viewerStr = viewerId ? String(viewerId) : null;
  if (viewerStr && viewerStr === authorStr) return true;

  const author = await User.findById(authorId)
    .select('settings.privacy.profileVisibility blockedUsers')
    .lean();
  if (!author) return false;

  if (viewerStr) {
    const viewer = await User.findById(viewerId).select('blockedUsers').lean();
    const authorBlocked = (author.blockedUsers || []).map((b) =>
      typeof b === 'object' && b?._id ? String(b._id) : String(b)
    );
    const viewerBlocked = (viewer?.blockedUsers || []).map((b) =>
      typeof b === 'object' && b?._id ? String(b._id) : String(b)
    );
    if (authorBlocked.includes(viewerStr) || viewerBlocked.includes(authorStr)) {
      return false;
    }
  }

  const visibility = author.settings?.privacy?.profileVisibility || 'public';
  if (visibility === 'public') return true;
  if (!viewerStr) return false;
  return !!(await Follow.exists({ follower: viewerId, following: authorId }));
}

function isHlsStorageKey(key) {
  return typeof key === 'string' && key.endsWith('index.m3u8');
}

function serializeLongVideo(doc, { liked = false, includeComments = false } = {}) {
  const o = typeof doc.toObject === 'function' ? doc.toObject({ virtuals: true }) : { ...doc };
  const durationSeconds = o.durationSeconds ?? null;
  const schedule =
    durationSeconds != null ? buildLongVideoAdSchedule(durationSeconds) : { slots: [] };
  const comments = Array.isArray(o.comments) ? o.comments : [];
  const payload = {
    _id: o._id,
    type: LONG_VIDEO,
    caption: o.caption || '',
    title: o.caption || '',
    durationSeconds,
    thumbnailUrl: o.thumbnailUrl || null,
    thumbnailAspectRatio: o.thumbnailAspectRatio || null,
    imageUrl: o.thumbnailUrl || o.imageUrl || null,
    mediaUrl: o.videoUrl || o.mediaUrl || o.thumbnailUrl || o.imageUrl || null,
    videoUrl: o.videoUrl || null,
    storageKey: o.storageKey || null,
    storageKeys: o.storageKeys || [],
    source: o.source || 'upload',
    // Raw uploads are playable immediately; hydrate may flip false only for
    // legacy TranscodeJobs still in flight.
    playbackReady: true,
    isActive: o.isActive !== false,
    displayOrder: o.displayOrder || 0,
    likesCount: o.likesCount || 0,
    sharesCount: o.sharesCount || 0,
    views: o.views || 0,
    viewsCount: o.views || 0,
    commentsCount: comments.length || o.commentsCount || 0,
    commentsDisabled: !!o.commentsDisabled,
    user: o.user,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    liked,
    isLiked: liked,
    adSchedule: schedule,
    communityEventId: o.communityEventId || null,
    connectPageId: o.connectPageId || null,
    communityEventTitle: o.communityEventTitle || null,
    communityPageName: o.communityPageName || null,
    isCommunityEventEntry: !!(o.communityEventId),
  };
  if (includeComments) {
    payload.comments = comments.map((c) => ({
      _id: c._id,
      text: c.text || '',
      createdAt: c.createdAt,
      user: c.user
        ? {
            _id: c.user._id || c.user,
            fullName: c.user.fullName || c.user.username || 'Traveler',
            username: c.user.username || '',
            profilePic: c.user.profilePic || '',
            profilePicStorageKey: c.user.profilePicStorageKey || null,
          }
        : { _id: '', fullName: 'Traveler', username: '', profilePic: '' },
    }));
  }
  return payload;
}

function pickVideoStorageKey(doc) {
  if (doc?.storageKey && typeof doc.storageKey === 'string') return doc.storageKey;
  const keys = Array.isArray(doc?.storageKeys) ? doc.storageKeys : [];
  const videoKey = keys.find(
    (k) =>
      k &&
      typeof k === 'string' &&
      !/\.(jpe?g|png|webp|gif)$/i.test(k)
  );
  if (videoKey) return videoKey;
  return extractStorageKeyFromUrl(doc?.videoUrl) || null;
}

function pickThumbStorageKey(doc) {
  const keys = Array.isArray(doc?.storageKeys) ? doc.storageKeys : [];
  const thumbKey = keys.find((k) => k && typeof k === 'string' && /\.(jpe?g|png|webp|gif)$/i.test(k));
  if (thumbKey) return thumbKey;
  return (
    extractStorageKeyFromUrl(doc?.thumbnailUrl) ||
    extractStorageKeyFromUrl(doc?.imageUrl) ||
    null
  );
}

function getLongVideoHlsProxyUrl(postId, req) {
  if (!req || !postId) return null;
  const proto =
    (typeof req.headers?.['x-forwarded-proto'] === 'string' &&
      req.headers['x-forwarded-proto'].split(',')[0].trim()) ||
    req.protocol ||
    'http';
  const host = getRequestHost(req);
  if (!host) return null;
  return `${proto}://${host}/api/v1/shorts?hls=master&postId=${postId}&ext=.m3u8`;
}

/**
 * Fresh playback URLs for long videos.
 * - Progressive MP4 (default): fresh-sign the raw upload (no re-encode / color shift).
 * - HLS (legacy post-transcode only): use the shorts HLS proxy so .ts segments are reachable.
 * - playbackReady: false only while a legacy TranscodeJob is still pending/processing;
 *   new uploads stay raw and are ready immediately.
 */
async function hydrateLongVideoUrls(
  doc,
  { liked = false, req = null, includeComments = false, pendingTranscodeIds = null } = {}
) {
  const base = serializeLongVideo(doc, { liked, includeComments });
  const videoKey = pickVideoStorageKey(doc);
  const thumbKey = pickThumbStorageKey(doc);
  const hlsReady = isHlsStorageKey(videoKey) || isHlsStorageKey(doc?.storageKey);

  if (hlsReady) {
    const hlsUrl = getLongVideoHlsProxyUrl(doc._id, req);
    if (hlsUrl) {
      base.videoUrl = hlsUrl;
      base.mediaUrl = hlsUrl;
    } else {
      logger.warn('HLS long video missing request host for proxy URL', { id: base._id });
    }
    base.playbackReady = true;
  } else if (videoKey) {
    try {
      const fresh = await getDownloadUrl(videoKey, LONG_VIDEO_URL_TTL_SECONDS);
      if (fresh) {
        base.videoUrl = fresh;
        base.mediaUrl = fresh;
      }
    } catch (e) {
      logger.warn('Failed to sign long video URL', { id: base._id, videoKey, error: e.message });
      try {
        const fallback = await generateSignedUrl(videoKey, 'VIDEO');
        if (fallback) {
          base.videoUrl = fallback;
          base.mediaUrl = fallback;
        }
      } catch {
        /* keep stored */
      }
    }

    let inflight = false;
    if (pendingTranscodeIds instanceof Set) {
      inflight = pendingTranscodeIds.has(String(doc._id));
    } else {
      try {
        const TranscodeJob = mongoose.model('TranscodeJob');
        inflight = !!(await TranscodeJob.exists({
          post: doc._id,
          status: { $in: ['pending', 'processing'] },
        }));
      } catch (e) {
        logger.warn('Failed to check long video transcode job', { id: base._id, error: e.message });
      }
    }
    base.playbackReady = !inflight;
  } else {
    base.playbackReady = false;
  }

  if (thumbKey) {
    try {
      const thumb = await generateSignedUrl(thumbKey, 'IMAGE');
      if (thumb) {
        base.thumbnailUrl = thumb;
        base.imageUrl = thumb;
      }
    } catch (e) {
      logger.warn('Failed to sign long video thumbnail', { id: base._id, thumbKey, error: e.message });
    }
  }

  if (base.user) {
    try {
      const pic = await resolveProfilePic(base.user);
      base.user = { ...base.user, profilePic: pic || base.user.profilePic || '' };
    } catch {
      /* ignore */
    }
  }

  if (includeComments && Array.isArray(base.comments) && base.comments.length) {
    await Promise.all(
      base.comments.map(async (comment) => {
        if (!comment?.user) return;
        try {
          const pic = await resolveProfilePic(comment.user);
          comment.user.profilePic = pic || comment.user.profilePic || '';
        } catch {
          /* ignore */
        }
      })
    );
    const viewerId = req?.user?._id || null;
    base.comments = Post.decorateCommentsForViewer(base.comments, viewerId);
  }

  return base;
}

async function hydrateLongVideoList(rows, likedSet, req) {
  let pendingTranscodeIds = new Set();
  try {
    const ids = (rows || []).map((r) => r._id).filter(Boolean);
    if (ids.length > 0) {
      const TranscodeJob = mongoose.model('TranscodeJob');
      const pending = await TranscodeJob.find({
        post: { $in: ids },
        status: { $in: ['pending', 'processing'] },
      })
        .select('post')
        .lean();
      pendingTranscodeIds = new Set(pending.map((j) => String(j.post)));
    }
  } catch (e) {
    logger.warn('Failed to batch-load pending long video transcode jobs:', e.message);
  }

  return Promise.all(
    rows.map((r) =>
      hydrateLongVideoUrls(r, {
        liked: likedSet ? likedSet.has(String(r._id)) : false,
        req,
        pendingTranscodeIds,
      })
    )
  );
}

async function probeDurationSeconds(buffer, ext = 'mp4') {
  let ffmpeg;
  try {
    ffmpeg = require('fluent-ffmpeg');
    try {
      const ffprobeInstaller = require('@ffprobe-installer/ffprobe');
      ffmpeg.setFfprobePath(ffprobeInstaller.path);
    } catch {
      /* system ffprobe */
    }
  } catch {
    return null;
  }

  const tmp = path.join(os.tmpdir(), `taatom-lv-${crypto.randomBytes(8).toString('hex')}.${ext}`);
  try {
    fs.writeFileSync(tmp, buffer);
    const meta = await new Promise((resolve, reject) => {
      ffmpeg.ffprobe(tmp, (err, data) => (err ? reject(err) : resolve(data)));
    });
    const sec = meta?.format?.duration;
    return Number.isFinite(sec) ? Math.round(sec) : null;
  } catch (e) {
    logger.warn('probeDurationSeconds failed:', e.message);
    return null;
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* ignore */
    }
  }
}

/** POST /api/v1/long-videos — approved creators, or event-scoped (body.eventId) bypass */
async function createLongVideoUpload(req, res) {
  let videoStorageKey;
  try {
    const {
      resolveEventCompetitionUploadContext,
      communityFieldsFromEventCtx,
      createEventCompetitionSubmission,
    } = require('../utils/communityEventUpload');

    const clientRequestId = readClientRequestId(req);
    if (clientRequestId) {
      const existing = await Post.findOne({ user: req.user._id, clientRequestId });
      if (existing) {
        const serialized = await hydrateLongVideoUrls(existing, { req });
        return sendSuccess(res, 200, 'Long video already uploaded', {
          video: serialized,
          post: serialized,
          idempotent: true,
        });
      }
    }

    const eventIdRaw = (req.body?.eventId || req.query?.eventId || '').toString().trim();
    let eventCtx = null;
    if (eventIdRaw) {
      eventCtx = await resolveEventCompetitionUploadContext(
        eventIdRaw,
        req.user._id,
        'long_video'
      );
      if (!eventCtx.ok) {
        return sendError(res, eventCtx.error[0], eventCtx.error[1]);
      }
    } else {
      const user = await User.findById(req.user._id).select('videoCreatorStatus');
      if (!user || user.videoCreatorStatus !== 'approved') {
        return sendError(res, 'BIZ_7002', 'Only approved video creators can upload long videos');
      }
    }

    const videoFile =
      (req.files && Array.isArray(req.files.video) && req.files.video[0]) || req.file;
    const imageFile =
      (req.files && Array.isArray(req.files.image) && req.files.image[0]) || null;

    if (!videoFile?.buffer?.length) {
      return sendError(res, 'FILE_4001', 'Please upload a video');
    }
    if (videoFile.buffer.length > MAX_FILE_BYTES) {
      return sendError(res, 'FILE_4002', 'Video exceeds 500 MB limit');
    }

    const caption = (req.body?.caption || req.body?.title || '').toString().trim().slice(0, 1000);
    const clientDuration = Number(req.body?.durationSeconds);
    const ext = (videoFile.originalname || 'video.mp4').split('.').pop() || 'mp4';

    let durationSeconds = await probeDurationSeconds(videoFile.buffer, ext);
    if (durationSeconds == null && Number.isFinite(clientDuration) && clientDuration > 0) {
      durationSeconds = Math.round(clientDuration);
    }
    if (durationSeconds != null && durationSeconds > MAX_DURATION_SECONDS) {
      return sendError(res, 'VAL_2001', 'Video cannot exceed 60 minutes');
    }

    const postId = new mongoose.Types.ObjectId();
    videoStorageKey = `long_videos/raw/${postId}.${ext}`;

    const uploadResult = await uploadObject(
      videoFile.buffer,
      videoStorageKey,
      videoFile.mimetype || 'video/mp4'
    );
    if (!uploadResult?.url) {
      return sendError(res, 'FILE_4004', 'Video upload failed');
    }

    let thumbnailUrl = '';
    let thumbnailStorageKey = null;
    if (imageFile?.buffer?.length) {
      try {
        const thumbExt = (imageFile.originalname || 'thumb.jpg').split('.').pop() || 'jpg';
        thumbnailStorageKey = buildMediaKey({
          type: 'long_video',
          userId: req.user._id.toString(),
          filename: `thumb_${imageFile.originalname || 'thumb'}`,
          extension: thumbExt,
        });
        const thumbResult = await uploadObject(
          imageFile.buffer,
          thumbnailStorageKey,
          imageFile.mimetype || 'image/jpeg'
        );
        thumbnailUrl = thumbResult.url || '';
      } catch (e) {
        logger.warn('Long video thumbnail upload failed:', e.message);
      }
    }

    const storageKeys = [videoStorageKey];
    if (thumbnailStorageKey) storageKeys.push(thumbnailStorageKey);

    const requestedThumbRatio = Number(req.body?.thumbnailAspectRatio);
    const thumbnailAspectRatio =
      thumbnailUrl && Number.isFinite(requestedThumbRatio) && requestedThumbRatio >= 0.5 && requestedThumbRatio <= 2.5
        ? Math.round(requestedThumbRatio * 10000) / 10000
        : undefined;

    const communityFields = eventCtx ? communityFieldsFromEventCtx(eventCtx) : {};

    let post;
    try {
    post = await Post.create({
      _id: postId,
      user: req.user._id,
      clientRequestId: clientRequestId || undefined,
      type: LONG_VIDEO,
      caption,
      source: 'upload',
      durationSeconds: durationSeconds ?? null,
      thumbnailUrl: thumbnailUrl || undefined,
      thumbnailAspectRatio,
      imageUrl: thumbnailUrl || undefined,
      videoUrl: uploadResult.url,
      storageKey: videoStorageKey,
      storageKeys,
      isActive: true,
      status: 'active',
      location: {
        address: (req.body?.address || (eventCtx ? 'Event entry' : 'Videos')).toString().slice(0, 200),
        coordinates: { latitude: 0, longitude: 0 },
      },
      ...communityFields,
    });
    } catch (createErr) {
      if (createErr?.code === 11000 && clientRequestId) {
        const raced = await Post.findOne({ user: req.user._id, clientRequestId });
        if (raced) {
          const serialized = await hydrateLongVideoUrls(raced, { req });
          return sendSuccess(res, 200, 'Long video already uploaded', {
            video: serialized,
            post: serialized,
            idempotent: true,
          });
        }
      }
      throw createErr;
    }

    // Ensure legacy YouTube unique index never sees nulls on upload posts
    if (post.youtubeVideoId == null || post.youtubeUrl == null || post.youtubeChannelTitle == null) {
      await Post.updateOne(
        { _id: post._id },
        { $unset: { youtubeVideoId: 1, youtubeUrl: 1, youtubeChannelTitle: 1 } }
      );
      post.youtubeVideoId = undefined;
      post.youtubeUrl = undefined;
      post.youtubeChannelTitle = undefined;
    }

    let submission = null;
    if (eventCtx) {
      submission = await createEventCompetitionSubmission(eventCtx, req.user._id, post._id);
    }

    // Keep long videos as the raw upload. HLS re-encode (scale / yuv420p / CRF)
    // was shifting colors vs the source file; shorts still use that pipeline.

    try {
      deleteCacheByPattern('posts:*');
      deleteCacheByPattern(`user:${req.user._id}:posts:*`);
    } catch {
      /* ignore */
    }

    const serialized = await hydrateLongVideoUrls(post, { req });
    if (eventCtx) {
      serialized.communityEventId = eventCtx.event._id;
      serialized.connectPageId = eventCtx.event.connectPageId;
      serialized.communityEventTitle = communityFields.communityEventTitle;
      serialized.communityPageName = communityFields.communityPageName;
      serialized.isCommunityEventEntry = true;
    }
    return sendSuccess(
      res,
      201,
      eventCtx ? 'Event long video uploaded and entered' : 'Long video uploaded',
      {
        video: serialized,
        post: serialized,
        submission: submission
          ? { _id: submission._id, eventId: submission.eventId, status: submission.status }
          : null,
        eventEntry: !!eventCtx,
      }
    );
  } catch (error) {
    logger.error('createLongVideoUpload error:', error);
    return sendError(res, 'SRV_6001', 'Failed to upload long video');
  }
}

async function listLongVideos(req, res) {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 15, 1), 50);
    const skip = (page - 1) * limit;
    const viewerId = req.user?._id || null;

    // Match posts/shorts feed: only creators the viewer is allowed to see.
    let [allowedAuthorIds, blockedIds] = await Promise.all([
      getAllowedPostAuthorIds(viewerId),
      viewerId ? getBidirectionalBlockedIds(viewerId) : Promise.resolve([]),
    ]);
    if (blockedIds.length) {
      const blockedSet = new Set(blockedIds.map((id) => String(id)));
      allowedAuthorIds = allowedAuthorIds.filter((id) => !blockedSet.has(String(id)));
    }
    const authorIds = toAuthorObjectIds(allowedAuthorIds);
    // Empty $in would match everything in Mongo; use a never-matching id instead.
    const userFilter =
      authorIds.length > 0
        ? { $in: authorIds }
        : { $in: [new mongoose.Types.ObjectId()] };

    const match = {
      type: LONG_VIDEO,
      source: 'upload',
      isActive: true,
      isHidden: { $ne: true },
      status: { $nin: ['removed', 'failed'] },
      user: userFilter,
    };

    const [rows, total] = await Promise.all([
      Post.find(match)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('user', 'username fullName profilePic profilePicStorageKey')
        .lean({ virtuals: true }),
      Post.countDocuments(match),
    ]);

    let likedSet = new Set();
    if (req.user?._id && rows.length) {
      const likes = await Like.find({
        user: req.user._id,
        post: { $in: rows.map((r) => r._id) },
      })
        .select('post')
        .lean();
      likedSet = new Set(likes.map((l) => String(l.post)));
    }

    const videos = await hydrateLongVideoList(rows, likedSet, req);

    return sendSuccess(res, 200, 'Videos feed fetched', {
      videos,
      posts: videos,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
        hasMore: skip + rows.length < total,
      },
    });
  } catch (error) {
    logger.error('listLongVideos error:', error);
    return sendError(res, 'SRV_6001', 'Failed to fetch Videos feed');
  }
}

async function getLongVideo(req, res) {
  try {
    const post = await Post.findOne({
      _id: req.params.id,
      type: LONG_VIDEO,
      isActive: true,
      isHidden: { $ne: true },
      status: { $nin: ['removed', 'failed'] },
    })
      .populate('user', 'username fullName profilePic profilePicStorageKey')
      .populate('comments.user', 'username fullName profilePic profilePicStorageKey')
      .lean({ virtuals: true });

    if (!post) {
      return sendError(res, 'RES_3001', 'Video not found');
    }

    const authorId = post.user?._id || post.user;
    const allowed = await canViewerSeeAuthorContent(authorId, req.user?._id);
    if (!allowed) {
      return sendError(res, 'AUTH_1006', 'This video is not available');
    }

    // Views are counted by the watch screen's post_view event (one per viewer per 8h window), not per fetch.
    const [likedDoc, recentAdShown] = await Promise.all([
      req.user?._id ? Like.exists({ user: req.user._id, post: post._id }) : null,
      req.user?._id
        ? findRecentAdShown({
            postId: String(post._id),
            userId: req.user._id,
            windowMs: LONG_VIDEO_VIEW_WINDOW_MS,
          })
        : null,
    ]);
    const liked = !!likedDoc;

    const video = await hydrateLongVideoUrls(post, { liked, req, includeComments: true });
    // Ads are paced to one break set per viewer per video every 8h — but only once an ad was
    // actually shown. Merely opening / viewing the video (or an ad that failed to load) must
    // not consume the window, otherwise the viewer silently never sees the pre-roll.
    if (recentAdShown) {
      video.adSchedule = {
        ...video.adSchedule,
        slots: [],
        adsSuppressedUntil: new Date(
          new Date(recentAdShown.timestamp).getTime() + LONG_VIDEO_VIEW_WINDOW_MS
        ).toISOString(),
      };
    }
    return sendSuccess(res, 200, 'Video fetched', { video, post: video });
  } catch (error) {
    logger.error('getLongVideo error:', error);
    return sendError(res, 'SRV_6001', 'Failed to fetch video');
  }
}

/** GET /api/v1/long-videos/user/:userId */
async function listUserLongVideos(req, res) {
  try {
    const userId = req.params.userId;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return sendError(res, 'VAL_2001', 'Invalid user id');
    }
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 15, 1), 50);
    const skip = (page - 1) * limit;
    const emptyPage = {
      videos: [],
      posts: [],
      pagination: { page, limit, total: 0, totalPages: 1, hasMore: false },
    };

    const owner = await User.findById(userId)
      .select('settings.privacy.profileVisibility blockedUsers')
      .lean();
    if (!owner) {
      return sendError(res, 'RES_3002', 'User not found');
    }
    const isOwnProfile = req.user ? String(req.user._id) === String(userId) : false;
    if (!isOwnProfile) {
      const allowed = await canViewerSeeAuthorContent(userId, req.user?._id);
      if (!allowed) {
        return sendSuccess(res, 200, 'User videos fetched', emptyPage);
      }
    }

    const match = {
      type: LONG_VIDEO,
      source: 'upload',
      user: userId,
      isActive: true,
      isHidden: { $ne: true },
      status: { $nin: ['removed', 'failed'] },
    };

    const [rows, total] = await Promise.all([
      Post.find(match)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('user', 'username fullName profilePic')
        .lean({ virtuals: true }),
      Post.countDocuments(match),
    ]);

    const videos = await hydrateLongVideoList(rows, null, req);
    return sendSuccess(res, 200, 'User videos fetched', {
      videos,
      posts: videos,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
        hasMore: skip + rows.length < total,
      },
    });
  } catch (error) {
    logger.error('listUserLongVideos error:', error);
    return sendError(res, 'SRV_6001', 'Failed to fetch user videos');
  }
}

async function listLongVideosAdmin(req, res) {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const skip = (page - 1) * limit;
    const q = (req.query.q || req.query.search || '').trim();
    const activeFilter = req.query.isActive;

    const match = { type: LONG_VIDEO, source: 'upload' };
    if (activeFilter === 'true' || activeFilter === true) match.isActive = true;
    if (activeFilter === 'false' || activeFilter === false) match.isActive = false;
    if (q) {
      match.caption = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    }

    const [rows, total] = await Promise.all([
      Post.find(match)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .populate('user', 'username fullName profilePic email')
        .lean({ virtuals: true }),
      Post.countDocuments(match),
    ]);

    return sendSuccess(res, 200, 'Long videos fetched', {
      videos: await hydrateLongVideoList(rows, null, req),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (error) {
    logger.error('listLongVideosAdmin error:', error);
    return sendError(res, 'SRV_6001', 'Failed to fetch long videos');
  }
}

async function getLongVideoAdmin(req, res) {
  try {
    const post = await Post.findOne({ _id: req.params.id, type: LONG_VIDEO })
      .populate('user', 'username fullName profilePic email')
      .lean({ virtuals: true });
    if (!post) return sendError(res, 'RES_3001', 'Long video not found');
    return sendSuccess(res, 200, 'Long video fetched', {
      video: await hydrateLongVideoUrls(post, { req }),
    });
  } catch (error) {
    logger.error('getLongVideoAdmin error:', error);
    return sendError(res, 'SRV_6001', 'Failed to fetch long video');
  }
}

async function updateLongVideo(req, res) {
  try {
    const post = await Post.findOne({ _id: req.params.id, type: LONG_VIDEO });
    if (!post) return sendError(res, 'RES_3001', 'Long video not found');

    if (req.body.title !== undefined || req.body.caption !== undefined) {
      post.caption = (req.body.title ?? req.body.caption ?? '').toString().trim();
    }
    if (req.body.isActive !== undefined) {
      const active = !(req.body.isActive === false || req.body.isActive === 'false');
      post.isActive = active;
      if (!active) post.status = 'removed';
      else if (post.status === 'removed') post.status = 'active';
    }
    await post.save();
    return sendSuccess(res, 200, 'Long video updated', {
      video: await hydrateLongVideoUrls(post, { req }),
    });
  } catch (error) {
    logger.error('updateLongVideo error:', error);
    return sendError(res, 'SRV_6001', 'Failed to update long video');
  }
}

/**
 * Permanently remove a long video: storage objects, related records, pending transcode, then the post.
 */
async function removeLongVideoPermanently(post) {
  const postId = post._id;
  const ownerId = post.user.toString();

  try {
    await mongoose.model('TranscodeJob').deleteMany({ post: postId });
  } catch (e) {
    logger.warn('Failed to clear transcode jobs for deleted long video', { postId: String(postId), error: e.message });
  }

  await cascadeDeletePost(postId, post);
  await Post.findByIdAndDelete(postId);

  deleteCache(CacheKeys.post(String(postId))).catch(() => {});
  deleteCacheByPattern('posts:*');
  deleteCacheByPattern(`user:${ownerId}:posts:*`);

  const io = getIO();
  if (io) {
    const nsp = io.of('/app');
    const followers = await getFollowers(ownerId).catch(() => []);
    const audience = [ownerId, ...followers];
    nsp.emitInvalidateFeed(audience);
    nsp.emitInvalidateProfile(ownerId);
    nsp.emitEvent('post:deleted', audience, { postId });
  }
}

/** DELETE /api/v1/long-videos/:id — the creator deletes their own video */
async function deleteOwnLongVideo(req, res) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return sendError(res, 'RES_3001', 'Long video not found');
    }
    const post = await Post.findOne({ _id: req.params.id, type: LONG_VIDEO });
    if (!post) return sendError(res, 'RES_3001', 'Long video not found');
    if (post.user.toString() !== req.user._id.toString()) {
      return sendError(res, 'AUTH_1006', 'You can only delete your own videos');
    }

    await removeLongVideoPermanently(post);
    logger.info(`Long video ${post._id} deleted by owner ${req.user._id}`);
    return sendSuccess(res, 200, 'Video deleted', { id: post._id });
  } catch (error) {
    logger.error('deleteOwnLongVideo error:', error);
    return sendError(res, 'SRV_6001', 'Failed to delete video');
  }
}

/** DELETE /api/v1/superadmin/long-videos/:id — permanent removal by an admin */
async function deleteLongVideo(req, res) {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return sendError(res, 'RES_3001', 'Long video not found');
    }
    const post = await Post.findOne({ _id: req.params.id, type: LONG_VIDEO });
    if (!post) return sendError(res, 'RES_3001', 'Long video not found');

    await removeLongVideoPermanently(post);
    logger.info(`Long video ${post._id} deleted by admin ${req.superAdmin?._id || 'unknown'}`);

    if (typeof req.superAdmin?.logSecurityEvent === 'function') {
      Promise.resolve(
        req.superAdmin.logSecurityEvent('content_deleted', `Deleted long video: ${post._id}`, req.ip, req.get('User-Agent'), true)
      ).catch(() => {});
    }

    return sendSuccess(res, 200, 'Long video deleted', { id: post._id });
  } catch (error) {
    logger.error('deleteLongVideo error:', error);
    return sendError(res, 'SRV_6001', 'Failed to delete long video');
  }
}

module.exports = {
  createLongVideoUpload,
  listLongVideos,
  getLongVideo,
  listUserLongVideos,
  listLongVideosAdmin,
  getLongVideoAdmin,
  updateLongVideo,
  deleteLongVideo,
  deleteOwnLongVideo,
  serializeLongVideo,
};
