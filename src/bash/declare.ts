import { skipSubscript } from './arithmetic';
import type { Assignment, StaticDeclarationOptions, Word } from './ast';
import { expandBraces } from './braces';
import { appendMetered, pushMeteredItem } from './budget';
import {
  type Attribute,
  DECLARATION_OPTIONS,
  rejectUnsupportedDeclarationListing,
  rejectUnsupportedDeclarationOperand,
  rejectUnsupportedDeclarationOptions,
  rejectUnsupportedVariableMutation,
} from './capabilities';
import { printDeclarations } from './declarePrint';
import type { FailureContext } from './failurePolicy';
import { singleQuote } from './quoting';
import type { Shell } from './shell';
import { resolveTargetName } from './targets';
import { type CompoundElement, type DestinationIntent, isIdentifier } from './variables';
import { traceAssignment, traceLine, traceWords } from './xtrace';

const USAGES: Record<string, string> = {
  declare: 'declare [-aAfFgiIlnrtux] [name[=value] ...] or declare -p [-aAfFilnrtux] [name ...]',
  typeset: 'typeset [-aAfFgiIlnrtux] name[=value] ... or typeset -p [-aAfFilnrtux] [name ...]',
  local: 'local [option] name[=value] ...',
  readonly: 'readonly [-aAf] [name[=value] ...] or readonly -p',
  export: 'export [-fn] [name[=value] ...] or export -p [-f]',
};

const VALUE_ATTRIBUTES = new Set<string>(['a', 'A', 'i', 'x', 'r']);

export interface ParsedOptions {
  readonly set: Set<string>;
  readonly unset: Set<string>;
  hasPlusOption: boolean;
  invalidOption?: string;
}

interface NormalizedScalarOperand {
  readonly name: string;
  readonly isSubscripted: boolean;
  readonly append: boolean;
  readonly value: string | undefined;
  readonly rawText: string;
}

type ReadyOperand =
  | { readonly kind: 'word'; readonly text: string }
  | { readonly kind: 'scalar'; readonly parsed: NormalizedScalarOperand }
  | { readonly kind: 'compound'; readonly arg: Assignment };

interface DeclarationRunState {
  status: number;
  assignsAnswer: boolean;
  lastArgText: string;
}

/** Consumes one leading option token into `options`, or returns `false` when `token` begins operands. */
export function consumeDeclarationOptionToken(builtin: string, token: string, options: ParsedOptions): boolean {
  if (token === '--' || !/^[-+]./.test(token)) return false;
  const sign = token[0] as '-' | '+';
  if (sign === '+') options.hasPlusOption = true;
  const allowed = DECLARATION_OPTIONS[builtin] ?? '';
  for (const ch of token.slice(1)) {
    if (!allowed.includes(ch)) {
      options.invalidOption ??= `${sign}${ch}`;
      return true;
    }
    if (ch === 'I' || ch === 'p') {
      options.set.add(ch);
      continue;
    }
    if (sign === '+') {
      options.unset.add(ch);
      options.set.delete(ch);
    } else if (!options.unset.has(ch)) {
      options.set.add(ch);
    }
  }
  return true;
}

/** Runs a static `declaration` statement directly through per-operand `VariableStore` transactions. */
// code-gauge-allow functionCognitiveComplexity -- Orders option checks, `-F`, tracing, header validation, listing, and operand execution as Bash does.
// code-gauge-allow functionNcss -- Orders option checks, `-F`, tracing, header validation, listing, and operand execution as Bash does.
export function executeDeclarationCommand(
  shell: Shell,
  builtin: string,
  staticOptions: StaticDeclarationOptions | undefined,
  args: readonly (Word | Assignment)[],
  withRedirects: <T>(run: () => T) => T,
  optionWords: readonly string[] = []
): { status: number; assignsAnswer: boolean } {
  const savedGuards = shell.store.compoundGuardDepth();
  try {
    const prepared = staticOptions
      ? prepareNormalizedDeclaration(builtin, staticOptions, args)
      : prepareRuntimeOptionDeclaration(shell, builtin, args);
    // `local -` makes the function restore the `set` options when it returns, as Bash does; the trace keeps the `-`.
    const dashWords: string[] = [];
    if (builtin === 'local' && shell.isInFunction && prepared.operandArgs.some(isLoneDash)) {
      shell.restoreSetOptionsOnReturn();
      dashWords.push('-');
      prepared.operandArgs = prepared.operandArgs.filter((arg) => !isLoneDash(arg));
      if (prepared.operandArgs.length === 0) {
        if (shell.options.xtrace) traceWords(shell, [builtin, ...optionWords, ...dashWords]);
        withRedirects(() => {
          shell.store.lastArgument = '-';
        });
        return { status: 0, assignsAnswer: false };
      }
    }
    const state: DeclarationRunState = {
      status: 0,
      assignsAnswer: false,
      lastArgText: prepared.initialLastArg,
    };
    if (listsFunctionNames(builtin, prepared.options)) {
      const names = prepared.operandArgs.map((arg) => operandText(shell, arg));
      if (shell.options.xtrace) traceWords(shell, [builtin, ...optionWords, ...names]);
      const printsDeclarations = prepared.options.set.has('p');
      // Bash sets `$_` even when the redirections or the listing fail.
      shell.store.lastArgument = names.at(-1) ?? optionWords.at(-1) ?? state.lastArgText;
      return {
        status: withRedirects(() => printFunctionNames(shell, names, printsDeclarations)),
        assignsAnswer: false,
      };
    }
    if (hasValidBuiltinContext(shell, builtin, prepared.options)) {
      rejectUnsupportedDeclarationOptions(
        builtin,
        prepared.options.set,
        prepared.options.unset,
        prepared.options.hasPlusOption
      );
    }
    const operands = collectReadyOperands(shell, prepared.operandArgs, state);
    if (shell.options.xtrace) traceDeclaration(shell, builtin, [...optionWords, ...dashWords], operands);
    shell.store.leaveCompoundGuards(savedGuards);
    const headerCode = withRedirects(() => validateDeclarationHeader(shell, builtin, prepared.options));
    if (headerCode !== undefined) {
      withRedirects(() => {
        shell.store.lastArgument = state.lastArgText;
      });
      return { status: headerCode, assignsAnswer: false };
    }
    if (operands.length === 0) rejectUnsupportedDeclarationListing(builtin);
    if (prepared.options.set.has('p') && builtin !== 'readonly' && builtin !== 'export') {
      const status = withRedirects(() => {
        const names = operands.map((op) =>
          op.kind === 'word' ? op.text : op.kind === 'scalar' ? op.parsed.name : op.arg.name
        );
        const code = printDeclarations(shell, builtin, names);
        shell.store.lastArgument = state.lastArgText;
        return code;
      });
      return { status, assignsAnswer: false };
    }
    executeReadyOperands(shell, builtin, prepared.options.set, operands, state, withRedirects);
    return { status: state.status, assignsAnswer: state.assignsAnswer };
  } finally {
    shell.store.leaveCompoundGuards(savedGuards);
  }
}

/** Executes an ordinary `name=(...)` or `name+=(...)` compound assignment through the store's transactional writer. */
export function executeCompoundAssignment(shell: Shell, assignment: Assignment, context: 'scriptAssignment'): boolean {
  const savedGuards = shell.store.compoundGuardDepth();
  try {
    return commitCompoundOperand(shell, {
      name: assignment.name,
      subscript: assignment.subscript,
      append: assignment.append,
      words: assignment.array as Word[],
      intent: 'visible',
      set: new Set(),
      context,
    }).ok;
  } finally {
    shell.store.leaveCompoundGuards(savedGuards);
  }
}

// ---------------------------------------------------------------- option preparation & direct operand execution

function prepareNormalizedDeclaration(
  builtin: string,
  staticOptions: StaticDeclarationOptions,
  args: readonly (Word | Assignment)[]
): { options: ParsedOptions; operandArgs: readonly (Word | Assignment | ReadyOperand)[]; initialLastArg: string } {
  const options: ParsedOptions = {
    set: new Set(staticOptions.set),
    unset: new Set(staticOptions.unset),
    hasPlusOption: staticOptions.hasPlusOption,
    ...(staticOptions.invalidOption ? { invalidOption: staticOptions.invalidOption } : {}),
  };
  applyBuiltinImpliedFlags(builtin, options);
  return { options, operandArgs: args, initialLastArg: builtin };
}

function prepareRuntimeOptionDeclaration(
  shell: Shell,
  builtin: string,
  args: readonly (Word | Assignment)[]
): { options: ParsedOptions; operandArgs: readonly (Word | Assignment | ReadyOperand)[]; initialLastArg: string } {
  const options = createEmptyOptions();
  const remaining: (Word | Assignment | ReadyOperand)[] = [];
  let optionsDone = false;
  let lastArg = builtin;
  for (const arg of args) {
    if (optionsDone || 'append' in arg) {
      optionsDone = true;
      remaining.push(arg);
      continue;
    }
    for (const expanded of shell.expander.expandWords([arg])) {
      lastArg = expanded;
      if (!optionsDone && expanded === '--') {
        optionsDone = true;
        continue;
      }
      if (!optionsDone && consumeDeclarationOptionToken(builtin, expanded, options)) continue;
      optionsDone = true;
      pushMeteredItem(remaining, { kind: 'word', text: expanded }, shell.runtime.step);
    }
  }
  applyBuiltinImpliedFlags(builtin, options);
  return { options, operandArgs: remaining, initialLastArg: lastArg };
}

function createEmptyOptions(): ParsedOptions {
  return { set: new Set(), unset: new Set(), hasPlusOption: false };
}

function applyBuiltinImpliedFlags(builtin: string, options: ParsedOptions): void {
  if (builtin === 'readonly') options.set.add('r');
  else if (builtin === 'export') {
    if (options.set.delete('n')) options.unset.add('x');
    else options.set.add('x');
  }
}

/** Whether a declaration is `declare -F` or `typeset -F`, which prints the names of functions. */
function listsFunctionNames(builtin: string, options: ParsedOptions): boolean {
  return (
    (builtin === 'declare' || builtin === 'typeset') &&
    options.invalidOption === undefined &&
    options.set.has('F') &&
    // Other attributes with `-F` give the functions those attributes instead of listing them.
    [...options.set].every((flag) => flag === 'F' || flag === 'p' || flag === 'g') &&
    options.unset.size === 0
  );
}

/** The trace of a declaration waiting for its compound operands to print first. */
const pendingTraces = new WeakMap<Shell, { words: string[]; compounds: number }>();

/**
 * Prints a declaration under `set -x` as Bash does: its words, a compound operand by its name alone, and for
 * `readonly` and `export` each assignment again as the assignment it makes.
 */
// code-gauge-allow functionCognitiveComplexity -- Prints the words, defers them behind compound operands, and repeats `readonly` and `export` assignments, as Bash's trace does.
function traceDeclaration(
  shell: Shell,
  builtin: string,
  optionWords: readonly string[],
  operands: readonly ReadyOperand[]
): void {
  const texts = operands.map((op) =>
    op.kind === 'word' ? op.text : op.kind === 'scalar' ? op.parsed.rawText : op.arg.name
  );
  const compounds = operands.filter((op) => op.kind === 'compound').length;
  // Bash expands a compound operand, which prints it, before it prints the command.
  if (compounds > 0) pendingTraces.set(shell, { words: [builtin, ...optionWords, ...texts], compounds });
  else traceWords(shell, [builtin, ...optionWords, ...texts]);
  if (builtin !== 'readonly' && builtin !== 'export') return;
  for (const op of operands) {
    if (op.kind === 'scalar' && op.parsed.value !== undefined) {
      traceAssignment(shell, op.parsed.name, op.parsed.append ? '+=' : '=', op.parsed.value);
    }
  }
}

/** Whether an operand is written as a lone `-`, as `local -` is. */
function isLoneDash(arg: Word | Assignment | ReadyOperand): boolean {
  if ('append' in arg) return false;
  if ('kind' in arg) return arg.kind === 'word' && arg.text === '-';
  return arg.text === '-';
}

/** The text of a declaration operand as a name, which `declare -F` looks up. */
function operandText(shell: Shell, arg: Word | Assignment | ReadyOperand): string {
  if ('append' in arg) return arg.text;
  if (!('kind' in arg)) return shell.expander.expandString(arg);
  if (arg.kind === 'word') return arg.text;
  return arg.kind === 'scalar' ? arg.parsed.rawText : arg.arg.text;
}

/** `declare -F`, which lists every function as `declare -f name`, or prints the names given, as such with `-p`. */
function printFunctionNames(shell: Shell, names: readonly string[], printsDeclarations: boolean): number {
  if (names.length === 0) {
    for (const name of shell.store.functionNames().toSorted()) shell.fd1.write(`declare -f ${name}\n`);
    return 0;
  }
  let status = 0;
  for (const name of names) {
    if (shell.store.hasFunction(name)) shell.fd1.write(printsDeclarations ? `declare -f ${name}\n` : `${name}\n`);
    else status = 1;
  }
  return status;
}

function hasValidBuiltinContext(shell: Shell, builtin: string, options: ParsedOptions): boolean {
  return (
    options.invalidOption === undefined &&
    !(options.set.has('A') && options.set.has('a')) &&
    !(builtin === 'local' && !shell.isInFunction)
  );
}

function validateDeclarationHeader(shell: Shell, builtin: string, options: ParsedOptions): number | undefined {
  if (options.invalidOption !== undefined) {
    shell.reportError(`${builtin}: ${options.invalidOption}: invalid option`);
    shell.fd2.write(`${builtin}: usage: ${USAGES[builtin]}\n`);
    return 2;
  }
  if (options.set.has('A') && options.set.has('a')) {
    shell.reportError(`${builtin}: -a: invalid option`);
    return 2;
  }
  if (builtin === 'local' && !shell.isInFunction) {
    shell.reportError('local: can only be used in a function');
    return 1;
  }
  rejectUnsupportedDeclarationOptions(builtin, options.set, options.unset, options.hasPlusOption);
  return undefined;
}

function collectReadyOperands(
  shell: Shell,
  operandArgs: readonly (Word | Assignment | ReadyOperand)[],
  state: DeclarationRunState
): ReadyOperand[] {
  const ready: ReadyOperand[] = [];
  for (const item of operandArgs) {
    if ('kind' in item) {
      pushMeteredItem(ready, item, shell.runtime.step);
      continue;
    }
    if ('append' in item) {
      if (item.array) {
        state.lastArgText = item.name;
        shell.store.enterCompoundGuard(item.name);
        pushMeteredItem(ready, { kind: 'compound', arg: item }, shell.runtime.step);
        continue;
      }
      for (const braced of braceExpandAssignment(shell, item)) {
        const expanded = expandAssignmentOperand(shell, braced);
        state.lastArgText = expanded.text;
        pushMeteredItem(
          ready,
          {
            kind: 'scalar',
            parsed: {
              name: braced.name,
              isSubscripted: braced.subscript !== undefined,
              append: braced.append,
              value: expanded.value,
              rawText: expanded.text,
            },
          },
          shell.runtime.step
        );
      }
      continue;
    }
    for (const word of shell.expander.expandWords([item])) {
      state.lastArgText = word;
      pushMeteredItem(ready, { kind: 'word', text: word }, shell.runtime.step);
    }
  }
  return ready;
}

function executeReadyOperands(
  shell: Shell,
  builtin: string,
  set: ReadonlySet<string>,
  operands: readonly ReadyOperand[],
  state: DeclarationRunState,
  withRedirects: <T>(run: () => T) => T
): void {
  const intent = destinationIntentOf(shell, builtin, set);
  const setsNameref = builtin !== 'export' && set.has('n');
  for (const operand of operands) {
    const ok =
      operand.kind === 'compound'
        ? executeCompoundDeclarationOperand(shell, builtin, operand.arg, set, intent, setsNameref, state, withRedirects)
        : executePreparedScalarOperand(
            shell,
            builtin,
            operand.kind === 'scalar' ? operand.parsed : parseWordOperand(operand.text),
            set,
            intent,
            setsNameref,
            state,
            withRedirects
          );
    if (!ok) state.status = 1;
  }
  withRedirects(() => {
    shell.store.lastArgument = state.lastArgText;
  });
}

// code-gauge-allow functionParameterCount -- Threads static compound AST assignment, declaration flags, state, and redirect wrapper.
function executeCompoundDeclarationOperand(
  shell: Shell,
  builtin: string,
  arg: Assignment,
  set: ReadonlySet<string>,
  intent: DestinationIntent,
  setsNameref: boolean,
  state: DeclarationRunState,
  withRedirects: <T>(run: () => T) => T
): boolean {
  state.lastArgText = arg.name;
  if (!setsNameref) state.assignsAnswer = true;
  // A compound value without `-a` or `-A` is assigned as a plain array assignment is: its failure abandons the line,
  // and its readonly error ends the shell under `set -e`. With them, a failure abandons the line outside a function
  // and fails the builtin inside one. A local that would shadow a readonly variable fails the builtin either way.
  const inFunction = shell.isInFunction && builtin !== 'readonly' && builtin !== 'export';
  const failCtx: FailureContext =
    !set.has('a') && !set.has('A')
      ? 'arrayAssignment'
      : inFunction
        ? 'declarationLocalCompound'
        : 'declarationGlobalCompound';
  const committed = withRedirects(() =>
    commitCompoundOperand(shell, {
      builtin,
      name: arg.name,
      subscript: arg.subscript,
      append: arg.append,
      words: arg.array as Word[],
      intent,
      set,
      context: failCtx,
    })
  );
  if (committed.materialized) state.assignsAnswer = true;
  return committed.ok;
}

// code-gauge-allow functionParameterCount -- Threads prepared scalar operand, declaration flags, state, and redirect wrapper.
function executePreparedScalarOperand(
  shell: Shell,
  builtin: string,
  parsed: NormalizedScalarOperand,
  set: ReadonlySet<string>,
  intent: DestinationIntent,
  setsNameref: boolean,
  state: DeclarationRunState,
  withRedirects: <T>(run: () => T) => T
): boolean {
  state.lastArgText = parsed.rawText;
  if (!setsNameref && parsed.value !== undefined) state.assignsAnswer = true;
  return withRedirects(() =>
    executeScalarDeclarationOperand(shell, builtin, parsed, set, intent, () => {
      state.assignsAnswer = true;
    })
  );
}

function destinationIntentOf(shell: Shell, builtin: string, set: ReadonlySet<string>): DestinationIntent {
  if (shell.isInFunction && !set.has('g') && (builtin === 'local' || builtin === 'declare' || builtin === 'typeset')) {
    return 'local';
  }
  return set.has('g') ? 'global' : 'visible';
}

interface CompoundOperandRequest {
  readonly builtin?: string;
  readonly name: string;
  readonly subscript?: Word;
  readonly append: boolean;
  readonly words: Word[];
  readonly intent: DestinationIntent;
  readonly set: ReadonlySet<string>;
  readonly context: FailureContext;
}

function commitCompoundOperand(shell: Shell, req: CompoundOperandRequest): { ok: boolean; materialized: boolean } {
  if (req.subscript) {
    if (req.builtin !== undefined) {
      rejectUnsupportedDeclarationOperand(req.builtin, req.name, req.set, {
        isSubscripted: true,
        isCompound: true,
        append: req.append,
        hasScalarValue: false,
        hasEnclosingTempBinding: shell.store.hasTemporaryBinding(req.name),
      });
    }
    settleCompoundTrace(shell);
    shell.failures.handleStoreFailure(req.context, {
      ok: false,
      reason: 'cannotAssign',
      message: `${req.name}[${req.subscript.text}]: cannot assign list to array member`,
    });
    return { ok: false, materialized: false };
  }
  const targetName = resolveCompoundTargetName(shell, req);
  if (targetName === undefined) return { ok: false, materialized: false };
  const priorView = shell.store.priorViewAtIntent(targetName, req.intent);
  if (req.builtin !== undefined) {
    rejectUnsupportedDeclarationOperand(req.builtin, req.name, req.set, {
      isSubscripted: false,
      isCompound: true,
      append: req.append,
      hasScalarValue: false,
      hasEnclosingTempBinding: shell.store.hasTemporaryBinding(req.name),
      existing: priorView,
    });
  } else if (priorView?.attributes.has('r')) {
    shell.failures.handleStoreFailure(req.context, {
      ok: false,
      reason: 'readonly',
      message: `${targetName}: readonly variable`,
    });
    return { ok: false, materialized: false };
  }
  const existingIsAssoc = priorView?.kind === 'associative' || priorView?.attributes.has('A') === true;
  const isAssoc = req.set.has('A') || existingIsAssoc;
  if (req.builtin === undefined && req.append && existingIsAssoc) {
    return streamAssociativeAppend(shell, targetName, req.words, req.name, req.context);
  }
  return expandAndCommitCompound(shell, req, targetName, isAssoc);
}

function resolveCompoundTargetName(shell: Shell, req: CompoundOperandRequest): string | undefined {
  const targetName = req.intent === 'visible' ? resolveTargetName(shell, req.name) : req.name;
  rejectUnsupportedVariableMutation(targetName, false);
  if (!isIdentifier(targetName)) {
    settleCompoundTrace(shell);
    shell.failures.handleStoreFailure(req.context, {
      ok: false,
      reason: 'invalidIdentifier',
      message: `\`${targetName}': not a valid identifier`,
    });
    return undefined;
  }
  const outerRo = req.intent === 'local' ? shell.store.outerReadonlyFailure(targetName) : undefined;
  if (outerRo) {
    settleCompoundTrace(shell);
    shell.failures.handleStoreFailure('declarationOperand', outerRo, req.builtin);
    return undefined;
  }
  return targetName;
}

function streamAssociativeAppend(
  shell: Shell,
  targetName: string,
  words: Word[],
  reportedName: string,
  context: FailureContext
): { ok: boolean; materialized: boolean } {
  const { outcome, syntaxError, materializedArray } = shell.store.writeAssociativeCompoundStreamNamed(
    targetName,
    reportedName,
    (expr) => shell.evaluateFatalReadonly(expr, false),
    (commitPair) => shell.expander.expandAssociativeAppend(words, reportedName, commitPair)
  );
  if (syntaxError !== undefined) shell.discard(syntaxError);
  if (!outcome.ok) {
    shell.failures.handleStoreFailure(context, outcome);
    return { ok: false, materialized: false };
  }
  return { ok: true, materialized: materializedArray };
}

function expandAndCommitCompound(
  shell: Shell,
  req: CompoundOperandRequest,
  targetName: string,
  isAssoc: boolean
): { ok: boolean; materialized: boolean } {
  const isDeclaration = req.builtin !== undefined;
  const beforeExpandDepth = shell.store.enterCompoundGuard(targetName, false);
  const expanded = shell.expander.expandCompound(req.words, isAssoc, isDeclaration, req.name);
  if (isDeclaration && shell.options.xtrace) traceCompound(shell, req, expanded.elements);
  shell.store.leaveCompoundGuards(beforeExpandDepth);
  const { outcome, materializedArray } = shell.store.writeCompoundNamed({
    resolvedName: targetName,
    intent: req.intent,
    isAssoc,
    preAttrs: nonReadonlyValueAttributes(req.set),
    postReadonly: req.set.has('r'),
    elements: expanded.elements,
    hooks: {
      append: req.append,
      reportedName: req.name,
      evalIndex: (resolvedName, rawKey) => shell.evaluateCompoundIndex(resolvedName, rawKey),
      evalInt: (expr) => shell.evaluateFatalReadonly(expr, false),
      onItemError: (msg) => shell.reportError(msg),
    },
  });
  if (isDeclaration) shell.store.enterCompoundGuard(targetName);
  if (expanded.error !== undefined) shell.discard(expanded.error);
  if (!outcome.ok) {
    shell.failures.handleStoreFailure(req.context, outcome);
    return { ok: false, materialized: false };
  }
  return { ok: true, materialized: materializedArray };
}

/**
 * Prints a declaration's compound operand as `name=('a' ['k']='b')`, each element and subscript quoted, as Bash's
 * trace shows it.
 */
function traceCompound(shell: Shell, req: CompoundOperandRequest, elements: readonly CompoundElement[]): void {
  const texts = elements.map((element) => {
    if (typeof element === 'string') return singleQuote(element);
    if ('plain' in element) return singleQuote(element.plain);
    return `[${singleQuote(element.key)}]${element.append ? '+=' : '='}${singleQuote(element.value)}`;
  });
  traceLine(shell, `${req.name}${req.append ? '+=' : '='}(${texts.join(' ')})`);
  settleCompoundTrace(shell);
}

/**
 * Counts one compound operand of the declaration being traced as expanded, or skipped because it fails before it is
 * expanded, and prints the declaration's trace once none is left, before a failure is reported, as Bash does.
 */
function settleCompoundTrace(shell: Shell): void {
  const pending = pendingTraces.get(shell);
  if (pending && --pending.compounds === 0) {
    pendingTraces.delete(shell);
    traceWords(shell, pending.words);
  }
}

function executeScalarDeclarationOperand(
  shell: Shell,
  builtin: string,
  op: NormalizedScalarOperand,
  set: ReadonlySet<string>,
  intent: DestinationIntent,
  onMaterialize: () => void
): boolean {
  if (!isIdentifier(op.name)) {
    return shell.failures.handleStoreFailure(
      'declarationOperand',
      { ok: false, reason: 'invalidIdentifier', message: `\`${op.rawText}': not a valid identifier` },
      builtin
    );
  }
  const effectiveSet = builtin === 'readonly' && op.value === undefined ? new Set<string>(['r']) : set;
  const existingOwn = shell.store.priorViewAtIntent(op.name, intent);
  rejectUnsupportedDeclarationOperand(builtin, op.name, effectiveSet, {
    isSubscripted: op.isSubscripted,
    isCompound: false,
    append: op.append,
    hasScalarValue: op.value !== undefined && !effectiveSet.has('n'),
    hasEnclosingTempBinding: shell.store.hasTemporaryBinding(op.name),
    existing: existingOwn,
  });
  const outerRo = intent === 'local' ? shell.store.outerReadonlyFailure(op.name) : undefined;
  if (outerRo) return shell.failures.handleStoreFailure('declarationOperand', outerRo, builtin);
  if (effectiveSet.has('n')) {
    const namerefFailure = shell.store.declareNamerefNamed(builtin, op.name, op.value);
    return namerefFailure ? shell.failures.handleStoreFailure('declarationOperand', namerefFailure, builtin) : true;
  }
  return executeUnsubscriptedDeclaration(shell, builtin, op, effectiveSet, intent, onMaterialize);
}

function executeUnsubscriptedDeclaration(
  shell: Shell,
  builtin: string,
  op: NormalizedScalarOperand,
  effectiveSet: ReadonlySet<string>,
  intent: DestinationIntent,
  onMaterialize: () => void
): boolean {
  const targetName = resolveUnsubscriptedDeclareTarget(shell, builtin, op.name, intent);
  if (targetName === undefined) return false;
  if (targetName !== op.name) {
    rejectUnsupportedDeclarationOperand(builtin, targetName, effectiveSet, {
      isSubscripted: false,
      isCompound: false,
      append: op.append,
      hasScalarValue: op.value !== undefined,
      hasEnclosingTempBinding: shell.store.hasTemporaryBinding(targetName),
      existing: shell.store.priorViewAtIntent(targetName, intent),
    });
  }
  const attrs = new Set<Attribute>([...effectiveSet].filter((f): f is Attribute => VALUE_ATTRIBUTES.has(f)));
  const { failure, materializedArray } = shell.store.declareScalarNamed({
    builtin,
    targetName,
    intent,
    effectiveSet: attrs,
    value: op.value,
    append: op.append,
    evalInt: (expr) => shell.evaluateFatalReadonly(expr, false, builtin),
  });
  if (failure) {
    // `readonly` and `export` assign as a plain assignment does, whose readonly error names no builtin.
    const assigns = failure.reason === 'readonly' && (builtin === 'readonly' || builtin === 'export');
    return assigns
      ? shell.failures.handleStoreFailure('builtinAssignment', failure)
      : shell.failures.handleStoreFailure('declarationOperand', failure, builtin);
  }
  if (materializedArray) onMaterialize();
  return true;
}

function resolveUnsubscriptedDeclareTarget(
  shell: Shell,
  builtin: string,
  rawName: string,
  intent: DestinationIntent
): string | undefined {
  if (intent !== 'visible') return rawName;
  const resolved = resolveTargetName(shell, rawName);
  if (!isIdentifier(resolved)) {
    shell.failures.handleStoreFailure(
      'declarationOperand',
      { ok: false, reason: 'invalidIdentifier', message: `\`${resolved}': not a valid identifier` },
      builtin
    );
    return undefined;
  }
  rejectUnsupportedVariableMutation(resolved, false);
  return resolved;
}

function nonReadonlyValueAttributes(set: ReadonlySet<string>): Set<Attribute> {
  return new Set<Attribute>([...set].filter((f): f is Attribute => VALUE_ATTRIBUTES.has(f) && f !== 'r'));
}

function* braceExpandAssignment(shell: Shell, arg: Assignment): Generator<Assignment> {
  if (arg.array) {
    yield arg;
    return;
  }
  const step = shell.runtime.step;
  const subPartsList = arg.subscript ? expandBraces(arg.subscript.parts, step) : [undefined];
  const valPartsList = arg.value ? expandBraces(arg.value.parts, step) : [undefined];
  for (const subParts of subPartsList) {
    for (const valParts of valPartsList) {
      step();
      yield {
        ...arg,
        ...(subParts && arg.subscript ? { subscript: { ...arg.subscript, parts: subParts } } : {}),
        ...(valParts && arg.value ? { value: { ...arg.value, parts: valParts } } : {}),
      };
    }
  }
}

function expandAssignmentOperand(shell: Shell, arg: Assignment): { value: string; text: string } {
  const spend = (cost?: number): void => shell.runtime.spend(cost);
  const lhs = arg.subscript ? `${arg.name}[${shell.expander.expandAssignmentSubscript(arg.subscript)}]` : arg.name;
  const value = arg.value ? shell.expander.expandAssignmentValue(arg.value, true) : '';
  const head = appendMetered(lhs, arg.append ? '+=' : '=', spend);
  const text = appendMetered(head, value, spend);
  return { value, text };
}

function parseWordOperand(word: string): NormalizedScalarOperand {
  const eqIndex = findOperandEquals(word);
  if (eqIndex === -1) {
    return { ...splitDeclareLhs(word, true), append: false, value: undefined, rawText: word };
  }
  const append = eqIndex > 0 && word[eqIndex - 1] === '+';
  const lhs = word.slice(0, append ? eqIndex - 1 : eqIndex);
  return { ...splitDeclareLhs(lhs, false), append, value: word.slice(eqIndex + 1), rawText: word };
}

function splitDeclareLhs(lhs: string, nonEmptySubscript: boolean): { name: string; isSubscripted: boolean } {
  const open = lhs.indexOf('[');
  if (open === -1) return { name: lhs, isSubscripted: false };
  const close = skipSubscript(lhs, open);
  const hasValidBrackets = close === lhs.length - 1 && (!nonEmptySubscript || close > open + 1);
  if (!hasValidBrackets) return { name: lhs, isSubscripted: false };
  const base = lhs.slice(0, open);
  return isIdentifier(base) ? { name: base, isSubscripted: true } : { name: lhs, isSubscripted: false };
}

function findOperandEquals(word: string): number {
  for (let i = 0; i < word.length; i++) {
    if (word[i] === '[') {
      const close = skipSubscript(word, i);
      if (close < word.length) i = close;
      continue;
    }
    if (word[i] === '=') return i;
  }
  return -1;
}
