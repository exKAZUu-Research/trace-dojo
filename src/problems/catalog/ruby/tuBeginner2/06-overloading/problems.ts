import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyModule1: {
    title: 'モジュール(1)',
    program: `module Shapes
  class Line
    def initialize(x, y)
      @t = Turtle.new(x, y)
    end

    def draw
      3.times do
        @t.前に進む
      end
    end
  end
end

class Line
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def draw
    @t.右を向く
    @t.前に進む
  end
end

a = Shapes::Line.new(<0-3>, <0-2>)
b = Line.new(<4-6>, <4-7>)
a.draw
b.draw`,
  },
  rubyModule2: {
    title: 'モジュール(2)',
    program: `module Turning
  def turn_around
    @t.右を向く
    @t.右を向く
  end

  def side_step
    @t.右を向く
    @t.前に進む
    @t.左を向く
  end
end

class Walker
  include Turning

  def initialize
    @t = Turtle.new(<0-4>, <0-2>)
  end

  def walk(steps)
    steps.times do
      @t.前に進む
    end
  end
end

kame = Walker.new
kame.walk(<4-6>)
kame.side_step
kame.turn_around
kame.walk(<2-4>)
kame.side_step`,
  },
  rubyDefaultArgument1: {
    title: 'デフォルト引数(1)',
    program: `def draw_line(t, steps = 2)
  steps.times do
    t.前に進む
  end
end

kame = Turtle.new(<3-7>, <0-3>)
draw_line(kame)
kame.左を向く
draw_line(kame, <2-4>)
kame.左を向く
draw_line(kame)`,
  },
  rubyDefaultArgument2: {
    title: 'デフォルト引数(2)',
    program: `def walk(t, forward = 1, side = 0)
  forward.times do
    t.前に進む
  end
  t.右を向く
  side.times do
    t.前に進む
  end
  t.左を向く
end

kame = Turtle.new(<0-4>, <0-2>)
walk(kame, 2, 1)
walk(kame)
walk(kame, <1-3>)`,
  },
  rubyKeywordArgument1: {
    title: 'キーワード引数(1)',
    program: `def move(t, forward:, turn:)
  forward.times do
    t.前に進む
  end
  turn.times do
    t.右を向く
  end
end

kame = Turtle.new(<0-2>, <0-3>)
move(kame, turn: 1, forward: <3-5>)
move(kame, forward: <2-4>, turn: 1)
move(kame, turn: 3, forward: <2-4>)
move(kame, forward: 2, turn: 3)`,
  },
  rubyKeywordArgument2: {
    title: 'キーワード引数(2)',
    program: `def move(t, dy, dx: 0)
  while dy > 0
    dy -= 1
    t.前に進む
  end
  while dy < 0
    dy += 1
    t.後に戻る
  end
  t.右を向く
  while dx > 0
    dx -= 1
    t.前に進む
  end
  while dx < 0
    dx += 1
    t.後に戻る
  end
  t.左を向く
end

kame = Turtle.new(<2-5>, <2-4>)
move(kame, 3)
move(kame, -2, dx: 2)
move(kame, -<2-4>)
move(kame, 0, dx: -3)
move(kame, 2, dx: 1)`,
  },
  rubyVariableArguments1: {
    title: '可変長引数(1)',
    program: `def draw(t, *lengths)
  lengths.each do |n|
    n.times do
      t.前に進む
    end
    t.右を向く
  end
end

kame = Turtle.new(<0-3>, <0-3>)
draw(kame, 2, <1-3>)
draw(kame)
draw(kame, 1, 1, 2)`,
  },
  rubyVariableArguments2: {
    title: '可変長引数(2)',
    program: `def zigzag(t, first, *rest)
  first.times do
    t.前に進む
  end
  rest.each do |n|
    t.右を向く
    n.times do
      t.前に進む
    end
    t.左を向く
  end
end

kame = Turtle.new(<0-3>, <0-2>)
zigzag(kame, <1-3>, 1, 1)
zigzag(kame, 1)`,
  },
  rubyOverrideArguments1: {
    title: 'オーバーライドと引数(1)',
    program: `class Base
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def walk(n = 2)
    n.times do
      @t.前に進む
    end
  end

  def turn
    @t.右を向く
  end
end

class Runner < Base
  def walk(n = 4)
    super(n)
  end
end

class Stroller < Base
  def walk(n = 3)
    super(n)
  end
end

a = Runner.new(<0-2>, 0)
b = Stroller.new(<2-4>, 0)
c = Base.new(4, 0)
a.walk
b.walk
c.walk
walkers = [a, b, c]
walkers.each do |kame|
  kame.turn
  kame.walk
end`,
  },
  rubyOverrideArguments2: {
    title: 'オーバーライドと引数(2)',
    program: `class Base
  def initialize
    @t = Turtle.new(<0-4>, <0-4>)
  end

  def go(steps)
    steps.times do
      @t.前に進む
    end
    @t.右を向く
  end
end

class Multi < Base
  def go(*list)
    list.each do |n|
      super(n)
    end
  end
end

kame = Multi.new
kame.go(2, <1-3>, 1)
kame.go(1, 2, 2)`,
  },
  rubyChallengeII6StoredDefault: {
    title: '保存した値を既定値にする',
    program: `class Walker
  def initialize(x, steps)
    @t = Turtle.new(x, 0)
    @steps = steps
  end

  def walk(n = @steps)
    n.times do
      @t.前に進む
    end
    @t.右を向く
  end
end

kame = Walker.new(<0-3>, <2-4>)
kame.walk
kame.walk(1)
kame.walk`,
    generation: generation.modifiers,
  },
  rubyChallengeII6DependentDefault: {
    title: '前の引数を使う既定値',
    program: `class Walker
  def initialize
    @t = Turtle.new(<1-6>, <0-2>)
  end

  def move(steps: 2, back: steps - 1)
    steps.times do
      @t.前に進む
    end
    back.times do
      @t.後に戻る
    end
  end
end

kame = Walker.new
kame.move
kame.move(steps: <3-5>)
kame.move(back: 2)`,
    generation: generation.modifiers,
  },
  rubyChallengeII6ImplicitSuper: {
    title: '括弧のないsuperが渡す引数',
    program: `class Base
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def go(steps, turns)
    steps.times do
      @t.前に進む
    end
    turns.times do
      @t.右を向く
    end
  end
end

class Echo < Base
  def go(steps, turns)
    super
    super(1, turns)
  end
end

kame = Echo.new(<1-4>, <0-2>)
kame.go(<2-4>, 1)`,
    generation: generation.modifiers,
  },
  rubyChallengeII6ArgumentCount: {
    title: '引数の個数で変わる処理',
    program: `class Mover
  def initialize
    @t = Turtle.new(<1-6>, <4-7>)
  end

  def move(*steps)
    if steps.length == 1
      steps[0].times do
        @t.後に戻る
      end
    else
      steps.each do |n|
        @t.右を向く
        n.times do
          @t.前に進む
        end
      end
    end
  end
end

kame = Mover.new
kame.move(2)
kame.move(1, <1-3>)
kame.move(1)`,
    generation: generation.modifiers,
  },
  rubyChallengeII6KeywordSuper: {
    title: 'キーワード引数を親の初期化へ渡す',
    program: `class Base
  def initialize(x:, y:, turns: 0)
    @t = Turtle.new(x, y)
    turns.times do
      @t.右を向く
    end
  end

  def walk
    @t.前に進む
    @t.前に進む
  end
end

class Sideways < Base
  def initialize(x)
    super(y: x - 1, x: x, turns: 1)
  end
end

a = Sideways.new(<1-4>)
b = Base.new(x: 6, y: <0-3>)
a.walk
b.walk`,
    generation: generation.modifiers,
  },
  rubyChallengeII6SplatArray: {
    title: '配列を展開して渡す',
    program: `def route(t, forward, right, back)
  forward.times do
    t.前に進む
  end
  t.右を向く
  right.times do
    t.前に進む
  end
  back.times do
    t.後に戻る
  end
end

kame = Turtle.new(<0-3>, <1-4>)
plan = [2, <2-4>, 1]
route(kame, *plan)
plan[0] = 1
route(kame, *plan)`,
    generation: generation.modifiers,
  },
  rubyChallengeII6ModuleSuper: {
    title: '取り込んだメソッドを上書きしてsuperで呼ぶ',
    program: `module Hopping
  def hop
    @t.前に進む
    @t.前に進む
  end
end

class Frog
  include Hopping

  def initialize
    @t = Turtle.new(<4-7>, <0-3>)
  end

  def hop
    @t.左を向く
    super
    @t.右を向く
  end
end

kame = Frog.new
kame.hop
kame.hop`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
