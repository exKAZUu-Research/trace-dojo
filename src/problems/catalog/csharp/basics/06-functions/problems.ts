import { generation } from '../generation';

export const problems = {
  drawCorner: {
    title: '関数を呼び出して角を描こう',
    program: `Turtle 亀 = new Turtle();
DrawCorner();
亀.前に進む();

void DrawCorner()
{
    亀.前に進む();
    亀.右を向く();
}`,
  },
  passLengths: {
    title: '関数に二つの長さを渡そう',
    program: `Turtle 亀 = new Turtle();
DrawPath(2, 3);

void DrawPath(int height, int width)
{
    for (int i = 0; i < height; i++)
    {
        亀.前に進む();
    }
    亀.右を向く();
    for (int i = 0; i < width; i++)
    {
        亀.前に進む();
    }
}`,
  },
  returnNumber: {
    title: '関数の戻り値を使おう',
    program: `int x = DoubleLength(2);
Turtle 亀 = new Turtle(x, 1);

int DoubleLength(int length)
{
    int result = length * 2;
    return result;
}`,
  },
  localValue: {
    title: '関数内の変数の有効範囲を調べよう',
    program: `int x = 2;
int y = Next(x);
Turtle 亀 = new Turtle(x, y);

int Next(int start)
{
    int x = start;
    x++;
    return x;
}`,
  },
  nestedCalls: {
    title: '関数から関数を呼び出そう',
    program: `int x = Endpoint(1, 2);
Turtle 亀 = new Turtle(x, 2);

int Endpoint(int start, int width)
{
    int distance = DoubleLength(width);
    return start + distance;
}

int DoubleLength(int length)
{
    int result = length * 2;
    return result;
}`,
  },
  checkEven: {
    title: '短絡評価と関数の呼び出しを追おう',
    program: `Turtle 亀 = new Turtle(2, 2);
for (int i = 0; i < 3; i++)
{
    if (i > 0 && IsEven(i))
    {
        亀.右を向く();
    }
    if (i == 2 || IsEven(i))
    {
        亀.前に進む();
    }
}

bool IsEven(int value)
{
    int remainder = value % 2;
    return remainder == 0;
}`,
  },
  followCorner: {
    generation: generation('call'),
    title: '関数を呼び出して座標を決めよう',
    program: `int x = Center();
int y = Margin();
Turtle 亀 = new Turtle(x, y);

int Center()
{
    int width = 6;
    return width / 2;
}

int Margin()
{
    return 1;
}`,
  },
  passSteps: {
    generation: generation('call'),
    title: '引数の順序を調べよう',
    program: `int x = Distance(5, 2);
Turtle 亀 = new Turtle(x, 1);

int Distance(int end, int start)
{
    int length = end - start;
    return length;
}`,
  },
  useResult: {
    generation: generation('return'),
    title: '計算結果を呼び出し元で使おう',
    program: `int y = Increase(2);
Turtle 亀 = new Turtle(1, y);

int Increase(int value)
{
    int result = value + 1;
    return result;
}`,
  },
  localDistance: {
    generation: generation('arithmeticOperator'),
    title: '関数の中で長さを計算しよう',
    program: `int x = BorderWidth(2);
Turtle 亀 = new Turtle(x, 2);

int BorderWidth(int width)
{
    int total = width + 2;
    return total;
}`,
  },
  checkSteps: {
    generation: generation('logicalOperator'),
    title: '必要なときだけ関数を呼び出そう',
    program: `int steps = 3;
Turtle 亀 = new Turtle();
if (steps > 0 && IsEven(steps))
{
    亀.前に進む();
}
else
{
    亀.左を向く();
}

bool IsEven(int value)
{
    int remainder = value % 2;
    return remainder == 0;
}`,
  },
  orderLengths: {
    generation: generation('call'),
    title: '引数と戻り値を追おう',
    program: `int x = Endpoint(2, 1);
Turtle 亀 = new Turtle(x, 1);

int Endpoint(int start, int width)
{
    int distance = width * 2;
    return start + distance;
}`,
  },
  returnDistance: {
    generation: generation('variableReference'),
    title: '関数から受け取る値を使おう',
    program: `int y = Advance(2);
Turtle 亀 = new Turtle(1, y);

int Advance(int start)
{
    int end = start + 2;
    return end;
}`,
  },
  localOffset: {
    generation: generation('assignmentOperator'),
    title: '関数内の値の更新を追おう',
    program: `int x = Adjust(3);
Turtle 亀 = new Turtle(x, 2);

int Adjust(int position)
{
    position -= 2;
    return position;
}`,
  },
  checkRange: {
    generation: generation('comparisonOperator'),
    title: '関数の判定を条件に使おう',
    program: `Turtle 亀 = new Turtle(2, 2);
if (IsLong(3))
{
    亀.左を向く();
}
亀.前に進む();

bool IsLong(int length)
{
    return length >= 3;
}`,
  },
  returnPosition: {
    generation: generation('arithmeticOperator'),
    title: '二つの関数を順に使おう',
    program: `int x = OuterWidth(2);
Turtle 亀 = new Turtle(x, 3);

int OuterWidth(int width)
{
    int inner = Scale(width);
    return inner + 1;
}

int Scale(int width)
{
    int result = width * 2;
    return result;
}`,
  },
  drawSegment: {
    generation: generation('call'),
    title: '二つの関数から値を受け取ろう',
    program: `int x = Start();
int y = End();
Turtle 亀 = new Turtle(x, y);

int Start()
{
    return 2;
}

int End()
{
    return 4;
}`,
  },
  repeatOffset: {
    generation: generation('call'),
    title: '引数で位置を決めよう',
    program: `int y = End(1, 2);
Turtle 亀 = new Turtle(2, y);

int End(int start, int stride)
{
    int length = stride * 2;
    return start + length;
}`,
  },
  localStep: {
    generation: generation('return', 'variableReference'),
    title: '戻り値を座標に使おう',
    program: `int y = Next(3);
Turtle 亀 = new Turtle(1, y);

int Next(int start)
{
    int result = start + 1;
    return result;
}`,
  },
  drawSides: {
    generation: generation('comparisonOperator'),
    title: '同じ関数を繰り返し呼ぼう',
    program: `Turtle 亀 = new Turtle();
Move(1);
亀.右を向く();
Move(2);

void Move(int steps)
{
    for (int i = 1; i <= steps; i++)
    {
        亀.前に進む();
    }
}`,
  },
  chooseAmount: {
    generation: generation('comparisonOperator'),
    title: '関数内で条件を調べよう',
    program: `int x = Adjust(3);
Turtle 亀 = new Turtle(x, 2);

int Adjust(int length)
{
    if (length >= 3)
    {
        return 2;
    }
    return length;
}`,
  },
  skipCheck: {
    generation: generation('logicalOperator'),
    title: '真偽値を返す関数を使おう',
    program: `int steps = 1;
Turtle 亀 = new Turtle();
if (steps == 0 || IsShort(steps))
{
    亀.右を向く();
}
亀.前に進む();

bool IsShort(int length)
{
    bool shortPath = length < 2;
    return shortPath;
}`,
  },
  outerValue: {
    generation: generation('assignmentOperator'),
    title: '引数と呼び出し元の値を比べよう',
    program: `int x = 3;
int y = Shift(x);
Turtle 亀 = new Turtle(x, y);

int Shift(int position)
{
    position += 2;
    return position;
}`,
  },
  chainCalls: {
    generation: generation('arithmeticOperator'),
    title: '呼び出し元へ戻る順番を追おう',
    program: `int x = NextMark(3);
Turtle 亀 = new Turtle(x, 1);

int NextMark(int position)
{
    int offset = Gap(position);
    return position + offset;
}

int Gap(int position)
{
    int rest = position % 2;
    return rest + 1;
}`,
  },
  combineResults: {
    generation: generation('return', 'variableReference'),
    title: '二つの戻り値を組み合わせよう',
    program: `int first = Width(1);
int second = Width(2);
int total = first + second;
Turtle 亀 = new Turtle(total, first);

int Width(int size)
{
    int width = size * 2;
    return width;
}`,
  },
  adjustPosition: {
    generation: generation('assignmentOperator'),
    title: '条件に合わせて引数の値を変えよう',
    program: `int x = Shift(2);
int y = Shift(4);
Turtle 亀 = new Turtle(x, y);

int Shift(int value)
{
    if (value < 3)
    {
        value += 1;
    }
    else
    {
        value -= 2;
    }
    return value;
}`,
  },
} as const;
