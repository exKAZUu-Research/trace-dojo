import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES } from './tables';

export const lesson06: SqlLesson = {
  title: '集計する',
  topics: 'COUNT・COUNT(DISTINCT)・AVG・MAX・ROUND',
  problems: [
    {
      id: 'count-sponsors',
      kind: 'chooseTable',
      title: '値の数と種類の数',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals に、次の SQL を実行します。COUNT に列を渡すと、NULL の行は数えません。DISTINCT を付けると、同じ値は 1 回だけ数えます。',
      ...ANIMALS,
      answer: 'SELECT COUNT(sponsor), COUNT(DISTINCT sponsor) FROM animals;',
      mistakes: [
        'SELECT COUNT(*), COUNT(DISTINCT sponsor) FROM animals;',
        'SELECT COUNT(DISTINCT sponsor), COUNT(sponsor) FROM animals;',
        'SELECT COUNT(*), COUNT(sponsor) FROM animals;',
      ],
    },
    {
      id: 'average-with-null',
      kind: 'chooseTable',
      title: 'NULL のある列の平均',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes に、次の SQL を実行します。AVG は、NULL の行を除いて平均を求めます。NULL を 0 として数えるわけではありません。',
      ...DISHES,
      answer: 'SELECT AVG(calories) FROM dishes;',
      mistakes: [
        'SELECT AVG(NVL(calories, 0)) FROM dishes;',
        'SELECT SUM(calories) FROM dishes;',
        'SELECT MAX(calories) FROM dishes;',
      ],
    },
    {
      id: 'max-weight-without-elephants',
      kind: 'writeSql',
      title: 'ゾウを除いた最大の体重',
      dialect: 'oracle',
      statement:
        "動物園の動物の表 animals で、種類 species が 'ゾウ' ではない動物の、体重 weight の最大値を求めてください。",
      ...ANIMALS,
      answer: "SELECT MAX(weight) FROM animals WHERE species <> 'ゾウ';",
    },
    {
      id: 'round-average-price',
      kind: 'writeSql',
      title: '平均の価格',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes の、価格 price の平均を、小数点以下を四捨五入した整数で求めてください。四捨五入は ROUND 関数でできます。',
      ...DISHES,
      answer: 'SELECT ROUND(AVG(price)) FROM dishes;',
    },
    {
      id: 'count-unsponsored',
      kind: 'writeSql',
      title: 'スポンサーを待つ動物の数',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals で、スポンサー sponsor のいない（sponsor が NULL の）動物の数を求めてください。',
      ...ANIMALS,
      answer: 'SELECT COUNT(*) FROM animals WHERE sponsor IS NULL;',
    },
  ],
};
