import type { SqlLesson } from '../lesson';
import { STUDENTS } from './tables';

export const lesson14: SqlLesson = {
  title: '表を作る',
  topics: 'CREATE TABLE・データ型・PRIMARY KEY・NOT NULL・UNIQUE・DEFAULT・REFERENCES',
  problems: [
    {
      id: 'create-table-default',
      kind: 'chooseTable',
      title: '既定値のある列',
      dialect: 'postgresql',
      statement:
        '生徒の表 students がある所で、次の SQL を実行します。INSERT で値を指定しなかった列には、DEFAULT の値が入ります。',
      ...STUDENTS,
      answer: `CREATE TABLE first_graders (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  club VARCHAR(20) DEFAULT '未定'
);
INSERT INTO first_graders (id, name) SELECT id, name FROM students WHERE grade = 1;`,
      mistakes: [
        `CREATE TABLE first_graders (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  club VARCHAR(20)
);
INSERT INTO first_graders (id, name) SELECT id, name FROM students WHERE grade = 1;`,
        `CREATE TABLE first_graders (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  club VARCHAR(20) DEFAULT '未定'
);
INSERT INTO first_graders (id, name) SELECT id, name FROM students WHERE grade <> 1;`,
        `CREATE TABLE first_graders (
  id INTEGER PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  club VARCHAR(20) DEFAULT '野球部'
);
INSERT INTO first_graders (id, name) SELECT id, name FROM students WHERE grade = 1;`,
      ],
    },
    {
      id: 'create-table-numeric',
      kind: 'chooseTable',
      title: '列の型と値',
      dialect: 'postgresql',
      statement:
        '生徒の表 students がある所で、次の SQL を実行します。NUMERIC(4, 1) は、全体で 4 桁、小数点以下 1 桁の数です。',
      ...STUDENTS,
      answer: `CREATE TABLE points (student_id INTEGER PRIMARY KEY, point NUMERIC(4, 1));
INSERT INTO points SELECT id, grade * 10.37 FROM students;`,
      mistakes: [
        `CREATE TABLE points (student_id INTEGER PRIMARY KEY, point INTEGER);
INSERT INTO points SELECT id, grade * 10.37 FROM students;`,
        `CREATE TABLE points (student_id INTEGER PRIMARY KEY, point NUMERIC(5, 2));
INSERT INTO points SELECT id, grade * 10.37 FROM students;`,
      ],
    },
    {
      id: 'create-table-second-graders',
      kind: 'writeSql',
      title: '2 年生の表',
      dialect: 'postgresql',
      statement:
        '表 second_graders を作り、生徒の表 students から 2 年生（grade が 2）の生徒の id と name を入れてください。second_graders の列は、整数で主キーの id と、20 文字までの文字列で NULL にできない name の 2 つです。',
      ...STUDENTS,
      answer: `CREATE TABLE second_graders (id INTEGER PRIMARY KEY, name VARCHAR(20) NOT NULL);
INSERT INTO second_graders SELECT id, name FROM students WHERE grade = 2;`,
      refusedStatements: [
        "INSERT INTO second_graders VALUES (2, '名前');",
        "INSERT INTO second_graders VALUES (NULL, '名前');",
        'INSERT INTO second_graders VALUES (1000, NULL);',
        "INSERT INTO second_graders VALUES (1000, 'あいうえおかきくけこさしすせそたちつてとな');",
        "UPDATE second_graders SET id = 'あ';",
      ],
    },
    {
      id: 'create-table-subjects',
      kind: 'writeSql',
      title: '科目の表',
      dialect: 'postgresql',
      statement:
        "科目の表 subjects を作り、id が 1 で name が '国語' の行と、id が 2 で name が '数学' の行を入れてください。subjects の列は、整数で主キーの id と、20 文字までの文字列で NULL にできず重複もできない name の 2 つです。",
      ...STUDENTS,
      answer: `CREATE TABLE subjects (id INTEGER PRIMARY KEY, name VARCHAR(20) NOT NULL UNIQUE);
INSERT INTO subjects VALUES (1, '国語'), (2, '数学');`,
      refusedStatements: [
        "INSERT INTO subjects VALUES (1, '英語');",
        "INSERT INTO subjects VALUES (NULL, '英語');",
        'INSERT INTO subjects VALUES (3, NULL);',
        "INSERT INTO subjects VALUES (3, '国語');",
        "INSERT INTO subjects VALUES (3, 'あいうえおかきくけこさしすせそたちつてとな');",
        "UPDATE subjects SET id = 'あ';",
      ],
    },
    {
      id: 'create-table-references',
      kind: 'writeSql',
      title: '生徒を参照する表',
      dialect: 'postgresql',
      statement:
        '点数の表 scores を作り、生徒の表 students のすべての生徒の id を student_id に入れてください。scores の列は、students の id を参照する主キーの student_id と、整数で既定値が 0 の score の 2 つです。score は既定値のままにします。',
      ...STUDENTS,
      answer: `CREATE TABLE scores (student_id INTEGER PRIMARY KEY REFERENCES students (id), score INTEGER DEFAULT 0);
INSERT INTO scores (student_id) SELECT id FROM students;`,
      refusedStatements: [
        'INSERT INTO scores (student_id) VALUES (1);',
        'INSERT INTO scores (student_id) VALUES (NULL);',
        'INSERT INTO scores (student_id) VALUES (1000);',
        "UPDATE scores SET score = 'あ';",
      ],
      checks: ['UPDATE scores SET score = DEFAULT;\nSELECT * FROM scores;'],
      requiredSyntax: [
        {
          // No INSERT may write a 0 as a value, which comes before any FROM, while a 0 in a later clause is fine.
          pattern: String.raw`^(?![\s\S]*\bINSERT\b(?:(?!\bFROM\b)[^;])*(?:[,(]|\bSELECT)\s*0\b)`,
          label: '点数の 0 を書かない INSERT',
        },
      ],
    },
  ],
};
