import { generation } from '../generation';

const valuePoint = `struct Point
{
    public int X;
    public int Y;
}`;

const referencePoint = `class Point
{
    public int X;
    public int Y;
}`;

export const problems = {
  pointFields: {
    title: '構造体に座標をまとめよう',
    program: `Point p = new Point { X = 2, Y = 3 };
Turtle 亀 = new Turtle(p.X, p.Y);

${valuePoint}`,
  },
  pointUpdate: {
    title: '構造体の値を変えよう',
    program: `Point p = new Point { X = 1, Y = 2 };
p.X += p.Y;
Turtle 亀 = new Turtle(p.X, p.Y);

${valuePoint}`,
  },
  valueCopy: {
    title: '構造体を代入しよう',
    program: `Point original = new Point { X = 1, Y = 2 };
Point copy = original;
copy.X += 2;
Turtle 亀 = new Turtle(original.X, copy.X);

${valuePoint}`,
  },
  sharedMarker: {
    title: 'クラスのインスタンスを共有しよう',
    program: `Point original = new Point { X = 1, Y = 2 };
Point copy = original;
copy.X += 2;
Turtle 亀 = new Turtle(original.X, copy.X);

${referencePoint}`,
  },
  passPoint: {
    title: '構造体を関数に渡そう',
    program: `Point origin = new Point { X = 1, Y = 2 };
int next = Shift(origin);
Turtle 亀 = new Turtle(origin.X, next);

int Shift(Point p)
{
    p.X += p.Y;
    return p.X;
}

${valuePoint}`,
  },
  passMarker: {
    title: 'クラスのインスタンスを関数に渡そう',
    program: `Point origin = new Point { X = 1, Y = 2 };
int next = Shift(origin);
Turtle 亀 = new Turtle(origin.X, next);

int Shift(Point p)
{
    p.X += p.Y;
    return p.X;
}

${referencePoint}`,
  },
  readPoint: {
    title: '二つのフィールドを読み取ろう',
    generation: generation('member'),
    program: `Point p = new Point { X = 1, Y = 4 };
Turtle 亀 = new Turtle(p.Y, p.X);

${valuePoint}`,
  },
  offsetPoint: {
    title: 'フィールドの更新を追おう',
    generation: generation('assignmentOperator'),
    program: `Point p = new Point { X = 4, Y = 2 };
p.X -= p.Y;
Turtle 亀 = new Turtle(p.X, p.Y);

${valuePoint}`,
  },
  moveCopy: {
    title: '代入後の二つの座標を比べよう',
    generation: generation('typeDeclarationKeyword'),
    program: `Point original = new Point { X = 2, Y = 3 };
Point copy = original;
copy.X = copy.Y;
Turtle 亀 = new Turtle(original.X, copy.X);

${valuePoint}`,
  },
  moveMarker: {
    title: '代入後の変更を追おう',
    generation: generation('member'),
    program: `Point original = new Point { X = 2, Y = 4 };
Point copy = original;
original.Y = 1;
Turtle 亀 = new Turtle(copy.Y, original.X);

${referencePoint}`,
  },
  shiftPoint: {
    title: '関数で座標を調整しよう',
    generation: generation('member'),
    program: `Point origin = new Point { X = 4, Y = 2 };
int next = Shift(origin);
Turtle 亀 = new Turtle(next, origin.X);

int Shift(Point p)
{
    p.X -= p.Y;
    return p.X;
}

${valuePoint}`,
  },
  swapFields: {
    title: '二つのフィールドを区別しよう',
    generation: generation('member'),
    program: `Point p = new Point { X = 5, Y = 1 };
Turtle 亀 = new Turtle(p.X, p.Y);

${valuePoint}`,
  },
  shiftMarker: {
    title: '座標の更新を追おう',
    generation: generation('assignmentOperator'),
    program: `Point p = new Point { X = 2, Y = 3 };
p.Y += p.X;
Turtle 亀 = new Turtle(p.X, p.Y);

${referencePoint}`,
  },
  copyOffset: {
    title: '代入した値を変更しよう',
    generation: generation('typeDeclarationKeyword'),
    program: `Point original = new Point { X = 2, Y = 5 };
Point copy = original;
original.X += 1;
Turtle 亀 = new Turtle(original.X, copy.X);

${valuePoint}`,
  },
  markOffset: {
    title: '代入後の座標の変化を追おう',
    generation: generation('typeDeclarationKeyword'),
    program: `Point original = new Point { X = 3, Y = 1 };
Point copy = original;
copy.Y += 2;
Turtle 亀 = new Turtle(original.Y, copy.X);

${referencePoint}`,
  },
  adjustMarker: {
    title: '引数を変更した後の値を調べよう',
    generation: generation('typeDeclarationKeyword'),
    program: `Point origin = new Point { X = 3, Y = 2 };
int next = Shift(origin);
Turtle 亀 = new Turtle(origin.X, next);

int Shift(Point p)
{
    p.X += 1;
    return p.X;
}

${referencePoint}`,
  },
  readAxis: {
    title: '座標の一部を使おう',
    generation: generation('member'),
    program: `Point p = new Point { X = 4, Y = 2 };
Turtle 亀 = new Turtle(p.X, 1);

${valuePoint}`,
  },
  replaceAxis: {
    title: 'フィールドを転記しよう',
    generation: generation('member'),
    program: `Point p = new Point { X = 1, Y = 5 };
p.Y = p.X;
Turtle 亀 = new Turtle(p.X, p.Y);

${valuePoint}`,
  },
  trackAlias: {
    title: '代入した後の位置を追おう',
    generation: generation('typeDeclarationKeyword'),
    program: `Point original = new Point { X = 4, Y = 1 };
Point copy = original;
copy.X = 2;
Turtle 亀 = new Turtle(original.X, copy.X);

${referencePoint}`,
  },
  translateCopy: {
    title: '移動前と移動後を比べよう',
    generation: generation('typeDeclarationKeyword'),
    program: `Point original = new Point { X = 1, Y = 3 };
Point copy = original;
copy.X += copy.Y;
Turtle 亀 = new Turtle(original.X, copy.X);

${valuePoint}`,
  },
  swapMarker: {
    title: '二つの値を入れ替えよう',
    generation: generation('member'),
    program: `Point original = new Point { X = 2, Y = 5 };
Point copy = original;
int saved = original.X;
copy.X = original.Y;
copy.Y = saved;
Turtle 亀 = new Turtle(original.X, original.Y);

${referencePoint}`,
  },
  passOffset: {
    title: '戻り値と呼び出し元を比べよう',
    generation: generation('typeDeclarationKeyword'),
    program: `Point origin = new Point { X = 4, Y = 1 };
int next = Shift(origin);
Turtle 亀 = new Turtle(origin.X, next);

int Shift(Point p)
{
    p.X -= 2;
    return p.X;
}

${valuePoint}`,
  },
  passUpdate: {
    title: '関数を使って位置を更新しよう',
    generation: generation('assignmentOperator'),
    program: `Point origin = new Point { X = 3, Y = 1 };
int next = Shift(origin);
Turtle 亀 = new Turtle(next, origin.Y);

int Shift(Point p)
{
    p.X -= p.Y;
    return p.X;
}

${referencePoint}`,
  },
  combinePoints: {
    title: '二つの座標を順に更新しよう',
    generation: generation('typeDeclarationKeyword'),
    program: `Point original = new Point { X = 2, Y = 3 };
Point copy = original;
copy.Y += original.X;
original.X = copy.Y - 1;
Turtle 亀 = new Turtle(copy.X, original.Y);

${valuePoint}`,
  },
  sharedOffsets: {
    title: '二つの変数から位置を更新しよう',
    generation: generation('typeDeclarationKeyword'),
    program: `Point original = new Point { X = 1, Y = 2 };
Point copy = original;
copy.X += original.Y;
original.Y += copy.X;
Turtle 亀 = new Turtle(original.X, copy.Y);

${referencePoint}`,
  },
  savedAxis: {
    title: '変更前の座標を利用しよう',
    generation: generation('member'),
    program: `Point original = new Point { X = 2, Y = 4 };
Point copy = original;
int start = copy.Y;
copy.Y -= original.X;
original.X += start;
Turtle 亀 = new Turtle(original.X, copy.Y);

${valuePoint}`,
  },
} as const;
