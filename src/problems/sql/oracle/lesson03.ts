import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES } from './tables';

export const lesson03: SqlLesson = {
  title: '条件を組み合わせる',
  topics: 'AND・OR・かっこ・IN・LIKE・IS NULL・NULL との比較',
  problems: [
    {
      id: 'and-or-parentheses',
      kind: 'chooseTable',
      title: 'かっこの付いた条件',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals に、次の SQL を実行します。AND は OR より先に結び付くので、かっこの有無で意味が変わります。',
      ...ANIMALS,
      answer: "SELECT name FROM animals WHERE (species = 'ゾウ' OR species = 'キリン') AND weight < 1000;",
      mistakes: [
        "SELECT name FROM animals WHERE species = 'ゾウ' OR species = 'キリン' AND weight < 1000;",
        "SELECT name FROM animals WHERE species = 'ゾウ' OR species = 'キリン';",
        'SELECT name FROM animals WHERE weight < 1000;',
      ],
    },
    {
      id: 'not-equal-with-null',
      kind: 'chooseTable',
      title: 'NULL と <>',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals に、次の SQL を実行します。スポンサー sponsor が NULL の動物が、結果に入るかどうかに気を付けましょう。',
      ...ANIMALS,
      answer: "SELECT name, sponsor FROM animals WHERE sponsor <> 'みどり銀行';",
      mistakes: [
        "SELECT name, sponsor FROM animals WHERE sponsor <> 'みどり銀行' OR sponsor IS NULL;",
        "SELECT name, sponsor FROM animals WHERE sponsor = 'みどり銀行';",
        'SELECT name, sponsor FROM animals WHERE sponsor IS NULL;',
      ],
    },
    {
      id: 'in-kinds-and-price',
      kind: 'writeSql',
      title: '手ごろな和食と中華',
      dialect: 'oracle',
      statement:
        "食堂の料理の表 dishes から、種類 kind が '和食' か '中華' で、価格 price が 800 円以下の料理の名前 name、種類 kind、価格 price を、この順に取り出してください。種類の条件には IN を使ってください。",
      ...DISHES,
      answer: "SELECT name, kind, price FROM dishes WHERE kind IN ('和食', '中華') AND price <= 800;",
      requiredSyntax: [{ pattern: String.raw`(?<!\bNOT\s+)\bIN\s*\(`, label: 'IN' }],
    },
    {
      id: 'like-contains-curry',
      kind: 'writeSql',
      title: 'カレーの入った名前',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、名前 name のどこかに「カレー」を含む料理の名前 name と価格 price を、LIKE を使って取り出してください。% は 0 文字以上の任意の文字列を表します。',
      ...DISHES,
      answer: "SELECT name, price FROM dishes WHERE name LIKE '%カレー%';",
      requiredSyntax: [{ pattern: String.raw`\bLIKE\b`, label: 'LIKE' }],
    },
    {
      id: 'unknown-calories',
      kind: 'writeSql',
      title: 'カロリーの分からない料理',
      dialect: 'oracle',
      statement:
        '食堂の料理の表 dishes から、カロリー calories が NULL で、価格 price が 400 円以上の料理の、名前 name と価格 price を取り出してください。',
      ...DISHES,
      answer: 'SELECT name, price FROM dishes WHERE calories IS NULL AND price >= 400;',
    },
  ],
};
