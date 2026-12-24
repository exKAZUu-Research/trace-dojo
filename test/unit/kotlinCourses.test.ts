import { assert, expect, test } from 'vitest';

import { lecturesByCourse, sourcesById } from '../../src/problems/courses/mainEntries';
import { gradeFillInBlankCode } from '../../src/problems/fillInBlank/grade';
import { instantiateGeneratedChallenge } from '../../src/problems/generation/instantiate';
import { instantiateTemplate } from '../../src/problems/instantiateTemplate';
import { getCourseLanguage } from '../../src/problems/problemData';
import { nodeRunner } from '../helpers/nodeProblems';

const kotlinCourses = [
  { courseId: 'kotlinTuBeginner1', javaCourseId: 'tuBeginner1' },
  { courseId: 'kotlinTuBeginner2', javaCourseId: 'tuBeginner2' },
];
/** The Java topics whose Kotlin counterparts teach the Kotlin construct that replaces the Java one. */
const kotlinTopics: Record<string, string> = {
  switch文を使おう: 'when式を使おう',
  メソッドを使おう: '関数を使おう',
  静的メソッド: 'companion objectの関数',
  静的フィールド: 'companion objectのプロパティ',
};
const minimumProblemsPerTopic = 2;
const minimumChallenges = 5;
const lectures = kotlinCourses.flatMap(({ courseId, javaCourseId }) => {
  const javaLectures = lecturesByCourse.get(javaCourseId) ?? [];
  return (lecturesByCourse.get(courseId) ?? []).map((lecture, index) => ({
    name: `${courseId} lecture ${index + 1}`,
    courseId,
    lecture,
    javaLecture: javaLectures[index],
    /**
     * The share of random choices that the most common final board may take, which is the chance that a copied answer
     * fits. The movement lecture and the class-centred second course have fewer values to vary than the rest.
     */
    limit: courseId === 'kotlinTuBeginner1' && index > 0 ? 1 / 3 : 1 / 2,
  }));
});
const sources = lectures.flatMap(({ name, lecture, limit }) =>
  [...lecture.main, ...lecture.challenge.regular].map((id) => ({
    name,
    id,
    program: sourcesById.get(id)!.program,
    limit,
    isChallenge: lecture.challenge.regular.includes(id),
  }))
);
/** Problems that show how an uncaught exception stops a program, like the Java problems they correspond to. */
const problemsEndingWithException = new Set(['kotlinException2', 'kotlinException5']);
const randomNumber = /<(\d+)-(\d+)>/;

test.each(kotlinCourses)(
  '$courseId has a counterpart of each lecture of $javaCourseId',
  ({ courseId, javaCourseId }) => {
    expect(lecturesByCourse.get(courseId)).toHaveLength(lecturesByCourse.get(javaCourseId)!.length);
  }
);

test.each(lectures)(
  '$name keeps each Java topic and at most as many problems as Java',
  ({ courseId, lecture, javaLecture }) => {
    expect(getCourseLanguage(courseId)).toBe('kotlin');
    expect(lecture.main.length).toBeLessThanOrEqual(javaLecture.main.length);
    expect(lecture.challenge.regular.length).toBeLessThanOrEqual(javaLecture.challenge.regular.length);
    expect(lecture.challenge.regular.length).toBeGreaterThanOrEqual(minimumChallenges);
    const titles = lecture.main.map((id) => sourcesById.get(id)!.title);
    const topics = titles.map((title) => /^(.+)\((\d+)\)$/.exec(title)?.[1]);
    for (const javaTopic of new Set(javaLecture.main.map((id) => topicOf(sourcesById.get(id)!.title)))) {
      const topic = kotlinTopics[javaTopic] ?? javaTopic;
      expect(topics.filter((t) => t === topic).length, topic).toBeGreaterThanOrEqual(minimumProblemsPerTopic);
    }
    // Each topic numbers its problems from one in the order the lecture lists them.
    const numbers = new Map<string, number>();
    for (const [index, title] of titles.entries()) {
      const topic = topics[index]!;
      numbers.set(topic, (numbers.get(topic) ?? 0) + 1);
      expect(title).toBe(`${topic}(${numbers.get(topic)})`);
    }
  }
);

function topicOf(title: string): string {
  return title.replace(/\(\d+\)$/, '');
}

test.each(lectures)('$name has no two programs that differ only in their numbers', ({ lecture }) => {
  const ids = [...lecture.main, ...lecture.challenge.regular];
  const shapes = ids.map((id) =>
    sourcesById
      .get(id)!
      .program.replaceAll(/<\d+-\d+>|\d+/g, 'N')
      .replaceAll(/\s+/g, ' ')
      // `Turtle()` starts at (0, 0), so it differs from `Turtle(N, N)` only in numbers.
      .replaceAll('Turtle()', 'Turtle(N, N)')
  );
  const duplicates = ids.filter((_, index) => shapes.indexOf(shapes[index]) !== index);
  expect(duplicates).toEqual([]);
});

test.each(sources)('$name: $id runs to its end and leaves turtles that learners can place', async ({ id, program }) => {
  expect(program).toMatch(/^fun main\(\) \{$/m);
  // Learners would have to enter a Double such as 2.0 as 2.
  expect(program).not.toMatch(/\d\.\d/);
  expect(warnedDeclarations(program)).toEqual([]);
  const executedLines = new Set<string>();
  for (const choice of programChoices(program)) {
    const { traceItems, uncaughtException } = await instantiateTemplate(nodeRunner, choice, '', 'kotlin');
    executedLines.add(JSON.stringify([...new Set(traceItems.map(({ line }) => line))].toSorted((a, b) => a - b)));
    expect(uncaughtException !== undefined, `${choice}\n${uncaughtException}`).toBe(
      problemsEndingWithException.has(id)
    );
    expect(traceItems.at(-1)?.turtles).not.toEqual([]);
    for (const { turtles } of traceItems) {
      // The board editor puts only black turtles, one on each cell.
      expect(turtles.every(({ color }) => color === '#')).toBe(true);
      expect(new Set(turtles.map(({ x, y }) => `${x},${y}`)).size).toBe(turtles.length);
    }
  }
  // A random number must not skip the construct the problem teaches, such as an else branch.
  expect(executedLines.size).toBe(1);
});

/**
 * The `val` and `var` declarations that the Kotlin compiler would warn about: a name never read again, or a `var`
 * never assigned again. A name declared in several places counts as used where any of them is.
 */
function warnedDeclarations(program: string): string[] {
  const declared = [...program.matchAll(/\b(val|var)\s+([\p{L}_][\p{L}\d_]*)/gu)];
  return declared.flatMap(([, keyword, name]) => {
    const uses = program.match(new RegExp(`(?<![\\p{L}\\d_])${name}(?![\\p{L}\\d_])`, 'gu'))?.length ?? 0;
    const declarations = declared.filter((match) => match[2] === name).length;
    if (uses <= declarations) return [`${name} is never used`];
    const write = new RegExp(
      `(?<![\\p{L}\\d_])${name}\\s*([-+*/%]?=(?!=)|\\+\\+|--)|(\\+\\+|--)${name}(?![\\p{L}\\d_])`,
      'u'
    );
    const rest = program.replaceAll(new RegExp(`\\b(val|var)\\s+${name}(?![\\p{L}\\d_])[^=\\n]*=?`, 'gu'), '');
    return keyword === 'var' && !write.test(rest) ? [`var ${name} is never assigned again`] : [];
  });
}

test.each(sources)(
  '$name: $id gives one final board to at most $limit of its random choices',
  async ({ program, limit }) => {
    const choices = programChoices(program);
    const counts = new Map<string, number>();
    for (const choice of choices) {
      const { traceItems } = await instantiateTemplate(nodeRunner, choice, '', 'kotlin');
      const { board, turtles } = traceItems.at(-1)!;
      const answer = JSON.stringify([board, turtles.map(({ x, y, dir }) => `${x},${y},${dir}`).toSorted()]);
      counts.set(answer, (counts.get(answer) ?? 0) + 1);
    }
    expect(Math.max(...counts.values()) / choices.length).toBeLessThanOrEqual(limit);
  }
);

/** Every program a template can become, one for each choice of its random numbers. */
function programChoices(template: string): string[] {
  let programs = [template];
  while (randomNumber.test(programs[0]))
    programs = programs.flatMap((program) => {
      const [marker, min, max] = randomNumber.exec(program)!;
      return Array.from({ length: Number(max) - Number(min) }, (_, i) =>
        program.replace(marker, String(Number(min) + i))
      );
    });
  return programs;
}

test.each(
  sources
    .filter(({ isChallenge }) => isChallenge)
    .flatMap((source) => (['fillInBlank', 'bugFix'] as const).map((format) => ({ ...source, format })))
)('$name: $id generates playable $format exercises', async ({ id, format }) => {
  // Each seed also draws the source's random numbers, so several seeds cover several of its programs.
  for (const seed of ['catalog-coverage', 'seed-1', 'seed-2', 'seed-3']) {
    const exercise = await instantiateGeneratedChallenge(id, seed, format);
    assert.isDefined(exercise, seed);
    expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.correctProgram, 'kotlin')).toEqual({
      status: 'correct',
    });
    expect(await gradeFillInBlankCode(nodeRunner, exercise, exercise.displayProgram, 'kotlin')).toMatchObject({
      status: 'incorrect',
    });
  }
});

// These seeds draw a blank in code that never runs or over a value that does not matter unless such blanks are rejected.
test.each([
  { id: 'kotlinChallengeI5OverlappingRanges', seed: 'seed-3', answer: '右を向く' },
  { id: 'kotlinChallengeI4UpdatedCondition', seed: 'seed-52', answer: 'unused' },
  { id: 'kotlinChallengeI5StateCycle', seed: 'seed-30', answer: '==' },
  { id: 'kotlinChallengeI5AssignmentPriority', seed: 'seed-22', answer: '; if (false)' },
  { id: 'kotlinChallengeI5DefaultTransition', seed: 'seed-38', answer: '99' },
  { id: 'kotlinChallengeI8ReverseArray', seed: 'seed-38', answer: '99' },
  { id: 'kotlinChallengeII2DelayedRequest', seed: 'seed-1', answer: '99' },
])('the blank of $id cannot be solved with $answer', async ({ id, seed, answer }) => {
  const exercise = await instantiateGeneratedChallenge(id, seed, 'fillInBlank');
  assert.isDefined(exercise);
  const program = exercise.displayProgram.replace('【1】', answer);
  expect(await gradeFillInBlankCode(nodeRunner, exercise, program, 'kotlin')).toMatchObject({ status: 'incorrect' });
});
