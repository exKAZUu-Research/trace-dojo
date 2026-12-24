// code-gauge-allow-file duplicateLines -- Each problem set owns its tables, whose values differ.
import type { SqlTables } from '../lesson';

// No two expenses of a dataset share an amount or a day, and each dataset has an amount of exactly 1000. From the second
// on, days lie on the bounds of May and the order of the days differs from that of `id`. The second has an amount of
// exactly 500. The first has no 医療費, for which `SUM` gives NULL, and its 食費 averages to an integer, as learners work
// averages out by hand in step mode.
export const EXPENSES: SqlTables = {
  schema: `CREATE TABLE expenses (
  id INTEGER PRIMARY KEY,
  item TEXT NOT NULL,
  category TEXT NOT NULL,
  amount INTEGER NOT NULL,
  spent_on TEXT NOT NULL,
  memo TEXT
);`,
  datasets: [
    `INSERT INTO expenses VALUES
  (1, 'お米', '食費', 2480, '2026-04-03', '5 kg'),
  (2, 'バス代', '交通費', 420, '2026-04-08', NULL),
  (3, '洗剤', '日用品', 380, '2026-04-15', '特売'),
  (4, '外食', '食費', 1000, '2026-05-02', '友だちと'),
  (5, '映画', '趣味', 1900, '2026-05-10', NULL),
  (6, '電車代', '交通費', 760, '2026-05-21', NULL),
  (7, '野菜', '食費', 720, '2026-06-01', '市場'),
  (8, '電球', '日用品', 1280, '2026-06-14', NULL);`,
    `INSERT INTO expenses VALUES
  (1, '定期券', '交通費', 3600, '2026-05-01', NULL),
  (2, 'パン', '食費', 500, '2026-04-20', '朝食'),
  (3, '薬', '医療費', 850, '2026-05-31', NULL),
  (4, 'ノート', '日用品', 240, '2026-06-02', '特売'),
  (5, 'コーヒー豆', '食費', 1000, '2026-05-12', NULL),
  (6, '歯ブラシ', '日用品', 330, '2026-04-05', NULL),
  (7, '果物', '食費', 690, '2026-06-20', 'りんご');`,
    `INSERT INTO expenses VALUES
  (1, '本', '趣味', 1650, '2026-06-10', '小説'),
  (2, '牛乳', '食費', 230, '2026-05-25', NULL),
  (3, 'タクシー', '交通費', 1000, '2026-04-12', '雨の日'),
  (4, '検診', '医療費', 3000, '2026-06-30', NULL),
  (5, '魚', '食費', 980, '2026-04-28', NULL),
  (6, 'ごみ袋', '日用品', 310, '2026-05-03', '特売'),
  (7, '切符', '交通費', 540, '2026-04-30', NULL),
  (8, '肉', '食費', 1450, '2026-06-05', 'すき焼き'),
  (9, '花', '趣味', 620, '2026-05-16', NULL);`,
  ],
};

// Each dataset has Blue Sky, a title that starts with a small `b`, a song without a rating, and ratings that tie, and no
// two songs of a dataset have the same length. No length lies halfway between two tenths of a minute, where ROUND of a
// floating-point number may round down. The first has a song of exactly 240 seconds, and the second has one of
// 180 and one of 241, and an artist whose songs last exactly 600 seconds in total. The third has one of exactly 240 that
// is rated 4. The ratings of the first average to an integer.
export const SONGS: SqlTables = {
  schema: `CREATE TABLE songs (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  seconds INTEGER NOT NULL,
  rating INTEGER
);`,
  datasets: [
    `INSERT INTO songs VALUES
  (1, 'Blue Sky', 'ハルカ', 215, 4),
  (2, 'blue moon', 'ナギサ', 268, 5),
  (3, 'Rainbow', 'ハルカ', 240, 3),
  (4, 'さくら道', 'ミナト', 187, NULL),
  (5, 'Baby Step', 'ミナト', 312, 5),
  (6, 'Long Road', 'ハルカ', 295, NULL),
  (7, '夏の歌', 'ナギサ', 174, 5),
  (8, '朝の光', 'ソラ', 226, 2);`,
    `INSERT INTO songs VALUES
  (1, 'Morning Bus', 'カナデ', 180, 2),
  (2, 'Blue Sky', 'ユウヒ', 305, NULL),
  (3, 'best friend', 'カナデ', 228, 4),
  (4, '雨音', 'ユウヒ', 295, 3),
  (5, 'Breeze', 'アオイ', 241, 5),
  (6, 'Good Bye', 'アオイ', 334, 5);`,
    `INSERT INTO songs VALUES
  (1, 'Dance', 'ツムギ', 179, 5),
  (2, 'Blue Sky', 'レン', 176, 3),
  (3, 'Big Wave', 'レン', 284, 5),
  (4, 'button', 'ツムギ', 263, 4),
  (5, '月の船', 'イブキ', 421, NULL),
  (6, 'Breakfast', 'レン', 232, 4),
  (7, 'Echo', 'イブキ', 240, 4),
  (8, 'Zoo', 'ツムギ', 150, NULL),
  (9, '風', 'レン', 208, 5);`,
  ],
};

// Each dataset has a rider and a bike without a rental, and its rentals of 3 hours or more last differently. The second
// has rentals of exactly 1000 yen and no bike 5, and the third has a rider with exactly 7 hours in total.
export const RENTALS: SqlTables = {
  schema: `CREATE TABLE riders (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  area TEXT NOT NULL
);
CREATE TABLE bikes (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  hourly_fee INTEGER NOT NULL
);
CREATE TABLE rentals (
  id INTEGER PRIMARY KEY,
  rider_id INTEGER NOT NULL REFERENCES riders (id),
  bike_id INTEGER NOT NULL REFERENCES bikes (id),
  hours INTEGER NOT NULL
);`,
  datasets: [
    `INSERT INTO riders VALUES (1, '白石', '駅前'), (2, '黒木', '港町'), (3, '緑川', '駅前'), (4, '赤坂', '山手');
INSERT INTO bikes VALUES (1, 'はやぶさ', '電動', 400), (2, 'すずめ', '普通', 200), (3, 'つばめ', '電動', 350), (4, 'かもめ', '普通', 150), (5, 'ひばり', '子ども用', 100);
INSERT INTO rentals VALUES (1, 1, 2, 2), (2, 2, 1, 3), (3, 1, 3, 4), (4, 3, 1, 1), (5, 2, 4, 5), (6, 1, 2, 6);`,
    `INSERT INTO riders VALUES (1, '青山', '港町'), (2, '茶谷', '山手'), (3, '紫藤', '港町'), (4, '銀次', '川沿い'), (5, '桃井', '駅前');
INSERT INTO bikes VALUES (1, '風', '普通', 250), (2, '雷', '電動', 500), (3, '雲', '電動', 450), (4, '虹', '普通', 180);
INSERT INTO rentals VALUES (1, 2, 2, 2), (2, 2, 1, 4), (3, 1, 2, 5), (4, 5, 4, 3), (5, 3, 1, 1), (6, 1, 2, 7);`,
    `INSERT INTO riders VALUES (1, '金子', '川沿い'), (2, '銅谷', '駅前'), (3, '鉄本', '山手');
INSERT INTO bikes VALUES (1, 'ポニー', '子ども用', 120), (2, 'コスモ', '電動', 480), (3, 'ノヴァ', '普通', 220), (4, 'ルナ', '電動', 420), (5, 'ソル', '普通', 200);
INSERT INTO rentals VALUES (1, 3, 4, 3), (2, 1, 2, 2), (3, 3, 5, 5), (4, 1, 5, 4), (5, 1, 3, 1);`,
  ],
};

// The fourth dataset has riders, bikes, and rentals that only their IDs tell apart, so that a name in GROUP BY and DISTINCT
// merge what a problem keeps apart.
export const RENTALS_WITH_LOOKALIKES: SqlTables = {
  schema: RENTALS.schema,
  datasets: [
    ...RENTALS.datasets,
    `INSERT INTO riders VALUES (1, '高橋', '駅前'), (2, '高橋', '駅前'), (3, '森', '港町');
INSERT INTO bikes VALUES (1, 'つむじ', '電動', 300), (2, 'つむじ', '電動', 300), (3, 'そよ風', '普通', 200), (4, 'そよ風', '普通', 200);
INSERT INTO rentals VALUES (1, 1, 1, 4), (2, 2, 2, 4), (3, 1, 1, 4), (4, 2, 2, 4);`,
  ],
};

// Each dataset has a dish on both menus at one price and a dish on both at two prices, and no two different rows of the
// menus of a dataset share a price.
export const MENUS: SqlTables = {
  schema: `CREATE TABLE lunch_menu (
  name TEXT PRIMARY KEY,
  price INTEGER NOT NULL
);
CREATE TABLE dinner_menu (
  name TEXT PRIMARY KEY,
  price INTEGER NOT NULL
);`,
  datasets: [
    `INSERT INTO lunch_menu VALUES ('カレー', 800), ('ラーメン', 750), ('オムライス', 900), ('サラダ', 400);
INSERT INTO dinner_menu VALUES ('カレー', 950), ('ステーキ', 2200), ('サラダ', 400), ('ラーメン', 750);`,
    `INSERT INTO lunch_menu VALUES ('そば', 700), ('天ぷら', 1200), ('うどん', 650);
INSERT INTO dinner_menu VALUES ('天ぷら', 1500), ('そば', 700), ('刺身', 1800), ('焼き魚', 980);`,
    `INSERT INTO lunch_menu VALUES ('パスタ', 1100), ('ピザ', 1300), ('スープ', 500), ('パン', 250);
INSERT INTO dinner_menu VALUES ('ピザ', 1300), ('パスタ', 1600), ('スープ', 500), ('ワイン', 850), ('チーズ', 600);`,
  ],
};

// Plant 1 of the first dataset is 室内, which the refused statements of the problems rely on.
export const PLANTS: SqlTables = {
  schema: `CREATE TABLE plants (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  place TEXT NOT NULL
);`,
  datasets: [
    `INSERT INTO plants VALUES (1, 'サボテン', '室内'), (2, 'バラ', '屋外'), (3, 'ポトス', '室内'), (4, 'ひまわり', '屋外');`,
    `INSERT INTO plants VALUES (1, 'トマト', '屋外'), (2, 'アロエ', '室内'), (3, 'ミント', '室内');`,
    `INSERT INTO plants VALUES (1, 'パキラ', '室内'), (2, 'シクラメン', '室内'), (3, 'あさがお', '屋外'), (4, 'モンステラ', '室内'), (5, 'ローズ', '屋外');`,
  ],
};
