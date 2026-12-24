import type { SqlLesson } from '../lesson';
import { TEAMS } from './tables';

export const lesson14: SqlLesson = {
  title: '表を作る',
  topics: 'CREATE TABLE・AUTO_INCREMENT・BOOLEAN・NOT NULL・DEFAULT・複数の列の主キー・FOREIGN KEY',
  problems: [
    {
      id: 'create-table-auto-increment',
      kind: 'chooseTable',
      title: '自動で振られる番号',
      dialect: 'mysql',
      statement:
        'チームの表 teams がある所で、次の SQL を実行します。AUTO_INCREMENT の列は、INSERT で値を指定しないと、1 から順に番号が入ります。',
      ...TEAMS,
      answer: `CREATE TABLE entries (
  id INT PRIMARY KEY AUTO_INCREMENT,
  team VARCHAR(20) NOT NULL
);
INSERT INTO entries (team) SELECT name FROM teams WHERE city = '東京' ORDER BY id;`,
      mistakes: [
        `CREATE TABLE entries (
  id INT PRIMARY KEY,
  team VARCHAR(20) NOT NULL
);
INSERT INTO entries SELECT id, name FROM teams WHERE city = '東京';`,
        `CREATE TABLE entries (
  id INT PRIMARY KEY AUTO_INCREMENT,
  team VARCHAR(20) NOT NULL
);
INSERT INTO entries (team) SELECT name FROM teams WHERE city = '東京' ORDER BY id DESC;`,
        `CREATE TABLE entries (
  id INT PRIMARY KEY AUTO_INCREMENT,
  team VARCHAR(20) NOT NULL
);
INSERT INTO entries (team) SELECT name FROM teams WHERE city <> '東京' ORDER BY id;`,
      ],
    },
    {
      id: 'create-table-boolean',
      kind: 'chooseTable',
      title: '真偽値の列',
      dialect: 'mysql',
      statement:
        "チームの表 teams がある所で、次の SQL を実行します。MySQL の BOOLEAN は小さい整数の型で、真を 1、偽を 0 として入れます。city = '東京' のような条件の値も、1 か 0 です。",
      ...TEAMS,
      answer: `CREATE TABLE locations (team_id INT PRIMARY KEY, in_tokyo BOOLEAN);
INSERT INTO locations SELECT id, city = '東京' FROM teams;`,
      mistakes: [
        `CREATE TABLE locations (team_id INT PRIMARY KEY, in_tokyo BOOLEAN);
INSERT INTO locations SELECT id, city <> '東京' FROM teams;`,
        `CREATE TABLE locations (team_id INT PRIMARY KEY, in_tokyo VARCHAR(10));
INSERT INTO locations SELECT id, IF(city = '東京', 'TRUE', 'FALSE') FROM teams;`,
        `CREATE TABLE locations (team_id INT PRIMARY KEY, in_tokyo VARCHAR(10));
INSERT INTO locations SELECT id, city FROM teams;`,
      ],
    },
    {
      id: 'create-table-players',
      kind: 'writeSql',
      title: '番号が自動で付く選手の表',
      dialect: 'mysql',
      statement:
        "選手の表 players を作り、name が '佐野'、'関'、'土屋' の 3 行を、この順に入れてください。players の列は、整数で主キーの id と、10 文字までの文字列で NULL にできない name の 2 つです。id は AUTO_INCREMENT を付けて、自動で番号が入るようにします。",
      ...TEAMS,
      answer: `CREATE TABLE players (id INT PRIMARY KEY AUTO_INCREMENT, name VARCHAR(10) NOT NULL);
INSERT INTO players (name) VALUES ('佐野'), ('関'), ('土屋');`,
      refusedStatements: [
        "INSERT INTO players VALUES (1, '別人');",
        'INSERT INTO players (name) VALUES (NULL);',
        "INSERT INTO players (name) VALUES ('あいうえおかきくけこさ');",
      ],
      checks: ["INSERT INTO players (name) VALUES ('あいうえおかきくけこ');\nSELECT * FROM players;"],
    },
    {
      id: 'create-table-season-points',
      kind: 'writeSql',
      title: '年ごとの勝ち点の表',
      dialect: 'mysql',
      statement:
        '勝ち点の表 season_points を作り、チームの表 teams のすべてのチームの id を team_id に、2026 を season に入れてください。season_points の列は、整数の team_id、整数の season と、整数で NULL にできず既定値が 0 の point の 3 つで、主キーは team_id と season の組にします。複数の列の主キーは、列の後に PRIMARY KEY (列, 列) と書きます。point は既定値のままにします。',
      ...TEAMS,
      answer: `CREATE TABLE season_points (
  team_id INT,
  season INT,
  point INT NOT NULL DEFAULT 0,
  PRIMARY KEY (team_id, season)
);
INSERT INTO season_points (team_id, season) SELECT id, 2026 FROM teams;`,
      refusedStatements: [
        'INSERT INTO season_points (team_id, season) VALUES (1, 2026);',
        'INSERT INTO season_points (team_id, season) VALUES (NULL, 2027);',
        'INSERT INTO season_points (team_id, season) VALUES (1, NULL);',
        'INSERT INTO season_points VALUES (1, 2027, NULL);',
        "UPDATE season_points SET point = 'あ';",
      ],
      checks: ['INSERT INTO season_points (team_id, season) VALUES (1, 2027);\nSELECT * FROM season_points;'],
      requiredSyntax: [
        {
          // No INSERT may write a 0 as a value, which comes before any FROM, while a 0 in a later clause is fine.
          pattern: String.raw`^(?![\s\S]*\bINSERT\b(?:(?!\bFROM\b)[^;])*(?:[,(]|\bSELECT)\s*0\b)`,
          label: '勝ち点の 0 を書かない INSERT',
        },
      ],
    },
    {
      id: 'create-table-foreign-key',
      kind: 'writeSql',
      title: 'チームを参照する監督の表',
      dialect: 'mysql',
      statement:
        "監督の表 coaches を作り、id が 1、name が '今村'、team_id が 1 の行と、id が 2、name が '原口'、team_id が 2 の行を入れてください。coaches の列は、整数で主キーの id、20 文字までの文字列で NULL にできない name、整数で teams の id を参照する外部キーの team_id の 3 つです。MySQL 8.4 では、列の後に直接書いた REFERENCES は無視されるため、列をすべて書いた後に FOREIGN KEY (列) REFERENCES 表 (列) と書きます。",
      ...TEAMS,
      answer: `CREATE TABLE coaches (
  id INT PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  team_id INT,
  FOREIGN KEY (team_id) REFERENCES teams (id)
);
INSERT INTO coaches VALUES (1, '今村', 1), (2, '原口', 2);`,
      refusedStatements: [
        "INSERT INTO coaches VALUES (1, '別人', 1);",
        'INSERT INTO coaches VALUES (3, NULL, 1);',
        "INSERT INTO coaches VALUES (3, 'あいうえおかきくけこさしすせそたちつてとな', 1);",
        "INSERT INTO coaches VALUES (3, '別人', 1000);",
      ],
      checks: [
        // No coach has the ID of the team, which a foreign key to coaches itself would need.
        "INSERT INTO coaches VALUES (4, 'あいうえおかきくけこさしすせそたちつてと', 3);\nSELECT * FROM coaches;",
      ],
    },
  ],
};
