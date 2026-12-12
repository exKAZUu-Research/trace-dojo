import type { Generics, Span, TypeAst } from './ast';
import { compileError, globTarget, type Module, visibleFrom } from './items';
import type { BuiltinAdt } from './types';

export const STD_TRAITS_LEARNERS_IMPLEMENT = new Set([
  'Display',
  'Future',
  'IntoFuture',
  'Debug',
  'Clone',
  'Copy',
  'PartialEq',
  'Eq',
  'PartialOrd',
  'Ord',
  'Default',
  'From',
  'Error',
  ...['Add', 'Sub', 'Mul', 'Div', 'Rem', 'BitAnd', 'BitOr', 'BitXor', 'Shl', 'Shr'].flatMap((name) => [
    name,
    `${name}Assign`,
  ]),
  'Neg',
  'Not',
  'Index',
  'IndexMut',
  'Iterator',
  'Deref',
  'DerefMut',
  'Drop',
]);

/** The methods with a default body in std, as `stdSource.ts` declares every trait method without one. */
export const PROVIDED_STD_METHODS = new Set([
  'Clone::clone_from',
  'PartialEq::ne',
  ...['lt', 'le', 'gt', 'ge'].map((name) => `PartialOrd::${name}`),
  ...['max', 'min', 'clamp'].map((name) => `Ord::${name}`),
  'Iterator::size_hint',
]);

/** A key for an impl's self type in the standard library, naming the natives of its methods (`Vec<_>::push`). */
// code-gauge-allow functionCognitiveComplexity -- Follows Rust's name resolution case by case.
export function renderTypeKey(type: TypeAst, generics: Generics): string {
  const render = (t: TypeAst, useBound = true): string => {
    switch (t.kind) {
      case 'path': {
        const last = t.path.segments.at(-1)!;
        const param = generics.params.find((p) => p.name === last.name);
        if (param && t.path.segments.length === 1) {
          const bound = useBound ? param.bounds[0] : undefined;
          return bound?.kind === 'trait' ? bound.path.segments.at(-1)!.name : '_';
        }
        // Lifetimes are no type arguments, so `Scope<'scope>` keys as `Scope`.
        return last.args?.length ? `${last.name}<${last.args.map((arg) => render(arg, false)).join(', ')}>` : last.name;
      }
      case 'ref': {
        return `&${t.mutable ? 'mut ' : ''}${render(t.target, useBound)}`;
      }
      case 'slice': {
        return `[${render(t.elem, useBound)}]`;
      }
      case 'array': {
        return `[${render(t.elem, useBound)}; N]`;
      }
      case 'tuple': {
        return `(${t.elems.map((elem) => render(elem, useBound)).join(', ')})`;
      }
      default: {
        return t.kind;
      }
    }
  };
  return render(type);
}

export const BUILTIN_STRUCTS: Record<string, BuiltinAdt> = {
  String: 'String',
  Vec: 'Vec',
  HashMap: 'HashMap',
  HashSet: 'HashSet',
  BTreeMap: 'BTreeMap',
  BTreeSet: 'BTreeSet',
  VecDeque: 'VecDeque',
  BinaryHeap: 'BinaryHeap',
  Box: 'Box',
  Reverse: 'Reverse',
  Turtle: 'Turtle',
  IterImpl: 'Iter',
  Range: 'Range',
  RangeInclusive: 'RangeInclusive',
  RangeFrom: 'RangeFrom',
  RangeTo: 'RangeTo',
  RangeToInclusive: 'RangeToInclusive',
  RangeFull: 'RangeFull',
  Formatter: 'Formatter',
  Stdout: 'Stdout',
  StdoutLock: 'StdoutLock',
  Stderr: 'Stderr',
  StderrLock: 'StderrLock',
  ParseIntError: 'ParseIntError',
  ParseFloatError: 'ParseFloatError',
  TryFromIntError: 'TryFromIntError',
  TryFromSliceError: 'TryFromSliceError',
  Utf8Error: 'Utf8Error',
  FromUtf8Error: 'FromUtf8Error',
  Entry: 'Entry',
  OccupiedEntry: 'OccupiedEntry',
  CaseIter: 'CaseIter',
  EscapeDefault: 'EscapeDefault',
  EscapeUnicode: 'EscapeUnicode',
  ParseError: 'ParseError',
  Unsigned: 'Unsigned',
  Signed: 'Signed',
  Indexed: 'Indexed',
  TryFromError: 'TryFromError',
  CharTryFromError: 'CharTryFromError',
  TryFromCharError: 'TryFromCharError',
  IterItem: 'IterItem',
  IterShape: 'IterShape',
  IterTarget: 'IterTarget',
  IntoItem: 'IntoItem',
  IntoShape: 'IntoShape',
  ParseBoolError: 'ParseBoolError',
  ParseCharError: 'ParseCharError',
  Rc: 'Rc',
  Weak: 'Weak',
  Stdin: 'Stdin',
  Arc: 'Arc',
  Mutex: 'Mutex',
  MutexGuard: 'MutexGuard',
  RwLock: 'RwLock',
  RwLockReadGuard: 'RwLockReadGuard',
  RwLockWriteGuard: 'RwLockWriteGuard',
  Sender: 'Sender',
  // A `SyncSender` is a `Sender` whose channel has a bound, which its `send` reads.
  SyncSender: 'Sender',
  SendError: 'SendError',
  RecvError: 'RecvError',
  PoisonError: 'PoisonError',
  Receiver: 'Receiver',
  JoinHandle: 'JoinHandle',
  ScopedJoinHandle: 'ScopedJoinHandle',
  Thread: 'Thread',
  Duration: 'Duration',
  Scope: 'ThreadScope',
  StdinLock: 'StdinLock',
  BufReader: 'BufReader',
  BufWriter: 'BufWriter',
  File: 'File',
  OpenOptions: 'OpenOptions',
  Metadata: 'Metadata',
  Path: 'Path',
  PathBuf: 'PathBuf',
  RefCell: 'RefCell',
  Ref: 'Ref',
  RefMut: 'RefMut',
  Cell: 'Cell',
  ConstPtr: 'ConstPtr',
  MutPtr: 'MutPtr',
  Pin: 'Pin',
  AsyncFuture: 'AsyncFuture',
  Ready: 'Ready',
  Context: 'Context',
  Waker: 'Waker',
  Condvar: 'Condvar',
  CStr: 'CStr',
};

export const BUILTIN_ENUMS: Record<string, BuiltinAdt> = {
  Poll: 'Poll',
  ErrorKind: 'IoErrorKind',
  Bound: 'Bound',
  Option: 'Option',
  ControlFlow: 'ControlFlow',
  Result: 'Result',
  Ordering: 'Ordering',
  Infallible: 'Infallible',
  IntErrorKind: 'IntErrorKind',
  TryLockError: 'TryLockError',
  TryRecvError: 'TryRecvError',
};

export function builtinStruct(module: Module, name: string): BuiltinAdt | undefined {
  if (name === 'Display') return module.path === 'std::path' ? 'PathDisplay' : undefined;
  if (name !== 'Error') return BUILTIN_STRUCTS[name];
  if (module.name === 'fmt') return 'FmtError';
  return module.path === 'std::io' ? 'IoError' : undefined;
}

const STD_MACROS: Record<string, ReadonlySet<string>> = {
  '': new Set([
    'assert',
    'assert_eq',
    'assert_ne',
    'cfg',
    'column',
    'compile_error',
    'concat',
    'dbg',
    'debug_assert',
    'debug_assert_eq',
    'debug_assert_ne',
    'eprint',
    'eprintln',
    'file',
    'format',
    'line',
    'matches',
    'module_path',
    'panic',
    'print',
    'println',
    'stringify',
    'todo',
    'unimplemented',
    'unreachable',
    'vec',
    'write',
    'writeln',
  ]),
  pin: new Set(['pin']),
};

export function stdMacroNames(path: readonly string[]): ReadonlySet<string> | undefined {
  const [crate, ...parts] = path[0] === '' ? path.slice(1) : path;
  if (!['std', 'core', 'alloc'].includes(crate)) return;
  const module = parts.join('::');
  return Object.hasOwn(STD_MACROS, module) ? STD_MACROS[module] : undefined;
}

/** Whether a `use` path names a macro of the standard library (`use std::pin::pin;`), which needs no binding. */
export function isStdMacroPath(path: readonly string[]): boolean {
  return stdMacroNames(path.slice(0, -1))?.has(path.at(-1) ?? '') ?? false;
}

let reportingGlobs = false;

type LookupNamespace = 'type' | 'value' | 'either';

export function reportUnavailableQualifiedItem(
  from: Module,
  owner: Module,
  name: string,
  span: Span,
  namespace: LookupNamespace
): void {
  if (owner.isStd) {
    const path = owner.path.split('::');
    const declared = unavailableItemNamespace(path, name);
    if (declared) {
      const unavailable = unavailableGlobPath(path, name, namespace);
      if (unavailable) unavailableStdItem(unavailable, span);
    } else if (owner.path !== 'std::io::prelude') {
      unavailableStdItem([...path, name], span);
    }
    return;
  }
  reportUnavailableGlobs(from, name, span, namespace, owner);
}

export function reportUnavailableGlobs(
  module: Module,
  name: string,
  span: Span,
  namespace: LookupNamespace,
  qualified?: Module
): void {
  // A missing segment in a glob's own path can reenter this fallback.
  if (reportingGlobs) return;
  reportingGlobs = true;
  try {
    for (const target of standardGlobTargets(module, qualified)) {
      const path = unavailableGlobPath(target.path.split('::'), name, namespace);
      if (path) checkUnavailableStd(path, span);
    }
  } finally {
    reportingGlobs = false;
  }
}

function* standardGlobTargets(requester: Module, qualified: Module | undefined): Iterable<Module> {
  const pending: [Module, Module | undefined][] = [];
  if (qualified) pending.push([qualified, requester]);
  else {
    for (let scope: Module | undefined = requester; scope; scope = scope.lexicalParent) {
      pending.push([scope, requester]);
    }
  }
  const seen = new Map<Module, Set<Module | undefined>>();
  for (const [scope, importer] of pending) {
    scope.program.budget.spend();
    const common = commonImporterScope(importer, scope);
    const visited = seen.get(scope) ?? new Set();
    if (visited.has(common)) continue;
    visited.add(common);
    seen.set(scope, visited);
    for (const target of visibleGlobTargets(scope, common)) {
      if (target.isStd) yield target;
      else pending.push([target, common]);
    }
  }
}

/** A restricted import is visible to every importer exactly when it is visible to their common ancestor. */
function commonImporterScope(importer: Module | undefined, scope: Module): Module | undefined {
  let common = importer;
  while (common && !visibleFrom(common, scope)) {
    common.program.budget.spend();
    common = common.lexicalParent ?? common.parent;
  }
  return common;
}

function* visibleGlobTargets(scope: Module, importer: Module | undefined): Iterable<Module> {
  for (const glob of scope.globs) {
    scope.program.budget.spend();
    if (glob.visibleWithin && (!importer || !visibleFrom(glob.visibleWithin, importer))) continue;
    const target = globTarget(scope, glob);
    if (target.kind === 'mod') yield target.module;
  }
}

/** The unavailable items of the std modules this environment declares in part, which a glob of one could mean. */
const UNAVAILABLE_GLOB_ITEMS: Record<string, { type: ReadonlySet<string>; value: ReadonlySet<string> }> = {
  'std::io': {
    type: new Set([
      'BorrowedBuf',
      'BorrowedCursor',
      'Bytes',
      'Chain',
      'Cursor',
      'Empty',
      'IntoInnerError',
      'IoSlice',
      'IoSliceMut',
      'IsTerminal',
      'Lines',
      'LineWriter',
      'PipeReader',
      'PipeWriter',
      'Repeat',
      'Seek',
      'SeekFrom',
      'Sink',
      'Split',
      'Take',
      'WriterPanicked',
    ]),
    value: new Set(['copy', 'empty', 'pipe', 'repeat', 'sink']),
  },
  'std::io::prelude': {
    type: new Set(['Seek']),
    value: new Set(),
  },
  'std::time': {
    type: new Set(['Instant', 'SystemTime', 'SystemTimeError', 'TryFromFloatSecsError']),
    value: new Set(['UNIX_EPOCH']),
  },
};

function unavailableGlobPath(path: string[], name: string, namespace: LookupNamespace): string[] | undefined {
  if (!Object.hasOwn(UNAVAILABLE_GLOB_ITEMS, path.join('::'))) {
    return /^\p{Lu}/u.test(name) ? path : undefined;
  }
  const declared = unavailableItemNamespace(path, name);
  if (!declared || (namespace !== 'either' && declared !== namespace)) return undefined;
  return path[1] === 'io' ? ['std', 'io', name] : path;
}

function unavailableItemNamespace(path: string[], name: string): 'type' | 'value' | undefined {
  const owner = path.join('::');
  if (!Object.hasOwn(UNAVAILABLE_GLOB_ITEMS, owner)) return undefined;
  const items = UNAVAILABLE_GLOB_ITEMS[owner];
  if (items.type.has(name)) return 'type';
  return items.value.has(name) ? 'value' : undefined;
}

export function unavailableStdItem(segments: string[], span: Span): never {
  checkUnavailableStd(segments, span);
  return compileError(span, `${segments.join('::')} は、この採点環境では使えません。`);
}

export function checkUnavailableStd(segments: string[], span: Span): void {
  const [, module, name] = segments;
  const unavailable: Record<string, string> = {
    net: 'ネットワーク（std::net）',
    env: '環境変数とコマンドラインの引数（std::env）',
    time: '時刻（std::time）',
    any: 'std::any',
    ffi: '外部の関数との連携（std::ffi）',
    os: 'OS の機能（std::os）',
    alloc: 'メモリの割り当て（std::alloc）',
    arch: 'CPU 固有の命令（std::arch）',
    simd: 'SIMD（std::simd）',
    borrow: 'std::borrow',
    panic: 'std::panic',
    hint: 'std::hint',
  };
  if (module === 'io' && name) compileError(span, `std::io::${name} は、この採点環境では使えません。`);
  if (module === 'sync' && name === 'atomic')
    compileError(span, 'アトミック型（std::sync::atomic）は、この採点環境では使えません。');
  if (module && unavailable[module]) compileError(span, `${unavailable[module]}は、この採点環境では使えません。`);
  if (module === 'process' && name && name !== 'exit') {
    compileError(span, `外部のプロセス（std::process::${name}）は、この採点環境では使えません。`);
  }
}

/** The helpers that macro expansions call (`pin!`, C string literals), which are not part of std for programs. */
export const INTERNAL_STD_HELPERS = new Set(['pin_value', 'c_str_literal']);

/** Whether a value binding is one of std's internal helpers, which a program cannot name or import. */
export function isInternalStdHelper(binding: { kind: string; def: { name: string; module?: unknown } }): boolean {
  return (
    binding.kind === 'fn' &&
    INTERNAL_STD_HELPERS.has(binding.def.name) &&
    (binding.def.module as { isStd?: boolean } | undefined)?.isStd === true
  );
}
