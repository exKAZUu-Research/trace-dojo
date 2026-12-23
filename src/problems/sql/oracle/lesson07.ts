import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES } from './tables';

export const lesson07: SqlLesson = {
  title: 'グループごとに集計する',
  topics: 'GROUP BY・HAVING・LISTAGG・EXTRACT',
  problems: [
    {
      id: 'group-by-heaviest',
      kind: 'chooseTable',
      title: '種類ごとの集計',
      dialect: 'oracle',
      statement: '動物園の動物の表 animals に、次の SQL を実行します。',
      ...ANIMALS,
      answer: 'SELECT species, MAX(weight) FROM animals GROUP BY species;',
      mistakes: [
        'SELECT species, SUM(weight) FROM animals GROUP BY species;',
        'SELECT species, MIN(weight) FROM animals GROUP BY species;',
        'SELECT species, COUNT(*) FROM animals GROUP BY species;',
      ],
    },
    {
      id: 'listagg-dish-names',
      kind: 'chooseTable',
      title: 'グループの名前をつなげる',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes に、次の SQL を実行します。LISTAGG は、グループの値を、WITHIN GROUP の ORDER BY の順に、2 つ目の引数で区切ってつなげる集約関数です。',
      ...DISHES,
      answer: `SELECT kind, LISTAGG(name, '・') WITHIN GROUP (ORDER BY price) AS names
FROM dishes GROUP BY kind;`,
      mistakes: [
        `SELECT kind, LISTAGG(name, '・') WITHIN GROUP (ORDER BY price DESC) AS names
FROM dishes GROUP BY kind;`,
        'SELECT kind, MIN(name) AS names FROM dishes GROUP BY kind;',
        'SELECT kind, COUNT(name) AS names FROM dishes GROUP BY kind;',
      ],
    },
    {
      id: 'group-by-birth-year',
      kind: 'writeSql',
      title: '生まれた年ごとの頭数',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals から、誕生日 born_on の年ごとに、年と動物の数を取り出してください。日付の年は EXTRACT(YEAR FROM 列) で求められ、GROUP BY にも同じ式を書けます。年の列の名前は birth_year、動物の数の列の名前は total にします。',
      ...ANIMALS,
      answer: `SELECT EXTRACT(YEAR FROM born_on) AS birth_year, COUNT(*) AS total
FROM animals GROUP BY EXTRACT(YEAR FROM born_on);`,
      columnNames: true,
    },
    {
      id: 'group-by-price-range',
      kind: 'writeSql',
      title: '種類ごとの価格の幅',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、種類 kind ごとに、種類、価格 price の最小値、価格の最大値を、この順に取り出してください。',
      ...DISHES,
      answer: 'SELECT kind, MIN(price), MAX(price) FROM dishes GROUP BY kind;',
    },
    {
      id: 'having-average-price',
      kind: 'writeSql',
      title: '平均が 800 円以下の種類',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、価格 price の平均が 800 円以下の種類 kind について、種類と価格の平均を取り出してください。',
      ...DISHES,
      answer: 'SELECT kind, AVG(price) FROM dishes GROUP BY kind HAVING AVG(price) <= 800;',
    },
  ],
};
