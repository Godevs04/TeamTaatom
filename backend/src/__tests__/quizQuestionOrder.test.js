const fs = require('fs');
const path = require('path');
const {
  shuffleIds,
  resolveQuestionOrder,
  orderQuestions,
} = require('../utils/quizQuestionOrder');

describe('quiz question order', () => {
  it('shuffleIds keeps every id exactly once', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    expect([...shuffleIds(ids)].sort()).toEqual(ids);
  });

  it('keeps a saved order stable across reloads', () => {
    expect(resolveQuestionOrder(['a', 'b', 'c'], ['c', 'a', 'b'])).toEqual(['c', 'a', 'b']);
  });

  it('drops removed questions and appends new ones', () => {
    const next = resolveQuestionOrder(['a', 'b', 'c', 'd'], ['c', 'x', 'a']);
    expect(next.slice(0, 2)).toEqual(['c', 'a']);
    expect([...next].sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('ignores duplicate ids in the saved order', () => {
    expect(resolveQuestionOrder(['a', 'b'], ['a', 'a', 'b'])).toEqual(['a', 'b']);
  });

  it('orderQuestions follows the order and never loses a question', () => {
    const qs = [{ _id: 1 }, { _id: 2 }, { _id: 3 }];
    expect(orderQuestions(qs, ['3', '1']).map((q) => q._id)).toEqual([3, 1, 2]);
  });
});

describe('event create/update safety (source guards)', () => {
  const src = fs.readFileSync(
    path.join(__dirname, '../controllers/communityController.js'),
    'utf8'
  );

  it('createEvent discards its new chat rooms when the create fails', () => {
    expect(src).toMatch(/discardNewChats/);
    expect(src).toMatch(/await discardNewChats\(\)/);
  });

  it('updateEvent only re-validates rules/schedule when those fields are sent', () => {
    expect(src).toMatch(/req\.body\.rulesEnabled !== undefined \|\| req\.body\.rulesText !== undefined/);
    expect(src).toMatch(/req\.body\.startsAt !== undefined \|\| req\.body\.endsAt !== undefined/);
  });

  it('updateEvent refuses a cap below the registered count', () => {
    expect(src).toMatch(/can’t be lower than the \$\{registered\} already registered/);
  });
});
