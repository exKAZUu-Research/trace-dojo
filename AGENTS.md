## Project Information

- Name: `trace-dojo`
- Package Manager: bun

## General Instructions

- If on `main`, create a new branch; otherwise work on the current branch.
- Run `git` commands one at a time to avoid `index.lock` conflicts.
- Write every artifact in English, except text whose language is part of what the code handles (e.g., UI strings, test inputs).
- Write a test only when explicitly requested, or when a behavior is likely to regress and no existing automatic check (type checking, linting, an existing test or CI check) would catch the breakage. Never add a test that merely restates a mapping from conditions to constant outputs (it fails only on intentional edits) or that only confirms an external fact (a library's behavior, whether a version fixes an issue); verify those once manually.
- Test externally observable behavior (e.g., emitted files, CLI output, rendered results) at the system boundary, not implementation details: do not mirror production logic, assert that a branch is taken, or feed hand-assembled internal objects to internal functions.
- Prefer actual API calls over mocks, unless actual calls are impractical, have unintended side effects, or mocks are explicitly requested.
- Ensure tests are idempotent and independent (e.g., reset persistent data) so they can run repeatedly or in parallel.
- Avoid fixed waits in E2E tests; wait for conditions instead.
- When fixing issues (including test failures), investigate the root cause first (e.g., via debug logs or screenshots) and fix it instead of applying workarounds.
- Before raising a concern, a conditional ("if X, ..."), or a question to the user, settle its premise yourself from the code, documentation, issues, and primary sources, and cite that evidence. Ask the user only about what those cannot settle (e.g., the requester's intent or business facts), stating what you checked; never present a premise you could have checked as a possibility.
- After making changes, run locally only `bun run verify` (type checking and linting; up to 10 minutes) and the relevant tests; leave the full suite (`bun run verify-full`; up to 1 hour) to the PR's CI, or run it locally if PR CI does not. Fix errors your change caused, including CI failures, and re-run until they pass. Report a failure that also occurs on the base branch or comes from infrastructure, with its evidence, instead of working around it.
  - Run relevant tests with `bun wb test test/unit/example.test.ts --grep 'case name'` (omit `--grep` for the whole file). `bun wb verify --full <test-path> --grep 'case name'` combines verification with selected tests.
  - Wait for it to finish without restarting it: prefer completion notifications, otherwise the longest permitted wait; no output does not mean it has stopped. If the displayed excerpt is insufficient, read the indicated log file before rerunning. If the environment kills long-running commands, run them detached with a saved log and exit status.
  - `verify` also prints `code-gauge` errors and warnings without failing; when it does, follow the handling instructions printed after them.
- Once verified, commit and push to the current branch, and create a PR via `gh` if none exists for the branch, unless the user asked only for an investigation, an experiment, or a local change.
  - Follow the Conventional Commits format (e.g., `feat:`, `fix:`).
  - Always create new commits; avoid `--amend`.
  - Base the PR body on `.github/pull_request_template.md` when creating or updating a PR, even when a skill or workflow supplies its own skeleton: keep the template's headings in order, fill each section with what its placeholder comment asks for at a length fitting the change (a sentence for a small change, numbered subsections for a large one), and delete the placeholder comments and an empty Notes section. Without a template, use no fixed headings: state the scope, the motivation, and the verification concisely.
  - Start the body with `Close #<n>` only when the PR resolves an existing issue.
  - Requirements section: the requirements in force now, one line per requirement, taken from the requester's instructions in the requester's terms (the issue, the conversation that asked for the change), each marked `required` (asked for, or an existing contract callers depend on) or `chosen` (your own decision with the reason that decided it, which a simpler design may replace). Never infer a requirement from the diff: when no issue, PR message, or conversation states the request, write `required: not recorded — ask the requester` as the only request-derived line (`required` lines for existing contracts may still be listed) and say so in Notes.
  - When updating an existing section, keep each line until the requester overrides or withdraws the instruction behind it or the decision behind it changes, then rewrite or remove that line in place, never appending one beside it or marking when a line was added (e.g., "(added)"); with no instructions available, keep the requester-derived lines unchanged. When the current design cannot be understood without the change of direction, state it in one sentence in Notes. Write afresh by the rule above a section that merely describes the implementation or holds only the template's placeholder or a `required: not recorded` line.
  - Place the section where the template puts it; when the template has no such heading, right after the issue-closing line, or at the top of the body when there is none.
  - Never drop or weaken a `required` line to fit what was implemented: when one cannot hold in the diff, keep it and say so in Notes.
- When creating an issue:
  - Follow the closest template under `.github/ISSUE_TEMPLATE/`: `bug.md` for wrong behavior, `change.md` for anything to build or alter; a question or note fitting neither, or a repository without templates, needs no template.
  - Title: a Conventional Commits prefix for the type that fits the change (`feat:`, `fix:`, `refactor:`, `docs:`, `chore:`, ...).
  - The YAML front matter between the `---` lines is metadata, not body text: submit only the content below the closing `---` as the body.
- In any explanatory text (commit messages, PR descriptions, documentation, code comments, etc.) other than the PR body's Requirements section, describe only the current implementation: drop any statement naming an identifier, feature, or concept you cannot confirm exists in the final diff or the current codebase (e.g., one added and later removed or renamed along the way). Whenever your change invalidates documentation or comments, or you find ones that no longer match the current implementation, delete or rewrite them, even in files you are not otherwise changing. Mention a past state only where it is needed to understand why the current design is as it is, or when explicitly asked; files that record history by design (e.g., a changelog) are exempt.
- Use heredoc for multi-line command input (e.g., `git commit -F -`, `gh pr create --body-file -`, `gh issue create --body-file -`).
- Put temporary files in `.tmp`; use `/tmp` only for files that must live outside the repo.
- Before finishing, delete every temporary file, backup, and external resource (e.g., databases, deployed Workers, branches) you created during the task for experiments or verification, without asking, after recording any findings worth keeping in your final response or in a file you keep. Keep an item only when a next step the user requested needs it or it holds the only copy of pre-task data the task was not meant to discard (e.g., a backup a tool kept because restoring it conflicted), and then state in your final response why and the command that deletes it.
- `AGENTS.md` and `.gemini/styleguide.md` are generated by `wbfy`; edit agent instructions only in `AGENTS_EXTRA.md` and the project purpose and goals only in `wbfy.yaml`.
- Tool versions (e.g., node) are pinned in `mise.toml`; run `mise install` after changing it and never install those tools globally instead.
- `bunfig.toml` uses Bun's isolated linker, so only declared dependencies resolve. If an import fails to resolve, declare that package in the `package.json` that imports it; never switch `linker` to `hoisted` or add to `publicHoistPattern` to work around it.
- Environment variables and secrets live in `fnox.toml` (mise + fnox); never create `.env`, `.env.*`, or `.dev.vars` files. Run commands through `bun wb ...` or `fnox run -P <profile> -- <command>`. Profile secrets load only when a profile is selected: mode-aware wb commands (e.g. `wb start`, `wb test`) and `wb dotenv` select it themselves (`wb dotenv` uses `WB_ENV`, else `FNOX_PROFILE`, else `NODE_ENV`, else the development profile; `WB_ENV` accepts only `development`/`test`/`staging`/`production`, so use `FNOX_PROFILE` for any other profile).

## Coding Style

- Use camelCase file names for JavaScript/TypeScript (PascalCase for React components).
- In code your change touches, eliminate redundancy without changing behavior.
- Design modules and directories with high cohesion and low coupling; split large modules when needed.
- Place calling functions above the functions they call (top-down order), including functions assigned to a const unless referenced during module evaluation; place other variable and type declarations above their usage.
- Comments and JSDoc: every reader has the source, so write one only when a plausible edit would break something without that knowledge and no type check, lint rule, or test would catch it; first encode the knowledge in code (a name, a type, an `assert`, a test) and comment only what cannot be encoded: an odd-looking workaround, a dependency on a fact outside the repository, or a rejected alternative and why. Put a contract of the declared symbol in JSDoc and line-specific knowledge in an inline comment. Delete comments that fail this test in files you touch. Exception: the exported API of a package published to npm may carry JSDoc describing what it does and how to call it, because its users read it without the source.
- Never explain how WillBooster's in-house tools (e.g., `wb`, `wbfy`) work in code comments or documents outside the tool's own package, except in instructions for AI agents (e.g., do not note that `PORT` is unset because `wb` picks a free port).
- If lint errors or warnings cannot be fixed, use ignore comments with reasons (e.g., `// oxlint-disable-next-line <rule> -- <reason>`).
- Prefer `undefined` over `null` unless required by APIs or libraries.
- Validate JavaScript objects (e.g., parsed JSON, API responses) with `zod` whenever possible instead of hand-written checks or type assertions.
- Build prompts as a single template literal instead of `join()` on a pre-computable array of strings.
- Assume all environment variables are defined; if validation is needed, `assert` them at startup to fail fast.
- Assume local tools such as `git`, `gh`, and `ghq` are installed and authenticated.
- Prefer lambda over `function` for React components, e.g., `const Button: React.FC = () => {`.
- Use `useImmer` instead of `useState` for arrays and objects in code you write or change, declaring `use-immer` in the importing `package.json` if missing; for a `Map` or `Set`, also declare `immer` and call its `enableMapSet()`.
- Use `autoFocus` only on the first field of a form or dialog whose main purpose is text entry.
- This project uses the React Compiler, so `useCallback` and `useMemo` are unnecessary for performance.
- Assume a single server instance, but never keep durable data only in memory.

## Interpreters

- `src/interpreter/` and the language directories beside it (`src/java/`, `src/python/`, ...) are a multi-language runtime for education that runs in learners' browsers and in Node.js: use only APIs common to both (e.g., `WebAssembly`, `TextEncoder`, typed arrays, `Math`, `Intl`, `RegExp`), and never import `node:*` modules or native addons there.
- For leaf library features (e.g., regular expressions, math functions, Unicode data, compression, hashing), use host built-ins first, then a maintained npm library that runs in browsers; hand-write one only when neither exists.
- The interpreters aim at the code of teaching material for beginners. Cover what most learners and educators use, and keep differences from the reference implementation as small as that allows. 100% compatibility is not a goal: never reproduce niche behavior that needs a hand-written engine, a data table, or platform-specific code. When unsupported input is detectable, reject it with the existing `〜は、この採点環境では使えません。` diagnostic instead of silently returning a different result.
- A language whose interpreter meets the first rule is listed in `src/interpreter/browserReadyInterpreters.ts`, which enforces the rule by lint and a browser test; when making a language meet it, add the language there.
- Only browsers run the interpreters for the product: nothing the server evaluates (server components, route handlers, tRPC routers) may import `src/interpreter/` or a language directory, which `test/unit/serverModules.test.ts` enforces. Client components trace and grade through `src/problems/browserProblemRunner.ts`, the server stores what they report without re-running it, and what the server must know about a program is precomputed by a script under `scripts/`.

## Defect Scope

The rules below cover differences between an interpreter and its reference implementation. They decide which differences may be fixed and how; the "Interpreters" section decides what the interpreters aim to cover. Adding a feature the requester asks for is not a fix of a difference, and a wrong result for a program that the base branch has under `src/problems/` is an ordinary bug; these rules leave both alone.

- A crash or non-termination of an interpreter itself, as opposed to the program it runs, is in scope for any input.
- Any other difference is in scope only when a real-world program, run unmodified, shows it. A real-world program is a single file that runs on its own, published in a GitHub repository under an open-source license that permits keeping an unmodified copy here, such as MIT, BSD, or Apache-2.0. For a difference that no such program shows, do not change the interpreters, add a test, comment in a review, or file an issue.
- Reports backed by such a program are welcome. When you suspect a difference other than such a crash or non-termination, as an author or as a reviewer, search open-source repositories for a program that shows it, and report the difference with the program's repository, commit, path, line, and license. Code written to exercise a compiler or interpreter (its tests and conformance suites), documentation, and deliberately unusual examples are not real-world programs.
- A program that shows a difference permits a fix; it does not require one. Decline a fix that needs a hand-written engine, a data table, or platform-specific code, citing the "Interpreters" section.
- The change that fixes such a difference adds the program, unmodified apart from the LF line endings Git gives it, to `test/fixtures/oss/` with, under `LICENSES/`, its license text and every notice that license requires a copy to keep, with its entry in `manifest.json`, which records the repository, commit, and path it was copied from, and beside it `<file>.out` holding what the reference implementation prints for it, and adds a test that runs the program and compares its output with that file. A crash or non-termination that no such program shows is fixed with a test input written for it.
- In a review, raise an in-scope difference only when the reviewed change caused it, and file any other in-scope difference as a new issue.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
