import type { Expression, Position } from './ast';
import type { BoundExpression } from './bound';
import type { ArgumentInfo } from './callBinder';
import type { BindContext } from './convertBinder';
import { isNonValue, type MemberBinder, type NonValue } from './memberBinder';
import { arrayType, type MethodSymbol, type NamedType, type PropertySymbol, type Type } from './types';

/**
 * A member that the runtime binder binds on a DynamicObject lacking it: the object's internal indexer, which reads or
 * assigns the member by name through its TryGetMember and TrySetMember.
 */
export function dynamicObjectMember(
  binder: MemberBinder,
  receiver: BoundExpression,
  name: string,
  position: Position,
  isCallee: boolean
): BoundExpression | undefined {
  const owner = dynamicObjectOwner(receiver.type);
  if (!owner || isCallee) return undefined;
  const property = owner.symbol.properties.find(
    (candidate) => candidate.isIndexer && candidate.access === 'internal'
  ) as PropertySymbol;
  return {
    kind: 'property',
    receiver,
    property,
    args: [
      binder.constant(name, binder.stringType, position.row),
      binder.constant(true, binder.boolType, position.row),
    ],
    owner,
    type: property.type,
    row: position.row,
  };
}

/** `d.M(args)` of a DynamicObject whose type lacks `M`, which its TryInvokeMember binds as the call runs. */
export function dynamicObjectCall(
  binder: MemberBinder,
  node: Extract<Expression, { kind: 'invocation' }>,
  context: BindContext
): BoundExpression | undefined {
  if (node.target.kind !== 'memberAccess' || node.target.target.kind !== 'name') return undefined;
  const receiver = binder.bindExpression(node.target.target, context);
  if (isNonValue(receiver)) return undefined;
  const owner = dynamicObjectOwner(receiver.type);
  if (!owner) return undefined;
  const { name } = node.target;
  if (binder.lookupMember(receiver.type, name, context.fn.typeContext, 0, true).found) return undefined;
  const method = owner.symbol.methods.find(
    (candidate) => candidate.name === 'InvokeMember' && candidate.access === 'internal'
  ) as MethodSymbol;
  const nameArg: ArgumentInfo = {
    expression: binder.constant(name, binder.stringType, node.row),
    name: undefined,
    refKind: undefined,
    row: node.row,
    target: undefined,
  };
  const group: Extract<NonValue, { kind: 'methodGroup' }> = {
    kind: 'methodGroup',
    name: method.name,
    candidates: [{ method, owner }],
    receiver,
    isSimpleName: false,
    typeArgs: undefined,
    extensions: [],
    isBaseAccess: false,
    row: node.row,
  };
  // The arguments go as one object[] that the call builds, so that neither an array nor a null argument is taken for
  // the params array itself.
  const args = binder.bindArguments(node.args, context);
  // TryInvokeMember's array would have to be copied back into the variables, which this grader does not do.
  const byReference = args.find((arg) => arg.refKind === 'ref' || arg.refKind === 'out');
  if (byReference) binder.unsupported(byReference.row, 'DynamicObject の動的なメソッドへの ref と out の引数');
  const elements = args.map((arg) => binder.convert(arg.expression, binder.objectType, arg.row));
  const array = arrayType(binder.objectType);
  const argsArg: ArgumentInfo = {
    expression: {
      kind: 'newArray',
      arrayType: array,
      sizes: [binder.constant(elements.length, binder.intType, node.row)],
      elements,
      type: array,
      row: node.row,
    },
    name: undefined,
    refKind: undefined,
    row: node.row,
    target: undefined,
  };
  return binder.invokeMethodGroup(group, [nameArg, argsArg], node, context);
}

/** DynamicObject, when a class derives from it, which binds the members the class lacks at run time. */
function dynamicObjectOwner(type: Type): NamedType | undefined {
  for (let current = type.kind === 'named' ? type : undefined; current; current = current.symbol.baseType)
    if (current.symbol.fullName === 'System.Dynamic.DynamicObject') return current;
  return undefined;
}
