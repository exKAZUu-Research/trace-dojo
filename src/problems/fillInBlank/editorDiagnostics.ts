import { javaLanguage } from '@codemirror/lang-java';
import { pythonLanguage } from '@codemirror/lang-python';
import { ensureSyntaxTree, type LRLanguage, syntaxTree } from '@codemirror/language';
import { type Diagnostic, linter, setDiagnosticsEffect } from '@codemirror/lint';
import { EditorState, type Extension, StateEffect, StateField, Text } from '@codemirror/state';

import { pythonPlaceholderRanges } from './editingSource';
import type { JavaDiagnostic } from './javaDiagnostics';
import { javaPlaceholderRanges, maskJavaNonCode } from './javaSource';

export const compilerFeedback = StateEffect.define<JavaDiagnostic[]>();
export const editorComposition = StateEffect.define<boolean>();
const feedbackState = StateField.define<{ diagnostics: JavaDiagnostic[]; composing: boolean }>({
  create: () => ({ diagnostics: [], composing: false }),
  update(value, transaction) {
    let next = transaction.docChanged ? { ...value, diagnostics: [] } : value;
    for (const effect of transaction.effects) {
      if (effect.is(compilerFeedback)) next = { ...next, diagnostics: effect.value };
      if (effect.is(editorComposition)) next = { diagnostics: [], composing: effect.value };
    }
    return next;
  },
});

interface SourceChecks {
  language: LRLanguage;
  /** Where submitted feedback says it came from. */
  feedbackSource: string;
  placeholderRanges: (source: string) => { from: number; to: number }[];
  /** A copy of the source, line for line, in which each placeholder parses as code. */
  substitutePlaceholders: (source: string, placeholders: { from: number; to: number }[]) => string;
  contextualHint?: (node: ReturnType<typeof syntaxTree>['topNode'], source: string) => string | undefined;
}

export const javaEditorDiagnostics: Extension = editorDiagnostics({
  language: javaLanguage,
  feedbackSource: '提出後の確認（コンパイル）',
  placeholderRanges: javaPlaceholderRanges,
  substitutePlaceholders: substituteJavaPlaceholders,
  contextualHint: javaContextualHint,
});

export const pythonEditorDiagnostics: Extension = editorDiagnostics({
  language: pythonLanguage,
  feedbackSource: '提出後の確認（構文）',
  placeholderRanges: pythonPlaceholderRanges,
  substitutePlaceholders: substitutePythonPlaceholders,
});

function editorDiagnostics(checks: SourceChecks): Extension {
  return [
    feedbackState,
    linter((view) => combinedDiagnostics(view.state, checks), {
      delay: 250,
      needsRefresh: (update) =>
        update.startState.field(feedbackState).composing !== update.state.field(feedbackState).composing ||
        syntaxTree(update.startState) !== syntaxTree(update.state),
    }),
    EditorState.transactionExtender.of((transaction) => {
      if (
        transaction.docChanged ||
        transaction.effects.some(
          (effect) => effect.is(editorComposition) || effect.is(compilerFeedback) || effect.is(setDiagnosticsEffect)
        )
      ) {
        return {
          effects: setDiagnosticsEffect.of(
            transaction.docChanged ? [] : combinedDiagnostics(transaction.state, checks)
          ),
        };
      }
      // oxlint-disable-next-line unicorn/no-null -- CodeMirror requires null when an extender has no effects.
      return null;
    }),
  ];
}

export function isEditorComposing(state: EditorState): boolean {
  return state.field(feedbackState).composing;
}

// code-gauge-allow functionCognitiveComplexity -- The function predates this change, which only drops a removed field.
// code-gauge-allow functionNcss -- The function predates this change, which only drops a removed field.
function combinedDiagnostics(state: EditorState, checks: SourceChecks): Diagnostic[] {
  const feedback = state.field(feedbackState);
  if (feedback.composing) return [];
  const diagnostics: Diagnostic[] = [];
  const occupiedLines = new Set<number>();
  for (const item of feedback.diagnostics) {
    if (!item.line || item.line > state.doc.lines) continue;
    const line = state.doc.line(item.line);
    diagnostics.push({
      from: line.from,
      to: line.to,
      severity: 'error',
      message: item.message,
      source: checks.feedbackSource,
    });
    occupiedLines.add(line.number);
  }
  if (state.doc.length > 20_000) return diagnostics;
  const rawSource = state.doc.toString();
  const placeholders = checks.placeholderRanges(rawSource);
  const source = placeholders.length > 0 ? checks.substitutePlaceholders(rawSource, placeholders) : rawSource;
  const completeTree =
    placeholders.length > 0 ? checks.language.parser.parse(source) : ensureSyntaxTree(state, state.doc.length, 20);
  const allowContext = Boolean(completeTree) && !/\\u/.test(source);
  const toDocPosition = positionMapper(state, source);
  let isFirstError = true;
  (completeTree ?? syntaxTree(state)).iterate({
    enter(node) {
      if (!node.type.isError) return;
      const useContext = isFirstError && allowContext;
      isFirstError = false;
      if (diagnostics.length >= 20) return;
      const nodeFrom = toDocPosition(node.from);
      const line = state.doc.lineAt(nodeFrom);
      if (occupiedLines.has(line.number)) return;
      occupiedLines.add(line.number);
      const from = nodeFrom === line.to && line.length > 0 ? nodeFrom - 1 : nodeFrom;
      diagnostics.push({
        from,
        to: Math.min(line.to, Math.max(from + 1, toDocPosition(node.to))),
        severity: 'error',
        message:
          (useContext ? checks.contextualHint?.(node.node, source) : undefined) ??
          'コード全体で、括弧の対応や記号の抜けを確認してください。原因が表示位置より前にあることもあります。',
      });
    },
  });
  return diagnostics;
}

/** Maps a position in the parsed copy to the same line and column of the document, within that line. */
function positionMapper(state: EditorState, source: string): (position: number) => number {
  const parsed = Text.of(source.split('\n'));
  return (position) => {
    const parsedLine = parsed.lineAt(position);
    const line = state.doc.line(parsedLine.number);
    return line.from + Math.min(position - parsedLine.from, line.length);
  };
}

/**
 * A blank of a Python program may stand for a name, an operator such as `=` or `in`, or a keyword such as `for`,
 * `else`, `case`, or `return`, and the source does not tell which. Each placeholder therefore becomes whichever of
 * these stand-ins leaves the fewest syntax errors: a name, a binary operator, `in` (also the `for` header's), a header
 * keyword that takes a condition, the header keywords that take none or a pattern, or a prefix keyword.
 */
const PYTHON_STAND_INS = ['x', '+', 'in', 'if', 'else', 'case', 'match', 'not'];

function substitutePythonPlaceholders(source: string, placeholders: { from: number; to: number }[]): string {
  let substituted = source;
  for (const placeholder of placeholders) substituted = replace(substituted, placeholder, 'x');
  // From the last placeholder back, so that a longer stand-in never moves a placeholder still to be chosen.
  for (const placeholder of placeholders.toReversed()) {
    const base = substituted;
    let fewest = Number.POSITIVE_INFINITY;
    for (const standIn of PYTHON_STAND_INS) {
      const candidate = replace(base, placeholder, standIn);
      const errors = countSyntaxErrors(pythonLanguage, candidate);
      if (errors < fewest) {
        fewest = errors;
        substituted = candidate;
      }
      if (errors === 0) break;
    }
  }
  return substituted;
}

function replace(text: string, { from, to }: { from: number; to: number }, standIn: string): string {
  return text.slice(0, from) + standIn.padEnd(to - from, ' ') + text.slice(to);
}

function countSyntaxErrors(language: LRLanguage, source: string): number {
  let count = 0;
  language.parser.parse(source).iterate({
    enter(node) {
      if (node.type.isError) count += 1;
    },
  });
  return count;
}

// Unfilled placeholders are not Java, so the hints parse a same-length copy in which each one is valid Java:
// an expression placeholder becomes an identifier and a placeholder standing alone as a statement becomes `x;`.
function substituteJavaPlaceholders(source: string, placeholders: { from: number; to: number }[]): string {
  const code = maskJavaNonCode(source);
  let substituted = source;
  for (const { from, to } of placeholders) {
    const isStatement =
      /(?:^|[;{})]|\belse|\bdo)\s*$/.test(code.slice(0, from)) && /^[ \t]*(?:\n|$|\})/.test(code.slice(to));
    const replacement = (isStatement ? 'x;' : 'x').padEnd(to - from, ' ');
    substituted = substituted.slice(0, from) + replacement + substituted.slice(to);
  }
  return substituted;
}

function javaContextualHint(node: ReturnType<typeof syntaxTree>['topNode'], source: string): string | undefined {
  const operator = node.prevSibling;
  if (
    node.from !== node.to ||
    !operator ||
    !/^\s*$/.test(source.slice(operator.to, node.from)) ||
    !/^\s*(?:[;,)\]}]|$)/.test(source.slice(node.from))
  )
    return undefined;
  const spelling = source.slice(operator.from, operator.to);
  if (
    (node.parent?.name === 'VariableDeclarator' || node.parent?.name === 'AssignmentExpression') &&
    operator.name === 'AssignOp' &&
    spelling === '='
  )
    return '「=」の右側に、代入する値や計算式が書かれているか確認してください。';
  if (node.parent?.name === 'BinaryExpression' && operator.name === 'ArithOp' && /^[+*/%-]$/.test(spelling)) {
    return `「${spelling}」の右側に、計算する値や式が書かれているか確認してください。`;
  }
  return undefined;
}
