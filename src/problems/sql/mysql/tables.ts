// code-gauge-allow-file duplicateLines -- Each problem set owns its tables, whose values differ.
import type { SqlTables } from '../lesson';

// Each dataset has a salary of exactly 300000 and one of exactly 330000, and no two employees share a salary or a day.
// 青木 has a colleague in the same department, and that department differs between the datasets. The second has days on
// the bounds of the conditions on `hired_on` and 小野田, which tells `LIKE '_田'` from `LIKE '%田'`. The salaries of the
// first average to an integer, as learners work the average out by hand in step mode.
export const EMPLOYEES: SqlTables = {
  schema: `CREATE TABLE employees (
  id INT PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  department VARCHAR(10) NOT NULL,
  salary INT NOT NULL,
  hired_on DATE NOT NULL,
  phone VARCHAR(20)
);`,
  datasets: [
    `INSERT INTO employees VALUES
  (1, '青木', '営業', 280000, '2019-04-01', '03-1111-0001'),
  (2, '石川', '開発', 340000, '2017-10-01', NULL),
  (3, '上田', '開発', 310000, '2021-04-01', '03-1111-0003'),
  (4, '遠藤', '総務', 260000, '2022-07-15', NULL),
  (5, '岡田', '営業', 420000, '2012-04-01', '03-1111-0005'),
  (6, '川口', '開発', 300000, '2023-04-01', '03-1111-0006'),
  (7, '木村', '人事', 330000, '2018-01-10', '03-1111-0007');`,
    `INSERT INTO employees VALUES
  (1, '和田', '総務', 290000, '2018-01-01', NULL),
  (2, '青木', '開発', 330000, '2020-01-01', '03-2222-0002'),
  (3, '小野田', '営業', 300000, '2016-04-01', '03-2222-0003'),
  (4, '島田', '開発', 270000, '2022-10-01', NULL),
  (5, '中川', '広報', 360000, '2014-04-01', '03-2222-0005'),
  (6, '平野', '開発', 315000, '2021-12-31', '03-2222-0006');`,
    `INSERT INTO employees VALUES
  (1, '西村', '営業', 400000, '2010-04-01', '03-3333-0001'),
  (2, '松田', '総務', 300000, '2021-10-01', NULL),
  (3, '青木', '総務', 345000, '2015-04-01', '03-3333-0003'),
  (4, '長谷川', '営業', 265000, '2023-10-01', '03-3333-0004'),
  (5, '森', '開発', 330000, '2018-06-15', NULL),
  (6, '山田', '人事', 285000, '2020-04-01', '03-3333-0006'),
  (7, '吉岡', '営業', 295000, '2017-04-01', '03-3333-0007'),
  (8, '渡部', '開発', 255000, '2024-04-01', NULL);`,
  ],
};

// Each dataset has a movie of exactly 120 minutes, no two movies share a length, and two share a score that others are
// below, so that orders and ranks by the score meet a tie. The second has a score of exactly 80 and a genre whose movies
// average exactly 110 minutes; the others have a genre without a score.
export const MOVIES: SqlTables = {
  schema: `CREATE TABLE movies (
  id INT PRIMARY KEY,
  title VARCHAR(30) NOT NULL,
  genre VARCHAR(10) NOT NULL,
  minutes INT NOT NULL,
  score INT
);`,
  datasets: [
    `INSERT INTO movies VALUES
  (1, '星の旅人', 'SF', 128, 85),
  (2, '夏の手紙', 'ドラマ', 105, 72),
  (3, '笑う探偵', 'コメディ', 94, NULL),
  (4, 'ロボットの朝', 'アニメ', 120, 85),
  (5, '海辺の家', 'ドラマ', 142, 60),
  (6, '小さな魔法', 'アニメ', 88, 90),
  (7, '深海都市', 'SF', 133, NULL);`,
    `INSERT INTO movies VALUES
  (1, '雪の駅', 'ドラマ', 120, 80),
  (2, '月面基地', 'SF', 99, 75),
  (3, 'おかしな家族', 'コメディ', 110, 68),
  (4, '空飛ぶ船', 'アニメ', 84, 91),
  (5, '銀河の歌', 'SF', 151, NULL),
  (6, '最後の授業', 'ドラマ', 126, 75),
  (7, '森の音楽会', '音楽', 107, 62);`,
    `INSERT INTO movies VALUES
  (1, '砂漠の列車', 'ドラマ', 117, 88),
  (2, '時間の扉', 'SF', 139, 79),
  (3, 'にぎやかな島', 'SF', 101, 79),
  (4, '猫の探偵社', 'コメディ', 120, NULL),
  (5, '空の迷路', 'SF', 108, 55),
  (6, '赤い帽子', 'ドラマ', 125, 93),
  (7, '隣の宇宙人', 'コメディ', 92, NULL),
  (8, '春の約束', 'ドラマ', 97, 64);`,
  ],
};

// Each dataset has a guest without a stay and a room without one. MySQL 8.4 ignores `REFERENCES` written on a column, so
// the foreign keys are constraints of the table.
export const HOTEL: SqlTables = {
  schema: `CREATE TABLE guests (
  id INT PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  prefecture VARCHAR(10) NOT NULL
);
CREATE TABLE rooms (
  id INT PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  fee INT NOT NULL
);
CREATE TABLE stays (
  id INT PRIMARY KEY,
  guest_id INT NOT NULL,
  room_id INT NOT NULL,
  nights INT NOT NULL,
  FOREIGN KEY (guest_id) REFERENCES guests (id),
  FOREIGN KEY (room_id) REFERENCES rooms (id)
);`,
  datasets: [
    `INSERT INTO guests VALUES (1, '安藤', '東京都'), (2, '今井', '大阪府'), (3, '内田', '東京都'), (4, '大野', '北海道');
INSERT INTO rooms VALUES (1, '桜の間', 12000), (2, '松の間', 10000), (3, '竹の間', 8000), (4, '離れ', 25000), (5, '梅の間', 9000);
INSERT INTO stays VALUES (1, 1, 2, 1), (2, 2, 1, 2), (3, 1, 4, 2), (4, 3, 2, 3), (5, 2, 3, 1), (6, 1, 1, 1);`,
    `INSERT INTO guests VALUES (1, '加瀬', '福岡県'), (2, '北川', '東京都'), (3, '黒田', '大阪府'), (4, '小池', '大阪府'), (5, '佐伯', '愛知県');
INSERT INTO rooms VALUES (1, '富士', 18000), (2, '筑波', 9500), (3, '阿蘇', 10000), (4, '浅間', 14000);
INSERT INTO stays VALUES (1, 3, 1, 2), (2, 2, 3, 1), (3, 3, 2, 1), (4, 4, 1, 5), (5, 5, 3, 2);`,
    `INSERT INTO guests VALUES (1, '関口', '大阪府'), (2, '高木', '京都府'), (3, '千葉', '東京都');
INSERT INTO rooms VALUES (1, 'ゆり', 7000), (2, 'ばら', 7500), (3, 'すみれ', 11000), (4, 'つばき', 11500), (5, 'もみじ', 30000);
INSERT INTO stays VALUES (1, 1, 5, 1), (2, 2, 1, 3), (3, 2, 3, 2), (4, 1, 2, 2), (5, 2, 3, 1);`,
  ],
};

export const CLUBS: SqlTables = {
  schema: `CREATE TABLE tennis_club (
  name VARCHAR(20) PRIMARY KEY,
  grade INT NOT NULL
);
CREATE TABLE music_club (
  name VARCHAR(20) PRIMARY KEY,
  grade INT NOT NULL
);`,
  datasets: [
    `INSERT INTO tennis_club VALUES ('秋山', 3), ('井口', 2), ('上野', 3), ('江口', 1);
INSERT INTO music_club VALUES ('上野', 3), ('江口', 1), ('太田', 3), ('片山', 2);`,
    `INSERT INTO tennis_club VALUES ('北村', 1), ('久保', 3);
INSERT INTO music_club VALUES ('久保', 3), ('近藤', 3), ('坂口', 2), ('清水', 1);`,
    `INSERT INTO tennis_club VALUES ('須田', 2), ('瀬戸', 3), ('園田', 3), ('立花', 1), ('辻', 2);
INSERT INTO music_club VALUES ('園田', 3), ('辻', 2), ('手塚', 3), ('須田', 2);`,
  ],
};

export const TEAMS: SqlTables = {
  schema: `CREATE TABLE teams (
  id INT PRIMARY KEY,
  name VARCHAR(20) NOT NULL,
  city VARCHAR(10) NOT NULL
);`,
  datasets: [
    `INSERT INTO teams VALUES (1, '青葉クラブ', '東京'), (2, '若草クラブ', '大阪'), (3, '大空クラブ', '東京');`,
    `INSERT INTO teams VALUES (1, '白波クラブ', '福岡'), (2, '朝日クラブ', '東京'), (3, '夕凪クラブ', '東京'), (4, '銀河クラブ', '札幌');`,
    `INSERT INTO teams VALUES (1, '山彦クラブ', '東京'), (2, '虹色クラブ', '名古屋'), (3, '月光クラブ', '東京'), (4, '白鳥クラブ', '名古屋');`,
  ],
};
