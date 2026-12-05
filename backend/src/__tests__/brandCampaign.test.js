/**
 * Brand campaign helpers + eligibility
 */

const {
  validateChannels,
  normalizeAudience,
  buildAudienceUserFilter,
  isCampaignPopupActive,
  userMatchesAudience,
  categoryTheme,
  parseCampaignBody,
} = require('../utils/brandCampaignHelpers');
const { buildBrandCampaignHtml } = require('../utils/sendBrandCampaignEmail');

describe('Brand campaign channels', () => {
  test('requires at least one channel', () => {
    expect(validateChannels({ email: false, popup: false }).ok).toBe(false);
    expect(validateChannels({ email: true, popup: false }).ok).toBe(true);
    expect(validateChannels({ email: false, popup: true }).channels).toEqual({
      email: false,
      popup: true,
    });
  });
});

describe('Brand campaign audience', () => {
  test('all mode needs no filters', () => {
    const a = normalizeAudience({ mode: 'all' });
    expect(a.ok).toBe(true);
    expect(a.audience.mode).toBe('all');
  });

  test('filter mode requires verified, countries, or userIds', () => {
    expect(normalizeAudience({ mode: 'filter' }).ok).toBe(false);
    expect(normalizeAudience({ mode: 'filter', isVerified: true }).ok).toBe(true);
    expect(
      normalizeAudience({
        mode: 'filter',
        countries: ['India'],
        userIds: ['507f1f77bcf86cd799439011'],
      }).ok
    ).toBe(true);
  });

  test('buildAudienceUserFilter always requires email', () => {
    const f = buildAudienceUserFilter({ mode: 'all' });
    expect(f.email).toBeDefined();
  });

  test('verified filter adds isVerified', () => {
    const f = buildAudienceUserFilter({ mode: 'filter', isVerified: true, countries: [], userIds: [] });
    expect(f.$and.some((c) => c.isVerified === true)).toBe(true);
  });
});

describe('Popup eligibility', () => {
  const base = {
    status: 'active',
    channels: { email: true, popup: true },
    startsAt: null,
    endsAt: null,
  };

  test('active popup campaign is eligible', () => {
    expect(isCampaignPopupActive(base)).toBe(true);
  });

  test('email-only campaigns are not popup-active', () => {
    expect(
      isCampaignPopupActive({ ...base, channels: { email: true, popup: false } })
    ).toBe(false);
  });

  test('ended campaigns are not active', () => {
    expect(
      isCampaignPopupActive({
        ...base,
        endsAt: new Date(Date.now() - 60_000),
      })
    ).toBe(false);
  });

  test('future startsAt is not active yet', () => {
    expect(
      isCampaignPopupActive({
        ...base,
        startsAt: new Date(Date.now() + 3600_000),
      })
    ).toBe(false);
  });

  test('userMatchesAudience respects verified + country', () => {
    const audience = {
      mode: 'filter',
      isVerified: true,
      countries: ['India'],
      userIds: [],
    };
    expect(
      userMatchesAudience(
        { _id: 'u1', isVerified: true, nationality: 'India' },
        audience
      )
    ).toBe(true);
    expect(
      userMatchesAudience(
        { _id: 'u1', isVerified: false, nationality: 'India' },
        audience
      )
    ).toBe(false);
    expect(
      userMatchesAudience(
        { _id: 'u1', isVerified: true, nationality: 'USA', currentCountry: '' },
        audience
      )
    ).toBe(false);
  });
});

describe('parseCampaignBody', () => {
  test('requires title headline body', () => {
    expect(parseCampaignBody({}).ok).toBe(false);
    const ok = parseCampaignBody({
      title: 'CEO Birthday',
      headline: 'Happy Birthday, Alex',
      body: 'Join us in wishing our founder a wonderful day.',
      category: 'birthday',
      channels: { email: true, popup: true },
      audience: { mode: 'all' },
    });
    expect(ok.ok).toBe(true);
    expect(ok.data.category).toBe('birthday');
  });
});

describe('Email HTML theme', () => {
  test('builds category-specific layouts without emoji headers', () => {
    expect(categoryTheme('birthday').layout).toBe('letter');
    expect(categoryTheme('brand').layout).toBe('product');
    expect(categoryTheme('new_year').layout).toBe('noir');

    const birthday = buildBrandCampaignHtml({
      category: 'birthday',
      headline: 'Happy Birthday',
      body: 'Line one.\n\nLine two.',
      emailSubject: 'Birthday',
      ctaLabel: 'Celebrate',
      ctaUrl: 'https://taatom.com',
    });
    expect(birthday).toContain('Happy Birthday');
    expect(birthday).toContain('Celebrate');
    expect(birthday).toContain('Taatom');
    expect(birthday).toMatch(/Dear |Hello,/);
    expect(birthday).not.toMatch(/🎉|🎂|✨/);

    const brand = buildBrandCampaignHtml({
      category: 'brand',
      headline: 'What shipped this week',
      body: 'A cleaner Connect feed.',
    });
    expect(brand).toContain('Product update');
    expect(brand).toContain('#00684A');
  });
});
