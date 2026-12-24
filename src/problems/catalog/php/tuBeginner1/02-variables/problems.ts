import { generation } from '../../../java/selectors';

export const problems = {
  phpSquare1: {
    title: '図形を描こう(1)',
    program: `<?php
$亀 = new Turtle(<1-5>, <1-4>);
$亀->前に進む();
$亀->右を向く();
$亀->前に進む();
$亀->右を向く();
$亀->前に進む();`,
  },
  phpSquare2: {
    title: '図形を描こう(2)',
    program: `<?php
$亀 = new Turtle(<0-4>, <0-4>);
$亀->前に進む();
$亀->前に進む();
$亀->右を向く();
$亀->前に進む();
$亀->前に進む();
$亀->右を向く();
$亀->前に進む();
$亀->前に進む();
$亀->右を向く();
$亀->前に進む();
$亀->前に進む();`,
  },
  phpVariable1: {
    title: '変数を使おう(1)',
    program: `<?php
$x = <1-5>;
$亀 = new Turtle($x, <1-5>);
$亀->前に進む();`,
  },
  phpVariable2: {
    title: '変数を使おう(2)',
    program: `<?php
$a = <2-6>;
$a = $a - 1;
$亀 = new Turtle(<1-5>, $a);
$亀->前に進む();`,
  },
  phpVariable3: {
    title: '変数を使おう(3)',
    program: `<?php
$x = <1-4>;
$x = $x + 1;
$y = $x + 1;
$亀 = new Turtle($x, $y);
$亀->前に進む();`,
  },
  phpVariable4: {
    title: '変数を使おう(4)',
    program: `<?php
$x = <2-5>;
$x--;
$y = $x * 2;
$y -= <1-3>;
$亀 = new Turtle($x + 1, $y);
$亀->前に進む();`,
  },
  phpVariable5: {
    title: '変数を使おう(5)',
    program: `<?php
$n = <7-18>;
$x = intdiv($n, 3);
$y = $n % 3;
$亀 = new Turtle($x, $y);
$亀->前に進む();`,
  },
  phpVariable6: {
    title: '変数を使おう(6)',
    program: `<?php
$a = <1-3>;
$b = 1 + $a * 2;
$c = (1 + $a) * 2;
$亀 = new Turtle($b, $c - <1-3>);
$亀->前に進む();`,
  },
  phpVariable7: {
    title: '変数を使おう(7)',
    program: `<?php
$x = <0-5>;
$y = ($x * 4) + 3;
$z = ($y * 3) - ($x * 2);
$x = (intdiv($z, 5) + $x) % 7;
$y = (($x * 2) + $y) % 6;
$亀 = new Turtle($x, $y);
$亀->前に進む();`,
  },
  phpChallengeI2SnapshotCoordinates: {
    generation: generation.variables,
    title: '写してから変える座標',
    program: `<?php
$x = <1-4>;
$y = $x;
$x += 2;
$t = new Turtle($x, $y);
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->後に戻る();
$t->右を向く();
$t->前に進む();`,
  },
  phpChallengeI2CoordinateExchange: {
    generation: generation.variables,
    title: '座標を入れ替える',
    program: `<?php
$x = <1-3>;
$y = <3-6>;
$saved = $x;
$x = $y;
$y = $saved;
$t = new Turtle($x, $y);
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->前に進む();`,
  },
  phpChallengeI2OverwrittenCandidate: {
    generation: generation.variables,
    title: '使われない計算',
    program: `<?php
$candidate = <2-5>;
$saved = $candidate + 1;
$candidate *= 2;
$candidate = $saved - 2;
$t = new Turtle($candidate, $saved);
$t->右を向く();
$t->前に進む();
$t->左を向く();
$t->後に戻る();
$t->後に戻る();`,
  },
  phpChallengeI2ConstructionSnapshot: {
    generation: generation.variables,
    title: '作った後の座標',
    program: `<?php
$x = <1-4>;
$y = <0-2>;
$t = new Turtle($x, $y);
$x += 2;
$y = $x;
$t->前に進む();
$t->右を向く();
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI2DependencyDiamond: {
    generation: generation.variables,
    title: '合流する計算',
    program: `<?php
$base = <2-5>;
$left = $base + 1;
$right = $base * 2;
$x = $right - $left;
$y = intdiv($right, $base);
$t = new Turtle($x, $y);
$t->前に進む();
$t->右を向く();
$t->前に進む();
$t->後に戻る();`,
  },
  phpChallengeI2DivisionTiming: {
    generation: generation.variables,
    title: '割る順番',
    program: `<?php
$n = <3-8>;
$x = intdiv($n, 2);
$x += 1;
$y = intdiv($n + 1, 2);
$t = new Turtle($x, $y);
$t->左を向く();
$t->前に進む();
$t->右を向く();
$t->前に進む();
$t->後に戻る();`,
  },
  phpChallengeI2CompoundDependency: {
    generation: generation.variables,
    title: '更新した値を使う',
    program: `<?php
$x = <1-4>;
$y = <6-8>;
$x += 2;
$y -= $x;
$x--;
$t = new Turtle($x, $y);
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->前に進む();`,
  },
} as const;
