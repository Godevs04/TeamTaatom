const fs = require('fs');
const path = require('path');
const {
  quizAvailability,
  canEditQuizQuestions,
  QUIZ_GRACE_MS,
} = require('../utils/quizAvailability');

const MIN = 60 * 1000;
const NOW = Date.UTC(2027, 0, 12, 12, 0, 0);
const at = (offsetMin) => new Date(NOW + offsetMin * MIN);

describe('quizAvailability', () => {
  it('is scheduled before the start', () => {
    expect(quizAvailability({ startsAt: at(30) }, 0, NOW).state).toBe('scheduled');
    expect(quizAvailability({ startsAt: at(30) }, 5, NOW).state).toBe('scheduled');
  });

  it('prepares during the grace window when there are no questions', () => {
    const a = quizAvailability({ startsAt: at(-3) }, 0, NOW);
    expect(a.state).toBe('preparing');
    expect(a.missingQuestions).toBe(true);
  });

  it('goes on hold once the grace window passes with no questions', () => {
    const a = quizAvailability({ startsAt: at(-11) }, 0, NOW);
    expect(a.state).toBe('on_hold');
    expect(a.readyToRelease).toBe(false);
    expect(QUIZ_GRACE_MS).toBe(10 * MIN);
  });

  it('is live when questions were ready before start', () => {
    expect(
      quizAvailability({ startsAt: at(-60), quizFirstQuestionsAt: at(-120) }, 4, NOW).state
    ).toBe('live');
  });

  it('is live when the host uploads inside the grace window', () => {
    expect(
      quizAvailability({ startsAt: at(-8), quizFirstQuestionsAt: at(-2) }, 4, NOW).state
    ).toBe('live');
  });

  it('keeps a LATE upload on hold until the host releases it', () => {
    const late = { startsAt: at(-45), quizFirstQuestionsAt: at(-5) };
    const held = quizAvailability(late, 4, NOW);
    expect(held.state).toBe('on_hold');
    expect(held.readyToRelease).toBe(true);
    expect(quizAvailability({ ...late, quizReleasedAt: at(-1) }, 4, NOW).state).toBe('live');
  });

  it('does not change events that already have questions but no timestamp (legacy)', () => {
    expect(quizAvailability({ startsAt: at(-500) }, 6, NOW).state).toBe('live');
  });

  it('lets hosts edit until the quiz is live', () => {
    expect(canEditQuizQuestions({ startsAt: at(30) }, 3, NOW)).toBe(true);
    expect(canEditQuizQuestions({ startsAt: at(-3) }, 0, NOW)).toBe(true);
    expect(canEditQuizQuestions({ startsAt: at(-30) }, 0, NOW)).toBe(true);
    expect(
      canEditQuizQuestions({ startsAt: at(-30), quizFirstQuestionsAt: at(-2) }, 3, NOW)
    ).toBe(true);
    expect(
      canEditQuizQuestions({ startsAt: at(-60), quizFirstQuestionsAt: at(-90) }, 3, NOW)
    ).toBe(false);
  });
});

describe('quiz hold wiring (source guards)', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, p), 'utf8');
  const controller = read('../controllers/communityController.js');
  const job = read('../jobs/eventReminderPoll.js');
  const routes = read('../routes/connectRoutes.js');

  it('checks the hold BEFORE the "window ended" error when starting the quiz', () => {
    const start = controller.slice(controller.indexOf('const startQuizAttempt'));
    expect(start.indexOf("availability.state === 'on_hold'")).toBeGreaterThan(-1);
    expect(start.indexOf("availability.state === 'on_hold'")).toBeLessThan(
      start.indexOf('Quiz window has ended')
    );
  });

  it('lets hosts upload / edit questions after start while the quiz is not live', () => {
    expect(controller).toMatch(/canEditQuizQuestions\(event, priorCount\)/);
    expect(controller).not.toMatch(/Cannot edit questions after the event has started/);
  });

  it('release extends the end time by the delay and notifies registrants', () => {
    expect(controller).toMatch(/event\.endsAt\.getTime|new Date\(event\.endsAt\)\.getTime\(\) \+ delayMs/);
    expect(controller).toMatch(/changeKind: 'quiz_released'/);
  });

  it('job nudges hosts before start and puts the quiz on hold', () => {
    expect(job).toMatch(/quizMissing24h/);
    expect(job).toMatch(/quizMissing10m/);
    expect(job).toMatch(/quiz_on_hold/);
  });

  it('exposes status + release routes', () => {
    expect(routes).toMatch(/quiz\/status/);
    expect(routes).toMatch(/quiz\/release/);
  });
});
