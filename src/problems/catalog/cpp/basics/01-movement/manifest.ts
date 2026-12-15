import { chapter } from '../chapter';
import { problems } from './problems';

export const movement = chapter(problems, {
  id: 'movement',
  title: '逐次実行',
  regular: ['forward', 'backtrack', 'turn', 'zigzag', 'square'],
  fillInBlank: ['straight', 'return', 'faceSouth', 'stepRight', 'arch'],
  bugFix: ['advance', 'reverse', 'faceLeft', 'stepLeft', 'stairs'],
  basic: ['longLine', 'retrace', 'halfTurn'],
  applied: ['backwardTurn', 'reverseCorner', 'offsetPath', 'retraceBranch'],
  advanced: ['rectangle', 'crossing', 'twoPaths'],
});
