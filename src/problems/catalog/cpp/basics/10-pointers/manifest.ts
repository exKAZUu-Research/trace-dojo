import { chapter } from '../chapter';
import { problems } from './problems';

export const pointers = chapter(problems, {
  id: 'pointers',
  title: 'ポインタ',
  regular: ['readAddress', 'writeAddress', 'redirect', 'pointerArgument', 'pointPointer'],
  fillInBlank: ['pointerRead', 'pointerDelta', 'pointerSelect', 'pointerFunction', 'pointerMember'],
  bugFix: ['pointerSource', 'pointerWrite', 'repoint', 'parameterWrite', 'memberWrite'],
  basic: ['readTarget', 'shiftTarget', 'chooseField'],
  applied: ['storeAddress', 'writeThrough', 'changeTwice', 'linkedFields'],
  advanced: ['copiedPointer', 'swapTargets', 'moveByPoint'],
});
