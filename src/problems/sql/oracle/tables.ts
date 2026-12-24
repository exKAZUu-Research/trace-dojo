// code-gauge-allow-file duplicateLines -- Each problem set owns its tables, whose values differ.
import type { SqlTables } from '../lesson';

// Each dataset has ハナ, who is neither the oldest nor the youngest, and species with several animals. No two animals of a
// dataset share a weight or a birthday. The values on the bounds of the problems' conditions are 100 kg in every
// dataset, and 50 kg (without a sponsor), 1000 kg, and 2015-01-01 in the second.
export const ANIMALS: SqlTables = {
  schema: `CREATE TABLE animals (
  id NUMBER PRIMARY KEY,
  name VARCHAR2(20 CHAR) NOT NULL,
  species VARCHAR2(20 CHAR) NOT NULL,
  weight NUMBER(5, 1) NOT NULL,
  born_on DATE NOT NULL,
  sponsor VARCHAR2(20 CHAR)
);`,
  datasets: [
    `INSERT INTO animals VALUES
  (1, 'ハナ', 'ゾウ', 2800, DATE '2011-05-10', 'みどり銀行'),
  (2, 'モモ', 'サル', 8.5, DATE '2018-03-02', NULL),
  (3, 'リク', 'キリン', 900, DATE '2012-08-21', 'みなと商店'),
  (4, 'ソラ', 'キリン', 1100, DATE '2009-11-03', NULL),
  (5, 'ゴン', 'サル', 12, DATE '2012-02-18', 'みどり銀行'),
  (6, 'ユキ', 'シカ', 100, DATE '2016-04-30', 'ひかり書店'),
  (7, 'マロ', 'カピバラ', 48, DATE '2020-01-15', NULL),
  (8, 'ナナ', 'ゾウ', 700, DATE '2018-09-09', 'みなと商店');`,
    `INSERT INTO animals VALUES
  (1, 'タロウ', 'シカ', 90, DATE '2015-01-01', 'ひかり書店'),
  (2, 'ハナ', 'サル', 9.5, DATE '2014-12-31', NULL),
  (3, 'コハク', 'キリン', 1000, DATE '2008-07-07', 'みどり銀行'),
  (4, 'レオ', 'カピバラ', 45, DATE '2019-05-05', 'みなと商店'),
  (5, 'ミミ', 'シカ', 100, DATE '2019-10-12', 'みどり銀行'),
  (6, 'ダイ', 'ゾウ', 3500, DATE '1999-03-20', 'ひかり書店'),
  (7, 'チビ', 'サル', 6, DATE '2021-02-14', 'さくら運輸'),
  (8, 'モカ', 'カピバラ', 50, DATE '2020-02-02', NULL);`,
    `INSERT INTO animals VALUES
  (1, 'ハナ', 'キリン', 750, DATE '2017-06-01', 'みなと商店'),
  (2, 'ポコ', 'カピバラ', 55, DATE '2013-09-15', 'みどり銀行'),
  (3, 'クロ', 'シカ', 100, DATE '2017-12-24', NULL),
  (4, 'アオ', 'サル', 10.5, DATE '2011-01-08', NULL),
  (5, 'ベル', 'ゾウ', 2500, DATE '2004-10-30', 'みどり銀行'),
  (6, 'ルル', 'サル', 7.5, DATE '2022-03-03', NULL),
  (7, 'サブ', 'キリン', 1200, DATE '2005-04-17', NULL),
  (8, 'トト', 'カピバラ', 42, DATE '2020-08-08', 'みどり銀行');`,
  ],
};

// No two dishes of a dataset share a price. Each dataset has dishes without calories, two dishes that share calories, a
// name that starts with カレー and one that does not, and a kind of three dishes. The calories of the first average to
// an integer, and no average of the prices does. The second has a kind whose prices average exactly 800, and a dish
// without calories priced exactly 400. The third has a name with カレー in its middle.
export const DISHES: SqlTables = {
  schema: `CREATE TABLE dishes (
  id NUMBER PRIMARY KEY,
  name VARCHAR2(20 CHAR) NOT NULL,
  kind VARCHAR2(10 CHAR) NOT NULL,
  price NUMBER NOT NULL,
  calories NUMBER
);`,
  datasets: [
    `INSERT INTO dishes VALUES
  (1, '焼き魚定食', '和食', 980, 620),
  (2, 'チキンカレー', '洋食', 850, 760),
  (3, 'ラーメン', '中華', 800, NULL),
  (4, 'オムライス', '洋食', 920, 700),
  (5, 'カレーうどん', '和食', 780, 620),
  (6, 'チャーハン', '中華', 750, 700),
  (7, 'プリン', 'デザート', 350, NULL),
  (8, 'ステーキ', '洋食', 1800, 800);`,
    `INSERT INTO dishes VALUES
  (1, '天ぷらそば', '和食', 900, 580),
  (2, 'チャーシューメン', '中華', 950, 730),
  (3, 'ハンバーグ', '洋食', 1100, 810),
  (4, '杏仁豆腐', 'デザート', 400, NULL),
  (5, 'カレーパン', '洋食', 300, NULL),
  (6, 'ぎょうざ', '中華', 650, 450),
  (7, 'かつカレー', '洋食', 1000, 810);`,
    `INSERT INTO dishes VALUES
  (1, 'うな重', '和食', 2400, 750),
  (2, 'チーズカレードリア', '洋食', 880, 680),
  (3, 'マーボー豆腐', '中華', 820, NULL),
  (4, '冷やしうどん', '和食', 700, 480),
  (5, 'ナポリタン', '洋食', 860, 750),
  (6, 'かき氷', 'デザート', 450, 120),
  (7, 'シューマイ', '中華', 520, NULL),
  (8, 'チーズケーキ', 'デザート', 480, 310),
  (9, 'カレーラーメン', '中華', 890, 620);`,
  ],
};

// Each dataset has a rider without a rental and a bike without one, rider 1 has a rental, and no two rentals of a
// dataset cost the same.
export const RENTALS: SqlTables = {
  schema: `CREATE TABLE riders (
  id NUMBER PRIMARY KEY,
  name VARCHAR2(20 CHAR) NOT NULL,
  city VARCHAR2(10 CHAR) NOT NULL
);
CREATE TABLE bikes (
  id NUMBER PRIMARY KEY,
  name VARCHAR2(20 CHAR) NOT NULL,
  fee NUMBER NOT NULL
);
CREATE TABLE rentals (
  id NUMBER PRIMARY KEY,
  rider_id NUMBER NOT NULL REFERENCES riders (id),
  bike_id NUMBER NOT NULL REFERENCES bikes (id),
  hours NUMBER NOT NULL
);`,
  datasets: [
    `INSERT INTO riders VALUES (1, '青山', '大津市'), (2, '岩田', '京都市'), (3, '江川', '大津市'), (4, '小川', '草津市');
INSERT INTO bikes VALUES (1, 'そよかぜ', 300), (2, 'はやて', 500), (3, 'こまどり', 250), (4, 'いなずま', 800), (5, 'しろくま', 400);
INSERT INTO rentals VALUES (1, 1, 2, 2), (2, 2, 1, 3), (3, 1, 4, 1), (4, 3, 2, 4), (5, 2, 3, 5), (6, 1, 1, 2);`,
    `INSERT INTO riders VALUES (1, '金子', '彦根市'), (2, '工藤', '大津市'), (3, '河野', '京都市'), (4, '近藤', '大津市'), (5, '桜井', '彦根市');
INSERT INTO bikes VALUES (1, 'つばめ', 450), (2, 'かるがも', 280), (3, 'はやぶさ', 900), (4, 'ひばり', 350);
INSERT INTO rentals VALUES (1, 3, 1, 3), (2, 2, 2, 2), (3, 3, 3, 1), (4, 5, 1, 6), (5, 2, 2, 4), (6, 1, 1, 1);`,
    `INSERT INTO riders VALUES (1, '島村', '草津市'), (2, '杉山', '大津市'), (3, '瀬川', '京都市');
INSERT INTO bikes VALUES (1, 'あさひ', 320), (2, 'ゆうひ', 600), (3, 'みかづき', 480), (4, 'まんげつ', 750), (5, 'ながれぼし', 1000);
INSERT INTO rentals VALUES (1, 1, 5, 1), (2, 2, 1, 3), (3, 2, 3, 1), (4, 1, 1, 2), (5, 2, 3, 4);`,
  ],
};

// Three riders share a name, so that grouping by the name alone merges them. Two of them have no rentals, and another
// rider rents the same bike twice for the same hours, so that DISTINCT drops a rider or a rental.
export const RENTALS_WITH_LOOKALIKES: SqlTables = {
  schema: RENTALS.schema,
  datasets: [
    ...RENTALS.datasets,
    `INSERT INTO riders VALUES (1, '田中', '大津市'), (2, '田中', '京都市'), (3, '千葉', '草津市'), (4, '田中', '草津市');
INSERT INTO bikes VALUES (1, 'こだま', 380), (2, 'のぞみ', 700);
INSERT INTO rentals VALUES (1, 1, 1, 2), (2, 3, 2, 3), (3, 1, 2, 4), (4, 3, 2, 3);`,
  ],
};

// Each dataset has an item that both shops sell at one price, one that they sell at different prices, and items that
// only one of them sells. No two items at 200 or less share a price. The first and the third have an item at exactly 200.
export const SHOPS: SqlTables = {
  schema: `CREATE TABLE east_shop (
  item VARCHAR2(20 CHAR) PRIMARY KEY,
  price NUMBER NOT NULL
);
CREATE TABLE west_shop (
  item VARCHAR2(20 CHAR) PRIMARY KEY,
  price NUMBER NOT NULL
);`,
  datasets: [
    `INSERT INTO east_shop VALUES ('ノート', 180), ('えんぴつ', 90), ('消しゴム', 110), ('はさみ', 420);
INSERT INTO west_shop VALUES ('ノート', 180), ('えんぴつ', 80), ('のり', 150), ('定規', 200);`,
    `INSERT INTO east_shop VALUES ('ボールペン', 130), ('ふせん', 260), ('ファイル', 210);
INSERT INTO west_shop VALUES ('ふせん', 260), ('ファイル', 230), ('テープ', 170), ('クリップ', 120);`,
    `INSERT INTO east_shop VALUES ('色紙', 140), ('画用紙', 200), ('絵の具', 680), ('筆', 350), ('クレヨン', 540);
INSERT INTO west_shop VALUES ('絵の具', 680), ('筆', 330), ('色紙', 140), ('粘土', 190);`,
  ],
};

export const LINES: SqlTables = {
  schema: `CREATE TABLE lines (
  id NUMBER PRIMARY KEY,
  name VARCHAR2(20 CHAR) NOT NULL,
  color VARCHAR2(10 CHAR) NOT NULL
);`,
  datasets: [
    `INSERT INTO lines VALUES (1, '中央線', '赤'), (2, '海岸線', '青'), (3, '空港線', '赤');`,
    `INSERT INTO lines VALUES (1, '東西線', '緑'), (2, '大学線', '赤'), (3, '温泉線', '赤'), (4, '港線', '青');`,
    `INSERT INTO lines VALUES (1, '高原線', '赤'), (2, '湖畔線', '緑'), (3, '市場線', '赤'), (4, '公園線', '緑'), (5, '動物園線', '赤');`,
  ],
};
