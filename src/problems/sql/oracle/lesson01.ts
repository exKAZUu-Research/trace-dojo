import type { SqlLesson } from '../lesson';
import { ANIMALS, DISHES } from './tables';

export const lesson01: SqlLesson = {
  title: '表から列を取り出す',
  topics: 'SELECT・FROM・*・列の別名・" で囲む名前',
  problems: [
    {
      id: 'animal-names-species',
      kind: 'chooseTable',
      title: '名前と種類',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals に、次の SQL を実行します。Oracle は、" で囲まずに書いた表や列の名前を大文字にして扱うので、結果の列の名前は NAME のように大文字で表示されます。',
      ...ANIMALS,
      answer: 'SELECT name, species FROM animals;',
      mistakes: ['SELECT * FROM animals;', 'SELECT species, name FROM animals;', 'SELECT name, sponsor FROM animals;'],
    },
    {
      id: 'dish-aliases',
      kind: 'chooseTable',
      title: 'メニューらしい列の名前',
      dialect: 'oracle',
      statement: '食堂の料理の表 dishes に、列に別の名前を付ける次の SQL を実行します。',
      ...DISHES,
      answer: 'SELECT name AS 料理, price AS 値段 FROM dishes;',
      columnNames: true,
      mistakes: [
        'SELECT name, price FROM dishes;',
        'SELECT price AS 料理, name AS 値段 FROM dishes;',
        'SELECT name AS 料理, calories AS 値段 FROM dishes;',
      ],
    },
    {
      id: 'dish-all-columns',
      kind: 'writeSql',
      title: '料理の表のすべて',
      dialect: 'oracle',
      statement: '食堂の料理の表 dishes から、すべての列を取り出してください。',
      ...DISHES,
      answer: 'SELECT * FROM dishes;',
    },
    {
      id: 'animal-three-columns',
      kind: 'writeSql',
      title: '種類・名前・体重',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals から、種類 species、名前 name、体重 weight を、この順に取り出してください。SQL の中の名前は、大文字でも小文字でも書けます。',
      ...ANIMALS,
      answer: 'SELECT species, name, weight FROM animals;',
    },
    {
      id: 'animal-quoted-aliases',
      kind: 'writeSql',
      title: '小文字と空白の列名',
      dialect: 'oracle',
      statement:
        '動物園の動物の表 animals から、名前 name を「animal name」、誕生日 born_on を「born on」という列名にして、この順に取り出してください。Oracle では、小文字や空白を含む名前を、そのまま使うには " で囲みます。',
      ...ANIMALS,
      answer: 'SELECT name AS "animal name", born_on AS "born on" FROM animals;',
      columnNames: true,
    },
  ],
};
