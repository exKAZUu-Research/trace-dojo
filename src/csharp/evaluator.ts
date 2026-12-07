import { checkElementStore } from './arrayStore';
import {
  type BoundArguments,
  type BoundBlock,
  type BoundExpression,
  type BoundInitializerEntry,
  type BoundLValue,
  isBaseReceiver,
  type LambdaInfo,
} from './bound';
import type { CompiledProgram } from './compiler';
import { combineDelegates, delegatesEqual, removeDelegate } from './delegates';
import { NULL_REFERENCE, type Place, Reference } from './evaluatorBase';
import type { IteratorState } from './iterators';
import { formatValue } from './library/formatting';
import { typeObjectOf } from './library/nativesCore';
import { newSpan } from './library/nativesSpan';
import { liftedNullResult } from './liftedOperators';
// code-gauge-allow-file fileNcss -- The evaluator module keeps one stage of the C# interpreter together.
import { MeteredText } from './meteredText';
import { type NativeCall, type NativeMethod, runNative } from './natives';
import {
  arithmetic,
  booleanOperation,
  compareNumeric,
  convertNumeric,
  type NumericValue,
  PendingException,
  stepNumeric,
  unaryNumeric,
} from './numeric';
import { environmentOf, exceptionMessage, recordMember, stringOf, toStringValue } from './objects';
import { deconstructionOperands } from './operands';
import { isPointerExpression, PointerEvaluator } from './pointerEvaluator';
import { readAt, writeAt } from './pointers';
import { CsThrow, Frame, type Runtime, type Slot, StackOverflow } from './runtime';
import { newTypedReference, refValuePlace, typedReferenceTarget } from './typedReferences';
import {
  type ArrayType,
  baseTypeOf,
  declaringType,
  isDynamicType,
  isValueType,
  type LocalSymbol,
  type MethodSymbol,
  type NamedType,
  namedType,
  NULL_TYPE,
  nullableUnderlying,
  specialOf,
  type SpecialType,
  substitute,
  substitutionOf,
  type Type,
  type TypeParameterSymbol,
} from './types';
import {
  Cell,
  copyValue,
  CsArray,
  CsBox,
  CsDelegate,
  CsObject,
  type CsString,
  CsStruct,
  type DelegateEntry,
  freshString,
  plainString,
  stringText,
  UNASSIGNED,
  type Value,
  type VariableReference,
} from './values';
import { isVariable } from './variables';

type BinaryExpression = Extract<BoundExpression, { kind: 'binary' }>;
/** The expressions of references, typed references, and UTF-8 literals, which `evaluateAccess` reads. */
const REFERENCE_KINDS: ReadonlySet<BoundExpression['kind']> = new Set([
  'refAssign',
  'refFieldAssign',
  'refConditional',
  'makeRef',
  'refType',
  'refValue',
  'utf8',
]);

type AccessExpression = Extract<
  BoundExpression,
  {
    kind:
      | 'constant'
      | 'local'
      | 'refAssign'
      | 'refFieldAssign'
      | 'refConditional'
      | 'this'
      | 'field'
      | 'staticField'
      | 'element'
      | 'property'
      | 'implicitIndex'
      | 'typeOf'
      | 'compoundOperand'
      | 'conditionalAccess'
      | 'makeRef'
      | 'refType'
      | 'refValue'
      | 'utf8';
  }
>;
type InvocationExpression = Extract<
  BoundExpression,
  { kind: 'call' | 'invokeDelegate' | 'new' | 'newArray' | 'newDelegate' | 'lambda' | 'tuple' | 'with' | 'default' }
>;
type OperationExpression = Extract<
  BoundExpression,
  {
    kind:
      | 'unary'
      | 'binary'
      | 'logical'
      | 'userLogical'
      | 'coalesce'
      | 'conditional'
      | 'convert'
      | 'is'
      | 'as'
      | 'switch'
      | 'concat'
      | 'interpolated'
      | 'throw'
      | 'sequence';
  }
>;
type AssignmentExpression = Extract<
  BoundExpression,
  { kind: 'assign' | 'compoundAssign' | 'increment' | 'deconstructAssign' | 'eventAccessor' }
>;

/** Runs the bound tree of a compiled program. */
export class Evaluator extends PointerEvaluator {
  constructor(runtime: Runtime, program: CompiledProgram) {
    super(runtime, program);
    runtime.evaluator = this;
  }

  // code-gauge-allow functionParameterCount -- The values that the operation needs, which share no object.
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  invoke(
    caller: Frame,
    method: MethodSymbol,
    receiver: Value,
    args: (Value | VariableReference)[],
    callRow: number | undefined,
    typeEnvironment: Map<TypeParameterSymbol, Type>,
    captured?: Map<LocalSymbol, Cell>,
    isDiscarded = false
  ): Value {
    // A delegate's Invoke has no body: a delegate made from `d.Invoke` calls d's invocation list.
    if (method.kind === 'delegateInvoke') return this.invokeDelegate(caller, receiver, args, callRow);
    // A struct's method called through its box, as a virtual call on an object does, runs on the boxed value.
    const self = receiver instanceof CsBox && method.owner.isValueType ? receiver.value : receiver;
    if (method.native) return this.invokeNative(caller, method, self, args, callRow, typeEnvironment, isDiscarded);
    const body = method.body;
    const backingField = method.property?.backingField ?? method.property?.keywordField;
    if (!body && backingField) {
      // An auto-property's accessors, and `get;` or `set;` beside an accessor using `field`, use its backing field.
      const fields = backingField.isStatic
        ? this.runtime.staticsOf(this.ownerFromEnvironment(method, typeEnvironment) as NamedType)
        : this.fieldsOf(self);
      if (method.kind === 'getter') return fields[backingField.slot];
      const value = args.at(-1) as Value;
      this.runtime.chargeStore(fields[backingField.slot], value);
      fields[backingField.slot] = value;
      return undefined;
    }
    if (!body) {
      if (method.isAbstract)
        throw new PendingException('System.EntryPointNotFoundException', `Entry point was not found.`);
      return undefined;
    }
    if (method.isAsync || method.iterator) {
      // The state machine of a struct's method keeps a copy of `this` from the call, which each enumeration copies.
      const thisAtCall = self instanceof CsStruct ? self.clone() : self;
      const stateMachineThis = (): Value => (thisAtCall instanceof CsStruct ? thisAtCall.clone() : thisAtCall);
      const frame = this.frameFor(method, stateMachineThis(), args, typeEnvironment, callRow, captured);
      if (!method.iterator) return this.startAsync(method, frame);
      // An async iterator's state machine is one an iterator's, whose MoveNextAsync also awaits.
      return this.startIterator(
        method.iterator,
        () => this.frameFor(method, stateMachineThis(), args, typeEnvironment, callRow, captured),
        frame
      );
    }
    const frame = this.frameFor(method, self, args, typeEnvironment, callRow, captured);
    // An instance constructor, a base class's called from a derived one's included, first runs its class's static
    // constructor, as .NET does before the class's first instance.
    if (method.kind === 'constructor' && !method.isStatic && method.owner.staticConstructor) {
      const owner = this.ownerFromEnvironment(method, typeEnvironment);
      if (owner) this.runtime.ensureInitialized(owner);
    }
    this.runtime.pushFrame(frame);
    try {
      if (method.kind === 'constructor') this.runConstructorPrologue(frame, method);
      const completion = this.executeBlock(body, frame, true);
      return completion !== undefined && typeof completion === 'object' && 'value' in completion
        ? completion.value
        : undefined;
    } finally {
      this.runtime.popFrame();
    }
  }

  /** The frame of a call of a method with a body, its parameters holding the arguments. */
  private frameFor(
    method: MethodSymbol,
    self: Value,
    args: (Value | VariableReference)[],
    typeEnvironment: Map<TypeParameterSymbol, Type>,
    callRow: number | undefined,
    captured: Map<LocalSymbol, Cell> | undefined
  ): Frame {
    const frame = new Frame(this.runtime, method, self, typeEnvironment, callRow, method.locals.length);
    if (captured) frame.captured = captured;
    for (const [index, local] of method.locals.entries()) {
      if (!local.isParameter || local.owner !== method) continue;
      // A value parameter receives a copy also when the library calls back with a struct it stores.
      const arg = args[index] instanceof CsStruct ? copyValue(args[index]) : args[index];
      frame.slots[local.slot] = local.isCaptured ? new Cell(arg as Value) : arg;
    }
    return frame;
  }

  /**
   * The object a call of an iterator method returns without running its body: an enumerable, whose each
   * `GetEnumerator` but the first starts a fresh run with the call's arguments, or an enumerator.
   */
  private startIterator(
    iterator: NonNullable<MethodSymbol['iterator']>,
    makeFrame: () => Frame,
    frame: Frame
  ): CsObject {
    const elementType = frame.resolve(iterator.elementType);
    const kind = frame.method?.isAsync ? 'Async' : '';
    const className = `System.Linq.Internal.Yield${kind}${iterator.isEnumerable ? 'Iterator' : 'Enumerator'}`;
    const type = namedType(this.runtime.library.typeNamed(className, 1), [elementType]);
    const create = (runFrame: Frame): IteratorState => ({
      method: runFrame.method as MethodSymbol,
      frame: runFrame,
      elementType,
      steps: undefined,
      status: 'before',
      current: this.defaultOf(elementType),
      restart: iterator.isEnumerable ? () => create(makeFrame()) : undefined,
      isTaken: !iterator.isEnumerable,
    });
    const object = new CsObject(type, []);
    object.native = create(frame);
    return object;
  }

  private ownerFromEnvironment(
    method: MethodSymbol,
    environment: Map<TypeParameterSymbol, Type>
  ): NamedType | undefined {
    const parameters = method.owner.allTypeParameters;
    if (parameters.length === 0) return method.owner.declaredType;
    return namedType(
      method.owner,
      parameters.map((parameter) => environment.get(parameter) ?? parameter.type)
    );
  }

  /** Runs a constructor's field initializers and its call of another constructor, before its body. */
  private runConstructorPrologue(frame: Frame, constructor: MethodSymbol): void {
    const initializer = constructor.constructorInitializer;
    const isThisChain = initializer?.kind === 'call' && initializer.isThisInitializer === true;
    const owner = constructor.owner;
    if (!isThisChain && owner.instanceInitializer) {
      const primaryArguments =
        constructor.parameters === owner.primaryParameters ? frame.slots.slice(0, constructor.parameters.length) : [];
      this.runInitializer(
        owner.instanceInitializer,
        owner.initializerLocals,
        frame,
        frame.thisValue,
        false,
        frame.typeEnvironment,
        primaryArguments
      );
    }
    if (initializer) this.evaluate(initializer, frame);
  }

  /** Runs a type's static field initializers and its static constructor, as the type's first use does. */
  runStaticInitialization(type: NamedType): void {
    const symbol = type.symbol;
    const environment = substitutionOf(type);
    const frame = new Frame(this.runtime, undefined, undefined, environment, undefined, 0);
    if (symbol.staticInitializer)
      this.runInitializer(
        symbol.staticInitializer,
        symbol.staticInitializerLocals,
        frame,
        undefined,
        true,
        environment
      );
    if (symbol.staticConstructor) this.invoke(frame, symbol.staticConstructor, undefined, [], undefined, environment);
  }

  // code-gauge-allow functionParameterCount -- The values that the operation needs, which share no object.
  private runInitializer(
    block: BoundBlock,
    locals: LocalSymbol[],
    caller: Frame,
    thisValue: Value,
    isStatic: boolean,
    environment = caller.typeEnvironment,
    /** The arguments of a primary constructor, which the initializers read as its parameters. */
    primaryArguments: Slot[] = []
  ): void {
    const owner = locals[0]?.owner;
    const frame = new Frame(this.runtime, owner, thisValue, environment, undefined, locals.length);
    for (const [index, value] of primaryArguments.entries()) frame.slots[index] = value;
    // Initializers run as part of the constructor or type initialization that started them, in its frame for traces.
    if (isStatic) {
      this.runtime.pushFrame(frame);
      try {
        this.executeBlock(block, frame);
      } finally {
        this.runtime.frames.pop();
      }
      return;
    }
    this.executeInitializerStatements(block, caller, frame);
  }

  /** Runs instance field initializers in the constructor's frame, so that the trace shows their steps there. */
  private executeInitializerStatements(block: BoundBlock, constructorFrame: Frame, initializerFrame: Frame): void {
    for (const statement of block.statements) {
      if (statement.kind !== 'expression') continue;
      const run = (): void => {
        this.evaluate(statement.expression, initializerFrame.slots.length > 0 ? initializerFrame : constructorFrame);
      };
      this.withStep(statement.row, statement.step, run);
    }
  }

  /** Calls a delegate's invocation list, returning the last result. */
  invokeDelegate(
    caller: Frame,
    target: Value,
    args: (Value | VariableReference)[],
    callRow: number | undefined
  ): Value {
    if (!(target instanceof CsDelegate)) throw NULL_REFERENCE();
    let result: Value = undefined;
    for (const entry of target.entries) result = this.invokeEntry(caller, entry, args, callRow);
    return result;
  }

  invokeEntry(
    caller: Frame,
    entry: DelegateEntry,
    args: (Value | VariableReference)[],
    callRow: number | undefined
  ): Value {
    if (entry.native) return entry.native(args as Value[]);
    if (entry.lambda) {
      const { info, cells, thisValue, typeEnvironment } = entry.lambda;
      return this.invoke(
        caller,
        info.method,
        thisValue,
        args,
        callRow,
        typeEnvironment as Map<TypeParameterSymbol, Type>,
        cells as Map<LocalSymbol, Cell>
      );
    }
    const method = entry.method as MethodSymbol;
    if (method.isExtension && !entry.lambda && entry.target !== undefined && method.isStatic) {
      return this.invoke(
        caller,
        method,
        undefined,
        [entry.target, ...args],
        callRow,
        this.environmentOf(method, entry.owner, entry.typeArgs)
      );
    }
    const implementation = entry.isVirtual ? this.runtime.dispatch(method, entry.target) : method;
    const owner = entry.isVirtual
      ? (this.ownerOfImplementation(implementation, entry.target, entry.owner) ?? entry.owner)
      : entry.owner;
    return this.invoke(
      caller,
      implementation,
      entry.target,
      args,
      callRow,
      this.environmentOf(implementation, owner, entry.typeArgs),
      this.localFunctionCells(caller, method)
    );
  }

  /** The type environment of a call: the owner type's arguments and the method's own. */
  environmentOf(method: MethodSymbol, owner: NamedType | undefined, typeArgs: Type[]): Map<TypeParameterSymbol, Type> {
    const environment = owner ? substitutionOf(owner) : new Map<TypeParameterSymbol, Type>();
    for (const [index, parameter] of method.typeParameters.entries()) environment.set(parameter, typeArgs[index]);
    return environment;
  }

  /**
   * The type arguments a local function runs with: those of the functions around it, which its body may name, as a
   * delegate to it keeps them, and then its own.
   */
  private localFunctionEnvironment(
    frame: Frame,
    method: MethodSymbol,
    typeArgs: Type[]
  ): Map<TypeParameterSymbol, Type> {
    const environment = new Map(frame.typeEnvironment);
    for (const [index, parameter] of method.typeParameters.entries()) environment.set(parameter, typeArgs[index]);
    return environment;
  }

  /** The constructed type that declares an implementation, as the receiver's runtime type sees it. */
  private ownerOfImplementation(
    method: MethodSymbol,
    receiver: Value,
    called: NamedType | undefined
  ): NamedType | undefined {
    const type = this.runtime.runtimeTypeOf(receiver);
    return type?.kind === 'named' ? declaringType(type, method, called, this.runtime.isVariantConvertible) : undefined;
  }

  /** The cells that a local function reads from the functions around its call. */
  private localFunctionCells(frame: Frame, method: MethodSymbol): Map<LocalSymbol, Cell> | undefined {
    if (method.kind !== 'localFunction' || method.captures.length === 0) return undefined;
    const cells = new Map<LocalSymbol, Cell>();
    for (const local of method.captures) cells.set(local, this.cellOf(frame, local));
    return cells;
  }

  private cellOf(frame: Frame, local: LocalSymbol): Cell {
    if (local.owner === frame.method) {
      const slot = frame.slots[local.slot];
      if (slot instanceof Cell) return slot;
      const cell = new Cell(slot as Value | typeof UNASSIGNED);
      frame.slots[local.slot] = cell;
      return cell;
    }
    const cell = frame.captured.get(local);
    if (cell) return cell;
    const created = new Cell(UNASSIGNED);
    frame.captured.set(local, created);
    return created;
  }

  // ---- Expressions ----

  // code-gauge-allow functionNcss -- One case label per kind of bound expression, grouped into sub-dispatchers.
  evaluate(expression: BoundExpression, frame: Frame): Value {
    const { memo } = frame;
    if (memo?.has(expression)) {
      const value = memo.get(expression);
      memo.delete(expression);
      return value;
    }
    if (isPointerExpression(expression)) return this.evaluatePointer(expression, frame);
    if (REFERENCE_KINDS.has(expression.kind)) return this.evaluateAccess(expression as AccessExpression, frame);
    switch (expression.kind) {
      case 'late': {
        return this.evaluateLate(expression, frame);
      }
      case 'constant':
      case 'local':
      case 'this':
      case 'field':
      case 'staticField':
      case 'element':
      case 'property':
      case 'implicitIndex':
      case 'typeOf':
      case 'compoundOperand':
      case 'conditionalAccess': {
        return this.evaluateAccess(expression, frame);
      }
      case 'call':
      case 'invokeDelegate':
      case 'new':
      case 'newArray':
      case 'newDelegate':
      case 'lambda':
      case 'tuple':
      case 'with':
      case 'default': {
        return this.evaluateInvocation(expression, frame);
      }
      case 'unary':
      case 'binary':
      case 'logical':
      case 'userLogical':
      case 'coalesce':
      case 'conditional':
      case 'convert':
      case 'is':
      case 'as':
      case 'switch':
      case 'concat':
      case 'interpolated':
      case 'throw':
      case 'sequence': {
        return this.evaluateOperation(expression, frame);
      }
      case 'assign':
      case 'compoundAssign':
      case 'increment':
      case 'deconstructAssign':
      case 'eventAccessor': {
        return this.evaluateAssignment(expression, frame);
      }
      case 'unbound':
      // The suspending executor runs every `await`, taking the operands around one before the expression.
      case 'await': {
        throw new Error(`Cannot evaluate ${expression.kind}`);
      }
    }
  }

  /** Evaluates an expression that reads a value or a variable. */
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  private evaluateAccess(expression: AccessExpression, frame: Frame): Value {
    switch (expression.kind) {
      case 'constant': {
        return expression.value as Value;
      }
      case 'local': {
        return this.readLocal(frame, expression.local);
      }
      case 'this': {
        return frame.thisValue;
      }
      case 'field': {
        const receiver = this.evaluate(expression.receiver, frame);
        const value = this.fieldsOf(receiver)[expression.field.slot];
        return expression.field.byRef ? referenceIn(value).get() : value;
      }
      case 'staticField': {
        return this.runtime.staticsOf(frame.resolve(expression.owner) as NamedType)[expression.field.slot];
      }
      case 'element': {
        return this.elementPlace(expression, frame).get();
      }
      case 'property': {
        return this.propertyPlace(expression, frame).get();
      }
      case 'implicitIndex': {
        for (const step of expression.setup) this.evaluate(step, frame);
        return this.evaluate(expression.access, frame);
      }
      case 'refAssign': {
        const reference = this.referenceTo(expression.target, frame);
        this.bindReference(frame, expression.local, reference);
        return reference.get();
      }
      case 'refConditional': {
        return this.place(expression, frame).get();
      }
      case 'refFieldAssign': {
        const fields = this.fieldsOf(this.evaluate(expression.field.receiver, frame));
        const reference = this.referenceTo(expression.target, frame);
        fields[expression.field.field.slot] = reference as unknown as Value;
        return reference.get();
      }
      case 'typeOf': {
        return typeObjectOf(this.runtime, frame.resolve(expression.target));
      }
      case 'makeRef': {
        const reference = this.referenceTo(expression.target, frame);
        return newTypedReference(expression.type, { reference, type: frame.resolve(expression.target.type) });
      }
      case 'refType': {
        const target = typedReferenceTarget(this.evaluate(expression.operand, frame));
        return target && typeObjectOf(this.runtime, target.type);
      }
      case 'refValue': {
        return this.place(expression, frame).get();
      }
      case 'utf8': {
        return newSpan(expression.type as NamedType, {
          values: expression.bytes,
          start: 0,
          length: expression.bytes.length,
        });
      }
      case 'compoundOperand': {
        return frame.operands.at(-1) as Value;
      }
      case 'conditionalAccess': {
        const receiver = this.evaluate(expression.receiver, frame);
        if (receiver === undefined) return undefined;
        return this.inScope(frame, [expression.temporary], [], () => {
          this.storeLocal(frame, expression.temporary, receiver);
          return this.evaluate(expression.access, frame);
        });
      }
    }
  }

  /** Evaluates an expression that calls a function or creates a value. */
  private evaluateInvocation(expression: InvocationExpression, frame: Frame): Value {
    switch (expression.kind) {
      case 'call': {
        // C# removes a call of a partial method without an implementation, arguments and all.
        if (expression.method.callsAreRemoved) return undefined;
        const result = this.evaluateCall(expression, frame);
        // A method that returns by reference returns the variable, whose value the call is where it is read.
        return result instanceof Reference ? result.get() : result;
      }

      case 'invokeDelegate': {
        const result = this.evaluateInvokeDelegate(expression, frame);
        return result instanceof Reference ? result.get() : result;
      }
      case 'new': {
        return this.evaluateNew(expression, frame);
      }
      case 'newArray': {
        return this.evaluateNewArray(expression, frame);
      }
      case 'newDelegate': {
        return this.evaluateNewDelegate(expression, frame);
      }
      case 'lambda': {
        return this.createLambda(expression.lambda, expression.type, frame);
      }
      case 'tuple': {
        const type = frame.resolve(expression.type) as NamedType;
        return new CsStruct(type, this.evaluateHeld(expression.elements, frame));
      }
      case 'with': {
        return this.evaluateWith(expression, frame);
      }
      case 'default': {
        return this.defaultOf(frame.resolve(expression.type));
      }
    }
  }

  /** Evaluates an expression that operates on the values of its operands. */
  // code-gauge-allow functionNcss -- One case per kind of operation.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private evaluateOperation(expression: OperationExpression, frame: Frame): Value {
    switch (expression.kind) {
      case 'unary': {
        return this.evaluateUnary(expression, this.evaluate(expression.operand, frame));
      }
      case 'binary': {
        return this.evaluateBinary(expression, frame);
      }
      case 'logical': {
        const left = this.evaluate(expression.left, frame) as boolean;
        if (expression.operator === '&&') return left && (this.evaluate(expression.right, frame) as boolean);
        return left || (this.evaluate(expression.right, frame) as boolean);
      }
      case 'userLogical': {
        const left = this.evaluate(expression.left, frame);
        const { test, combine } = expression;
        if (this.withOperand(frame, left, () => this.evaluate(test, frame))) return left;
        return this.withOperand(frame, left, () => this.evaluate(combine, frame));
      }
      case 'coalesce': {
        const left = this.evaluate(expression.left, frame);
        if (left === undefined) return this.evaluate(expression.right, frame);
        const { leftConversion } = expression;
        return leftConversion ? this.withOperand(frame, left, () => this.evaluate(leftConversion, frame)) : left;
      }
      case 'conditional': {
        return this.evaluate(expression.condition, frame)
          ? this.evaluate(expression.whenTrue, frame)
          : this.evaluate(expression.whenFalse, frame);
      }
      case 'convert': {
        const { elementConversions } = expression;
        if (elementConversions) {
          const tuple = this.evaluate(expression.operand, frame) as CsStruct | undefined;
          // A lifted conversion takes a null tuple to null.
          if (tuple === undefined) return undefined;
          const fields = elementConversions.map((conversion, index) =>
            this.withOperand(frame, tuple.fields[index], () => this.evaluate(conversion, frame))
          );
          const type = frame.resolve(expression.type);
          return new CsStruct((nullableUnderlying(type) ?? type) as NamedType, fields);
        }
        if (expression.userCall) {
          const operand = this.evaluate(expression.operand, frame);
          if (expression.isLifted && operand === undefined) return undefined;
          const call = expression.userCall;
          return this.withOperand(frame, operand, () => this.evaluate(call, frame));
        }
        return this.evaluateStandardConversion(expression, frame);
      }
      case 'is': {
        return this.matches(expression.pattern, this.evaluate(expression.operand, frame), frame);
      }
      case 'as': {
        return this.evaluateAs(expression, frame);
      }
      case 'switch': {
        return this.evaluateSwitch(expression, frame);
      }
      case 'concat': {
        return this.evaluateConcat(expression, frame);
      }
      case 'interpolated': {
        return this.evaluateInterpolated(expression, frame);
      }
      case 'throw': {
        throw this.throwValue(this.evaluate(expression.value, frame));
      }
      case 'sequence': {
        // The sequence's hidden locals leave scope with it, so they hold no object the program has let go.
        return this.inScope(frame, expression.locals, [], () => {
          for (const effect of expression.sideEffects) this.evaluate(effect, frame);
          return this.evaluate(expression.value, frame);
        });
      }
    }
  }

  /** Evaluates an expression that stores into variables. */
  // code-gauge-allow functionNcss -- One case per kind of assignment.
  private evaluateAssignment(expression: AssignmentExpression, frame: Frame): Value {
    switch (expression.kind) {
      case 'assign': {
        if (expression.target.kind === 'discard') return this.evaluate(expression.value, frame);
        const place = this.place(expression.target, frame);
        const value = copyValue(this.evaluate(expression.value, frame));
        place.set(value);
        return value;
      }
      case 'compoundAssign': {
        const place = this.place(expression.target, frame);
        const current = place.get();
        const value = this.withOperand(frame, current, () => this.evaluate(expression.operation, frame));
        // `x ??= y` stores only when x is null, so a setter runs only then.
        if (expression.operation.kind !== 'coalesce' || current === undefined) place.set(copyValue(value));
        return value;
      }
      case 'increment': {
        const place = this.place(expression.target, frame);
        const current = place.get();
        const next = this.withOperand(frame, current, () => this.evaluate(expression.operation, frame));
        place.set(next);
        return expression.isPrefix ? next : current;
      }
      case 'deconstructAssign': {
        // The targets' operands, as an element's array and index, come before the value (C# spec §12.21.2).
        const operands = deconstructionOperands(expression.targets);
        const memo = (frame.memo ??= new Map());
        try {
          for (const operand of operands) memo.set(operand, this.evaluate(operand, frame));
          const value = this.evaluate(expression.value, frame);
          frame.temporaries.push(value);
          try {
            this.deconstruct(expression.targets, value, frame);
          } finally {
            frame.temporaries.pop();
          }
          // The assignment's value is the tuple it took apart, as `(a, b) = (b, a)` used as a value gives.
          return value;
        } finally {
          for (const operand of operands) frame.memo?.delete(operand);
        }
      }
      case 'eventAccessor': {
        const place = this.place(expression.target, frame);
        const value = this.evaluate(expression.value, frame);
        place.set(
          expression.isAdd
            ? combineDelegates(this.runtime, place.get(), value)
            : removeDelegate(this.runtime, place.get(), value)
        );
        return undefined;
      }
    }
  }

  private evaluateInvokeDelegate(
    expression: Extract<BoundExpression, { kind: 'invokeDelegate' }>,
    frame: Frame
  ): Value {
    const target = this.evaluate(expression.target, frame);
    frame.temporaries.push(target);
    try {
      const args = this.evaluateArguments(expression.args, frame);
      return this.invokeDelegate(frame, target, args, expression.row);
    } finally {
      frame.temporaries.pop();
    }
  }

  private evaluateNewDelegate(expression: Extract<BoundExpression, { kind: 'newDelegate' }>, frame: Frame): Value {
    if (expression.constrainedType) {
      const type = frame.resolve(expression.constrainedType) as NamedType;
      const called = expression.owner ? (frame.resolve(expression.owner) as NamedType) : undefined;
      const method = this.runtime.staticImplementation(type, expression.method, called);
      const owner = declaringType(type, method, called, this.runtime.isVariantConvertible) ?? type;
      return this.evaluateNewDelegate(
        { ...expression, method, owner, isVirtual: false, constrainedType: undefined },
        frame
      );
    }
    const receiver = expression.receiver ? this.evaluate(expression.receiver, frame) : undefined;
    if (expression.receiver && receiver === undefined && !expression.method.isExtension) throw NULL_REFERENCE();
    const entry: DelegateEntry = {
      method: expression.method,
      target: expression.method.isStatic && !expression.method.isExtension ? undefined : copyValue(receiver),
      targetType: expression.receiver ? frame.resolve(expression.receiver.type) : undefined,
      typeArgs: expression.typeArgs.map((type) => frame.resolve(type)),
      owner: expression.owner ? (frame.resolve(expression.owner) as NamedType) : undefined,
      isVirtual: expression.isVirtual,
    };
    if (expression.method.kind === 'localFunction') {
      const cells = this.localFunctionCells(frame, expression.method);
      return new CsDelegate(frame.resolve(expression.type) as NamedType, [
        {
          ...entry,
          target: frame.thisValue,
          lambda: {
            info: { method: expression.method, captures: expression.method.captures, isStatic: false },
            cells: cells ?? new Map(),
            thisValue: frame.thisValue,
            typeEnvironment: this.localFunctionEnvironment(frame, expression.method, entry.typeArgs),
          },
        },
      ]);
    }
    return new CsDelegate(frame.resolve(expression.type) as NamedType, [entry]);
  }

  private evaluateWith(expression: Extract<BoundExpression, { kind: 'with' }>, frame: Frame): Value {
    const source = this.evaluate(expression.value, frame);
    if (source === undefined) throw NULL_REFERENCE();
    // A primitive struct, as in `5 with { }`, is its own copy.
    const copy =
      source instanceof CsStruct ? source.clone() : source instanceof CsObject ? this.cloneObject(source) : source;
    // The copy's hidden local leaves scope with the expression, so it holds nothing the program has let go.
    return this.inScope(frame, [expression.temporary], [], () => {
      this.storeLocal(frame, expression.temporary, copy);
      for (const assignment of expression.assignments) {
        if (assignment.target.kind === 'discard' || !assignment.value) continue;
        const place = this.place(assignment.target, frame);
        place.set(copyValue(this.evaluate(assignment.value, frame)));
      }
      return copy;
    });
  }

  /** A conversion by the standard conversions, neither of a tuple's elements nor through an operator. */
  private evaluateStandardConversion(expression: Extract<BoundExpression, { kind: 'convert' }>, frame: Frame): Value {
    const operand = this.evaluate(expression.operand, frame);
    const target = frame.resolve(expression.type);
    return this.convertValue(
      operand,
      expression.conversion,
      frame.resolve(expression.from),
      target,
      expression.isChecked ?? this.program.checkOverflow
    );
  }

  private evaluateAs(expression: Extract<BoundExpression, { kind: 'as' }>, frame: Frame): Value {
    const value = this.evaluate(expression.operand, frame);
    const target = frame.resolve(expression.targetType);
    if (value === undefined) return undefined;
    const underlying = nullableUnderlying(target);
    if (underlying) return value instanceof CsBox && this.isInstanceOf(value, underlying) ? value.value : undefined;
    return this.isInstanceOf(value, target) ? value : undefined;
  }

  protected evaluateSwitch(expression: Extract<BoundExpression, { kind: 'switch' }>, frame: Frame): Value {
    const value = this.evaluate(expression.value, frame);
    for (const arm of expression.arms) {
      // Each arm is a scope of its own, whose variables leave it whether the arm is taken or not.
      const captured = arm.locals.filter((local) => local.isCaptured);
      const result = this.inScope(frame, arm.locals, captured, () =>
        this.matches(arm.pattern, value, frame) && (!arm.guard || (this.evaluate(arm.guard, frame) as boolean))
          ? { value: this.evaluate(arm.value, frame) }
          : undefined
      );
      if (result) return result.value;
    }
    throw this.unmatched(expression, value, frame);
  }

  /** The exception of a switch expression that no arm matches. */
  protected unmatched(
    expression: Extract<BoundExpression, { kind: 'switch' }>,
    value: Value,
    frame: Frame
  ): PendingException {
    return new PendingException(
      'System.Runtime.CompilerServices.SwitchExpressionException',
      `Non-exhaustive switch expression failed to match its input.\nUnmatched value was ${this.evaluator().formatUnmatched(value, expression.value.type, frame)}.`
    );
  }

  /** `+` on strings, which Roslyn compiles to one `string.Concat` of the operands' `ToString()`, without empty constants. */
  private evaluateConcat(expression: Extract<BoundExpression, { kind: 'concat' }>, frame: Frame): Value {
    const strings = expression.parts
      .filter((part) => !(part.kind === 'constant' && (part.value === '' || part.value === undefined)))
      .map((part) => toStringValue(this, this.evaluate(part, frame), frame.resolve(part.type), frame));
    return this.concatStrings(strings);
  }

  /**
   * `string.Concat` of strings: one string is returned itself, and the overloads for two to four return the one
   * non-empty string among them; the overload for more always makes a new one.
   */
  private concatStrings(strings: (string | CsString)[]): string | CsString {
    if (strings.length === 1) return strings[0];
    const nonEmpty = strings.filter((part) => stringText(part) !== '');
    if (nonEmpty.length === 0) return '';
    if (nonEmpty.length === 1 && strings.length <= 4) return nonEmpty[0];
    const texts = strings.map((part) => stringText(part));
    // The length is checked before joining, since repeating one long string builds a host string past the limit.
    this.runtime.allocateString(texts.reduce((length, part) => length + part.length, 0));
    return freshString(texts.join(''));
  }

  protected evaluator(): Evaluator {
    return this;
  }

  /** The text of the value that a switch expression failed to match, as `SwitchExpressionException` shows it. */
  formatUnmatched(value: Value, type: Type, frame: Frame): string {
    return this.stringOf(value, frame.resolve(type), frame);
  }

  private evaluateCall(expression: Extract<BoundExpression, { kind: 'call' }>, frame: Frame): Value {
    if (expression.constrainedType) {
      const type = frame.resolve(expression.constrainedType) as NamedType;
      const called = expression.owner ? (frame.resolve(expression.owner) as NamedType) : undefined;
      const implementation = this.runtime.staticImplementation(type, expression.method, called);
      return this.evaluateCall(
        {
          ...expression,
          method: implementation,
          owner: declaringType(type, implementation, called, this.runtime.isVariantConvertible) ?? type,
          constrainedType: undefined,
        },
        frame
      );
    }
    const { method } = expression;
    const receiver = this.evaluateReceiver(expression, frame);
    frame.temporaries.push(receiver);
    try {
      const args = this.evaluateArguments(expression.args, frame);
      if (expression.lifted && args.includes(undefined)) return liftedNullResult(expression.lifted, args);
      if (method.kind === 'delegateInvoke') return this.invokeDelegate(frame, receiver, args, expression.row);
      const owner = expression.owner ? (frame.resolve(expression.owner) as NamedType) : undefined;
      if (method.isStatic && owner && method.owner.staticConstructor) this.runtime.ensureInitialized(owner);
      const typeArgs = expression.typeArgs.map((type) => frame.resolve(type));
      if (expression.isVirtual && (receiver !== undefined || expression.receiver !== undefined)) {
        return this.invokeVirtual(expression, receiver, args, owner, typeArgs, frame);
      }
      return this.invoke(
        frame,
        method,
        receiver,
        args,
        expression.isImplicit ? undefined : expression.row,
        method.kind === 'localFunction'
          ? this.localFunctionEnvironment(frame, method, typeArgs)
          : this.environmentOf(method, owner, typeArgs),
        this.localFunctionCells(frame, method),
        expression.isDiscarded
      );
    } finally {
      frame.temporaries.pop();
    }
  }

  /** The receiver a call runs on: its value, a copy of a struct that is no variable, a box, or `this`. */
  private evaluateReceiver(expression: Extract<BoundExpression, { kind: 'call' }>, frame: Frame): Value {
    const { method } = expression;
    if (method.kind === 'localFunction') return frame.thisValue;
    if (!expression.receiver) return method.isStatic ? undefined : frame.thisValue;
    let receiver = this.evaluate(expression.receiver, frame);
    // A nullable value's members run on its missing value too, as `HasValue` and its `ToString` override do.
    if (receiver === undefined && !method.isStatic && !this.runsOnNullable(expression)) throw NULL_REFERENCE();
    // A method of a struct runs on a copy of a value that is not a variable, so it cannot change the original.
    if (receiver instanceof CsStruct && !isVariable(expression.receiver, true)) receiver = receiver.clone();
    // A value calls a non-virtual method of a reference type, such as `GetType`, through a box of its own type.
    const receiverType = frame.resolve(expression.receiver.type);
    if (
      !expression.isVirtual &&
      !method.isStatic &&
      !method.isExtension &&
      !method.owner.isValueType &&
      this.isValueTypeValue(receiver)
    ) {
      receiver = new CsBox(receiverType, copyValue(receiver));
    }
    return receiver;
  }

  /** Calls the implementation of a virtual method that the receiver's runtime type, or its static type, has. */
  private invokeVirtual(
    expression: Extract<BoundExpression, { kind: 'call' }>,
    receiver: Value,
    args: (Value | VariableReference)[],
    owner: NamedType | undefined,
    typeArgs: Type[],
    frame: Frame
  ): Value {
    const staticType = expression.receiver ? frame.resolve(expression.receiver.type) : undefined;
    const implementation = this.runtime.dispatch(expression.method, receiver, staticType, owner);
    const implementationOwner =
      this.ownerOfImplementation(implementation, receiver, owner) ??
      (staticType && nullableUnderlying(staticType) ? (staticType as NamedType) : owner);
    // An enum's or a primitive's value runs an implementation of a class (Enum, ValueType) in its box.
    const self =
      staticType &&
      receiver !== undefined &&
      !implementation.owner.isValueType &&
      !(receiver instanceof CsStruct) &&
      this.isValueTypeValue(receiver) &&
      !nullableUnderlying(staticType)
        ? new CsBox(staticType, receiver)
        : receiver;
    const result = this.invoke(
      frame,
      implementation,
      self,
      args,
      expression.row,
      this.environmentOf(implementation, implementationOwner, typeArgs)
    );
    return this.boxedAsCalled(expression.method, implementation, this.runtime.runtimeTypeOf(receiver), result);
  }

  private runsOnNullable(expression: Extract<BoundExpression, { kind: 'call' }>): boolean {
    if (expression.method.owner.special === 'nullable') return true;
    return (
      expression.isVirtual &&
      expression.receiver !== undefined &&
      nullableUnderlying(expression.receiver.type) !== undefined
    );
  }

  /** Evaluates elements in order, keeping the evaluated ones alive (with their turtles) while the rest run. */
  private evaluateHeld(elements: BoundExpression[], frame: Frame): Value[] {
    const values: Value[] = [];
    const start = frame.temporaries.length;
    try {
      for (const element of elements) {
        const value = copyValue(this.evaluate(element, frame));
        values.push(value);
        frame.temporaries.push(value);
      }
      return values;
    } finally {
      frame.temporaries.length = start;
    }
  }

  /** Evaluates arguments in order: values copied as their parameters receive them, and references to variables. */
  evaluateArguments(args: BoundArguments, frame: Frame): (Value | VariableReference)[] {
    const values: (Value | VariableReference)[] = Array.from({ length: args.length });
    const start = frame.temporaries.length;
    const sourceOrder = args.sourceOrder ?? [];
    const order = [...sourceOrder, ...args.keys().filter((index) => !sourceOrder.includes(index))];
    try {
      for (const index of order) {
        const arg = args[index];
        if (arg.kind === 'refArgument') {
          values[index] =
            arg.target.kind === 'discard'
              ? new Reference(
                  () => {},
                  () => {}
                )
              : this.referenceTo(arg.target, frame);
          continue;
        }
        const value = copyValue(this.evaluate(arg, frame));
        values[index] = value;
        frame.temporaries.push(value);
      }
      return values;
    } finally {
      frame.temporaries.length = start;
    }
  }

  referenceTo(target: BoundLValue, frame: Frame): Reference {
    if (target.kind === 'call') return this.evaluateCall(target, frame) as unknown as Reference;
    if (target.kind === 'invokeDelegate') return this.evaluateInvokeDelegate(target, frame) as unknown as Reference;
    if (target.kind === 'refConditional') return this.referenceTo(this.chosenVariable(target, frame), frame);
    // A ref field gives the variable it refers to now, which a later `F = ref y` does not change.
    if (target.kind === 'field' && target.field.byRef)
      return referenceIn(this.fieldsOf(this.evaluate(target.receiver, frame))[target.field.slot]);
    if (target.kind === 'local') {
      const { local } = target;
      const slot = local.owner === frame.method ? frame.slots[local.slot] : frame.captured.get(local);
      if (slot instanceof Reference) return slot;
      return new Reference(
        () => this.readLocal(frame, local),
        (value) => this.storeLocal(frame, local, value)
      );
    }
    const place = this.place(target, frame);
    return new Reference(
      () => place.get(),
      (value) => place.set(value)
    );
  }

  /** The storage an lvalue names, with its receiver and indices evaluated once. */
  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  place(target: BoundLValue, frame: Frame): Place {
    switch (target.kind) {
      case 'implicitIndex': {
        for (const step of target.setup) this.evaluate(step, frame);
        return this.place(target.access as BoundLValue, frame);
      }
      case 'local': {
        const { local } = target;
        return { get: () => this.readLocal(frame, local), set: (value) => this.storeLocal(frame, local, value) };
      }
      case 'field': {
        const receiver = this.evaluate(target.receiver, frame);
        const fields = this.fieldsOf(receiver);
        const { slot } = target.field;
        if (target.field.byRef) return referenceIn(fields[slot]);
        return {
          get: () => fields[slot],
          set: (value) => {
            this.runtime.chargeStore(fields[slot], value);
            fields[slot] = value;
          },
        };
      }
      case 'staticField': {
        const statics = this.runtime.staticsOf(frame.resolve(target.owner) as NamedType);
        const { slot } = target.field;
        return {
          get: () => statics[slot],
          set: (value) => {
            this.runtime.chargeStore(statics[slot], value);
            statics[slot] = value;
          },
        };
      }
      case 'element': {
        return this.elementPlace(target, frame);
      }
      case 'property': {
        return this.propertyPlace(target, frame);
      }
      case 'this': {
        return {
          get: () => frame.thisValue,
          set: (value) => {
            const self = frame.thisValue as CsStruct;
            const source = value as CsStruct;
            this.runtime.chargeStore(self, source);
            for (const [index, field] of source.fields.entries()) self.fields[index] = field;
          },
        };
      }
      case 'discard': {
        return { get: () => {}, set: () => {} };
      }
      case 'call': {
        return this.evaluateCall(target, frame) as unknown as Reference;
      }
      case 'invokeDelegate': {
        return this.evaluateInvokeDelegate(target, frame) as unknown as Reference;
      }
      case 'deref': {
        const pointer = this.pointerValue(target.pointer, frame);
        const type = frame.resolve(target.type);
        return {
          get: () => readAt(pointer, type, target.row),
          set: (value) => writeAt(pointer, type, value, target.row),
        };
      }
      case 'refValue': {
        return refValuePlace(this.evaluate(target.operand, frame), frame.resolve(target.type));
      }
      case 'refConditional': {
        return this.place(this.chosenVariable(target, frame), frame);
      }
    }
  }

  private chosenVariable(target: Extract<BoundLValue, { kind: 'refConditional' }>, frame: Frame): BoundLValue {
    return (this.evaluate(target.condition, frame) as boolean) ? target.whenTrue : target.whenFalse;
  }

  private elementPlace(target: Extract<BoundExpression, { kind: 'element' }>, frame: Frame): Place {
    const array = this.evaluate(target.array, frame);
    if (!(array instanceof CsArray)) throw NULL_REFERENCE();
    const indices = target.indices.map((index) => Number(this.evaluate(index, frame)));
    let offset = 0;
    for (const [dimension, index] of indices.entries()) {
      const length = array.lengths[dimension];
      if (index < 0 || index >= length || !Number.isInteger(index))
        throw new PendingException('System.IndexOutOfRangeException', 'Index was outside the bounds of the array.');
      offset = offset * length + index;
    }
    return {
      get: () => array.values[offset],
      set: (value) => {
        checkElementStore(this, array, value);
        this.runtime.chargeStore(array.values[offset], value);
        array.values[offset] = value;
      },
    };
  }

  /** The object or struct whose property an access reads or writes, or `this` for a property of its own. */
  private propertyReceiver(target: Extract<BoundExpression, { kind: 'property' }>, frame: Frame): Value {
    const { property } = target;
    if (!target.receiver) return property.isStatic ? undefined : frame.thisValue;
    const receiver = this.evaluate(target.receiver, frame);
    if (receiver === undefined && property.owner.special !== 'nullable') throw NULL_REFERENCE();
    // An accessor of a struct runs on a copy of a value that is not a variable, as a method does.
    return receiver instanceof CsStruct && !isVariable(target.receiver, true) ? receiver.clone() : receiver;
  }

  private invokeNative(
    caller: Frame,
    method: MethodSymbol,
    self: Value,
    args: (Value | VariableReference)[],
    callRow: number | undefined,
    typeEnvironment: Map<TypeParameterSymbol, Type>,
    isDiscarded: boolean
  ): Value {
    this.runtime.spend();
    const call: NativeCall = {
      frame: caller,
      method,
      typeArgs: method.typeParameters.map((parameter) => typeEnvironment.get(parameter) ?? parameter.type),
      owner: this.ownerFromEnvironment(method, typeEnvironment),
      row: callRow,
      isDiscarded,
    };
    return runNative(method.native as NativeMethod, call, self, args);
  }

  // code-gauge-allow functionNcss -- One case per kind of syntax or value that the function handles.
  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private propertyPlace(target: Extract<BoundExpression, { kind: 'property' }>, frame: Frame): Place {
    if (target.constrainedType) {
      const type = frame.resolve(target.constrainedType) as NamedType;
      // Either accessor finds the implementing property, which a set-only one reaches by its setter.
      const accessor = (target.property.getter ?? target.property.setter) as MethodSymbol;
      const called = frame.resolve(target.owner) as NamedType;
      const implementation = this.runtime.staticImplementation(type, accessor, called);
      const property = implementation.property ?? target.property;
      const owner = declaringType(type, implementation, called, this.runtime.isVariantConvertible) ?? type;
      return this.propertyPlace({ ...target, property, owner, constrainedType: undefined }, frame);
    }
    const { property } = target;
    const receiver = this.propertyReceiver(target, frame);
    const isBase = isBaseReceiver(target.receiver);
    const owner = frame.resolve(target.owner) as NamedType;
    if (property.isStatic && owner.symbol.staticConstructor) this.runtime.ensureInitialized(owner);
    const args = this.evaluateArguments(target.args, frame);
    const call = (accessor: MethodSymbol | undefined, extra: Value[]): Value => {
      if (!accessor) throw new Error(`The property ${property.name} lacks an accessor`);
      const isVirtual =
        !isBase &&
        (accessor.isVirtual || accessor.isAbstract || accessor.isOverride || accessor.owner.kind === 'interface');
      // The constructed owner picks a generic interface's overload by its substituted parameter types.
      const implementation =
        isVirtual && receiver !== undefined ? this.runtime.dispatch(accessor, receiver, owner) : accessor;
      const implementationOwner = isVirtual
        ? (this.ownerOfImplementation(implementation, receiver, owner) ?? owner)
        : owner;
      const result = this.invoke(
        frame,
        implementation,
        receiver,
        [...args, ...extra],
        target.row,
        this.environmentOf(implementation, implementationOwner, target.typeArgs ?? [])
      );
      return this.boxedAsCalled(accessor, implementation, this.runtime.runtimeTypeOf(receiver), result);
    };
    if (property.backingField && !property.getter?.native && !property.isAbstract) {
      const field = property.backingField;
      const fields = property.isStatic ? this.runtime.staticsOf(owner) : this.fieldsOf(receiver);
      const isOverridden =
        !property.isStatic &&
        receiver !== undefined &&
        this.runtime.dispatch(property.getter as MethodSymbol, receiver) !== property.getter;
      if (!isOverridden) {
        return {
          get: () => fields[field.slot],
          set: (value) => {
            if (
              property.setter &&
              !this.runtime.dispatch(property.setter, receiver).isAbstract &&
              this.runtime.dispatch(property.setter, receiver) !== property.setter &&
              !property.isStatic
            ) {
              call(property.setter, [value]);
              return;
            }
            this.runtime.chargeStore(fields[field.slot], value);
            fields[field.slot] = value;
          },
        };
      }
    }
    // A property returning by reference names the variable that its getter returns, which it calls once.
    if (property.returnsByRef) return call(this.getterOf(property), []) as unknown as Reference;
    return {
      get: () => call(this.getterOf(property), []),
      set: (value) => {
        call(this.setterOf(property), [value]);
      },
    };
  }

  // code-gauge-allow functionCognitiveComplexity -- Each branch handles one case of the C# rule that the function applies.
  private evaluateNew(expression: Extract<BoundExpression, { kind: 'new' }>, frame: Frame): Value {
    const type = frame.resolve(expression.objectType);
    // `new T()` runs the parameterless constructor of the class that the type argument gives.
    const constructor =
      expression.constructor ??
      (expression.objectType.kind === 'typeParameter' && type.kind === 'named' && type.symbol.kind === 'class'
        ? type.symbol.constructors.find((candidate) => candidate.parameters.length === 0)
        : undefined);
    let created: Value;
    if (type.kind === 'typeParameter' || (type.kind === 'named' && !constructor && type.symbol.isValueType)) {
      created = this.defaultOf(type);
    } else {
      const named = type as NamedType;
      // .NET evaluates the arguments before creating the object, which is what runs the static constructor.
      const args = this.evaluateArguments(expression.args, frame);
      const start = frame.temporaries.length;
      frame.temporaries.push(...(args as Value[]));
      try {
        if (named.symbol.kind === 'class' || constructor) this.runtime.ensureInitialized(named);
        const object = named.symbol.isValueType ? (this.defaultOf(named) as CsStruct) : this.allocate(named);
        frame.temporaries.push(object);
        created = object;
        if (constructor) {
          const result = this.invoke(frame, constructor, object, args, expression.row, substitutionOf(named));
          // A library constructor of a primitive, such as `new string('a', 3)`, returns the value it creates.
          if (constructor.native && result !== undefined) return result;
        }
      } finally {
        frame.temporaries.length = start;
      }
    }
    if (expression.initializer) {
      frame.temporaries.push(created);
      try {
        this.withOperand(frame, created, () =>
          this.initialize(expression.initializer as BoundInitializerEntry[], frame)
        );
      } finally {
        frame.temporaries.pop();
      }
    }
    return created;
  }

  protected initialize(entries: BoundInitializerEntry[], frame: Frame): void {
    for (const entry of entries) {
      if (entry.kind === 'collectionAdd') {
        this.evaluate(entry.call, frame);
        continue;
      }
      if (entry.target.kind === 'discard') continue;
      if (entry.refTarget) {
        const target = entry.target as Extract<BoundLValue, { kind: 'field' }>;
        const fields = this.fieldsOf(this.evaluate(target.receiver, frame));
        fields[target.field.slot] = this.referenceTo(entry.refTarget, frame) as unknown as Value;
        continue;
      }
      if (entry.nested) {
        const place = this.place(entry.target, frame);
        const nested = place.get();
        this.withOperand(frame, nested, () => this.initialize(entry.nested as BoundInitializerEntry[], frame));
        continue;
      }
      const place = this.place(entry.target, frame);
      place.set(copyValue(this.evaluate(entry.value as BoundExpression, frame)));
    }
  }

  /** Creates an instance of a class with its fields at their defaults. */
  allocate(type: NamedType): CsObject {
    const symbol = type.symbol;
    const fieldTypes: [number, Type][] = [];
    for (let current: NamedType | undefined = type; current; current = baseTypeOf(current)) {
      const substitution = substitutionOf(current);
      for (const field of current.symbol.fields) {
        if (!field.isStatic && !field.isConst) fieldTypes.push([field.slot, substitute(field.type, substitution)]);
      }
    }
    // A field of a struct type also holds the fields its default value allocates.
    const structSlots = fieldTypes.reduce((sum, [, fieldType]) => sum + this.defaultSlotCount(fieldType), 0);
    this.runtime.allocateSlots(symbol.instanceFieldCount + 1 + structSlots);
    const fields: Value[] = Array.from<Value>({ length: symbol.instanceFieldCount });
    for (const [slot, fieldType] of fieldTypes) fields[slot] = this.defaultOf(fieldType);
    return new CsObject(type, fields);
  }

  /** A shallow copy of an object, as `with` and `MemberwiseClone` make, charged as an allocation like `new`. */
  cloneObject(source: CsObject): CsObject {
    this.runtime.retainSlots(source.fields.length + 1, source.fields);
    const copy = new CsObject(
      source.type,
      source.fields.map((field) => copyValue(field))
    );
    copy.native = source.native;
    return copy;
  }

  private evaluateNewArray(expression: Extract<BoundExpression, { kind: 'newArray' }>, frame: Frame): Value {
    const type = frame.resolve(expression.arrayType) as ArrayType;
    const lengths = expression.sizes.map((size) => {
      const value = Number(this.evaluate(size, frame));
      if (value < 0)
        throw new PendingException('System.OverflowException', 'Arithmetic operation resulted in an overflow.');
      return value;
    });
    const total = lengths.reduce((product, length) => product * length, 1);
    if (expression.elements) {
      this.runtime.allocateSlots(total);
      const elements = this.evaluateHeld(expression.elements, frame);
      // Each element also keeps the struct fields it holds, a box's the first time any storage keeps it.
      this.runtime.retainSlots(0, elements);
      return new CsArray(type, lengths, elements);
    }
    const element = type.element;
    // Each element of a struct type also holds the fields its default value allocates.
    this.runtime.allocateSlots(total * (1 + this.defaultSlotCount(element)));
    const values: Value[] = Array.from({ length: total }, () => this.defaultOf(element));
    return new CsArray(type, lengths, values);
  }

  private createLambda(info: LambdaInfo, type: Type, frame: Frame): Value {
    const cells = new Map<LocalSymbol, Cell>();
    for (const local of info.captures) cells.set(local, this.cellOf(frame, local));
    const entry: DelegateEntry = {
      method: info.method,
      target: frame.thisValue,
      typeArgs: [],
      owner: undefined,
      isVirtual: false,
      lambda: { info, cells, thisValue: frame.thisValue, typeEnvironment: frame.typeEnvironment },
    };
    return new CsDelegate(frame.resolve(type) as NamedType, [entry]);
  }

  private evaluateUnary(expression: Extract<BoundExpression, { kind: 'unary' }>, operand: Value): Value {
    if (expression.isLifted && operand === undefined) return undefined;
    if (expression.operator === '!') return !(operand as boolean);
    const isChecked = expression.isChecked ?? this.program.checkOverflow;
    if (expression.operandKind === 'enum') {
      const type = nullableUnderlying(expression.type) ?? expression.type;
      const underlying = specialOf((type as NamedType).symbol.enumUnderlying as Type) as SpecialType;
      if (expression.operator === '++' || expression.operator === '--')
        return stepNumeric(underlying, operand as NumericValue, expression.operator === '++' ? 1 : -1, isChecked);
      return unaryNumeric('~', underlying as never, operand as NumericValue);
    }
    if (expression.operator === '++' || expression.operator === '--') {
      const type = nullableUnderlying(expression.type) ?? expression.type;
      return stepNumeric(
        specialOf(type) as SpecialType,
        operand as NumericValue,
        expression.operator === '++' ? 1 : -1,
        isChecked
      );
    }
    return unaryNumeric(expression.operator, expression.operandKind, operand as NumericValue, isChecked);
  }

  private evaluateBinary(expression: BinaryExpression, frame: Frame): Value {
    const left = this.evaluate(expression.left, frame);
    const right = this.evaluate(expression.right, frame);
    const { operator, operandKind } = expression;
    if (operandKind === 'object' || operandKind === 'delegate' || operandKind === 'string')
      return referenceBinary(this.runtime, operator, operandKind, left, right);
    if (left === undefined || right === undefined) {
      if (!expression.isLifted) throw NULL_REFERENCE();
      return liftedNullBinary(operator, operandKind, left, right);
    }
    if (operandKind === 'bool') return booleanOperation(operator, left as boolean, right as boolean);
    if (operandKind === 'enum') return this.enumBinary(expression, left as NumericValue, right as NumericValue);
    if (COMPARISONS.has(operator))
      return compareNumeric(operator, operandKind, left as NumericValue, right as NumericValue);
    return arithmetic(
      operator,
      operandKind,
      left as NumericValue,
      right as NumericValue,
      expression.isChecked ?? this.program.checkOverflow
    );
  }

  private enumBinary(expression: BinaryExpression, left: NumericValue, right: NumericValue): Value {
    const enumType = [expression.left.type, expression.right.type]
      .map((type) => nullableUnderlying(type) ?? type)
      .find((type) => type.kind === 'named' && type.symbol.kind === 'enum') as NamedType;
    const underlying = specialOf(enumType.symbol.enumUnderlying as Type) as SpecialType;
    const kind = ['long', 'ulong', 'uint'].includes(underlying) ? (underlying as 'long') : 'int';
    if (COMPARISONS.has(expression.operator)) return compareNumeric(expression.operator, kind, left, right);
    // `E + U` is `(E)((U)x + y)`, whose sum and conversion back a checked context checks.
    const isChecked = expression.isChecked ?? this.program.checkOverflow;
    const result = arithmetic(expression.operator, kind, left, right, isChecked);
    return convertNumeric(result, kind, underlying, isChecked);
  }

  /**
   * An interpolated string, which Roslyn compiles to `string.Concat` when every hole is a string without an alignment
   * or a format, and otherwise to an interpolated string handler, which makes a new string.
   */
  private evaluateInterpolated(expression: Extract<BoundExpression, { kind: 'interpolated' }>, frame: Frame): Value {
    const { parts } = expression;
    if (
      parts.every(
        (part) =>
          typeof part === 'string' ||
          (part.alignment === undefined && part.format === undefined && specialOf(part.value.type) === 'string')
      )
    ) {
      return this.concatStrings(
        parts.map((part) =>
          typeof part === 'string' ? part : ((this.evaluate(part.value, frame) as string | CsString | undefined) ?? '')
        )
      );
    }
    const text = new MeteredText(this.runtime);
    for (const part of expression.parts) {
      if (typeof part === 'string') {
        text.append(part);
        continue;
      }
      const value = this.evaluate(part.value, frame);
      text.append(this.formatHole(value, frame.resolve(part.value.type), part.format, part.alignment, frame));
    }
    this.runtime.returnInterpolationBuffer();
    return freshString(text.toString());
  }

  /**
   * Formats one hole of an interpolated string or a composite format, with its format string and alignment, and the
   * format provider of `string.Format(provider, ...)`.
   */
  formatHole(
    value: Value,
    type: Type,
    format: string | undefined,
    alignment: number | undefined,
    frame: Frame,
    provider?: Value
  ): string {
    const text = formatValue(this, value, type, format, frame, provider);
    if (alignment === undefined) return text;
    // A wide alignment is checked against the string limit before the host pads to it.
    this.runtime.allocateString(Math.max(text.length, Math.abs(alignment)), 0);
    return alignment < 0 ? text.padEnd(-alignment) : text.padStart(alignment);
  }

  /** The text that string concatenation gives a value: its `ToString()`, or empty for null. */
  stringOf(value: Value, type: Type, frame: Frame): string {
    return stringOf(this, value, type, frame);
  }

  recordMember(call: NativeCall, name: string, receiver: Value, args: Value[]): Value {
    return recordMember(this, call, name, receiver, args);
  }

  /** The `Message` of an exception, calling the program's override of the property. */
  exceptionMessageOf(exception: CsObject): string {
    const exceptionSymbol = this.runtime.library.specials.get('exception');
    const property = exceptionSymbol?.properties.find((candidate) => candidate.name === 'Message');
    const getter = property?.getter;
    if (!getter) return exceptionMessage(exception);
    const implementation = this.runtime.dispatch(getter, exception);
    if (implementation === getter) return exceptionMessage(exception);
    const frame = this.runtime.frames.at(-1) ?? new Frame(this.runtime, undefined, undefined, new Map(), undefined, 0);
    return (
      (this.invoke(frame, implementation, exception, [], undefined, environmentOf(this, implementation, exception)) as
        | string
        | undefined) ?? ''
    );
  }

  /**
   * Runs an operation on `dynamic` values: evaluates its operands in order, binds it to their runtime types (the
   * static types of operands that are not `dynamic`), and evaluates what it bound to with the operands as locals.
   */
  private evaluateLate(expression: Extract<BoundExpression, { kind: 'late' }>, frame: Frame): Value {
    const values: (Value | Reference)[] = [];
    const start = frame.temporaries.length;
    try {
      for (const operand of expression.operands) {
        if (operand.kind === 'refArgument') {
          values.push(this.referenceTo(operand.target, frame));
          continue;
        }
        const value = copyValue(this.evaluate(operand, frame));
        values.push(value);
        frame.temporaries.push(value);
      }
      if (expression.receiver !== undefined && values[expression.receiver] === undefined)
        throw this.runtimeBinderError('Cannot perform runtime binding on a null reference');
      const types = this.lateOperandTypes(expression, values, frame);
      const target = expression.target && frame.resolve(expression.target.type);
      const binding = this.program.bindLate?.(expression, types, target);
      if (!binding) throw new Error('A dynamic operation ran without a binder');
      if ('message' in binding) throw this.runtimeBinderError(binding.message);
      const { bound, method } = binding;
      const inner = new Frame(
        this.runtime,
        method,
        frame.thisValue,
        frame.typeEnvironment,
        expression.row,
        method.locals.length
      );
      for (const [index, local] of method.locals.entries()) inner.slots[local.slot] = lateSlot(local, values[index]);
      return this.evaluate(bound, inner);
    } finally {
      frame.temporaries.length = start;
    }
  }

  /** The types a late-bound operation binds its operands as: the runtime types of `dynamic` values, else static types. */
  private lateOperandTypes(
    expression: Extract<BoundExpression, { kind: 'late' }>,
    values: (Value | Reference)[],
    frame: Frame
  ): Type[] {
    const objectType = namedType(this.runtime.library.typeNamed('System.Object'));
    return expression.operands.map((operand, index) => {
      // A variable passed by reference binds as its declared type, which a `dynamic` one gives as `object`.
      if (operand.kind === 'refArgument') return isDynamicType(operand.type) ? objectType : frame.resolve(operand.type);
      if (!isDynamicType(operand.type)) return frame.resolve(operand.type);
      // A null value binds as the null literal does, which converts to any reference type.
      if (values[index] === undefined) return index === expression.receiver ? objectType : NULL_TYPE;
      const type = this.runtime.runtimeTypeOf(values[index] as Value);
      return type ? withoutTupleNames(type) : objectType;
    });
  }

  private runtimeBinderError(message: string): CsThrow {
    return new CsThrow(this.runtime.createException('Microsoft.CSharp.RuntimeBinder.RuntimeBinderException', message));
  }

  /** The text of an exception that escaped the program: its `ToString()`, as .NET prints it after "Unhandled exception.". */
  uncaughtText(exception: CsObject): string {
    const frame = new Frame(this.runtime, undefined, undefined, new Map(), undefined, 0);
    return this.stringOf(exception, exception.type, frame);
  }

  /**
   * `IEquatable<T>.Equals` of a program's type that implements it for its own type, which `EqualityComparer<T>.Default`
   * calls instead of `Object.Equals`, or undefined for other values.
   */
  equalsThroughEquatable(a: Value, b: Value, elementType: Type | undefined, frame: Frame): boolean | undefined {
    if (!(a instanceof CsObject || a instanceof CsStruct) || elementType?.kind !== 'named') return undefined;
    if (elementType.symbol.isLibrary) return undefined;
    const face = namedType(this.runtime.library.typeNamed('System.IEquatable', 1), [elementType]);
    if (!this.conversions.implicit(a.type, face)) return undefined;
    const method = face.symbol.methods.find((candidate) => candidate.name === 'Equals') as MethodSymbol;
    const implementation = this.runtime.dispatch(method, a, face);
    if (implementation === method) return undefined;
    if (b === undefined) return false;
    return this.invoke(frame, implementation, a, [b], undefined, environmentOf(this, implementation, a)) as boolean;
  }

  /** Compares through `IComparable<T>.CompareTo` or `IComparable.CompareTo`, as `Comparer<T>.Default` does for other types. */
  compareThroughInterface(a: Value, b: Value, frame: Frame): number {
    const type = this.runtime.runtimeTypeOf(a);
    const library = this.runtime.library;
    const generic = library.typeNamed('System.IComparable', 1);
    const nonGeneric = library.typeNamed('System.IComparable');
    if (type?.kind === 'named') {
      const faces =
        this.conversions.isReferenceConvertible(type, namedType(generic, [type])) ||
        this.conversions.implicit(type, namedType(generic, [type]))
          ? [generic]
          : [];
      for (const face of [...faces, nonGeneric]) {
        const method = face.methods.find((candidate) => candidate.name === 'CompareTo');
        if (!method) continue;
        const called = face === generic ? namedType(generic, [type]) : undefined;
        const implementation = this.runtime.dispatch(method, a, undefined, called);
        if (implementation === method) continue;
        const environment = environmentOf(this, implementation, a, called);
        return this.invoke(frame, implementation, a, [b], undefined, environment) as number;
      }
    }
    const inner = this.runtime.createException(
      'System.ArgumentException',
      'At least one object must implement IComparable.'
    );
    throw new CsThrow(
      this.runtime.createException(
        'System.InvalidOperationException',
        'Failed to compare two elements in the array.',
        inner
      )
    );
  }

  /** Converts a host stack overflow into the fatal error .NET reports. */
  isStackOverflow(error: unknown): boolean {
    return error instanceof StackOverflow || (error instanceof RangeError && /call stack/i.test(error.message));
  }
}

const COMPARISONS = new Set<string>(['==', '!=', '<', '>', '<=', '>=']);

/** A binary operator on references, strings, or delegates: equality, or combining and removing delegates. */
function referenceBinary(
  runtime: Runtime,
  operator: BinaryExpression['operator'],
  operandKind: BinaryExpression['operandKind'],
  left: Value,
  right: Value
): Value {
  if (operandKind === 'delegate' && (operator === '+' || operator === '-'))
    return operator === '+' ? combineDelegates(runtime, left, right) : removeDelegate(runtime, left, right);
  const equal =
    operandKind === 'string'
      ? plainString(left) === plainString(right)
      : operandKind === 'delegate'
        ? delegatesEqual(left, right)
        : referenceEquals(left, right);
  return operator === '==' ? equal : !equal;
}

/** A lifted binary operator with a null operand. */
function liftedNullBinary(
  operator: BinaryExpression['operator'],
  operandKind: BinaryExpression['operandKind'],
  left: Value,
  right: Value
): Value {
  if (operator === '==') return left === right;
  if (operator === '!=') return left !== right;
  if (COMPARISONS.has(operator)) return false;
  if (operandKind === 'bool' && (operator === '&' || operator === '|'))
    return liftedBool(operator, left as boolean | undefined, right as boolean | undefined);
  return undefined;
}

function referenceEquals(a: Value, b: Value): boolean {
  return a === b;
}

function liftedBool(operator: '&' | '|', a: boolean | undefined, b: boolean | undefined): boolean | undefined {
  if (operator === '&') {
    if (a === false || b === false) return false;
    return a === undefined || b === undefined ? undefined : true;
  }
  if (a === true || b === true) return true;
  return a === undefined || b === undefined ? undefined : false;
}

/** The variable a ref field refers to, whose use throws for a null reference, as .NET's does. */
function referenceIn(slot: Value): Reference {
  if (slot instanceof Reference) return slot;
  return new Reference(
    () => {
      throw NULL_REFERENCE();
    },
    () => {
      throw NULL_REFERENCE();
    }
  );
}

/**
 * What the hidden local of a late-bound operand holds: an operand bound as a value type takes the value out of its box,
 * or refers to it there as a receiver.
 */
function lateSlot(local: LocalSymbol, value: Value | Reference): Value | Reference {
  if (!(value instanceof CsBox) || !isValueType(local.type)) return value;
  return local.isRefLocal ? boxContents(value) : copyValue(value.value);
}

/** The struct in a box as a variable, which a member of the struct changes in place, as one of a boxed value does. */
function boxContents(box: CsBox): Reference {
  const struct = box.value as CsStruct;
  return new Reference(
    () => struct,
    (changed) => {
      struct.fields.splice(0, struct.fields.length, ...(changed as CsStruct).fields);
    }
  );
}

/** A type as .NET's run time has it, without the tuple element names that only the compiler sees. */
function withoutTupleNames(type: Type): Type {
  if (type.kind === 'array') return { ...type, element: withoutTupleNames(type.element) };
  if (type.kind !== 'named') return type;
  const { tupleNames: _names, ...rest } = type;
  return { ...rest, args: type.args.map(withoutTupleNames) };
}
