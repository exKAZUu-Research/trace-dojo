import { defineLecture, mainItemsFor } from '../../../../courses/manifest';
import { problems } from './problems';

const { regular, fillInBlank, bugFix } = mainItemsFor(problems);
const basic = ['pickCoordinates', 'useCount', 'replaceValue'] as const;
const applied = ['removeFirst', 'findLimit', 'sumSelected', 'tableValues'] as const;
const advanced = ['pairedArrays', 'jaggedTotal', 'sumUntil'] as const;
const challenges = [...basic, ...applied, ...advanced];

export const arrays = defineLecture({
  id: 'arrays',
  title: '配列・リスト',
  problems,
  main: [
    regular('readArray'),
    regular('editArray'),
    regular('resizeList'),
    regular('visitElements'),
    regular('findValue'),
    regular('sumValues'),
    regular('readGrid'),
    regular('readRows'),
    fillInBlank('readElement'),
    fillInBlank('appendValue'),
    fillInBlank('visitAll'),
    fillInBlank('findMatch'),
    fillInBlank('sumElements'),
    bugFix('pickElement'),
    bugFix('setElement'),
    bugFix('searchArray'),
    bugFix('combineElements'),
    bugFix('pickCell'),
  ],
  challenge: { regular: challenges, fillInBlank: challenges, bugFix: challenges },
});
