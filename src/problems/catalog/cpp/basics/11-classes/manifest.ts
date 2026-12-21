import { chapter } from '../chapter';
import { problems } from './problems';

export const classes = chapter(problems, {
  id: 'classes',
  title: 'クラスとインスタンス',
  regular: ['useMethod', 'useConstructor', 'useReceiver', 'useAccess', 'useStatic'],
  fillInBlank: ['classUpdate', 'classArguments', 'classReceiver', 'classPrivate', 'classShared'],
  bugFix: ['classCount', 'classSetup', 'classField', 'classRead', 'classNumber'],
  basic: ['oneCounter', 'onePosition', 'oneMeter'],
  applied: ['twoSliders', 'meterBefore', 'sharedSequence', 'twoPositions'],
  advanced: ['meterPair', 'classRelay', 'classWalk'],
});
