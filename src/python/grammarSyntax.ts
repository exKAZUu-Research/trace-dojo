import type { Node } from '@willbooster/web-tree-sitter';

import { CompileError, type SourceDiagnostic, sourceDiagnostic } from '../interpreter/diagnostics';
import { unparenthesizedAssignmentError } from './assignmentExpressions';
import {
  argumentContainerError,
  ArgumentOrder,
  children,
  decodeBytesEscapes,
  decodeEscapes,
  field,
  hasToken,
  namedChildren,
  rowOf,
} from './convertNodes';
import { keywordPattern } from './grammarNodes';
import { MISSING_HANDLER } from './headerColons';
import { clauseIndentationMessage } from './indentation';
import { hasUnbracketedLambda, lambdaOperandError } from './lambdaPositions';
import { dictionarySyntaxError, stringPrefix, stringPrefixError, stringSpans } from './literalSyntax';
import { numberSyntaxError } from './numberLiterals';
import { parameterSyntaxError } from './parameterSyntax';

interface GrammarProblem {
  node: Node;
  message: string;
  /** Where Python finds the error, when that is not at the start of the node. */
  index?: number;
}

/**
 * The first error that the checks below find in a tree, which Python reports while parsing, before any error of a scope.
 * In a tree with error nodes, it covers the intact nodes and those of {@link PARTIAL_TYPES}.
 */
export function firstGrammarError(root: Node): SourceDiagnostic | undefined {
  let first: GrammarProblem | undefined;
  for (const node of root.descendantsOfType([...checks.keys()])) {
    if (node.hasError && !PARTIAL_TYPES.has(node.type)) continue;
    const problem = checks.get(node.type)?.(node);
    if (problem && (!first || indexOf(problem) < indexOf(first))) first = problem;
  }
  return first && sourceDiagnostic(rowOf(first.node), indexOf(first), first.message);
}

function indexOf({ node, index = node.startIndex }: GrammarProblem): number {
  return index;
}

/** The nodes to check even with an error in them, for which other nodes may lack parts. */
const PARTIAL_TYPES = new Set([
  'argument_list',
  'dictionary',
  'generator_expression',
  'lambda',
  'match_statement',
  'named_expression',
  'raise_statement',
  'string',
]);

type Check = (node: Node) => GrammarProblem | undefined;

const checks = new Map<string, Check>([
  ['integer', messageCheck((node) => numberSyntaxError(node.text))],
  ['float', messageCheck((node) => numberSyntaxError(node.text))],
  ['lambda', messageCheck(lambdaOperandError)],
  ['dictionary', messageCheck(dictionarySyntaxError)],
  ['named_expression', messageCheck(unparenthesizedAssignmentError)],
  ['string', stringError],
  ['concatenated_string', concatenationError],
  ['interpolation', interpolationError],
  ['format_expression', interpolationError],
  ['parameters', parameterSyntaxError],
  ['lambda_parameters', parameterSyntaxError],
  ['argument_list', argumentsError],
  ['generator_expression', argumentsError],
  ['for_in_clause', (node) => iterableError(node) ?? targetError(field(node, 'left'))],
  ['for_statement', (node) => targetError(field(node, 'left'))],
  ['assignment', (node) => (node.childForFieldName('type') ? undefined : targetError(field(node, 'left')))],
  [
    'with_item',
    (node) => {
      const target = node.childForFieldName('target');
      return target ? targetError(target) : undefined;
    },
  ],
  ['delete_statement', deletionError],
  ['assert_statement', assertionError],
  ['raise_statement', raiseError],
  ['try_statement', handlersError],
  ['elif_clause', clauseError],
  ['else_clause', clauseError],
  ['except_clause', clauseError],
  ['finally_clause', clauseError],
  ['match_statement', matchError],
  ['import_statement', trailingCommaError],
  ['import_from_statement', (node) => dottedNameError(node) ?? trailingCommaError(node)],
  ['splat_pattern', splatPatternError],
  ['dict_pattern', mappingPatternError],
  ['class_pattern', classPatternError],
  ['as_pattern', asPatternError],
  ['complex_pattern', complexPatternError],
]);

function messageCheck(messageOf: (node: Node) => string | undefined): Check {
  return (node) => {
    const message = messageOf(node);
    return message ? { node, message } : undefined;
  };
}

function stringError(node: Node): GrammarProblem | undefined {
  const prefix = stringPrefix(node);
  const message = stringPrefixError(prefix);
  if (message) return { node, message };
  if (node.hasError) return undefined;
  const texts = stringSpans(node).filter((span) => typeof span === 'string');
  // oxlint-disable-next-line eslint/no-control-regex -- Bytes literals may contain any ASCII character.
  if (prefix.includes('b') && !/^[\u0000-\u007F]*$/.test(texts.join('')))
    return { node, message: 'bytes のリテラルには、ASCII の文字しか書けません。' };
  if (prefix.includes('r')) return undefined;
  try {
    for (const text of texts) {
      if (prefix.includes('b')) decodeBytesEscapes(text, 0, false);
      else decodeEscapes(text, 0);
    }
  } catch (error) {
    if (!(error instanceof CompileError)) throw error;
    // Python decodes a string only after parsing all of it, so errors in its interpolations come first.
    return { node, message: error.diagnostics[0].message, index: node.endIndex - 1 };
  }
  return undefined;
}

function concatenationError(node: Node): GrammarProblem | undefined {
  const strings = namedChildren(node);
  const prefixes = strings.map(stringPrefix);
  const isBytes = prefixes.map((prefix) => prefix.includes('b'));
  const mixed = strings.find((_, index) => isBytes[index] !== isBytes[0]);
  if (mixed) return { node: mixed, message: 'bytes のリテラルと str のリテラルは、続けて書けません。' };
  const plain = strings.find((_, index) => !prefixes[index].includes('t'));
  return plain && prefixes.some((prefix) => prefix.includes('t'))
    ? { node: plain, message: "テンプレート文字列（t'...'）は、ほかの文字列のリテラルと続けて書けません。" }
    : undefined;
}

function interpolationError(node: Node): GrammarProblem | undefined {
  const expression = field(node, 'expression');
  if (hasUnbracketedLambda(expression))
    return { node: expression, message: 'f-string の { } の中の lambda は、( ) で囲んでください。' };
  const conversion = node.childForFieldName('type_conversion');
  if (!conversion || ['!r', '!s', '!a'].includes(conversion.text)) return undefined;
  return {
    node: conversion,
    message: `f-string の変換 ${conversion.text} は使えません。!r・!s・!a のどれかを書いてください。`,
  };
}

function argumentsError(node: Node): GrammarProblem | undefined {
  if (node.type === 'generator_expression' && node.parent?.childForFieldName('arguments')?.id !== node.id)
    return undefined;
  const message = argumentContainerError(node);
  if (message) return { node, message };
  if (node.type !== 'argument_list') return undefined;
  const nodes = namedChildren(node);
  const order = new ArgumentOrder();
  for (const argument of nodes) {
    const problem = order.accept(argument, nodes.length);
    if (problem) return { node: argument, message: problem };
  }
  return undefined;
}

function iterableError(node: Node): GrammarProblem | undefined {
  const rights = node.childrenForFieldName('right');
  if (rights.length === 1 && !hasToken(node, ',')) return undefined;
  return {
    node: rights.at(1) ?? node,
    message: '内包表記の in の後に複数の式を書くときは、( ) で囲んでください。',
  };
}

const TARGET_SEQUENCES = new Set([
  'expression_list',
  'list',
  'list_pattern',
  'list_splat',
  'list_splat_pattern',
  'parenthesized_expression',
  'tuple',
  'tuple_pattern',
]);

function targetError(target: Node): GrammarProblem | undefined {
  // A stack in place of recursion, since a target can be nested deeper than the host's stack allows.
  const pending = [target];
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (TARGET_SEQUENCES.has(node.type)) pushAll(pending, namedChildren(node).toReversed());
    else if (!['identifier', 'attribute', 'subscript'].includes(node.type))
      return { node, message: `${node.text} には代入できません。` };
  }
  return undefined;
}

function deletionError(node: Node): GrammarProblem | undefined {
  const inner = namedChildren(node)[0];
  for (const target of inner.type === 'expression_list' ? namedChildren(inner) : [inner]) {
    if (['identifier', 'attribute', 'subscript'].includes(target.type)) continue;
    if (!['parenthesized_expression', 'tuple', 'list'].includes(target.type))
      return { node: target, message: `${target.text} は del で削除できません。` };
    const problem = targetError(target);
    if (problem) return problem;
    if (hasStarredTarget(target)) return { node: target, message: '* を付けた代入先は、del で削除できません。' };
  }
  return undefined;
}

function hasStarredTarget(target: Node): boolean {
  const pending = [target];
  for (let node = pending.pop(); node; node = pending.pop()) {
    if (node.type === 'list_splat' || node.type === 'list_splat_pattern') return true;
    if (TARGET_SEQUENCES.has(node.type)) pushAll(pending, namedChildren(node));
  }
  return false;
}

/** Pushes one node at a time, since a target can have more parts than the host allows arguments. */
function pushAll(pending: Node[], nodes: readonly Node[]): void {
  for (const node of nodes) pending.push(node);
}

function assertionError(node: Node): GrammarProblem | undefined {
  const unexpected = namedChildren(node).find((child, index) => index > 1 || child.type === 'named_expression');
  return unexpected && { node: unexpected, message: '書き方に誤りがあります。' };
}

function raiseError(node: Node): GrammarProblem | undefined {
  const cause = node.childForFieldName('cause');
  const exception = namedChildren(node).find((child) => child.id !== cause?.id);
  if (cause && !exception) return { node, message: 'raise from の前に、送出する例外を書いてください。' };
  if (!node.namedChildren.some((child) => child.isError && children(child).some((token) => token.type === ',')))
    return undefined;
  return { node, message: 'raise 例外, 値 の書き方は Python 3 では使えません。raise 例外(値) と書いてください。' };
}

function clauseError(node: Node): GrammarProblem | undefined {
  const parent = node.parent;
  if (!parent || parent.isError) return undefined;
  let previous = node.previousSibling;
  while (previous?.isExtra) previous = previous.previousSibling;
  const keyword = node.firstChild!.type;
  if (previous && previous.endPosition.row === node.startPosition.row && previous.endPosition.column > 0)
    return { node, message: `${keyword} は、行の先頭に書いてください。` };
  if (node.startPosition.column !== parent.startPosition.column)
    return { node, message: clauseIndentationMessage(keyword) };
  return undefined;
}

function matchError(node: Node): GrammarProblem | undefined {
  const body = node.childForFieldName('body');
  if (body && !body.childForFieldName('alternative'))
    return { node, message: 'match 文の中には、case を1つ以上書いてください。' };
  return undefined;
}

function handlersError(node: Node): GrammarProblem | undefined {
  const clauses = namedChildren(node);
  const handlers = clauses.filter((clause) => clause.type === 'except_clause');
  if (handlers.length === 0) {
    const alternative = clauses.find((child) => child.type === 'else_clause');
    if (alternative) return { node: alternative, message: 'except のない try 文に else は書けません。' };
    if (!clauses.some((child) => child.type === 'finally_clause')) {
      const next = node.nextNamedSibling ?? node;
      return { node: next, index: node.endIndex, message: MISSING_HANDLER };
    }
  }
  const isGroup = handlers.map((handler) =>
    children(handler).some((child) => child.type === '*' || child.text === 'except*')
  );
  for (const [index, handler] of handlers.entries()) {
    if (isGroup[index] !== isGroup[0])
      return { node: handler, message: '1つの try 文に except と except* を混ぜて書くことはできません。' };
    if (isGroup[index] && handler.childrenForFieldName('value').length === 0)
      return { node: handler, message: 'except* の後には例外の型を書いてください。' };
  }
  return undefined;
}

/** An import whose names end with a comma outside parentheses, which only `from m import (a, b,)` allows. */
function trailingCommaError(node: Node): GrammarProblem | undefined {
  const last = children(node).at(-1);
  return last?.type === ',' ? { node: last, message: 'import する名前の後に「,」は書けません。' } : undefined;
}

function dottedNameError(node: Node): GrammarProblem | undefined {
  const dotted = node.childrenForFieldName('name').find((name) => {
    const imported = name.type === 'aliased_import' ? field(name, 'name') : name;
    return imported.text.includes('.');
  });
  return dotted && { node: dotted, message: 'from ... import の後の名前には . を書けません。' };
}

/** Checks where a star pattern (`*rest`) stands; the checks of mapping and class patterns cover their own. */
function splatPatternError(node: Node): GrammarProblem | undefined {
  const item = node.parent?.type === 'case_pattern' ? node.parent : node;
  const container = item.parent;
  if (container?.type === 'dict_pattern' || container?.type === 'class_pattern') return undefined;
  const isItem =
    container?.type === 'list_pattern' ||
    ((container?.type === 'tuple_pattern' || container?.type === 'case_clause') && hasToken(container, ','));
  if (!isItem) return { node, message: '* を付けたパターンは、シーケンスのパターンの要素としてしか書けません。' };
  return hasToken(node, '**')
    ? { node, message: 'シーケンスのパターンには、** ではなく * を書いてください。' }
    : undefined;
}

function mappingPatternError(node: Node): GrammarProblem | undefined {
  const key = node.childrenForFieldName('key').find((child) => !isMappingKey(child));
  if (key) return { node: key, message: 'マッピングのパターンのキーには、リテラルか属性（a.b）しか書けません。' };
  const subpatterns = namedChildren(node);
  const splats = subpatterns.filter((child) => child.type === 'splat_pattern');
  if (splats.length === 0) return undefined;
  const single = splats.find((splat) => !hasToken(splat, '**'));
  if (single) return { node: single, message: 'マッピングのパターンには、* ではなく ** を書いてください。' };
  if (splats.length > 1) return { node: splats[1], message: 'マッピングのパターンには、** を1つしか書けません。' };
  const [splat] = splats;
  if (subpatterns.at(-1)?.id !== splat.id)
    return { node: splat, message: 'マッピングのパターンでは、** を付けたパターンを最後に書いてください。' };
  const name = namedChildren(splat)[0];
  return !name || name.text === '_' ? { node: splat, message: '** の後に _ は書けません。' } : undefined;
}

/** Whether a mapping pattern's key is a literal or an attribute lookup (`a.b`), or the sign before a number. */
function isMappingKey(node: Node): boolean {
  if (node.type === 'dotted_name') return namedChildren(node).length > 1;
  return [
    '-',
    'complex_pattern',
    'concatenated_string',
    'false',
    'float',
    'integer',
    'none',
    'string',
    'true',
  ].includes(node.type);
}

function classPatternError(node: Node): GrammarProblem | undefined {
  let hasKeyword = false;
  for (const argument of namedChildren(node).slice(1)) {
    const inner = argument.type === 'case_pattern' ? namedChildren(argument).at(0) : argument;
    if (inner?.type === 'splat_pattern') return { node: inner, message: 'クラスのパターンには、* を書けません。' };
    if (keywordPattern(argument)) hasKeyword = true;
    else if (hasKeyword) {
      return {
        node: argument,
        message: 'クラスのパターンで、位置で書くパターンは名前で書くパターンより前に書いてください。',
      };
    }
  }
  return undefined;
}

function asPatternError(node: Node): GrammarProblem | undefined {
  const inner = namedChildren(node)[0];
  // The same type of node also holds the `as` of a with statement.
  if (inner.type !== 'case_pattern') return undefined;
  // A parenthesized inner pattern is a tuple_pattern.
  if (namedChildren(inner).at(0)?.type === 'as_pattern')
    return { node, message: 'as を続けて書くときは、前のパターンを ( ) で囲んでください。' };
  const alias = field(node, 'alias');
  return alias.text === '_' ? { node: alias, message: 'as の後に _ は書けません。' } : undefined;
}

function complexPatternError(node: Node): GrammarProblem | undefined {
  const [real, imaginary] = namedChildren(node);
  if (isImaginary(real)) return { node: real, message: '複素数のパターンの + や - の前には、実数を書いてください。' };
  return isImaginary(imaginary)
    ? undefined
    : { node: imaginary, message: '複素数のパターンの + や - の後には、虚数（2j など）を書いてください。' };
}

function isImaginary(node: Node): boolean {
  return /[jJ]$/.test(node.text);
}
