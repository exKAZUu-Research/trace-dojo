import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashTable1: {
    title: '二次元の表を使おう(1)',
    program: `turtle_new t <0-5> <0-2>
declare -A grid
grid[0,0]=0
grid[0,1]=4
grid[1,0]=1
grid[1,1]=1
grid[2,0]=0
grid[2,1]=2
grid[3,0]=1
grid[3,1]=1
for (( r = 0; r < 4; r++ )); do
  for (( j = 0; j < grid[$r,1]; j++ )); do
    case \${grid[$r,0]} in
      0)
        前に進む "$t"
        ;;
      1)
        右を向く "$t"
        ;;
    esac
  done
done`,
  },
  bashTable2: {
    title: '二次元の表を使おう(2)',
    program: `declare -A grid=([0,0]=1 [0,1]=0 [1,0]=0 [1,1]=1)
turtle_new t <1-7> <1-6>
for (( r = 0; r < 2; r++ )); do
  for (( c = 0; c < 2; c++ )); do
    if (( grid[$r,$c] == 1 )); then
      前に進む "$t"
    else
      左を向く "$t"
    fi
  done
  前に進む "$t"
done`,
  },
  bashTable3: {
    title: '二次元の表を使おう(3)',
    program: `declare -A grid
for (( r = 0; r < 2; r++ )); do
  for (( c = 0; c < 2; c++ )); do
    grid[$r,$c]=$(( r * 2 + c ))
  done
done
(( grid[1,0] += <0-4> ))
turtle_new t "\${grid[1,0]}" "\${grid[1,1]}"
前に進む "$t"`,
  },
  bashTable4: {
    title: '二次元の表を使おう(4)',
    program: `declare -A grid=(
  [0,0]=0 [0,1]=0 [0,2]=0 [0,3]=0
  [1,0]=0 [1,1]=0 [1,2]=1 [1,3]=0
  [2,0]=1 [2,1]=1 [2,2]=0 [2,3]=1
)
turtle_new 'turtles[0]' <0-2> 0
turtle_new 'turtles[1]' <2-4> 1
turtle_new 'turtles[2]' <5-7> 5
for (( r = 0; r < 3; r++ )); do
  for (( c = 0; c < 4; c++ )); do
    case \${grid[$r,$c]} in
      0)
        前に進む "\${turtles[r]}"
        ;;
      1)
        右を向く "\${turtles[r]}"
        ;;
    esac
  done
done`,
  },
  bashCube1: {
    title: '三次元の表を使おう(1)',
    program: `declare -A cube=(
  [0,0,0]=1 [0,0,1]=0
  [0,1,0]=1 [0,1,1]=0
  [1,0,0]=0 [1,0,1]=1
  [1,1,0]=0 [1,1,1]=<0-4>
)
total=0
for (( z = 0; z < 2; z++ )); do
  for (( r = 0; r < 2; r++ )); do
    for (( c = 0; c < 2; c++ )); do
      (( total += cube[$z,$r,$c] ))
    done
  done
done
turtle_new t "$total" <0-6>
前に進む "$t"`,
  },
  bashCube2: {
    title: '三次元の表を使おう(2)',
    program: `declare -A cube=(
  [0,0,0]=0 [0,0,1]=3
  [0,1,0]=1 [0,1,1]=1
  [0,2,0]=0 [0,2,1]=2
  [1,0,0]=1 [1,0,1]=2
  [1,1,0]=0 [1,1,1]=3
  [1,2,0]=1 [1,2,1]=1
)
turtle_new 'turtles[0]' <0-2> 0
turtle_new 'turtles[1]' <4-7> 5
for (( z = 0; z < 2; z++ )); do
  for (( r = 0; r < 3; r++ )); do
    for (( k = 0; k < cube[$z,$r,1]; k++ )); do
      if (( cube[$z,$r,0] == 0 )); then
        前に進む "\${turtles[z]}"
      else
        右を向く "\${turtles[z]}"
      fi
    done
  done
done`,
  },
  bashChallengeII8SelectedRowSum: {
    title: '選んだ行の合計',
    program: `declare -A grid=([0,0]=1 [0,1]=2 [1,0]=<0-3> [1,1]=2)
sum=0
for (( c = 0; c < 2; c++ )); do
  (( sum += grid[1,$c] ))
done
turtle_new t "$sum" <1-6>
後に戻る "$t"
左を向く "$t"
前に進む "$t"`,
    generation: generation.exceptions,
  },
  bashChallengeII8ColumnSum: {
    title: '列をたどる合計',
    program: `declare -A grid=([0,0]=1 [0,1]=2 [1,0]=3 [1,1]=<0-3>)
sum=0
for (( r = 0; r < 2; r++ )); do
  (( sum += grid[$r,1] ))
done
turtle_new t "$sum" <0-5>
前に進む "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.exceptions,
  },
  bashChallengeII8DiagonalComparison: {
    title: '対角の値を比べる',
    program: `declare -A grid=([0,0]=1 [0,1]=<1-4> [1,0]=3 [1,1]=4)
x=\${grid[0,1]}
y=\${grid[1,0]}
turtle_new t "$x" "$y"
if (( grid[0,0] < grid[1,1] )); then
  右を向く "$t"
fi
前に進む "$t"
前に進む "$t"
左を向く "$t"
前に進む "$t"`,
    generation: generation.exceptions,
  },
  bashChallengeII8MatrixDependency: {
    title: '書き換えた値を使う',
    program: `declare -A grid=([0,0]=1 [0,1]=<1-5> [1,0]=3 [1,1]=1)
grid[1,0]=$(( grid[0,1] + 1 ))
(( grid[0,0] += grid[1,0] ))
turtle_new t "\${grid[1,0]}" "\${grid[0,0]}"
左を向く "$t"
前に進む "$t"
後に戻る "$t"
右を向く "$t"
後に戻る "$t"`,
    generation: generation.exceptions,
  },
  bashChallengeII8LayerSelection: {
    title: '層を選ぶ',
    program: `declare -A cube=([0,0,0]=1 [0,0,1]=2 [1,0,0]=<2-6> [1,0,1]=1)
layer=0
(( layer++ ))
x=\${cube[$layer,0,0]}
y=\${cube[$layer,0,1]}
turtle_new t "$x" "$y"
前に進む "$t"
右を向く "$t"
前に進む "$t"
左を向く "$t"`,
    generation: generation.exceptions,
  },
  bashChallengeII8CrossLayerSum: {
    title: '層をまたいで足す',
    program: `declare -A cube=([0,0,0]=1 [0,0,1]=3 [1,0,0]=<1-5> [1,0,1]=1)
x=$(( cube[0,0,0] + cube[1,0,0] ))
y=$(( cube[0,0,1] - cube[1,0,1] ))
turtle_new t "$x" "$y"
前に進む "$t"
右を向く "$t"
前に進む "$t"
左を向く "$t"
前に進む "$t"
後に戻る "$t"`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
