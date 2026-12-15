import { generation } from '../generation';

const counter = `class Counter
{
    public int Value;

    public void Add(int amount)
    {
        Value += amount;
    }
}`;

const position = `class Position
{
    public int X;
    public int Y;

    public Position(int x, int y)
    {
        this.X = x;
        this.Y = y;
    }
}`;

const meter = `class Meter
{
    private int value;

    public void Move(int distance)
    {
        value += distance;
    }

    public int Read()
    {
        return value;
    }
}`;

const gauge = `class Gauge
{
    public int Level { get; private set; }

    public Gauge(int level)
    {
        Level = level;
    }

    public void Adjust()
    {
        Level += 1;
    }
}`;

const tickets = `class Ticket
{
    public static int Count;
    public int Number { get; private set; }

    public Ticket()
    {
        Count++;
        Number = Count;
    }
}`;

const range = `class Range
{
    public int Start { get; private set; }
    public int End { get; private set; }

    public Range(int start, int end)
    {
        Start = start;
        End = end;
    }

    public int Length()
    {
        return End - Start;
    }
}`;

const slider = `class Slider
{
    public int Value { get; private set; }

    public Slider(int value)
    {
        Value = value;
    }

    public void Increase()
    {
        Value++;
    }

    public void Decrease()
    {
        Value--;
    }
}`;

export const problems = {
  useCounter: {
    title: 'インスタンスのメソッドを呼ぼう',
    program: `Counter counter = new Counter();
counter.Add(2);
counter.Add(1);
Turtle 亀 = new Turtle(counter.Value, 0);

${counter}`,
  },
  initialPosition: {
    title: 'コンストラクターで初期化しよう',
    program: `Position start = new Position(2, 4);
Turtle 亀 = new Turtle(start.X, start.Y);

${position}`,
  },
  privateMeter: {
    title: '非公開の値をメソッドで扱おう',
    program: `Meter meter = new Meter();
meter.Move(3);
int x = meter.Read();
Turtle 亀 = new Turtle(x, 1);

${meter}`,
  },
  levelProperty: {
    title: 'プロパティを通して値を読もう',
    program: `Gauge gauge = new Gauge(2);
int x = gauge.Level;
gauge.Adjust();
Turtle 亀 = new Turtle(x, gauge.Level);

${gauge}`,
  },
  ticketCount: {
    title: 'インスタンスの値と共通の値を比べよう',
    program: `Ticket first = new Ticket();
Ticket second = new Ticket();
Turtle 亀 = new Turtle(first.Number, Ticket.Count);

${tickets}`,
  },
  addValue: {
    title: 'メソッドで値を増やそう',
    generation: generation('member'),
    program: `Counter steps = new Counter();
steps.Add(4);
Turtle 亀 = new Turtle(1, steps.Value);

${counter}`,
  },
  offsetPosition: {
    title: '初期化する値の順序を追おう',
    generation: generation('construction'),
    program: `Position goal = new Position(3, 1);
Turtle 亀 = new Turtle(goal.X, goal.Y);

${position}`,
  },
  measureRoute: {
    title: 'メソッドから値を受け取ろう',
    generation: generation('return'),
    program: `Meter path = new Meter();
path.Move(2);
path.Move(3);
Turtle 亀 = new Turtle(path.Read(), 1);

${meter}`,
  },
  readLevel: {
    title: 'プロパティの変化を追おう',
    generation: generation('member'),
    program: `Gauge tank = new Gauge(1);
tank.Adjust();
Turtle 亀 = new Turtle(tank.Level, 1);

${gauge}`,
  },
  readTicket: {
    title: '共通のカウンターを調べよう',
    generation: generation('modifier'),
    program: `Ticket a = new Ticket();
Ticket b = new Ticket();
Turtle 亀 = new Turtle(Ticket.Count, b.Number);

${tickets}`,
  },
  chooseAxis: {
    title: '初期位置の座標を区別しよう',
    generation: generation('member'),
    program: `Position cell = new Position(1, 5);
Turtle 亀 = new Turtle(cell.Y, cell.X);

${position}`,
  },
  setPosition: {
    title: 'インスタンスを作るときの値を追おう',
    generation: generation('construction'),
    program: `Position start = new Position(3, 5);
start.Y--;
Turtle 亀 = new Turtle(start.X, start.Y);

${position}`,
  },
  sliderStep: {
    title: '呼び出すメソッドで値を変えよう',
    generation: generation('member'),
    program: `Slider knob = new Slider(3);
knob.Increase();
Turtle 亀 = new Turtle(knob.Value, 0);

${slider}`,
  },
  rangeWidth: {
    title: '二つのプロパティから幅を求めよう',
    generation: generation('member'),
    program: `Range span = new Range(1, 4);
int width = span.Length();
Turtle 亀 = new Turtle(span.Start, width);

${range}`,
  },
  shiftGauge: {
    title: 'プロパティの更新を追おう',
    generation: generation('assignmentOperator'),
    program: `Gauge gauge = new Gauge(3);
gauge.Adjust();
Turtle 亀 = new Turtle(2, gauge.Level);

${gauge}`,
  },
  startPair: {
    title: '二つの初期値を渡そう',
    generation: generation('construction'),
    program: `Position origin = new Position(4, 1);
Turtle 亀 = new Turtle(origin.X, origin.Y);

${position}`,
  },
  adjustKnob: {
    title: 'メソッドで位置を変えよう',
    generation: generation('member'),
    program: `Slider knob = new Slider(4);
knob.Decrease();
Turtle 亀 = new Turtle(1, knob.Value);

${slider}`,
  },
  readSpan: {
    title: 'プロパティを読み取ろう',
    generation: generation('member'),
    program: `Range span = new Range(2, 5);
Turtle 亀 = new Turtle(span.Start, span.End);

${range}`,
  },
  meterMoves: {
    title: '複数回の呼び出しを追おう',
    generation: generation('member', 'arithmeticOperator'),
    program: `Meter meter = new Meter();
meter.Move(3);
int x = meter.Read();
meter.Move(2);
Turtle 亀 = new Turtle(x, meter.Read() - 1);

${meter}`,
  },
  axisPair: {
    title: 'インスタンスを使い分けよう',
    generation: generation('construction'),
    program: `Position start = new Position(2, 1);
Position end = new Position(5, 3);
Turtle 亀 = new Turtle(start.Y, end.X);

${position}`,
  },
  widthOrigin: {
    title: '幅と端の位置を比べよう',
    generation: generation('member'),
    program: `Range path = new Range(2, 6);
int width = path.Length();
Turtle 亀 = new Turtle(width, path.End);

${range}`,
  },
  separateSliders: {
    title: 'それぞれの値を変えよう',
    generation: generation('member'),
    program: `Slider left = new Slider(3);
Slider right = new Slider(2);
left.Increase();
right.Decrease();
Turtle 亀 = new Turtle(left.Value, right.Value);

${slider}`,
  },
  ticketSequence: {
    title: '発行順と総数を追おう',
    generation: generation('modifier', 'arithmeticOperator'),
    program: `Ticket first = new Ticket();
int start = Ticket.Count;
Ticket second = new Ticket();
int gap = second.Number - first.Number;
Turtle 亀 = new Turtle(start + gap, Ticket.Count);

${tickets}`,
  },
  rangePair: {
    title: '二つの範囲から長さを求めよう',
    generation: generation('member'),
    program: `Range path = new Range(1, 4);
Range side = new Range(2, 6);
int width = path.Length();
int height = side.End - side.Start;
Turtle 亀 = new Turtle(width, height);

${range}`,
  },
  linkedKnob: {
    title: '共有するインスタンスを追おう',
    generation: generation('member'),
    program: `Slider knob = new Slider(3);
Slider linked = knob;
linked.Decrease();
int x = knob.Value;
knob.Increase();
Turtle 亀 = new Turtle(x, linked.Value);

${slider}`,
  },
} as const;
