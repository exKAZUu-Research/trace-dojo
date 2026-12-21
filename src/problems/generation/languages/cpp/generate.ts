import { parseCpp } from '../../../../cpp/parse';
import { fieldOf, type Syntax } from '../../../../cpp/syntax';
import { interpreter } from '../../../../interpreter/languages/cpp';
import { removeAnnotations } from '../../../../interpreter/traceAnnotations';
import { generateTurtleExercise, type TurtleExercise } from '../../generateTurtleExercise';
import { supportsRule } from '../../rules';
import type { Candidate, GenerationInput, GenerationRule, Selector } from '../../types';
import { edit, operation } from './operators';
import { references } from './references';

const movements = ['前に進む', '後に戻る', '右を向く', '左を向く'];
const fields = new Map([
  ['x', 'y'],
  ['y', 'x'],
  ['first', 'second'],
  ['second', 'first'],
]);

export function generateCppExercise(input: GenerationInput): TurtleExercise | undefined {
  if (!input.selectors.every((rule) => supportsRule('cpp', rule))) return;
  return generateTurtleExercise(input, interpreter, {
    canonicalize: (source) => removeAnnotations(source, interpreter.findTraceAnnotations(source)),
    collect: (source, rules) => collect(parseCpp(source), rules),
    acceptsRepairFailure: () => false,
  });
}

function collect(root: Syntax, rules: readonly GenerationRule[]): Candidate[] {
  const selectors = new Set(rules.filter((rule) => rule.context === undefined).map((rule) => rule.selector));
  const candidates: Candidate[] = [];
  const keys = new Map<string, Syntax[]>();
  const lookups = new Set<Syntax>();
  const sites = new Map<Selector, (node: Syntax) => Candidate[]>([
    ['array', indices],
    ['call', calls],
    ['construction', argumentsOf],
    ['member', members],
    ['modifier', templateTypes],
    ['typeArgument', templateTypes],
  ]);
  const selected = [...selectors].flatMap((selector) => sites.get(selector) ?? []);
  if (rules.some((rule) => rule.context === 'argumentList'))
    selected.push((node) => (node.type === 'call_expression' ? argumentsOf(node) : []));
  const includeReferences =
    selectors.has('variableReference') ||
    selectors.has('assignment') ||
    selectors.has('type') ||
    selectors.has('return');
  visit(root);
  for (const group of keys.values()) candidates.push(...keyEdits(group, lookups));
  return candidates;

  function visit(node: Syntax, parent?: Syntax): void {
    candidates.push(...operation(node, parent, selectors));
    if (selectors.has('literal')) recordKey(node, keys, lookups);
    for (const match of selected) candidates.push(...match(node));
    if (includeReferences) candidates.push(...references(node, selectors));
    for (const child of node.children) visit(child, node);
  }
}

function keyEdits(group: Syntax[], lookups: Set<Syntax>): Candidate[] {
  return group
    .filter((key) => lookups.has(key))
    .map((key) => edit(key, ...group.filter((other) => other.type === key.type).map((other) => other.text)));
}

function indices(node: Syntax): Candidate[] {
  const index = node.children[0];
  if (node.type !== 'subscript_argument_list' || !index || !['0', '1'].includes(index.text)) return [];
  return [edit(index, index.text === '0' ? '1' : '0')];
}

function members(node: Syntax): Candidate[] {
  if (node.type !== 'field_expression') return [];
  const name = fieldOf(node, 'field');
  if (!name) return [];
  const replacement = fields.get(name.text);
  if (replacement) return [edit(name, replacement)];
  return ['size', 'length'].includes(name.text) ? [edit(name)] : [];
}

function templateTypes(node: Syntax): Candidate[] {
  if (node.type !== 'template_argument_list' || node.children.length !== 1) return [];
  const type = node.children[0]!;
  if (type.text !== 'int' && type.text !== 'double') return [];
  return [edit(type, type.text === 'int' ? 'double' : 'int')];
}

function calls(node: Syntax): Candidate[] {
  if (node.type === 'template_function' || node.type === 'qualified_identifier') {
    const name = fieldOf(node, 'name');
    if (name && ['min', 'max'].includes(name.text)) return [edit(name, name.text === 'min' ? 'max' : 'min')];
  }
  if (node.type !== 'call_expression') return [];
  const callee = fieldOf(node, 'function');
  const method = callee && fieldOf(callee, 'field');
  if (!method || !movements.includes(method.text) || fieldOf(node, 'arguments')?.children.length !== 0) return [];
  return [edit(method, ...movements)];
}

function argumentsOf(node: Syntax): Candidate[] {
  if (node.type !== 'call_expression' && node.type !== 'declaration') return [];
  const declarator = fieldOf(node, 'declarator');
  if (fieldOf(node, 'type')?.text === 'Turtle') return [];
  const args = declarator ? fieldOf(declarator, 'value') : fieldOf(node, 'arguments');
  if (!args || !['argument_list', 'initializer_list'].includes(args.type) || args.children.length !== 2) return [];
  const [a, b] = args.children;
  if (!a || !b || !args.children.every((item) => ['identifier', 'number_literal'].includes(item.type))) return [];
  return [{ start: a.start, end: b.end, replacements: [b.text + ', ' + a.text] }];
}

function recordKey(node: Syntax, groups: Map<string, Syntax[]>, lookups: Set<Syntax>): void {
  const callee = fieldOf(node, 'function');
  const receiver = fieldOf(callee ?? node, 'argument');
  if (!receiver || receiver.type !== 'identifier') return;
  let key: Syntax | undefined;
  if (node.type === 'subscript_expression') key = fieldOf(node, 'indices')?.children[0];
  if (callee && ['at', 'erase', 'insert', 'count'].includes(fieldOf(callee, 'field')?.text ?? ''))
    key = fieldOf(node, 'arguments')?.children[0];
  if (!key || !['string_literal', 'number_literal'].includes(key.type)) return;
  if (callee && fieldOf(callee, 'field')?.text !== 'insert') lookups.add(key);
  const group = groups.get(receiver.text) ?? [];
  group.push(key);
  groups.set(receiver.text, group);
}
