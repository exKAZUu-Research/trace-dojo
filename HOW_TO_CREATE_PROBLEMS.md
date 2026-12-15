## Course and lecture manifests

Each course under `src/problems/catalog/java/` has a `manifest.ts` that imports lectures in teaching order. Keep the configured lecture ID at its original array index. The slot also determines deadlines and visit history. A missing ID leaves the slot visible in the course with no handout link. Course and lecture together identify a route because courses can share lecture IDs.

Each numbered lecture directory has two files.

- In `problems.ts`, give each problem a local key, title and program. Preserve the exact program text, including whitespace. A `<1-4>` placeholder selects an integer from 1 through 3 using the problem seed.
- In `manifest.ts`, use `defineLecture` to select problems by local key. Declare `main` in display order and provide a list of dedicated tracing keys in `practice`. Choose an ordered `challenge` list for each format. Omitted lists are empty.

The resolver prefixes each key with the course's `problemIdPrefix` to produce a globally unique source ID. The main item helpers from `mainItemsFor(problems)` accept a key and optional `{ id, seed }`. An explicit ID is the full public exercise ID. Otherwise the resolver appends a hyphen and the format to the source ID. Every public exercise ID, explicit or derived, must contain one or more ASCII letters, digits, hyphens or underscores so it fits in a single URL segment. Only a regular item may reuse its own source ID. Preserve public IDs because existing URLs, sessions and grades depend on them.

The Java courses use `publishedRegularFor(problems)` to publish each ordinary assignment under its key and show its original title. A new assignment attempt gets its own seed. Reopening an unfinished attempt keeps its seed and trace position. An explicit item seed is fixed across attempts.

To publish a generated Java assignment, use `fillInBlank(key)` or `bugFix(key)` from `mainItemsFor(problems)` in the lecture's `main` list. The browser worker uses the source, the session seed and the source’s rules for that format to prepare the exercise. For a session-seeded assignment, the worker tries up to eight distinct number combinations, starting with the seeded draw and varying the leftmost placeholder first. Make sure every combination can produce a valid exercise, especially when there are more than eight. Explicit seeds and exercise-ID defaults use the first draw only. The first accepted result saves the program and judging target in `ProblemSession.generatedProblem`. Reopening the assignment restores that snapshot even after the source changes. The editor restores a matching local draft or the last submitted code. Submissions count toward ordinary progress in `ProblemSubmission`.

## Practice and challenges

The universities share the same dedicated challenge list across all three formats within each lecture. The checking course uses its main sources for challenges. Practice has a separate list of ordinary tracing problems.

When withdrawing a tracing challenge, keep its original program and key in `problems.ts` and leave the key out of `practice` while learners still have open attempts. Moving the key to practice blocks those attempts. Registration rejects blank markers, empty programs and practice keys reused in main assignments or challenges. Starting again in a university course selects only current regular challenges. The checking course also resumes older regular challenges with available programs. Practice always requires membership in the lecture's current practice list.

## Python problems

The public problem pages under `/public-problems/python`, which require sign-in and record progress on the server as the course pages do (under course IDs prefixed with `python:`), offer Python counterparts of the Java problems from `src/problems/catalog/python/`, which is not a course manifest: register them there, not in the manifests, whose problems appear in the courses that require signing in. `regular.ts` holds the ordinary templates and `regularLectures.ts` their names and lectures. `tuBeginner1/` and `tuBeginner2/` hold the challenge bank, from which the public pages' challenge mode draws regular problems and, through `src/problems/generation/languages/python/`, fill-in-blank and bug-fix exercises, editing the constructs that `generation.ts` gives each lecture.

Prefix every ID with `python`, and give each lecture as many problems as its Java counterpart. Keep the learning objective and a similar number of trace steps, but change the route, the values, and the title, so that the answer to the Java problem does not solve the Python one.

- Use only black turtles, and never put two turtles on one cell: the board editor can enter neither.
- Give module-level variables names that start with a lowercase letter. Step mode takes a capitalized name for a class variable, whose value it does not carry over a function call.
- Avoid values of type `float`: learners would have to enter `2.0` as `2`.

## Generated exercises

In `problems.ts`, add `generation` to each source published as a blank or a repair. Give every generated format you offer a nonempty list of rules. A regular-only source may omit `generation`. For example, this source asks the learner to fill in an arithmetic operator or repair a logical operator.

```ts
export const problems = {
  step: {
    title: 'A conditional step',
    program: `class Main {
  public static void main(String[] args) {
    Turtle t = new Turtle(2 + 1, 0);
    if (true && false) t.forward();
  }
}`,
    generation: {
      fillInBlank: [{ selector: 'arithmeticOperator' }],
      bugFix: [{ selector: 'logicalOperator' }],
    },
  },
} as const;
```

Each rule selects eligible source ranges. The generator combines their matches, merges duplicate ranges and samples the distinct ranges without giving earlier rules priority. A language can narrow a selector with an optional `context`. Java accepts only rules without a context.

For the university Java courses, use the cumulative sets in `src/problems/catalog/java/selectors.ts`, such as `generation: generation.variables`. The Java generator also uses the entire selected set to check the prerequisites of replacement edits. Narrowing this set can change both the eligible ranges and the replacements available at each one.

The same rules apply to main assignments and challenges for the same source and format. Keep fixed seeds on main items or use the course defaults. New challenges use random seeds.

The candidate contracts are documented beside `rules` in `src/problems/generation/languages/java/rules.ts`. Selection and resource limits are documented in `src/problems/generation/generate.ts` and `candidates.ts`.

Do not write blank markers, starter programs, or per-problem replacement edits in the catalog. The generator derives one blank or one source-range mutation from a correct program, validates it with the interpreter, and derives the expected final turtle state. Programs without a turtle at the end cannot serve as generated exercises, because grading compares only the final board and turtles. Neither can programs that fail compilation, exceed execution limits, or terminate with an uncaught exception. Of the latter, only programs that intentionally end with an uncaught exception can still serve as ordinary tracing problems; compilation failures and execution-limit failures cannot be traced.

The browser worker generates a new challenge exercise from the offered sources. Start and Next check the session again when the browser returns the display and target. The browser grades submissions against the saved target and sends the verdict to the server. Generated challenge sessions persist their displayed source and judging target in `ExerciseSession.generatedProblem`. Resuming or grading uses this snapshot even after a source or policy change. When learners return to an unfinished blank or bug repair challenge that predates snapshots, they start a new exercise. Their earlier submissions and completion records remain in the database. Submissions remain separate from ordinary progress in `ExerciseSubmission`.

## Trace annotations

Add `// atomic` (`# atomic` in Python) at the end of a method or constructor declaration line, up to the line containing its opening brace, to hide its internal trace steps. For example:

```java
void turnTwice() { // atomic
    turtle.turnRight();
    turtle.turnRight();
}
```

The interpreter records traces using these rules:

- Expression statements and initialized local variables and fields record the resulting state. Constant static field initializers do not record a step because their values are already available before class initialization.
- A `for` loop records initialization and updates. An enhanced `for` loop records iteration-variable assignment; for reference values other than `String`, it records only when the observable board, turtles, or variables changed since the previous step.
- `return`, `if`, `while`, and declarations without initializers do not themselves record steps.
- A statement consisting only of a call or object creation normally omits its own step when execution inside that call already recorded the result. It records a resulting step when an atomic call is involved or observable state changed after the last internal step. Assigning a returned value to a local variable records the assignment as well.
- Atomic methods suppress steps inside their nested calls too. A call in an unrecorded statement, such as an `if` condition or a `return`, does not acquire an extra step merely because it is atomic. An atomic annotation outside a declaration is a compile error.
- Variable tables show in-scope locals except unnamed `_` variables, receiver fields, and nonconstant static fields. Objects and arrays expose their referenced contents. Turtles no longer reachable from variables disappear from the board.

## Validation

Run `bun run verify` and the relevant tests. `test/unit/problemData.test.ts` checks ordinary templates; intentional uncaught-exception examples are listed in its `problemsEndingWithException` set. `test/unit/pythonCatalog.test.ts` checks the Python problems, `test/unit/javaChallengeCatalog.test.ts` checks generated exercises from the independent bank, and `test/unit/generatedChallenges.test.ts` checks generation behavior.

Open the applicable lecture and check both tracing and challenge displays. Verify the drawing, visible variables, stopping points, and whether the generated edit matches the lecture's learning objectives. Generation establishes executable behavior, not educational difficulty.
