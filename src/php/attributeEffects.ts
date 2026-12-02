import type { AttributeAst } from './ast';
import { builtinAttributeName, findAttribute } from './attributeRules';
import { lower } from './bytes';
import type { ArgValue, CallTarget } from './calls';
import { evaluateInClass } from './classConstants';
import type { instantiate } from './classes';
import { E_USER_DEPRECATED, emitError, warn } from './errors';
import { rt, type Runtime } from './runtime';
import type { ClassConst, Param, PhpClass, UserFunction, Value } from './values';

let instantiateAttribute: typeof instantiate;

export function setAttributeInstantiator(create: typeof instantiate): void {
  instantiateAttribute = create;
}

/** The key of the private property holding a SensitiveParameterValue's value. */
export const SENSITIVE_VALUE_KEY = '\0SensitiveParameterValue\0value';

/** Reports what `#[\Deprecated]` and `#[\NoDiscard]` on a user function ask for, before the call binds arguments. */
export function reportCallAttributes(
  target: CallTarget,
  fn: UserFunction,
  args: readonly ArgValue[],
  discardResult: boolean
): void {
  const attributes = fn.decl.attributes;
  if (!attributes) return;
  const deprecation = findAttribute(attributes, 'Deprecated');
  const noDiscard = discardResult ? findAttribute(attributes, 'NoDiscard') : undefined;
  if (!deprecation && !noDiscard) return;
  const className = target.magic
    ? target.magic.method.cls.name
    : (target.method?.cls.name ?? (fn.decl.className === undefined ? undefined : target.scope?.name));
  const kind = className === undefined ? 'function' : 'method';
  const name = `${className === undefined ? '' : `${className}::`}${calledName(target, fn, args)}()`;
  const scope = target.scope;
  if (deprecation)
    emitError(
      E_USER_DEPRECATED,
      `${kind === 'function' ? 'Function' : 'Method'} ${name} is deprecated${deprecationSuffix(deprecation, scope)}`
    );
  if (noDiscard) {
    const [message] = attributeStrings(noDiscard, ['message'], scope);
    warn(
      `The return value of ${kind} ${name} should either be used or intentionally ignored by casting it as (void)${message ? `, ${message}` : ''}`
    );
  }
}

/** The name of the function a call named, which for a call `__call` or `__callStatic` handles is its first argument. */
function calledName(target: CallTarget, fn: UserFunction, args: readonly ArgValue[]): string {
  if (target.magic) return target.magic.name;
  const handler = target.method?.lname === '__call' || target.method?.lname === '__callstatic';
  const name = args[0]?.v;
  return handler && args.length === 2 && typeof name === 'string' ? name : fn.decl.name;
}

/** Reports the deprecation of a class constant or enum case that `#[\Deprecated]` marks. */
export function reportConstantDeprecation(constant: ClassConst): void {
  const deprecation = findAttribute(constant.attributes, 'Deprecated');
  if (!deprecation) return;
  const what = constant.isCase ? 'Enum case' : 'Constant';
  emitError(
    E_USER_DEPRECATED,
    `${what} ${constant.cls.name}::${constant.name} is deprecated${deprecationSuffix(deprecation, constant.cls)}`
  );
}

/** Reports the deprecation of the traits a class uses that `#[\Deprecated]` marks. */
export function reportTraitDeprecation(trait: PhpClass, cls: PhpClass): void {
  const deprecation = findAttribute(trait.decl?.attributes, 'Deprecated');
  if (deprecation)
    emitError(
      E_USER_DEPRECATED,
      `Trait ${trait.name} used by ${cls.name} is deprecated${deprecationSuffix(deprecation, trait)}`
    );
}

const constantDeprecations = new WeakMap<Runtime, Map<string, AttributeAst>>();

/** Remembers that a global constant the program defines is deprecated. */
export function deprecateConstant(key: string, attributes: AttributeAst[] | undefined): void {
  const deprecation = findAttribute(attributes, 'Deprecated');
  if (!deprecation) return;
  const runtime = rt();
  let deprecations = constantDeprecations.get(runtime);
  if (!deprecations) {
    deprecations = new Map();
    constantDeprecations.set(runtime, deprecations);
  }
  deprecations.set(key, deprecation);
}

/** Reports the deprecation of a global constant the program defined with `#[\Deprecated]`. */
export function reportGlobalConstantDeprecation(key: string, name: string): void {
  const deprecation = constantDeprecations.get(rt())?.get(key);
  if (deprecation)
    emitError(E_USER_DEPRECATED, `Constant ${name} is deprecated${deprecationSuffix(deprecation, undefined)}`);
}

function deprecationSuffix(attribute: AttributeAst, scope: PhpClass | undefined): string {
  const [message, since] = attributeStrings(attribute, ['message', 'since'], scope);
  return `${since ? ` since ${since}` : ''}${message ? `, ${message}` : ''}`;
}

/**
 * The string properties of a builtin attribute's object, which PHP constructs, binding the arguments to the
 * constructor's parameters, before it reads them; a binding error propagates and stops the call reporting it.
 */
function attributeStrings(
  attribute: AttributeAst,
  properties: readonly string[],
  scope: PhpClass | undefined
): (string | undefined)[] {
  if (attribute.args.length === 0) return [];
  const runtime = rt();
  const cls = runtime.classes.get(lower(builtinAttributeName(attribute) ?? attribute.name)) as PhpClass;
  const temporaryStart = runtime.frame.temporaries.length;
  const object = instantiateAttribute(
    cls,
    () => attribute.args.map((arg) => ({ v: evaluateInClass(arg.value, scope), name: arg.name })),
    attribute.row,
    scope
  );
  const values = properties.map((name) => {
    const value = object.props.get(name);
    return typeof value === 'string' ? value : undefined;
  });
  runtime.discardNativeResult(object, Number.POSITIVE_INFINITY, temporaryStart);
  return values;
}

/**
 * The arguments a stack trace shows for a call, with each one a `#[\SensitiveParameter]` parameter received in a
 * SensitiveParameterValue object instead.
 */
export function hideSensitiveArguments(
  values: Value[],
  params: readonly Param[],
  wrap: (value: Value) => Value = sensitiveValue
): Value[] {
  const last = params.at(-1);
  return values.map((value, index) => {
    const param = params[index] ?? (last?.variadic ? last : undefined);
    return param?.sensitive ? wrap(value) : value;
  });
}

export function sensitiveValue(value: Value): Value {
  const object = rt().newObject(rt().classes.get('sensitiveparametervalue') as PhpClass);
  object.props.set(SENSITIVE_VALUE_KEY, value);
  return object;
}
