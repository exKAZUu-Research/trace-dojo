// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES } from './tables';

export const lesson04: SqlLesson = {
  title: '並べ替えと件数',
  topics: 'ORDER BY・NULLS LAST・FETCH FIRST・OFFSET・DISTINCT',
  problems: [
    {
      id: 'order-by-calories-desc',
      kind: 'chooseTable',
      title: '降順と NULL',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes に、次の SQL を実行します。Oracle は、並べ替えるときに NULL をどの値よりも大きいものとして扱います。',
      ...DISHES,
      answer: 'SELECT name, calories FROM dishes ORDER BY calories DESC, id;',
      mistakes: [
        'SELECT name, calories FROM dishes ORDER BY calories DESC NULLS LAST, id;',
        'SELECT name, calories FROM dishes ORDER BY calories, id;',
        'SELECT name, calories FROM dishes WHERE calories IS NOT NULL ORDER BY calories DESC, id;',
      ],
    },
    {
      id: 'fetch-first-three',
      kind: 'chooseTable',
      title: '並べ替えて件数を絞る',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals に、次の SQL を実行します。Oracle には LIMIT がなく、取り出す行の数を FETCH FIRST で決めます。',
      ...ANIMALS,
      answer: 'SELECT name, weight FROM animals ORDER BY weight FETCH FIRST 3 ROWS ONLY;',
      mistakes: [
        'SELECT name, weight FROM animals ORDER BY weight DESC FETCH FIRST 3 ROWS ONLY;',
        'SELECT name, weight FROM animals ORDER BY weight;',
        'SELECT name, weight FROM animals ORDER BY weight OFFSET 1 ROWS FETCH NEXT 3 ROWS ONLY;',
      ],
    },
    {
      id: 'order-by-nulls-last',
      kind: 'writeSql',
      title: '不明な料理は最後に',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、名前 name、カロリー calories、価格 price を、この列の順に、カロリーの高い順に取り出してください。カロリーが同じ料理は価格の安い順にし、カロリーが NULL の料理は最後に（ここでも価格の安い順に）並べます。並べ替えの列の後に NULLS LAST と書くと、NULL が最後になります。',
      ...DISHES,
      answer: 'SELECT name, calories, price FROM dishes ORDER BY calories DESC NULLS LAST, price;',
    },
    {
      id: 'offset-fetch-dishes',
      kind: 'writeSql',
      title: '価格の 3 位から 5 位',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes の料理を価格 price の高い順に並べ、3 番目から 5 番目までの 3 つの料理の名前 name と価格 price を取り出してください。ORDER BY の後に OFFSET 飛ばす行数 ROWS FETCH NEXT 取り出す行数 ROWS ONLY と書きます。',
      ...DISHES,
      answer: 'SELECT name, price FROM dishes ORDER BY price DESC OFFSET 2 ROWS FETCH NEXT 3 ROWS ONLY;',
    },
    {
      id: 'distinct-sponsored-species',
      kind: 'writeSql',
      title: 'スポンサーのいる動物の種類',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals から、スポンサー sponsor のいる（sponsor が NULL でない）動物の種類 species を、重複なしで取り出してください。',
      ...ANIMALS,
      answer: 'SELECT DISTINCT species FROM animals WHERE sponsor IS NOT NULL;',
    },
  ],
};
