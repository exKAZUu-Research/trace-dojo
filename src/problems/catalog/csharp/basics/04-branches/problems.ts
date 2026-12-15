import { generation } from '../generation';

export const problems = {
  firstIf: {
    title: '真偽値で動きを決めよう',
    program: `bool turn = false;
bool move = true;
Turtle 亀 = new Turtle();
if (turn)
{
    亀.右を向く();
}
if (move)
{
    亀.前に進む();
}`,
  },
  storeCondition: {
    title: '比較の結果を使おう',
    program: `int steps = 3;
bool canMove = steps > 0;
Turtle 亀 = new Turtle();
if (canMove)
{
    亀.前に進む();
}`,
  },
  choosePath: {
    title: '条件によって処理を変えよう',
    program: `int steps = 2;
Turtle 亀 = new Turtle(2, 2);
if (steps >= 3)
{
    亀.前に進む();
}
else
{
    亀.後に戻る();
}`,
  },
  combineConditions: {
    title: '条件の組み合わせと短絡評価を追おう',
    program: `bool blocked = true;
int steps = 2;
Turtle 亀 = new Turtle(2, 2);
if (steps != 0 && !blocked)
{
    亀.前に進む();
}
if (blocked || steps == 0)
{
    亀.右を向く();
}`,
  },
  orderedChoices: {
    title: '複数の処理から選ぼう',
    program: `int distance = 3;
Turtle 亀 = new Turtle(2, 2);
if (distance < 2)
{
    亀.右を向く();
}
else if (distance <= 4)
{
    亀.左を向く();
}
else
{
    亀.後に戻る();
}
亀.前に進む();`,
  },
  moveIf: {
    generation: generation('literal'),
    title: '真偽値を使って進もう',
    program: `bool move = true;
Turtle 亀 = new Turtle();
if (move)
{
    亀.前に進む();
}`,
  },
  chooseTurn: {
    generation: generation('comparisonOperator'),
    title: '比較の結果で向きを決めよう',
    program: `int x = 2;
bool turn = x == 2;
Turtle 亀 = new Turtle(x, 1);
if (turn)
{
    亀.右を向く();
}
亀.前に進む();`,
  },
  checkBoth: {
    generation: generation('logicalOperator'),
    title: '二つの条件を組み合わせよう',
    program: `int steps = 2;
bool blocked = true;
Turtle 亀 = new Turtle();
if (steps > 0 && !blocked)
{
    亀.前に進む();
}
else
{
    亀.右を向く();
}`,
  },
  chooseFallback: {
    generation: generation('logicalOperator'),
    title: '条件に応じて道を選ぼう',
    program: `bool blocked = false;
int steps = 0;
Turtle 亀 = new Turtle(2, 2);
if (blocked || steps == 0)
{
    亀.右を向く();
}
else
{
    亀.前に進む();
}`,
  },
  selectRoute: {
    generation: generation('comparisonOperator'),
    title: '順番に条件を調べよう',
    program: `int level = 3;
Turtle 亀 = new Turtle(2, 2);
if (level > 3)
{
    亀.左を向く();
}
else if (level > 1)
{
    亀.右を向く();
}
亀.前に進む();`,
  },
  checkLimit: {
    generation: generation('comparisonOperator'),
    title: '境界の値で分岐しよう',
    program: `int width = 3;
bool turn = width >= 3;
Turtle 亀 = new Turtle(2, 1);
if (turn)
{
    亀.左を向く();
}
亀.前に進む();`,
  },
  chooseStep: {
    generation: generation('literal'),
    title: '真偽値と進む向きを追おう',
    program: `bool reverse = false;
Turtle 亀 = new Turtle(1, 2);
if (reverse)
{
    亀.後に戻る();
}
else
{
    亀.前に進む();
}`,
  },
  checkEither: {
    generation: generation('logicalOperator'),
    title: '二つの比較を組み合わせよう',
    program: `int x = 1;
int y = 3;
Turtle 亀 = new Turtle(x, y);
if (x < 2 || y < 2)
{
    亀.右を向く();
}
亀.前に進む();`,
  },
  choosePriority: {
    generation: generation('comparisonOperator'),
    title: '分岐の順序を追おう',
    program: `int turns = 2;
Turtle 亀 = new Turtle(3, 3);
if (turns == 0)
{
    亀.前に進む();
}
else if (turns == 1)
{
    亀.右を向く();
}
else
{
    亀.左を向く();
}`,
  },
  chooseDistance: {
    generation: generation('logicalOperator'),
    title: '否定を含む条件を追おう',
    program: `int steps = 2;
bool blocked = false;
Turtle 亀 = new Turtle(1, 1);
if (!blocked && steps > 2)
{
    亀.前に進む();
}
else
{
    亀.右を向く();
}`,
  },
  compareSteps: {
    generation: generation('comparisonOperator'),
    title: '歩数を比べよう',
    program: `int steps = 3;
Turtle 亀 = new Turtle();
if (steps <= 3)
{
    亀.前に進む();
}`,
  },
  selectHeading: {
    generation: generation('literal'),
    title: '向きを選ぼう',
    program: `bool turn = false;
Turtle 亀 = new Turtle(2, 3);
if (turn)
{
    亀.右を向く();
}
else
{
    亀.左を向く();
}`,
  },
  checkFlags: {
    generation: generation('logicalOperator'),
    title: '二つの真偽値を使おう',
    program: `bool blocked = true;
bool finished = false;
Turtle 亀 = new Turtle();
if (blocked || finished)
{
    亀.右を向く();
}`,
  },
  compareBalance: {
    generation: generation('comparisonOperator'),
    title: '二つの座標で分岐しよう',
    program: `int x = 2;
int y = 3;
x++;
Turtle 亀 = new Turtle(x, y);
if (x < y)
{
    亀.左を向く();
}
else
{
    亀.右を向く();
}
亀.前に進む();`,
  },
  chooseRange: {
    generation: generation('logicalOperator'),
    title: '範囲を調べて進もう',
    program: `int x = 4;
Turtle 亀 = new Turtle(x, 2);
if (x >= 2 && x < 4)
{
    亀.前に進む();
}
else
{
    亀.後に戻る();
}`,
  },
  followUpdate: {
    generation: generation('comparisonOperator'),
    title: '更新した値と比較結果を使おう',
    program: `int steps = 2;
bool turn = steps != 2;
steps++;
Turtle 亀 = new Turtle(1, steps);
if (turn)
{
    亀.右を向く();
}
亀.前に進む();`,
  },
  negateChoice: {
    generation: generation('logicalOperator'),
    title: '条件の否定を使って分岐しよう',
    program: `int y = 2;
bool blocked = y == 2;
Turtle 亀 = new Turtle(2, y);
if (!blocked || y < 3)
{
    亀.左を向く();
}
亀.前に進む();`,
  },
  nestedChoice: {
    generation: generation('comparisonOperator'),
    title: '分岐の中で条件を調べよう',
    program: `int x = 2;
int y = 3;
Turtle 亀 = new Turtle(x, y);
if (y >= 3)
{
    亀.右を向く();
    if (x == 2)
    {
        亀.前に進む();
    }
}
亀.前に進む();`,
  },
  routeFlags: {
    generation: generation('logicalOperator'),
    title: '条件で変化した真偽値を使おう',
    program: `int steps = 2;
bool blocked = false;
bool turn = false;
if (steps < 2 || !blocked)
{
    turn = true;
}
Turtle 亀 = new Turtle(2, 2);
if (turn)
{
    亀.左を向く();
}
亀.前に進む();`,
  },
  linkedBranches: {
    generation: generation('comparisonOperator'),
    title: '最初の分岐の結果を次に使おう',
    program: `int x = 2;
if (x >= 2)
{
    x++;
}
else
{
    x--;
}
Turtle 亀 = new Turtle(x, 2);
if (x == 3)
{
    亀.右を向く();
}
亀.前に進む();`,
  },
} as const;
