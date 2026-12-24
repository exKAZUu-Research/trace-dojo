import type { CourseLanguage } from '../courses/manifest';
import type { TurtleTrace } from '../trace';

export type Selector =
  | 'for'
  | 'while'
  | 'if'
  | 'switch'
  | 'arithmeticOperator'
  | 'comparisonOperator'
  | 'logicalOperator'
  | 'assignmentOperator'
  | 'updateOperator'
  | 'literal'
  | 'variableReference'
  | 'declarationKeyword'
  | 'variableDeclaration'
  | 'assignment'
  | 'call'
  | 'construction'
  | 'member'
  | 'array'
  | 'return'
  | 'throw'
  | 'break'
  | 'continue'
  | 'modifier';
export type ChallengeFormat = 'fillInBlank' | 'bugFix';
export const contextualRules = [
  { selector: 'declarationKeyword', context: 'reassignedVariable' },
  { selector: 'call', context: 'argumentList' },
  { selector: 'comparisonOperator', context: 'branchCondition' },
  { selector: 'member', context: 'super' },
] as const satisfies readonly { selector: Selector; context: string }[];

export type GenerationRule = { selector: Selector; context?: never } | (typeof contextualRules)[number];
export type GenerationRules = readonly [GenerationRule, ...GenerationRule[]];
export interface ChallengeTarget {
  finalBoard: string;
  finalTurtles: TurtleTrace[];
}

/** Half-open UTF-16 offsets into canonical source. Identical text at different offsets is a different candidate. */
export interface Candidate {
  start: number;
  end: number;
  replacements: string[];
}
export interface GenerationInput {
  source: string;
  selectors: readonly GenerationRule[];
  format: ChallengeFormat;
  seed: string;
}
export interface GeneratedExercise<T> {
  correctProgram: string;
  displayProgram: string;
  answer?: string;
  range: { start: number; end: number };
  target: T;
}
export interface EvaluationFailure {
  kind: 'compileError' | 'invalid' | 'timeout';
  uncaughtException?: string;
}
export type Evaluation<T> = { kind: 'success'; target: T } | EvaluationFailure;

/** Adapters own syntax and execution. Shared generation never receives parser nodes or language-specific types. */
export interface GenerationAdapter<T> {
  canonicalize: (source: string) => string;
  collect: (source: string, selectors: readonly GenerationRule[]) => Candidate[];
  evaluate: (source: string) => Evaluation<T>;
  acceptsRepairFailure: (failure: EvaluationFailure, original: string, replacement: string) => boolean;
  equals: (left: T, right: T) => boolean;
  /** Whether some edit of a source could change this final state, so that grading against it tests the learner. */
  isJudgeable: (target: T) => boolean;
  /**
   * Programs that reach the target only when the text of `candidate` does not matter, besides the one without that
   * text, which may fail to parse and so make code that never runs look needed.
   */
  neutralize?: (source: string, candidate: Candidate) => string[];
}

export interface MainGenerationInput {
  kind: 'main';
  resampleNumbers?: boolean;
  language: CourseLanguage;
  programTemplate: string;
  format: ChallengeFormat;
  selectors: readonly GenerationRule[];
  seed: string;
}
