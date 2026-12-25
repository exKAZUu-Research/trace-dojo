import { holdsForOrder } from '../../interpreter/comparison';
import { CompileError } from '../../interpreter/diagnostics';
import { CppRuntimeError } from '../errors';
import type { Expr } from '../expr';
import type { ExpressionCompiler } from '../expressionCompiler';
import type { ClassTemplateInfo } from '../programTemplates';
import { type Eval, type Frame, holdAll } from '../runtime';
import {
  BOOL,
  ClassInfo,
  classType,
  isConstType,
  isInteger,
  LONG,
  pointerTo,
  PTRDIFF_T,
  type Type,
  typeName,
  unqualified,
  withConst,
} from '../types';
import { type CObject, NULL_PTR, Ptr, type Store } from '../values';
import type { BitReferences } from './bitReference';
import type { IteratorCategory } from './libraryClass';
import { addMethod, native, nativeConstructor } from './support';
import { typeKey } from './templates';

/** The operators that only a random-access iterator has. */
const RANDOM_ACCESS_OPERATORS = new Set(['+', '-', '+=', '-=', '[]', '<', '<=', '>', '>=']);
/** The operators that a forward iterator lacks. */
const BIDIRECTIONAL_OPERATORS = new Set(['--', 'x--']);
const MUTATING_OPERATORS = new Set(['++', '--', 'x++', 'x--', '+=', '-=']);

interface IteratorRepresentation {
  family: string;
  category?: IteratorCategory;
  typeArguments?: readonly Type[];
  constOnly?: boolean;
  bits?: BitReferences;
  underlyingSize?: 8 | 16;
}

export const POINTER_ITERATOR = { family: 'pointer' } as const;
export const WRAPPED_POINTER_ITERATOR = { family: 'wrapped-pointer' } as const;

const SDK_ITERATOR_CLASSES: Readonly<Record<string, readonly [string, string]>> = {
  'bit-vector': ['__bit_iterator', '__bit_iterator'],
  deque: ['__deque_iterator', '__deque_iterator'],
  list: ['__list_iterator', '__list_const_iterator'],
  'tree-map': ['__map_iterator', '__map_const_iterator'],
  'tree-set': ['__tree_const_iterator', '__tree_const_iterator'],
  unordered_map: ['__hash_map_iterator', '__hash_map_const_iterator'],
  unordered_set: ['__hash_const_iterator', '__hash_const_iterator'],
  'wrapped-pointer': ['__wrap_iter', '__wrap_iter'],
};

/**
 * The iterator of a container, whose value is a `Ptr` to an element of the container's store, and whose operators are
 * those of its category. A reverse iterator points one past the element it designates, as `std::reverse_iterator`
 * does.
 */
// code-gauge-allow functionCognitiveComplexity -- The operators and conversions of one class depend on the same category and constness.
export function randomAccessIterator(
  cache: Map<string, ClassInfo>,
  container: string | undefined,
  element: Type,
  isConst: boolean,
  isReverse: boolean,
  representation: IteratorRepresentation
): ClassInfo {
  const resolvedConst = isConst || isConstType(element);
  const elementType = resolvedConst ? withConst(element) : element;
  const {
    category = 'randomAccess',
    bits,
    underlyingSize = 8,
    typeArguments = [unqualified(element)],
  } = representation;
  const family = `${representation.family}<${typeArguments.map(typeKey).join(',')}>`;
  const name =
    container === undefined
      ? `std::reverse_iterator<${typeName(pointerTo(elementType))}>`
      : `${container}::${isReverse ? (resolvedConst ? 'const_reverse_iterator' : 'reverse_iterator') : resolvedConst ? 'const_iterator' : 'iterator'}`;
  const key = `${family}:${isReverse}:${typeKey(elementType)}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const cls = new ClassInfo(name, 'class');
  cls.isComplete = true;
  cache.set(key, cls);
  cls.library = {
    kind: 'iterator',
    sdkMemberClass: isReverse
      ? 'reverse_iterator'
      : SDK_ITERATOR_CLASSES[representation.family]?.[resolvedConst ? 1 : 0],
    args: [elementType],
    isReverse,
    iteratorCategory: category,
    iteratorFamily: family,
    iteratorReference: resolvedConst ? bits?.constant : bits?.mutable,
    // Apple's libc++ reverse_iterator stores two underlying iterators.
    size: isReverse ? 2 * underlyingSize : underlyingSize,
    align: 8,
    operator: (compiler, operator, operands, row) =>
      hasOperator(category, operator)
        ? iteratorOperator(
            compiler,
            cls,
            elementType,
            isReverse,
            representation.family === POINTER_ITERATOR.family,
            operator,
            withTemporaryTarget(compiler, operator, operands),
            row
          )
        : undefined,
  };
  cls.operations = {
    copyIsNoexcept: true,
    copy: (_frame, value) => value,
    assign: (_frame, _target, source) => source,
  };
  cls.constructors = [nativeConstructor(cls, [], () => NULL_PTR)];
  if (isReverse) {
    // A reverse iterator and its base are the same position, which only dereferencing and moving read differently.
    const base =
      container === undefined
        ? pointerTo(elementType)
        : classType(randomAccessIterator(cache, container, element, isConst, false, representation));
    addMethod(
      cls,
      native('base', [], base, (_args, { self }) => self, { isConst: true })
    );
  }
  if (resolvedConst && !representation.constOnly) {
    const mutable = randomAccessIterator(cache, container, unqualified(element), false, isReverse, representation);
    cls.constructors.push(nativeConstructor(cls, [classType(mutable)], ([value]) => value));
  }
  return cls;
}

function hasOperator(category: IteratorCategory, operator: string): boolean {
  if (category === 'randomAccess') return true;
  return (
    !RANDOM_ACCESS_OPERATORS.has(operator) && (category === 'bidirectional' || !BIDIRECTIONAL_OPERATORS.has(operator))
  );
}

/**
 * The operands with a prvalue that `++`, `--`, `+=`, or `-=` modifies made a temporary, as an iterator is a class
 * object whose member operators take one (`++v.begin()`).
 */
function withTemporaryTarget(compiler: ExpressionCompiler, operator: string, operands: Expr[]): Expr[] {
  const [target, ...rest] = operands;
  if (!target || target.isLvalue || !MUTATING_OPERATORS.has(operator)) return operands;
  return [compiler.materialize(target), ...rest];
}

/** The element a sequence iterator designates, checking that it is one. */
export function elementLocation(pointer: Ptr, isReverse: boolean): Ptr {
  return pointer.element(isReverse);
}

export function positionOf(container: Store, position: unknown, allowEnd = true): number {
  if (!(position instanceof Ptr) || position.store !== container) throw new CppRuntimeError('invalidIterator');
  container.checkAlive();
  const index = position.index;
  const last = allowEnd ? container.length : container.length - 1;
  if (index < 0 || index > last) throw new CppRuntimeError('invalidIterator');
  return index;
}

export function rangePositions(container: Store, first: unknown, last: unknown): [number, number] {
  const from = positionOf(container, first);
  const to = positionOf(container, last);
  if (from > to) throw new CppRuntimeError('invalidRange');
  return [from, to];
}

/** Moves an iterator by `delta` elements, within the sequence and one past its end. */
export function moveIterator(pointer: Ptr, delta: number, isReverse: boolean): Ptr {
  try {
    return pointer.offset(isReverse ? -delta : delta, true);
  } catch (error) {
    if (error instanceof CppRuntimeError && error.kind === 'pointerOutOfRange')
      throw new CppRuntimeError('invalidIterator');
    throw error;
  }
}

// code-gauge-allow functionCognitiveComplexity -- One case per iterator operator.
function iteratorOperator(
  compiler: ExpressionCompiler,
  cls: ClassInfo,
  element: Type,
  isReverse: boolean,
  wrapsRawPointer: boolean,
  operator: string,
  operands: Expr[],
  row: number
): Expr | undefined {
  const [first, second] = operands;
  const isSelf = (expr: Expr | undefined): boolean =>
    expr?.type.kind === 'class' && sameIteratorFamily(expr.type.cls, cls);
  if (!isSelf(first) && !(operator === '+' && isSelf(second))) return undefined;
  const value = (expr: Expr): Eval<Ptr> => compiler.rvalue(expr).run as Eval<Ptr>;
  const type = classType(cls);
  const proxy = cls.library?.iteratorReference;
  switch (operator) {
    case '*':
    case '->': {
      if (operands.length !== 1) return undefined;
      if (proxy && operator === '->') return compiler.error(row, `${cls.name} には -> を使えません。`);
      const run = value(first);
      return { type: proxy ?? element, isLvalue: !proxy, row, run: (frame) => elementLocation(run(frame), isReverse) };
    }
    case '++':
    case '--': {
      compiler.checkAssignable(first, row, operator);
      const location = first.run;
      const delta = operator === '++' ? 1 : -1;
      return {
        type: first.type,
        isLvalue: true,
        row,
        run: (frame) => {
          const place = location(frame) as Ptr;
          place.write(moveIterator(place.read() as Ptr, delta, isReverse));
          return place;
        },
      };
    }
    case 'x++':
    case 'x--': {
      compiler.checkAssignable(first, row, operator.slice(1));
      const location = first.run;
      const delta = operator === 'x++' ? 1 : -1;
      return {
        type,
        isLvalue: false,
        row,
        run: (frame) => {
          const place = location(frame) as Ptr;
          const old = place.read() as Ptr;
          place.write(moveIterator(old, delta, isReverse));
          return old;
        },
      };
    }
    case '+':
    case '-': {
      if (operator === '-' && isSelf(second)) {
        const a = value(first);
        const b = value(second);
        return {
          type: PTRDIFF_T,
          isLvalue: false,
          row,
          run: (frame) =>
            frame.unsequencedOperands(a, b, (first, second) => {
              const p = first as Ptr;
              const q = second as Ptr;
              if (p.store !== q.store) throw new CppRuntimeError('invalidIterator');
              return BigInt(isReverse ? q.index - p.index : p.index - q.index);
            }),
        };
      }
      const [iterator, offset] = isSelf(first) ? [first, second] : [second, first];
      if (!offset || !isInteger(compiler.rvalue(offset).type)) return undefined;
      const it = value(iterator);
      const n = compiler.convert(offset, LONG, row).run;
      const sign = operator === '-' ? -1 : 1;
      return {
        type,
        isLvalue: false,
        row,
        run: (frame) =>
          frame.unsequencedOperands(it, n, (location, distance) =>
            moveIterator(location as Ptr, sign * Number(distance), isReverse)
          ),
      };
    }
    case '+=':
    case '-=': {
      compiler.checkAssignable(first, row, operator);
      const location = first.run;
      const n = compiler.convert(second, LONG, row).run;
      const sign = operator === '-=' ? -1 : 1;
      return {
        type: first.type,
        isLvalue: true,
        row,
        run: (frame) =>
          holdAll(frame, [n, location], ([distance, receiver]) => {
            const place = receiver as Ptr;
            place.write(moveIterator(place.read() as Ptr, sign * Number(distance), isReverse));
            return place;
          }),
      };
    }
    case '[]': {
      const it = value(first);
      const n = compiler.convert(second, LONG, row).run;
      return {
        type: proxy ?? element,
        isLvalue: !proxy,
        row,
        run: (frame) =>
          holdAll(frame, [it, n], ([iterator, offset]) =>
            elementLocation(moveIterator(iterator as Ptr, Number(offset), isReverse), isReverse)
          ),
      };
    }
    case '==':
    case '!=':
    case '<':
    case '<=':
    case '>':
    case '>=': {
      if (!isSelf(second)) {
        if (isSourceReverseIterator(second.type)) return compiler.unsupported(row, REVERSE_ITERATOR_COMPARISON);
        return compiler.error(
          row,
          `演算子 ${operator} は ${typeName(first.type)} と ${typeName(second.type)} には使えません。`
        );
      }
      const a = value(first);
      const b = value(second);
      return {
        type: BOOL,
        isLvalue: false,
        row,
        run: (frame) =>
          frame.unsequencedOperands(a, b, (p, q) =>
            compareIterators(operator, p as Ptr, q as Ptr, isReverse, wrapsRawPointer)
          ),
      };
    }
    default: {
      return undefined;
    }
  }
}

/** Whether two iterator classes are the same but for `const`, which compare with each other. */
function sameIteratorFamily(a: ClassInfo, b: ClassInfo): boolean {
  const family = a.library?.iteratorFamily;
  return (
    a === b ||
    (family !== undefined && family === b.library?.iteratorFamily && a.library?.isReverse === b.library?.isReverse)
  );
}

function compareIterators(operator: string, a: Ptr, b: Ptr, isReverse: boolean, wrapsRawPointer: boolean): number {
  a.checkIterator();
  b.checkIterator();
  if (operator === '==' || operator === '!=') {
    if (!wrapsRawPointer && a.store !== b.store) throw new CppRuntimeError('invalidIterator');
    return Number(a.equals(b) === (operator === '=='));
  }
  if (a.store !== b.store) throw new CppRuntimeError('invalidIterator');
  const difference = isReverse ? b.index - a.index : a.index - b.index;
  return Number(holdsForOrder(operator, difference));
}

/**
 * Walks from one iterator to another of a class that the library's C++ source defines, with the class's `!=`, `*`, and
 * prefix `++`, giving what `use` makes of each element; undefined for any other class, a program's iterator class
 * included, which the call then reports as unsupported.
 * The iterators are the by-value parameters of the library function, so the walk advances the first one itself.
 */
export function classIteratorWalk(
  compiler: ExpressionCompiler,
  type: Type,
  row: number,
  use: (element: Expr) => Expr
): ((frame: Frame, first: unknown, last: unknown) => unknown[]) | undefined {
  if (type.kind !== 'class' || !type.cls.isLibrarySource || !compiler.isInputIteratorClass(type, row)) return;
  const bases: number[] = [];
  const [current, end] = [0, 1].map((index): Expr => ({
    type,
    isLvalue: true,
    row,
    run: (frame) => frame.pending[(bases.at(-1) as number) + index],
  }));
  let notEnd: Eval<boolean>;
  let element: Eval<unknown>;
  let advance: Eval<unknown>;
  try {
    notEnd = compiler.condition(compiler.binary('!=', current, end, row), row);
    element = use(compiler.unary('*', current, row)).run;
    advance = compiler.discardedValue(compiler.increment(current, '++', true, row));
  } catch (error) {
    if (error instanceof CompileError) return;
    throw error;
  }
  return (frame, first, last) => {
    const base = frame.pending.length;
    for (const iterator of [first, last]) frame.pending.push((iterator as CObject).parameterStorage().location(0));
    bases.push(base);
    try {
      const values: unknown[] = [];
      while (notEnd(frame)) {
        frame.runtime.spend();
        values.push(element(frame));
        advance(frame);
      }
      return values;
    } finally {
      bases.pop();
      frame.pending.length = base;
    }
  };
}

export const REVERSE_ITERATOR_COMPARISON = 'std::reverse_iterator とコンテナの reverse_iterator の比較';

export function isSourceReverseIterator(type: Type): boolean {
  const plain = unqualified(type);
  return plain.kind === 'class' && plain.cls.isLibrarySource && typeName(plain).startsWith('std::reverse_iterator<');
}

const SOURCE_ITERATOR_ADAPTORS = new Set(['reverse_iterator', 'move_iterator']);

export function adaptsNativeIterator(template: ClassTemplateInfo, args: readonly Type[]): boolean {
  const adapted = args[0] && unqualified(args[0]);
  return (
    (template.node?.row ?? 0) < 0 &&
    SOURCE_ITERATOR_ADAPTORS.has(template.name) &&
    adapted?.kind === 'class' &&
    adapted.cls.library?.kind === 'iterator'
  );
}
