import type { Node } from '@willbooster/web-tree-sitter';

import { diagnosticIndex, type SourceDiagnostic, sourceDiagnostic } from '../interpreter/diagnostics';
import { type TraceAnnotation, traceAnnotationsIn } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource } from '../interpreter/treeSitter';
import { convertModule } from './convert';
import { preprocess } from './cpp';
import { validateDialect } from './dialect';
import { Extensions, readExtensions } from './extensions';
import type { Module } from './syntax';
import { convertWithSplices, type SpliceRunner } from './thSplice';

const parser = await loadParser('@willbooster/tree-sitter-haskell/tree-sitter-haskell_ghc2021.wasm');
/** The grammar with the lexical syntax of the extensions GHC2021 lacks, which a program reads with when it enables one. */
const extendedParser = await loadParser('@willbooster/tree-sitter-haskell/tree-sitter-haskell.wasm');

const MISSING_TOKEN_NAMES: Record<string, string> = {
  variable: '名前',
  constructor: '構成子の名前',
  name: '型の名前',
  _layout_end: 'ブロックの終わり',
  _layout_semicolon: '改行',
};

export const misplacedHaskellAtomicMessage =
  '-- atomic は、関数を宣言する行（型シグネチャか、定義の最初の行）に付けてください。';

/** A program's text must already have gone through {@link preprocessProgram}: parsing never runs it. */
export function parseHaskell(source: string, defaultName = 'Main', library = false): Module {
  return parseModule(source, defaultName, library).module;
}

export function parseProgram(
  source: string,
  run: SpliceRunner
): { module: Module; printed: string; printedError: string } {
  return parseModule(source, 'Main', false, run);
}

function parseModule(
  source: string,
  defaultName: string,
  library: boolean,
  run?: SpliceRunner
): { module: Module; printed: string; printedError: string } {
  const extensions = library
    ? new Extensions(['TypeFamilies', 'DataKinds', 'RoleAnnotations'])
    : readExtensions(source);
  const features = extensions.gates('parse');
  return parseSource(
    features.allows('extendedGrammar') ? extendedParser : parser,
    source,
    MISSING_TOKEN_NAMES,
    (root) => {
      if (!library) validateDialect(root, extensions);
      return run && features.allows('splices')
        ? convertWithSplices(root, extensions, defaultName, run)
        : { module: convertModule(root, extensions, defaultName), printed: '', printedError: '' };
    },
    { locateErrors }
  );
}

function locateErrors(root: Node, errors: SourceDiagnostic[]): SourceDiagnostic[] {
  if (errors.length === 0) return errors;
  const nodes = root.isError ? [root] : root.descendantsOfType('ERROR');
  return errors.map((error) => {
    const node = nodes.find((candidate) => candidate.startIndex === diagnosticIndex(error));
    const location = node && doErrorLocation(node);
    return location ? sourceDiagnostic(location.startPosition.row, location.startIndex, error.message) : error;
  });
}

function doErrorLocation(error: Node): Node | undefined {
  if (error.startIndex === error.endIndex) {
    if (error.parent?.type === 'bind') return error.parent;
    if (error.parent?.type === 'operator_chain') return previousToken(error);
  }
  const parts = error.children;
  const first = parts.find(isSignificant);
  if (first && ['}', ')', ']'].includes(first.type)) return first;
  const range =
    error.parent?.type === 'do' ? error : error.descendantsOfType('ERROR').find((node) => node.parent?.type === 'do');
  if (range) {
    const fault = firstFragment(range.children);
    return fault && nestedFault(fault);
  }
  return moduleFault(error, parts);
}

// An unfinished conditional can leave the do block directly inside a module-wide error.
function moduleFault(error: Node, parts: Node[]): Node | undefined {
  const block = parts.findIndex((child) => child.type === 'do' && !child.isNamed);
  if (block === -1) {
    const fault = nestedFault(error);
    return fault.type === 'if' ? fault : undefined;
  }
  const body = parts.slice(block + 1).filter(isSignificant);
  if (body[0]?.type === '{') body.shift();
  return (
    faultBeforeElse(body, error.nextSibling) ??
    firstUnexpected(body.flatMap((child) => (child.isError ? child.children : [child])))
  );
}

function faultBeforeElse(body: Node[], next: Node | null): Node | undefined {
  if (firstFragment(body)?.type !== 'if') return undefined;
  const then = body.findIndex((child) => child.type === 'then');
  if (then === -1) return undefined;
  // Recovery can parse the else branch as a call or as the right side of a new binding.
  const branch = body[then + 1];
  if (branch?.isError && /^else\b/u.test(branch.nextSibling?.text ?? '')) return branch.lastChild ?? branch;
  if (next?.type === 'match' && /^=\s*else\b/u.test(next.text)) return next;
}

function isSignificant(node: Node): boolean {
  return node.hasError || !node.isExtra;
}

function firstFragment(parts: Node[]): Node | undefined {
  return parts
    .filter(isSignificant)
    .find((child) => child.hasError || !['let', 'bind', 'exp', 'rec', ';'].includes(child.type));
}

function firstUnexpected(parts: Node[]): Node | undefined {
  const fragment = firstFragment(parts);
  if (!fragment) return undefined;
  const specific = parts.find((child) => child.hasError || child.type === 'if');
  if (!specific) return fragment;
  const fault = nestedFault(specific);
  // A later statement at the same indentation cannot complete an earlier fragment.
  if (
    !fragment.hasError &&
    parts.some(
      (child) =>
        child.startIndex <= fault.startIndex &&
        child.startPosition.row > fragment.startPosition.row &&
        child.startPosition.column <= fragment.startPosition.column
    )
  )
    return fragment;
  return fault;
}

function nestedFault(node: Node): Node {
  let fault = node;
  while (fault.hasError && !fault.isMissing) {
    const inner = fault.children.find(
      (child) => child.hasError || child.isMissing || (fault.isError && child.type === 'if')
    );
    if (!inner) break;
    fault = inner;
  }
  if (fault.isMissing || fault.parent?.type === 'operator_chain') return previousToken(fault) ?? fault;
  return fault;
}

function previousToken(node: Node): Node | undefined {
  let previous = node.previousSibling;
  while (previous && !isSignificant(previous)) previous = previous.previousSibling;
  return previous ?? undefined;
}

/**
 * A program's text after the C preprocessor, when the program enables CPP, which every later step reads: the splices
 * a branch `#if` leaves out are not run.
 */
export function preprocessProgram(source: string): string {
  return readExtensions(source).gates('parse').allows('cpp') ? preprocess(source) : source;
}

/** Matches the annotation a line comment ends with, which may follow an ordinary remark. */
const HASKELL_ANNOTATION_PATTERN = /--[ \t]*atomic[ \t]*$/;

export function findHaskellTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(
    commentTokens(parser, source).filter((comment) => comment.text.startsWith('--')),
    HASKELL_ANNOTATION_PATTERN
  );
}
