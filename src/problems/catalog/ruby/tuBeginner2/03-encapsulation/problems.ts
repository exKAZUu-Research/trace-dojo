import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyWithoutEncapsulation: {
    title: 'カプセル化なし(1)',
    program: `def draw_square(t, size)
  4.times do
    (size - 1).times do
      t.前に進む
    end
    t.右を向く
  end
end

t = Turtle.new(<0-3>, <0-3>)
draw_square(t, <3-5>)
draw_square(t, 4)`,
  },
  rubyWithoutEncapsulation2: {
    title: 'カプセル化なし(2)',
    program: `def draw_line(t, length)
  length.times do
    t.前に進む
  end
end

def draw_corner(t, length)
  draw_line(t, length)
  t.右を向く
  draw_line(t, length)
end

t = Turtle.new(<0-3>, <0-3>)
draw_corner(t, <3-5>)`,
  },
  rubyWithEncapsulation: {
    title: 'カプセル化あり(1)',
    program: `class SquareTurtle
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def draw(size)
    4.times do
      (size - 1).times do
        @t.前に進む
      end
      @t.左を向く
    end
  end
end

kame = SquareTurtle.new(<3-7>, <0-3>)
kame.draw(<3-5>)
kame.draw(4)`,
  },
  rubyWithEncapsulation2: {
    title: 'カプセル化あり(2)',
    program: `class Walker
  attr_reader :speed

  def initialize(x, y, speed)
    @t = Turtle.new(x, y)
    @speed = speed
  end

  def walk
    @speed.times do
      @t.前に進む
    end
  end
end

w = Walker.new(<0-3>, 0, 1)
w.walk
w.walk
# どの変数からも参照されなくなった亀は、盤面から消えることとする。
w = Walker.new(<4-7>, 1, w.speed * <2-4>)
w.walk`,
  },
  rubyWithEncapsulation3: {
    title: 'カプセル化あり(3)',
    program: `class Runner
  attr_writer :speed

  def initialize(x)
    @t = Turtle.new(x, 0)
    @speed = 1
  end

  def run
    @speed.times do
      @t.前に進む
    end
    @t.右を向く
  end
end

r = Runner.new(<0-3>)
r.run
r.speed = <2-4>
r.run`,
  },
  rubyWithEncapsulation4: {
    title: 'カプセル化あり(4)',
    program: `class Runner
  attr_reader :speed

  def initialize(x, y, speed)
    @t = Turtle.new(x, y)
    self.speed = speed
  end

  def speed=(value)
    if value < 0
      @speed = 0
    elsif value > 3
      @speed = 3
    else
      @speed = value
    end
  end

  def run_forward
    @speed.times do
      @t.前に進む
    end
  end

  def run_backward
    @speed.times do
      @t.後に戻る
    end
  end
end

r = Runner.new(<0-7>, 0, <1-3>)
r.run_forward
r.speed = r.speed * 2
r.run_forward
r.speed = -1
r.run_forward
r.speed = 9
r.run_backward`,
  },
  rubyWithEncapsulation5: {
    title: 'カプセル化あり(5)',
    program: `class Jumper
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def walk
    @t.前に進む
  end

  def jump(x, y)
    # 参照されなくなった亀は、盤面から消えることとする。
    @t = Turtle.new(x, y)
  end
end

j = Jumper.new(<0-3>, 0)
j.walk
j.walk
j.jump(<4-7>, <0-3>)
j.walk`,
  },
  rubyPrivate1: {
    title: 'privateを使おう(1)',
    program: `class CornerTurtle
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def draw(length)
    line(length)
    @t.右を向く
    line(length + 1)
  end

  private

  def line(length)
    length.times do
      @t.前に進む
    end
  end
end

c = CornerTurtle.new(<0-3>, <0-3>)
c.draw(<2-4>)`,
  },
  rubyPrivate2: {
    title: 'privateを使おう(2)',
    program: `class CommandTurtle
  def initialize(x, y)
    @t = Turtle.new(x, y)
    @commands = "F"
  end

  def commands=(text)
    @commands = text
  end

  def run
    @commands.each_char do |c|
      step(c)
    end
  end

  private

  def step(c)
    case c
    when "F" then @t.前に進む
    when "B" then @t.後に戻る
    when "R" then @t.右を向く
    when "L" then @t.左を向く
    end
  end
end

k = CommandTurtle.new(<0-4>, <0-4>)
k.run
k.commands = "FRFFLB"
k.run`,
  },
  rubyChallengeII3RejectRequest: {
    title: '範囲外の設定を受け付けない',
    program: `class Vault
  def initialize(x, y)
    @t = Turtle.new(x, y)
    @amount = 1
  end

  def amount=(value)
    if value >= 0 && value <= 2
      @amount = value
    end
  end

  def use
    if @amount == 2
      @t.前に進む
    end
    @t.右を向く
  end
end

v = Vault.new(<1-5>, <1-5>)
v.amount = 2
v.use
v.amount = <3-7>
v.use
v.amount = 0
v.use
v.use`,
    generation: generation.modifiers,
  },
  rubyChallengeII3SpendRequest: {
    title: 'まとめて使える残り回数',
    program: `class Vault
  def initialize(x, y, left)
    @t = Turtle.new(x, y)
    @left = left
  end

  def spend(requested)
    if requested <= @left
      @left -= requested
      @t.前に進む
    end
    @t.右を向く
  end
end

v = Vault.new(<1-5>, <1-5>, 3)
v.spend(2)
v.spend(2)
v.spend(1)
v.spend(1)`,
    generation: generation.modifiers,
  },
  rubyChallengeII3ToggleMode: {
    title: 'メソッドで向きのモードを切り替える',
    program: `class Vault
  def initialize(x, y)
    @t = Turtle.new(x, y)
    @right = true
  end

  def toggle
    @right = !@right
  end

  def move
    if @right
      @t.右を向く
    else
      @t.左を向く
    end
    @t.前に進む
  end
end

v = Vault.new(<1-4>, <1-5>)
v.move
v.toggle
v.move
v.move
v.toggle
v.move`,
    generation: generation.modifiers,
  },
  rubyChallengeII3ResetCounter: {
    title: '位置を戻さず回数だけ戻す',
    program: `class Pulse
  def initialize(x, y)
    @t = Turtle.new(x, y)
    @count = 0
  end

  def reset
    @count = 0
  end

  def pulse
    @count += 1
    if @count == 1
      @t.右を向く
    end
    @t.前に進む
  end
end

pl = Pulse.new(<0-3>, <1-6>)
pl.pulse
pl.pulse
pl.reset
pl.pulse`,
    generation: generation.modifiers,
  },
  rubyChallengeII3SavedReader: {
    title: '読み出した値と今の値',
    program: `class Counter
  attr_reader :count

  def initialize(x, y)
    @t = Turtle.new(x, y)
    @count = 1
  end

  def increase
    @count += 1
    @t.前に進む
  end

  def choose(saved)
    if saved < @count
      @t.右を向く
    else
      @t.左を向く
    end
    @t.前に進む
  end
end

c = Counter.new(<2-5>, <0-3>)
saved = c.count
c.increase
c.choose(saved)
current = c.count
c.choose(current)
c.increase
c.choose(saved)`,
    generation: generation.modifiers,
  },
  rubyChallengeII3ThresholdPulse: {
    title: '二回の要求で一度だけ進む',
    program: `class Pending
  def initialize(x, y)
    @t = Turtle.new(x, y)
    @pending = 0
  end

  def request
    @pending += 1
    if @pending == 2
      @t.前に進む
      @t.右を向く
      @pending = 0
    end
  end
end

q = Pending.new(<1-5>, <1-5>)
q.request
q.request
q.request
q.request
q.request`,
    generation: generation.modifiers,
  },
  rubyChallengeII3ReturnOldValue: {
    title: '古い値を返してから更新する',
    program: `class Ticket
  def initialize(x, y)
    @t = Turtle.new(x, y)
    @number = 1
  end

  def take
    old = @number
    @number += 1
    old
  end

  def mark(value)
    if value == @number
      @t.左を向く
    else
      @t.右を向く
    end
    @t.前に進む
  end
end

k = Ticket.new(<1-5>, <1-6>)
first = k.take
k.mark(first)
second = k.take
k.mark(second)
k.mark(second + 1)`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
