import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyException1: {
    title: '例外(1)',
    program: `class Walker
  def initialize(x)
    @t = Turtle.new(x, 0)
  end

  def draw_line
    4.times do |i|
      raise '前に進めない' unless @t.前に進めるか
      @t.前に進む
    end
  end

  def turn_left
    @t.左を向く
    @t.前に進む
  end
end

w = Walker.new(<1-7>)
begin
  w.draw_line
  w.draw_line
rescue
  w.turn_left
end`,
  },
  rubyException2: {
    title: '例外(2)',
    program: `def go_east(t, n)
  t.右を向く
  n.times do
    raise '壁がある' unless t.前に進めるか
    t.前に進む
  end
ensure
  t.左を向く
end

t = Turtle.new(<2-5>, <0-4>)
begin
  go_east(t, 2)
  go_east(t, 6)
rescue
  t.前に進む
  t.前に進む
end`,
  },
  rubyException3: {
    title: '例外(3)',
    program: `t = Turtle.new(<1-6>, <1-6>)
begin
  t.後に戻る
  t.左を向く
  7.times do |i|
    raise '進めない' unless t.前に進めるか
    t.前に進む
  end
rescue ZeroDivisionError
  t.右を向く
end
t.後に戻る`,
  },
  rubyException4: {
    title: '例外(4)',
    program: `t = Turtle.new(<0-4>, <0-3>)
tries = 0
begin
  tries += 1
  t.前に進む
  raise 'まだ曲がれない' if tries < 3
  t.右を向く
  t.前に進む
rescue
  t.右を向く
  retry
end`,
  },
  rubyException5: {
    title: '例外(5)',
    program: `def climb(t)
  6.times do |i|
    raise '進めない' unless t.前に進めるか
    t.前に進む
  end
rescue
  t.左を向く
  raise
end

t = Turtle.new(<1-7>, <1-4>)
begin
  climb(t)
  t.右を向く
rescue
  t.前に進む
  t.左を向く
end`,
  },
  rubyCustomException1: {
    title: '独自に定義した例外(1)',
    program: `class OutOfBoardError < StandardError
end

class Walker
  def initialize(x, y)
    @t = Turtle.new(x, y)
  end

  def draw_line(n)
    n.times do |i|
      raise OutOfBoardError unless @t.前に進めるか
      @t.前に進む
    end
  end

  def turn
    @t.左を向く
    @t.前に進む
  end
end

w = Walker.new(<2-7>, <0-3>)
begin
  w.draw_line(<3-5>)
  w.draw_line(7)
rescue OutOfBoardError
  w.turn
end`,
  },
  rubyCustomException2: {
    title: '独自に定義した例外(2)',
    program: `class OutOfBoardError < StandardError
end

class PaintedError < StandardError
end

def draw_square(t)
  4.times do
    raise OutOfBoardError unless t.前に進めるか
    raise PaintedError if t.前のマスが塗られているか
    t.前に進む
    t.左を向く
  end
end

t = Turtle.new(<2-7>, <0-6>)
begin
  draw_square(t)
rescue OutOfBoardError
  t.左を向く
  t.前に進む
rescue PaintedError
  t.後に戻る
  t.右を向く
end`,
  },
  rubyCustomException3: {
    title: '独自に定義した例外(3)',
    program: `class SkipError < StandardError
end

def check(n)
  raise SkipError if n % 3 == 0
end

t = Turtle.new(<0-5>, <0-5>)
1.upto(<12-15>) do |i|
  begin
    check(i)
    t.前に進む
  rescue SkipError
    t.右を向く
  end
end`,
  },
  rubyCustomException4: {
    title: '独自に定義した例外(4)',
    program: `class TurtleError < StandardError
end

class WallError < TurtleError
end

def run(t, n)
  n.times do
    raise WallError unless t.前に進めるか
    t.前に進む
  end
end

t = Turtle.new(<0-5>, <1-7>)
t.右を向く
begin
  run(t, 2)
  run(t, 9)
rescue TurtleError
  t.左を向く
  t.後に戻る
end`,
  },
  rubyChallengeII7CheckArgument: {
    title: '引数を確かめて投げる例外',
    program: `def retreat(t, count)
  raise ArgumentError if count <= 0
  count.times { t.後に戻る }
end

t = Turtle.new(<1-4>, <3-7>)
begin
  retreat(t, <2-4>)
  retreat(t, 0)
rescue ArgumentError
  t.左を向く
  t.前に進む
end`,
    generation: generation.exceptions,
  },
  rubyChallengeII7UpdatedStock: {
    title: '更新した値で決まる例外',
    program: `def check(stock)
  raise '在庫がない' if stock < 3
end

t = Turtle.new(<2-5>, <3-7>)
stock = 3
begin
  t.後に戻る
  check(stock)
  t.右を向く
  stock -= 1
  t.前に進む
  check(stock)
rescue RuntimeError
  t.左を向く
  t.前に進む
end
t.右を向く
t.前に進む`,
    generation: generation.exceptions,
  },
  rubyChallengeII7MethodRescue: {
    title: 'メソッドの中で片付ける例外',
    program: `def visit(t, value)
  t.前に進む
  raise '止まれ' if value == 1
  t.左を向く
rescue RuntimeError
  t.右を向く
  t.後に戻る
end

t = Turtle.new(<3-7>, <0-5>)
visit(t, 0)
t.前に進む
visit(t, 1)
t.左を向く
t.前に進む`,
    generation: generation.exceptions,
  },
  rubyChallengeII7EnsureOnReturn: {
    title: 'returnの後にも動くensure',
    program: `def patrol(t, n)
  n.times do |i|
    return if i == 2
    t.前に進む
  end
ensure
  t.右を向く
end

t = Turtle.new(<0-6>, <0-5>)
patrol(t, 5)
patrol(t, 1)
t.前に進む`,
    generation: generation.exceptions,
  },
  rubyChallengeII7GiveUpRetry: {
    title: '回数を決めてやり直す処理',
    program: `t = Turtle.new(<1-7>, <0-4>)
tries = 0
begin
  tries += 1
  t.前に進む
  raise '通れない'
rescue RuntimeError
  retry if tries < <2-4>
  t.左を向く
  t.前に進む
end`,
    generation: generation.exceptions,
  },
  rubyChallengeII7OutOfStock: {
    title: '残りがなくなった例外',
    program: `class NoStockError < StandardError
end

def take(stock)
  raise NoStockError if stock < 1
  stock - 1
end

t = Turtle.new(<1-7>, <0-4>)
stock = <2-4>
begin
  5.times do
    stock = take(stock)
    t.前に進む
  end
rescue NoStockError
  t.左を向く
  t.前に進む
end`,
    generation: generation.exceptions,
  },
  rubyChallengeII7TranslatedError: {
    title: '例外を別の種類に変える',
    program: `class RouteError < StandardError
end

def convert(t, n)
  t.前に進む
  raise ArgumentError if n == 1
  t.右を向く
rescue ArgumentError
  t.左を向く
  raise RouteError
end

t = Turtle.new(<0-5>, <0-5>)
convert(t, 0)
begin
  convert(t, 1)
rescue RouteError
  t.前に進む
  t.右を向く
end
t.前に進む`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
