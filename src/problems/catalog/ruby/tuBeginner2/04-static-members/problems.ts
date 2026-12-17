import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyClassMethod1: {
    title: 'クラスメソッド(1)',
    program: `class Controller
  def self.move_two(t)
    t.前に進む
    t.前に進む
  end
end

t1 = Turtle.new(<0-3>, <0-3>)
Controller.move_two(t1)
t2 = Turtle.new(<5-7>, <2-5>)
Controller.move_two(t2)
t1.右を向く
Controller.move_two(t1)`,
  },
  rubyClassMethod2: {
    title: 'クラスメソッド(2)',
    program: `class Drawer
  def self.square(t, size)
    4.times do
      line(t, size - 1)
      t.右を向く
    end
  end

  def self.line(t, n)
    n.times do
      t.前に進む
    end
  end
end

t1 = Turtle.new(<0-2>, <0-2>)
t2 = Turtle.new(2, 2)
Drawer.square(t1, 6)
t3 = Turtle.new(4, <0-2>)
Drawer.square(t2, 4)
Drawer.square(t3, 3)`,
  },
  rubyClassMethod3: {
    title: 'クラスメソッド(3)',
    program: `class Factory
  def self.build(x, y)
    t = Turtle.new(x, y)
    t.右を向く
    t
  end
end

a = Factory.build(<0-3>, <0-3>)
b = Factory.build(<1-4>, <4-7>)
a.前に進む
a.前に進む
b.後に戻る`,
  },
  rubyClassVariable1: {
    title: 'クラス変数(1)',
    program: `class Controller
  @@steps = <0-2>

  def self.move_two(t)
    t.前に進む
    @@steps += 1
    t.前に進む
    @@steps += 1
  end

  def self.steps
    @@steps
  end
end

t1 = Turtle.new(<0-3>, 0)
Controller.move_two(t1)
t2 = Turtle.new(<4-7>, 0)
Controller.move_two(t2)
t3 = Turtle.new(Controller.steps, <3-6>)`,
  },
  rubyClassVariable2: {
    title: 'クラス変数(2)',
    program: `class Walker
  @@speed = 3

  def self.speed=(value)
    @@speed = value
  end

  def initialize(x)
    @t = Turtle.new(x, 0)
  end

  def walk
    @@speed.times do
      @t.前に進む
    end
  end
end

w1 = Walker.new(<0-3>)
w1.walk
Walker.speed = <2-4>
w2 = Walker.new(<4-7>)
w1.walk
w2.walk`,
  },
  rubyClassVariable3: {
    title: 'クラス変数(3)',
    program: `class Runner
  @@speed = <1-3>

  def self.speed
    @@speed
  end

  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def dash
    @@speed.times do
      @t.前に進む
    end
    @@speed += 1
  end
end

class Squarer
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def draw
    4.times do
      Runner.speed.times do
        @t.前に進む
      end
      @t.右を向く
    end
  end
end

a = Runner.new(0, <0-2>)
s = Squarer.new(<1-3>, <0-3>)
a.dash
s.draw
a.dash
s.draw`,
  },
  rubyClassVariable4: {
    title: 'クラス変数(4)',
    program: `class Mover
  @@extra = 0

  def self.boost
    @@extra += 1
  end

  def initialize(x, y, base)
    @t = Turtle.new(x, y)
    @base = base
  end

  def move
    (@base + @@extra).times do
      @t.前に進む
    end
    @t.右を向く
  end
end

slow = Mover.new(<0-2>, <0-2>, 1)
fast = Mover.new(<0-4>, 4, <1-3>)
slow.move
fast.move
Mover.boost
slow.move
fast.move`,
  },
  rubyClassInstanceVariable1: {
    title: 'クラスのインスタンス変数(1)',
    program: `class Marker
  @count = <0-3>

  def self.count
    @count
  end

  def self.create(y)
    @count += 1
    new(@count, y)
  end

  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def walk
    @t.前に進む
  end
end

a = Marker.create(<0-3>)
b = Marker.create(<3-6>)
a.walk
b.walk
c = Turtle.new(Marker.count, 0)`,
  },
  rubyClassInstanceVariable2: {
    title: 'クラスのインスタンス変数(2)',
    program: `class Walker
  @speed = <1-3>

  def self.speed
    @speed
  end

  def self.speed=(value)
    @speed = value
  end

  def initialize(x)
    @t = Turtle.new(x, 0)
    @speed = 1
  end

  def walk
    (@speed + Walker.speed).times do
      @t.前に進む
    end
  end
end

w = Walker.new(<0-7>)
w.walk
Walker.speed = <1-3>
w.walk`,
  },
  rubyChallengeII4ConstructionTotal: {
    title: '作った後で共有の個数を読む',
    program: `class Shared
  @@total = 0

  def initialize(x, y)
    @t = Turtle.new(x, y)
    @@total += 1
  end

  def mark
    if @@total == 2
      @t.右を向く
    end
    @t.前に進む
  end
end

a = Shared.new(<0-2>, <1-4>)
a.mark
b = Shared.new(<3-5>, <1-4>)
a.mark
b.mark
b.mark`,
    generation: generation.modifiers,
  },
  rubyChallengeII4CommonBudget: {
    title: '二つのインスタンスで残りを分ける',
    program: `class Shared
  @@left = 3

  def initialize(x, y)
    @t = Turtle.new(x, y)
    @t.右を向く
  end

  def use
    if @@left > 0
      @t.前に進む
      @@left -= 1
    end
    @t.左を向く
  end
end

a = Shared.new(<0-3>, <0-3>)
b = Shared.new(<0-3>, <4-7>)
a.use
b.use
a.use
b.use`,
    generation: generation.modifiers,
  },
  rubyChallengeII4DefaultSnapshot: {
    title: '共有の初期値を写した時点',
    program: `class Shared
  @@default_mode = 1

  def self.default_mode=(value)
    @@default_mode = value
  end

  def initialize(x, y)
    @t = Turtle.new(x, y)
    @mode = @@default_mode
  end

  def move
    if @mode == 1
      @t.右を向く
    else
      @t.左を向く
    end
    @t.前に進む
  end
end

a = Shared.new(<0-3>, <1-4>)
Shared.default_mode = 2
b = Shared.new(<4-7>, <4-7>)
a.move
b.move
a.move`,
    generation: generation.modifiers,
  },
  rubyChallengeII4ResetShared: {
    title: 'クラスメソッドで共有の回数を戻す',
    program: `class Shared
  @@count = 0

  def self.reset
    @@count = 0
  end

  def initialize(x, y)
    @t = Turtle.new(x, y)
    @t.右を向く
  end

  def act
    @@count += 1
    if @@count == 1
      @t.左を向く
    end
    @t.前に進む
  end
end

a = Shared.new(<0-3>, <0-3>)
b = Shared.new(<0-3>, <4-6>)
a.act
b.act
Shared.reset
b.act`,
    generation: generation.modifiers,
  },
  rubyChallengeII4PairUtility: {
    title: '二つの亀をクラスメソッドへ渡す',
    program: `class Utility
  def self.cross(first, second)
    first.右を向く
    second.左を向く
    first.前に進む
    second.前に進む
  end
end

a = Turtle.new(<0-3>, <0-3>)
b = Turtle.new(<4-7>, <4-6>)
Utility.cross(a, b)
a.前に進む
b.後に戻る
Utility.cross(b, a)`,
    generation: generation.modifiers,
  },
  rubyChallengeII4SharedMode: {
    title: '一方が変えたモードをもう一方で使う',
    program: `class Shared
  @@right = true

  def self.flip
    @@right = !@@right
  end

  def initialize(x, y)
    @t = Turtle.new(x, y)
    @t.前に進む
  end

  def move
    if @@right
      @t.右を向く
    else
      @t.左を向く
    end
    @t.前に進む
  end
end

a = Shared.new(<0-3>, <0-2>)
b = Shared.new(<3-7>, <3-5>)
a.move
Shared.flip
b.move
Shared.flip
a.move`,
    generation: generation.modifiers,
  },
  rubyChallengeII4LocalAndGlobal: {
    title: '個別の回数と全体の回数',
    program: `class Shared
  @@total = 0

  def initialize(x, y)
    @t = Turtle.new(x, y)
    @own = 0
  end

  def act
    @own += 1
    @@total += 1
    if @own == @@total
      @t.右を向く
    end
    @t.前に進む
  end
end

a = Shared.new(<0-3>, <0-3>)
b = Shared.new(<0-3>, <4-6>)
a.act
b.act
a.act`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
