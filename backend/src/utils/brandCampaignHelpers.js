const mongoose = require('mongoose');
const BrandCampaign = require('../models/BrandCampaign');

const CATEGORIES = BrandCampaign.CATEGORIES || [
  'celebration',
  'birthday',
  'brand',
  'new_year',
  'milestone',
  'custom',
];

/**
 * Validate channel payload — at least one of email / popup required.
 */
function validateChannels(channels = {}) {
  const email = !!channels.email;
  const popup = !!channels.popup;
  if (!email && !popup) {
    return {
      ok: false,
      code: 'VALIDATION_FAILED',
      message: 'Select at least one channel: email or popup',
    };
  }
  return { ok: true, channels: { email, popup } };
}

/**
 * Normalize audience from request body.
 */
function normalizeAudience(raw = {}) {
  const mode = raw.mode === 'filter' ? 'filter' : 'all';
  const countries = Array.isArray(raw.countries)
    ? [...new Set(raw.countries.map((c) => String(c || '').trim()).filter(Boolean))]
    : [];
  const userIds = Array.isArray(raw.userIds)
    ? [
        ...new Set(
          raw.userIds
            .map((id) => String(id || '').trim())
            .filter((id) => mongoose.Types.ObjectId.isValid(id))
        ),
      ].map((id) => new mongoose.Types.ObjectId(id))
    : [];

  let isVerified = null;
  if (raw.isVerified === true || raw.isVerified === 'true') isVerified = true;
  if (raw.isVerified === false || raw.isVerified === 'false') isVerified = false;

  if (mode === 'filter' && isVerified == null && !countries.length && !userIds.length) {
    return {
      ok: false,
      code: 'VALIDATION_FAILED',
      message: 'Filter audience needs verified, countries, and/or user IDs',
    };
  }

  return {
    ok: true,
    audience: {
      mode,
      isVerified,
      countries,
      userIds,
    },
  };
}

/**
 * Build Mongo filter for User collection from campaign.audience.
 * Country matches nationality OR currentCountry (case-insensitive exact).
 */
function buildAudienceUserFilter(audience = {}) {
  const mode = audience.mode === 'filter' ? 'filter' : 'all';
  const filter = {
    email: { $exists: true, $nin: [null, ''] },
  };

  if (mode === 'all') {
    return filter;
  }

  const and = [];

  if (audience.isVerified === true) {
    and.push({ isVerified: true });
  } else if (audience.isVerified === false) {
    and.push({ isVerified: { $ne: true } });
  }

  const countries = Array.isArray(audience.countries)
    ? audience.countries.map((c) => String(c).trim()).filter(Boolean)
    : [];
  if (countries.length) {
    const countryRegexes = countries.map(
      (c) => new RegExp(`^${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i')
    );
    and.push({
      $or: [
        { nationality: { $in: countryRegexes } },
        { currentCountry: { $in: countryRegexes } },
      ],
    });
  }

  const userIds = (audience.userIds || [])
    .map((id) => {
      try {
        return new mongoose.Types.ObjectId(String(id));
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  if (userIds.length) {
    and.push({ _id: { $in: userIds } });
  }

  if (and.length) {
    filter.$and = and;
  }

  return filter;
}

/**
 * Whether a campaign is currently eligible as an in-app popup (ignoring per-user dismiss).
 */
function isCampaignPopupActive(campaign, now = new Date()) {
  if (!campaign) return false;
  if (campaign.status !== 'active') return false;
  if (!campaign.channels?.popup) return false;
  if (campaign.startsAt && new Date(campaign.startsAt) > now) return false;
  if (campaign.endsAt && new Date(campaign.endsAt) < now) return false;
  return true;
}

/**
 * User matches audience filter (in-memory check for active popup).
 */
function userMatchesAudience(user, audience = {}) {
  if (!user) return false;
  const mode = audience.mode === 'filter' ? 'filter' : 'all';
  if (mode === 'all') return true;

  if (audience.isVerified === true && !user.isVerified) return false;
  if (audience.isVerified === false && user.isVerified) return false;

  const countries = Array.isArray(audience.countries)
    ? audience.countries.map((c) => String(c).trim().toLowerCase()).filter(Boolean)
    : [];
  if (countries.length) {
    const nat = String(user.nationality || '').trim().toLowerCase();
    const cur = String(user.currentCountry || '').trim().toLowerCase();
    if (!countries.includes(nat) && !countries.includes(cur)) return false;
  }

  const userIds = (audience.userIds || []).map((id) => String(id._id || id));
  if (userIds.length && !userIds.includes(String(user._id))) return false;

  return true;
}

function categoryLabel(category) {
  const map = {
    celebration: 'Celebration',
    birthday: 'Birthday',
    brand: 'From Taatom',
    new_year: 'New Year',
    milestone: 'Milestone',
    custom: 'Announcement',
  };
  return map[category] || 'Announcement';
}

/**
 * Distinct visual systems per category (layout + palette) — not one template recolored.
 * layout: letter | editorial | product | noir | signal | minimal
 */
function categoryTheme(category) {
  const themes = {
    birthday: {
      label: 'Birthday',
      layout: 'letter',
      accent: '#8B5A2B',
      ink: '#1C1410',
      paper: '#F7F1E8',
      shell: '#2A211C',
      muted: '#6B5E54',
      rule: '#C4A574',
      ctaBg: '#1C1410',
      ctaText: '#F7F1E8',
      headlineFont: 'serif',
    },
    celebration: {
      label: 'Celebration',
      layout: 'editorial',
      accent: '#9A3412',
      ink: '#1C1917',
      paper: '#FFFAF5',
      shell: '#E7E0D8',
      muted: '#78716C',
      rule: '#EA580C',
      ctaBg: '#9A3412',
      ctaText: '#FFFFFF',
      headlineFont: 'serif',
    },
    brand: {
      label: 'Product update',
      layout: 'product',
      accent: '#00684A',
      ink: '#001E2B',
      paper: '#FFFFFF',
      shell: '#F5F7F8',
      muted: '#5C6C75',
      rule: '#00684A',
      ctaBg: '#00684A',
      ctaText: '#FFFFFF',
      headlineFont: 'sans',
    },
    new_year: {
      label: 'New Year',
      layout: 'noir',
      accent: '#D4AF37',
      ink: '#F5F5F4',
      paper: '#141210',
      shell: '#0A0908',
      muted: '#A8A29E',
      rule: '#D4AF37',
      ctaBg: '#D4AF37',
      ctaText: '#141210',
      headlineFont: 'serif',
    },
    milestone: {
      label: 'Milestone',
      layout: 'signal',
      accent: '#0F766E',
      ink: '#0F172A',
      paper: '#FFFFFF',
      shell: '#ECFEFF',
      muted: '#64748B',
      rule: '#14B8A6',
      ctaBg: '#0F172A',
      ctaText: '#FFFFFF',
      headlineFont: 'sans',
    },
    custom: {
      label: 'Note',
      layout: 'minimal',
      accent: '#475569',
      ink: '#0F172A',
      paper: '#FFFFFF',
      shell: '#F1F5F9',
      muted: '#64748B',
      rule: '#94A3B8',
      ctaBg: '#0F172A',
      ctaText: '#FFFFFF',
      headlineFont: 'sans',
    },
  };
  return themes[category] || themes.custom;
}

/**
 * Parse + validate create/update body (shared by admin controller + tests).
 */
function parseCampaignBody(body = {}) {
  const title = String(body.title || '').trim().slice(0, 120);
  const headline = String(body.headline || '').trim().slice(0, 200);
  const bodyText = String(body.body || '').trim().slice(0, 4000);
  const category = CATEGORIES.includes(body.category) ? body.category : 'brand';
  const channelResult = validateChannels(body.channels || { email: true, popup: true });
  if (!channelResult.ok) return channelResult;
  const audienceResult = normalizeAudience(body.audience || { mode: 'all' });
  if (!audienceResult.ok) return audienceResult;

  if (!title || !headline || !bodyText) {
    return {
      ok: false,
      code: 'VALIDATION_FAILED',
      message: 'title, headline, and body are required',
    };
  }

  const startsAt = body.startsAt ? new Date(body.startsAt) : null;
  const endsAt = body.endsAt ? new Date(body.endsAt) : null;
  if (startsAt && Number.isNaN(startsAt.getTime())) {
    return { ok: false, code: 'VALIDATION_FAILED', message: 'Invalid startsAt' };
  }
  if (endsAt && Number.isNaN(endsAt.getTime())) {
    return { ok: false, code: 'VALIDATION_FAILED', message: 'Invalid endsAt' };
  }
  if (startsAt && endsAt && endsAt < startsAt) {
    return { ok: false, code: 'VALIDATION_FAILED', message: 'endsAt must be after startsAt' };
  }

  return {
    ok: true,
    data: {
      title,
      headline,
      body: bodyText,
      category,
      channels: channelResult.channels,
      audience: audienceResult.audience,
      heroImageKey: String(body.heroImageKey || '').trim(),
      heroImageUrl: String(body.heroImageUrl || '').trim(),
      avatarImageKey: String(body.avatarImageKey || '').trim(),
      avatarImageUrl: String(body.avatarImageUrl || '').trim(),
      ctaLabel: String(body.ctaLabel || '').trim().slice(0, 60),
      ctaUrl: String(body.ctaUrl || '').trim().slice(0, 500),
      emailSubject: String(body.emailSubject || '').trim().slice(0, 200),
      startsAt,
      endsAt,
    },
  };
}

module.exports = {
  CATEGORIES,
  validateChannels,
  normalizeAudience,
  buildAudienceUserFilter,
  isCampaignPopupActive,
  userMatchesAudience,
  categoryLabel,
  categoryTheme,
  parseCampaignBody,
};
