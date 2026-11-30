import type { TurtleTrace } from '../trace';

export const MAX_JAVA_PROGRAM_LENGTH = 20_000;

export function isSameTurtleState(
  expected: { board: string; turtles: TurtleTrace[] },
  actual: { board: string; turtles: TurtleTrace[] }
): boolean {
  return (
    expected.board.trim() === actual.board.trim() &&
    JSON.stringify(turtleStates(expected.turtles)) === JSON.stringify(turtleStates(actual.turtles))
  );
}

/** Sorted because the board shows only where turtles are, not which turtle is which. */
function turtleStates(turtles: TurtleTrace[]): string[] {
  return turtles.map((turtle) => JSON.stringify(pickTurtleTrace(turtle))).toSorted();
}

function pickTurtleTrace({ color, dir, x, y }: TurtleTrace): TurtleTrace {
  return { x, y, color, dir };
}
