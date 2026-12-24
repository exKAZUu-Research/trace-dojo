import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES } from './tables';

export const lesson05: SqlLesson = {
  title: '計算と関数',
  topics: 'NVL・TO_CHAR・||・TRUNC・日付の足し算',
  problems: [
    {
      id: 'nvl-sponsor',
      kind: 'chooseTable',
      title: 'NULL を文字に置き換える',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals に、次の SQL を実行します。NVL は、1 つ目の引数が NULL なら 2 つ目の引数を、そうでなければ 1 つ目の引数を返す Oracle の関数です。',
      ...ANIMALS,
      answer: "SELECT name, NVL(sponsor, '募集中') AS sponsor FROM animals;",
      mistakes: [
        'SELECT name, sponsor FROM animals;',
        'SELECT name, NVL(sponsor, name) AS sponsor FROM animals;',
        "SELECT name, NVL('募集中', sponsor) AS sponsor FROM animals;",
      ],
    },
    {
      id: 'to-char-birthday',
      kind: 'chooseTable',
      title: '日付の書式',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals に、次の SQL を実行します。TO_CHAR は、日付を 2 つ目の引数の書式の文字列にします。YYYY は年、MM は月、DD は日です。',
      ...ANIMALS,
      answer: "SELECT name, TO_CHAR(born_on, 'YYYY/MM') AS born FROM animals;",
      mistakes: [
        "SELECT name, TO_CHAR(born_on, 'MM/DD') AS born FROM animals;",
        "SELECT name, TO_CHAR(born_on, 'YYYY/MM/DD') AS born FROM animals;",
        "SELECT name, TO_CHAR(born_on, 'YYYY') AS born FROM animals;",
      ],
    },
    {
      id: 'concat-dish-price',
      kind: 'writeSql',
      title: 'お品書きの 1 行',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、「ラーメン：800円」のように、名前 name、「：」、価格 price、「円」をつないだ文字列を取り出してください。文字列は || でつなげます。Oracle では、数も || でそのままつなげられます。つないだ列の名前は menu_line にします。',
      ...DISHES,
      answer: "SELECT name || '：' || price || '円' AS menu_line FROM dishes;",
      columnNames: true,
    },
    {
      id: 'trunc-takeout-price',
      kind: 'writeSql',
      title: '持ち帰りの税込み価格',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、名前 name と、価格 price に 1.08 を掛けて小数点以下を切り捨てた税込み価格を、この順に取り出してください。切り捨ては TRUNC 関数でできます。税込み価格の列の名前は takeout_price にします。',
      ...DISHES,
      answer: 'SELECT name, TRUNC(price * 1.08) AS takeout_price FROM dishes;',
      columnNames: true,
    },
    {
      id: 'date-plus-days',
      kind: 'writeSql',
      title: '100 日後のお祝い',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals から、名前 name と、誕生日 born_on の 100 日後の日付を、この順に取り出してください。Oracle では、日付に数を足すと、その日数だけ後の日付になります。100 日後の日付の列の名前は party_on にします。',
      ...ANIMALS,
      answer: 'SELECT name, born_on + 100 AS party_on FROM animals;',
      columnNames: true,
    },
  ],
};
