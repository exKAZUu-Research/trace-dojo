import { fieldOf, type Syntax } from '../../../../cpp/syntax';
import type { Candidate, Selector } from '../../types';
import { edit } from './operators';

export function references(node: Syntax, selectors: Set<Selector>): Candidate[] {
  if (
    (selectors.has('assignment') || selectors.has('type')) &&
    ['parameter_declaration', 'declaration'].includes(node.type)
  )
    return copiedType(node);
  if (node.type !== 'function_definition') return [];
  const result: Candidate[] = [];
  const names = new Map<string, string>();
  const signature = fieldOf(node, 'declarator');
  if (signature) for (const parameter of fieldOf(signature, 'parameters')?.children ?? []) declare(parameter, names);
  for (const line of fieldOf(node, 'body')?.children ?? []) {
    if (selectors.has('return') && line.type === 'return_statement' && line.children[0]) {
      result.push(...otherNames(line.children[0], names));
    }
    if (selectors.has('variableReference')) result.push(...alternatives(line, names));
    if (line.type === 'declaration') declare(line, names);
  }
  return result;
}

function copiedType(node: Syntax): Candidate[] {
  const type = fieldOf(node, 'type');
  const declaration = fieldOf(node, 'declarator');
  if (!type || !declaration || type.type !== 'type_identifier' || type.text === 'Turtle') return [];
  if (node.type === 'declaration' && fieldOf(declaration, 'value')?.type !== 'identifier') return [];
  const declarator = fieldOf(declaration, 'declarator') ?? declaration;
  const reference = declarator.type === 'reference_declarator';
  return [
    {
      start: type.start,
      end: reference ? declarator.start + 1 : type.end,
      replacements: [type.text + (reference ? '' : '&')],
    },
  ];
}

function declare(node: Syntax, names: Map<string, string>): void {
  const type = fieldOf(node, 'type');
  const declaration = fieldOf(node, 'declarator');
  if (!type || !declaration || type.text === 'Turtle') return;
  const declarator = fieldOf(declaration, 'declarator') ?? declaration;
  if (declarator.type === 'identifier') names.set(declarator.text, type.text);
}

function alternatives(node: Syntax, names: Map<string, string>): Candidate[] {
  const result: Candidate[] = [];
  const value = fieldOf(node, 'value');
  if (node.type === 'init_declarator' && value?.type === 'identifier') {
    const reference = fieldOf(node, 'declarator')?.type === 'reference_declarator';
    result.push(...otherNames(value, names, reference));
  }
  const address = node.type === 'pointer_expression' && fieldOf(node, 'operator')?.text === '&';
  const receiver = node.type === 'field_expression' && node.field === 'function';
  const target = fieldOf(node, 'argument');
  if (target && (address || receiver)) result.push(...otherNames(target, names));
  if (node.type === 'binary_expression' && fieldOf(node, 'operator')?.text === '+') {
    const strings = node.children.filter((child) => names.get(child.text) === 'std::string');
    result.push(...strings.flatMap((child) => otherNames(child, names)));
  }
  return [...result, ...node.children.flatMap((child) => alternatives(child, names))];
}

function otherNames(target: Syntax, names: Map<string, string>, allowDerived = false): Candidate[] {
  const type = names.get(target.text);
  if (!type) return [];
  const options = [...names]
    .filter(([name, kind]) => name !== target.text && (allowDerived || type === kind))
    .map(([name]) => name);
  return options.length > 0 ? [edit(target, ...options)] : [];
}
