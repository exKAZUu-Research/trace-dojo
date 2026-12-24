import { generation } from '../../../java/selectors';

export const problems = {
  phpNamespace1: {
    title: '名前空間(1)',
    program: `<?php
namespace Shapes {
    class LineTurtle
    {
        private \\Turtle $t;

        public function __construct(int $x)
        {
            $this->t = new \\Turtle($x, 0);
        }

        public function draw(): void
        {
            for ($i = 0; $i < $this->length(); $i++) {
                $this->t->前に進む();
            }
        }

        protected function length(): int
        {
            return 2;
        }
    }

    class LongLineTurtle extends LineTurtle
    {
        protected function length(): int
        {
            return <3-6>;
        }
    }
}

namespace {
    use Shapes\\LongLineTurtle;

    $line = new LongLineTurtle(<0-3>);
    $line->draw();
}`,
  },
  phpNamespace2: {
    title: '名前空間(2)',
    program: `<?php
namespace Slow {
    function move(\\Turtle $t): void
    {
        $t->前に進む();
    }
}

namespace Fast {
    function move(\\Turtle $t): void
    {
        $t->前に進む();
        $t->前に進む();
        $t->前に進む();
    }
}

namespace {
    $t = new Turtle(<0-3>, <0-3>);
    for ($i = 0; $i < 2; $i++) {
        \\Fast\\move($t);
        $t->右を向く();
        \\Slow\\move($t);
        $t->右を向く();
    }
}`,
  },
  phpDefaultArgument1: {
    title: 'デフォルト引数と名前付き引数(1)',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
drawLine($t, 3);
$t->右を向く();
drawLine($t);

function drawLine(Turtle $t, int $steps = 2): void
{
    for ($i = 0; $i < $steps; $i++) {
        $t->前に進む();
    }
}`,
  },
  phpDefaultArgument2: {
    title: 'デフォルト引数と名前付き引数(2)',
    program: `<?php
$m = new MyTurtle();
$m->move(<1-4>);
$m->move(2, 1);
$m->move(dx: <1-3>);

class MyTurtle
{
    private Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(0, 0);
    }

    public function move(int $dy = 0, int $dx = 0): void
    {
        for ($i = 0; $i < $dy; $i++) {
            $this->t->前に進む();
        }
        $this->t->右を向く();
        for ($i = 0; $i < $dx; $i++) {
            $this->t->前に進む();
        }
        $this->t->左を向く();
    }
}`,
  },
  phpVariableArguments1: {
    title: '可変長引数(1)',
    program: `<?php
$t = new Turtle(<1-4>, <1-4>);
drawPath($t, 2, 1);
drawPath($t, 1, 2, 1);

function drawPath(Turtle $t, int ...$steps): void
{
    foreach ($steps as $n) {
        for ($i = 0; $i < $n; $i++) {
            $t->前に進む();
        }
        $t->右を向く();
    }
}`,
  },
  phpVariableArguments2: {
    title: '可変長引数(2)',
    program: `<?php
$sizes = [<1-4>, 2];
$sizes[] = total(...$sizes);
$t = new Turtle(<0-3>, 0);
for ($i = 0; $i < $sizes[2]; $i++) {
    $t->前に進む();
}
$t->右を向く();
$t->前に進む();

function total(int $a, int $b): int
{
    $sum = $a + $b;
    return $sum;
}`,
  },
  phpReference1: {
    title: '参照渡し(1)',
    program: `<?php
$x = <0-3>;
$y = <0-3>;
for ($i = 0; $i < 3; $i++) {
    addOne($x, $y);
}
$t = new Turtle($x, $y);
$t->前に進む();

function addOne(int &$a, int $b): void
{
    $a++;
    $b++;
}`,
  },
  phpReference2: {
    title: '参照渡し(2)',
    program: `<?php
$t = new Turtle(<0-3>, 0);
$t->前に進む();
replaceTurtle($t, <3-6>);
$t->右を向く();
$t->前に進む();

function replaceTurtle(Turtle &$target, int $x): void
{
    $target->前に進む();
    // 元の亀は、呼び出し元の変数からも参照されなくなって消える。
    $target = new Turtle($x, 4);
    $target->前に進む();
}`,
  },
  phpOverrideArguments1: {
    title: '引数のあるメソッドのオーバーライド(1)',
    program: `<?php
$turtles = [new MyTurtle(<0-3>), new LongTurtle(<3-6>)];
foreach ($turtles as $m) {
    $m->drawLine(1);
    $m->drawLine();
}

class MyTurtle
{
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 0);
    }

    public function drawLine(int $steps = 2): void
    {
        for ($i = 0; $i < $steps; $i++) {
            $this->t->前に進む();
        }
    }
}

class LongTurtle extends MyTurtle
{
    public function drawLine(int $steps = 3): void
    {
        for ($i = 0; $i < $steps; $i++) {
            $this->t->前に進む();
        }
        $this->t->左を向く();
    }
}`,
  },
  phpOverrideArguments2: {
    title: '引数のあるメソッドのオーバーライド(2)',
    program: `<?php
$m = new DoubleTurtle(<0-3>);
$m->drawLine(<2-4>);
$m->t->右を向く();
$m->drawLine();
$m->t->右を向く();
$m->drawLine(2);

class MyTurtle
{
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 0);
    }

    public function drawLine(int $steps = 1): void
    {
        for ($i = 0; $i < $steps; $i++) {
            $this->t->前に進む();
        }
    }
}

class DoubleTurtle extends MyTurtle
{
    public function drawLine(int $steps = 1): void
    {
        parent::drawLine($steps * 2);
    }
}`,
  },
  phpChallengeII6StoredDefault: {
    generation: generation.modifiers,
    title: '省略したら保存した値',
    program: `<?php
$d = new Dial(<0-3>);
$d->act();
$d->amount = 3;
$d->act(1);
$d->act();

class Dial
{
    public Turtle $t;
    public int $amount = 2;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, <3-5>);
    }

    public function act(int $steps = 0): void
    {
        if ($steps === 0) {
            $steps = $this->amount;
        }
        for ($i = 0; $i < $steps; $i++) {
            $this->t->前に進む();
        }
        $this->t->右を向く();
    }
}`,
  },
  phpChallengeII6NamedFields: {
    generation: generation.modifiers,
    title: '名前で選ぶ引数',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
walk(right: 1, up: 3, t: $t);
walk($t, right: 2, up: 1);

function walk(Turtle $t, int $up, int $right): void
{
    for ($i = 0; $i < $up; $i++) {
        $t->前に進む();
    }
    $t->右を向く();
    for ($i = 0; $i < $right; $i++) {
        $t->前に進む();
    }
    $t->左を向く();
}`,
  },
  phpChallengeII6DelegatedOverride: {
    generation: generation.modifiers,
    title: '省略した呼び出しの行き先',
    program: `<?php
$c = new Child(<3-6>);
$c->run();
$c->act(1);
$c->run();

class Base
{
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, <2-4>);
    }

    public function run(): void
    {
        $this->act();
        $this->t->右を向く();
    }

    public function act(int $steps = 1): void
    {
        for ($i = 0; $i < $steps; $i++) {
            $this->t->前に進む();
        }
    }
}

class Child extends Base
{
    public function act(int $steps = 2): void
    {
        for ($i = 0; $i < $steps; $i++) {
            $this->t->後に戻る();
        }
    }
}`,
  },
  phpChallengeII6ReferenceCounter: {
    generation: generation.modifiers,
    title: '参照渡しで変わる回数',
    program: `<?php
$t = new Turtle(<0-3>, 1);
$left = <3-5>;
while ($left > 0) {
    spend($t, $left);
}
$t->前に進む();

function spend(Turtle $t, int &$left): void
{
    $t->前に進む();
    $t->右を向く();
    $t->前に進む();
    $t->左を向く();
    $left -= 2;
}`,
  },
  phpChallengeII6ReferenceSwap: {
    generation: generation.modifiers,
    title: '参照渡しで入れ替える',
    program: `<?php
$x = <1-3>;
$y = <3-6>;
swap($x, $y);
$t = new Turtle($x, $y);
$t->右を向く();
$t->前に進む();
$t->左を向く();
$t->前に進む();

function swap(int &$a, int &$b): void
{
    $saved = $a;
    $a = $b;
    $b = $saved;
}`,
  },
  phpChallengeII6ArrayArgument: {
    generation: generation.modifiers,
    title: '関数の中で変えた配列',
    program: `<?php
$steps = [<1-4>, 2];
$total = addExtra($steps);
$t = new Turtle($total - 4, 0);
foreach ($steps as $n) {
    for ($i = 0; $i < $n; $i++) {
        $t->前に進む();
    }
    $t->右を向く();
}

function addExtra(array $steps): int
{
    $steps[0]++;
    $steps[] = 1;
    return array_sum($steps);
}`,
  },
  phpChallengeII6ArgumentCount: {
    generation: generation.modifiers,
    title: '引数の個数で選ぶ',
    program: `<?php
$t = new Turtle(<0-4>, <1-4>);
act($t, 2);
act($t, 1, 3);
act($t);

function act(Turtle $t, int ...$values): void
{
    if (count($values) === 0) {
        $t->後に戻る();
    } elseif (count($values) === 1) {
        for ($i = 0; $i < $values[0]; $i++) {
            $t->前に進む();
        }
    } else {
        $t->右を向く();
        for ($i = $values[0]; $i < $values[1]; $i++) {
            $t->前に進む();
        }
    }
}`,
  },
  phpChallengeII6BuiltInFunctions: {
    generation: generation.modifiers,
    title: '組み込み関数で範囲に収める',
    program: `<?php
$x = limitCount(1, <2-5>, 5);
$y = limitCount(9, 1, <5-7>);
$t = new Turtle($x, $y);
for ($i = 0; $i < abs($x - $y); $i++) {
    $t->後に戻る();
}
$t->左を向く();
$t->前に進む();

function limitCount(int $value, int $min, int $max): int
{
    $raised = max($value, $min);
    return min($raised, $max);
}`,
  },
} as const;
