import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError, diagnosticIndex, type SourceDiagnostic } from '../interpreter/diagnostics';
import { type TraceAnnotation, traceAnnotationsIn, type TraceOptions } from '../interpreter/traceAnnotations';
import { commentTokens, loadParser, parseSource } from '../interpreter/treeSitter';
import type { Program } from './ast';
import { Converter } from './converter';

const parser = await loadParser('@willbooster/tree-sitter-ruby/tree-sitter-ruby.wasm');

const MISSING_TOKEN_NAMES: Record<string, string> = {
  identifier: '名前',
  constant: '定数の名前',
  end: 'end',
  _line_break: '改行',
  string_end: '文字列の終わりの引用符',
};

export const misplacedRubyAtomicMessage =
  '# atomic は、メソッドを定義する行（def から引数の並びの終わりまで）に付けてください。';

/**
 * Parses a program, throwing a `CompileError` for the errors Ruby reports before running and for unsupported syntax.
 *
 * @param trace Marks the methods whose headers hold `# atomic`, for a model program.
 */
export function parseRuby(source: string, trace?: TraceOptions): Program {
  const atomicRows = new Set(trace?.atomicAnnotations.keys());
  return parseSource(
    parser,
    source,
    MISSING_TOKEN_NAMES,
    (root) => {
      const converter = new Converter(source, atomicRows);
      const program = converter.convertProgram(root);
      for (const row of atomicRows) {
        if (!converter.claimedAtomicRows.has(row))
          throw new CompileError([{ row, message: misplacedRubyAtomicMessage }]);
      }
      return program;
    },
    { locateErrors: (root, errors) => locateWordArrayError(root, errors, source) }
  );
}

function locateWordArrayError(root: Node, errors: SourceDiagnostic[], source: string): SourceDiagnostic[] {
  if (errors.length === 0) return errors;
  const error = root.descendantsOfType('ERROR')[0];
  if (!error || error.startIndex !== diagnosticIndex(errors[0])) return errors;
  const container = error.parent;
  const array = container && ['string_array', 'symbol_array'].includes(container.type) ? container : error;
  const start = source.lastIndexOf('\n', error.startIndex - 1) + 1;
  const text = source.slice(start, error.endIndex + 4);
  const escape = /\\(?:c|C-|M-)\\?[\r\n]/.exec(text);
  if (!escape || start + escape.index >= error.endIndex) return errors;
  const opener = array.descendantsOfType(['%w(', '%i(']).findLast((token) => token.startIndex < start + escape.index);
  if (!opener || !/^%[WI]/.test(opener.text)) return errors;
  const row = error.startPosition.row + text.slice(0, escape.index).split('\n').length - 1;
  return [{ row, message: '単語配列の制御文字の改行エスケープは、この採点環境では使えません。' }];
}

/** Matches the annotation a line comment ends with, which may follow an ordinary remark. */
const RUBY_ANNOTATION_PATTERN = /#[ \t]*atomic[ \t]*$/;

/** The `# atomic` annotations of a program, read from its comment tokens. */
export function findRubyTraceAnnotations(source: string): TraceAnnotation[] {
  return traceAnnotationsIn(
    commentTokens(parser, source).filter((comment) => comment.text.startsWith('#')),
    RUBY_ANNOTATION_PATTERN
  );
}
