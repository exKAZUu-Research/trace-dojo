import { isEqual } from 'es-toolkit/predicate';

import type { DisplayNode, TraceItem, TraceItemVariable } from '../problems/trace';
import type { ProgramRecording, ProgramRun } from './interpreter';
import { ExecutionLimitError, MAX_TRACE_ITEMS } from './limits';
import type { StepRecorder, StepTracker } from './stepTracker';
import type { TurtleWorld } from './turtleWorld';

export type TraceVariables = Pick<TraceItem, 'vars' | 'referenceVars' | 'globalNames'>;
type IgnoreStateVariable = (value: unknown, otherValue: unknown) => boolean;

/** What the recorder reads from a language's runtime while it runs a model program. */
export interface TracedRuntime<F extends TracedFrame> {
  readonly world: TurtleWorld;
  /** The call stack, the entry point's frame first. */
  readonly frames: readonly F[];
  collectGarbage(): void;
}

export interface TracedFrame {
  /** The row of the call that created this frame, where undefined marks an implicit call (such as a default
   * constructor), which is part of its caller's step. */
  readonly callRow: number | undefined;
}

export interface FrameReader<F extends TracedFrame> {
  isAtomic(frame: F): boolean;
  hidesCallRow?(frame: F): boolean;
  currentFrame?(frames: readonly F[]): F | undefined;
  variablesOf(frame: F): TraceVariables;
  stateVariables?(variables: TraceVariables): Record<string, unknown>;
  ignoreStateVariable?: IgnoreStateVariable;
  scalarVarsOf?(frame: F): TraceVariables['vars'];
  recordItem?(item: TraceItem): TraceItem;
}

/** How to run a model program, and what to read from its frames while recording its steps. */
export interface TracedRun<F extends TracedFrame> extends FrameReader<F> {
  /**
   * Runs the program, passing `keepFinalVars` the variables of its entry point when it ends, even by an uncaught
   * exception or a panic, which a model program may raise to show how one stops the program.
   */
  run(keepFinalVars: (vars: TraceItemVariable) => void): ProgramRun;
}

/** Runs a model program while a TraceRecorder records its steps. */
export function recordTrace<F extends TracedFrame>(
  runtime: TracedRuntime<F> & { readonly steps: StepTracker },
  traced: TracedRun<F>
): ProgramRecording {
  const recorder = new TraceRecorder(runtime, traced);
  runtime.steps.recorder = recorder;
  let finalVars: TraceItemVariable = {};
  const result = traced.run((vars) => {
    finalVars = vars;
  });
  return { traceItems: recorder.traceItems, finalVars, ...result };
}

/**
 * Records like recordTrace, charging `limit` for each recorded step's item ({@link traceItemBaseCost},
 * {@link traceCost} for `vars`, and {@link referenceVarsCost} for `referenceVars`, matching {@link traceCost} without
 * counting each `[key, child]` entry tuple as a node) and for the final variables: a large array shown at each step
 * adds up past what the run allocates.
 */
export function recordSizedTrace<F extends TracedFrame>(
  runtime: TracedRuntime<F> & { readonly steps: StepTracker },
  traced: TracedRun<F>,
  limit: number
): ProgramRecording {
  const charge = traceBudget(limit);
  const recording = recordTrace(runtime, {
    ...traced,
    recordItem: (item) => {
      charge(traceItemBaseCost(item) + traceCost(item.vars) + referenceVarsCost(item.referenceVars));
      return item;
    },
  });
  charge(traceCost(recording.finalVars));
  return recording;
}

/** The cost of an object in a trace, in the units of the trace size limits, on top of the text it holds. */
export const TRACE_NODE_COST = 32;

/** Spends `limit` units of trace size, throwing the trace limit once more is spent. */
export function traceBudget(limit: number): (cost: number) => void {
  let remaining = limit;
  return (cost) => {
    remaining -= cost;
    if (remaining < 0) throw new ExecutionLimitError('trace');
  };
}

/** The cost of what a trace item keeps besides its variables: its board, call rows, and turtles. */
export function traceItemBaseCost(item: TraceItem): number {
  return item.board.length + TRACE_NODE_COST * (item.callLines.length + item.turtles.length * 4 + 1);
}

/** The cost of trace data: its text, plus a node's cost for each object. */
export function traceCost(data: unknown): number {
  if (typeof data !== 'object' || data === null) return String(data).length;
  let cost = TRACE_NODE_COST;
  for (const [key, child] of Object.entries(data)) cost += key.length + traceCost(child);
  return cost;
}

function referenceVarsCost(referenceVars: Record<string, DisplayNode>): number {
  let cost = TRACE_NODE_COST;
  for (const [name, node] of Object.entries(referenceVars)) cost += name.length + displayNodeCost(node);
  return cost;
}

function displayNodeCost(node: DisplayNode): number {
  if (node.kind === 'value') return traceCost(node);
  // Charge the node and its entries container without counting each [key, child] tuple as an extra node.
  let cost = TRACE_NODE_COST * 2 + 'kind'.length + node.kind.length + 'entries'.length;
  for (const [key, child] of node.entries) cost += key.length + displayNodeCost(child);
  return cost;
}

/** Collects the trace items of a model program, starting with its state before it runs. */
export class TraceRecorder<F extends TracedFrame> implements StepRecorder {
  readonly traceItems: TraceItem[];
  /** The variables each frame on the stack showed when the last step was recorded. */
  private readonly varsAtLastStep = new WeakMap<F, Record<string, unknown>>();

  constructor(
    private readonly runtime: TracedRuntime<F>,
    private readonly frames: FrameReader<F>
  ) {
    this.traceItems = [
      { line: 0, callLines: [], vars: {}, referenceVars: {}, turtles: [], board: runtime.world.boardText() },
    ];
  }

  /** Records the state after the statement at `row`, unless an atomic method is running. */
  record(row: number): boolean {
    const { frames, world } = this.runtime;
    if (frames.some((frame) => this.frames.isAtomic(frame))) return false;
    if (this.traceItems.length >= MAX_TRACE_ITEMS) throw new ExecutionLimitError('trace');
    this.runtime.collectGarbage();
    const current = this.currentFrame();
    const variables = this.frames.variablesOf(current);
    const item: TraceItem = {
      line: row + 1,
      callLines: frames
        .slice(1)
        .flatMap((frame) =>
          frame.callRow === undefined || this.frames.hidesCallRow?.(frame) ? [] : [frame.callRow + 1]
        ),
      ...variables,
      turtles: world.turtleTraces(),
      board: world.boardText(),
    };
    this.traceItems.push(this.frames.recordItem?.(item) ?? item);
    const reuseCurrent = !this.frames.recordItem || this.frames.scalarVarsOf !== undefined;
    for (const frame of frames) {
      const vars = frame === current && reuseCurrent ? this.stateVariables(variables) : this.stateOf(frame);
      this.varsAtLastStep.set(frame, vars);
    }
    return true;
  }

  /**
   * Whether the turtles, the board, and the running frame's variables are as they were at the last step. A frame that
   * has shown no step yet has no variables learners saw, so only the turtles and the board count for it.
   */
  showsState(): boolean {
    this.runtime.collectGarbage();
    const last = this.traceItems.at(-1) as TraceItem;
    const frame = this.currentFrame();
    return this.matchesState(last, frame, this.varsAtLastStep.get(frame));
  }

  captureState(): () => boolean {
    const { frames, world } = this.runtime;
    const expected = { board: world.boardText(), turtles: world.turtleTraces() };
    const variables = new WeakMap<F, Record<string, unknown>>();
    for (const frame of frames) variables.set(frame, this.stateOf(frame));
    return () => {
      const frame = this.currentFrame();
      return this.matchesState(expected, frame, variables.get(frame));
    };
  }

  private currentFrame(): F {
    const { frames } = this.runtime;
    return (this.frames.currentFrame?.(frames) ?? frames.at(-1)) as F;
  }

  private matchesState(
    expected: Pick<TraceItem, 'board' | 'turtles'>,
    frame: F,
    shownVars: Record<string, unknown> | undefined
  ): boolean {
    const { world } = this.runtime;
    return (
      expected.board === world.boardText() &&
      isEqual(expected.turtles, world.turtleTraces()) &&
      (shownVars === undefined || sameVariables(shownVars, this.stateOf(frame), this.frames.ignoreStateVariable))
    );
  }

  private stateVariables(variables: TraceVariables): Record<string, unknown> {
    return this.frames.stateVariables?.(variables) ?? variables.vars;
  }

  private stateOf(frame: F): Record<string, unknown> {
    return this.frames.scalarVarsOf?.(frame) ?? this.stateVariables(this.frames.variablesOf(frame));
  }
}

function sameVariables(a: Record<string, unknown>, b: Record<string, unknown>, ignore?: IgnoreStateVariable): boolean {
  const aNames = comparableNames(a, b, ignore);
  const bNames = comparableNames(b, a, ignore);
  return aNames.length === bNames.length && aNames.every((name) => Object.hasOwn(b, name) && isEqual(a[name], b[name]));
}

function comparableNames(
  variables: Record<string, unknown>,
  other: Record<string, unknown>,
  ignore: IgnoreStateVariable | undefined
): string[] {
  const names = Object.keys(variables);
  return ignore
    ? names.filter((name) => !ignore(variables[name], Object.hasOwn(other, name) ? other[name] : undefined))
    : names;
}
