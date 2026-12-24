// code-gauge-allow-file duplicateLines -- Each problem spells out its own definition, which reads alone and changes alone.
import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES } from './tables';

export const lesson02: SqlLesson = {
  title: '条件で行を絞る',
  topics: "WHERE・比較演算子（=・<>・!=・<・<=・>・>=）・DATE '…'",
  problems: [
    {
      id: 'where-weight-at-least',
      kind: 'chooseTable',
      title: '体重で絞る',
      dialect: 'oracle',
      statement: '動物園の動物の表 animals に、次の SQL を実行します。',
      ...ANIMALS,
      answer: 'SELECT name, weight FROM animals WHERE weight >= 100;',
      mistakes: [
        'SELECT name, weight FROM animals WHERE weight > 100;',
        'SELECT name, weight FROM animals WHERE weight <= 100;',
        'SELECT name, weight FROM animals WHERE weight < 100;',
      ],
    },
    {
      id: 'where-not-western',
      kind: 'chooseTable',
      title: '記号 != の条件',
      dialect: 'oracle',
      statement: '食堂の料理の表 dishes に、次の SQL を実行します。!= は <> と同じ意味です。',
      ...DISHES,
      answer: "SELECT name, kind FROM dishes WHERE kind != '洋食';",
      mistakes: [
        "SELECT name, kind FROM dishes WHERE kind = '洋食';",
        "SELECT name, kind FROM dishes WHERE kind = '和食';",
        'SELECT name, kind FROM dishes;',
      ],
    },
    {
      id: 'where-calories-at-most',
      kind: 'writeSql',
      title: '700 キロカロリー以下の料理',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、カロリー calories が 700 以下の料理の名前 name とカロリー calories を取り出してください。calories が NULL（不明）の料理は、比べても条件に合わないので、結果に入りません。',
      ...DISHES,
      answer: 'SELECT name, calories FROM dishes WHERE calories <= 700;',
    },
    {
      id: 'where-born-before',
      kind: 'writeSql',
      title: '2015 年より前に生まれた動物',
      dialect: 'oracle',
      statement:
        "動物園の動物の表 animals から、誕生日 born_on が 2015 年 1 月 1 日より前の動物の名前 name と誕生日 born_on を取り出してください。日付は DATE '2015-01-01' のように書きます。Oracle の DATE 型は時刻も持つので、結果には 00:00:00 も表示されます。",
      ...ANIMALS,
      answer: "SELECT name, born_on FROM animals WHERE born_on < DATE '2015-01-01';",
    },
    {
      id: 'where-heavier-than-50',
      kind: 'writeSql',
      title: '50 kg より重い動物',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals から、体重 weight が 50 kg より重い動物の、すべての列を取り出してください。体重の単位は kg です。',
      ...ANIMALS,
      answer: 'SELECT * FROM animals WHERE weight > 50;',
    },
  ],
};
