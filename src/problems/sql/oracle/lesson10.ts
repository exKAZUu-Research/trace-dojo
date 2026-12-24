import type { SqlLesson } from '../lesson';
import { SHOPS } from './tables';

const STATEMENT = '東店の商品の表 east_shop と西店の商品の表 west_shop に、次の SQL を実行します。';

export const lesson10: SqlLesson = {
  title: '結果を組み合わせる',
  topics: 'UNION・UNION ALL・INTERSECT・MINUS',
  problems: [
    {
      id: 'union-shops',
      kind: 'chooseTable',
      title: '2 つの店の商品を合わせる',
      dialect: 'oracle',
      statement: `${STATEMENT}商品名と価格の両方が同じ行だけが、同じ行として扱われます。`,
      ...SHOPS,
      answer: 'SELECT item, price FROM east_shop UNION SELECT item, price FROM west_shop;',
      mistakes: [
        'SELECT item, price FROM east_shop UNION ALL SELECT item, price FROM west_shop;',
        'SELECT item, price FROM east_shop INTERSECT SELECT item, price FROM west_shop;',
        'SELECT item, price FROM east_shop MINUS SELECT item, price FROM west_shop;',
      ],
    },
    {
      id: 'minus-shops',
      kind: 'chooseTable',
      title: 'MINUS の結果',
      dialect: 'oracle',
      statement: `${STATEMENT}MINUS は、ほかの DBMS の EXCEPT に当たる、Oracle の昔からの書き方です。`,
      ...SHOPS,
      answer: 'SELECT item FROM east_shop MINUS SELECT item FROM west_shop;',
      mistakes: [
        'SELECT item FROM west_shop MINUS SELECT item FROM east_shop;',
        'SELECT item FROM east_shop INTERSECT SELECT item FROM west_shop;',
        'SELECT item FROM east_shop UNION SELECT item FROM west_shop;',
      ],
    },
    {
      id: 'intersect-same-price',
      kind: 'writeSql',
      title: 'どちらの店でも同じ価格の商品',
      dialect: 'oracle',
      statement:
        '東店の表 east_shop と西店の表 west_shop の両方に、同じ価格で並んでいる商品の、商品名 item と価格 price を取り出してください。',
      ...SHOPS,
      answer: 'SELECT item, price FROM east_shop INTERSECT SELECT item, price FROM west_shop;',
    },
    {
      id: 'minus-west-only',
      kind: 'writeSql',
      title: '西店でしか買えない商品',
      dialect: 'oracle',
      statement: '西店の表 west_shop にあって、東店の表 east_shop にはない商品の、商品名 item を取り出してください。',
      ...SHOPS,
      answer: 'SELECT item FROM west_shop MINUS SELECT item FROM east_shop;',
    },
    {
      id: 'union-cheap-items',
      kind: 'writeSql',
      title: '200 円以下の商品を安い順に',
      dialect: 'oracle',
      statement:
        '東店の表 east_shop と西店の表 west_shop の、どちらかで 200 円以下で売っている商品の、商品名 item と価格 price を、価格の安い順に取り出してください。商品名も価格も同じ行は 1 行にまとめます。組み合わせた結果を並べ替える ORDER BY は、最後に 1 つだけ書きます。',
      ...SHOPS,
      answer: `SELECT item, price FROM east_shop WHERE price <= 200
UNION
SELECT item, price FROM west_shop WHERE price <= 200
ORDER BY price;`,
    },
  ],
};
