import type { SqlLesson } from '../lesson';
import { PLANTS } from './tables';

export const lesson14: SqlLesson = {
  title: '表を作る',
  topics: 'CREATE TABLE・INTEGER PRIMARY KEY・列の型・NOT NULL・CHECK・UNIQUE・DEFAULT',
  problems: [
    {
      id: 'create-table-integer-key',
      kind: 'chooseTable',
      title: '番号が入る主キー',
      dialect: 'sqlite',
      statement:
        '植物の表 plants がある所で、次の SQL を実行します。SQLite では、INTEGER PRIMARY KEY の列は、INSERT で値を指定しないと、表にある最も大きい番号の次の番号が入ります。空の表では、1 から順に入ります。',
      ...PLANTS,
      answer: `CREATE TABLE indoor_plants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);
INSERT INTO indoor_plants (name) SELECT name FROM plants WHERE place = '室内' ORDER BY id;`,
      mistakes: [
        `CREATE TABLE indoor_plants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);
INSERT INTO indoor_plants SELECT id, name FROM plants WHERE place = '室内';`,
        `CREATE TABLE indoor_plants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);
INSERT INTO indoor_plants (name) SELECT name FROM plants WHERE place = '室内' ORDER BY id DESC;`,
        `CREATE TABLE indoor_plants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL
);
INSERT INTO indoor_plants (name) SELECT name FROM plants WHERE place <> '室内' ORDER BY id;`,
      ],
    },
    {
      id: 'create-table-typeof',
      kind: 'chooseTable',
      title: '列の型と違う値',
      dialect: 'sqlite',
      statement:
        "植物の表 plants がある所で、次の SQL を実行します。SQLite では、INTEGER の列に文字列も入れられます。'30' のように整数に直せる文字列は整数になり、直せない文字列は文字列のまま入ります。TYPEOF は、値の型の名前を返す関数です。",
      ...PLANTS,
      answer: `CREATE TABLE heights (plant_id INTEGER PRIMARY KEY, height INTEGER);
INSERT INTO heights SELECT id, IIF(place = '室内', '30', '不明') FROM plants;
SELECT plant_id, TYPEOF(height) FROM heights;`,
      mistakes: [
        `CREATE TABLE heights (plant_id INTEGER PRIMARY KEY, height TEXT);
INSERT INTO heights SELECT id, IIF(place = '室内', '30', '不明') FROM plants;
SELECT plant_id, TYPEOF(height) FROM heights;`,
        `CREATE TABLE heights (plant_id INTEGER PRIMARY KEY, height INTEGER);
INSERT INTO heights SELECT id, IIF(place = '室内', '不明', '30') FROM plants;
SELECT plant_id, TYPEOF(height) FROM heights;`,
        `CREATE TABLE heights (plant_id INTEGER PRIMARY KEY, height INTEGER);
INSERT INTO heights SELECT id, IIF(place = '室内', '30', NULL) FROM plants;
SELECT plant_id, TYPEOF(height) FROM heights;`,
      ],
    },
    {
      id: 'create-table-pots',
      kind: 'writeSql',
      title: '鉢の大きさの表',
      dialect: 'sqlite',
      statement:
        '鉢の表 pots を作り、id が 1 で size が 12 の行と、id が 2 で size が 18 の行を入れてください。pots の列は、整数で主キーの id（INTEGER PRIMARY KEY）と、型が INTEGER で NULL にできず、size > 0 という条件に合う値だけを入れられる size の 2 つです。条件は、列の最後に CHECK (条件) と書きます。',
      ...PLANTS,
      answer: `CREATE TABLE pots (id INTEGER PRIMARY KEY, size INTEGER NOT NULL CHECK (size > 0));
INSERT INTO pots VALUES (1, 12), (2, 18);`,
      refusedStatements: [
        'INSERT INTO pots VALUES (1, 15);',
        'INSERT INTO pots VALUES (3, NULL);',
        'INSERT INTO pots VALUES (3, 0);',
        'INSERT INTO pots VALUES (3, -5);',
      ],
      checks: [
        // Only a column of exactly INTEGER PRIMARY KEY gets a number here. A `size` of TEXT, REAL, or no type stores '1'
        // otherwise than INTEGER does.
        "INSERT INTO pots (size) VALUES ('1');\nSELECT id, size, TYPEOF(size) FROM pots;",
      ],
    },
    {
      id: 'create-table-wishes',
      kind: 'writeSql',
      title: '欲しい植物の表',
      dialect: 'sqlite',
      statement:
        "欲しい植物の表 wishes を作り、name が 'オリーブ' の行と 'ラベンダー' の行を、この順に入れてください。wishes の列は、整数で主キーの id（INTEGER PRIMARY KEY）、文字列（TEXT）で NULL にできず重複もできない name、整数で NULL にできず既定値が 0 の price の 3 つです。INSERT では name だけを指定し、id には自動で入る番号を、price には既定値を使います。",
      ...PLANTS,
      answer: `CREATE TABLE wishes (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  price INTEGER NOT NULL DEFAULT 0
);
INSERT INTO wishes (name) VALUES ('オリーブ'), ('ラベンダー');`,
      refusedStatements: [
        "INSERT INTO wishes (id, name) VALUES (1, 'もみじ');",
        'INSERT INTO wishes (name) VALUES (NULL);',
        "INSERT INTO wishes (name) VALUES ('オリーブ');",
        "INSERT INTO wishes (name, price) VALUES ('もみじ', NULL);",
      ],
      requiredSyntax: [
        {
          // Every INSERT into the table, so that none writes an ID or a price out.
          pattern: String.raw`^(?![\s\S]*\bINTO\s+WISHES\b(?!\s*\(\s*NAME\s*\)))[\s\S]*\bINTO\s+WISHES\b`,
          label: 'name だけを指定した INSERT',
        },
      ],
      checks: [
        "INSERT INTO wishes (name) VALUES ('もみじ');\nSELECT * FROM wishes;",
        "INSERT INTO wishes (name, price) VALUES (123, '45');\nSELECT TYPEOF(name), TYPEOF(price) FROM wishes;",
      ],
    },
    {
      id: 'create-table-unique-pair',
      kind: 'writeSql',
      title: '水やりの記録の表',
      dialect: 'sqlite',
      statement:
        "水やりの記録の表 waterings を作り、植物の表 plants の置き場所 place が '室内' の植物の id を plant_id に、'2026-04-01' を watered_on に入れてください。waterings の列は、整数で NULL にできない plant_id と、文字列（TEXT）で NULL にできない watered_on の 2 つです。同じ植物の同じ日の記録は、2 つ以上入れられないようにします。列の組の重複は、列の後に UNIQUE (列, 列) と書くと禁止できます。",
      ...PLANTS,
      answer: `CREATE TABLE waterings (
  plant_id INTEGER NOT NULL,
  watered_on TEXT NOT NULL,
  UNIQUE (plant_id, watered_on)
);
INSERT INTO waterings SELECT id, '2026-04-01' FROM plants WHERE place = '室内';`,
      refusedStatements: [
        "INSERT INTO waterings VALUES (1, '2026-04-01');",
        "INSERT INTO waterings VALUES (NULL, '2026-04-02');",
        'INSERT INTO waterings VALUES (1, NULL);',
      ],
      checks: [
        // A constraint on one of the columns alone also refuses the same pair, but refuses these rows too.
        "INSERT INTO waterings VALUES (1, '2026-04-02'), (2, '2026-04-01');\nSELECT * FROM waterings;",
        "INSERT INTO waterings VALUES ('4', 20260401);\nSELECT TYPEOF(plant_id), TYPEOF(watered_on) FROM waterings;",
      ],
    },
  ],
};
