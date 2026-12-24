import { generation } from '../../../java/selectors';

export const problems = {
  phpBreak1: {
    title: 'break文を使おう(1)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
while (true) {
    if (!$t->前に進めるか()) {
        break;
    }
    $t->前に進む();
}`,
  },
  phpBreak2: {
    title: 'break文を使おう(2)',
    program: `<?php
$t = new Turtle(<2-5>, <3-5>);
while (true) {
    if (!$t->前に進めるか()) {
        break;
    }
    $t->前に進む();
    $t->右を向く();
    if (!$t->前に進めるか()) {
        break;
    }
    $t->前に進む();
    $t->左を向く();
}`,
  },
  phpBreak3: {
    title: 'break文を使おう(3)',
    program: `<?php
$t = new Turtle(<3-6>, <4-6>);
for ($i = 0; $i < 3; $i++) {
    while (true) {
        $t->前に進む();
        if (!$t->前に進めるか()) {
            break;
        }
    }
    $t->右を向く();
}`,
  },
  phpBreak4: {
    title: 'break文を使おう(4)',
    program: `<?php
$t = new Turtle(<1-3>, <0-3>);
for ($i = 0; $i < 4; $i++) {
    for ($j = 0; $j < 2; $j++) {
        if ($i + $j === <2-4>) {
            break 2;
        }
        $t->前に進む();
    }
    $t->右を向く();
}`,
  },
  phpContinue1: {
    title: 'continue文を使おう(1)',
    program: `<?php
$t = new Turtle(<0-3>, 0);
for ($i = 0; $i < <4-6>; $i++) {
    if ($i === 1) {
        continue;
    }
    $t->前に進む();
}`,
  },
  phpContinue2: {
    title: 'continue文を使おう(2)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
for ($i = 0; $i < <5-7>; $i++) {
    if ($i % 3 === 1) {
        $t->右を向く();
        continue;
    }
    $t->前に進む();
}`,
  },
  phpContinue3: {
    title: 'continue文を使おう(3)',
    program: `<?php
$t = new Turtle(<1-4>, <0-3>);
for ($i = 0; $i < 2; $i++) {
    for ($j = 0; $j < 3; $j++) {
        if ($i === $j) {
            continue;
        }
        $t->前に進む();
    }
    $t->右を向く();
}`,
  },
  phpContinue4: {
    title: 'continue文を使おう(4)',
    program: `<?php
$t = new Turtle(<1-4>, <4-6>);
for ($i = 0; $i < 10; $i++) {
    if (!$t->前に進めるか()) {
        $t->右を向く();
        continue;
    }
    $t->前に進む();
}`,
  },
  phpChallengeI6ThresholdBreak: {
    generation: generation.jumps,
    title: '合計を調べる break',
    program: `<?php
$sum = <0-3>;
for ($i = 1; $i < 5; $i++) {
    $sum += $i;
    if ($sum >= 3) {
        break;
    }
}
$t = new Turtle($sum, <1-4>);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI6StoppedCounter: {
    generation: generation.jumps,
    title: 'やめたときの番号',
    program: `<?php
for ($i = 1; $i < 6; $i++) {
    if ($i * $i > <5-10>) {
        break;
    }
}
$t = new Turtle($i, <1-4>);
$t->前に進む();
$t->右を向く();
$t->前に進む();
$t->前に進む();`,
  },
  phpChallengeI6SkippedSum: {
    generation: generation.jumps,
    title: '加えない回',
    program: `<?php
$sum = <0-3>;
for ($i = 1; $i < 4; $i++) {
    if ($i === 2) {
        continue;
    }
    $sum += $i;
}
$t = new Turtle($sum, 1);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI6ProgressBeforeContinue: {
    generation: generation.jumps,
    title: '先に減らして次へ',
    program: `<?php
$t = new Turtle(<1-4>, 1);
$remaining = <3-6>;
while ($remaining > 0) {
    $remaining--;
    if ($remaining === 1) {
        continue;
    }
    $t->前に進む();
}
$t->右を向く();
$t->前に進む();`,
  },
  phpChallengeI6SkipThenStop: {
    generation: generation.jumps,
    title: '飛ばしてから止める',
    program: `<?php
$t = new Turtle(<1-4>, 1);
for ($i = 0; $i < 6; $i++) {
    if ($i === 1) {
        continue;
    }
    if ($i === <3-5>) {
        break;
    }
    $t->前に進む();
}
$t->右を向く();
$t->前に進む();`,
  },
  phpChallengeI6SwitchAndLoopExit: {
    generation: generation.jumps,
    title: '二つのbreak',
    program: `<?php
$t = new Turtle(<1-4>, <2-5>);
for ($i = 0; $i < 4; $i++) {
    switch ($i) {
        case 0:
            $t->右を向く();
            break;
        default:
            $t->前に進む();
            break;
    }
    if ($i === 2) {
        break;
    }
    $t->左を向く();
}`,
  },
  phpChallengeI6CombinedConditions: {
    generation: generation.jumps,
    title: '組み合わせた条件で飛ばす',
    program: `<?php
$t = new Turtle(<1-4>, <0-3>);
for ($i = 0; $i < 6; $i++) {
    if ($i > 1 && $i % 2 === 0) {
        $t->右を向く();
        continue;
    }
    if ($i === 0 || $i === 3) {
        $t->前に進む();
    }
    $t->前に進む();
}`,
  },
} as const;
