import type { CellColor, ColorChar } from '@/types';

export interface TurtleTrace {
  x: number;
  y: number;
  /** 色を表現する1文字 */
  color: string;
  /** 方向を表現する1文字 */
  dir: string;
}

/** An integer is a bigint only when a number cannot hold it exactly. */
export type TraceScalar = number | bigint | string | boolean | null;

export type DisplayEntry = [string, DisplayNode];

export type DisplayNode =
  /** A value; `verbatim` text, such as a symbol's description, is shown without quotes. */
  | { kind: 'value'; value: TraceScalar; verbatim?: true }
  /** `isPointer` marks a struct that C reaches through a pointer, whose members it writes with `->`. */
  | { kind: 'object' | 'array'; entries: DisplayEntry[]; isPointer?: true };

export interface TraceItem {
  /** The 1-based line of the statement that has just run, or 0 for the state before the program runs. */
  line: number;
  /** The 1-based lines of the calls in progress, outermost first. */
  callLines: number[];
  vars: TraceItemVariable;
  referenceVars: Record<string, DisplayNode>;
  /** The names in `vars` that every function shares, so that a call or a return keeps their values. */
  globalNames?: string[];
  turtles: TurtleTrace[];
  board: string;
}

export type TraceArray = (TraceScalar | TraceArray)[];
export type TraceItemVariable = Record<string, TraceScalar | TraceArray>;

export const charToColor = {
  '#': 'black',
  '.': 'white',
  R: 'red',
  G: 'green',
  B: 'blue',
  Y: 'yellow',
  P: 'purple',
} as const;

export const colorToChar = Object.fromEntries(
  Object.entries(charToColor).map(([char, color]) => [color, char])
) as Record<CellColor, ColorChar>;
