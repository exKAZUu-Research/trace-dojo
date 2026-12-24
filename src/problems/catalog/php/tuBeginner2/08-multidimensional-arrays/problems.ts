import { generation } from '../../../java/selectors';

export const problems = {
  phpTwoDimensionalArray1: {
    title: '二次元配列(1)',
    program: `<?php
$commands = [[0, <1-4>], [1, 1], [0, 2], [2, 1], [0, 1]];
$t = new Turtle(<0-3>, 0);
foreach ($commands as [$command, $count]) {
    for ($i = 0; $i < $count; $i++) {
        match ($command) {
            0 => $t->前に進む(),
            1 => $t->右を向く(),
            2 => $t->左を向く(),
        };
    }
}`,
  },
  phpTwoDimensionalArray2: {
    title: '二次元配列(2)',
    program: `<?php
$rows = [[<1-4>], [2, 1], [1]];
$t = new Turtle(<1-4>, 0);
for ($i = 0; $i < count($rows); $i++) {
    for ($j = 0; $j < $rows[$i][0]; $j++) {
        $t->前に進む();
    }
    if (count($rows[$i]) === 2) {
        $t->左を向く();
    } else {
        $t->右を向く();
    }
}`,
  },
  phpTwoDimensionalArray3: {
    title: '二次元配列(3)',
    program: `<?php
$rows = [["f", "f", "r", "f"], ["l", "f", "r", "f", "f"]];
$turtles = [new Turtle(<0-2>, <0-3>), new Turtle(<4-6>, <0-3>)];
foreach ($rows as $i => $row) {
    foreach ($row as $command) {
        match ($command) {
            "f" => $turtles[$i]->前に進む(),
            "r" => $turtles[$i]->右を向く(),
            "l" => $turtles[$i]->左を向く(),
        };
    }
}`,
  },
  phpTwoDimensionalArray4: {
    title: '二次元配列(4)',
    program: `<?php
$positions = [[<0-2>, 1], [<2-4>, 3], [<4-6>, 2]];
$turtles = [];
foreach ($positions as $position) {
    $turtles[] = new Turtle($position[0], $position[1]);
}
for ($i = 0; $i < count($turtles); $i++) {
    for ($j = 0; $j < $positions[$i][1]; $j++) {
        $turtles[$i]->前に進む();
    }
}`,
  },
  phpThreeDimensionalArray1: {
    title: '三次元配列(1)',
    program: `<?php
$data = [
    [[<0-3>, 0], [0, 0, 1, 0]],
    [[<5-7>, 3], [2, 0, 0]],
];
$turtles = [];
for ($i = 0; $i < count($data); $i++) {
    $turtles[$i] = new Turtle($data[$i][0][0], $data[$i][0][1]);
    for ($j = 0; $j < count($data[$i][1]); $j++) {
        switch ($data[$i][1][$j]) {
            case 0:
                $turtles[$i]->前に進む();
                break;
            case 1:
                $turtles[$i]->右を向く();
                break;
            case 2:
                $turtles[$i]->左を向く();
                break;
        }
    }
}`,
  },
  phpThreeDimensionalArray2: {
    title: '三次元配列(2)',
    program: `<?php
$scenes = [
    [["f", <1-4>], ["r", 1]],
    [["f", 2], ["l", 1], ["f", 1]],
];
$t = new Turtle(<0-3>, 0);
foreach ($scenes as $scene) {
    foreach ($scene as [$command, $count]) {
        for ($i = 0; $i < $count; $i++) {
            match ($command) {
                "f" => $t->前に進む(),
                "r" => $t->右を向く(),
                "l" => $t->左を向く(),
            };
        }
    }
}`,
  },
  phpChallengeII8SelectedRowSum: {
    generation: generation.exceptions,
    title: '選んだ行の合計',
    program: `<?php
$grid = [[1, 2], [<0-3>, 2]];
$sum = 0;
for ($j = 0; $j < count($grid[1]); $j++) {
    $sum += $grid[1][$j];
}
$t = new Turtle($sum, 1);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeII8ColumnSum: {
    generation: generation.exceptions,
    title: '列をたどる合計',
    program: `<?php
$grid = [[1, 2], [3, <0-4>], [4, 1]];
$sum = 0;
foreach ($grid as $row) {
    $sum += $row[1];
}
$t = new Turtle($sum, 2);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeII8Diagonal: {
    generation: generation.exceptions,
    title: '番号で選んだマスの値',
    program: `<?php
$grid = [[1, 5, 4], [6, <1-4>, 3], [5, 6, 2]];
$t = new Turtle(<0-3>, 0);
for ($i = 0; $i < count($grid); $i++) {
    for ($j = 0; $j < $grid[$i][$i]; $j++) {
        $t->前に進む();
    }
    if ($i === 0) {
        $t->右を向く();
    } else {
        $t->左を向く();
    }
}`,
  },
  phpChallengeII8CopiedRow: {
    generation: generation.exceptions,
    title: '写した行を変える',
    program: `<?php
$grid = [[<1-4>, 2], [3, 1]];
$row = $grid[0];
$row[0] = $row[1] + 3;
$x = $grid[0][0];
$y = $row[0] - 1;
$t = new Turtle($x, $y);
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->後に戻る();`,
  },
  phpChallengeII8ReferencedRow: {
    generation: generation.exceptions,
    title: '参照した行を変える',
    program: `<?php
$grid = [[1, <1-4>], [3, 1]];
$row = &$grid[0];
$row[0] = $row[1] + 1;
$x = $grid[0][0];
$y = $grid[1][1];
$t = new Turtle($x, $y);
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->前に進む();`,
  },
  phpChallengeII8CrossLayerSum: {
    generation: generation.exceptions,
    title: '層をまたいで足す',
    program: `<?php
$layers = [[[<1-4>, 4]], [[2, 1]]];
$x = $layers[0][0][0] + $layers[1][0][0];
$y = $layers[0][0][1] - $layers[1][0][1];
$t = new Turtle($x, $y);
$t->前に進む();
$t->右を向く();
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
  phpChallengeII8ReplaceNestedRow: {
    generation: generation.exceptions,
    title: '層の中の行の入れ替え',
    program: `<?php
$layers = [[[<1-3>, 2]], [[3, <1-4>]]];
$saved = $layers[0][0];
$layers[0][0] = $layers[1][0];
$layers[1][0] = $saved;
$x = $layers[1][0][0];
$y = $layers[0][0][1];
$t = new Turtle($x, $y);
$t->前に進む();
$t->左を向く();
$t->前に進む();
$t->後に戻る();`,
  },
  phpChallengeII8RaggedVolume: {
    generation: generation.exceptions,
    title: '長さの違う層をたどる',
    program: `<?php
$layers = [[[<1-4>], [1, 1]], [[1]]];
$total = 0;
foreach ($layers as $layer) {
    foreach ($layer as $row) {
        foreach ($row as $value) {
            $total += $value;
        }
    }
}
$t = new Turtle($total, 1);
$t->前に進む();
$t->左を向く();
$t->前に進む();`,
  },
} as const;
