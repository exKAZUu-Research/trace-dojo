import { chapter } from '../chapter';
import { problems } from './problems';

export const collections = chapter(problems, {
  id: 'collections',
  title: '辞書・集合',
  regular: ['readMap', 'editMap', 'checkKey', 'visitMap', 'keyTally', 'uniqueKeys'],
  fillInBlank: ['mapPosition', 'mapChange', 'mapTest', 'mapEntries', 'setSearch'],
  bugFix: ['mapLookup', 'mapUpdate', 'mapBranch', 'mapSum', 'setCheck'],
  basic: ['keyReading', 'keyUpdate', 'setMembership'],
  applied: ['deletedKey', 'totalEntries', 'repeatKeys', 'lookupChange'],
  advanced: ['groupTotals', 'chosenScores', 'uniqueWalk'],
});
