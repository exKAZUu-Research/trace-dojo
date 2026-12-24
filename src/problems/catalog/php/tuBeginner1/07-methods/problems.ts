import { generation } from '../../../java/selectors';

export const problems = {
  phpFunction1: {
    title: '関数を使おう(1)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
二歩前に進める($t);
$t->右を向く();
二歩前に進める($t);

function 二歩前に進める(Turtle $t): void
{
    $t->前に進む();
    $t->前に進む();
}`,
  },
  phpFunction2: {
    title: '関数を使おう(2)',
    program: `<?php
$t = new Turtle(<0-3>, 0);
N歩前に進める($t, <3-5>);
$t->右を向く();
N歩前に進める($t, 2);

function N歩前に進める(Turtle $t, int $n): void
{
    for ($i = 0; $i < $n; $i++) {
        $t->前に進む();
    }
}`,
  },
  phpFunction3: {
    title: '関数を使おう(3)',
    program: `<?php
$t = new Turtle(<1-4>, <0-3>);
角を描く($t);
$t->後に戻る();
角を描く($t);

function 角を描く(Turtle $t): void
{
    二歩前に進める($t);
    $t->右を向く();
}

function 二歩前に進める(Turtle $t): void
{
    $t->前に進む();
    $t->前に進む();
}`,
  },
  phpFunction4: {
    title: '関数を使おう(4)',
    program: `<?php
$t = new Turtle(<0-3>, <1-4>);
辺を描く($t, 2, 3);
辺を描く($t, 1, 2);

function 辺を描く(Turtle $t, int $length, int $sides): void
{
    for ($i = 0; $i < $sides; $i++) {
        for ($j = 0; $j < $length; $j++) {
            $t->前に進む();
        }
        $t->右を向く();
    }
}`,
  },
  phpReturn1: {
    title: 'return文を使おう(1)',
    program: `<?php
$t = new Turtle(<0-3>, 0);
$x = 二倍する(<2-4>);
N歩前に進める($t, $x);

function N歩前に進める(Turtle $t, int $n): void
{
    for ($i = 0; $i < $n; $i++) {
        $t->前に進む();
    }
}

function 二倍する(int $a): int
{
    return $a * 2;
}`,
  },
  phpReturn2: {
    title: 'return文を使おう(2)',
    program: `<?php
$t = new Turtle(<0-3>, 0);
N歩前に進める($t, 加算する(1, <1-3>));
$t->右を向く();
N歩前に進める($t, 加算する(1, 1));

function N歩前に進める(Turtle $t, int $n): void
{
    for ($i = 0; $i < $n; $i++) {
        $t->前に進む();
    }
}

function 加算する(int $a, int $b): int
{
    return $a + $b;
}`,
  },
  phpReturn3: {
    title: 'return文を使おう(3)',
    program: `<?php
$t = new Turtle(<1-3>, <3-6>);
for ($i = 0; $i < <3-5>; $i++) {
    if (偶数か($i)) {
        $t->右を向く();
        $t->前に進む();
    } else {
        $t->前に進む();
        $t->前に進む();
    }
}

function 偶数か(int $a): bool
{
    return $a % 2 === 0;
}`,
  },
  phpReturn4: {
    title: 'return文を使おう(4)',
    program: `<?php
$t = new Turtle(<0-5>, <1-4>);
for ($i = 1; $i < 4; $i++) {
    $n = 大きい方($i, 2);
    for ($j = 0; $j < $n; $j++) {
        $t->前に進む();
    }
    $t->右を向く();
}

function 大きい方(int $a, int $b): int
{
    if ($a > $b) {
        return $a;
    }
    return $b;
}`,
  },
  phpChallengeI7ValueSnapshot: {
    generation: generation.methods,
    title: '引数に渡した値',
    program: `<?php
$t = new Turtle(<1-4>, 0);
$n = <1-3>;
advance($t, $n);
$t->右を向く();
for ($i = 0; $i < $n; $i++) {
    $t->前に進む();
}

function advance(Turtle $t, int $n): void
{
    $n++;
    for ($j = 0; $j < $n; $j++) {
        $t->前に進む();
    }
}`,
  },
  phpChallengeI7ReturnedBudget: {
    generation: generation.methods,
    title: '返された残り',
    program: `<?php
$t = new Turtle(<0-3>, <1-4>);
$remaining = consume($t, 3);
$t->右を向く();
for ($i = 0; $i < $remaining; $i++) {
    $t->前に進む();
}

function consume(Turtle $t, int $budget): int
{
    $t->前に進む();
    $budget--;
    return $budget;
}`,
  },
  phpChallengeI7ReturnSkipsSuffix: {
    generation: generation.methods,
    title: '途中で戻る関数',
    program: `<?php
$t = new Turtle(<1-4>, <1-4>);
visit($t, 1);
$t->右を向く();
visit($t, 2);
$t->前に進む();
$t->左を向く();

function visit(Turtle $t, int $n): void
{
    $t->前に進む();
    if ($n === 1) {
        return;
    }
    $t->左を向く();
    $t->前に進む();
    $t->後に戻る();
}`,
  },
  phpChallengeI7ArgumentOrder: {
    generation: generation.methods,
    title: '二つの引数の順番',
    program: `<?php
$x = difference(<4-7>, 2);
$y = difference(5, $x);
$t = new Turtle($x, $y);
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->右を向く();
$t->前に進む();

function difference(int $left, int $right): int
{
    $result = $left - $right;
    return $result;
}`,
  },
  phpChallengeI7LocalShadow: {
    generation: generation.methods,
    title: '同じ名前の別の変数',
    program: `<?php
$t = new Turtle(<1-4>, 1);
$count = <1-3>;
localWalk($t);
$t->右を向く();
for ($i = 0; $i < $count; $i++) {
    $t->前に進む();
}

function localWalk(Turtle $t): void
{
    $count = 2;
    for ($j = 0; $j < $count; $j++) {
        $t->前に進む();
    }
    $count = 0;
}`,
  },
  phpChallengeI7CarriedReturn: {
    generation: generation.methods,
    title: '戻り値をもう一度渡す',
    program: `<?php
$t = new Turtle(<1-5>, 0);
$count = nextCount(<0-3>);
$count = nextCount($count);
for ($i = 0; $i < $count; $i++) {
    $t->前に進む();
}
$t->左を向く();
$t->前に進む();

function nextCount(int $n): int
{
    $result = $n + 1;
    return $result;
}`,
  },
  phpChallengeI7NestedCalls: {
    generation: generation.methods,
    title: '呼び出しの中の呼び出し',
    program: `<?php
$x = add(twice(1), twice(<0-3>));
$y = twice(add(1, 1));
$t = new Turtle($x, $y);
$t->後に戻る();
$t->左を向く();
$t->前に進む();
$t->前に進む();

function twice(int $n): int
{
    $result = $n * 2;
    return $result;
}

function add(int $a, int $b): int
{
    $sum = $a + $b;
    return $sum;
}`,
  },
} as const;
