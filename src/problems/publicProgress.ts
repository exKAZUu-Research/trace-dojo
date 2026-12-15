import { useLocalStorage } from '@willbooster/shared-lib-react';
import { z } from 'zod';

import { generatedProblemSchema, type GeneratedProblemSnapshot } from './generation/snapshot';
import type { RegularExerciseState } from './regular/exerciseProblem';

const STORAGE_KEY = 'trace-dojo.publicProblems.python';

const problemTypeSchema = z.enum(['executionResult', 'step']);

const attemptSchema = z.object({
  seed: z.string(),
  problemType: problemTypeSchema,
  traceItemIndex: z.number().int().nonnegative(),
  incorrectCount: z.number().int().nonnegative(),
  completedAt: z.iso.datetime().optional(),
});

const challengeSchema = z.object({
  sessionId: z.number().int().positive(),
  problemId: z.string(),
  seed: z.string(),
  problemType: problemTypeSchema,
  traceItemIndex: z.number().int().nonnegative(),
  completed: z.boolean(),
  ended: z.boolean(),
});

const editingChallengeSchema = z.object({
  sessionId: z.number().int().positive(),
  problemId: z.string(),
  problem: generatedProblemSchema,
  completed: z.boolean(),
  ended: z.boolean(),
});

const progressSchema = z.object({
  /** Every attempt at each regular problem, oldest first, as a course page keeps a problem session for each. */
  problems: z.record(z.string(), z.array(attemptSchema)),
  /** The latest regular challenge of each lecture, keyed by `courseId/lectureId`. */
  challenges: z.record(z.string(), challengeSchema),
  /** The latest fill-in-blank or bug-fix challenge of each lecture, keyed by `courseId/lectureId/format`. */
  editingChallenges: z.record(z.string(), editingChallengeSchema).default({}),
});

export type PublicProblemAttempt = z.infer<typeof attemptSchema>;
type PublicProgress = z.infer<typeof progressSchema>;
type Challenge = z.infer<typeof challengeSchema>;
export type EditingChallenge = z.infer<typeof editingChallengeSchema>;

const EMPTY_PROGRESS: PublicProgress = { problems: {}, challenges: {}, editingChallenges: {} };

/** What this browser has recorded about the public problems; it is empty until the page hydrates. */
export function usePublicProgress(): PublicProgress {
  const [progress] = useLocalStorage(STORAGE_KEY, EMPTY_PROGRESS, {
    parseAfterJsonParse: (value) => progressSchema.parse(value),
  });
  return progress;
}

/** Returns the index of the attempt to show, starting a new one unless an unfinished one is left. */
export function openAttempt(problemId: string): number {
  return updateProgress(({ problems }) => {
    const attempts = (problems[problemId] ??= []);
    const unfinishedIndex = attempts.findIndex((attempt) => !attempt.completedAt);
    if (unfinishedIndex !== -1) return unfinishedIndex;
    attempts.push({ seed: crypto.randomUUID(), problemType: 'executionResult', traceItemIndex: 0, incorrectCount: 0 });
    return attempts.length - 1;
  });
}

export function recordAttemptSubmission(
  problemId: string,
  attemptIndex: number,
  isCorrect: boolean,
  isCompleted: boolean
): void {
  updateAttempt(problemId, attemptIndex, (attempt) => {
    if (!isCorrect) attempt.incorrectCount += 1;
    if (isCompleted) attempt.completedAt = new Date().toISOString();
  });
}

export function moveAttemptToStep(problemId: string, attemptIndex: number, traceItemIndex: number): void {
  updateAttempt(problemId, attemptIndex, (attempt) => {
    attempt.problemType = 'step';
    attempt.traceItemIndex = traceItemIndex;
  });
}

/** Resumes the lecture's challenge unless it was ended, as the course pages' challenge mode does. */
export function startChallenge(lectureKey: string, candidates: readonly string[]): RegularExerciseState {
  return updateProgress(({ challenges }) => {
    const challenge = challenges[lectureKey];
    if (challenge && !challenge.ended) return toState(challenge);
    return toState((challenges[lectureKey] = drawChallenge(challenge, candidates)));
  });
}

export function nextChallenge(
  lectureKey: string,
  sessionId: number,
  candidates: readonly string[]
): RegularExerciseState {
  return updateChallenge(lectureKey, sessionId, (challenge, challenges) =>
    toState((challenges[lectureKey] = drawChallenge(challenge, candidates)))
  );
}

export function endChallenge(lectureKey: string, sessionId: number): void {
  updateChallenge(lectureKey, sessionId, (challenge) => {
    challenge.ended = true;
  });
}

export function switchChallengeToStep(lectureKey: string, sessionId: number): RegularExerciseState {
  return updateChallenge(lectureKey, sessionId, (challenge) => {
    if (!challenge.completed && !(challenge.problemType === 'step' && challenge.traceItemIndex === 1)) {
      challenge.problemType = 'step';
      challenge.traceItemIndex = 1;
    }
    return toState(challenge);
  });
}

export function submitChallenge(
  lectureKey: string,
  input: {
    sessionId: number;
    context: { problemType: 'executionResult' | 'step'; traceItemIndex: number };
    isCorrect: boolean;
    isLastStep: boolean;
  }
): RegularExerciseState {
  return updateChallenge(lectureKey, input.sessionId, (challenge) => {
    if (
      challenge.completed ||
      challenge.problemType !== input.context.problemType ||
      challenge.traceItemIndex !== input.context.traceItemIndex
    )
      throw new Error('The challenge has moved on in another tab');
    if (!input.isCorrect) return toState(challenge);
    if (challenge.problemType === 'executionResult' || input.isLastStep) challenge.completed = true;
    else challenge.traceItemIndex += 1;
    return toState(challenge);
  });
}

/** The lecture's fill-in-blank or bug-fix challenge, which a page resumes unless it was ended. */
export function readEditingChallenge(challengeKey: string): EditingChallenge | undefined {
  return readProgress().editingChallenges[challengeKey];
}

/** Records a newly generated exercise as the challenge's next problem. */
export function saveEditingChallenge(
  challengeKey: string,
  { problemId, snapshot }: { problemId: string; snapshot: GeneratedProblemSnapshot }
): EditingChallenge {
  return updateProgress(({ editingChallenges }) => {
    const sessionId = (editingChallenges[challengeKey]?.sessionId ?? 0) + 1;
    return (editingChallenges[challengeKey] = {
      sessionId,
      problemId,
      problem: snapshot,
      completed: false,
      ended: false,
    });
  });
}

export function completeEditingChallenge(challengeKey: string, sessionId: number): void {
  updateEditingChallenge(challengeKey, sessionId, (challenge) => {
    challenge.completed = true;
  });
}

export function endEditingChallenge(challengeKey: string, sessionId: number): void {
  updateEditingChallenge(challengeKey, sessionId, (challenge) => {
    challenge.ended = true;
  });
}

function drawChallenge(previous: Challenge | undefined, candidates: readonly string[]): Challenge {
  const choices = candidates.length > 1 ? candidates.filter((id) => id !== previous?.problemId) : candidates;
  const problemId = choices[Math.floor(Math.random() * choices.length)];
  if (!problemId) throw new Error('The lecture has no challenge problems');
  return {
    sessionId: (previous?.sessionId ?? 0) + 1,
    problemId,
    seed: crypto.randomUUID(),
    problemType: 'executionResult',
    traceItemIndex: 0,
    completed: false,
    ended: false,
  };
}

function toState({
  sessionId,
  problemId,
  seed,
  problemType,
  traceItemIndex,
  completed,
}: Challenge): RegularExerciseState {
  return { problemFormat: 'regular', sessionId, problemId, seed, problemType, traceItemIndex, completed };
}

function updateAttempt(problemId: string, attemptIndex: number, update: (attempt: PublicProblemAttempt) => void): void {
  updateProgress(({ problems }) => {
    const attempt = problems[problemId]?.[attemptIndex];
    if (!attempt) throw new Error(`The attempt at ${problemId} was removed`);
    update(attempt);
  });
}

function updateChallenge<T>(
  lectureKey: string,
  sessionId: number,
  update: (challenge: Challenge, challenges: PublicProgress['challenges']) => T
): T {
  return updateProgress(({ challenges }) => {
    const challenge = challenges[lectureKey];
    if (challenge?.sessionId !== sessionId || challenge.ended)
      throw new Error('The challenge has moved on in another tab');
    return update(challenge, challenges);
  });
}

function updateEditingChallenge(
  challengeKey: string,
  sessionId: number,
  update: (challenge: EditingChallenge) => void
): void {
  updateProgress(({ editingChallenges }) => {
    const challenge = editingChallenges[challengeKey];
    if (challenge?.sessionId !== sessionId || challenge.ended)
      throw new Error('The challenge has moved on in another tab');
    update(challenge);
  });
}

/** Reads the stored progress afresh, so that consecutive updates never start from a stale render. */
function updateProgress<T>(update: (progress: PublicProgress) => T): T {
  const progress = readProgress();
  const result = update(progress);
  const json = JSON.stringify(progress);
  localStorage.setItem(STORAGE_KEY, json);
  globalThis.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY, newValue: json }));
  return result;
}

function readProgress(): PublicProgress {
  try {
    return progressSchema.parse(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'));
  } catch {
    return structuredClone(EMPTY_PROGRESS);
  }
}
