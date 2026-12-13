const mongoose = require('mongoose');
const Subscription = require('../models/Subscription');
const ConnectPage = require('../models/ConnectPage');
const User = require('../models/User');
const Notification = require('../models/Notification');
const cashfreeService = require('../services/cashfreeService');
const { sendNotificationToUser } = require('../utils/sendNotification');
const { sendError, sendSuccess } = require('../utils/errorCodes');
const logger = require('../utils/logger');

/**
 * Notify a Connect page owner that someone has activated a paid subscription
 * to their page. Fires the project's standard 3-channel pattern: DB record
 * (for the bell list) + push notification + Socket.io real-time event.
 *
 * Idempotent — uses `subscription.ownerNotifiedAt` to ensure the owner is
 * notified at most once per subscription, even if both the Cashfree webhook
 * and the status-poll fallback try to fire it.
 *
 * Never throws — notification failures must not roll back the subscription
 * activation. Errors are logged.
 */
const notifyOwnerOfSubscription = async (subscription) => {
  try {
    if (!subscription || subscription.ownerNotifiedAt) return;

    const [subscriber, page] = await Promise.all([
      User.findById(subscription.userId).select('fullName username profilePic').lean(),
      ConnectPage.findById(subscription.connectPageId).select('name category userId').lean(),
    ]);
    if (!subscriber || !page) {
      logger.warn('notifyOwnerOfSubscription: subscriber or page missing', {
        subscriptionId: subscription._id,
      });
      return;
    }

    const ownerId = page.userId;
    if (ownerId.toString() === subscriber._id.toString()) {
      // Owner subscribing to their own page is already blocked at the controller,
      // but defend in depth here so we never self-notify.
      return;
    }

    const isCommunity = page.category === 'community';
    const subscriberName = subscriber.fullName || subscriber.username || 'Someone';
    const verb = isCommunity ? 'purchased' : 'subscribed to';
    const title = isCommunity ? 'New purchase' : 'New subscriber';
    const body = `${subscriberName} ${verb} your page "${page.name}".`;

    const metadata = {
      connectPageId: subscription.connectPageId.toString(),
      connectPageName: page.name,
      subscriptionId: subscription._id.toString(),
      amount: subscription.amount,
      currency: subscription.currency || 'INR',
      isCommunity,
    };

    await Notification.createNotification({
      type: 'subscription_active',
      fromUser: subscriber._id,
      toUser: ownerId,
      metadata,
    });

    sendNotificationToUser({
      userId: ownerId.toString(),
      title,
      body,
      data: {
        type: 'subscription_active',
        entityId: subscription.connectPageId.toString(),
        connectPageId: subscription.connectPageId.toString(),
        senderId: subscriber._id.toString(),
        fromUserId: subscriber._id.toString(),
      },
    }).catch((err) => logger.error('Push notification failed for subscription_active:', err));

    // Real-time socket emit is handled by Notification.createNotification
    // itself now (backend/src/models/Notification.js) -- no manual emit
    // needed here.

    subscription.ownerNotifiedAt = new Date();
    await subscription.save();
  } catch (err) {
    logger.error('notifyOwnerOfSubscription failed:', err);
  }
};

/** Client SDK environment — must match server CASHFREE_ENV. */
function getCashfreeClientEnvironment() {
  return (process.env.CASHFREE_ENV || 'sandbox').toLowerCase() === 'production'
    ? 'production'
    : 'sandbox';
}

/**
 * Cashfree subscription checkout requires an HTTPS return_url (valid Referer).
 * Custom schemes (taatom://) cause hosted checkout to fail with "no referrer" on mobile.
 */
function buildSubscriptionReturnUrl(req, connectPageId) {
  const platform = (req.get('x-platform') || '').toLowerCase();
  const webBase = (process.env.WEB_FRONTEND_URL || process.env.FRONTEND_URL || '')
    .trim()
    .replace(/\/$/, '');
  const apiBase = (process.env.API_BASE_URL || '').trim().replace(/\/$/, '');

  if (platform === 'web' && webBase) {
    return `${webBase}/connect/page/${connectPageId}?subscription_return=1`;
  }

  if (apiBase) {
    return `${apiBase}/api/v1/connect/subscription/return?pageId=${encodeURIComponent(connectPageId)}`;
  }

  if (webBase) {
    return `${webBase}/connect/page/${connectPageId}?subscription_return=1`;
  }

  return `${process.env.APP_DEEP_LINK_BASE || 'taatom://'}connect/page/${connectPageId}?subscription_return=1`;
}

/**
 * GET/POST /api/v1/connect/subscription/return — Cashfree redirects here after mandate checkout.
 * Returns HTML that opens the app via deep link (works from in-app WebView and system browser).
 */
const subscriptionReturnRedirect = async (req, res) => {
  const pageId = req.query.pageId || req.body?.pageId;
  if (!pageId || !mongoose.Types.ObjectId.isValid(String(pageId))) {
    return res.status(400).send('Invalid page');
  }

  const deepLink = `${(process.env.APP_DEEP_LINK_BASE || 'taatom://').replace(/\/?$/, '/')}connect/page/${pageId}?subscription_return=1&optimistic_subscribed=1`;

  const html = `<!DOCTYPE html>
<html><head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Returning to Taatom</title>
<script>
  window.location.href = ${JSON.stringify(deepLink)};
  setTimeout(function() {
    document.getElementById('open').style.display = 'block';
  }, 1200);
</script>
</head>
<body style="font-family:system-ui;text-align:center;padding:48px 24px;">
<p>Payment complete. Returning to the app…</p>
<p id="open" style="display:none"><a href="${deepLink.replace(/"/g, '&quot;')}">Tap here if the app does not open</a></p>
</body></html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(html);
};

function isCashfreeNotConfiguredError(error) {
  return (
    error instanceof cashfreeService.CashfreeNotConfiguredError ||
    error?.code === 'CASHFREE_NOT_CONFIGURED'
  );
}

function isUnsupportedCurrencyError(error) {
  return (
    error instanceof cashfreeService.UnsupportedCurrencyError ||
    error?.code === 'CASHFREE_UNSUPPORTED_CURRENCY'
  );
}

// ─────────────────────────────────────────────
// Create Subscription (initiate payment)
// POST /api/v1/connect/subscribe
// ──���──────────────────────────────────────────

const createSubscription = async (req, res) => {
  try {
    const userId = req.user._id;
    const { connectPageId } = req.body;

    if (!connectPageId || !mongoose.Types.ObjectId.isValid(connectPageId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Valid connectPageId is required');
    }

    // Fetch the Connect page
    const page = await ConnectPage.findById(connectPageId);
    if (!page || page.status !== 'active') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Connect page not found');
    }

    // Cannot subscribe to own page
    if (page.userId.toString() === userId.toString()) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'You cannot subscribe to your own page');
    }

    // Audience gate: private/followers pages require an active Connect follow
    if (page.type === 'private' || page.type === 'followers') {
      const ConnectFollow = require('../models/ConnectFollow');
      const follow = await ConnectFollow.findOne({
        followerId: userId,
        connectPageId,
        status: 'active',
      }).select('_id').lean();
      if (!follow) {
        return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Follow this community before subscribing');
      }
    }

    // Must have subscription feature enabled and an approved price
    if (!page.features.subscription) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'This page does not have subscriptions enabled');
    }
    if (!page.subscriptionPrice || page.subscriptionPrice < 100) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'This page has not set a subscription price');
    }

    // Cashfree subscriptions only support INR. Reject upfront with a clear,
    // user-facing error rather than letting the gateway return an opaque failure.
    const pageCurrency = (page.subscriptionCurrency || cashfreeService.CASHFREE_SUBSCRIPTION_CURRENCY).toUpperCase();
    if (pageCurrency !== cashfreeService.CASHFREE_SUBSCRIPTION_CURRENCY) {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        `Subscriptions are currently only supported in ${cashfreeService.CASHFREE_SUBSCRIPTION_CURRENCY}. This page is set to ${pageCurrency}.`,
      );
    }

    // Check for existing active subscription
    const existingSub = await Subscription.findOne({
      userId,
      connectPageId,
      status: { $in: ['initialized', 'active'] }
    });
    if (existingSub && existingSub.status === 'active') {
      return sendError(res, 'RESOURCE_ALREADY_EXISTS', 'You already have an active subscription to this page');
    }

    // If there's an initialized but not completed subscription, reuse it or clean up
    if (existingSub && existingSub.status === 'initialized') {
      // Clean up stale initialized subscription (older than 30 minutes)
      const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000);
      if (existingSub.createdAt < thirtyMinAgo) {
        existingSub.status = 'expired';
        await existingSub.save();
      } else {
        // Return the existing session if still fresh
        return sendSuccess(res, 200, 'Existing subscription session found', {
          subscriptionId: existingSub._id,
          cashfreeSubscriptionId: existingSub.cashfreeSubscriptionId,
          paymentSessionId: existingSub.cashfreeSubscriptionSessionId,
          subscriptionSessionId: existingSub.cashfreeSubscriptionSessionId,
          amount: existingSub.amount,
          cashfreeEnvironment: getCashfreeClientEnvironment(),
        });
      }
    }

    // Fetch user details for Cashfree
    const user = await User.findById(userId).select('username email phone fullName');
    if (!user) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'User not found');
    }

    // Cashfree requires customer_phone in the API payload. Use the user's
    // phone if available, otherwise fall back to a valid placeholder.
    // The User model doesn't currently have a phone field, so the fallback
    // covers the common case until phone collection is added.
    const normalizedPhone = typeof user.phone === 'string' && user.phone.trim()
      ? user.phone.trim()
      : '9999999999';

    // Ensure Cashfree plan exists for this page.
    // Cashfree caps plan_name at 40 chars; cashfreeService truncates defensively,
    // but we use a short suffix so the displayed name stays readable for typical page names.
    const planId = `taatom_connect_${connectPageId}`;
    let plan = await cashfreeService.getPlan(planId);
    if (!plan) {
      plan = await cashfreeService.createPlan({
        planId,
        planName: `${page.name} - Monthly`,
        amount: page.subscriptionPrice,
        currency: pageCurrency,
      });
    }

    // Generate unique subscription ID
    const timestamp = Date.now();
    const cashfreeSubId = `sub_${userId}_${connectPageId}_${timestamp}`;

    const returnUrl = buildSubscriptionReturnUrl(req, connectPageId);

    // Create subscription on Cashfree
    const cashfreeResult = await cashfreeService.createSubscription({
      subscriptionId: cashfreeSubId,
      planId,
      authorizationAmount: page.subscriptionPrice,
      currency: pageCurrency,
      customer: {
        id: userId.toString(),
        email: user.email || `${user.username}@taatom.app`,
        phone: normalizedPhone,
        name: user.fullName || user.username,
      },
      returnUrl,
    });

    // Save subscription in our DB
    const subscription = new Subscription({
      userId,
      connectPageId,
      creatorId: page.userId,
      cashfreePlanId: planId,
      cashfreeSubscriptionId: cashfreeResult.subscriptionId,
      cashfreeSubscriptionSessionId: cashfreeResult.subscriptionSessionId,
      amount: page.subscriptionPrice,
      currency: page.subscriptionCurrency || 'INR',
      status: 'initialized',
    });
    try {
      await subscription.save();
    } catch (saveErr) {
      if (saveErr?.code === 11000) {
        const raced = await Subscription.findOne({
          userId,
          connectPageId,
          status: { $in: ['initialized', 'active'] },
        });
        if (raced) {
          return sendSuccess(res, 200, 'Existing subscription session found', {
            subscriptionId: raced._id,
            cashfreeSubscriptionId: raced.cashfreeSubscriptionId,
            paymentSessionId: raced.cashfreeSubscriptionSessionId,
            subscriptionSessionId: raced.cashfreeSubscriptionSessionId,
            amount: raced.amount,
            currency: raced.currency,
            cashfreeEnvironment: getCashfreeClientEnvironment(),
            idempotent: true,
          });
        }
      }
      throw saveErr;
    }

    return sendSuccess(res, 201, 'Subscription session created', {
      subscriptionId: subscription._id,
      cashfreeSubscriptionId: cashfreeResult.subscriptionId,
      paymentSessionId: cashfreeResult.subscriptionSessionId,
      subscriptionSessionId: cashfreeResult.subscriptionSessionId,
      amount: page.subscriptionPrice,
      currency: page.subscriptionCurrency || 'INR',
      cashfreeEnvironment: getCashfreeClientEnvironment(),
    });
  } catch (error) {
    if (isCashfreeNotConfiguredError(error)) {
      logger.warn('Subscribe skipped: Cashfree not configured:', error.message);
      return sendError(res, 'SERVER_UNAVAILABLE', error.message);
    }
    if (isUnsupportedCurrencyError(error)) {
      logger.warn('Subscribe rejected: unsupported currency:', error.message);
      return sendError(res, 'BUSINESS_INVALID_OPERATION', error.message);
    }
    // Cashfree rejects the '9999999999' placeholder phone in some
    // environments. Downgrade this to a warn so it doesn't flood Sentry;
    // the client gets a clear actionable message to add a phone first.
    if (typeof error?.message === 'string' && /phone/i.test(error.message)) {
      logger.warn('Subscribe rejected by gateway: phone not accepted:', error.message);
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Please add a phone number in Settings before subscribing.',
      );
    }
    logger.error('Error creating subscription:', error);
    const hint =
      typeof error?.message === 'string' && error.message.length > 0 && error.message.length < 280
        ? error.message
        : 'Failed to create subscription';
    return sendError(res, 'SERVER_ERROR', hint);
  }
};

// ──────────────────────��──────────────────────
// Check subscription status
// GET /api/v1/connect/subscription/status/:connectPageId
// ─────────────────────────────────────────────

const getSubscriptionStatus = async (req, res) => {
  try {
    const userId = req.user._id;
    const { connectPageId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(connectPageId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid page ID');
    }

    let subscription = await Subscription.findOne({
      userId,
      connectPageId,
      status: { $in: ['active', 'initialized'] }
    }).sort({ createdAt: -1 });

    if (!subscription) {
      return sendSuccess(res, 200, 'No active subscription', {
        isSubscribed: false,
        subscription: null,
      });
    }

    // ── Fallback: if still initialized, poll Cashfree directly ──
    // The webhook may not have arrived (sandbox, network issues, localhost/LAN
    // unreachable from Cashfree, etc.). Check Cashfree for the real status and
    // sync our DB if it changed.
    if (
      subscription.status === 'initialized' &&
      subscription.cashfreeSubscriptionId &&
      cashfreeService.isCashfreeConfigured()
    ) {
      try {
        const cfSub = await cashfreeService.getSubscription(subscription.cashfreeSubscriptionId);
        const cfStatus = String(
          cfSub?.subscription_status ?? cfSub?.subscription?.subscription_status ?? cfSub?.status ?? ''
        ).toLowerCase();

        if (cfStatus === 'active') {
          const now = new Date();
          const periodEnd = new Date(now);
          periodEnd.setMonth(periodEnd.getMonth() + 1);

          subscription.status = 'active';
          subscription.activatedAt = subscription.activatedAt || now;
          subscription.currentPeriodStart = now;
          subscription.currentPeriodEnd = periodEnd;

          // Record initial payment if none exists — the webhook may have been missed
          const hasSuccessPayment = subscription.payments.some(p => p.status === 'success');
          if (!hasSuccessPayment) {
            subscription.payments.push({
              cashfreePaymentId: `fallback_${subscription.cashfreeSubscriptionId}`,
              amount: subscription.amount,
              status: 'success',
              paidAt: now,
            });
          }
          await subscription.save();
          logger.info(`Fallback: synced subscription ${subscription._id} to active from Cashfree`);
          // Notify the page owner. Helper is idempotent via ownerNotifiedAt,
          // so this is safe even if the webhook later fires for the same sub.
          await notifyOwnerOfSubscription(subscription);
        } else if (cfStatus === 'cancelled' || cfStatus === 'canceled') {
          subscription.status = 'cancelled';
          subscription.cancelledAt = new Date();
          await subscription.save();
          logger.info(`Fallback: synced subscription ${subscription._id} to cancelled from Cashfree`);
        } else if (cfStatus === 'completed') {
          subscription.status = 'completed';
          await subscription.save();
          logger.info(`Fallback: synced subscription ${subscription._id} to completed from Cashfree`);
        }
        // For other statuses (e.g. 'initialized' on Cashfree side too), do nothing.
      } catch (fallbackErr) {
        // Don't block the response if Cashfree poll fails — just log and continue.
        logger.warn('Fallback Cashfree status check failed:', fallbackErr.message);
      }
    }

    return sendSuccess(res, 200, 'Subscription status fetched', {
      isSubscribed: subscription.status === 'active',
      subscription: {
        _id: subscription._id,
        status: subscription.status,
        amount: subscription.amount,
        activatedAt: subscription.activatedAt,
        currentPeriodEnd: subscription.currentPeriodEnd,
      },
    });
  } catch (error) {
    logger.error('Error fetching subscription status:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch subscription status');
  }
};

// ─────────────────────────────────────────────
// Cancel subscription
// POST /api/v1/connect/subscription/cancel
// ─────────────────────────────────────────────

const cancelSubscription = async (req, res) => {
  try {
    const userId = req.user._id;
    const { subscriptionId } = req.body;

    if (!subscriptionId || !mongoose.Types.ObjectId.isValid(subscriptionId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Valid subscriptionId is required');
    }

    const subscription = await Subscription.findOne({
      _id: subscriptionId,
      userId,
      status: 'active',
    });

    if (!subscription) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Active subscription not found');
    }

    // Cancel on Cashfree — non-blocking: if Cashfree fails (already cancelled,
    // missing ID, gateway error) we still cancel locally so the user isn't stuck.
    if (subscription.cashfreeSubscriptionId) {
      try {
        await cashfreeService.cancelSubscription(subscription.cashfreeSubscriptionId);
      } catch (cashfreeError) {
        logger.error('Cashfree cancel failed, proceeding with local cancellation:', {
          subscriptionId: subscription._id,
          cashfreeSubscriptionId: subscription.cashfreeSubscriptionId,
          error: cashfreeError.message,
        });
      }
    } else {
      logger.warn('cancelSubscription: no cashfreeSubscriptionId, skipping gateway call', {
        subscriptionId: subscription._id,
      });
    }

    // Update local status
    subscription.status = 'cancelled';
    subscription.cancelledAt = new Date();
    await subscription.save();

    return sendSuccess(res, 200, 'Subscription cancelled successfully', {
      subscription: {
        _id: subscription._id,
        status: subscription.status,
        cancelledAt: subscription.cancelledAt,
        currentPeriodEnd: subscription.currentPeriodEnd,
      },
    });
  } catch (error) {
    if (isCashfreeNotConfiguredError(error)) {
      logger.warn('Cancel subscription skipped: Cashfree not configured:', error.message);
      return sendError(res, 'SERVER_UNAVAILABLE', error.message);
    }
    logger.error('Error cancelling subscription:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to cancel subscription');
  }
};

// ─────────────────────────────────────────────
// Get my subscriptions (all pages I subscribe to)
// GET /api/v1/connect/my-subscriptions
// ��──────────────────────────────────────��─────

const getMySubscriptions = async (req, res) => {
  try {
    const userId = req.user._id;
    const subscriptions = await Subscription.find({
      userId,
      status: { $in: ['active', 'initialized'] }
    })
      .populate('connectPageId', 'name profileImage')
      .sort({ createdAt: -1 })
      .lean();

    return sendSuccess(res, 200, 'Subscriptions fetched', { subscriptions });
  } catch (error) {
    logger.error('Error fetching subscriptions:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch subscriptions');
  }
};

// ─────────────────────────────────────────────
// Get subscribers for a Connect page (owner only)
// GET /api/v1/connect/page/:pageId/subscribers
// ─���───────��───────────────────────────────────

const getPageSubscribers = async (req, res) => {
  try {
    const userId = req.user._id;
    const { pageId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(pageId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid page ID');
    }

    const page = await ConnectPage.findById(pageId);
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Page not found');
    }
    if (page.userId.toString() !== userId.toString()) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the owner can view subscribers');
    }

    // Optional status filter via query param (default: all)
    const statusFilter = req.query.status;
    const query = { connectPageId: pageId };
    if (statusFilter && statusFilter !== 'all') {
      query.status = statusFilter;
    }

    const subscribers = await Subscription.find(query)
      .populate('userId', 'username fullName profilePic')
      .sort({ activatedAt: -1, createdAt: -1 })
      .lean();

    // Always compute stats across all statuses for the filter counts
    const allSubs = statusFilter && statusFilter !== 'all'
      ? await Subscription.find({ connectPageId: pageId }).lean()
      : subscribers;

    const stats = {
      total: allSubs.length,
      active: allSubs.filter(s => s.status === 'active').length,
      initialized: allSubs.filter(s => s.status === 'initialized').length,
      cancelled: allSubs.filter(s => s.status === 'cancelled').length,
      expired: allSubs.filter(s => s.status === 'expired').length,
    };

    const activeRevenue = allSubs
      .filter(s => s.status === 'active')
      .reduce((sum, s) => sum + (s.amount || 0), 0);

    return sendSuccess(res, 200, 'Subscribers fetched', {
      subscribers,
      totalActiveSubscribers: stats.active,
      monthlyRevenue: activeRevenue,
      stats,
    });
  } catch (error) {
    logger.error('Error fetching subscribers:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch subscribers');
  }
};

// ───────���─────────────────────────────────────
// Cashfree Webhook Handler
// POST /api/v1/connect/subscription/webhook
// ──────────────────��──────────────────────────

const handleWebhook = async (req, res) => {
  try {
    let timestamp = '';
    let signature = '';
    let rawBody = '';

    try {
      timestamp = req?.headers?.['x-webhook-timestamp'] || '';
      signature = req?.headers?.['x-webhook-signature'] || '';
      rawBody = req?.rawBody || '';
    } catch (parseErr) {
      logger.error('Error parsing request headers or rawBody in webhook:', parseErr);
      return res.status(400).json({ error: 'Parsing failed' });
    }

    if (!timestamp || !signature) {
      logger.warn('Cashfree webhook rejected: missing timestamp/signature headers', {
        hasTimestamp: !!timestamp,
        hasSignature: !!signature,
        ip: req?.ip
      });
      return res.status(400).json({ error: 'Missing signature' });
    }
    if (!rawBody) {
      // rawBody is captured by the express.json verify hook (see app.js).
      // If it's missing, parsing changed the byte stream and verification
      // can't succeed — fail closed rather than try to re-stringify.
      logger.warn('Cashfree webhook rejected: rawBody unavailable', { ip: req?.ip });
      return res.status(400).json({ error: 'Bad request' });
    }

    let isValid = false;
    try {
      isValid = cashfreeService.verifyWebhookSignature(rawBody, timestamp, signature);
    } catch (verifyErr) {
      logger.error('Error verifying webhook signature:', verifyErr);
      return res.status(400).json({ error: 'Signature verification error' });
    }

    if (!isValid) {
      logger.warn('Invalid Cashfree webhook signature', { ip: req?.ip });
      return res.status(400).json({ error: 'Invalid signature' });
    }

    let event = {};
    let eventType = '';
    let data = {};

    try {
      event = req?.body || {};
      eventType = event?.type || event?.event || '';
      data = event?.data || event || {};
    } catch (bodyErr) {
      logger.error('Error parsing event body properties:', bodyErr);
      return res.status(400).json({ error: 'Body parsing error' });
    }

    logger.info(`Cashfree webhook received: ${eventType}`, { subscriptionId: data?.subscription?.subscription_id });

    const cashfreeSubId = data?.subscription?.subscription_id || data?.subscription_id || '';
    if (!cashfreeSubId) {
      logger.warn('Webhook missing subscription_id');
      return res.status(200).json({ received: true });
    }

    const subscription = await Subscription.findOne({ cashfreeSubscriptionId: cashfreeSubId });
    if (!subscription) {
      logger.warn(`Subscription not found for Cashfree ID: ${cashfreeSubId}`);
      return res.status(200).json({ received: true });
    }

    switch (eventType) {
      case 'SUBSCRIPTION_STATUS_CHANGE':
      case 'SUBSCRIPTION_ACTIVE': {
        const newStatus = data?.subscription?.subscription_status?.toLowerCase() || '';
        if (newStatus === 'active') {
          const now = new Date();
          subscription.status = 'active';
          subscription.activatedAt = subscription.activatedAt || now;
          subscription.currentPeriodStart = now;
          // Set period end to 1 month from now
          const periodEnd = new Date(now);
          periodEnd.setMonth(periodEnd.getMonth() + 1);
          subscription.currentPeriodEnd = periodEnd;

          // Record initial payment if none exists yet — the SUBSCRIPTION_PAYMENT_SUCCESS
          // event may arrive later or not at all (sandbox, network issues), so we record
          // the first payment here to avoid 0-payment active subscriptions.
          const hasSuccessPayment = subscription.payments.some(p => p.status === 'success');
          if (!hasSuccessPayment) {
            const payment = data?.payment || {};
            subscription.payments.push({
              cashfreePaymentId: payment?.cf_payment_id || payment?.payment_id || `activation_${subscription.cashfreeSubscriptionId}`,
              amount: payment?.payment_amount || subscription.amount,
              status: 'success',
              paidAt: now,
            });
          }
          await subscription.save();
          // Notify the page owner. Helper is idempotent via ownerNotifiedAt and
          // never throws, so we don't gate the webhook response on it.
          await notifyOwnerOfSubscription(subscription);
          break;
        } else if (newStatus === 'cancelled' || newStatus === 'canceled') {
          subscription.status = 'cancelled';
          subscription.cancelledAt = new Date();
        } else if (newStatus === 'completed') {
          subscription.status = 'completed';
        } else if (newStatus === 'on_hold') {
          subscription.status = 'on_hold';
        }
        await subscription.save();
        break;
      }

      case 'SUBSCRIPTION_PAYMENT_SUCCESS': {
        const payment = data?.payment || data || {};
        subscription.payments.push({
          cashfreePaymentId: payment?.cf_payment_id || payment?.payment_id,
          amount: payment?.payment_amount || subscription.amount,
          status: 'success',
          paidAt: new Date(),
        });
        // Renew period on each successful payment
        subscription.currentPeriodStart = new Date();
        const periodEnd = new Date();
        periodEnd.setMonth(periodEnd.getMonth() + 1);
        subscription.currentPeriodEnd = periodEnd;
        await subscription.save();
        break;
      }

      case 'SUBSCRIPTION_PAYMENT_FAILURE': {
        const failedPayment = data?.payment || data || {};
        subscription.payments.push({
          cashfreePaymentId: failedPayment?.cf_payment_id || failedPayment?.payment_id,
          amount: failedPayment?.payment_amount || subscription.amount,
          status: 'failed',
          paidAt: new Date(),
          failureReason: failedPayment?.payment_message || 'Payment failed',
        });
        await subscription.save();
        break;
      }

      case 'SUBSCRIPTION_CANCELLED':
      case 'SUBSCRIPTION_CANCELED': {
        subscription.status = 'cancelled';
        subscription.cancelledAt = new Date();
        await subscription.save();
        break;
      }

      // Cashfree fires a refund event when a charged payment is refunded
      // (full or partial). We must record this so creator payouts can be
      // reconciled — silently ignoring it produces phantom revenue.
      case 'SUBSCRIPTION_PAYMENT_REFUND':
      case 'SUBSCRIPTION_REFUND':
      case 'PAYMENT_REFUND': {
        const refund = data?.refund || data?.payment || data || {};
        const refundedPaymentId = refund?.cf_payment_id || refund?.payment_id;
        const refundId = refund?.cf_refund_id || refund?.refund_id || null;
        const refundAmount = Number(refund?.refund_amount ?? refund?.payment_amount ?? subscription.amount) || 0;
        const refundedAt = new Date();

        // Locate the original payment by Cashfree payment id; mark refunded.
        const target = refundedPaymentId
          ? subscription.payments.find(p => p.cashfreePaymentId === refundedPaymentId)
          : null;

        if (target) {
          target.status = 'refunded';
          target.refundedAt = refundedAt;
          target.refundAmount = refundAmount;
          target.cashfreeRefundId = refundId;
        } else {
          // No matching payment in our records — track the refund as its own
          // entry so the event isn't lost. Best-effort: payout calculation can
          // still observe the refund.
          subscription.payments.push({
            cashfreePaymentId: refundedPaymentId || `refund_${refundId || subscription.cashfreeSubscriptionId}`,
            amount: refundAmount,
            status: 'refunded',
            paidAt: refundedAt,
            refundedAt,
            refundAmount,
            cashfreeRefundId: refundId,
          });
        }
        await subscription.save();
        logger.info(`Subscription refund recorded`, {
          subscriptionId: subscription._id.toString(),
          cashfreePaymentId: refundedPaymentId,
          cashfreeRefundId: refundId,
          refundAmount,
        });
        break;
      }

      default:
        logger.info(`Unhandled webhook event type: ${eventType}`);
    }

    return res.status(200).json({ received: true });
  } catch (error) {
    logger.error('Error processing Cashfree webhook:', error);
    // Always return 200 to Cashfree to prevent retries on our processing errors
    return res.status(200).json({ received: true });
  }
};

// ─────────────────────────────────────────────
// Payout Preview (for info icon)
// GET /api/v1/connect/subscription/payout-preview/:connectPageId
// ─────────────────────────────────────────────

const { calculatePayoutBreakdown, FEES } = require('../jobs/payoutCalculation');

const getPayoutPreview = async (req, res) => {
  try {
    const { connectPageId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(connectPageId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid page ID');
    }

    const page = await ConnectPage.findById(connectPageId);
    if (!page) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Page not found');
    }

    const { getCurrencyConfig } = require('../utils/currencyConfig');
    const currency = page.subscriptionCurrency || 'INR';
    const currencyConfig = getCurrencyConfig(currency);
    const price = page.subscriptionPrice || page.subscriptionApproval?.requestedPrice || 0;
    if (price < currencyConfig.minPrice) {
      return sendSuccess(res, 200, 'No price set', { preview: null });
    }

    const isInternational = page.creatorPayoutInfo?.isInternational || false;
    const breakdown = calculatePayoutBreakdown(price, isInternational);

    return sendSuccess(res, 200, 'Payout preview', {
      preview: {
        ...breakdown,
        currency,
        currencySymbol: currencyConfig.symbol,
        isInternational,
        feeStructure: isInternational ? FEES.international : FEES.domestic,
        note: isInternational
          ? 'International payouts are processed via Wise. Additional ~1% Wise transfer fee applies.'
          : 'Domestic payouts are processed via Cashfree to your bank account or UPI.',
      },
    });
  } catch (error) {
    logger.error('Error fetching payout preview:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to fetch payout preview');
  }
};

// ─────────────────────────────────────────────
// Dev-only: simulate webhook events without ngrok
// POST /api/v1/connect/subscription/_dev/manual-activate
// POST /api/v1/connect/subscription/_dev/manual-cancel
//
// Both refuse to run when NODE_ENV === 'production'. Useful when the local
// backend isn't reachable from Cashfree (no public tunnel) and you just
// want to flip a `status: initialized` row to `active` (or vice versa)
// to exercise the rest of the code paths.
// ─────────────────────────────────────────────

const refuseInProduction = (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Dev-only endpoint is disabled in production');
    return true;
  }
  return false;
};

const findOwnedSubscription = async (req, res) => {
  const { subscriptionId } = req.body;
  if (!subscriptionId || !mongoose.Types.ObjectId.isValid(subscriptionId)) {
    sendError(res, 'VALIDATION_FAILED', 'Valid subscriptionId is required');
    return null;
  }
  // Match the caller's userId so devs can only flip their own test rows.
  const subscription = await Subscription.findOne({
    _id: subscriptionId,
    userId: req.user._id,
  });
  if (!subscription) {
    sendError(res, 'RESOURCE_NOT_FOUND', 'Subscription not found for this user');
    return null;
  }
  return subscription;
};

const devManualActivate = async (req, res) => {
  if (refuseInProduction(req, res)) return;
  try {
    const subscription = await findOwnedSubscription(req, res);
    if (!subscription) return;

    // Mirror the SUBSCRIPTION_ACTIVE branch of handleWebhook exactly.
    const now = new Date();
    const periodEnd = new Date(now);
    periodEnd.setMonth(periodEnd.getMonth() + 1);

    subscription.status = 'active';
    subscription.activatedAt = subscription.activatedAt || now;
    subscription.currentPeriodStart = now;
    subscription.currentPeriodEnd = periodEnd;

    // Record initial payment if none exists
    const hasSuccessPayment = subscription.payments.some(p => p.status === 'success');
    if (!hasSuccessPayment) {
      subscription.payments.push({
        cashfreePaymentId: `dev_manual_${subscription._id}`,
        amount: subscription.amount,
        status: 'success',
        paidAt: now,
      });
    }
    await subscription.save();
    // Mirror the webhook: notify the page owner (idempotent).
    await notifyOwnerOfSubscription(subscription);

    logger.info(`[DEV] Manually activated subscription ${subscription._id}`);
    return sendSuccess(res, 200, 'Subscription activated (dev)', {
      subscription: {
        _id: subscription._id,
        status: subscription.status,
        activatedAt: subscription.activatedAt,
        currentPeriodStart: subscription.currentPeriodStart,
        currentPeriodEnd: subscription.currentPeriodEnd,
      },
    });
  } catch (error) {
    logger.error('Error in devManualActivate:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to activate subscription');
  }
};

const devManualCancel = async (req, res) => {
  if (refuseInProduction(req, res)) return;
  try {
    const subscription = await findOwnedSubscription(req, res);
    if (!subscription) return;

    // Mirror the cancelled branch of the SUBSCRIPTION_STATUS_CHANGE handler.
    subscription.status = 'cancelled';
    subscription.cancelledAt = new Date();
    await subscription.save();

    logger.info(`[DEV] Manually cancelled subscription ${subscription._id}`);
    return sendSuccess(res, 200, 'Subscription cancelled (dev)', {
      subscription: {
        _id: subscription._id,
        status: subscription.status,
        cancelledAt: subscription.cancelledAt,
      },
    });
  } catch (error) {
    logger.error('Error in devManualCancel:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to cancel subscription');
  }
};

const getGlobalSubscriptionStatus = async (req, res) => {
  try {
    const userId = req.user._id;
    // Check if the user has any active subscriptions (status === 'active')
    const activeSubscription = await Subscription.findOne({
      userId,
      status: 'active',
    }).lean();

    const isPremium = !!activeSubscription;

    return sendSuccess(res, 200, 'Global subscription status retrieved successfully', {
      isPremium,
      subscription: activeSubscription ? {
        _id: activeSubscription._id,
        connectPageId: activeSubscription.connectPageId,
        status: activeSubscription.status,
        amount: activeSubscription.amount,
        activatedAt: activeSubscription.activatedAt,
        currentPeriodEnd: activeSubscription.currentPeriodEnd,
      } : null,
    });
  } catch (error) {
    logger.error('Error in getGlobalSubscriptionStatus:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to retrieve global subscription status');
  }
};

module.exports = {
  createSubscription,
  subscriptionReturnRedirect,
  getSubscriptionStatus,
  cancelSubscription,
  getMySubscriptions,
  getPageSubscribers,
  handleWebhook,
  getPayoutPreview,
  getGlobalSubscriptionStatus,
  // Exported for the stale-init poll job, so it uses the same idempotent
  // (ownerNotifiedAt-gated) notification path as the webhook handler.
  notifyOwnerOfSubscription,
  // Dev-only — registered behind a NODE_ENV guard inside the handlers.
  devManualActivate,
  devManualCancel,
};
