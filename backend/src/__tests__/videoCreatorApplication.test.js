const {
  validateCreatorApplication,
} = require('../constants/videoCreatorApplication');

describe('validateCreatorApplication', () => {
  const valid = {
    contentNiche: 'travel_vlogs',
    experienceLevel: 'intermediate',
    sampleLinks: 'https://youtube.com/watch?v=abc123',
    postingFrequency: 'monthly',
    equipment: 'iPhone 15',
    whyTaatom: 'I want to share authentic travel stories with travelers.',
    guidelinesAccepted: true,
  };

  it('accepts a complete application', () => {
    const result = validateCreatorApplication({ application: valid });
    expect(result.ok).toBe(true);
    expect(result.application.contentNiche).toBe('travel_vlogs');
    expect(result.application.guidelinesAccepted).toBe(true);
  });

  it('requires guidelines acceptance', () => {
    const result = validateCreatorApplication({
      application: { ...valid, guidelinesAccepted: false },
    });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/guidelines/i);
  });

  it('requires niche detail when other', () => {
    const result = validateCreatorApplication({
      application: { ...valid, contentNiche: 'other', contentNicheOther: '' },
    });
    expect(result.ok).toBe(false);
  });

  it('treats sample links as optional', () => {
    const result = validateCreatorApplication({
      application: { ...valid, sampleLinks: '' },
    });
    expect(result.ok).toBe(true);
    expect(result.application.sampleLinks).toBe('');
  });

  it('rejects a too-short sample link when one is typed', () => {
    const result = validateCreatorApplication({
      application: { ...valid, sampleLinks: 'short' },
    });
    expect(result.ok).toBe(false);
  });

  it('does not require regions / destinations', () => {
    const result = validateCreatorApplication({ application: { ...valid } });
    expect(result.ok).toBe(true);
  });

  it('requires why TAATOM (min 10 characters)', () => {
    const result = validateCreatorApplication({
      application: { ...valid, whyTaatom: 'short' },
    });
    expect(result.ok).toBe(false);
  });
});
