import { chapter } from '../chapter';
import { problems } from './problems';

export const functions = chapter(problems, {
  id: 'functions',
  title: '関数',
  regular: ['drawCorner', 'drawSteps', 'returnDistance', 'localName', 'nestedCall', 'skipCall'],
  fillInBlank: ['addOffset', 'pickPair', 'useResult', 'localUpdate', 'guardCall'],
  bugFix: ['tripLength', 'scaledInput', 'changedResult', 'localCopy', 'insideCall'],
  basic: ['startAt', 'rowLength', 'takeValue'],
  applied: ['twoCalls', 'moveCount', 'testValue', 'weightedSteps'],
  advanced: ['chainedCalls', 'nestedSteps', 'optionalWalk'],
});
