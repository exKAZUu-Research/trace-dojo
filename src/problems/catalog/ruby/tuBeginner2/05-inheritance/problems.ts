import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyInheritance1: {
    title: '継承(1)',
    program: `class MyTurtle
  def initialize
    @t = Turtle.new(<1-5>, <0-3>)
  end

  def draw_line
    @t.前に進む
    @t.前に進む
  end
end

class StairTurtle < MyTurtle
  def draw_stairs
    draw_line
    @t.右を向く
    draw_line
    @t.左を向く
  end
end

kame = StairTurtle.new
kame.draw_stairs`,
  },
  rubyInheritance2: {
    title: '継承(2)',
    program: `class MyTurtle
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def draw_line
    @t.前に進む
    @t.前に進む
  end
end

class HookTurtle < MyTurtle
  def initialize(p)
    super(p, p - 1)
  end

  def draw_hook
    draw_line
    @t.左を向く
    @t.前に進む
  end
end

kame = HookTurtle.new(<2-6>)
kame.draw_hook`,
  },
  rubyInheritance3: {
    title: '継承(3)',
    program: `class MyTurtle
  def initialize
    @t = Turtle.new(<2-5>, <0-2>)
  end

  def draw_line
    @t.前に進む
    @t.前に進む
  end
end

class CornerTurtle < MyTurtle
  def draw_corner
    draw_line
    @t.右を向く
    draw_line
  end
end

class ZigzagTurtle < CornerTurtle
  def draw_zigzag
    draw_corner
    @t.左を向く
    draw_line
  end
end

kame = ZigzagTurtle.new
kame.draw_zigzag`,
  },
  rubyOverride1: {
    title: 'オーバーライド(1)',
    program: `class MyTurtle
  def initialize
    @t = Turtle.new(<1-6>, <0-2>)
  end

  def draw_line
    length.times do
      @t.前に進む
    end
  end

  def length
    1
  end
end

class LongTurtle < MyTurtle
  def length
    4
  end
end

kame = LongTurtle.new
kame.draw_line`,
  },
  rubyOverride2: {
    title: 'オーバーライド(2)',
    program: `class MyTurtle
  def initialize
    @t = Turtle.new(<1-4>, <1-4>)
  end

  def draw
    @t.前に進む
    @t.前に進む
  end
end

class FlagTurtle < MyTurtle
  def draw
    super
    @t.右を向く
    @t.前に進む
  end
end

kame = FlagTurtle.new
kame.draw
kame.draw`,
  },
  rubyOverride3: {
    title: 'オーバーライド(3)',
    program: `class MyTurtle
  def initialize
    @t = Turtle.new(<0-4>, <0-4>)
  end

  def draw
    length.times do
      @t.前に進む
    end
  end

  def length
    <2-4>
  end
end

class LongTurtle < MyTurtle
  def length
    super + 1
  end
end

class CurveTurtle < LongTurtle
  def draw
    super
    2.times do
      @t.右を向く
      super()
    end
  end

  def length
    super - 1
  end
end

kame = CurveTurtle.new
kame.draw`,
  },
  rubyPolymorphism1: {
    title: 'ポリモルフィズム(1)',
    program: `class MyTurtle
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def draw
    length.times do
      @t.前に進む
    end
  end

  def length
    2
  end
end

class LongTurtle < MyTurtle
  def length
    4
  end
end

class CornerTurtle < MyTurtle
  def draw
    super
    @t.左を向く
    super
  end
end

turtles = [MyTurtle.new(<0-2>, 1), LongTurtle.new(<4-7>, 0), CornerTurtle.new(3, 4)]
turtles.each do |kame|
  kame.draw
end`,
  },
  rubyPolymorphism2: {
    title: 'ポリモルフィズム(2)',
    program: `class Walker
  def initialize(x)
    @t = Turtle.new(x, 1)
  end

  def move
    @t.前に進む
    @t.前に進む
  end
end

class Spinner
  def initialize(x)
    @t = Turtle.new(x, 4)
  end

  def move
    @t.右を向く
    @t.前に進む
  end
end

class Backer
  def initialize(y)
    @t = Turtle.new(6, y)
  end

  def move
    @t.後に戻る
    @t.右を向く
  end
end

things = [Walker.new(<0-3>), Spinner.new(<3-5>), Backer.new(<5-7>)]
things.each do |thing|
  thing.move
  thing.move
end`,
  },
  rubyChallengeII5SharedCounter: {
    title: '子が変える親の状態',
    program: `class Base
  def initialize
    @t = Turtle.new(<2-5>, 1)
    @count = <4-7>
  end

  def act
    @count -= 1
    if @count < 2
      @t.左を向く
    end
    @t.前に進む
  end
end

class Brake < Base
  def slow
    @count -= 2
  end
end

b = Brake.new
b.act
b.slow
b.act
b.act`,
    generation: generation.modifiers,
  },
  rubyChallengeII5AdjustedStart: {
    title: '親の初期化の後で子が値を変える',
    program: `class Base
  def initialize(x, y)
    @t = Turtle.new(x, y)
    @steps = 1
  end

  def act
    @steps.times do
      @t.前に進む
    end
    @t.右を向く
  end
end

class Wide < Base
  def initialize(x)
    super(x - 1, x)
    @steps += 1
  end
end

w = Wide.new(<2-5>)
w.act
w.act
w.act`,
    generation: generation.modifiers,
  },
  rubyChallengeII5CountingUnit: {
    title: '親のまとめ役から子の動作を呼ぶ',
    program: `class Base
  def initialize
    @t = Turtle.new(<1-4>, <1-3>)
    @count = 0
  end

  def unit
    @t.前に進む
  end

  def pair
    unit
    unit
  end
end

class Counting < Base
  def unit
    @count += 1
    @t.右を向く if @count == <2-4>
    @t.前に進む
  end
end

c = Counting.new
c.pair
c.pair`,
    generation: generation.modifiers,
  },
  rubyChallengeII5Reassigned: {
    title: '入れ直した変数で変わる動作',
    program: `class Base
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def act
    @t.前に進む
  end
end

class Turner < Base
  def act
    @t.右を向く
    super
  end
end

kame = Base.new(<0-3>, 1)
kame.act
other = kame
kame = Turner.new(<3-6>, 3)
kame.act
other.act
kame.act`,
    generation: generation.modifiers,
  },
  rubyChallengeII5SuperChain: {
    title: '三段階のsuper呼び出し',
    program: `class First
  def initialize
    @t = Turtle.new(<1-4>, <0-3>)
  end

  def act
    @t.前に進む
  end
end

class Second < First
  def act
    super
    @t.右を向く
  end
end

class Third < Second
  def act
    @t.前に進む
    super
  end
end

kame = Third.new
kame.act
kame.act`,
    generation: generation.modifiers,
  },
  rubyChallengeII5ConditionalSuper: {
    title: '状態によって親の動作を選ぶ',
    program: `class Base
  def initialize
    @t = Turtle.new(<1-4>, <1-4>)
    @fuel = <2-4>
  end

  def act
    @t.前に進む
  end
end

class Careful < Base
  def act
    if @fuel > 0
      @fuel -= 1
      super
    else
      @t.左を向く
    end
  end
end

kame = Careful.new
4.times do
  kame.act
end`,
    generation: generation.modifiers,
  },
  rubyChallengeII5MixedHelpers: {
    title: '継承する補助動作と上書きする補助動作',
    program: `class Base
  def initialize
    @t = Turtle.new(<2-5>, <0-3>)
  end

  def draw
    stride
    bend
    stride
  end

  def stride
    @t.前に進む
    @t.前に進む
  end

  def bend
    @t.右を向く
  end
end

class Swerve < Base
  def bend
    @t.左を向く
    @t.前に進む
    @t.右を向く
  end
end

kame = Swerve.new
kame.draw`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
