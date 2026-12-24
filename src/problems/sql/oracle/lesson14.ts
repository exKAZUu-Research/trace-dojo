import type { SqlLesson } from '../lesson';
import { LINES } from './tables';

export const lesson14: SqlLesson = {
  title: '表を作る',
  topics: 'CREATE TABLE・NUMBER・VARCHAR2・IDENTITY・CHECK・SEQUENCE・ALTER TABLE',
  problems: [
    {
      id: 'create-table-as-select',
      kind: 'chooseTable',
      title: 'SELECT の結果から表を作る',
      dialect: 'oracle',
      statement: '鉄道の路線の表 lines がある所で、次の SQL を実行します。',
      ...LINES,
      answer: "CREATE TABLE red_lines AS SELECT id, name FROM lines WHERE color = '赤';",
      mistakes: [
        "CREATE TABLE red_lines AS SELECT * FROM lines WHERE color = '赤';",
        "CREATE TABLE red_lines AS SELECT id, name FROM lines WHERE color <> '赤';",
        'CREATE TABLE red_lines AS SELECT id, name FROM lines;',
      ],
    },
    {
      id: 'create-sequence',
      kind: 'chooseTable',
      title: 'シーケンスの番号',
      dialect: 'oracle',
      statement:
        '鉄道の路線の表 lines がある所で、次の SQL を実行します。シーケンスは番号を順に作る仕組みで、「名前.NEXTVAL」と書くと、加える行ごとに次の番号を返します。',
      ...LINES,
      answer: `CREATE SEQUENCE ticket_numbers START WITH 100 INCREMENT BY 10;
CREATE TABLE tickets (id NUMBER PRIMARY KEY, label VARCHAR2(20 CHAR));
INSERT INTO tickets VALUES (ticket_numbers.NEXTVAL, '大人');
INSERT INTO tickets VALUES (ticket_numbers.NEXTVAL, '子ども');`,
      mistakes: [
        `CREATE SEQUENCE ticket_numbers START WITH 100;
CREATE TABLE tickets (id NUMBER PRIMARY KEY, label VARCHAR2(20 CHAR));
INSERT INTO tickets VALUES (ticket_numbers.NEXTVAL, '大人');
INSERT INTO tickets VALUES (ticket_numbers.NEXTVAL, '子ども');`,
        `CREATE SEQUENCE ticket_numbers START WITH 110 INCREMENT BY 10;
CREATE TABLE tickets (id NUMBER PRIMARY KEY, label VARCHAR2(20 CHAR));
INSERT INTO tickets VALUES (ticket_numbers.NEXTVAL, '大人');
INSERT INTO tickets VALUES (ticket_numbers.NEXTVAL, '子ども');`,
        `CREATE SEQUENCE ticket_numbers START WITH 10 INCREMENT BY 100;
CREATE TABLE tickets (id NUMBER PRIMARY KEY, label VARCHAR2(20 CHAR));
INSERT INTO tickets VALUES (ticket_numbers.NEXTVAL, '大人');
INSERT INTO tickets VALUES (ticket_numbers.NEXTVAL, '子ども');`,
      ],
    },
    {
      id: 'create-table-identity',
      kind: 'writeSql',
      title: '番号が自動で付く駅の表',
      dialect: 'oracle',
      statement:
        "駅の表 stations を作り、name が '北口'、'市役所前'、'大橋' の 3 行を、この順に入れてください。stations の列は、数で主キーの id と、10 文字までの文字列で NULL にできない name の 2 つです。Oracle では、数の型を NUMBER、10 文字までの文字列の型を VARCHAR2(10 CHAR) と書きます。id は、型の後に GENERATED ALWAYS AS IDENTITY と書いて、自動で番号が入るようにします。",
      ...LINES,
      answer: `CREATE TABLE stations (
  id NUMBER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name VARCHAR2(10 CHAR) NOT NULL
);
INSERT INTO stations (name) VALUES ('北口');
INSERT INTO stations (name) VALUES ('市役所前');
INSERT INTO stations (name) VALUES ('大橋');`,
      refusedStatements: [
        'UPDATE stations SET id = 1;',
        'INSERT INTO stations (name) VALUES (NULL);',
        // Eleven characters in fewer bytes than the ten of the check, so that a limit in bytes fails one of the two.
        "INSERT INTO stations (name) VALUES ('abcdefghijk');",
      ],
      checks: ["INSERT INTO stations (name) VALUES ('あいうえおかきくけこ');\nSELECT * FROM stations;"],
      requiredSyntax: [
        { pattern: String.raw`\bGENERATED\s+ALWAYS\s+AS\s+IDENTITY\b`, label: 'GENERATED ALWAYS AS IDENTITY' },
      ],
    },
    {
      id: 'create-table-check',
      kind: 'writeSql',
      title: '範囲の決まった運賃の表',
      dialect: 'oracle',
      statement:
        '運賃の表 fares を作り、鉄道の路線の表 lines のすべての路線の id を line_id に入れてください。fares の列は、lines の id を参照する主キーの line_id と、数で既定値が 200 の price の 2 つです。price には、CHECK (条件) を付けて、100 より小さい値と 1000 より大きい値が入らないようにします。price は既定値のままにします。',
      ...LINES,
      answer: `CREATE TABLE fares (
  line_id NUMBER PRIMARY KEY REFERENCES lines (id),
  price NUMBER DEFAULT 200 CHECK (price BETWEEN 100 AND 1000)
);
INSERT INTO fares (line_id) SELECT id FROM lines;`,
      refusedStatements: [
        'INSERT INTO fares (line_id) VALUES (1);',
        'INSERT INTO fares (line_id) VALUES (NULL);',
        'INSERT INTO fares (line_id) VALUES (1000);',
        // An INTEGER column rounds these to 99 and 1001, which its CHECK refuses as well.
        'UPDATE fares SET price = 99.4;',
        'UPDATE fares SET price = 1000.6;',
        "UPDATE fares SET price = 'あ';",
      ],
      checks: [
        'UPDATE fares SET price = DEFAULT;\nSELECT * FROM fares;',
        'UPDATE fares SET price = 100;\nSELECT * FROM fares;',
        'UPDATE fares SET price = 1000;\nSELECT * FROM fares;',
      ],
      requiredSyntax: [
        {
          // No INSERT may write a 200 as a value, which comes before any FROM, while a 200 in a later clause is fine.
          pattern: String.raw`^(?![\s\S]*\bINSERT\b(?:(?!\bFROM\b)[^;])*(?:[,(]|\bSELECT)\s*200\b)`,
          label: '運賃の 200 を書かない INSERT',
        },
      ],
    },
    {
      id: 'alter-table-add',
      kind: 'writeSql',
      title: '路線の表に列を足す',
      dialect: 'oracle',
      statement:
        '鉄道の路線の表 lines に、数で NULL にできず、既定値が 0 の列 station_count を加え、id が 1 の路線の station_count だけを 12 に変えてください。Oracle では、ALTER TABLE 表 ADD 列 型 … と書いて列を加えます。既定値の DEFAULT は、NOT NULL より前に書きます。',
      ...LINES,
      answer: `ALTER TABLE lines ADD station_count NUMBER DEFAULT 0 NOT NULL;
UPDATE lines SET station_count = 12 WHERE id = 1;`,
      refusedStatements: ['UPDATE lines SET station_count = NULL;', "UPDATE lines SET station_count = 'あ';"],
      checks: ["INSERT INTO lines (id, name, color) VALUES (100, '新線', '白');\nSELECT * FROM lines;"],
    },
  ],
};
