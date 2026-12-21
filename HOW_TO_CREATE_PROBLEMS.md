## Course and lecture manifests

Each course under `src/problems/catalog/<language>/` has a `manifest.ts` that imports lectures in teaching order. Keep configured university lecture IDs at their original array indices because slots determine deadlines and visit history. A missing ID leaves a university slot visible with no handout link. C# and JavaScript self-study lectures are always available and may be reordered. Preserve lecture and exercise IDs to keep existing routes and progress. Course and lecture together identify a route because courses can share lecture IDs.

Each numbered lecture directory has two files.

- In `problems.ts`, give each problem a local key, title and program. Preserve the exact program text, including whitespace. A `<1-4>` placeholder selects an integer from 1 through 3 using the problem seed.
- In `manifest.ts`, use `defineLecture` to select problems by local key. Declare `main` in display order and choose ordered lists by format in `practice` and `challenge`. Omitted lists are empty.

The resolver prefixes each key with the course's `problemIdPrefix` to produce a globally unique source ID. The main item helpers from `mainItemsFor(problems)` accept a key and optional `{ id, seed }`. An explicit ID is the full public exercise ID. Otherwise the resolver appends a hyphen and the format to the source ID. Every public exercise ID, explicit or derived, must contain one or more ASCII letters, digits, hyphens or underscores so it fits in a single URL segment. Only a regular item may reuse its own source ID. Preserve public IDs because existing URLs, sessions and grades depend on them.

The Java courses use `publishedRegularFor(problems)` to publish each ordinary assignment under its key and show its original title. A new assignment attempt gets its own seed. Reopening an unfinished attempt keeps its seed and trace position. An explicit item seed is fixed across attempts.

To publish a generated assignment, use `fillInBlank(key)` or `bugFix(key)` from `mainItemsFor(problems)` in the lecture's `main` list. The browser worker uses the source, the session seed and the source’s rules for that format to prepare the exercise. For a session-seeded assignment, the worker tries up to eight distinct number combinations, starting with the seeded draw and varying the leftmost placeholder first. Make sure every combination can produce a valid exercise, especially when there are more than eight. Explicit seeds and exercise-ID defaults use the first draw only. The first accepted result saves the program and judging target in `ProblemSession.generatedProblem`. Reopening the assignment restores that snapshot even after the source changes. The editor restores a matching local draft or the last submitted code. Submissions count toward ordinary progress in `ProblemSubmission`.

## Practice and challenges

The universities share the same dedicated challenge list across all three formats within each lecture. The checking course uses its main sources for challenges. Practice uses its own dedicated source keys and may publish any combination of `regular`, `fillInBlank`, and `bugFix` formats.

When withdrawing a tracing challenge, keep its original program and key in `problems.ts` and leave the key out of `practice` while learners still have open attempts. Moving the key to practice blocks those attempts. Registration rejects blank markers, empty programs and practice keys reused in main assignments or challenges. Starting again in a university course selects only current regular challenges. The checking course also resumes older regular challenges with available programs. Practice always requires membership in the lecture's current practice list for that format; withdrawing a practice format sends stale attempts to the remaining practice options or back to the lecture after reload while preserving prior submissions.

The lecture menu and exercise routes share one eligibility rule: a challenge choice is shown when the learner can draw a new problem from the lecture's list or resume an eligible saved session (including a completed session awaiting an explicit end) for the current learner and learning period under the course's resume policy.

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

Each rule selects eligible source ranges. The generator combines their matches, merges duplicate ranges and samples the distinct ranges without giving earlier rules priority. Start with the selector alone. Use a broad, reusable `context` only when the same construct appears in different roles and the lesson requires a specific role. Combining an unrestricted selector and a narrower rule for the same selector keeps the full set of candidates. Java accepts only rules without a context.

For the university Java courses, use the cumulative sets in `src/problems/catalog/java/selectors.ts`, such as `generation: generation.variables`. The Java generator also uses the entire selected set to check the prerequisites of replacement edits. Narrowing this set can change both the eligible ranges and the replacements available at each one.

For JavaScript, `{ selector: 'declarationKeyword', context: 'reassignedVariable' }` selects the `let` keyword of a single initialized variable with a later assignment, compound assignment or update directly in the same block. Omitting the context also allows blanks on other single initialized declarations. A repair changes `let` to `const` and can produce the constant assignment TypeError. Grading still compares the final board and turtles, so another valid declaration such as `var` can also pass.

JavaScript rules cover the following sites. Only the selectors listed for the exercise contribute candidates.

- `comparisonOperator` swaps `===` with `!==`, `<` with `<=`, or `>` with `>=` in `if` and `else if` conditions. It also edits single ordering comparisons in `while` and `for` conditions, preserving their direction. `logicalOperator` swaps `&&` with `||` in branch conditions. Parentheses and `!` stay in place.
- `literal` targets the nonnegative decimal integer on the right of a simple loop bound such as `i < 3`. A repair adjusts it by one within the nonnegative safe integer range.
- `arithmeticOperator` covers decimal arithmetic and the `+` in string concatenation. Use exactly representable decimals such as `0.5` and make each turtle coordinate an integer from 0 to 6. For concatenation, use this selector for blanks only. Other operators can coerce strings to numbers and make `length` evaluate to `undefined`, which defaults a turtle coordinate to zero.
- `variableReference` covers direct copies in declarations and assignments. A top-level `const` initialized from a string constant can use another earlier string constant as a repair. In a concatenation of two string constants, either operand can be replaced by the other. Choose different lengths that still fit the board. It also covers the left identifier in a direct branch comparison such as `if (sum >= 3)`. For comparisons, use visible `let` or `const` bindings initialized with numbers, including enclosing loop counters. Keep those bindings numeric throughout the exercise.
- `break` and `continue` select the corresponding unlabeled keyword in a counted `for` loop. Include both selectors to swap them in repairs.
- `updateOperator` can blank or swap `++` and `--` in standalone, top-level postfix statements such as `x++;` and `y--;`. Use a plain variable and choose values that keep both directions on the board. In a counted `for` body, standalone updates on other variables support blanks only. Loop counters and header updates stay intact.
- `call` covers no-argument turtle movement methods, the name of an array's `push(value)` or `pop()` method (blanks only), and a pair of arguments to a top-level function declaration with two named parameters. For a pair, use identifiers or decimal integers. The blank covers both arguments and a repair swaps them. Choose arguments whose order affects the drawing. Use `{ selector: 'call', context: 'argumentList' }` to target only those argument pairs when the function also calls Turtle methods.
- `return` blanks the keyword of a direct value-returning statement in a top-level function. For repairs, return a single parameter or local variable and provide another usable parameter or initialized local declared earlier in the same function body. Store a result in a local when learners need to see the arguments and computation in the trace. A lone `return` may produce no separate trace step.
- `member` blanks `length` on a top-level string constant, an array or a row. String constants can be initialized with a string literal, a copy of an earlier string constant or a concatenation of strings. For array methods and properties, initialize the array with a top-level array literal.
- `array` selects the final fixed index of a numeric array access, including a cell in a jagged row. Repairs move by one within that row's bounds. Use a dense top-level array literal and access its elements only through fixed decimal indices. Trailing commas are fine. Use other selectors for sources that resize arrays or traverse them dynamically.

For collections and objects, use a direct top-level `const` declaration. Keep the receiver name unshadowed and use simple, sequential operations.

- `call` can blank `Map` methods `set`, `get`, `has`, and `delete`, or `Set` methods `add`, `has`, and `delete`. Use an empty constructor and the usual argument count. Repairs swap standalone top-level `Set.add` and `Set.delete` calls. Use `member` to blank `size`.
- `literal` targets a simple string or decimal integer key in `get`, `has`, or `delete`. Register keys with standalone top-level `set` or `add` calls on the same collection. Repairs use a different recorded key of the same kind. Only `has` can reuse a previously registered key removed by a literal `delete`. Both `clear()` and a deletion with a dynamic key discard the recorded keys. A later `get` on the same map rules out changing a deletion key. For key repairs, operate directly on the same named collection at the top level. Do not change keys through aliases, function calls or conditional code. Avoid traversal that depends on a changed collection.
- `member` can blank or swap dot-accessed numeric fields in reads and writes on a flat object literal. `assignment` switches the initializer of a second constant between a shared reference (`point`) and a shallow copy (`{ ...point }`) or blanks that initializer. Change a field afterward and use the affected values in the drawing so the learner must distinguish copying from sharing.

For higher-order functions, closures and classes, use named declarations at the top level.

- `variableReference` can blank or replace a named callback passed to a function, `map` or `filter`. Use callbacks with matching parameter counts, input types and return types. Keep predicates separate from numeric transforms, since a numeric result can act as a truthy or falsy value. Keep callback implementations simple, without calls to other named functions. Use this selector alone when the intended edit is the callback in a two-argument call.
- `call` can change which closure is invoked without arguments. Store the results of the same factory in separate constants and return a named inner function directly. For class instances, call the same zero-argument method on two constants initialized with `new`. The receiver becomes the edit site. Keep these calls outside function bodies and use compatible instances.
- `construction` blanks `new` for a declared class and swaps a pair of simple constructor arguments for repairs. Choose two arguments whose order changes the result.
- `modifier` blanks `static` or `extends`. In classes, `member` blanks `this` or `super`, and also selects `prototype` on the declared class. Use `{ selector: 'member', context: 'super' }` to blank only the parent constructor or method receiver `super`. Read shared values before changing them. Use the resulting instance fields or method results in the drawing so that the effect is visible even when a static or inherited value has no separate row in the trace.

In a search, `comparisonOperator` can select both the branch predicate and the loop bound. Changing `i < values.length` to `i <= values.length` can read beyond the array without throwing. When the learning goal is the branch predicate, use `{ selector: 'comparisonOperator', context: 'branchCondition' }` to select only comparisons in `if` and `else if` conditions. If the loop bound is also a valid target, ensure every variant stays within the array.

Use small, bounded loops. For counted loops, compare the counter with a number and advance it toward that bound only in the `for` header. Never reset or otherwise change the counter in the body. Verify that every path through the loop still terminates when a blank is deleted or a keyword is swapped. Choose inputs that reach the boundary and leave room for one extra iteration on the board. Check each generated variant against the chapter's learning goals and vary the answers across exercises.

The same rules apply to main assignments, practice and challenges for the same source and format. Keep fixed seeds on main items or use the course defaults. New practice and challenge exercises use random seeds.

The candidate contracts are documented beside `rules` in `src/problems/generation/languages/java/rules.ts`. Selection and resource limits are documented in `src/problems/generation/generate.ts` and `candidates.ts`.

Do not write blank markers, starter programs, or per-problem replacement edits in the catalog. The generator derives one blank or one source-range mutation from a correct program, validates it with the interpreter, and derives the expected final turtle state. Programs without a turtle at the end cannot serve as generated exercises, because grading compares only the final board and turtles. Neither can programs that fail compilation, exceed execution limits, or terminate with an uncaught exception. Of the latter, only programs that intentionally end with an uncaught exception can still serve as ordinary tracing problems; compilation failures and execution-limit failures cannot be traced.

The browser worker generates a new practice or challenge exercise from the offered sources. Start and Next check the session again when the browser returns the display and target. The browser grades submissions against the saved target and sends the verdict to the server. Generated practice and challenge sessions persist their displayed source and judging target in `ExerciseSession.generatedProblem`. Resuming or grading a challenge uses this snapshot even after a source or policy change; resuming or continuing practice also requires the session's source to remain in the lecture's current practice list for that format. When learners return to an unfinished blank or bug repair session that predates snapshots, they start a new exercise. Their earlier submissions and completion records remain in the database. Submissions remain separate from ordinary progress in `ExerciseSubmission`.

## C# basics

Use top-level statements and Japanese Turtle commands, for example `Turtle 亀 = new Turtle(2, 2);` followed by `亀.前に進む();`. The editor offers Japanese method completions on explicitly declared Turtle variables. Keep the default color. Use simple local functions before introducing type declarations. Put type declarations after all top-level statements and local functions.

Each chapter has regular exercises followed by five blanks and five repairs. Keep the ten separate challenges in teaching order with three basic, four applied and three advanced programs. Use the same ten for each format and omit practice. Count the actual recorded steps after the initial state, including calls and repetitions. Aim for at most 15 steps per challenge, including repair starters.

In `src/problems/catalog/csharp/basics`, `generation('member', 'array')` selects member blanks and index repairs. A single argument applies to both formats. Pass an array such as `['break', 'continue']` to include multiple selectors. It validates repairs by execution, so a repair must terminate normally with a different board or turtle state.

- `call` selects Japanese movement methods, collection calls, zero-argument local functions, and paired arguments of local functions. On delegates, it selects paired arguments or the delegate variable being called. Use `argumentPairs` for both formats or `{ selector: 'call', context: 'argumentList' }` to select only pairs of arguments to local functions and delegates. Choose arguments whose order affects the drawing. Collection methods include `Add`, `Remove`, `RemoveAt`, `Contains` and `ContainsKey`. Only `Add` and `Remove` can swap.
- `arithmeticOperator` groups addition with subtraction and multiplication with division and remainder. A real literal excludes remainder. Use exact binary fractions throughout the calculation, including replacements. `assignmentOperator` swaps `+=` and `-=`. `updateOperator` swaps standalone top-level postfix increments and decrements.
- `comparisonOperator` swaps equality with inequality or changes whether an ordering comparison includes its boundary. `logicalOperator` swaps `&&` and `||`. Use both `break` and `continue` on counted loops with a header update. Keep every variant bounded, including the program with the blank deleted.
- `literal` covers Boolean values, nonnegative integer loop bounds and string literals in arguments and binary expressions. Use different keys and check that reads stay valid. `array` changes a fixed index by one. Keep all accesses within the intended row.
- `variableReference` covers copies, assignment values, addition operands and returned identifiers. Use previously declared names with compatible types in the same scope. `return` blanks the keyword. Ensure each eligible return executes.
- `member` selects declared fields, properties and methods, plus `Length` and `Count` for blanks. `modifier` blanks `static`, `virtual`, `override`, `abstract` or `private`. `construction` swaps a pair of constructor arguments or changes the constructed class. Use compatible implementations whose results differ.
- `typeDeclarationKeyword` selects `class` or `struct` on simple data types without methods. `assignment` covers these keywords and named local functions bound to a delegate or passed as an argument. Make the effect of copying, sharing or selecting a function visible in the drawing.

Run `test/unit/csharpBasics.test.ts` for main and challenge generation, tracing and grading, and `test/unit/csharpConcepts.test.ts` for changes to the learner programs that should alter their behavior.

## Trace annotations

Add `// atomic` at the end of a method or constructor declaration line, up to the line containing its opening brace, to hide its internal trace steps. For example:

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

Run `bun run verify` and the relevant tests. `test/unit/problemData.test.ts` checks ordinary templates; intentional uncaught-exception examples are listed in its `problemsEndingWithException` set. `test/unit/javaChallengeCatalog.test.ts` checks generated exercises from the independent bank, and `test/unit/generatedChallenges.test.ts` checks generation behavior.

Open the applicable lecture and check each format you published in its mode (main assignments, tracing or generated practice, and challenges). Verify the drawing, visible variables, stopping points, and whether the generated edit matches the lecture's learning objectives. Generation establishes executable behavior, not educational difficulty.
