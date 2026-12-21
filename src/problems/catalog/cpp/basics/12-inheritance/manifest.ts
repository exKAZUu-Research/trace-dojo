import { chapter } from '../chapter';
import { problems } from './problems';

export const inheritance = chapter(problems, {
  id: 'inheritance',
  title: '継承と多態性',
  regular: ['inheritFields', 'inheritMethod', 'overrideDistance', 'baseReference', 'abstractStep'],
  fillInBlank: ['baseUpdate', 'inheritedFields', 'overriddenValue', 'abstractChoice', 'abstractMovement'],
  bugFix: ['derivedCounter', 'derivedPosition', 'overrideCall', 'routeChoice', 'actionOrder'],
  basic: ['sharedCounter', 'inheritedPosition', 'shortRoute'],
  applied: ['counterChoices', 'markerChoice', 'routeSum', 'actionRepeat'],
  advanced: ['markerHistory', 'compareRoute', 'actionSequence'],
});
