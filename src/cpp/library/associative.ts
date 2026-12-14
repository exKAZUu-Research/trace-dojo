import { CompileError } from '../../interpreter/diagnostics';
import { decayedFunction, implicitConversion } from '../conversions';
import { CppRuntimeError } from '../errors';
import type { Expr } from '../expr';
import type { ExpressionCompiler } from '../expressionCompiler';
import type { Frame } from '../runtime';
import {
  alignOf,
  allowsConstantCopy,
  allowsMemberAssignment,
  BOOL,
  ClassInfo,
  classType,
  type FunctionInfo,
  intMax,
  isConstType,
  nonReference,
  referenceTo,
  sameType,
  SIZE_T,
  sizeOf,
  type Type,
  typeName,
  unqualified,
  VOID,
  withConst,
} from '../types';
import { CObject, holdValues, Ptr, type Value } from '../values';
import { MapValue, NodePositions } from './containerValues';
import {
  assignElement,
  copyFunctionObject,
  type ElementOperations,
  elementOperations,
  equalTo,
  functionObjectCall,
  functionObjectConstructorGap,
  functionObjectKeeper,
  lessOperator,
  lessThan,
  requireDefaultConstruction,
  requireElementUse,
  swapElements,
  swapFunctionObjects,
  type ValueComparison,
} from './elements';
import {
  addRangeMembers,
  associativeInitializerList,
  constructPair,
  emplacementCall,
  type EntryTable,
  insertCopy,
  type PairMemberInitializer,
  pairResult,
} from './emplacement';
import { positionOf, randomAccessIterator, rangePositions } from './iterators';
import { OrderedTree } from './orderedTree';
import type { Library } from './registry';
import { elementConstruction } from './sequences';
import { addMethod, constRef, generic, native, nativeConstructor, type NativeOptions, throwLibrary } from './support';
import { typeKey } from './templates';
import { functorClass } from './utility';

export function pairClass(library: Library, first: Type, second: Type): ClassInfo {
  const key = `pair<${typeKey(first)},${typeKey(second)}>`;
  const cached = library.instances.get(key);
  if (cached) return cached;
  const cls = new ClassInfo(`std::pair<${typeName(first)}, ${typeName(second)}>`, 'struct');
  library.instances.set(key, cls);
  cls.isComplete = true;
  cls.fields = [
    { name: 'first', type: first, index: 0, access: 'public', owner: cls, row: -1 },
    { name: 'second', type: second, index: 1, access: 'public', owner: cls, row: -1 },
  ];
  cls.memberTypes.set('first_type', first);
  cls.memberTypes.set('second_type', second);
  cls.isAssignmentDeleted = [first, second].some((member) => {
    const type = nonReference(member);
    return type.kind === 'array' || !allowsMemberAssignment(type);
  });
  let operations: [ElementOperations, ElementOperations] | undefined;
  const ops = (): [ElementOperations, ElementOperations] => {
    operations ??= [
      elementOperations(library.compiler, unqualified(first), 0),
      elementOperations(library.compiler, unqualified(second), 0),
    ];
    return operations;
  };
  const constantMembers = allowsConstantCopy(first) && allowsConstantCopy(second);
  cls.library = {
    kind: 'pair',
    allowsConstantCopy: constantMembers,
    valueInitializedMembers: [first, second],
    args: [first, second],
    layoutFromFields: true,
    operator: (compiler, operator, operands, row) => {
      const [left, right] = operands;
      const isSelf = (expr: Expr | undefined): boolean => expr?.type.kind === 'class' && expr.type.cls === cls;
      if (!['==', '!=', '<', '<=', '>', '>='].includes(operator) || !isSelf(left) || !isSelf(right)) return;
      const type = classType(cls);
      const compare = operator === '==' || operator === '!=' ? equalTo(type) : lessThan(type);
      if (!compare) return compiler.error(row, `${cls.name} の値は ${operator} で比べられません。`);
      return {
        type: BOOL,
        isLvalue: false,
        row,
        run: compiler.compareObjects(left, right, orderTest(operator, compare)),
      };
    },
  };
  const construct = (frame: Frame, initialize: [PairMemberInitializer, PairMemberInitializer]): CObject =>
    constructPair(frame, cls, initialize, (index) => ops()[index].destroy);
  cls.operations = {
    copy: (frame, source) => {
      const [a, b] = (source as CObject).values;
      return construct(frame, [(f, target) => ops()[0].copy(f, a, target), (f, target) => ops()[1].copy(f, b, target)]);
    },
    assign: (frame, target, source) => {
      const to = target as CObject;
      const from = source as CObject;
      for (const [index, member] of [first, second].entries()) {
        if (member.kind === 'reference') {
          const value = (from.values[index] as Ptr).read();
          const assignment = elementOperations(library.compiler, unqualified(member.to), 0);
          assignElement(frame, to.values[index] as Ptr, assignment, value);
        } else to.values[index] = ops()[index].assign(frame, to.values[index], from.values[index]);
      }
    },
    destroy: (frame, value) => {
      const [a, b] = (value as CObject).values;
      ops()[1].destroy?.(frame, b);
      ops()[0].destroy?.(frame, a);
    },
  };
  cls.constructors = [
    nativeConstructor(
      cls,
      [],
      (_args, { frame }) =>
        construct(frame, [(f, target) => ops()[0].make(f, target), (f, target) => ops()[1].make(f, target)]),
      {
        libraryConstant: () => (constantMembers ? true : undefined),
        uses: (row) => {
          requireDefaultConstruction(library.compiler, first, row);
          requireDefaultConstruction(library.compiler, second, row);
        },
      }
    ),
    {
      ...nativeConstructor(cls, [], () => {}),
      instantiate: (args) => {
        if (args.length !== 2) return;
        const forwarded = pairForwarding(
          library.compiler,
          cls,
          args.map((arg) => decayedFunction(library.compiler, arg)),
          ops
        );
        return nativeConstructor(cls, forwarded.params, forwarded.run, forwarded.options);
      },
      isTemplate: true,
    },
    {
      ...nativeConstructor(cls, [], () => {}),
      instantiate: (args) => {
        const [source] = args;
        if (
          args.length !== 1 ||
          source.type.kind !== 'class' ||
          source.type.cls.library?.kind !== 'pair' ||
          source.type.cls === cls
        )
          return;
        const isXvalue = (!source.isLvalue || source.isXvalue === true) && !isConstType(source.type);
        const incoming = source.type.cls.fields;
        return library.compiler.withLibraryAccess(() => {
          try {
            const initialize = incoming.map(({ type }, index) =>
              pairMemberBinding(
                library.compiler,
                cls.fields[index].type,
                type.kind === 'reference' || isXvalue ? nonReference(type) : withConst(type),
                type.kind !== 'reference' && isXvalue,
                source.row
              )
            );
            return nativeConstructor(
              cls,
              [constRef(source.type)],
              ([pair], { frame }) => {
                const object = (pair as Ptr).read() as CObject;
                const member =
                  (index: number): PairMemberInitializer =>
                  (f, target) =>
                    initialize[index].make(
                      f,
                      incoming[index].type.kind === 'reference'
                        ? (object.values[index] as Ptr)
                        : new Ptr(object, index),
                      target
                    );
                return construct(frame, [member(0), member(1)]);
              },
              pairConstructionOptions(library.compiler, cls, initialize)
            );
          } catch (error) {
            if (error instanceof CompileError) return;
            throw error;
          }
        });
      },
      isTemplate: true,
    },
  ];
  addMethod(
    cls,
    native(
      'swap',
      [referenceTo(classType(cls))],
      VOID,
      ([other], { frame, self }) => {
        const a = self as CObject;
        const b = (other as Ptr).read() as CObject;
        for (const index of [0, 1]) {
          const type = cls.fields[index].type;
          if (type.kind === 'reference') {
            swapElements(
              frame,
              a.values[index] as Ptr,
              b.values[index] as Ptr,
              elementOperations(library.compiler, type.to, 0)
            );
          } else {
            swapElements(frame, new Ptr(a, index), new Ptr(b, index), ops()[index]);
          }
        }
        return;
      },
      {
        uses: (row) => {
          requireElementUse(library.compiler, nonReference(first), row, 'swap');
          requireElementUse(library.compiler, nonReference(second), row, 'swap');
        },
      }
    )
  );
  return cls;
}

/** `std::make_pair(a, b)`, whose pair's member types are the arguments' decayed types. */
export function makePair(library: Library): FunctionInfo {
  return generic('make_pair', (written, specified) => {
    if (written.length !== 2 || (specified && specified.length > 2)) return;
    const compiler = library.compiler;
    const args = written.map((arg) => decayedFunction(compiler, arg));
    if (specified?.some((type, at) => type.kind !== 'reference' && args[at].isLvalue && !args[at].isXvalue)) return;
    const types = args.map((arg, at) => decayed(nonReference(specified?.[at] ?? arg.type)));
    if (types.some((type) => type.kind === 'void')) return;
    const cls = pairClass(library, types[0], types[1]);
    const ops = (): ElementOperations[] => types.map((type) => elementOperations(compiler, type, 0));
    const forwarded = pairForwarding(compiler, cls, args, ops, specified);
    return native('make_pair', forwarded.params, classType(cls), forwarded.run, forwarded.options);
  });
}

interface PairMemberBinding {
  make: (frame: Frame, loc: Ptr, destination?: CObject) => Value;
  isImplicit: boolean;
  isConstant: boolean;
}

interface PairForwarding {
  params: Type[];
  run: NonNullable<FunctionInfo['native']>;
  options: NativeOptions;
}

function pairForwarding(
  compiler: ExpressionCompiler,
  cls: ClassInfo,
  args: Expr[],
  ops: () => ElementOperations[],
  specified?: Type[]
): PairForwarding {
  const params: Type[] = [];
  const initialize = compiler.withLibraryAccess(() =>
    cls.fields.map(({ type }, index) => {
      const arg = args[index];
      const explicit = specified?.[index];
      // A braced list or an overloaded function's name deduces no type, so it initializes the member as
      // `pair(const T1&, const T2&)` takes it.
      const incoming = explicit ? nonReference(explicit) : arg.braced || arg.functions ? nonReference(type) : arg.type;
      if (type.kind === 'reference') {
        params.push(type);
        return { make: (_frame: Frame, loc: Ptr) => loc, isImplicit: true, isConstant: true };
      }
      const parameter = explicit?.kind === 'reference' ? explicit : constRef(decayed(incoming));
      params.push(parameter);
      const isXvalue = explicit?.kind !== 'reference' && (!arg.isLvalue || arg.isXvalue === true);
      return pairMemberBinding(
        compiler,
        type,
        incoming.kind === 'array' ? decayed(incoming) : incoming,
        isXvalue,
        arg.row,
        arg
      );
    })
  );
  const run: NonNullable<FunctionInfo['native']> = ([a, b], { frame }) =>
    constructPair(
      frame,
      cls,
      [(f, target) => initialize[0].make(f, a as Ptr, target), (f, target) => initialize[1].make(f, b as Ptr, target)],
      (index) => ops()[index].destroy
    );
  return { params, run, options: pairConstructionOptions(compiler, cls, initialize) };
}

function pairMemberBinding(
  compiler: ExpressionCompiler,
  type: Type,
  incoming: Type,
  isXvalue: boolean,
  row: number,
  arg?: Expr
): PairMemberBinding {
  const slot: Expr = {
    type: incoming,
    isLvalue: true,
    isXvalue,
    row,
    constantInitialization: true,
    literalBytes: arg?.literalBytes,
    run: (f) => f.pending.at(-1) as Ptr,
  };
  const target = type.kind === 'reference' ? type : unqualified(type);
  const implicit = implicitConversion(compiler, slot, target);
  const construct =
    type.kind === 'reference' ? compiler.convert(slot, type, row) : elementConstruction(compiler, target, [slot], row);
  return {
    make: (frame: Frame, loc: Ptr, destination?: CObject): Value => {
      frame.pending.push(loc);
      try {
        return construct.run(frame, undefined, destination) as Value;
      } finally {
        frame.pending.pop();
      }
    },
    isImplicit: implicit !== undefined,
    isConstant:
      target.kind !== 'class' || sameType(target, incoming, false) || construct.constantInitialization === true,
  };
}

function pairConstructionOptions(
  compiler: ExpressionCompiler,
  cls: ClassInfo,
  initialize: readonly PairMemberBinding[]
): NativeOptions {
  return {
    isExplicit: initialize.some((member) => !member.isImplicit),
    libraryConstant: () =>
      cls.library?.allowsConstantCopy && initialize.every((member) => member.isConstant) ? true : undefined,
    uses: (row: number) => compiler.requireLibraryObjectUse(classType(cls), 'destroy', row),
  };
}

function decayed(type: Type): Type {
  if (type.kind === 'array') return { kind: 'pointer', to: type.of };
  return unqualified(type);
}

function orderTest(operator: string, compare: ValueComparison<number | boolean>): ValueComparison<boolean> {
  if (operator === '==') return (a, b, frame) => compare(a, b, frame) === true;
  if (operator === '!=') return (a, b, frame) => compare(a, b, frame) !== true;
  const order = compare as ValueComparison<number>;
  switch (operator) {
    case '<': {
      return (a, b, frame) => order(a, b, frame) < 0;
    }
    case '<=': {
      return (a, b, frame) => order(a, b, frame) <= 0;
    }
    case '>': {
      return (a, b, frame) => order(a, b, frame) > 0;
    }
    default: {
      return (a, b, frame) => order(a, b, frame) >= 0;
    }
  }
}

/** The entries of `std::map`, `std::multimap`, `std::set`, or `std::multiset`, kept in key order. */
export class OrderedValue extends MapValue {
  constructor(entryType: Type) {
    super(entryType);
  }

  private tree = new OrderedTree();
  private readonly nodes = new NodePositions(this);
  private clearedPrefix = 0;

  get entries(): readonly Value[] {
    return this.tree.values;
  }

  get size(): bigint {
    return this.tree.size;
  }

  begin(): Ptr {
    return this.iteratorLocation(this.tree.beginIndex);
  }

  override location(index: number): Ptr {
    if (index === this.length) throw new CppRuntimeError('invalidIterator');
    const location = this.iteratorLocation(index).cellLocation(this.entryType);
    const value = this.entries[index];
    if (value instanceof CObject) value.bindContainerCell(location);
    return location;
  }

  override iteratorLocation(index: number): ReturnType<NodePositions['at']> {
    if (index < this.clearedPrefix) throw new CppRuntimeError('invalidIterator');
    return this.nodes.at(index);
  }

  splice(from: number, remove: number, ...entries: Value[]): Value[] {
    this.nodes.splice(from, remove, entries.length);
    return this.tree.splice(from, remove, entries);
  }

  erase(frame: Frame, from: number, count: number, destroy: ElementOperations['destroy']): number {
    if (count === 0) return 0;
    const nodes = Array.from({ length: count }, (_, offset) =>
      this.nodes.detach(from + offset, this.entries[from + offset])
    );
    const removed = this.splice(from, count);
    try {
      if (destroy) {
        holdValues(frame, removed, () => {
          for (const [index, value] of removed.entries()) {
            destroy(frame, value);
            const node = nodes[index];
            if (node) node.position = -1;
          }
        });
      }
    } finally {
      for (const node of nodes) if (node) node.position = -1;
    }
    return removed.length;
  }

  clear(frame: Frame, destroy: ElementOperations['destroy']): void {
    try {
      if (destroy)
        holdValues(frame, this.entries, () => {
          for (const [index, value] of this.entries.entries()) {
            destroy(frame, value);
            this.nodes.invalidate(index);
            this.clearedPrefix = index + 1;
          }
        });
    } finally {
      this.nodes.splice(0, this.length, 0);
      this.tree.clear();
      this.clearedPrefix = 0;
    }
  }

  /**
   * Takes another container's nodes and comparator, leaving it empty, as moving a container does: iterators into the
   * source follow its elements here.
   */
  takeFrom(frame: Frame, source: OrderedValue, destroy: ElementOperations['destroy']): void {
    if (this === source) return;
    this.clear(frame, destroy);
    this.swap(source);
    // The source keeps its comparator, as libc++ leaves a moved-from container usable.
    copyFunctionObject(source, this);
  }

  assignFrom(frame: Frame, source: OrderedValue, operations: ElementOperations): void {
    if (this === source) return;
    copyFunctionObject(this, source);
    frame.runtime.spend(Math.ceil((this.length + source.length) / 64));
    const mark = frame.pending.length;
    try {
      this.tree.assignFrom(
        source.tree,
        {
          copy: (value) => {
            frame.runtime.reserve(1);
            const entry = operations.copy(frame, value);
            frame.pending.push(entry);
            return entry;
          },
          assign: (target, value) => operations.assign(frame, target, value),
          destroy: (value) => operations.destroy?.(frame, value),
        },
        (order) => this.nodes.reorder(order)
      );
    } finally {
      frame.pending.length = mark;
    }
  }

  swap(other: OrderedValue): void {
    this.nodes.swap(other.nodes);
    [this.tree, other.tree] = [other.tree, this.tree];
    swapFunctionObjects(this, other);
  }

  get length(): number {
    return this.entries.length;
  }

  get(index: number): Value {
    this.checkAlive();
    if (index < this.clearedPrefix || index >= this.entries.length) throw new CppRuntimeError('invalidIterator');
    return this.entries[index];
  }

  set(index: number, value: Value): void {
    this.checkAlive();
    if (index < this.clearedPrefix || index >= this.entries.length) throw new CppRuntimeError('invalidIterator');
    this.tree.set(index, value);
  }

  children(): Iterable<Value> {
    return this.clearedPrefix === 0 ? this.entries : this.entries.slice(this.clearedPrefix);
  }
}

type KeyLess = ValueComparison<boolean>;

const keyWithoutOrder = (keyType: Type): string =>
  `${typeName(keyType)} の値は < で比べられないので、キーにできません。`;

export function comparatorLess(
  compiler: ExpressionCompiler,
  keyType: Type,
  comparator: Type | undefined,
  row: number,
  isConst = true
): KeyLess {
  // Only the default `std::less<K>` uses the key's `<`; another comparator is all the container calls.
  if (!comparator) return lessOperator(unqualified(keyType)) ?? compiler.error(row, keyWithoutOrder(keyType));
  if (comparator.kind === 'class' && comparator.cls.library?.kind === 'functor') {
    const name = comparator.cls.name.replace(/<.*$/, '');
    if (name === 'std::less' || name === 'std::greater') {
      const apply = comparator.cls.library.apply?.(unqualified(keyType), unqualified(keyType));
      if (apply) return (a, b, frame) => Boolean(apply(a, b, frame));
      if (unqualified(keyType).kind !== 'class')
        return compiler.error(row, `${typeName(comparator)} は ${typeName(keyType)} のキーに使えません。`);
    }
  }
  // A comparator class the program wrote (a function object or a lambda's closure type), with the object the container
  // keeps, or a standard one that calls a program class's own operator.
  if (comparator.kind === 'class' && (!comparator.cls.library || comparator.cls.library.kind === 'functor')) {
    const call = functionObjectCall(compiler, unqualified(keyType), comparator.cls, 2, isConst, { row });
    return (a, b, frame, container) => Number(call([a, b], frame, container)) !== 0;
  }
  return compiler.unsupported(row, `比べ方に ${typeName(comparator)} を使うこと`);
}

/** The members of an ordered associative container that compare keys, besides `erase` of a key. */
const COMPARING_MEMBERS = new Set([
  'insert',
  'emplace',
  'emplace_hint',
  'try_emplace',
  'insert_or_assign',
  'find',
  'count',
  'contains',
  'equal_range',
  'lower_bound',
  'upper_bound',
  'at',
]);

/**
 * `std::map<K, V>`, `std::multimap<K, V>`, `std::set<K>`, or `std::multiset<K>`, whose objects are `OrderedValue`s
 * with an index-based iterator.
 */
// code-gauge-allow functionNcss -- The members of the ordered associative containers, which share their storage.
export function orderedClass(
  library: Library,
  kind: 'map' | 'multimap' | 'set' | 'multiset',
  keyType: Type,
  valueType: Type | undefined,
  comparator: Type | undefined
): ClassInfo {
  const args = valueType ? [keyType, valueType] : [keyType];
  const defaultComparator = classType(functorClass(library, 'less', keyType));
  const compare = comparator ?? defaultComparator;
  const custom = sameType(compare, defaultComparator) ? undefined : compare;
  const name = `std::${kind}<${args.map((arg) => typeName(arg)).join(', ')}${custom ? `, ${typeName(custom)}` : ''}>`;
  const key = `${kind}<${[...args, compare].map(typeKey).join(',')}>`;
  return library.cachedClass(key, name, 'class', (cls) => {
    cls.isComplete = true;
    const compiler = library.compiler;
    // A container of keys without `<` and with the default comparator stops only at a member that compares them, as
    // libc++ instantiates members on use; the program may declare the key's `<` after naming the container's type.
    let order =
      custom !== undefined || lessThan(unqualified(keyType)) !== undefined
        ? comparatorLess(compiler, keyType, custom, 0)
        : undefined;
    // A comparing member instantiates `std::less<K>` at the end of the translation unit too, so its `<` may follow.
    const checkOrder = (compiler_: ExpressionCompiler, row: number): void => {
      order ??= lessOperator(unqualified(keyType));
      if (!order) compiler_.checkWhenUsed(() => (order ??= comparatorLess(compiler_, keyType, undefined, row)));
    };
    const less: KeyLess = (a, b, frame, container) => {
      if (!order) throw new CppRuntimeError('custom', keyWithoutOrder(keyType));
      return order(a, b, frame, container);
    };
    const isMap = valueType !== undefined;
    const isMulti = kind.startsWith('multi');
    const isSelf = (expr: Expr | undefined): boolean => expr?.type.kind === 'class' && expr.type.cls === cls;
    const entryType: Type = isMap ? classType(pairClass(library, withConst(keyType), valueType)) : keyType;
    const elementType: Type = isMap ? entryType : withConst(keyType);
    const representation = {
      family: isMap ? 'tree-map' : 'tree-set',
      category: 'bidirectional',
      typeArguments: args,
      constOnly: !isMap,
    } as const;
    const constIterator = randomAccessIterator(library.iterators, name, elementType, true, false, representation);
    const constReverseIterator = randomAccessIterator(library.iterators, name, elementType, true, true, representation);
    const iterator = isMap
      ? randomAccessIterator(library.iterators, name, elementType, false, false, representation)
      : constIterator;
    const reverseIterator = isMap
      ? randomAccessIterator(library.iterators, name, elementType, false, true, representation)
      : constReverseIterator;
    const types = {
      iterator: classType(iterator),
      constIterator: classType(constIterator),
      reverseIterator: classType(reverseIterator),
      constReverseIterator: classType(constReverseIterator),
    };
    cls.memberTypes.set('iterator', types.iterator);
    cls.memberTypes.set('const_iterator', types.constIterator);
    cls.memberTypes.set('reverse_iterator', types.reverseIterator);
    cls.memberTypes.set('const_reverse_iterator', types.constReverseIterator);
    cls.memberTypes.set('key_type', keyType);
    cls.memberTypes.set('value_type', entryType);
    cls.memberTypes.set('size_type', SIZE_T);
    if (valueType) cls.memberTypes.set('mapped_type', valueType);
    let entryOps: ElementOperations | undefined;
    let mappedOps: ElementOperations | undefined;
    const ops = (): ElementOperations => {
      entryOps ??= elementOperations(compiler, unqualified(entryType), 0);
      return entryOps;
    };
    const mapped = (): ElementOperations => {
      mappedOps ??= elementOperations(compiler, valueType as Type, 0);
      return mappedOps;
    };
    const keyOf = isMap ? (entry: Value): Value => (entry as CObject).values[0] : (entry: Value): Value => entry;
    const make = (): OrderedValue => new OrderedValue(entryType);
    // libc++ searches a tree of unique keys with both comparisons at each node, stopping at an equal key, and a tree of
    // equal keys with one, which a program's comparator can observe.
    const range = (frame: Frame, self: OrderedValue, key: Value): [number, number] => {
      if (isMulti) return [bound(frame, self, key, false), bound(frame, self, key, true)];
      const [at, found] = findEqual(frame, self, key);
      return [at, found ? at + 1 : at];
    };
    /** The first position whose key is not less than `key` (`upper` false) or greater than it (`upper` true). */
    const bound = (frame: Frame, self: OrderedValue, key: Value, upper: boolean): number => {
      if (!isMulti) {
        const [at, found] = findEqual(frame, self, key);
        return upper && found ? at + 1 : at;
      }
      let low = 0;
      let high = self.entries.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        frame.runtime.spend();
        const entry = keyOf(self.entries[middle]);
        if (upper ? !less(key, entry, frame, self) : less(entry, key, frame, self)) low = middle + 1;
        else high = middle;
      }
      return low;
    };
    const find = (frame: Frame, self: OrderedValue, key: Value): number => {
      if (!isMulti) {
        const [at, found] = findEqual(frame, self, key);
        return found ? at : -1;
      }
      const at = bound(frame, self, key, false);
      return at < self.entries.length && !less(key, keyOf(self.entries[at]), frame, self) ? at : -1;
    };
    /** The position of an entry with the key, or where it goes, as `__find_equal` looks for it. */
    const findEqual = (frame: Frame, self: OrderedValue, key: Value): [number, boolean] => {
      let low = 0;
      let high = self.entries.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        frame.runtime.spend();
        const entry = keyOf(self.entries[middle]);
        if (less(key, entry, frame, self)) high = middle;
        else if (less(entry, key, frame, self)) low = middle + 1;
        else return [middle, true];
      }
      return [low, false];
    };
    const insert = (frame: Frame, self: OrderedValue, entry: Value, hint?: Ptr, slot?: number): [number, boolean] => {
      const key = keyOf(entry);
      let at: number;
      if (isMulti) at = hint ? hintedPosition(frame, self, key, positionOf(self, hint)) : bound(frame, self, key, true);
      else {
        const [position, found] = slot === undefined ? findEqual(frame, self, key) : [slot, false];
        if (found) return [position, false];
        at = position;
      }
      frame.runtime.reserve(1);
      self.splice(at, 0, entry);
      return [at, true];
    };
    const hintedPosition = (frame: Frame, self: OrderedValue, key: Value, hint: number): number => {
      if (hint < self.entries.length && less(keyOf(self.entries[hint]), key, frame, self))
        return bound(frame, self, key, false);
      if (hint > 0 && less(key, keyOf(self.entries[hint - 1]), frame, self)) return bound(frame, self, key, true);
      return hint;
    };
    const table: EntryTable<OrderedValue> = {
      make,
      keyOf,
      lookup: (frame, self, key) => {
        if (isMulti) return;
        const [at, found] = findEqual(frame, self, key);
        return { at, found };
      },
      insert,
      checkHint: positionOf,
      ops,
    };
    const insertResult = pairClass(library, types.iterator, BOOL);
    const insertionResult = (frame: Frame, self: OrderedValue, at: number, inserted: boolean): Value => {
      const position = self.iteratorLocation(at);
      return isMulti ? position : pairResult(frame, insertResult, position, inserted ? 1 : 0);
    };
    cls.library = {
      kind,
      args,
      size: 24,
      align: 8,
      listElementType: unqualified(entryType),
      listInitializer: (compiler_, elements, row) => {
        if (elements.length === 0) return;
        checkOrder(compiler_, row);
        return associativeInitializerList(compiler_, cls, entryType, elements, row, table);
      },
      operator: (compiler_, operator, operands, row) => {
        const [left, right] = operands;
        if (operator === '[]' && isMap && isSelf(left) && !isMulti) {
          checkOrder(compiler_, row);
          if (isConstType(left.type))
            return compiler_.error(row, `const の ${cls.name} には [] を使えません（at を使ってください）。`);
          if (!mapped().isDefaultConstructible) return mappedNotDefaultConstructible(compiler_, valueType as Type, row);
          requireDefaultConstruction(compiler_, valueType as Type, row);
          requireElementUse(compiler_, keyType, row, 'copy');
          const keyRun = compiler_.convert(right, constRef(keyType), row).run;
          return {
            type: valueType as Type,
            isLvalue: true,
            row,
            run: compiler_.subscriptObject(left, keyRun, (frame, receiver, key) => {
              const self = receiver as OrderedValue;
              const keyValue = (key as Ptr).read();
              let [at, found] = findEqual(frame, self, keyValue);
              if (!found) {
                const keyOps = elementOperations(compiler, unqualified(keyType), row);
                [at] = insert(
                  frame,
                  self,
                  constructPair(
                    frame,
                    (entryType as Extract<Type, { kind: 'class' }>).cls,
                    [(f, target) => keyOps.copy(f, keyValue, target), (f, target) => mapped().make(f, target)],
                    (index) => (index === 0 ? keyOps.destroy : mapped().destroy)
                  ),
                  undefined,
                  at
                );
              }
              return new Ptr(self.entries[at] as CObject, 1);
            }),
          };
        }
        if (['==', '!=', '<', '<=', '>', '>='].includes(operator) && isSelf(left) && isSelf(right)) {
          const compareEntry =
            operator === '==' || operator === '!=' ? equalTo(unqualified(entryType)) : lessThan(unqualified(entryType));
          if (!compareEntry) return compiler_.error(row, `${cls.name} の値は ${operator} で比べられません。`);
          return {
            type: BOOL,
            isLvalue: false,
            row,
            run: compiler_.compareObjects(left, right, (first, second, frame) => {
              const x = (first as OrderedValue).entries;
              const y = (second as OrderedValue).entries;
              if (operator === '==' || operator === '!=') {
                const same =
                  x.length === y.length &&
                  x.every((item, index) => {
                    frame.runtime.spend();
                    return (compareEntry as ValueComparison<boolean>)(item, y[index], frame);
                  });
                return (operator === '==') === same;
              }
              const less = compareEntry as ValueComparison<number>;
              let result = 0;
              for (let index = 0; index < Math.min(x.length, y.length) && result === 0; index++) {
                frame.runtime.spend();
                result = less(x[index], y[index], frame);
              }
              if (result === 0) result = x.length - y.length;
              return orderTest(operator, () => result)(undefined, undefined, frame);
            }),
          };
        }
        return;
      },
      memberCall: (compiler_, object, member, callArgs, row) => {
        const [first, second] = callArgs;
        const isKeyErase =
          member === 'erase' &&
          callArgs.length === 1 &&
          (first.type.kind !== 'class' || first.type.cls.library?.kind !== 'iterator');
        if (COMPARING_MEMBERS.has(member) || isKeyErase) checkOrder(compiler_, row);
        const isHinted =
          member === 'emplace_hint' ||
          (member === 'insert' &&
            callArgs.length === 2 &&
            (second.braced !== undefined ||
              (second.type.kind === 'class' && second.type.cls.library?.kind === 'pair')));
        if (isHinted && !first) return compiler_.error(row, 'emplace_hint には挿入位置を書いてください。');
        const hint = isHinted ? compiler_.convert(first, types.constIterator, row).run : undefined;
        const returnsIterator = isHinted || isMulti;
        return emplacementCall(
          compiler_,
          object,
          member === 'emplace_hint' ? 'emplace' : member,
          isHinted ? callArgs.slice(1) : callArgs,
          row,
          {
            types: { keyType, entryType, valueType },
            table,
            hint,
            resultType: returnsIterator ? types.iterator : classType(insertResult),
            isTemporaryObject: !returnsIterator,
            mappedLocation: valueType && !isMulti ? (self, at) => new Ptr(self.entries[at] as CObject, 1) : undefined,
            result: isHinted ? (_frame, self, at) => self.iteratorLocation(at) : insertionResult,
          }
        );
      },
      constructingMembers:
        isMap && !isMulti
          ? ['emplace', 'emplace_hint', 'try_emplace', 'insert_or_assign']
          : ['emplace', 'emplace_hint'],
      ownedTypes: valueType ? [unqualified(keyType), valueType] : [keyType],
      inlineElementType: entryType,
      elementUseOnAssignment: 'assign-and-copy',
    };
    cls.operations = {
      copy: (frame, source) => {
        const target = make();
        const original = source as OrderedValue;
        copyFunctionObject(target, original);
        if (original.size !== 0n) target.assignFrom(frame, original, ops());
        return target;
      },
      assign: (frame, target, source) => {
        (target as OrderedValue).assignFrom(frame, source as OrderedValue, ops());
      },
      move: (source, target, frame) => {
        const to = (target as OrderedValue | undefined) ?? make();
        to.takeFrom(frame, source as OrderedValue, ops().destroy);
        return to;
      },
      destroy: (frame, value) => (value as OrderedValue).clear(frame, ops().destroy),
    };
    cls.constructors = [
      nativeConstructor(cls, [], make, {
        uses: (row) => {
          compiler.requireLibraryObjectUse(entryType, 'destroy', row);
          if (custom?.kind === 'class' && custom.cls.fields.length > 0)
            requireDefaultConstruction(compiler, custom, row);
        },
      }),
    ];
    if (custom?.kind === 'class' && !custom.cls.library) {
      const keep = functionObjectKeeper(compiler, custom);
      cls.constructors.push(
        nativeConstructor(cls, [constRef(custom)], ([comparison], { frame }) => keep(frame, make(), comparison), {
          isExplicit: true,
          uses: (row) => compiler.requireLibraryObjectUse(entryType, 'destroy', row),
        })
      );
    }
    if (custom?.kind === 'class' && !custom.cls.library)
      cls.constructors.push(functionObjectConstructorGap(compiler, cls, [custom], 2));
    addRangeMembers(compiler, cls, entryType, table);
    const method = (
      memberName: string,
      params: Type[],
      ret: Type,
      run: (self: OrderedValue, args: unknown[], frame: Frame) => unknown,
      options: NativeOptions = {}
    ): void => {
      addMethod(
        cls,
        native(
          memberName,
          params,
          ret,
          (callArgs, { self, frame }) => run(self as OrderedValue, callArgs, frame),
          options
        )
      );
    };
    method('size', [], SIZE_T, (self) => self.size, { isConst: true });
    method('max_size', [], SIZE_T, () => treeMaxSize(entryType), { isConst: true });
    method('empty', [], BOOL, (self) => (self.size === 0n ? 1 : 0), { isConst: true });
    method('clear', [], VOID, (self, _args, frame) => self.clear(frame, ops().destroy));
    for (const isConst of [false, true]) {
      const it = isConst ? types.constIterator : types.iterator;
      const rit = isConst ? types.constReverseIterator : types.reverseIterator;
      method('begin', [], it, (self) => self.begin(), { isConst });
      method('end', [], it, (self) => self.iteratorLocation(self.entries.length), { isConst });
      const rangeResult = pairClass(library, it, it);
      method(
        'equal_range',
        [constRef(keyType)],
        classType(rangeResult),
        (self, [key], frame) => {
          const [from, to] = range(frame, self, keyArg(key));
          return pairResult(frame, rangeResult, self.iteratorLocation(from), self.iteratorLocation(to));
        },
        { isConst }
      );
      method('rbegin', [], rit, (self) => self.iteratorLocation(self.entries.length), { isConst });
      method('rend', [], rit, (self) => self.begin(), { isConst });
      method(
        'find',
        [constRef(keyType)],
        it,
        (self, [k], frame) => {
          const at = find(frame, self, keyArg(k));
          return self.iteratorLocation(at < 0 ? self.entries.length : at);
        },
        { isConst }
      );
      method(
        'lower_bound',
        [constRef(keyType)],
        it,
        (self, [k], frame) => self.iteratorLocation(bound(frame, self, keyArg(k), false)),
        {
          isConst,
        }
      );
      method(
        'upper_bound',
        [constRef(keyType)],
        it,
        (self, [k], frame) => self.iteratorLocation(bound(frame, self, keyArg(k), true)),
        {
          isConst,
        }
      );
      if (isMap && !isMulti) {
        method(
          'at',
          [constRef(keyType)],
          referenceTo(isConst ? withConst(valueType as Type) : (valueType as Type)),
          (self, [k], frame) => {
            const at = find(frame, self, keyArg(k));
            if (at < 0) return throwLibrary(frame, library.exception('out_of_range'), 'map::at:  key not found');
            return new Ptr(self.entries[at] as CObject, 1);
          },
          { isConst }
        );
      }
    }
    method('cbegin', [], types.constIterator, (self) => self.begin(), { isConst: true });
    method('cend', [], types.constIterator, (self) => self.iteratorLocation(self.entries.length), { isConst: true });
    method(
      'count',
      [constRef(keyType)],
      SIZE_T,
      (self, [k], frame) => {
        const [from, to] = range(frame, self, keyArg(k));
        return BigInt(to - from);
      },
      { isConst: true }
    );
    method('contains', [constRef(keyType)], BOOL, (self, [k], frame) => (find(frame, self, keyArg(k)) >= 0 ? 1 : 0), {
      isConst: true,
    });
    const copyEntry = { uses: (row: number) => requireElementUse(compiler, entryType, row, 'copy') };
    method(
      'insert',
      [constRef(unqualified(entryType))],
      isMulti ? types.iterator : classType(insertResult),
      (self, [entry], frame) => insertionResult(frame, self, ...insertCopy(table, frame, self, (entry as Ptr).read())),
      copyEntry
    );
    method(
      'insert',
      [types.constIterator, constRef(unqualified(entryType))],
      types.iterator,
      (self, [hint, entry], frame) =>
        self.iteratorLocation(insertCopy(table, frame, self, (entry as Ptr).read(), hint as Ptr)[0]),
      copyEntry
    );
    method('erase', [constRef(keyType)], SIZE_T, (self, [k], frame) => {
      const [from, to] = range(frame, self, keyArg(k));
      return BigInt(self.erase(frame, from, to - from, ops().destroy));
    });
    method('erase', [types.constIterator], types.iterator, (self, [at], frame) => {
      const index = positionOf(self, at, false);
      self.erase(frame, index, 1, ops().destroy);
      return self.iteratorLocation(index);
    });
    method('erase', [types.constIterator, types.constIterator], types.iterator, (self, [first, last], frame) => {
      const [from, to] = rangePositions(self, first, last);
      self.erase(frame, from, to - from, ops().destroy);
      return self.iteratorLocation(from);
    });
    method('swap', [referenceTo(classType(cls))], VOID, (self, [other]) => {
      const target = (other as Ptr).read() as OrderedValue;
      self.swap(target);
    });
  });
}

const keyArg = (arg: unknown): Value => (arg as Ptr).read();

function treeMaxSize(entry: Type): bigint {
  const alignment = alignOf(entry);
  // libc++ uses the tail padding after the three pointers and color flag in its arm64 tree node base.
  const offset = Math.ceil(25 / alignment) * alignment;
  const nodeAlignment = Math.max(8, alignment);
  const nodeSize = Math.ceil((offset + sizeOf(entry)) / nodeAlignment) * nodeAlignment;
  return intMax(SIZE_T.name) / BigInt(nodeSize);
}

export function mappedNotDefaultConstructible(compiler: ExpressionCompiler, mapped: Type, row: number): never {
  return compiler.error(
    row,
    `${typeName(mapped)} のオブジェクトは引数なしでは作れないので、[] は使えません（at や insert を使ってください）。`
  );
}
