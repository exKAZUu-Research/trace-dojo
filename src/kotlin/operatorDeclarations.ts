import type { FunctionDecl } from './ast';
import type { Core } from './compilerBase';
import type { FunctionSymbol } from './symbols';
import { isSameType, isSubtype } from './typeRelations';
import { isNonNullClass } from './types';

const NO_ARGUMENTS = new Set(['unaryPlus', 'unaryMinus', 'not', 'inc', 'dec', 'iterator', 'hasNext', 'next']);
const ONE_ARGUMENT = new Set([
  'plus',
  'minus',
  'times',
  'div',
  'rem',
  'rangeTo',
  'rangeUntil',
  'contains',
  'compareTo',
  'equals',
  'plusAssign',
  'minusAssign',
  'timesAssign',
  'divAssign',
  'remAssign',
]);
const DELEGATE_OPERATORS = new Set(['getValue', 'setValue', 'provideDelegate']);

// code-gauge-allow functionCognitiveComplexity -- Each operator family has its own signature constraints.
export function operatorParameterError(decl: FunctionDecl, isMember: boolean): string | undefined {
  const { name, params } = decl;
  if (!isMember && !decl.receiver) return 'operator は、メンバー関数か拡張関数にだけ付けられます。';
  if (name === 'invoke') return undefined;
  if (name === 'get') return params.length > 0 ? undefined : 'operator get には引数を1つ以上書いてください。';
  if (name === 'set') {
    if (params.length < 2) return 'operator set には引数を2つ以上書いてください。';
    const value = params.at(-1);
    return value?.defaultValue || value?.modifiers.keywords.has('vararg')
      ? 'operator set の最後の引数には、デフォルト値や vararg を付けられません。'
      : undefined;
  }
  const count = operatorParameterCount(name);
  if (count === undefined) return `${name} には operator 修飾子を付けられません。`;
  if (params.length !== count) return `operator ${name} の引数は ${count} 個にしてください。`;
  if (params.some((param) => param.defaultValue !== undefined || param.modifiers.keywords.has('vararg')))
    return `operator ${name} の引数には、デフォルト値や vararg を付けられません。`;
  return undefined;
}

function operatorParameterCount(name: string): number | undefined {
  if (NO_ARGUMENTS.has(name) || /^component[0-9]+$/.test(name)) return 0;
  if (ONE_ARGUMENT.has(name)) return 1;
  if (DELEGATE_OPERATORS.has(name)) return name === 'setValue' ? 3 : 2;
  return undefined;
}

export function operatorResultError(symbol: FunctionSymbol, core: Core): string | undefined {
  const { name, returnType, owner, extensionReceiver, params } = symbol;
  if (!returnType) return undefined;
  const required = operatorResultClass(name, core);
  if (required && !isNonNullClass(returnType, required))
    return `operator ${name} の戻り値の型は ${required.name} にしてください。`;
  if (name === 'inc' || name === 'dec') {
    const receiver = extensionReceiver ?? owner?.selfType;
    if (receiver && !isSubtype(returnType, receiver))
      return `operator ${name} の戻り値は、レシーバーの型に代入できる型にしてください。`;
  }
  if (
    name === 'equals' &&
    (!owner || extensionReceiver || !isSameType(params[0].type, { ...core.any.type, nullable: true }))
  )
    return 'operator equals は Any の equals(Any?) をオーバーライドしてください。';
  if (DELEGATE_OPERATORS.has(name)) {
    const property = { ...core.kProperty.type, args: [{ variance: 'star' as const }] };
    if (!isSubtype(property, params[1].type))
      return `operator ${name} の2番目の引数には KProperty<*> を渡せる型を書いてください。`;
  }
  return undefined;
}

function operatorResultClass(name: string, core: Core): Core['any'] | undefined {
  if (name === 'contains' || name === 'hasNext' || name === 'equals') return core.boolean;
  if (name === 'compareTo') return core.primitiveClasses.Int;
  if (name.endsWith('Assign')) return core.unit;
  return undefined;
}
