import type { Node as TreeNode } from '@willbooster/web-tree-sitter';

import { isAmbient } from '../namespaceInstantiation';
import type { Checker } from './checker';
import { memberName } from './declarations';
import { hasToken, isConstructorName, named } from './syntax';
import { errorType, permissiveAnyType } from './types';

const invalidTypeMemberModifiers = new Set(['override_modifier', 'accessibility_modifier', 'static']);

export function checkClassMemberModifiers(c: Checker, member: TreeNode, isAbstractClass: boolean): void {
  const name = member.childForFieldName('name');
  if (name) checkModifierSequence(c, member, name);
  if (hasToken(member, 'abstract') && !isAbstractClass)
    c.error(name ?? member, '抽象メンバーは抽象クラスの中でのみ宣言できます。');
  if (hasToken(member, 'accessor') && hasToken(member, '?'))
    c.error(name ?? member, "'accessor' プロパティはオプションとして宣言できません。");
  if (isConstructorDeclaration(member) && hasToken(member, 'static'))
    c.error(member, "'static' 修飾子はコンストラクタの宣言には付けられません。");
}

const modifierKinds = new Set([
  'accessibility_modifier',
  'abstract',
  'accessor',
  'async',
  'declare',
  'override_modifier',
  'readonly',
  'static',
]);

const laterModifiers: Record<string, string[]> = {
  accessibility_modifier: ['override_modifier', 'static', 'accessor', 'readonly', 'async', 'abstract'],
  static: ['readonly', 'async', 'accessor', 'override_modifier'],
  override_modifier: ['readonly', 'accessor', 'async'],
  abstract: ['override_modifier', 'accessor'],
};

const incompatibleModifiers = {
  abstract: ['static', 'async', 'private'],
  accessor: ['declare', 'readonly'],
  override: ['declare'],
};

function checkModifierSequence(c: Checker, member: TreeNode, name: TreeNode): void {
  const seen = new Map<string, string>();
  for (const token of member.children) {
    if (token.id === name.id) break;
    if (!modifierKinds.has(token.type)) continue;
    if (seen.has(token.type)) c.error(token, `修飾子 '${token.text}' が重複しています。`);
    const misplaced = laterModifiers[token.type]?.find((kind) => seen.has(kind));
    if (misplaced) c.error(token, `'${token.text}' 修飾子は '${seen.get(misplaced)}' 修飾子より前に書いてください。`);
    seen.set(token.type, token.text);
    if (!allowsModifier(member, name, token.type)) c.error(token, `'${token.text}' 修飾子はここでは使用できません。`);
  }
  if (seen.has('abstract') && member.type === 'method_definition')
    c.error(name, `メソッド '${name.text}' は abstract に指定されているため、実装を含めることができません。`);
  checkModifierConflicts(c, name, new Set(seen.values()));
}

function checkModifierConflicts(c: Checker, name: TreeNode, modifiers: Set<string>): void {
  for (const [first, incompatible] of Object.entries(incompatibleModifiers)) {
    if (!modifiers.has(first)) continue;
    for (const second of incompatible) {
      if (modifiers.has(second)) c.error(name, `'${first}' 修飾子と '${second}' 修飾子は同時に使用できません。`);
    }
  }
}

const invalidPrivateModifiers = new Set(['accessibility_modifier', 'abstract', 'declare', 'override_modifier']);

function allowsModifier(member: TreeNode, name: TreeNode, modifier: string): boolean {
  if (member.type === 'index_signature') return modifier === 'static' || modifier === 'readonly';
  if (name.type === 'private_property_identifier' && invalidPrivateModifiers.has(modifier)) return false;
  if (isConstructorDeclaration(member))
    return modifier === 'accessibility_modifier' || modifier === 'override_modifier' || modifier === 'static';
  if (member.type === 'field_definition') return modifier !== 'async';
  if (modifier === 'async')
    return isMethod(member) && !isAmbient(member) && !hasToken(member, 'get') && !hasToken(member, 'set');
  return modifier !== 'accessor' && modifier !== 'declare';
}

/** Reports class-only member modifiers (`override`, accessibility, `static`) written on interface or object-type members. */
export function checkTypeMemberModifiers(c: Checker, root: TreeNode): void {
  for (const body of root.descendantsOfType(['interface_body', 'object_type'])) {
    c.budget.spend();
    for (const member of named(body)) reportInvalidTypeMemberModifiers(c, member);
  }
}

function reportInvalidTypeMemberModifiers(c: Checker, member: TreeNode): void {
  const nameId = member.childForFieldName('name')?.id;
  for (const child of member.children) {
    if (child && child.id !== nameId && invalidTypeMemberModifiers.has(child.type)) {
      c.error(child, `'${child.text}' 修飾子は型メンバーでは使用できません。`);
    }
  }
}

/** A member marked `override`, including a parameter property, must override a member of the base class. */
export function checkOverrideModifiers(c: Checker, node: TreeNode, members: TreeNode[]): void {
  const ctor = c.classes.constructorNode(node);
  const parameters = named(ctor?.childForFieldName('parameters') ?? ctor ?? node).filter(
    (parameter) => ctor !== undefined && parameter.type !== 'comment'
  );
  const hasBase = c.classes.extendsClause(node) !== undefined && !c.classes.extendsNull(node);
  const className = node.childForFieldName('name')?.text ?? '(Anonymous class)';
  for (const member of [...members, ...parameters]) {
    checkOverrideMember(c, node, member, hasBase, className);
  }
}

function checkOverrideMember(c: Checker, node: TreeNode, member: TreeNode, hasBase: boolean, className: string): void {
  const modifier = named(member).find((child) => child.type === 'override_modifier');
  if (!modifier) return;
  if (isConstructorDeclaration(member)) {
    c.error(modifier, "'override' 修飾子は、コンストラクターの宣言には付けられません。");
    return;
  }
  if (!hasBase) {
    c.error(
      member,
      `このメンバーには 'override' 修飾子を付けられません。クラス '${className}' は、ほかのクラスを継承していません。`
    );
    return;
  }
  const name = memberName(c, member);
  const nameNode = member.childForFieldName('name') ?? member.childForFieldName('pattern');
  if (name === undefined && nameNode?.type === 'computed_property_name') {
    c.error(member, "名前が動的であるため、このメンバーに 'override' 修飾子を指定することはできません。");
    return;
  }
  const base = hasToken(member, 'static') ? c.classes.baseStaticType(node) : c.classes.baseInstanceType(node);
  if (name === undefined || !base || base === errorType || base === permissiveAnyType || c.propertyOf(base, name))
    return;
  c.error(
    member,
    `このメンバーには 'override' 修飾子を付けられません。基底クラス '${c.print(c.classes.baseInstanceType(node) ?? base)}' で宣言されていません。`
  );
}

function isConstructorDeclaration(member: TreeNode): boolean {
  return isMethod(member) && isConstructorName(member.childForFieldName('name'));
}

function isMethod(member: TreeNode): boolean {
  return member.type === 'method_definition' || member.type === 'method_signature';
}
