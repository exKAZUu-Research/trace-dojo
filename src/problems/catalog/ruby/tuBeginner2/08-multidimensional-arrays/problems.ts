import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rubyNestedArray1: {
    title: '二次元配列(1)',
    program: `commands = [['F', <2-4>], ['R', 1], ['F', <1-3>], ['L', 2], ['F', 2]]
t = Turtle.new(<1-4>, <0-4>)
commands.each do |name, count|
  count.times do |j|
    case name
    when 'F' then t.前に進む
    when 'R' then t.右を向く
    when 'L' then t.左を向く
    end
  end
end`,
  },
  rubyNestedArray2: {
    title: '二次元配列(2)',
    program: `points = [[<0-3>, 1], [4, <2-6>], [6, 0]]
turtles = []
points.length.times do |i|
  turtles << Turtle.new(points[i][0], points[i][1])
end
turtles[0].前に進む
turtles[1].右を向く
turtles[1].前に進む
turtles[2].左を向く
turtles[2].前に進む`,
  },
  rubyNestedArray3: {
    title: '二次元配列(3)',
    program: `grid = [
  [1, 0, <0-2>],
  [<0-2>, 1],
]
t = Turtle.new(<1-4>, <1-6>)
grid.each do |row|
  row.each do |cell|
    if cell == 1
      t.前に進む
    else
      t.右を向く
    end
  end
end`,
  },
  rubyNestedArray4: {
    title: '二次元配列(4)',
    program: `rows = [[<2-4>], [1, <1-3>], [1, 1]]
t = Turtle.new(<0-4>, <0-4>)
rows.each do |row|
  row.each do |steps|
    steps.times { t.前に進む }
  end
  t.右を向く
end`,
  },
  rubyTripleNestedArray1: {
    title: '三次元配列(1)',
    program: `data = [
  [[<0-3>, 0], ['F', 'R', 'F']],
  [[5, <2-6>], ['L', 'F', 'F']],
]
turtles = []
data.length.times do |i|
  turtles << Turtle.new(data[i][0][0], data[i][0][1])
  data[i][1].each do |move|
    case move
    when 'F' then turtles[i].前に進む
    when 'R' then turtles[i].右を向く
    when 'L' then turtles[i].左を向く
    end
  end
end`,
  },
  rubyTripleNestedArray2: {
    title: '三次元配列(2)',
    program: `layers = [
  [[1, 0], [<0-2>]],
  [[1], [0, 1, <1-3>]],
]
total = 0
layers.each do |layer|
  layer.each do |row|
    row.each do |value|
      total += value
    end
  end
end
t = Turtle.new(total, <1-7>)
t.左を向く
t.前に進む
t.右を向く
t.後に戻る`,
  },
  rubyTripleNestedArray3: {
    title: '三次元配列(3)',
    program: `cube = [
  [[1, 2], [3, <1-3>]],
  [[<2-5>, 0], [1, 1]],
]
cube[1][0][1] = cube[0][1][0] + cube[1][1][1]
t = Turtle.new(cube[1][0][0], cube[1][0][1])
t.右を向く
cube[0][1][1].times { t.前に進む }
t.左を向く
t.後に戻る`,
  },
  rubyChallengeII8RowSum: {
    title: '選んだ行の合計',
    program: `grid = [[1, 2], [<0-3>, 2], [3, <1-4>]]
row = 1
t = Turtle.new(grid[row].sum, grid[2][1])
t.後に戻る
t.左を向く
t.前に進む
t.右を向く`,
    generation: generation.exceptions,
  },
  rubyChallengeII8ColumnSum: {
    title: '列をたどる合計',
    program: `grid = [[2, <0-3>], [1, 1], [0, <1-3>]]
total = 0
grid.each do |row|
  total += row[1]
end
t = Turtle.new(total, <0-4>)
t.前に進む
t.左を向く
t.前に進む
t.前に進む`,
    generation: generation.exceptions,
  },
  rubyChallengeII8DiagonalCompare: {
    title: '対角の値を比べる',
    program: `grid = [[<4-6>, 2], [1, <1-4>]]
t = Turtle.new(grid[1][1], grid[0][1])
if grid[0][0] < grid[1][1]
  t.左を向く
else
  t.右を向く
end
t.前に進む
t.前に進む
t.左を向く
t.後に戻る`,
    generation: generation.exceptions,
  },
  rubyChallengeII8RowNumbers: {
    title: '行の番号と要素を一緒に使う',
    program: `grid = [[2, 0], [1, <1-3>], [0, 1]]
total = 0
grid.each_with_index do |row, i|
  total += row[1] * i
end
t = Turtle.new(total, <0-4>)
t.前に進む
t.右を向く
t.後に戻る
t.左を向く
t.前に進む`,
    generation: generation.exceptions,
  },
  rubyChallengeII8AliasedRow: {
    title: '行を指す別名',
    program: `grid = [[1, 4], [<1-4>, 5]]
row = grid[1]
row[1] = row[0] + 1
t = Turtle.new(grid[0][1], grid[1][1])
t.前に進む
t.左を向く
t.前に進む
t.前に進む`,
    generation: generation.exceptions,
  },
  rubyChallengeII8CrossLayerSum: {
    title: '層をまたいで足す',
    program: `cube = [[[<1-4>, 2]], [[1, <0-3>]]]
x = cube[0][0][0] + cube[1][0][0]
y = cube[0][0][1] + cube[1][0][1]
t = Turtle.new(x, y)
t.後に戻る
t.右を向く
t.後に戻る
t.左を向く
t.後に戻る`,
    generation: generation.exceptions,
  },
  rubyChallengeII8SwapRows: {
    title: '層の中の行を入れ替える',
    program: `cube = [[[1, 1]], [[<0-3>, 5], [4, <0-3>]]]
cube[1][0], cube[1][1] = cube[1][1], cube[1][0]
t = Turtle.new(cube[1][0][0], cube[1][1][0])
t.右を向く
t.後に戻る
t.左を向く
t.前に進む
t.前に進む`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
