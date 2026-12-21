import { generation } from '../generation';

const trail = `class Trail
{
    public int Distance(int steps)
    {
        return steps * 2;
    }
}

class HillTrail : Trail
{
    public int Climb(int steps)
    {
        return steps + 1;
    }
}`;

const stride = `class Stride
{
    public virtual int Length(int steps)
    {
        return steps;
    }
}

class WideStride : Stride
{
    public override int Length(int steps)
    {
        return steps * 2;
    }
}`;

const extended = `class Path
{
    public virtual int End(int start)
    {
        return start + 1;
    }
}

class LongPath : Path
{
    public override int End(int start)
    {
        int corner = base.End(start);
        return corner + 2;
    }
}`;

const scale = `abstract class Scale
{
    public abstract int Apply(int value);
}

class HalfScale : Scale
{
    public override int Apply(int value)
    {
        return value / 2;
    }
}

class FullScale : Scale
{
    public override int Apply(int value)
    {
        return value;
    }
}`;

const step = `interface IStep
{
    int Advance(int position);
}

class SingleStep : IStep
{
    public int Advance(int position)
    {
        return position + 1;
    }
}

class DoubleStep : IStep
{
    public int Advance(int position)
    {
        return position + 2;
    }
}`;

export const problems = {
  inheritMethod: {
    title: '継承したメソッドを使おう',
    program: `HillTrail hill = new HillTrail();
int x = hill.Distance(2);
int y = hill.Climb(2);
Turtle 亀 = new Turtle(x, y);

${trail}`,
  },
  overrideStride: {
    title: 'メソッドをオーバーライドしよう',
    program: `Stride normal = new Stride();
Stride wide = new WideStride();
int x = normal.Length(2);
int y = wide.Length(2);
Turtle 亀 = new Turtle(x, y);

${stride}`,
  },
  basePath: {
    title: '基本クラスの処理を利用しよう',
    program: `LongPath path = new LongPath();
int x = path.End(1);
Turtle 亀 = new Turtle(x, 0);

${extended}`,
  },
  abstractScale: {
    title: '抽象クラスを通して処理を選ぼう',
    program: `Scale scale = new HalfScale();
int x = scale.Apply(4);
scale = new FullScale();
int y = scale.Apply(4);
Turtle 亀 = new Turtle(x, y);

${scale}`,
  },
  interfaceStep: {
    title: 'インターフェースで処理を切り替えよう',
    program: `IStep move = new SingleStep();
int y = move.Advance(1);
move = new DoubleStep();
int x = move.Advance(0);
x = move.Advance(x);
Turtle 亀 = new Turtle(x, y);

${step}`,
  },
  hillMethods: {
    title: 'メソッドの結果を使おう',
    generation: generation('member'),
    program: `HillTrail hill = new HillTrail();
int x = hill.Climb(3);
Turtle 亀 = new Turtle(x, 2);

${trail}`,
  },
  wideStep: {
    title: 'メソッドを上書きする仕組みを確かめよう',
    generation: generation('modifier'),
    program: `Stride walk = new WideStride();
int y = walk.Length(3);
Turtle 亀 = new Turtle(2, y);

${stride}`,
  },
  extendedPath: {
    title: '基本クラスの結果を利用しよう',
    generation: generation('return'),
    program: `Path route = new LongPath();
int end = route.End(2);
Turtle 亀 = new Turtle(end, 2);

${extended}`,
  },
  chooseScale: {
    title: '抽象クラスの実装を選ぼう',
    generation: generation('construction'),
    program: `Scale scale = new HalfScale();
int side = scale.Apply(6);
Turtle 亀 = new Turtle(side, side);

${scale}`,
  },
  chooseStepImplementation: {
    title: 'インターフェースの実装を選ぼう',
    generation: generation('construction'),
    program: `IStep step = new SingleStep();
int end = step.Advance(2);
Turtle 亀 = new Turtle(end, 1);

${step}`,
  },
  hillRoute: {
    title: '継承したメソッドを呼び分けよう',
    generation: generation('member'),
    program: `HillTrail hill = new HillTrail();
int end = hill.Distance(3);
Turtle 亀 = new Turtle(1, end);

${trail}`,
  },
  walkStride: {
    title: '実際の型から歩幅を求めよう',
    generation: generation('construction'),
    program: `Stride walk = new Stride();
int width = walk.Length(3);
Turtle 亀 = new Turtle(width, 0);

${stride}`,
  },
  pathOverride: {
    title: '基本クラスから受け取った値を使おう',
    generation: generation('arithmeticOperator'),
    program: `LongPath path = new LongPath();
int end = path.End(3);
Turtle 亀 = new Turtle(3, end);

${extended}`,
  },
  scaledSize: {
    title: '実装ごとの結果を比べよう',
    generation: generation('construction'),
    program: `Scale scale = new FullScale();
int x = scale.Apply(5);
Turtle 亀 = new Turtle(x, 1);

${scale}`,
  },
  stepSequence: {
    title: '実装に応じて位置を更新しよう',
    generation: generation('construction'),
    program: `IStep move = new DoubleStep();
int x = move.Advance(0);
x = move.Advance(x);
Turtle 亀 = new Turtle(x, 2);

${step}`,
  },
  basicHill: {
    title: '親子のメソッドを区別しよう',
    generation: generation('member'),
    program: `HillTrail trail = new HillTrail();
int y = trail.Climb(2);
Turtle 亀 = new Turtle(1, y);

${trail}`,
  },
  basicStride: {
    title: '歩幅と実際の型を比べよう',
    generation: generation('modifier', 'construction'),
    program: `Stride stride = new WideStride();
int width = stride.Length(2);
Turtle 亀 = new Turtle(width, 2);

${stride}`,
  },
  basicScale: {
    title: '抽象メソッドの結果を追おう',
    generation: generation('construction'),
    program: `Scale scale = new FullScale();
int y = scale.Apply(4);
Turtle 亀 = new Turtle(1, y);

${scale}`,
  },
  joinPaths: {
    title: '基本クラスと派生クラスの処理を追おう',
    generation: generation('return', 'arithmeticOperator'),
    program: `Path path = new LongPath();
int start = 2;
int end = path.End(start);
Turtle 亀 = new Turtle(start, end);

${extended}`,
  },
  twoSteps: {
    title: '二つの実装の違いを追おう',
    generation: generation('construction'),
    program: `IStep a = new DoubleStep();
IStep b = new SingleStep();
int x = a.Advance(1);
int y = b.Advance(1);
Turtle 亀 = new Turtle(x, y);

${step}`,
  },
  repeatHill: {
    title: '坂道の高さと距離を計算しよう',
    generation: generation('member'),
    program: `HillTrail trail = new HillTrail();
int height = trail.Climb(1);
int width = trail.Distance(height);
Turtle 亀 = new Turtle(width, height);

${trail}`,
  },
  combineStride: {
    title: '異なる歩幅で順番に進もう',
    generation: generation('construction'),
    program: `Stride stride = new Stride();
int x = stride.Length(1);
stride = new WideStride();
int y = stride.Length(x);
Turtle 亀 = new Turtle(x, y);

${stride}`,
  },
  stepArgument: {
    title: '引数で受け取った実装を使おう',
    generation: generation('construction'),
    program: `IStep step = new SingleStep();
int x = Walk(step);
step = new DoubleStep();
int y = Walk(step);
Turtle 亀 = new Turtle(x, y);

int Walk(IStep move)
{
    int first = move.Advance(0);
    return move.Advance(first);
}

${step}`,
  },
  scaleChain: {
    title: '異なる倍率を順に適用しよう',
    generation: generation('construction'),
    program: `Scale first = new HalfScale();
Scale second = new FullScale();
int x = first.Apply(6);
int y = second.Apply(x);
int gap = x - y;
Turtle 亀 = new Turtle(x, gap);

${scale}`,
  },
  pathSum: {
    title: 'それぞれの道の終点を求めよう',
    generation: generation('construction'),
    program: `Path road = new Path();
int origin = 1;
int x = road.End(origin);
road = new LongPath();
int y = road.End(x);
Turtle 亀 = new Turtle(x, y);

${extended}`,
  },
} as const;
