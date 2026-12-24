import { generation } from '../../../java/selectors';

export const problems = {
  phpInheritance1: {
    title: '継承(1)',
    program: `<?php
$c = new CurveTurtle();
$c->drawCurve();

class MyTurtle
{
    public Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(<0-3>, <0-3>);
    }

    public function drawLine(): void
    {
        $this->t->前に進む();
        $this->t->前に進む();
    }
}

class CurveTurtle extends MyTurtle
{
    public function drawCurve(): void
    {
        $this->drawLine();
        $this->t->右を向く();
        $this->drawLine();
    }
}`,
  },
  phpInheritance2: {
    title: '継承(2)',
    program: `<?php
$c = new CurveTurtle(<0-4>);
$c->drawCurve();

class MyTurtle
{
    public Turtle $t;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function drawLine(): void
    {
        $this->t->前に進む();
        $this->t->前に進む();
    }
}

class CurveTurtle extends MyTurtle
{
    public function __construct(int $p)
    {
        parent::__construct($p, $p + 1);
    }

    public function drawCurve(): void
    {
        $this->drawLine();
        $this->t->右を向く();
        $this->t->前に進む();
    }
}`,
  },
  phpInheritance3: {
    title: '継承(3)',
    program: `<?php
$s = new SquareTurtle();
$s->drawSquare();

class MyTurtle
{
    public Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(<0-3>, <0-3>);
    }

    public function drawLine(): void
    {
        $this->t->前に進む();
        $this->t->前に進む();
    }
}

class CurveTurtle extends MyTurtle
{
    public function drawCurve(): void
    {
        $this->drawLine();
        $this->t->右を向く();
        $this->drawLine();
    }
}

class SquareTurtle extends CurveTurtle
{
    public function drawSquare(): void
    {
        $this->drawCurve();
        $this->t->右を向く();
        $this->drawCurve();
    }
}`,
  },
  phpOverride1: {
    title: 'オーバーライド(1)',
    program: `<?php
$f = new FastTurtle(<0-3>);
$f->drawLine();

class MyTurtle
{
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, <0-2>);
    }

    public function drawLine(): void
    {
        for ($i = 0; $i < $this->length(); $i++) {
            $this->t->前に進む();
        }
    }

    public function length(): int
    {
        return 2;
    }
}

class FastTurtle extends MyTurtle
{
    public function length(): int
    {
        return 4;
    }
}`,
  },
  phpOverride2: {
    title: 'オーバーライド(2)',
    program: `<?php
$s = new SuperFastTurtle(<0-3>);
$s->drawLine();

class MyTurtle
{
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 0);
    }

    public function drawLine(): void
    {
        for ($i = 0; $i < $this->length(); $i++) {
            $this->t->前に進む();
        }
    }

    public function length(): int
    {
        return <1-3>;
    }
}

class FastTurtle extends MyTurtle
{
    public function length(): int
    {
        // 親クラス MyTurtle の length() を呼び出す。
        return parent::length() + 1;
    }
}

class SuperFastTurtle extends FastTurtle
{
    public function length(): int
    {
        // 親クラス FastTurtle の length() を呼び出す。
        return parent::length() + 2;
    }
}`,
  },
  phpOverride3: {
    title: 'オーバーライド(3)',
    program: `<?php
$c = new CurveTurtle(<0-3>);
$c->draw();

class MyTurtle
{
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 0);
    }

    public function draw(): void
    {
        for ($i = 0; $i < 3; $i++) {
            $this->t->前に進む();
        }
    }
}

class CurveTurtle extends MyTurtle
{
    public function draw(): void
    {
        parent::draw();
        $this->t->右を向く();
        parent::draw();
    }
}`,
  },
  phpPolymorphism1: {
    title: 'ポリモルフィズム(1)',
    program: `<?php
$turtles = [new MyTurtle(<0-3>), new FastTurtle(<3-6>)];
foreach ($turtles as $m) {
    $m->draw();
}

class MyTurtle
{
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 0);
    }

    public function draw(): void
    {
        for ($i = 0; $i < $this->length(); $i++) {
            $this->t->前に進む();
        }
    }

    public function length(): int
    {
        return 2;
    }
}

class FastTurtle extends MyTurtle
{
    public function length(): int
    {
        return 4;
    }
}`,
  },
  phpPolymorphism2: {
    title: 'ポリモルフィズム(2)',
    program: `<?php
interface Drawable
{
    public function draw(): void;
}

class LineTurtle implements Drawable
{
    private Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 0);
    }

    public function draw(): void
    {
        $this->t->前に進む();
        $this->t->前に進む();
    }
}

class CornerTurtle implements Drawable
{
    private Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 3);
    }

    public function draw(): void
    {
        $this->t->前に進む();
        $this->t->右を向く();
        $this->t->前に進む();
    }
}

$shapes = [new LineTurtle(<0-3>), new CornerTurtle(<3-5>)];
foreach ($shapes as $shape) {
    $shape->draw();
}
foreach ($shapes as $shape) {
    $shape->draw();
}`,
  },
  phpChallengeII5ProtectedCounter: {
    generation: generation.modifiers,
    title: '子クラスから変える状態',
    program: `<?php
$b = new Boost(<0-4>, <1-4>);
$b->act();
$b->boost();
$b->act();
$b->act();

class Base
{
    protected Turtle $t;
    protected int $count = 0;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function act(): void
    {
        $this->count++;
        if ($this->count > 2) {
            $this->t->右を向く();
        }
        $this->t->前に進む();
    }
}

class Boost extends Base
{
    public function boost(): void
    {
        $this->count += 2;
    }
}`,
  },
  phpChallengeII5ConstructorTransform: {
    generation: generation.modifiers,
    title: '親へ渡す値を変える',
    program: `<?php
$s = new Shifted(<0-4>, 1);
$s->act();
$s->act();
$s->t->左を向く();
$s->act();

class Base
{
    public Turtle $t;
    public int $mode;

    public function __construct(int $x, int $mode)
    {
        $this->t = new Turtle($x, 2);
        $this->mode = $mode;
    }

    public function act(): void
    {
        if ($this->mode === 2) {
            $this->t->右を向く();
        }
        $this->t->前に進む();
        $this->mode--;
    }
}

class Shifted extends Base
{
    public function __construct(int $x, int $mode)
    {
        parent::__construct($x, $mode + 1);
        $this->mode++;
    }
}`,
  },
  phpChallengeII5TemplateDispatch: {
    generation: generation.modifiers,
    title: '抽象メソッドの中身',
    program: `<?php
$a = new Alternating(<0-4>, <0-3>);
$a->pair();
$a->pair();

abstract class Base
{
    public Turtle $t;
    protected int $count = 0;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function pair(): void
    {
        $this->unit();
        $this->unit();
    }

    abstract protected function unit(): void;
}

class Alternating extends Base
{
    protected function unit(): void
    {
        $this->count++;
        if ($this->count % 3 === 0) {
            $this->t->右を向く();
        }
        $this->t->前に進む();
    }
}`,
  },
  phpChallengeII5MixedHelpers: {
    generation: generation.modifiers,
    title: '上書きした動作としない動作',
    program: `<?php
$c = new Changed(<2-5>, <0-3>);
$c->draw();
$c->draw();
$c->t->右を向く();

class Base
{
    public Turtle $t;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function first(): void
    {
        $this->t->前に進む();
        $this->t->右を向く();
    }

    public function second(): void
    {
        $this->t->前に進む();
    }

    public function draw(): void
    {
        $this->first();
        $this->second();
    }
}

class Changed extends Base
{
    public function second(): void
    {
        $this->t->左を向く();
        $this->t->前に進む();
    }
}`,
  },
  phpChallengeII5StateOverride: {
    generation: generation.modifiers,
    title: '状態で親の動作を選ぶ',
    program: `<?php
$a = new Alternating(<0-4>, <1-4>);
$a->act();
$a->act();
$a->act();
$a->act();

class Base
{
    public Turtle $t;
    protected int $count = 0;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function act(): void
    {
        $this->t->前に進む();
    }
}

class Alternating extends Base
{
    public function act(): void
    {
        $this->count++;
        if ($this->count % 2 === 1) {
            parent::act();
        } else {
            $this->t->右を向く();
        }
    }
}`,
  },
  phpChallengeII5InstanceOf: {
    generation: generation.modifiers,
    title: '種類を調べて選ぶ',
    program: `<?php
$movers = [new Walker(<0-3>), new Runner(<4-6>)];
foreach ($movers as $mover) {
    if ($mover instanceof Runner) {
        $mover->t->右を向く();
    }
    if ($mover instanceof Walker) {
        $mover->t->前に進む();
    }
    $mover->t->左を向く();
}

class Walker
{
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 2);
        $this->t->前に進む();
    }
}

class Runner extends Walker
{
}`,
  },
  phpChallengeII5ParentTypedArgument: {
    generation: generation.modifiers,
    title: '親の型で受け取る引数',
    program: `<?php
$left = new LeftTurtle(<1-3>);
$right = new RightTurtle(<4-6>);
drive($left, 2);
drive($right, 1);
drive($left, 1);

function drive(Base $target, int $times): void
{
    for ($i = 0; $i < $times; $i++) {
        $target->act();
    }
}

class Base
{
    public Turtle $t;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 2);
    }

    public function act(): void
    {
        $this->t->前に進む();
    }
}

class LeftTurtle extends Base
{
    public function act(): void
    {
        $this->t->前に進む();
        $this->t->左を向く();
    }
}

class RightTurtle extends Base
{
    public function act(): void
    {
        parent::act();
        parent::act();
        $this->t->右を向く();
    }
}`,
  },
} as const;
