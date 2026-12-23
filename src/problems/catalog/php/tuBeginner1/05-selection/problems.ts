import { generation } from '../../../java/selectors';

export const problems = {
  phpElseif1: {
    title: 'elseif文を使おう(1)',
    program: `<?php
$t = new Turtle(<1-4>, <0-3>);
for ($i = 0; $i < <4-6>; $i++) {
    if ($i < 2) {
        $t->前に進む();
    } elseif ($i === 2) {
        $t->左を向く();
    } else {
        $t->後に戻る();
    }
}`,
  },
  phpElseif2: {
    title: 'elseif文を使おう(2)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
for ($i = 0; $i < <5-7>; $i++) {
    if ($i % 4 === 0) {
        $t->前に進む();
    } elseif ($i % 4 === 1) {
        $t->右を向く();
    } elseif ($i % 4 === 2) {
        $t->前に進む();
    } else {
        $t->左を向く();
    }
}`,
  },
  phpElseif3: {
    title: 'elseif文を使おう(3)',
    program: `<?php
$t = new Turtle(<0-3>, <1-4>);
for ($i = 1; $i <= 6; $i++) {
    if ($i % 3 === 0) {
        $t->右を向く();
    } elseif ($i % 2 === 0) {
        $t->前に進む();
        $t->前に進む();
    } else {
        $t->後に戻る();
    }
}`,
  },
  phpSwitch1: {
    title: 'switch文を使おう(1)',
    program: `<?php
$t = new Turtle(<1-4>, <0-3>);
for ($i = 0; $i < <4-6>; $i++) {
    switch ($i) {
        case 0:
        case 1:
            $t->前に進む();
            break;
        case 2:
            $t->左を向く();
            break;
        default:
            $t->後に戻る();
            break;
    }
}`,
  },
  phpSwitch2: {
    title: 'switch文を使おう(2)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
for ($i = 0; $i < <6-8>; $i++) {
    switch ($i % 4) {
        case 1:
            $t->右を向く();
            break;
        case 3:
            $t->左を向く();
            break;
        default:
            $t->前に進む();
            break;
    }
}`,
  },
  phpSwitch3: {
    title: 'switch文を使おう(3)',
    program: `<?php
$t = new Turtle(<1-4>, <1-4>);
for ($i = 0; $i < 4; $i++) {
    switch ($i) {
        case 1:
            $t->右を向く();
        case 0:
            $t->前に進む();
            break;
        case 2:
            $t->左を向く();
        default:
            $t->後に戻る();
            break;
    }
}`,
  },
  phpMatch1: {
    title: 'match式を使おう(1)',
    program: `<?php
$t = new Turtle(<1-5>, <0-3>);
for ($i = 0; $i < 4; $i++) {
    $steps = match ($i) {
        0, 2 => 1,
        1 => 2,
        default => 3,
    };
    for ($j = 0; $j < $steps; $j++) {
        $t->前に進む();
    }
    $t->右を向く();
}`,
  },
  phpMatch2: {
    title: 'match式を使おう(2)',
    program: `<?php
$t = new Turtle(<2-5>, 0);
for ($i = 0; $i < <5-7>; $i++) {
    match (true) {
        $i < 3 => $t->前に進む(),
        $i === 3 => $t->右を向く(),
        default => $t->後に戻る(),
    };
}`,
  },
  phpChallengeI5ComputedSelector: {
    generation: generation.selection,
    title: '計算した番号で選ぶ',
    program: `<?php
$t = new Turtle(<1-4>, <2-5>);
$total = 0;
for ($i = 1; $i < 5; $i++) {
    $total += $i;
    switch ($total % 3) {
        case 0:
            $t->前に進む();
            break;
        default:
            $t->右を向く();
            break;
    }
}`,
  },
  phpChallengeI5MatchedAmount: {
    generation: generation.selection,
    title: '選んだ数を足していく',
    program: `<?php
$x = <0-3>;
for ($n = 1; $n < 4; $n++) {
    $x += match ($n) {
        1, 3 => 1,
        default => 2,
    };
}
$t = new Turtle($x, 1);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI5SwitchThenCondition: {
    generation: generation.selection,
    title: '選んだ後に判定',
    program: `<?php
$t = new Turtle(<1-4>, <1-4>);
$state = 0;
for ($i = 0; $i < 3; $i++) {
    switch ($i) {
        case 0:
            $state = 1;
            break;
        default:
            $state += 2;
            break;
    }
    if ($state === 3) {
        $t->右を向く();
    }
    $t->前に進む();
}`,
  },
  phpChallengeI5NestedSelection: {
    generation: generation.selection,
    title: 'ケースの中の判定',
    program: `<?php
$t = new Turtle(<1-4>, <2-5>);
for ($i = 0; $i < 3; $i++) {
    switch ($i % 2) {
        case 0:
            if ($i === 0) {
                $t->右を向く();
            } else {
                $t->左を向く();
            }
            break;
        default:
            $t->前に進む();
            break;
    }
    $t->前に進む();
}`,
  },
  phpChallengeI5StateCycle: {
    generation: generation.selection,
    title: '巡る状態',
    program: `<?php
$t = new Turtle(<1-4>, <2-5>);
$state = 0;
for ($i = 0; $i < 4; $i++) {
    switch ($state) {
        case 0:
            $t->前に進む();
            $state = 2;
            break;
        case 2:
            $t->右を向く();
            $state = 1;
            break;
        default:
            $t->前に進む();
            $state = 0;
            break;
    }
}`,
  },
  phpChallengeI5ChangedInBranch: {
    generation: generation.selection,
    title: '変えた値と残りの条件',
    program: `<?php
$x = <4-7>;
for ($i = 0; $i < 3; $i++) {
    if ($x > 3) {
        $x -= 3;
    } elseif ($x < 4) {
        $x++;
    }
}
$t = new Turtle($x, <0-3>);
$t->右を向く();
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI5LoopInCase: {
    generation: generation.selection,
    title: 'ケースの中のくり返し',
    program: `<?php
$t = new Turtle(<0-3>, <1-3>);
for ($n = 1; $n < 4; $n++) {
    switch ($n) {
        case 2:
            for ($j = 0; $j < 3; $j++) {
                $t->右を向く();
            }
            break;
        default:
            for ($j = 0; $j < $n; $j++) {
                $t->前に進む();
            }
            $t->右を向く();
            break;
    }
}`,
  },
} as const;
