import { generation } from '../../../java/selectors';

export const problems = {
  phpMakeClass1: {
    title: 'クラスを作ろう(1)',
    program: `<?php
$m = new MyTurtle();
$m->moveForward();
$m->speed = <1-4>;
$m->moveForward();

class MyTurtle
{
    public Turtle $t;
    public int $speed = 2;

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
}`,
  },
  phpMakeClass2: {
    title: 'クラスを作ろう(2)',
    program: `<?php
$m = new TwinTurtle();
$m->moveForward();
$m->turnRight();
$m->moveForward();

class TwinTurtle
{
    public Turtle $fast;
    public Turtle $slow;

    public function __construct()
    {
        $this->fast = new Turtle(<0-3>, 1);
        $this->slow = new Turtle(<4-6>, 0);
    }

    public function moveForward(): void
    {
        $this->fast->前に進む();
        $this->fast->前に進む();
        $this->slow->前に進む();
    }

    public function turnRight(): void
    {
        $this->fast->右を向く();
        $this->slow->右を向く();
    }
}`,
  },
  phpMakeClass3: {
    title: 'クラスを作ろう(3)',
    program: `<?php
$m = new MyTurtle();
$m->operate();
$m->operation = "LFF";
$m->operate();

class MyTurtle
{
    public Turtle $t;
    public string $operation = "FFR";

    public function __construct()
    {
        $this->t = new Turtle(<0-4>, <0-3>);
    }

    public function operate(): void
    {
        for ($i = 0; $i < strlen($this->operation); $i++) {
            switch ($this->operation[$i]) {
                case "F":
                    $this->t->前に進む();
                    break;
                case "R":
                    $this->t->右を向く();
                    break;
                case "L":
                    $this->t->左を向く();
                    break;
            }
        }
    }
}`,
  },
  phpMakeClass4: {
    title: 'クラスを作ろう(4)',
    program: `<?php
$m = new MyTurtle();
$m->moveForward();
$m->t->右を向く();
$m->moveForward();

class MyTurtle
{
    public Turtle $t;
    public int $speed = <1-4>;

    public function __construct()
    {
        $this->t = new Turtle(<0-3>, 0);
    }

    public function moveForward(): void
    {
        for ($i = 0; $i < $this->speed; $i++) {
            $this->t->前に進む();
        }
        $this->speed--;
    }
}`,
  },
  phpConstructor1: {
    title: 'コンストラクタ(1)',
    program: `<?php
$m = new MyTurtle(<0-3>, 0, <2-4>);
$m->moveForward();
$m->speed = 1;
$m->moveForward();

class MyTurtle
{
    public Turtle $t;
    public int $speed;

    public function __construct(int $x, int $y, int $speed)
    {
        $this->t = new Turtle($x, $y);
        $this->speed = $speed;
    }

    public function moveForward(): void
    {
        for ($i = 0; $i < $this->speed; $i++) {
            $this->t->前に進む();
        }
    }
}`,
  },
  phpConstructor2: {
    title: 'コンストラクタ(2)',
    program: `<?php
$m = new Stepper(new Turtle(<0-2>, <0-3>), <1-3>);
$m->step();
$m->size++;
$m->step();

class Stepper
{
    public function __construct(public Turtle $t, public int $size)
    {
    }

    public function step(): void
    {
        $this->t->右を向く();
        for ($i = 0; $i < $this->size; $i++) {
            $this->t->前に進む();
        }
        $this->t->左を向く();
    }
}`,
  },
  phpConstructor3: {
    title: 'コンストラクタ(3)',
    program: `<?php
$t1 = new Turtle(<0-3>, 3);
$mover = new TurtleMover($t1);
$mover->moveCorner();
// 取り替えた亀は、ほかに参照がなければ次に取り替えたときに消える。
$mover->t = new Turtle(<3-5>, 0);
$mover->moveCorner();
$mover->t = $t1;
$mover->moveCorner();

class TurtleMover
{
    public Turtle $t;

    public function __construct(Turtle $t)
    {
        $this->t = $t;
    }

    public function moveCorner(): void
    {
        for ($i = 0; $i < 2; $i++) {
            $this->t->前に進む();
            $this->t->前に進む();
            $this->t->右を向く();
        }
    }
}`,
  },
  phpConstructor4: {
    title: 'コンストラクタ(4)',
    program: `<?php
$a = new Counter(<0-3>, 1);
$b = new Counter(<3-5>, 2);
$a->tick();
$b->tick();
$a->tick();
$b->tick();

class Counter
{
    public Turtle $t;
    public int $count;

    public function __construct(int $x, int $count)
    {
        $this->t = new Turtle($x, 2);
        $this->count = $count;
    }

    public function tick(): void
    {
        $this->count++;
        if ($this->count === 3) {
            $this->t->右を向く();
        }
        $this->t->前に進む();
    }
}`,
  },
  phpChallengeII2ConsumeMoves: {
    generation: generation.objects,
    title: '使うたびに減る残り',
    program: `<?php
$b = new Budget(<1-5>);
$b->use();
$b->t->右を向く();
$b->use();
$b->use();
$b->use();
$b->t->左を向く();
$b->t->前に進む();

class Budget
{
    public Turtle $t;
    public int $remaining = 2;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 2);
    }

    public function use(): void
    {
        if ($this->remaining > 0) {
            $this->t->前に進む();
            $this->remaining--;
        }
    }
}`,
  },
  phpChallengeII2OrientedStart: {
    generation: generation.objects,
    title: 'コンストラクタの中の動き',
    program: `<?php
$c = new Compass(<0-3>, <1-4>);
$c->advance();
$c->t->後に戻る();
$c->advance();

class Compass
{
    public Turtle $t;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
        $this->t->右を向く();
        $this->t->前に進む();
    }

    public function advance(): void
    {
        $this->t->前に進む();
        $this->t->左を向く();
    }
}`,
  },
  phpChallengeII2FieldParameter: {
    generation: generation.objects,
    title: '引数とプロパティに同じ名前',
    program: `<?php
$m = new Memory(1);
$m->store(2);
$m->t->右を向く();
$m->store(0);
$m->t->左を向く();
$m->store(1);

class Memory
{
    public Turtle $t;
    public int $size;

    public function __construct(int $size)
    {
        $this->t = new Turtle(<0-3>, <0-3>);
        $this->size = $size;
    }

    public function store(int $size): void
    {
        $size += $this->size;
        $this->size = $size - 1;
        for ($i = 0; $i < $this->size; $i++) {
            $this->t->前に進む();
        }
    }
}`,
  },
  phpChallengeII2StoredPartner: {
    generation: generation.objects,
    title: '渡した亀を外からも動かす',
    program: `<?php
$t = new Turtle(<0-4>, <1-4>);
$p = new Partner($t);
$t->前に進む();
$p->corner();
$t->後に戻る();
$p->corner();
$t->左を向く();

class Partner
{
    public Turtle $partner;

    public function __construct(Turtle $source)
    {
        $this->partner = $source;
    }

    public function corner(): void
    {
        $this->partner->右を向く();
        $this->partner->前に進む();
        $this->partner->左を向く();
    }
}`,
  },
  phpChallengeII2DelayedRequest: {
    generation: generation.objects,
    title: '前の要求を次の呼び出しで使う',
    program: `<?php
$d = new Delayed(<0-2>);
$d->request(<1-4>);
$d->t->右を向く();
$d->request(2);
$d->request(1);
$d->t->左を向く();

class Delayed
{
    public Turtle $t;
    public int $previous = 1;

    public function __construct(int $x)
    {
        $this->t = new Turtle($x, 1);
    }

    public function request(int $next): void
    {
        for ($i = 0; $i < $this->previous; $i++) {
            $this->t->前に進む();
        }
        $this->previous = $next;
    }
}`,
  },
  phpChallengeII2TurnSwitch: {
    generation: generation.objects,
    title: '真偽値のプロパティ',
    program: `<?php
$s = new Signal(<0-3>, <1-4>);
$s->act();
$s->turn = true;
$s->act();
$s->turn = false;
$s->act();
$s->t->左を向く();

class Signal
{
    public Turtle $t;
    public bool $turn = false;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function act(): void
    {
        if ($this->turn) {
            $this->t->右を向く();
        }
        $this->t->前に進む();
    }
}`,
  },
  phpChallengeII2ComposedAction: {
    generation: generation.objects,
    title: 'メソッドから呼ぶメソッド',
    program: `<?php
$p = new PairAction(<1-4>, <1-4>);
$p->run();
$p->run();
$p->t->後に戻る();

class PairAction
{
    public Turtle $t;
    public int $count = 0;

    public function __construct(int $x, int $y)
    {
        $this->t = new Turtle($x, $y);
    }

    public function run(): void
    {
        $this->mark();
        $this->choose();
    }

    public function mark(): void
    {
        $this->count++;
        $this->t->前に進む();
    }

    public function choose(): void
    {
        if ($this->count === 1) {
            $this->t->右を向く();
        } else {
            $this->t->左を向く();
        }
        $this->t->前に進む();
    }
}`,
  },
} as const;
