import { generation } from '../../../java/selectors';

export const problems = {
  phpStaticMethod1: {
    title: '静的メソッド(1)',
    program: `<?php
$t1 = new Turtle(<0-3>, 1);
Controller::moveTwoSteps($t1);
$t2 = new Turtle(<3-6>, 3);
Controller::moveTwoSteps($t2);

class Controller
{
    public static function moveTwoSteps(Turtle $t): void
    {
        $t->前に進む();
        $t->前に進む();
    }
}`,
  },
  phpStaticMethod2: {
    title: '静的メソッド(2)',
    program: `<?php
$t = new Turtle(<0-4>, <0-4>);
Controller::drawSquare($t, 2);

class Controller
{
    public static function drawSquare(Turtle $t, int $size): void
    {
        for ($i = 0; $i < 4; $i++) {
            self::drawLine($t, $size);
            $t->右を向く();
        }
    }

    private static function drawLine(Turtle $t, int $n): void
    {
        for ($i = 0; $i < $n; $i++) {
            $t->前に進む();
        }
    }
}`,
  },
  phpStaticMethod3: {
    title: '静的メソッド(3)',
    program: `<?php
$x = Calculator::half(<4-10>);
$y = Calculator::half($x + 3);
$t = new Turtle($x, $y);
$t->前に進む();
$t->左を向く();
$t->前に進む();

class Calculator
{
    public static function half(int $n): int
    {
        return intdiv($n, 2);
    }
}`,
  },
  phpStaticProperty1: {
    title: '静的プロパティ(1)',
    program: `<?php
$t1 = new Turtle(<0-3>, 1);
Controller::move($t1);
$t2 = new Turtle(<3-6>, 1);
Controller::move($t2);
$count = Controller::$stepCount;
$t2->右を向く();

class Controller
{
    public static int $stepCount = 0;

    public static function move(Turtle $t): void
    {
        $t->前に進む();
        self::$stepCount++;
        $t->前に進む();
        self::$stepCount++;
    }
}`,
  },
  phpStaticProperty2: {
    title: '静的プロパティ(2)',
    program: `<?php
$t1 = new MyTurtle(<0-3>);
$t1->moveForward();
Settings::$speed = <1-4>;
$t2 = new MyTurtle(<3-6>);
$t1->moveForward();
$t2->moveForward();

class Settings
{
    public static int $speed = 2;
}

class MyTurtle
{
    private Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 0);
    }

    public function moveForward(): void
    {
        for ($i = 0; $i < Settings::$speed; $i++) {
            $this->t->前に進む();
        }
    }
}`,
  },
  phpStaticProperty3: {
    title: '静的プロパティ(3)',
    program: `<?php
$a = new AcceleratedTurtle(<4-7>);
$b = new CornerTurtle(<0-2>);
$a->drawLine();
$b->drawCorner();
$a->drawLine();
$b->drawCorner();

class Settings
{
    public static int $speed = 1;
}

class AcceleratedTurtle
{
    private Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 0);
    }

    public function drawLine(): void
    {
        for ($i = 0; $i < Settings::$speed; $i++) {
            $this->t->前に進む();
        }
        Settings::$speed++;
    }
}

class CornerTurtle
{
    private Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 0);
    }

    public function drawCorner(): void
    {
        for ($i = 0; $i < Settings::$speed; $i++) {
            $this->t->前に進む();
        }
        $this->t->右を向く();
        $this->t->前に進む();
    }
}`,
  },
  phpStaticProperty4: {
    title: '静的プロパティ(4)',
    program: `<?php
$t1 = new MyTurtle(<0-3>);
$t2 = new MyTurtle(<3-6>);
$t1->moveForward();
$t2->moveForward();
$t1->base++;
Settings::$additionalSpeed++;
$t1->moveForward();
$t2->moveForward();

class Settings
{
    public static int $additionalSpeed = 0;
}

class MyTurtle
{
    public int $base = 1;
    private Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 0);
    }

    public function moveForward(): void
    {
        for ($i = 0; $i < $this->base + Settings::$additionalSpeed; $i++) {
            $this->t->前に進む();
        }
    }
}`,
  },
  phpChallengeII4ConstructionTotal: {
    generation: generation.modifiers,
    title: '作った数を数える',
    program: `<?php
$a = new Shared(<0-3>);
$a->mark();
$b = new Shared(<4-6>);
$a->mark();
$b->mark();
$b->t->左を向く();

class Shared
{
    public static int $total = 0;
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 2);
        self::$total++;
    }

    public function mark(): void
    {
        if (self::$total === 2) {
            $this->t->右を向く();
        }
        $this->t->前に進む();
    }
}`,
  },
  phpChallengeII4CommonBudget: {
    generation: generation.modifiers,
    title: '残りを分け合う',
    program: `<?php
$a = new Shared(<1-4>);
$b = new Shared(<4-6>);
$a->use();
$b->use();
$a->use();
$b->use();

class Shared
{
    public static int $left = 3;
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 2);
    }

    public function use(): void
    {
        if (self::$left > 0) {
            $this->t->前に進む();
            self::$left--;
        }
        $this->t->左を向く();
    }
}`,
  },
  phpChallengeII4DefaultSnapshot: {
    generation: generation.modifiers,
    title: '作った時点の初期値',
    program: `<?php
$a = new Shared(<0-2>);
Shared::$defaultMode = 2;
$b = new Shared(<4-6>);
$a->move();
$b->move();
$a->move();

class Shared
{
    public static int $defaultMode = 1;
    public Turtle $t;
    public int $mode;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 2);
        $this->mode = self::$defaultMode;
    }

    public function move(): void
    {
        if ($this->mode === 1) {
            $this->t->左を向く();
        } else {
            $this->t->右を向く();
        }
        $this->t->後に戻る();
    }
}`,
  },
  phpChallengeII4ResetShared: {
    generation: generation.modifiers,
    title: '共有カウンターを戻す',
    program: `<?php
$a = new Shared(<0-2>);
$b = new Shared(<3-5>);
$a->act();
$b->act();
Shared::reset();
$b->act();

class Shared
{
    public static int $count = 0;
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 2);
        $this->t->右を向く();
    }

    public static function reset(): void
    {
        self::$count = 0;
    }

    public function act(): void
    {
        self::$count++;
        if (self::$count === 1) {
            $this->t->左を向く();
        }
        $this->t->前に進む();
    }
}`,
  },
  phpChallengeII4SharedMode: {
    generation: generation.modifiers,
    title: '片方が変えた向きの設定',
    program: `<?php
$a = new Shared(<1-3>);
$b = new Shared(<4-6>);
$a->move();
$a->flip();
$b->move();
$b->flip();
$a->move();

class Shared
{
    public static bool $right = true;
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 2);
    }

    public function flip(): void
    {
        self::$right = !self::$right;
    }

    public function move(): void
    {
        if (self::$right) {
            $this->t->右を向く();
        } else {
            $this->t->左を向く();
        }
        $this->t->後に戻る();
    }
}`,
  },
  phpChallengeII4LocalAndGlobal: {
    generation: generation.modifiers,
    title: '個別の回数と全体の回数',
    program: `<?php
$a = new Shared(<0-3>);
$b = new Shared(<4-6>);
$a->act();
$b->act();
$a->act();

class Shared
{
    public static int $total = 0;
    public Turtle $t;
    public int $own = 0;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 2);
    }

    public function act(): void
    {
        $this->own++;
        self::$total++;
        if ($this->own === self::$total) {
            $this->t->右を向く();
        }
        $this->t->前に進む();
    }
}`,
  },
  phpChallengeII4StaticVariable: {
    generation: generation.modifiers,
    title: '関数の中の static 変数',
    program: `<?php
$t = new Turtle(<0-3>, <2-5>);
stretch($t);
stretch($t);
stretch($t);

function stretch(Turtle $t): void
{
    static $length = 0;
    $length++;
    for ($i = 0; $i < $length; $i++) {
        $t->前に進む();
    }
    $t->右を向く();
}`,
  },
} as const;
