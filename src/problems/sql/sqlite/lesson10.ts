import type { SqlLesson } from '../lesson';
import { MENUS } from './tables';

const STATEMENT = '食堂の昼のメニューの表 lunch_menu と、夜のメニューの表 dinner_menu に、次の SQL を実行します。';

export const lesson10: SqlLesson = {
  title: '結果を組み合わせる',
  topics: 'UNION・INTERSECT・EXCEPT・組み合わせた結果の並べ替え',
  problems: [
    {
      id: 'except-lunch-only',
      kind: 'chooseTable',
      title: '昼だけの料理',
      dialect: 'sqlite',
      statement: STATEMENT,
      ...MENUS,
      answer: 'SELECT name FROM lunch_menu EXCEPT SELECT name FROM dinner_menu;',
      mistakes: [
        'SELECT name FROM dinner_menu EXCEPT SELECT name FROM lunch_menu;',
        'SELECT name FROM lunch_menu INTERSECT SELECT name FROM dinner_menu;',
        'SELECT name FROM lunch_menu UNION SELECT name FROM dinner_menu;',
      ],
    },
    {
      id: 'union-name-and-price',
      kind: 'chooseTable',
      title: '名前と値段の重複',
      dialect: 'sqlite',
      statement: `${STATEMENT}UNION は、すべての列の値が同じ行だけを 1 つにまとめます。`,
      ...MENUS,
      answer: 'SELECT name, price FROM lunch_menu UNION SELECT name, price FROM dinner_menu;',
      mistakes: [
        'SELECT name, price FROM lunch_menu UNION ALL SELECT name, price FROM dinner_menu;',
        'SELECT name, price FROM lunch_menu INTERSECT SELECT name, price FROM dinner_menu;',
        'SELECT name, price FROM lunch_menu EXCEPT SELECT name, price FROM dinner_menu;',
      ],
    },
    {
      id: 'intersect-both-menus',
      kind: 'writeSql',
      title: '昼も夜も同じ値段の料理',
      dialect: 'sqlite',
      statement:
        '昼のメニューの表 lunch_menu と夜のメニューの表 dinner_menu の両方に、同じ値段で載っている料理の、名前 name と値段 price を取り出してください。',
      ...MENUS,
      answer: 'SELECT name, price FROM lunch_menu INTERSECT SELECT name, price FROM dinner_menu;',
    },
    {
      id: 'except-dinner-only',
      kind: 'writeSql',
      title: '夜だけの料理',
      dialect: 'sqlite',
      statement:
        '夜のメニューの表 dinner_menu に載っていて、昼のメニューの表 lunch_menu には載っていない料理の名前 name を取り出してください。値段だけが違う料理は、どちらにも載っている料理として扱います。',
      ...MENUS,
      answer: 'SELECT name FROM dinner_menu EXCEPT SELECT name FROM lunch_menu;',
    },
    {
      id: 'union-cheapest-three',
      kind: 'writeSql',
      title: '昼と夜を合わせて安い順に 3 つ',
      dialect: 'sqlite',
      statement:
        '昼のメニューの表 lunch_menu と夜のメニューの表 dinner_menu の行を合わせ、値段 price の安い順に 3 行の名前 name と値段 price を取り出してください。名前と値段がどちらも同じ行は、1 行にまとめます。ORDER BY と LIMIT は、2 つ目の SELECT の後に 1 回だけ書くと、合わせた結果の全体に効きます。',
      ...MENUS,
      answer: `SELECT name, price FROM lunch_menu
UNION
SELECT name, price FROM dinner_menu
ORDER BY price LIMIT 3;`,
    },
  ],
};
