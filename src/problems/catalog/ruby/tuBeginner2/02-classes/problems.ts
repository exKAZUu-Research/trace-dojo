import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyMakeClass1: {
    title: 'クラスを作ろう(1)',
    program: `class MyTurtle
  def initialize
    @t = Turtle.new(<1-4>, <0-3>)
    @speed = 1
  end

  def move_forward
    @speed.times do
      @t.前に進む
    end
  end

  def change_speed(speed)
    @speed = speed
  end
end

kame = MyTurtle.new
kame.move_forward
kame.change_speed(<2-4>)
kame.move_forward`,
  },
  rubyMakeClass2: {
    title: 'クラスを作ろう(2)',
    program: `class TurtlePair
  def initialize
    @fast = Turtle.new(<0-3>, 6)
    @slow = Turtle.new(<4-7>, 0)
    @speed = 1
  end

  def move
    @speed.times do
      @fast.後に戻る
      @fast.後に戻る
      @slow.前に進む
    end
  end

  def turn_left
    @fast.左を向く
    @slow.左を向く
  end

  def change_speed(speed)
    @speed = speed
  end
end

pair = TurtlePair.new
pair.move
pair.turn_left
pair.change_speed(2)
pair.move`,
  },
  rubyMakeClass3: {
    title: 'クラスを作ろう(3)',
    program: `class MyTurtle
  def initialize
    @t = Turtle.new(<3-7>, <0-2>)
    @speed = 3
  end

  def move_forward
    @speed.times do
      @t.前に進む
    end
    @speed -= 1
  end

  def turn_right
    @t.右を向く
  end

  def turn_left
    @t.左を向く
  end
end

kame = MyTurtle.new
kame.move_forward
kame.turn_left
kame.move_forward
kame.turn_right
kame.move_forward`,
  },
  rubyMakeClass4: {
    title: 'クラスを作ろう(4)',
    program: `class Commander
  def initialize
    @t = Turtle.new(<4-7>, <0-3>)
    @operation = "FLFFR"
  end

  def operate
    @operation.each_char do |c|
      case c
      when "F"
        @t.前に進む
      when "R"
        @t.右を向く
      when "L"
        @t.左を向く
      end
    end
  end

  def change_operation(operation)
    @operation = operation
  end
end

kame = Commander.new
kame.operate
kame.change_operation("FFRF")
kame.operate`,
  },
  rubyConstructor1: {
    title: 'コンストラクタ(1)',
    program: `class MyTurtle
  def initialize(x, y, speed)
    @t = Turtle.new(x, y)
    @speed = speed
  end

  def move_backward
    @speed.times do
      @t.後に戻る
    end
  end

  def turn_left
    @t.左を向く
  end
end

kame = MyTurtle.new(<0-3>, 6, <2-4>)
kame.move_backward
kame.turn_left
kame.move_backward`,
  },
  rubyConstructor2: {
    title: 'コンストラクタ(2)',
    program: `class Counter
  def initialize(x)
    @t = Turtle.new(x, <0-3>)
    @count = 0
  end

  def tick
    @count += 1
    if @count == 2
      @t.右を向く
    end
    @t.前に進む
  end
end

a = Counter.new(<0-2>)
b = Counter.new(<4-6>)
a.tick
b.tick
a.tick
a.tick
b.tick`,
  },
  rubyConstructor3: {
    title: 'コンストラクタ(3)',
    program: `class Mover
  def initialize(t)
    @t = t
  end

  def move_square(size)
    (size * 4).times do |i|
      if i % size == size - 1
        @t.左を向く
      else
        @t.前に進む
      end
    end
  end

  def change_turtle(t)
    @t = t
  end
end

t1 = Turtle.new(<5-7>, <3-5>)
t2 = Turtle.new(6, 0)
mover = Mover.new(t1)
mover.move_square(2)
mover.change_turtle(Turtle.new(<2-4>, 3))
mover.move_square(3)
# どこからも参照されなくなった亀は、盤面から消えることとする。
mover.change_turtle(t2)
mover.move_square(2)`,
  },
  rubyConstructor4: {
    title: 'コンストラクタ(4)',
    program: `class Compass
  def initialize(x, y)
    @t = Turtle.new(x, y)
    @t.右を向く
    @t.前に進む
  end

  def advance
    @t.前に進む
    @t.左を向く
  end
end

c = Compass.new(<0-4>, <0-4>)
c.advance
c.advance
c.advance`,
  },
  rubyChallengeII2LimitedBudget: {
    title: '使うたびに減る残り回数',
    program: `class Budget
  def initialize(amount)
    @t = Turtle.new(<1-4>, <1-3>)
    @remaining = amount
  end

  def use
    if @remaining > 0
      @t.前に進む
      @remaining -= 1
    end
  end

  def turn_right
    @t.右を向く
  end
end

b = Budget.new(2)
b.use
b.turn_right
b.use
b.use
b.turn_right
b.use`,
    generation: generation.objects,
  },
  rubyChallengeII2SameNameParam: {
    title: '引数 size と @size',
    program: `class Memory
  def initialize(size)
    @t = Turtle.new(<1-4>, <1-3>)
    @size = size
  end

  def store(size)
    size += @size
    @size = size - 2
    if size > 1
      @t.前に進む
    end
  end

  def turn_right
    @t.右を向く
  end

  def turn_left
    @t.左を向く
  end
end

m = Memory.new(<2-4>)
m.store(2)
m.turn_right
m.store(0)
m.turn_left
m.store(0)`,
    generation: generation.objects,
  },
  rubyChallengeII2SharedTurtle: {
    title: '同じ亀を外と中から操る',
    program: `class Partner
  def initialize(source)
    @partner = source
  end

  def corner
    @partner.右を向く
    @partner.前に進む
    @partner.左を向く
  end
end

t = Turtle.new(<0-3>, <0-3>)
helper = Partner.new(t)
t.前に進む
helper.corner
t.後に戻る
helper.corner
t.左を向く
t.前に進む`,
    generation: generation.objects,
  },
  rubyChallengeII2DelayedRequest: {
    title: '一回遅れで使う値',
    program: `class Delayed
  def initialize
    @t = Turtle.new(<1-4>, <2-4>)
    @previous = 0
  end

  def request(count)
    @previous.times do
      @t.前に進む
    end
    @previous = count
  end

  def turn_right
    @t.右を向く
  end
end

d = Delayed.new
d.request(<1-3>)
d.turn_right
d.request(0)
d.turn_right
d.request(2)
d.request(0)`,
    generation: generation.objects,
  },
  rubyChallengeII2TurnSwitch: {
    title: '曲がるかどうかを覚える値',
    program: `class Turner
  def initialize
    @t = Turtle.new(<1-4>, <0-2>)
    @turn = false
  end

  def act
    if @turn
      @t.右を向く
    end
    @t.前に進む
  end

  def set_turn(turn)
    @turn = turn
  end
end

turner = Turner.new
turner.act
turner.set_turn(true)
turner.act
turner.set_turn(false)
turner.act
turner.act`,
    generation: generation.objects,
  },
  rubyChallengeII2DerivedAllowance: {
    title: '二つの引数から計算する初期値',
    program: `class Allowance
  def initialize(total, used)
    @t = Turtle.new(<2-5>, <1-3>)
    @left = total - used
  end

  def step
    if @left > 0
      @left -= 1
      @t.前に進む
    end
  end

  def turn_left
    @t.左を向く
  end
end

a = Allowance.new(5, 2)
a.step
a.turn_left
a.step
a.step
a.turn_left
a.step`,
    generation: generation.objects,
  },
  rubyChallengeII2MethodCallsMethod: {
    title: 'メソッドの中から別のメソッドを呼ぶ',
    program: `class PairAction
  def initialize
    @t = Turtle.new(<1-4>, <0-3>)
    @count = 0
  end

  def run
    mark
    choose
  end

  def mark
    @count += 1
    @t.前に進む
  end

  def choose
    if @count == 1
      @t.右を向く
    else
      @t.左を向く
    end
    @t.前に進む
  end
end

action = PairAction.new
action.run
action.run`,
    generation: generation.objects,
  },
} satisfies Record<string, Problem>;
