import type React from 'react';

export interface LayoutProps {
  children: React.ReactNode;
}

export type LayoutComponent = React.FC<LayoutProps>;

export type ColorChar = '#' | '.' | 'R' | 'B' | 'G' | 'Y' | 'P';
export type CellColor = 'black' | 'white' | 'red' | 'blue' | 'green' | 'yellow' | 'purple';

export interface SelectedCell {
  x: number;
  y: number;
}

export type ProblemType = 'executionResult' | 'step';

/** Problem sessions created before Java challenges moved to exercise sessions may also hold `fillInBlank` or `bugFix`. */
export function isTraceProblemType(problemType: string): problemType is ProblemType {
  return problemType === 'executionResult' || problemType === 'step';
}
