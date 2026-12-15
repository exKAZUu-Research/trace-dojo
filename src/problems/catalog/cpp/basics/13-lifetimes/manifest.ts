import { chapter } from '../chapter';
import { problems } from './problems';

export const lifetimes = chapter(problems, {
  id: 'lifetimes',
  title: 'オブジェクトの寿命とRAII',
  regular: ['blockExit', 'restoreHeading', 'functionExit', 'nestedExit', 'loopExit'],
  fillInBlank: ['exitMotion', 'scopedCount', 'exitAmount', 'temporaryValue', 'exitOrder'],
  bugFix: ['turnAtEnd', 'adjustAtEnd', 'restoreAtExit', 'countAtExit', 'returnHeading'],
  basic: ['leaveBlock', 'exitStep', 'finishValue'],
  applied: ['repeatBlock', 'insideOutside', 'returnTurn', 'recordLifetime'],
  advanced: ['nestedTurns', 'repeatedCleanup', 'pendingChanges'],
});
