import { generation } from '../../../java/selectors';

export const problems = {
  phpWhile1: {
    title: 'while文を使おう(1)',
    program: `<?php
$亀 = new Turtle(<0-3>, 0);
$i = 0;
while ($i < <3-5>) {
    $亀->前に進む();
    $i++;
}`,
  },
  phpWhile2: {
    title: 'while文を使おう(2)',
    program: `<?php
$亀 = new Turtle(<1-4>, <1-4>);
$i = 0;
while ($i < <2-4>) {
    $i++;
    $亀->前に進む();
    $亀->右を向く();
}`,
  },
  phpWhile3: {
    title: 'while文を使おう(3)',
    program: `<?php
$亀 = new Turtle(<0-3>, 0);
$n = <2-4>;
while ($n > 0) {
    $亀->前に進む();
    $亀->右を向く();
    $亀->前に進む();
    $亀->左を向く();
    $n--;
}`,
  },
  phpWhile4: {
    title: 'while文を使おう(4)',
    program: `<?php
$i = 1;
$n = <2-5>;
while ($i <= $n) {
    $i++;
}
$亀 = new Turtle($i, <0-3>);
$亀->前に進む();
$亀->前に進む();`,
  },
  phpFor1: {
    title: 'for文を使おう(1)',
    program: `<?php
$亀 = new Turtle(0, <0-3>);
$亀->右を向く();
for ($i = 0; $i < <3-5>; $i++) {
    $亀->前に進む();
}`,
  },
  phpFor2: {
    title: 'for文を使おう(2)',
    program: `<?php
$亀 = new Turtle(<1-4>, <1-4>);
$i = 1;
for (; $i < <3-5>;) {
    $亀->前に進む();
    $亀->右を向く();
    $i++;
}
$亀->後に戻る();`,
  },
  phpFor3: {
    title: 'for文を使おう(3)',
    program: `<?php
$x = 0;
for ($i = 1; $i <= <2-4>; $i++) {
    $x += $i;
}
$亀 = new Turtle($x, <0-3>);
$亀->前に進む();`,
  },
  phpFor4: {
    title: 'for文を使おう(4)',
    program: `<?php
$a = 0;
$b = 20;
for ($i = <3-6>; $i > 0; $i--) {
    $a += $i;
    $b -= $i;
}
$亀 = new Turtle($a % 6, $b % 6);
$亀->前に進む();`,
  },
  phpFor5: {
    title: 'for文を使おう(5)',
    program: `<?php
$亀 = new Turtle(<1-3>, <2-4>);
$sum = 0;
for ($i = 1; $i <= 3; $i++) {
    $sum += $i;
    $亀->前に進む();
    $亀->右を向く();
}
for ($i = intdiv($sum, 2); $i > 0; $i--) {
    $亀->後に戻る();
}`,
  },
  phpChallengeI3StrideCounter: {
    generation: generation.loops,
    title: '飛び飛びに数える',
    program: `<?php
$t = new Turtle(<1-4>, <2-4>);
for ($i = 0; $i < 5; $i += 2) {
    $t->前に進む();
    $t->右を向く();
}
$t->後に戻る();`,
  },
  phpChallengeI3ConsumedBudget: {
    generation: generation.loops,
    title: 'まとめて減らす残り',
    program: `<?php
$t = new Turtle(<1-4>, 1);
$budget = <3-7>;
while ($budget > 0) {
    $t->前に進む();
    $budget -= 2;
}
$t->右を向く();
$t->前に進む();`,
  },
  phpChallengeI3MultiplicativeStop: {
    generation: generation.loops,
    title: '掛け算で増えるカウンター',
    program: `<?php
$t = new Turtle(<1-4>, 1);
$n = 1;
while ($n < <7-9>) {
    $t->前に進む();
    $n *= 2;
}
$t->右を向く();
$t->前に進む();`,
  },
  phpChallengeI3ChainedLoops: {
    generation: generation.loops,
    title: '続けて使うカウンター',
    program: `<?php
$t = new Turtle(<0-4>, 1);
$n = <3-5>;
while ($n > 1) {
    $t->前に進む();
    $n--;
}
$t->右を向く();
while ($n < 3) {
    $t->前に進む();
    $n++;
}`,
  },
  phpChallengeI3ShrinkingLimit: {
    generation: generation.loops,
    title: '近づく二つの値',
    program: `<?php
$t = new Turtle(<1-5>, 1);
$i = 0;
$limit = <4-7>;
while ($i < $limit) {
    $t->前に進む();
    $i++;
    $limit--;
}
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI3DecreaseFirst: {
    generation: generation.loops,
    title: '先に減らして足す',
    program: `<?php
$n = <2-5>;
$sum = 0;
while ($n > 0) {
    $n--;
    $sum += $n;
}
$t = new Turtle($sum, <1-3>);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI3ZeroPassSection: {
    generation: generation.loops,
    title: '実行されない区間',
    program: `<?php
$t = new Turtle(<1-4>, <1-3>);
$t->前に進む();
for ($i = 3; $i < 2; $i++) {
    $t->後に戻る();
}
$t->右を向く();
for ($j = 0; $j < 2; $j++) {
    $t->前に進む();
}
$t->左を向く();`,
  },
} as const;
