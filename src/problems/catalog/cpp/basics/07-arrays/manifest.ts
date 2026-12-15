import { chapter } from '../chapter';
import { problems } from './problems';

export const arrays = chapter(problems, {
  id: 'arrays',
  title: '配列とvector',
  regular: [
    'fixedArray',
    'resizeVector',
    'visitArray',
    'searchVector',
    'arrayTotal',
    'rangeLoop',
    'gridTotal',
    'jaggedTotal',
  ],
  fillInBlank: ['readPosition', 'vectorReplacement', 'findSmall', 'accumulateValues', 'rowCoordinates'],
  bugFix: ['selectCell', 'changeElement', 'findFirst', 'countEntries', 'columnTotal'],
  basic: ['arrayPoint', 'vectorTail', 'updateEntry'],
  applied: ['filteredWalk', 'combinePair', 'searchMark', 'gridChange'],
  advanced: ['pairedValues', 'sumRows', 'traceCommands'],
});
