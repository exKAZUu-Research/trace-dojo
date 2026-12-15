## Correct programs

Define ordinary Java source templates in `src/problems/catalog/java/regular.ts`. Register each name and its lecture membership in `src/problems/courses/definitions.ts`.

A `<1-4>` placeholder selects an integer from 1 through 3 using the problem seed; the upper bound is exclusive. The Java interpreter under `src/java/` executes the instantiated source to produce its trace. Source programs do not need a trailing `.trim()` call.

The challenge bank for the two Java beginner courses lives in `src/problems/catalog/java/tuBeginner1/` and `tuBeginner2/`. Each lecture file defines correct programs with an ID, title, course, lecture index, and Java source. All three challenge formats draw exclusively from the corresponding lecture's bank.

## Python problems

The public problem pages under `/public-problems/python`, which require sign-in and record progress on the server as the course pages do (under course IDs prefixed with `python:`), offer Python counterparts of the Java problems from `src/problems/catalog/python/`. The directory mirrors `src/problems/catalog/java/`: `regular.ts` holds the ordinary templates, and `tuBeginner1/` and `tuBeginner2/` hold the challenge bank, from which the public pages' challenge mode draws regular problems and, through `src/problems/generation/languages/python/`, fill-in-blank and bug-fix exercises. Register each ordinary problem's name and lecture in `regularLectures.ts`, not in `src/problems/courses/definitions.ts`, whose problems appear in the courses that require signing in.

Prefix every ID with `python`, and give each lecture as many problems as its Java counterpart. Keep the learning objective and a similar number of trace steps, but change the route, the values, and the title, so that the answer to the Java problem does not solve the Python one.

- Use only black turtles, and never put two turtles on one cell: the board editor can enter neither.
- Give module-level variables names that start with a lowercase letter. Step mode takes a capitalized name for a class variable, whose value it does not carry over a function call.
- Avoid values of type `float`: learners would have to enter `2.0` as `2`.

## Generated exercises

Configure candidate selectors per course and lecture in `src/problems/courses/generationPolicies.ts`. The candidate contracts are documented beside `rules` in `src/problems/generation/languages/java/rules.ts`; selection and resource-limit contracts are documented in `src/problems/generation/generate.ts` and `candidates.ts`.

Do not write blank markers, starter programs, or per-problem replacement edits in the catalog. The generator derives one blank or one source-range mutation from a correct program, validates it with the interpreter, and derives the expected final turtle state. Programs without a turtle at the end cannot serve as generated exercises, because grading compares only the final board and turtles. Neither can programs that fail compilation, exceed execution limits, or terminate with an uncaught exception. Of the latter, only programs that intentionally end with an uncaught exception can still serve as ordinary tracing problems; compilation failures and execution-limit failures cannot be traced.

The browser worker generates a new challenge from the offered sources. Start and Next check the session again when the browser returns the display and target. The browser grades submissions against the saved target and sends the verdict to the server. Generated sessions persist their displayed source and judging target in `ExerciseSession.generatedProblem`. Resuming or grading uses this snapshot even after a source or policy change. When learners return to an unfinished blank or bug repair challenge that predates snapshots, they start a new exercise. Their earlier submissions and completion records remain in the database. Submissions remain separate from ordinary progress in `ExerciseSubmission`.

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
