import { generation } from '../../../java/selectors';

export const problems = {
  phpMultiObject1: {
    title: '複数のオブジェクトを使おう(1)',
    program: `<?php
$t1 = new Turtle(<0-3>, 1);
$t2 = new Turtle(<4-6>, 3);
$t1->前に進む();
$t1->右を向く();
$t2->前に進む();
$t2->左を向く();`,
  },
  phpMultiObject2: {
    title: '複数のオブジェクトを使おう(2)',
    program: `<?php
$t1 = new Turtle(<0-2>, 6);
$t2 = new Turtle(6, 0);
$t1->右を向く();
$t1->右を向く();
for ($i = 0; $i < 5; $i++) {
    $t1->前に進む();
    $t2->前に進む();
    if ($i % 2 === 0) {
        $t1->左を向く();
        $t2->左を向く();
    } else {
        $t1->右を向く();
        $t2->右を向く();
    }
}`,
  },
  phpMultiObject3: {
    title: '複数のオブジェクトを使おう(3)',
    program: `<?php
$t1 = new Turtle(0, <2-4>);
$t2 = new Turtle(<4-6>, 3);
$t3 = new Turtle(<4-6>, 2);
$t1->右を向く();
for ($i = 0; $i < 2; $i++) {
    while ($t1->前に進めるか()) {
        $t1->前に進む();
    }
    $t1->左を向く();
}
$t1->前に進む();`,
  },
  phpMultiObject4: {
    title: '複数のオブジェクトを使おう(4)',
    program: `<?php
$turtles = [];
for ($i = 0; $i < 3; $i++) {
    $turtles[] = new Turtle($i * 2, <0-3>);
}
for ($i = 0; $i < 2; $i++) {
    foreach ($turtles as $j => $t) {
        N歩前に進める($t, $j);
    }
}

function N歩前に進める(Turtle $t, int $n): void // atomic
{
    for ($i = 0; $i < $n; $i++) {
        $t->前に進む();
    }
}`,
  },
  phpGarbageCollection1: {
    title: 'ガベージコレクション(1)',
    program: `<?php
$t1 = new Turtle(<0-3>, 1);
$t1->前に進む();
$t1->右を向く();
$t2 = new Turtle(<3-6>, 4);
$t2->前に進む();
// $t2 が指していた亀は、どの変数からも参照されなくなって消える。
$t2 = $t1;
$t2->前に進む();`,
  },
  phpGarbageCollection2: {
    title: 'ガベージコレクション(2)',
    program: `<?php
$t1 = new Turtle(<0-3>, 1);
$t2 = $t1;
$t3 = new Turtle(<4-7>, 1);
$t3->前に進む();
// null は、何も参照していないことを示す特別な値。
$t1 = null;
$t2->前に進む();
$t2->右を向く();
$t3 = null;
$t2->前に進む();`,
  },
  phpGarbageCollection3: {
    title: 'ガベージコレクション(3)',
    program: `<?php
$turtles = [new Turtle(<0-3>, 1), new Turtle(<4-6>, 1)];
for ($i = 0; $i < count($turtles); $i++) {
    N歩前に進める($turtles[$i], 2);
}
// 置き換えられた亀は、どこからも参照されなくなって消える。
$turtles[0] = new Turtle(<1-3>, 0);
for ($i = 0; $i < count($turtles); $i++) {
    N歩前に進める($turtles[$i], $i + 1);
}

function N歩前に進める(Turtle $t, int $n): void // atomic
{
    for ($i = 0; $i < $n; $i++) {
        $t->前に進む();
    }
}`,
  },
  phpGarbageCollection4: {
    title: 'ガベージコレクション(4)',
    program: `<?php
$turtles = [];
for ($i = 0; $i < 4; $i++) {
    $turtles[] = new Turtle($i, <0-3>);
}
for ($i = 0; $i < 3; $i++) {
    // null を代入すると、その要素が指していた亀が消える。
    $turtles[$i] = null;
    for ($j = 0; $j < count($turtles); $j++) {
        if ($turtles[$j] !== null) {
            $turtles[$j]->前に進む();
        }
    }
}`,
  },
  phpGarbageCollection5: {
    title: 'ガベージコレクション(5)',
    program: `<?php
線を描く(<0-3>, 1, 0, 4);
線を描く(1, 5, 1, <2-5>);
$t = new Turtle(3, 3);

function 線を描く(int $x, int $y, int $turns, int $steps): void
{
    $t = new Turtle($x, $y);
    for ($i = 0; $i < $turns; $i++) {
        $t->右を向く();
    }
    for ($i = 0; $i < $steps; $i++) {
        $t->前に進む();
    }
    // 関数が終わると変数 $t がなくなり、亀も消える。
}`,
  },
  phpChallengeII1SharedHeading: {
    generation: generation.arrays,
    title: '同じ亀を指す二つの名前',
    program: `<?php
$first = new Turtle(<1-3>, 2);
$alias = $first;
$other = new Turtle(<4-6>, 2);
$first->前に進む();
$alias->右を向く();
$first->後に戻る();
$other->左を向く();
$other->後に戻る();
$alias->前に進む();
$first->左を向く();
$alias->前に進む();`,
  },
  phpChallengeII1SwapHandles: {
    generation: generation.arrays,
    title: '名前を交換した後の進路',
    program: `<?php
$left = new Turtle(<1-3>, 2);
$right = new Turtle(<4-6>, 2);
$left->右を向く();
$right->左を向く();
$saved = $left;
$left = $right;
$right = $saved;
$left->後に戻る();
$right->後に戻る();
$left->右を向く();
$left->前に進む();
$right->左を向く();
$right->前に進む();`,
  },
  phpChallengeII1PickedFromArray: {
    generation: generation.arrays,
    title: '配列から取り出した亀',
    program: `<?php
$a = new Turtle(<1-3>, 2);
$b = new Turtle(<4-6>, 2);
$pair = [$a, $b];
$selected = $pair[1];
$selected->左を向く();
$pair[1]->後に戻る();
$pair[0]->前に進む();
$selected->右を向く();
$pair[1]->前に進む();
$a->右を向く();
$pair[0]->後に戻る();
$b->前に進む();`,
  },
  phpChallengeII1SwitchActive: {
    generation: generation.arrays,
    title: '操作する亀の切り替え',
    program: `<?php
$first = new Turtle(<1-3>, 2);
$second = new Turtle(<4-6>, 2);
$active = $first;
$active->前に進む();
$active->右を向く();
$active = $second;
$active->左を向く();
$active->後に戻る();
$first->後に戻る();
$second->右を向く();
$active->前に進む();
$first->左を向く();`,
  },
  phpChallengeII1RepeatedEntry: {
    generation: generation.arrays,
    title: '配列に二回入れた亀',
    program: `<?php
$shared = new Turtle(<1-3>, 2);
$separate = new Turtle(<4-6>, 2);
$turns = [$shared, $shared, $separate];
foreach ($turns as $turtle) {
    $turtle->前に進む();
    $turtle->右を向く();
}
$turns[0]->前に進む();
$turns[1]->後に戻る();
$shared->前に進む();`,
  },
  phpChallengeII1LocalRebind: {
    generation: generation.arrays,
    title: '引数に入れ直した亀',
    program: `<?php
$a = new Turtle(<1-3>, 2);
$b = new Turtle(<4-6>, 2);
shift($a, $b);
$a->前に進む();
$b->前に進む();
$a->右を向く();
$a->後に戻る();

function shift(Turtle $selected, Turtle $other): void
{
    $selected->右を向く();
    $selected = $other;
    $selected->左を向く();
    $selected->後に戻る();
}`,
  },
  phpChallengeII1LoopVariable: {
    generation: generation.arrays,
    title: 'くり返しの後に残る変数',
    program: `<?php
$turtles = [new Turtle(<0-2>, 1), new Turtle(<2-4>, 1), new Turtle(<4-6>, 1)];
foreach ($turtles as $turtle) {
    $turtle->前に進む();
}
$turtle->右を向く();
// 配列からの参照がなくなっても、$turtle が指す亀は残る。
$turtles = [];
$turtle->前に進む();
$turtle->左を向く();
$turtle->前に進む();`,
  },
  phpChallengeII1ReturnedTurtle: {
    generation: generation.arrays,
    title: '関数が返した亀',
    program: `<?php
$t = 作って進める(<0-3>, 2);
$t->右を向く();
$t = 作って進める(<4-6>, 1);
$t->前に進む();
$t->左を向く();
$t->前に進む();

function 作って進める(int $x, int $n): Turtle
{
    $turtle = new Turtle($x, 0);
    for ($i = 0; $i < $n; $i++) {
        $turtle->前に進む();
    }
    return $turtle;
}`,
  },
} as const;
