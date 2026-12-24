import { generation } from '../../../java/selectors';

export const problems = {
  phpArray1: {
    title: '配列を使おう(1)',
    program: `<?php
$t = new Turtle(0, <0-3>);
$steps = [2, <1-4>, 1];
for ($i = 0; $i < count($steps); $i++) {
    N歩前に進める($t, $steps[$i]);
    $t->右を向く();
}

function N歩前に進める(Turtle $t, int $n): void
{
    for ($i = 0; $i < $n; $i++) {
        $t->前に進む();
    }
}`,
  },
  phpArray2: {
    title: '配列を使おう(2)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
$commands = [0, 1, 0, 2, 0];
foreach ($commands as $command) {
    switch ($command) {
        case 0:
            $t->前に進む();
            break;
        case 1:
            $t->右を向く();
            break;
        case 2:
            $t->左を向く();
            break;
    }
}`,
  },
  phpArray3: {
    title: '配列を使おう(3)',
    program: `<?php
$t = new Turtle(<0-3>, 0);
$steps = [<2-4>, 1, 2];
foreach ($steps as $i => $n) {
    for ($j = 0; $j < $n; $j++) {
        $t->前に進む();
    }
    if ($i === 0) {
        $t->右を向く();
    }
}`,
  },
  phpArray4: {
    title: '配列を使おう(4)',
    program: `<?php
$steps = [<1-4>];
$steps[] = 2;
$steps[] = count($steps);
$t = new Turtle(<0-2>, 1);
foreach ($steps as $n) {
    for ($i = 0; $i < $n; $i++) {
        $t->前に進む();
    }
    $t->右を向く();
}`,
  },
  phpArray5: {
    title: '配列を使おう(5)',
    program: `<?php
$steps = [1, <1-4>];
$steps[0] = $steps[1] + 1;
$steps[1]++;
$t = new Turtle(<0-2>, 0);
for ($i = 0; $i < count($steps); $i++) {
    for ($j = 0; $j < $steps[$i]; $j++) {
        $t->前に進む();
    }
    $t->右を向く();
}`,
  },
  phpString1: {
    title: '文字列を使おう(1)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
$s = "frflf";
for ($i = 0; $i < strlen($s); $i++) {
    switch ($s[$i]) {
        case "f":
            $t->前に進む();
            break;
        case "r":
            $t->右を向く();
            break;
        case "l":
            $t->左を向く();
            break;
    }
}`,
  },
  phpString2: {
    title: '文字列を使おう(2)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
$s = "ffbrf";
foreach (str_split($s) as $ch) {
    match ($ch) {
        "f" => $t->前に進む(),
        "b" => $t->後に戻る(),
        "r" => $t->右を向く(),
    };
}`,
  },
  phpString3: {
    title: '文字列を使おう(3)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
$words = ["ri", "aa", "fo"];
foreach ($words as $word) {
    $t->前に進む();
    命令を実行する($t, $word);
}

function 命令を実行する(Turtle $t, string $word): void
{
    if ($word === "fo") {
        $t->前に進む();
    } elseif ($word === "ri") {
        $t->右を向く();
    }
}`,
  },
  phpString4: {
    title: '文字列を使おう(4)',
    program: `<?php
$t = new Turtle(<0-3>, <1-4>);
$words = ["fo", "ri", "add", "fo", "ri", "fo"];
$steps = 1;
foreach ($words as $word) {
    if ($word === "fo") {
        for ($i = 0; $i < $steps; $i++) {
            $t->前に進む();
        }
    } elseif ($word === "ri") {
        $t->右を向く();
    } else {
        $steps++;
    }
}`,
  },
  phpString5: {
    title: '文字列を使おう(5)',
    program: `<?php
$s = "f";
for ($i = 0; $i < <2-5>; $i++) {
    $s .= "f";
}
$s .= "rf";
$t = new Turtle(<0-3>, 0);
for ($i = 0; $i < strlen($s); $i++) {
    if ($s[$i] === "f") {
        $t->前に進む();
    } else {
        $t->右を向く();
    }
}`,
  },
  phpChallengeI8ReverseArray: {
    generation: generation.arrays,
    title: '後ろから読む配列',
    program: `<?php
$values = [1, 2, <3-6>];
$x = 0;
for ($i = count($values) - 1; $i >= 1; $i--) {
    $x = $values[$i] - $x;
}
$t = new Turtle($x + 3, 1);
$t->前に進む();
$t->右を向く();
$t->前に進む();`,
  },
  phpChallengeI8AdjacentComparison: {
    generation: generation.arrays,
    title: '隣の値を比べる',
    program: `<?php
$t = new Turtle(<1-4>, <2-5>);
$values = [1, 3, 2];
for ($i = 0; $i < count($values) - 1; $i++) {
    if ($values[$i] < $values[$i + 1]) {
        $t->右を向く();
    }
    $t->前に進む();
}
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI8FirstMatch: {
    generation: generation.arrays,
    title: '最初の一致を探す',
    program: `<?php
$values = [2, 4, 4];
$found = 0;
foreach ($values as $i => $value) {
    if ($value === 4) {
        $found = $i;
        break;
    }
}
$t = new Turtle($found, <1-4>);
$t->前に進む();
$t->右を向く();
$t->前に進む();`,
  },
  phpChallengeI8CopiedArray: {
    generation: generation.arrays,
    title: '写した配列を変える',
    program: `<?php
$values = [<1-4>, 3];
$copied = $values;
$copied[0]++;
$x = $values[0];
$y = $copied[0];
$t = new Turtle($x, $y);
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->後に戻る();`,
  },
  phpChallengeI8CharacterCount: {
    generation: generation.arrays,
    title: '文字を数える',
    program: `<?php
$text = "abaa";
$count = <0-3>;
for ($i = 0; $i < strlen($text); $i++) {
    if ($text[$i] === "a") {
        $count++;
    }
}
$t = new Turtle($count, 1);
$t->前に進む();
$t->右を向く();
$t->前に進む();`,
  },
  phpChallengeI8WordLengths: {
    generation: generation.arrays,
    title: '単語の長さの合計',
    program: `<?php
$words = ["go", "u"];
$total = <0-3>;
foreach ($words as $word) {
    $total += strlen($word);
}
$t = new Turtle($total, 1);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeI8DelimiterStop: {
    generation: generation.arrays,
    title: '区切りで止める',
    program: `<?php
$text = "abc|d";
$count = <0-3>;
for ($i = 0; $i < strlen($text); $i++) {
    if ($text[$i] === "|") {
        break;
    }
    $count++;
}
$t = new Turtle($count, 2);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
} as const;
