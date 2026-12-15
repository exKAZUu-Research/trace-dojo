import { chapter } from '../chapter';
import { problems } from './problems';

export const objects = chapter(problems, {
  id: 'objects',
  title: '複合データと参照',
  regular: ['pointFields', 'editFields', 'copyPoint', 'sharedPoint', 'passPoint'],
  fillInBlank: ['pointRead', 'pointChange', 'pointCopy', 'pointAlias', 'pointFunction'],
  bugFix: ['pointMembers', 'pointUpdate', 'pointSharing', 'pointIndependence', 'pointParameter'],
  basic: ['markFields', 'cornerChange', 'markSharing'],
  applied: ['offsetPoint', 'pairChanges', 'coordinateSum', 'repeatAdjustment'],
  advanced: ['linkedUpdates', 'recordChanges', 'moveFromPoint'],
});
