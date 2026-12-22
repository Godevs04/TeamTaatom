const { countUnreadForUser } = require('../utils/chatUnread');

describe('countUnreadForUser', () => {
  const me = 'u1';
  it('counts others\' messages not yet seen by me', () => {
    const msgs = [
      { sender: 'u2', seenBy: [] },
      { sender: 'u2', seenBy: ['u3'] },
      { sender: 'u2', seenBy: ['u1'] },
    ];
    expect(countUnreadForUser(msgs, me)).toBe(2);
  });
  it('ignores my own and deleted messages', () => {
    expect(countUnreadForUser([{ sender: 'u1' }, { sender: 'u2', isDeleted: true }], me)).toBe(0);
  });
  it('clears for one user without affecting another', () => {
    const msgs = [{ sender: 'u2', seenBy: ['u1'] }];
    expect(countUnreadForUser(msgs, 'u1')).toBe(0);
    expect(countUnreadForUser(msgs, 'u3')).toBe(1);
  });
  it('handles empty input', () => {
    expect(countUnreadForUser(undefined, me)).toBe(0);
  });
});
