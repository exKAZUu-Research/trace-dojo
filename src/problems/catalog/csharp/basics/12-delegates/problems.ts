import { argumentPairs, generation } from '../generation';

const turns = `void Clockwise()
{
    亀.右を向く();
}

void Counterclockwise()
{
    亀.左を向く();
}

delegate void Turn();`;

const moves = `void Single()
{
    亀.前に進む();
}

void Double()
{
    亀.前に進む();
    亀.前に進む();
}

delegate void Move();`;

const walk = `void Forward(int steps)
{
    for (int i = 0; i < steps; i++)
    {
        亀.前に進む();
    }
}

void Backward(int steps)
{
    for (int i = 0; i < steps; i++)
    {
        亀.後に戻る();
    }
}

delegate void Walk(int steps);`;

const transform = `int Advance(int value)
{
    int next = value + 1;
    return next;
}

int Retreat(int value)
{
    int next = value - 1;
    return next;
}

delegate int Transform(int value);`;

const repeat = `int Twice(Transform move, int start)
{
    int middle = move(start);
    return move(middle);
}

${transform}`;

const calculate = `int Add(int a, int b)
{
    return a + b;
}

int Subtract(int a, int b)
{
    return a - b;
}

delegate int Calculate(int a, int b);`;

const join = `void Follow(Turn turn)
{
    turn();
    亀.前に進む();
}

${turns}`;

export const problems = {
  bindTurn: {
    title: '関数をデリゲートに代入しよう',
    program: `Turtle 亀 = new Turtle(3, 3);
Turn turn = Clockwise;
turn();
亀.前に進む();

${turns}`,
  },
  rebindMove: {
    title: '呼び出す関数を切り替えよう',
    program: `Turtle 亀 = new Turtle();
Move move = Single;
move();
亀.右を向く();
move = Double;
move();
move();

${moves}`,
  },
  walkArgument: {
    title: 'デリゲートに引数を渡そう',
    program: `Turtle 亀 = new Turtle(3, 3);
Walk walk = Forward;
walk(2);
walk = Backward;
walk(1);

${walk}`,
  },
  transformValue: {
    title: 'デリゲートの戻り値を使おう',
    program: `Transform move = Advance;
int x = move(2);
move = Retreat;
int y = move(x);
Turtle 亀 = new Turtle(x, y);

${transform}`,
  },
  passTransform: {
    title: '関数にデリゲートを渡そう',
    program: `int x = Twice(Advance, 3);
int y = Twice(Retreat, 3);
Turtle 亀 = new Turtle(x, y);

${repeat}`,
  },
  turnBinding: {
    title: '方向転換の処理を選ぼう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(3, 3);
Turn turn = Counterclockwise;
turn();
亀.前に進む();

${turns}`,
  },
  switchWalk: {
    title: '途中で関数を切り替えよう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(3, 3);
Walk walk = Backward;
walk(2);
walk = Forward;
walk(1);

${walk}`,
  },
  returnMove: {
    title: '呼び出しの結果を受け取ろう',
    generation: generation('call'),
    program: `Transform first = Retreat;
Transform second = Advance;
int x = first(4);
int y = second(x);
Turtle 亀 = new Turtle(x, y);

${transform}`,
  },
  twoInputs: {
    title: '二つの引数を使おう',
    generation: argumentPairs,
    program: `Calculate combine = Subtract;
int y = combine(4, 1);
Turtle 亀 = new Turtle(1, y);

${calculate}`,
  },
  passTurn: {
    title: '引数にする関数を選ぼう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(3, 3);
Follow(Counterclockwise);
Follow(Clockwise);

${join}`,
  },
  moveBinding: {
    title: '代入した関数を呼び出そう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(3, 3);
Move move = Double;
move();
亀.右を向く();
move();

${moves}`,
  },
  walkChoice: {
    title: '進む方向と歩数を追おう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(3, 3);
Walk walk = Forward;
walk(2);
亀.右を向く();
walk(1);

${walk}`,
  },
  signedOffset: {
    title: '戻り値で座標を更新しよう',
    generation: generation('call'),
    program: `Transform first = Advance;
Transform second = Retreat;
int x = first(3);
int y = second(x);
Turtle 亀 = new Turtle(x, y);

${transform}`,
  },
  calculateBoth: {
    title: '関数を切り替えて計算しよう',
    generation: generation('assignment'),
    program: `Calculate combine = Add;
int x = combine(3, 2);
combine = Subtract;
int y = combine(3, 2);
Turtle 亀 = new Turtle(x, y);

${calculate}`,
  },
  repeatMove: {
    title: '同じ関数を繰り返し使おう',
    generation: generation('assignment'),
    program: `int x = Twice(Retreat, 4);
Turtle 亀 = new Turtle(x, 4);

${repeat}`,
  },
  bindDirection: {
    title: 'デリゲートで向きを変えよう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(3, 3);
Turn turn = Clockwise;
亀.前に進む();
turn();

${turns}`,
  },
  bindDistance: {
    title: '代入した処理で進もう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(3, 3);
Move move = Single;
move();

${moves}`,
  },
  callTransform: {
    title: '渡した値の変化を追おう',
    generation: generation('assignment'),
    program: `Transform shift = Retreat;
int y = shift(3);
Turtle 亀 = new Turtle(3, y);

${transform}`,
  },
  walkAgain: {
    title: '歩数を変えて関数を呼ぼう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(3, 3);
Walk walk = Backward;
walk(1);
亀.左を向く();
walk(2);

${walk}`,
  },
  adjustBoth: {
    title: '二つの処理を使い分けよう',
    generation: generation('call'),
    program: `Transform across = Retreat;
Transform up = Advance;
int x = across(3);
int y = up(3);
Turtle 亀 = new Turtle(x, y);

${transform}`,
  },
  repeatSum: {
    title: '同じ計算の結果を再利用しよう',
    generation: generation('assignment'),
    program: `Calculate combine = Add;
int x = combine(3, 1);
int y = combine(x, 1);
Turtle 亀 = new Turtle(x, y);

${calculate}`,
  },
  switchTurn: {
    title: '向きを変える処理を切り替えよう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(3, 3);
Turn turn = Counterclockwise;
turn();
亀.前に進む();
turn = Clockwise;
turn();
亀.後に戻る();

${turns}`,
  },
  rememberMove: {
    title: '代入した関数を別の変数に残そう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(1, 1);
Move move = Double;
Move first = move;
move = Single;
move();
亀.右を向く();
first();
move();

${moves}`,
  },
  transformSequence: {
    title: '途中の値を次の関数に渡そう',
    generation: generation('assignment'),
    program: `Transform shift = Advance;
int x = Twice(shift, 3);
shift = Retreat;
int y = shift(x);
Turtle 亀 = new Turtle(x, y);

${repeat}`,
  },
  followTurns: {
    title: '曲がり方を選んで道を描こう',
    generation: generation('assignment'),
    program: `Turtle 亀 = new Turtle(3, 3);
Turn turn = Clockwise;
Follow(turn);
Follow(turn);
turn = Counterclockwise;
Follow(turn);

${join}`,
  },
} as const;
