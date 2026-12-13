const {
  normalizeClientRequestId,
  readClientRequestId,
  sortedPairKey,
} = require('../utils/clientRequestId');

jest.mock('../models/Chat', () => ({
  findOne: jest.fn(),
  create: jest.fn(),
}));

const Chat = require('../models/Chat');
const { findOrCreateUserChat } = require('../utils/findOrCreateDmChat');
const Post = require('../models/Post');
const TripVisit = require('../models/TripVisit');
const Subscription = require('../models/Subscription');
const Order = require('../models/Order');

describe('clientRequestId helpers', () => {
  it('rejects ids shorter than 8 characters', () => {
    expect(normalizeClientRequestId('abc')).toBe('');
    expect(normalizeClientRequestId('12345678')).toBe('12345678');
  });

  it('trims and caps length at 64', () => {
    const long = `k${'x'.repeat(80)}`;
    expect(normalizeClientRequestId(`  ${long}  `).length).toBe(64);
  });

  it('reads body and Idempotency-Key header', () => {
    expect(
      readClientRequestId({
        body: { clientRequestId: 'bodykey12' },
        get: () => '',
      })
    ).toBe('bodykey12');
    expect(
      readClientRequestId({
        body: {},
        get: (h) => (h === 'Idempotency-Key' ? 'headerkey99' : ''),
      })
    ).toBe('headerkey99');
  });

  it('sortedPairKey is order-independent and rejects self-pairs', () => {
    expect(sortedPairKey('b', 'a')).toBe(sortedPairKey('a', 'b'));
    expect(sortedPairKey('a', 'a')).toBe('');
  });
});

describe('findOrCreateUserChat', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns existing DM when pair key matches', async () => {
    const existing = { _id: 'chat1', dmPairKey: 'a:b' };
    Chat.findOne.mockResolvedValue(existing);
    const result = await findOrCreateUserChat('b', 'a');
    expect(result).toBe(existing);
    expect(Chat.create).not.toHaveBeenCalled();
  });

  it('returns raced document on duplicate-key create', async () => {
    Chat.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ _id: 'chat2' });
    Chat.create.mockRejectedValue({ code: 11000 });
    const result = await findOrCreateUserChat('u1', 'u2');
    expect(result).toEqual({ _id: 'chat2' });
  });
});

function indexNames(model) {
  const indexes = model.schema.indexes() || [];
  return indexes.map((entry) => entry[1]?.name).filter(Boolean);
}

describe('unique idempotency indexes', () => {
  it('Post has sparse unique clientRequestId index', () => {
    expect(indexNames(Post)).toContain('post_create_idempotency');
  });

  it('TripVisit is unique per post', () => {
    expect(indexNames(TripVisit)).toContain('tripvisit_one_per_post');
  });

  it('Subscription allows one open sub per user+page', () => {
    expect(indexNames(Subscription)).toContain('one_open_subscription_per_page');
  });

  it('Order allows one pending order per item', () => {
    expect(indexNames(Order)).toContain('one_pending_order_per_item');
  });
});
