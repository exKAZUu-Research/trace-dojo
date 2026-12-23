import { generation } from '../../../java/selectors';

export const problems = {
  phpException1: {
    title: '例外(1)',
    program: `<?php
$m = new MyTurtle();
try {
    $m->drawLine();
    $m->drawLine();
} catch (Exception) {
    $m->t->右を向く();
    $m->t->前に進む();
}

class MyTurtle
{
    public Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(<0-3>, <0-3>);
    }

    public function drawLine(): void
    {
        for ($i = 0; $i < 4; $i++) {
            if (!$this->t->前に進めるか()) {
                throw new RuntimeException("前に進めない！");
            }
            $this->t->前に進む();
        }
    }
}`,
  },
  phpException2: {
    title: '例外(2)',
    program: `<?php
$m = new MyTurtle();
try {
    $m->drawLine();
    $m->drawLine();
} catch (InvalidArgumentException) {
    $m->t->右を向く();
    $m->t->前に進む();
}

class MyTurtle
{
    public Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(<0-3>, <0-3>);
    }

    public function drawLine(): void
    {
        for ($i = 0; $i < 4; $i++) {
            if (!$this->t->前に進めるか()) {
                throw new RuntimeException("前に進めない！");
            }
            $this->t->前に進む();
        }
    }
}`,
  },
  phpException3: {
    title: '例外(3)',
    program: `<?php
$m = new MyTurtle();
try {
    $m->drawLine();
    $m->drawLine();
} catch (Exception) {
    $m->t->前に進む();
    $m->t->右を向く();
}

class MyTurtle
{
    public Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(<0-3>, <0-3>);
    }

    public function drawLine(): void
    {
        try {
            for ($i = 0; $i < 4; $i++) {
                if (!$this->t->前に進めるか()) {
                    throw new RuntimeException("前に進めない！");
                }
                $this->t->前に進む();
            }
        } catch (RuntimeException $e) {
            $this->t->右を向く();
            throw $e;
        }
    }
}`,
  },
  phpException4: {
    title: '例外(4)',
    program: `<?php
$t = new Turtle(<1-4>, <3-5>);
for ($n = 1; $n < 4; $n += 2) {
    try {
        advance($t, $n);
        $t->右を向く();
    } catch (Exception) {
        $t->左を向く();
    } finally {
        $t->後に戻る();
    }
}

function advance(Turtle $t, int $n): void
{
    if ($n > 2) {
        throw new RuntimeException("進みすぎ！");
    }
    for ($i = 0; $i < $n; $i++) {
        $t->前に進む();
    }
}`,
  },
  phpOriginalException1: {
    title: '独自に定義した例外(1)',
    program: `<?php
$m = new MyTurtle();
try {
    $m->drawLine(2);
    $m->drawLine(5);
    $m->drawLine(1);
} catch (OutOfBoardException) {
    $m->t->後に戻る();
    $m->t->左を向く();
}

class OutOfBoardException extends Exception
{
}

class MyTurtle
{
    public Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(<0-3>, <0-3>);
    }

    public function drawLine(int $steps): void
    {
        for ($i = 0; $i < $steps; $i++) {
            if (!$this->t->前に進めるか()) {
                throw new OutOfBoardException();
            }
            $this->t->前に進む();
        }
    }
}`,
  },
  phpOriginalException2: {
    title: '独自に定義した例外(2)',
    program: `<?php
$m = new MyTurtle();
try {
    $m->drawSquare();
} catch (OutOfBoardException) {
    $m->t->右を向く();
    $m->t->前に進む();
} catch (ColoredException) {
    $m->t->前に進む();
    $m->t->左を向く();
}

class OutOfBoardException extends Exception
{
}

class ColoredException extends Exception
{
}

class MyTurtle
{
    public Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(<0-5>, <0-5>);
    }

    public function drawSquare(): void
    {
        for ($i = 0; $i < 4; $i++) {
            if (!$this->t->前に進めるか()) {
                throw new OutOfBoardException();
            }
            if ($this->t->前のマスが塗られているか()) {
                throw new ColoredException();
            }
            $this->t->前に進む();
            $this->t->右を向く();
        }
    }
}`,
  },
  phpOriginalException3: {
    title: '独自に定義した例外(3)',
    program: `<?php
$t = new Turtle(<1-4>, <1-4>);
for ($n = 0; $n < 3; $n++) {
    try {
        check($n);
        $t->前に進む();
    } catch (RouteException) {
        $t->右を向く();
        $t->前に進む();
    }
}

class RouteException extends Exception
{
}

class ClosedException extends RouteException
{
}

class CrowdedException extends RouteException
{
}

function check(int $n): void
{
    if ($n === 1) {
        throw new ClosedException();
    }
    if ($n === 2) {
        throw new CrowdedException();
    }
}`,
  },
  phpOriginalException4: {
    title: '独自に定義した例外(4)',
    program: `<?php
$m = new MyTurtle();
for ($n = 1; $n < 4; $n++) {
    try {
        $m->drawLine($n + 1);
    } catch (OutOfBoardException) {
        $m->t->右を向く();
        $m->t->右を向く();
    }
}

class OutOfBoardException extends Exception
{
}

class MyTurtle
{
    public Turtle $t;

    public function __construct()
    {
        $this->t = new Turtle(<0-4>, 3);
    }

    public function drawLine(int $size): void
    {
        for ($i = 0; $i < $size; $i++) {
            if (!$this->t->前に進めるか()) {
                throw new OutOfBoardException();
            }
            $this->t->前に進む();
        }
        $this->t->右を向く();
        $this->t->前に進む();
        $this->t->左を向く();
    }
}`,
  },
  phpChallengeII7ValidateBeforeMove: {
    generation: generation.exceptions,
    title: '動く前に引数を確かめる',
    program: `<?php
$t = new Turtle(<1-4>, <1-4>);
try {
    advance($t, -1);
    $t->左を向く();
} catch (InvalidArgumentException) {
    $t->右を向く();
    $t->前に進む();
}
advance($t, 2);
$t->左を向く();
$t->前に進む();

function advance(Turtle $t, int $count): void
{
    if ($count < 0) {
        throw new InvalidArgumentException("負の数では進めない！");
    }
    for ($i = 0; $i < $count; $i++) {
        $t->前に進む();
    }
}`,
  },
  phpChallengeII7LocalRecovery: {
    generation: generation.exceptions,
    title: '関数の中で立て直す',
    program: `<?php
$t = new Turtle(<1-4>, <0-3>);
visit($t, 0);
$t->前に進む();
visit($t, 1);
$t->前に進む();

function visit(Turtle $t, int $value): void
{
    try {
        $t->前に進む();
        if ($value === 0) {
            throw new RuntimeException("やり直し！");
        }
        $t->右を向く();
    } catch (RuntimeException) {
        $t->左を向く();
        $t->後に戻る();
        $t->右を向く();
    }
}`,
  },
  phpChallengeII7TranslatedException: {
    generation: generation.exceptions,
    title: '例外を別の種類に変える',
    program: `<?php
$t = new Turtle(<0-3>, <1-4>);
try {
    convert($t);
    $t->後に戻る();
} catch (RouteAlert) {
    $t->前に進む();
    $t->左を向く();
}
$t->前に進む();
$t->右を向く();

class RouteAlert extends Exception
{
}

function convert(Turtle $t): void
{
    try {
        $t->前に進む();
        throw new RuntimeException("行き止まり！");
    } catch (RuntimeException) {
        $t->右を向く();
        throw new RouteAlert();
    }
}`,
  },
  phpChallengeII7BudgetException: {
    generation: generation.exceptions,
    title: '残りがなくなると抜ける',
    program: `<?php
$t = new Turtle(<0-3>, 0);
$remaining = <1-4>;
try {
    for ($i = 0; $i < 9; $i++) {
        check($remaining);
        $t->前に進む();
        $remaining--;
    }
} catch (NoBudget) {
    $t->右を向く();
    $t->前に進む();
}
$t->左を向く();
$t->前に進む();

class NoBudget extends Exception
{
}

function check(int $remaining): void
{
    if ($remaining === 0) {
        throw new NoBudget();
    }
}`,
  },
  phpChallengeII7PassedToOuter: {
    generation: generation.exceptions,
    title: '外側の catch へ届く例外',
    program: `<?php
$t = new Turtle(<1-4>, <1-4>);
try {
    try {
        $t->前に進む();
        search(3);
        $t->前に進む();
    } catch (InvalidArgumentException) {
        $t->左を向く();
    }
    $t->後に戻る();
} catch (NotFound) {
    $t->右を向く();
}
$t->前に進む();
$t->前に進む();

class NotFound extends Exception
{
}

function search(int $value): void
{
    if ($value > 2) {
        throw new NotFound();
    }
}`,
  },
  phpChallengeII7CarriedValue: {
    generation: generation.exceptions,
    title: '例外が運ぶ値',
    program: `<?php
$t = new Turtle(<0-3>, 0);
try {
    request($t, 2);
    request($t, <4-7>);
} catch (TooMany $e) {
    $t->右を向く();
    $extra = $e->getCode();
    for ($i = 0; $i < $extra; $i++) {
        $t->前に進む();
    }
}

class TooMany extends Exception
{
}

function request(Turtle $t, int $amount): void
{
    if ($amount > 3) {
        throw new TooMany("多すぎる！", $amount - 3);
    }
    for ($i = 0; $i < $amount; $i++) {
        $t->前に進む();
    }
}`,
  },
  phpChallengeII7FinallyAfterReturn: {
    generation: generation.exceptions,
    title: 'return しても行うこと',
    program: `<?php
$t = new Turtle(<0-4>, <3-6>);
$first = visit($t, 0);
$second = visit($t, 2);
for ($i = 0; $i < $first + $second; $i++) {
    $t->前に進む();
}

function visit(Turtle $t, int $n): int
{
    try {
        if ($n === 0) {
            return 1;
        }
        $t->前に進む();
    } finally {
        $t->右を向く();
    }
    return $n;
}`,
  },
  phpChallengeII7DivisionByZero: {
    generation: generation.exceptions,
    title: '0 で割ったときの例外',
    program: `<?php
$t = new Turtle(<0-3>, <0-3>);
for ($n = 2; $n >= 0; $n--) {
    try {
        $steps = intdiv(2, $n);
        for ($i = 0; $i < $steps; $i++) {
            $t->前に進む();
        }
    } catch (DivisionByZeroError) {
        $t->右を向く();
        $t->前に進む();
    }
}`,
  },
} as const;
