import type { SqlLesson } from '../lesson';
import { EMPLOYEES, MOVIES } from './tables';

export const lesson05: SqlLesson = {
  title: '計算と関数',
  topics: 'DIV・MOD・IFNULL・CONCAT・ROUND・YEAR',
  problems: [
    {
      id: 'div-mod-minutes',
      kind: 'chooseTable',
      title: '分を時間と分に分ける',
      dialect: 'mysql',
      statement:
        '映画の表 movies に、次の SQL を実行します。DIV は割り算の商の整数の部分、MOD は割り算の余りを求めます。',
      ...MOVIES,
      answer: 'SELECT title, minutes DIV 60 AS hours, minutes MOD 60 AS rest FROM movies;',
      mistakes: [
        'SELECT title, minutes / 60 AS hours, minutes MOD 60 AS rest FROM movies;',
        'SELECT title, minutes MOD 60 AS hours, minutes DIV 60 AS rest FROM movies;',
        'SELECT title, minutes DIV 60 AS hours, minutes - 60 AS rest FROM movies;',
      ],
    },
    {
      id: 'ifnull-score',
      kind: 'chooseTable',
      title: 'NULL を 0 に置き換える',
      dialect: 'mysql',
      statement:
        '映画の表 movies に、次の SQL を実行します。IFNULL は、1 つ目の引数が NULL なら 2 つ目の引数を、そうでなければ 1 つ目の引数を返します。',
      ...MOVIES,
      answer: 'SELECT title, IFNULL(score, 0) AS score FROM movies;',
      mistakes: [
        'SELECT title, score FROM movies;',
        'SELECT title, IFNULL(score, minutes) AS score FROM movies;',
        'SELECT title, IFNULL(0, score) AS score FROM movies;',
      ],
    },
    {
      id: 'concat-department-name',
      kind: 'writeSql',
      title: '「営業の青木」と書く',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、「営業の青木」のように、部署 department と名前 name を「の」でつないだ文字列を取り出してください。つないだ列の名前は label にします。MySQL では、文字列を || ではなく CONCAT 関数でつなげます。',
      ...EMPLOYEES,
      answer: "SELECT CONCAT(department, 'の', name) AS label FROM employees;",
      columnNames: true,
    },
    {
      id: 'round-hourly-salary',
      kind: 'writeSql',
      title: '1 時間あたりの給料',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、名前 name と、月給 salary を 160 で割って小数点以下を四捨五入した整数を、この順に取り出してください。四捨五入は ROUND 関数でできます。計算した列の名前は hourly にします。',
      ...EMPLOYEES,
      answer: 'SELECT name, ROUND(salary / 160) AS hourly FROM employees;',
      columnNames: true,
    },
    {
      id: 'year-hired',
      kind: 'writeSql',
      title: '入社した年',
      dialect: 'mysql',
      statement:
        '社員の表 employees から、名前 name と、入社日 hired_on の年を、この順に取り出してください。日付の年は YEAR 関数で求められます。年の列の名前は hired_year にします。',
      ...EMPLOYEES,
      answer: 'SELECT name, YEAR(hired_on) AS hired_year FROM employees;',
      columnNames: true,
    },
  ],
};
