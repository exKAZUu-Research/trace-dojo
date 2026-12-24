// code-gauge-allow-file duplicateLines -- Problems are data of one shape, differing only in their SQL and wording.
import type { SqlLesson } from '../lesson';
import { MEMBERS, PRODUCTS } from './tables';

export const lesson05: SqlLesson = {
  title: '計算と関数',
  topics: '算術演算・文字列の連結・LENGTH・COALESCE',
  problems: [
    {
      id: 'arithmetic-stock-value',
      kind: 'chooseTable',
      title: '列どうしの計算',
      dialect: 'postgresql',
      statement: '商品の表 products に、次の SQL を実行します。',
      ...PRODUCTS,
      answer: 'SELECT name, price * stock AS amount FROM products;',
      mistakes: [
        'SELECT name, price + stock AS amount FROM products;',
        'SELECT name, price - stock AS amount FROM products;',
        'SELECT name, price * 2 AS amount FROM products;',
      ],
    },
    {
      id: 'coalesce-email',
      kind: 'chooseTable',
      title: 'NULL を別の値に置き換える',
      dialect: 'postgresql',
      statement:
        '会員の表 members に、次の SQL を実行します。COALESCE は、引数のうち NULL でない最初の値を返す関数です。',
      ...MEMBERS,
      answer: "SELECT name, COALESCE(email, '未登録') AS email FROM members;",
      mistakes: [
        'SELECT name, email FROM members;',
        'SELECT name, COALESCE(email, name) AS email FROM members;',
        "SELECT name, COALESCE('未登録', email) AS email FROM members;",
      ],
    },
    {
      id: 'arithmetic-tax',
      kind: 'writeSql',
      title: '税込み価格',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、商品の名前 name と、価格 price に 1.1 を掛けた税込み価格を、この順に取り出してください。税込み価格の列の名前は tax_included にします。',
      ...PRODUCTS,
      answer: 'SELECT name, price * 1.1 AS tax_included FROM products;',
      columnNames: true,
    },
    {
      id: 'concat-honorific',
      kind: 'writeSql',
      title: '名前に「さん」を付ける',
      dialect: 'postgresql',
      statement:
        '会員の表 members から、名前 name の後ろに「さん」を付けた文字列を取り出してください。文字列は || でつなげます。つなげた列の名前は name にします。',
      ...MEMBERS,
      answer: "SELECT name || 'さん' AS name FROM members;",
      columnNames: true,
    },
    {
      id: 'length-name',
      kind: 'writeSql',
      title: '名前の文字数',
      dialect: 'postgresql',
      statement:
        '商品の表 products から、商品の名前 name と、その文字数を、この順に取り出してください。文字数は LENGTH 関数で求められます。文字数の列の名前は length にします。',
      ...PRODUCTS,
      answer: 'SELECT name, LENGTH(name) AS length FROM products;',
      columnNames: true,
    },
  ],
};
