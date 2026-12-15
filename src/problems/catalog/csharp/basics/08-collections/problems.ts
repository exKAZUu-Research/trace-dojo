import { generation } from '../generation';

export const problems = {
  readMap: {
    title: '辞書からキーで値を取り出そう',
    program: `Dictionary<string, int> lengths = new Dictionary<string, int>();
lengths["east"] = 2;
lengths["north"] = 4;
int x = lengths["east"];
int y = lengths["north"];
Turtle 亀 = new Turtle(x, y);`,
  },
  editMap: {
    title: '辞書に要素を追加して更新や削除をしよう',
    program: `Dictionary<string, int> lengths = new Dictionary<string, int>();
lengths["east"] = 2;
lengths["north"] = 3;
lengths["east"] = 4;
lengths.Remove("north");
Turtle 亀 = new Turtle(lengths["east"], lengths.Count);`,
  },
  checkKey: {
    title: '辞書にキーがあるか調べよう',
    program: `Dictionary<string, int> steps = new Dictionary<string, int>();
steps["east"] = 2;
steps["north"] = 4;
int y = 1;
if (steps.ContainsKey("north"))
{
    y = steps["north"];
}
Turtle 亀 = new Turtle(steps["east"], y);`,
  },
  visitKeys: {
    title: '辞書のキーをたどって合計を求めよう',
    program: `Dictionary<string, int> lengths = new Dictionary<string, int>();
lengths["east"] = 1;
lengths["north"] = 3;
int total = 0;
foreach (string key in lengths.Keys)
{
    total += lengths[key];
}
Turtle 亀 = new Turtle(total, lengths.Count);`,
  },
  countKeys: {
    title: 'キーごとに回数を数えよう',
    program: `string[] moves = { "x", "y", "x" };
Dictionary<string, int> counts = new Dictionary<string, int>();
foreach (string move in moves)
{
    if (!counts.ContainsKey(move))
    {
        counts[move] = 0;
    }
    counts[move]++;
}
Turtle 亀 = new Turtle(counts["x"], counts["y"]);`,
  },
  useSet: {
    title: '集合の重複と要素の有無を調べよう',
    program: `HashSet<int> values = new HashSet<int>();
values.Add(1);
values.Add(2);
values.Add(2);
values.Remove(1);
Turtle 亀 = new Turtle(values.Count, 1);
if (!values.Contains(1))
{
    亀.後に戻る();
}`,
  },
  readLength: {
    generation: generation('literal'),
    title: 'キーに対応する値を使おう',
    program: `Dictionary<string, int> steps = new Dictionary<string, int>();
steps["left"] = 2;
steps["right"] = 5;
int x = steps["right"];
Turtle 亀 = new Turtle(x, steps.Count);`,
  },
  updateMap: {
    generation: generation('member'),
    title: '辞書の要素数の変化を追おう',
    program: `Dictionary<string, int> steps = new Dictionary<string, int>();
steps["east"] = 2;
steps["north"] = 4;
steps.Remove("east");
Turtle 亀 = new Turtle(steps.Count, steps["north"]);`,
  },
  testKey: {
    generation: generation('call'),
    title: 'キーに応じて座標を決めよう',
    program: `Dictionary<string, int> widths = new Dictionary<string, int>();
widths["path"] = 3;
int x = 0;
if (widths.ContainsKey("path"))
{
    x = widths["path"];
}
Turtle 亀 = new Turtle(x, 2);`,
  },
  totalLength: {
    generation: generation('assignmentOperator'),
    title: '辞書の値を順に集計しよう',
    program: `Dictionary<string, int> widths = new Dictionary<string, int>();
widths["road"] = 2;
widths["river"] = 1;
int total = 0;
foreach (string key in widths.Keys)
{
    total += widths[key];
}
Turtle 亀 = new Turtle(widths.Count, total);`,
  },
  buildSet: {
    generation: generation('call'),
    title: '集合の要素を操作しよう',
    program: `HashSet<int> values = new HashSet<int>();
values.Add(2);
values.Add(3);
values.Remove(2);
Turtle 亀 = new Turtle(2, values.Count);`,
  },
  selectLength: {
    generation: generation('literal'),
    title: '辞書を使って座標を決めよう',
    program: `Dictionary<string, int> lengths = new Dictionary<string, int>();
lengths["road"] = 1;
lengths["river"] = 4;
int y = lengths["road"];
Turtle 亀 = new Turtle(lengths.Count, y);`,
  },
  deleteKey: {
    generation: generation('literal'),
    title: '削除後に残るキーを調べよう',
    program: `Dictionary<string, int> steps = new Dictionary<string, int>();
steps["east"] = 2;
steps["west"] = 3;
steps.Remove("west");
Turtle 亀 = new Turtle(steps.Count, 1);
if (steps.ContainsKey("east"))
{
    亀.右を向く();
}`,
  },
  chooseKey: {
    generation: generation('assignmentOperator'),
    title: '辞書の更新結果を使おう',
    program: `Dictionary<string, int> sizes = new Dictionary<string, int>();
sizes["a"] = 2;
sizes["b"] = 4;
sizes["a"] += 2;
Turtle 亀 = new Turtle(sizes["a"], sizes["b"]);`,
  },
  sumDistances: {
    generation: generation('comparisonOperator'),
    title: '辞書の値を条件に合わせて合計しよう',
    program: `Dictionary<string, int> steps = new Dictionary<string, int>();
steps["north"] = 2;
steps["west"] = 3;
int total = 0;
foreach (string key in steps.Keys)
{
    if (steps[key] >= 2)
    {
        total += steps[key];
    }
}
Turtle 亀 = new Turtle(total, steps.Count);`,
  },
  editSet: {
    generation: generation('call'),
    title: '集合の変化を追おう',
    program: `HashSet<int> values = new HashSet<int>();
values.Add(1);
values.Add(3);
values.Remove(3);
Turtle 亀 = new Turtle(values.Count, 2);`,
  },
  lookupDistance: {
    generation: generation('literal'),
    title: 'キーに対応する長さを選ぼう',
    program: `Dictionary<string, int> widths = new Dictionary<string, int>();
widths["road"] = 4;
widths["river"] = 2;
int x = widths["road"];
Turtle 亀 = new Turtle(x, 1);`,
  },
  changeLength: {
    generation: generation('assignmentOperator'),
    title: '辞書の値を更新しよう',
    program: `Dictionary<string, int> steps = new Dictionary<string, int>();
steps["north"] = 3;
steps["north"] += 2;
Turtle 亀 = new Turtle(1, steps["north"]);`,
  },
  setSize: {
    generation: generation('member', 'call'),
    title: '集合の要素数を使おう',
    program: `HashSet<int> values = new HashSet<int>();
values.Add(1);
values.Add(2);
Turtle 亀 = new Turtle(values.Count, 1);`,
  },
  removeKey: {
    generation: generation('call', 'literal'),
    title: '辞書から削除した後の状態を追おう',
    program: `Dictionary<string, int> steps = new Dictionary<string, int>();
steps["left"] = 3;
steps["right"] = 1;
steps.Remove("left");
int x = 0;
if (steps.ContainsKey("right"))
{
    x = steps["right"];
}
Turtle 亀 = new Turtle(x, steps.Count);`,
  },
  findKey: {
    generation: generation('call', 'literal'),
    title: 'キーの有無と値を組み合わせよう',
    program: `Dictionary<string, int> lengths = new Dictionary<string, int>();
lengths["x"] = 4;
lengths["y"] = 2;
int width = 0;
if (lengths.ContainsKey("x"))
{
    width = lengths["x"];
}
Turtle 亀 = new Turtle(width, lengths["y"]);`,
  },
  sumLengths: {
    generation: generation('assignmentOperator'),
    title: '辞書の値を順に使って残りを計算しよう',
    program: `Dictionary<string, int> steps = new Dictionary<string, int>();
steps["east"] = 2;
steps["south"] = 1;
int remaining = 3;
foreach (string key in steps.Keys)
{
    remaining -= steps[key];
}
Turtle 亀 = new Turtle(steps.Count, remaining);`,
  },
  uniqueSteps: {
    generation: generation('call'),
    title: '集合の重複と削除を追おう',
    program: `HashSet<int> steps = new HashSet<int>();
steps.Add(2);
steps.Add(3);
steps.Add(2);
steps.Remove(3);
Turtle 亀 = new Turtle(2, steps.Count);`,
  },
  combineMaps: {
    generation: generation('literal'),
    title: '二つの辞書を使い分けよう',
    program: `Dictionary<string, int> start = new Dictionary<string, int>();
start["x"] = 1;
start["y"] = 2;
Dictionary<string, int> offset = new Dictionary<string, int>();
offset["x"] = 3;
offset["y"] = 1;
int x = start["x"] + offset["x"];
int y = start["y"] + offset["y"];
Turtle 亀 = new Turtle(x, y);`,
  },
  countMoves: {
    generation: generation('literal'),
    title: '動きの種類ごとに回数を集計しよう',
    program: `string[] moves = { "up", "up", "left" };
Dictionary<string, int> counts = new Dictionary<string, int>();
counts["up"] = 0;
counts["left"] = 0;
foreach (string move in moves)
{
    counts[move]++;
}
Turtle 亀 = new Turtle(counts["left"], counts["up"]);`,
  },
  selectedKeys: {
    generation: generation('call'),
    title: '集合を使って辞書の値を選ぼう',
    program: `Dictionary<string, int> widths = new Dictionary<string, int>();
widths["a"] = 2;
widths["b"] = 3;
HashSet<string> selected = new HashSet<string>();
selected.Add("a");
selected.Add("b");
selected.Remove("a");
int total = 0;
foreach (string key in widths.Keys)
{
    if (selected.Contains(key))
    {
        total += widths[key];
    }
}
Turtle 亀 = new Turtle(total, selected.Count);`,
  },
} as const;
