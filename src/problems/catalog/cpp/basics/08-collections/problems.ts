import { edits } from '../edits';
import { program } from '../program';

export const problems = {
  readMap: {
    title: 'キーで値を取り出そう',
    program: program(
      `std::map<std::string, int> scores;
scores["sun"] = 4;
scores["moon"] = 2;
int x = scores.at("moon");
int y = scores.at("sun");
Turtle 亀(x, y);`,
      ['map', 'string']
    ),
  },
  editMap: {
    title: '辞書に値を加えて整理しよう',
    program: program(
      `std::map<std::string, int> scores;
scores["red"] = 2;
scores["blue"] = 1;
scores["red"] += 3;
scores.erase("blue");
Turtle 亀(scores.at("red"), scores.size());`,
      ['map', 'string']
    ),
  },
  checkKey: {
    title: 'キーの有無で進路を選ぼう',
    program: program(
      `std::map<std::string, int> steps;
steps["left"] = 2;
Turtle 亀(3, 3);
if (steps.count("right") == 0) {
  亀.左を向く();
}
亀.前に進む();`,
      ['map', 'string']
    ),
  },
  visitMap: {
    title: '辞書の項目を順番に調べよう',
    program: program(
      `std::map<int, int> scores;
scores[2] = 4;
scores[1] = 2;
int total = 0;
int matchingKey = 0;
for (auto entry : scores) {
  total += entry.second;
  if (entry.second > 3) {
    matchingKey = entry.first;
  }
}
Turtle 亀(matchingKey, total);`,
      ['map']
    ),
  },
  keyTally: {
    title: 'キーごとに回数を数えよう',
    program: program(
      `std::string moves[3] = {"x", "y", "x"};
std::map<std::string, int> counts;
for (std::string move : moves) {
  counts[move]++;
}
Turtle 亀(counts.at("x"), counts.at("y"));`,
      ['map', 'string']
    ),
  },
  uniqueKeys: {
    title: '集合で重複と所属を調べよう',
    program: program(
      `std::set<int> keys;
keys.insert(1);
keys.insert(2);
keys.insert(2);
keys.erase(1);
Turtle 亀(keys.size(), 2);
if (keys.count(1) == 1) {
  亀.前に進む();
}`,
      ['set']
    ),
  },
  mapPosition: {
    title: 'キーと座標の対応を追おう',
    program: program(
      `std::map<std::string, int> marks;
marks["tree"] = 3;
marks["rock"] = 5;
int y = marks.at("tree");
Turtle 亀(1, y);`,
      ['map', 'string']
    ),
    generation: edits('literal'),
  },
  mapChange: {
    title: 'キーに対応する値を調整しよう',
    program: program(
      `std::map<std::string, int> steps;
steps["hill"] = 3;
steps["hill"] += 2;
Turtle 亀(steps.at("hill"), steps.size());`,
      ['map', 'string']
    ),
    generation: edits('assignmentOperator'),
  },
  mapTest: {
    title: '登録したキーを調べよう',
    program: program(
      `std::map<int, int> heights;
heights[3] = 5;
Turtle 亀(2, 3);
if (heights.count(3) != 0) {
  亀.右を向く();
}`,
      ['map']
    ),
    generation: edits('comparisonOperator'),
  },
  mapEntries: {
    title: '辞書をたどって合計しよう',
    program: program(
      `std::map<int, int> prizes;
prizes[1] = 3;
prizes[2] = 1;
int total = 0;
for (auto entry : prizes) {
  total += entry.second;
}
Turtle 亀(total, 3);`,
      ['map']
    ),
    generation: edits('member'),
  },
  setSearch: {
    title: '集合から値を取り除こう',
    program: program(
      `std::set<int> stops;
stops.insert(1);
stops.insert(4);
stops.erase(4);
Turtle 亀(stops.count(1), stops.size());`,
      ['set']
    ),
    generation: edits('literal'),
  },
  mapLookup: {
    title: '辞書から値を選ぼう',
    program: program(
      `std::map<std::string, int> marks;
marks["gate"] = 2;
marks["lake"] = 5;
int x = marks.at("lake");
Turtle 亀(x, marks.size());`,
      ['map', 'string']
    ),
    generation: edits('literal'),
  },
  mapUpdate: {
    title: '同じキーの値を更新しよう',
    program: program(
      `std::map<std::string, int> counts;
counts["star"] = 3;
counts["star"]++;
Turtle 亀(2, counts.at("star"));`,
      ['map', 'string']
    ),
    generation: edits('updateOperator'),
  },
  mapBranch: {
    title: '登録の有無と分岐を確かめよう',
    program: program(
      `std::map<int, int> stops;
stops[1] = 3;
stops.erase(1);
Turtle 亀(2, 2);
if (stops.count(1) == 0) {
  亀.後に戻る();
}`,
      ['map']
    ),
    generation: edits('comparisonOperator'),
  },
  mapSum: {
    title: '項目を集計して座標を求めよう',
    program: program(
      `std::map<int, int> rewards;
rewards[3] = 1;
rewards[2] = 2;
int total = 0;
for (auto entry : rewards) {
  total += entry.first;
}
Turtle 亀(rewards.size(), total);`,
      ['map']
    ),
    generation: edits('member'),
  },
  setCheck: {
    title: '集合に残る値を追おう',
    program: program(
      `std::set<int> flags;
flags.insert(3);
flags.insert(5);
flags.erase(3);
Turtle 亀(flags.size(), flags.count(5));`,
      ['set']
    ),
    generation: edits('literal'),
  },
  keyReading: {
    title: '地点の値を調べよう',
    program: program(
      `std::map<std::string, int> heights;
heights["hill"] = 4;
heights["pond"] = 1;
Turtle 亀(heights.at("pond"), 3);`,
      ['map', 'string']
    ),
    generation: edits('literal'),
  },
  keyUpdate: {
    title: '辞書の値を変えよう',
    program: program(
      `std::map<int, int> scores;
scores[1] = 3;
scores[1] -= 2;
Turtle 亀(2, scores.at(1));`,
      ['map']
    ),
    generation: edits('assignmentOperator'),
  },
  setMembership: {
    title: '集合に含まれる値を調べよう',
    program: program(
      `std::set<int> gates;
gates.insert(2);
Turtle 亀(3, 4);
if (gates.count(1) == 0) {
  亀.右を向く();
}`,
      ['set']
    ),
    generation: edits('comparisonOperator'),
  },
  deletedKey: {
    title: 'キーを消した後の進路を考えよう',
    program: program(
      `std::map<std::string, int> routes;
routes["hill"] = 1;
routes["lake"] = 2;
routes.erase("lake");
Turtle 亀(2, 3);
if (routes.count("hill") == 1) {
  亀.左を向く();
}
亀.前に進む();`,
      ['map', 'string']
    ),
    generation: edits('literal'),
  },
  totalEntries: {
    title: '項目の値を集めよう',
    program: program(
      `std::map<int, int> marks;
marks[2] = 1;
marks[3] = 2;
int sum = 0;
for (auto entry : marks) {
  sum += entry.second;
}
Turtle 亀(sum, marks.size());`,
      ['map']
    ),
    generation: edits('member'),
  },
  repeatKeys: {
    title: '集合の大きさと所属を追おう',
    program: program(
      `std::set<int> spots;
spots.insert(2);
spots.insert(2);
spots.insert(3);
spots.erase(3);
Turtle 亀(spots.count(2), spots.size());`,
      ['set']
    ),
    generation: edits('literal'),
  },
  lookupChange: {
    title: '二つの地点から距離を求めよう',
    program: program(
      `std::map<std::string, int> marks;
marks["start"] = 1;
marks["goal"] = 3;
marks["goal"]++;
int distance = marks.at("goal") - marks.at("start");
Turtle 亀(distance, marks.size());`,
      ['map', 'string']
    ),
    generation: edits('arithmeticOperator'),
  },
  groupTotals: {
    title: '集計結果を比べよう',
    program: program(
      `int votes[3] = {1, 2, 1};
std::map<int, int> counts;
for (int vote : votes) {
  counts[vote]++;
}
Turtle 亀(counts.at(1), counts.at(2));
if (counts.at(1) >= 2) {
  亀.前に進む();
}`,
      ['map']
    ),
    generation: edits('comparisonOperator'),
  },
  chosenScores: {
    title: '条件に合う項目を集めよう',
    program: program(
      `std::map<int, int> scores;
scores[1] = 2;
scores[2] = 3;
int sum = 0;
for (auto entry : scores) {
  if (entry.second > 2) {
    sum += entry.first;
  }
}
Turtle 亀(sum, scores.size());`,
      ['map']
    ),
    generation: edits('comparisonOperator'),
  },
  uniqueWalk: {
    title: '訪れた地点を記録して進もう',
    program: program(
      `int stops[3] = {1, 1, 2};
std::set<int> visited;
Turtle 亀(3, 2);
for (int stop : stops) {
  if (visited.count(stop) == 0) {
    亀.前に進む();
  }
  visited.insert(stop);
}`,
      ['set']
    ),
    generation: edits('comparisonOperator'),
  },
} as const;
