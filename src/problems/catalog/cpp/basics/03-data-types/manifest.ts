import { chapter } from '../chapter';
import { problems } from './problems';

export const dataTypes = chapter(problems, {
  id: 'dataTypes',
  title: '基本データ型',
  regular: ['decimal', 'quotients', 'textSize', 'joinWords', 'digits'],
  fillInBlank: ['decimalSum', 'decimalScale', 'wordSize', 'joinedSize', 'sumDigits'],
  bugFix: ['decimalGap', 'decimalParts', 'wordCopy', 'wordPair', 'textAndNumber'],
  basic: ['fractionDiff', 'fractionWidth', 'copyText'],
  applied: ['twoParts', 'fullName', 'smallMove', 'nameChange'],
  advanced: ['labelTotal', 'widthChange', 'digitChange'],
});
