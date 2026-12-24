import { generation } from '../../../java/selectors';

export const problems = {
  phpDoubleLoop1: {
    title: '二重ループ(1)',
    program: `<?php
$t = new Turtle(<0-2>, <0-2>);
for ($i = 0; $i < 3; $i++) {
    for ($j = 0; $j < <2-4>; $j++) {
        $t->前に進む();
    }
    $t->右を向く();
}`,
  },
  phpDoubleLoop2: {
    title: '二重ループ(2)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
for ($i = 3; $i > 0; $i--) {
    for ($j = 0; $j < $i; $j++) {
        $t->前に進む();
    }
    $t->右を向く();
}`,
  },
  phpDoubleLoop3: {
    title: '二重ループ(3)',
    program: `<?php
$t = new Turtle(<0-2>, 0);
for ($i = 0; $i < 2; $i++) {
    for ($j = 0; $j < <1-4>; $j++) {
        $t->前に進む();
    }
    $t->右を向く();
    for ($k = 0; $k <= $i; $k++) {
        $t->前に進む();
    }
    $t->左を向く();
}`,
  },
  phpDoubleLoop4: {
    title: '二重ループ(4)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
for ($i = 1; $i <= 2; $i++) {
    $j = $i;
    while ($j >= 0) {
        $t->前に進む();
        $j--;
    }
    $t->右を向く();
}`,
  },
  phpIf1: {
    title: 'if文を使おう(1)',
    program: `<?php
$t = new Turtle(<0-2>, 0);
for ($i = 0; $i < <7-9>; $i++) {
    $t->前に進む();
    if ($i % 3 === 2) {
        $t->右を向く();
    }
}`,
  },
  phpIf2: {
    title: 'if文を使おう(2)',
    program: `<?php
$t = new Turtle(<0-3>, 0);
for ($i = 0; $i < <4-6>; $i++) {
    $t->前に進む();
    if ($i % 2 === 0) {
        $t->右を向く();
    } else {
        $t->左を向く();
    }
}`,
  },
  phpIf3: {
    title: 'if文を使おう(3)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
for ($i = 0; $i < 2; $i++) {
    for ($j = 0; $j < 3; $j++) {
        if ($j % 2 === 0) {
            $t->前に進む();
        } else {
            $t->右を向く();
        }
    }
    $t->左を向く();
}`,
  },
  phpIf4: {
    title: 'if文を使おう(4)',
    program: `<?php
$t = new Turtle(<0-3>, 0);
$limit = <2-4>;
for ($i = 0; $i < 5; $i++) {
    if ($i >= $limit) {
        $t->右を向く();
    }
    $t->前に進む();
}`,
  },
  phpChallengeI4GridAccumulator: {
    generation: generation.branches,
    title: '二重ループの合計',
    program: `<?php
$sum = <0-3>;
for ($i = 0; $i < 2; $i++) {
    for ($j = 0; $j < 2; $j++) {
        $sum += $i + $j;
    }
}
$t = new Turtle($sum, 1);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI4ComparedCounters: {
    generation: generation.branches,
    title: '二つの番号を比べる',
    program: `<?php
$t = new Turtle(<1-4>, <1-4>);
for ($i = 0; $i < 2; $i++) {
    for ($j = 0; $j < 3; $j++) {
        if ($i === $j) {
            $t->右を向く();
        } else {
            $t->前に進む();
        }
    }
}`,
  },
  phpChallengeI4UpdatedCondition: {
    generation: generation.branches,
    title: '更新してから判定',
    program: `<?php
$t = new Turtle(<1-4>, 2);
$n = <0-2>;
for ($i = 0; $i < 4; $i++) {
    $n++;
    if ($n < 3) {
        $t->右を向く();
    } else {
        $t->前に進む();
    }
}`,
  },
  phpChallengeI4IndependentConditions: {
    generation: generation.branches,
    title: '続けて行う二つの判定',
    program: `<?php
$t = new Turtle(<1-4>, <2-5>);
$state = 0;
for ($i = 0; $i < 2; $i++) {
    if ($state === 0) {
        $state = 1;
        $t->右を向く();
    }
    if ($state === 1) {
        $t->前に進む();
    }
}`,
  },
  phpChallengeI4NestedConditions: {
    generation: generation.branches,
    title: '判定の中の判定',
    program: `<?php
$t = new Turtle(<1-4>, <2-5>);
for ($i = 0; $i < 3; $i++) {
    if ($i > 0) {
        if ($i === 1) {
            $t->右を向く();
        } else {
            $t->前に進む();
        }
    }
    $t->前に進む();
}`,
  },
  phpChallengeI4BranchAssignment: {
    generation: generation.branches,
    title: '分岐で変わる値',
    program: `<?php
$x = <1-4>;
for ($i = 0; $i < 2; $i++) {
    if ($i === 0) {
        $x += 2;
    } else {
        $x--;
    }
}
$t = new Turtle($x, 2);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI4LaggedState: {
    generation: generation.branches,
    title: '一つ前の値で判定',
    program: `<?php
$t = new Turtle(<1-4>, <1-4>);
$previous = 0;
for ($i = 1; $i < 5; $i++) {
    if ($previous === 1) {
        $t->右を向く();
    } else {
        $t->前に進む();
    }
    $previous = $i;
}`,
  },
} as const;
