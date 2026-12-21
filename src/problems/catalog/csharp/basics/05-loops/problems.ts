import { generation } from '../generation';

export const problems = {
  countWhile: {
    title: '条件によって繰り返そう',
    program: `Turtle 亀 = new Turtle();
int remaining = 3;
while (remaining > 0)
{
    亀.前に進む();
    remaining--;
}`,
  },
  countFor: {
    title: '決まった回数繰り返そう',
    program: `Turtle 亀 = new Turtle();
for (int i = 0; i < 3; i++)
{
    亀.前に進む();
}`,
  },
  turnInLoop: {
    title: '繰り返しの中で分岐しよう',
    program: `Turtle 亀 = new Turtle();
for (int i = 0; i < 4; i++)
{
    if (i == 2)
    {
        亀.右を向く();
    }
    亀.前に進む();
}`,
  },
  stopLoop: {
    title: '繰り返しを途中で終えよう',
    program: `Turtle 亀 = new Turtle();
for (int i = 0; i < 5; i++)
{
    if (i == 2)
    {
        break;
    }
    亀.前に進む();
}`,
  },
  skipStep: {
    title: '一回分の処理をスキップしよう',
    program: `Turtle 亀 = new Turtle();
for (int i = 0; i < 4; i++)
{
    if (i == 1)
    {
        continue;
    }
    亀.前に進む();
}`,
  },
  nestedLoops: {
    title: '二重ループで辺を描こう',
    program: `Turtle 亀 = new Turtle();
for (int side = 0; side < 2; side++)
{
    for (int i = 0; i < 2; i++)
    {
        亀.前に進む();
    }
    亀.右を向く();
}`,
  },
  countDown: {
    generation: generation('comparisonOperator'),
    title: '残りの回数を調べよう',
    program: `Turtle 亀 = new Turtle(2, 4);
int remaining = 2;
while (remaining > 0)
{
    亀.後に戻る();
    remaining--;
}`,
  },
  countTurns: {
    generation: generation('literal'),
    title: '回転の回数を追おう',
    program: `Turtle 亀 = new Turtle(2, 2);
for (int i = 0; i < 3; i++)
{
    亀.左を向く();
}
亀.前に進む();`,
  },
  turnAt: {
    generation: generation('comparisonOperator'),
    title: '繰り返しの中で向きを変えよう',
    program: `Turtle 亀 = new Turtle(2, 2);
for (int i = 1; i <= 3; i++)
{
    if (i == 2)
    {
        亀.左を向く();
    }
    亀.前に進む();
}`,
  },
  exitAt: {
    generation: generation(['break', 'continue']),
    title: '途中の条件を調べよう',
    program: `Turtle 亀 = new Turtle(2, 1);
for (int i = 1; i <= 4; i++)
{
    if (i == 3)
    {
        break;
    }
    亀.前に進む();
}`,
  },
  skipTurn: {
    generation: generation(['break', 'continue']),
    title: '回転の順序を追おう',
    program: `Turtle 亀 = new Turtle(2, 2);
for (int i = 0; i < 3; i++)
{
    if (i == 1)
    {
        continue;
    }
    亀.右を向く();
}
亀.前に進む();`,
  },
  repeatCorner: {
    generation: generation('comparisonOperator'),
    title: '条件を調べながら角を描こう',
    program: `Turtle 亀 = new Turtle(2, 2);
int i = 0;
while (i < 2)
{
    亀.前に進む();
    亀.右を向く();
    i++;
}`,
  },
  countBack: {
    generation: generation('literal'),
    title: '後退の回数を調べよう',
    program: `Turtle 亀 = new Turtle(2, 5);
for (int i = 0; i < 3; i++)
{
    亀.後に戻る();
}`,
  },
  turnAfter: {
    generation: generation('comparisonOperator'),
    title: '反復中の比較を追おう',
    program: `Turtle 亀 = new Turtle(2, 2);
for (int i = 1; i <= 3; i++)
{
    亀.前に進む();
    if (i == 1)
    {
        亀.右を向く();
    }
}`,
  },
  earlyExit: {
    generation: generation(['break', 'continue']),
    title: '進む回数を決めよう',
    program: `Turtle 亀 = new Turtle(1, 5);
for (int i = 0; i < 4; i++)
{
    if (i == 1)
    {
        break;
    }
    亀.後に戻る();
}`,
  },
  skipMove: {
    generation: generation(['break', 'continue']),
    title: '繰り返しの途中で分岐しよう',
    program: `Turtle 亀 = new Turtle(2, 2);
for (int i = 0; i < 4; i++)
{
    if (i == 2)
    {
        continue;
    }
    亀.前に進む();
    亀.左を向く();
}`,
  },
  whileBack: {
    generation: generation('comparisonOperator'),
    title: '条件を調べながら後退しよう',
    program: `Turtle 亀 = new Turtle(2, 4);
int i = 0;
while (i < 2)
{
    亀.後に戻る();
    i++;
}`,
  },
  repeatTurn: {
    generation: generation('literal'),
    title: '向きの変化を数えよう',
    program: `Turtle 亀 = new Turtle();
for (int i = 0; i < 2; i++)
{
    亀.右を向く();
}`,
  },
  repeatStep: {
    generation: generation('comparisonOperator'),
    title: 'カウンタの範囲を調べよう',
    program: `Turtle 亀 = new Turtle();
for (int i = 1; i <= 4; i++)
{
    亀.前に進む();
}`,
  },
  turnOnEven: {
    generation: generation('comparisonOperator'),
    title: '偶数のときの処理を追おう',
    program: `Turtle 亀 = new Turtle(2, 2);
for (int i = 1; i <= 3; i++)
{
    if (i % 2 == 0)
    {
        亀.右を向く();
    }
    亀.前に進む();
}`,
  },
  countedExit: {
    generation: generation(['break', 'continue']),
    title: '後退と回転を繰り返そう',
    program: `Turtle 亀 = new Turtle(3, 3);
for (int i = 0; i < 3; i++)
{
    if (i == 1)
    {
        break;
    }
    亀.後に戻る();
    亀.右を向く();
}`,
  },
  alternateSkip: {
    generation: generation(['break', 'continue']),
    title: '条件に応じて処理を選ぼう',
    program: `Turtle 亀 = new Turtle(1, 1);
for (int i = 0; i < 4; i++)
{
    if (i % 2 == 0)
    {
        continue;
    }
    亀.前に進む();
}`,
  },
  whileTurn: {
    generation: generation('comparisonOperator'),
    title: 'カウンタと向きを同時に追おう',
    program: `Turtle 亀 = new Turtle(3, 3);
int turns = 3;
while (turns > 1)
{
    亀.左を向く();
    亀.前に進む();
    turns--;
}`,
  },
  nestedTurns: {
    generation: generation(['break', 'continue']),
    title: '内側と外側の回数を追おう',
    program: `Turtle 亀 = new Turtle(3, 3);
for (int side = 1; side <= 2; side++)
{
    for (int i = 0; i < 2; i++)
    {
        if (i == 0)
        {
            continue;
        }
        亀.前に進む();
    }
    亀.左を向く();
}`,
  },
  linkedCounter: {
    generation: generation(['break', 'continue']),
    title: '繰り返しながら合計を更新しよう',
    program: `int total = 0;
for (int i = 1; i <= 3; i++)
{
    if (i == 2)
    {
        continue;
    }
    total += i;
}
Turtle 亀 = new Turtle(total, 1);`,
  },
  nestedSteps: {
    generation: generation('comparisonOperator'),
    title: '繰り返しの後に後退しよう',
    program: `Turtle 亀 = new Turtle(3, 3);
int steps = 2;
while (steps > 0)
{
    亀.前に進む();
    亀.右を向く();
    steps--;
}
亀.後に戻る();`,
  },
} as const;
