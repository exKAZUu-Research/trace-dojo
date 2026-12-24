import { generation } from '../../../java/selectors';

export const problems = {
  phpEncapsulation1: {
    title: 'カプセル化(1)',
    program: `<?php
$m = new MyTurtle();
$m->moveForward();
$m->changeSpeed(<1-4>);
$m->moveForward();

class MyTurtle
{
    private Turtle $t;
    private int $speed = 2;

    public function __construct()
    {
        $this->t = new Turtle(<0-3>, 0);
    }

    public function moveForward(): void
    {
        for ($i = 0; $i < $this->speed; $i++) {
            $this->t->前に進む();
        }
    }

    public function changeSpeed(int $speed): void
    {
        $this->speed = $speed;
    }
}`,
  },
  phpEncapsulation2: {
    title: 'カプセル化(2)',
    program: `<?php
$m = new MyTurtle(3, 3);
$m->moveForward();
$m->teleport(<0-3>, 0);
$m->moveForward();
$m->teleport(<3-6>, 6);

class MyTurtle
{
    private Turtle $t;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function moveForward(): void
    {
        $this->t->前に進む();
    }

    public function teleport(int $x, int $y): void
    {
        // 元の亀は、どこからも参照されなくなって消える。
        $this->t = new Turtle($x, $y);
    }
}`,
  },
  phpWithoutEncapsulation1: {
    title: 'カプセル化なし(1)',
    program: `<?php
$t = new Turtle(<0-4>, <0-4>);
drawSquare($t, 1);
drawSquare($t, 2);

function drawSquare(Turtle $t, int $size): void
{
    for ($i = 0; $i < 4; $i++) {
        for ($j = 0; $j < $size; $j++) {
            $t->前に進む();
        }
        $t->右を向く();
    }
}`,
  },
  phpWithoutEncapsulation2: {
    title: 'カプセル化なし(2)',
    program: `<?php
$t = new Turtle(<0-3>, 0);
drawCurve($t, <2-4>);

function drawCurve(Turtle $t, int $length): void
{
    drawLine($t, $length);
    $t->右を向く();
    drawLine($t, $length);
}

function drawLine(Turtle $t, int $length): void
{
    for ($i = 0; $i < $length; $i++) {
        $t->前に進む();
    }
}`,
  },
  phpWithEncapsulation1: {
    title: 'カプセル化あり(1)',
    program: `<?php
$s = new SquareTurtle();
$s->draw(1);
$s->draw(2);

class SquareTurtle
{
    private Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(<0-4>, <0-4>);
    }

    public function draw(int $size): void
    {
        for ($i = 0; $i < 4; $i++) {
            for ($j = 0; $j < $size; $j++) {
                $this->t->前に進む();
            }
            $this->t->右を向く();
        }
    }
}`,
  },
  phpWithEncapsulation2: {
    title: 'カプセル化あり(2)',
    program: `<?php
$c = new CurveTurtle();
$c->draw(<2-4>);

class CurveTurtle
{
    private Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(<0-3>, 0);
    }

    public function draw(int $length): void
    {
        $this->drawLine($length);
        $this->t->右を向く();
        $this->drawLine($length);
    }

    private function drawLine(int $length): void
    {
        for ($i = 0; $i < $length; $i++) {
            $this->t->前に進む();
        }
    }
}`,
  },
  phpWithEncapsulation3: {
    title: 'カプセル化あり(3)',
    program: `<?php
$m = new MyTurtle(0, 0, <1-3>);
$m->moveForward();
// 元のオブジェクトと、それが持つ亀が消える。
$m = new MyTurtle(<1-4>, 1, $m->getSpeed() * 2);
$m->moveForward();

class MyTurtle
{
    private Turtle $t;
    private int $speed;

    public function __construct(int $x, int $y, int $speed)
    {
        $this->t = new Turtle($x, $y);
        $this->speed = $speed;
    }

    public function getSpeed(): int
    {
        return $this->speed;
    }

    public function moveForward(): void
    {
        for ($i = 0; $i < $this->speed; $i++) {
            $this->t->前に進む();
        }
    }
}`,
  },
  phpWithEncapsulation4: {
    title: 'カプセル化あり(4)',
    program: `<?php
$m = new MyTurtle(<0-4>, <1-4>);
$m->moveForward();
$m->setSpeed(-1);
$m->moveForward();
$m->setSpeed(99);
$m->moveForward();

class MyTurtle
{
    private Turtle $t;
    private int $speed;

    public function __construct(int $x, int $speed)
    {
        $this->t = new Turtle($x, 0);
        $this->setSpeed($speed);
    }

    public function setSpeed(int $speed): void
    {
        if ($speed < 0) {
            $this->speed = 0;
        } elseif ($speed > 3) {
            $this->speed = 3;
        } else {
            $this->speed = $speed;
        }
    }

    public function moveForward(): void
    {
        for ($i = 0; $i < $this->speed; $i++) {
            $this->t->前に進む();
        }
    }
}`,
  },
  phpWithEncapsulation5: {
    title: 'カプセル化あり(5)',
    program: `<?php
$m = new MyTurtle(<0-3>, <0-3>);
$m->setOperation("FFRF");
$m->operate();
$m->setOperation("ABC");
$m->operate();

class MyTurtle
{
    private Turtle $t;
    private string $operation = "F";

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function setOperation(string $operation): void
    {
        $this->operation = $operation;
    }

    public function operate(): void
    {
        for ($i = 0; $i < strlen($this->operation); $i++) {
            switch ($this->operation[$i]) {
                case "F":
                    $this->t->前に進む();
                    break;
                case "B":
                    $this->t->後に戻る();
                    break;
                case "R":
                    $this->t->右を向く();
                    break;
            }
        }
    }
}`,
  },
  phpChallengeII3RejectRequest: {
    generation: generation.modifiers,
    title: '範囲外の設定を受け付けない',
    program: `<?php
$v = new Vault(<1-4>, <1-4>);
$v->setAmount(2);
$v->use();
$v->setAmount(4);
$v->use();
$v->setAmount(0);
$v->use();

class Vault
{
    private Turtle $t;
    private int $amount = 1;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function setAmount(int $value): void
    {
        if ($value >= 0 && $value <= 2) {
            $this->amount = $value;
        }
    }

    public function use(): void
    {
        for ($i = 0; $i < $this->amount; $i++) {
            $this->t->前に進む();
        }
        $this->t->右を向く();
    }
}`,
  },
  phpChallengeII3SpendRequest: {
    generation: generation.modifiers,
    title: 'まとめて使える残り回数',
    program: `<?php
$v = new Vault(<1-4>, <1-4>);
$v->spend(2);
$v->spend(2);
$v->spend(1);
$v->spend(1);

class Vault
{
    private Turtle $t;
    private int $left = 3;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function spend(int $requested): void
    {
        if ($requested <= $this->left) {
            $this->left -= $requested;
            $this->t->前に進む();
        }
        $this->t->右を向く();
    }
}`,
  },
  phpChallengeII3ToggleMode: {
    generation: generation.modifiers,
    title: '切り替えメソッド',
    program: `<?php
$v = new Vault(<1-4>, <2-5>);
$v->move();
$v->toggle();
$v->move();
$v->move();
$v->toggle();
$v->move();

class Vault
{
    private Turtle $t;
    private bool $right = true;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function toggle(): void
    {
        $this->right = !$this->right;
    }

    public function move(): void
    {
        if ($this->right) {
            $this->t->右を向く();
        } else {
            $this->t->左を向く();
        }
        $this->t->前に進む();
    }
}`,
  },
  phpChallengeII3ResetCounter: {
    generation: generation.modifiers,
    title: 'カウンターだけを戻す',
    program: `<?php
$v = new Vault(<0-4>, <2-5>);
$v->pulse();
$v->pulse();
$v->reset();
$v->pulse();

class Vault
{
    private Turtle $t;
    private int $count = 0;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function reset(): void
    {
        $this->count = 0;
    }

    public function pulse(): void
    {
        $this->count++;
        if ($this->count === 1) {
            $this->t->右を向く();
        }
        $this->t->前に進む();
    }
}`,
  },
  phpChallengeII3SavedGetter: {
    generation: generation.modifiers,
    title: '取得した値と現在の値',
    program: `<?php
$v = new Vault(<1-4>, <1-4>);
$saved = $v->getCount();
$v->increase();
$v->choose($saved);
$current = $v->getCount();
$v->choose($current);

class Vault
{
    private Turtle $t;
    private int $count = 1;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function getCount(): int
    {
        return $this->count;
    }

    public function increase(): void
    {
        $this->count++;
        $this->t->前に進む();
    }

    public function choose(int $saved): void
    {
        if ($saved < $this->count) {
            $this->t->右を向く();
        } else {
            $this->t->左を向く();
        }
        $this->t->前に進む();
    }
}`,
  },
  phpChallengeII3ThresholdPulse: {
    generation: generation.modifiers,
    title: '要求がたまると動く',
    program: `<?php
$v = new Vault(<0-4>, <0-4>);
for ($i = 0; $i < 5; $i++) {
    $v->request();
}

class Vault
{
    private Turtle $t;
    private int $pending = 0;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function request(): void
    {
        $this->pending++;
        if ($this->pending === 2) {
            $this->t->前に進む();
            $this->t->右を向く();
            $this->pending = 0;
        }
    }
}`,
  },
  phpChallengeII3ConsumeOldValue: {
    generation: generation.modifiers,
    title: '更新前の値を返すメソッド',
    program: `<?php
$v = new Vault(<0-3>, <1-3>);
$first = $v->take();
$v->move($first);
$second = $v->take();
$v->move($second);

class Vault
{
    private Turtle $t;
    private int $next = 1;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function take(): int
    {
        $old = $this->next;
        $this->next++;
        return $old;
    }

    public function move(int $steps): void
    {
        for ($i = 0; $i < $steps; $i++) {
            $this->t->前に進む();
        }
        $this->t->右を向く();
    }
}`,
  },
} as const;
