import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashFunction1: {
    title: '関数を使おう(1)',
    program: `go_two() {
  前に進む "$1"
  前に進む "$1"
}

turtle_new t <0-5> <0-5>
go_two "$t"
右を向く "$t"
go_two "$t"`,
  },
  bashFunction2: {
    title: '関数を使おう(2)',
    program: `go() {
  local n=$2 i
  for (( i = 0; i < n; i++ )); do
    前に進む "$1"
  done
}

turtle_new t <0-5> <0-3>
go "$t" <2-5>
右を向く "$t"
go "$t" 2`,
  },
  bashFunction3: {
    title: '関数を使おう(3)',
    program: `turn_back() {
  右を向く "$1"
  右を向く "$1"
}

go_and_return() {
  前に進む "$1"
  前に進む "$1"
  turn_back "$1"
  前に進む "$1"
}

turtle_new t <0-7> <0-5>
go_and_return "$t"
前に進む "$t"`,
  },
  bashFunction4: {
    title: '関数を使おう(4)',
    program: `climb() {
  前に進む "$1"
  右を向く "$1"
  前に進む "$1"
  左を向く "$1"
}

turtle_new t <0-4> <0-4>
for (( i = 0; i < <2-4>; i++ )); do
  climb "$t"
done`,
  },
  bashFunction5: {
    title: '関数を使おう(5)',
    program: `go_right() {
  if (( $2 == 0 )); then
    return
  fi
  右を向く "$1"
  前に進む "$1"
}

turtle_new t <1-6> <1-7>
for (( i = 0; i < 4; i++ )); do
  go_right "$t" "$(( i % 3 ))"
done`,
  },
  bashValue1: {
    title: '値を返そう(1)',
    program: `double() {
  echo $(( $1 * 2 ))
}

turtle_new t <0-7> 0
steps=$(double <1-4>)
for (( i = 0; i < steps; i++ )); do
  前に進む "$t"
done`,
  },
  bashValue2: {
    title: '値を返そう(2)',
    program: `go() {
  local n=$2 i
  for (( i = 0; i < n; i++ )); do
    前に進む "$1"
  done
}

half() {
  echo $(( $1 / 2 ))
}

turtle_new t <0-4> 0
steps=$(half <8-14>)
go "$t" "$steps"
右を向く "$t"
steps=$(half "$steps")
go "$t" "$steps"`,
  },
  bashValue3: {
    title: '値を返そう(3)',
    program: `go() {
  local n=$2 i
  for (( i = 0; i < n; i++ )); do
    前に進む "$1"
  done
}

difference() {
  echo $(( $1 - $2 ))
}

turtle_new t <0-3> 0
go "$t" "$(difference <3-6> 2)"
右を向く "$t"
go "$t" "$(difference 3 2)"`,
  },
  bashValue4: {
    title: '値を返そう(4)',
    program: `is_even() {
  if (( $1 % 2 == 0 )); then
    return 0
  fi
  return 1
}

turtle_new t <0-4> <1-5>
for (( i = 0; i < <3-6>; i++ )); do
  if is_even "$i"; then
    前に進む "$t"
  else
    右を向く "$t"
  fi
done`,
  },
  bashChallengeI7ValueSnapshot: {
    title: '引数を書き換えたとき',
    program: `advance() {
  local n=$2 i
  (( n++ ))
  for (( i = 0; i < n; i++ )); do
    前に進む "$1"
  done
}

turtle_new t <0-5> <0-4>
count=<1-3>
advance "$t" "$count"
右を向く "$t"
for (( j = 0; j < count; j++ )); do
  前に進む "$t"
done`,
    generation: generation.methods,
  },
  bashChallengeI7ArgumentOrder: {
    title: '二つの引数の順番',
    program: `difference() {
  local result=$(( $1 - $2 ))
  echo "$result"
}

x=$(difference <4-7> 2)
y=$(difference 6 "$x")
turtle_new t "$x" "$y"
左を向く "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.methods,
  },
  bashChallengeI7NestedComposition: {
    title: '関数の結果を使う関数',
    program: `reduce() {
  echo $(( $1 - 1 ))
}

travel() {
  local count i
  count=$(reduce "$2")
  for (( i = 0; i < count; i++ )); do
    前に進む "$1"
  done
}

turtle_new t <0-6> <0-3>
travel "$t" <2-5>
右を向く "$t"
前に進む "$t"`,
    generation: generation.methods,
  },
  bashChallengeI7ReturnInLoop: {
    title: '繰り返しの途中で戻る関数',
    program: `walk() {
  local i
  for (( i = 0; i < 4; i++ )); do
    if (( i == $2 )); then
      return
    fi
    前に進む "$1"
  done
  右を向く "$1"
}

turtle_new t <1-7> <3-5>
walk "$t" <1-3>
左を向く "$t"
左を向く "$t"
walk "$t" 4
前に進む "$t"`,
    generation: generation.methods,
  },
  bashChallengeI7LocalShadow: {
    title: '同じ名前の別の変数',
    program: `local_walk() {
  local count=2 i
  for (( i = 0; i < count; i++ )); do
    前に進む "$1"
  done
}

turtle_new t <0-4> <0-5>
count=<1-4>
local_walk "$t"
右を向く "$t"
for (( j = 0; j < count; j++ )); do
  前に進む "$t"
done`,
    generation: generation.methods,
  },
  bashChallengeI7PredicateLoop: {
    title: '判定する関数で続ける繰り返し',
    program: `is_short() {
  if (( $1 < <3-6> )); then
    return 0
  fi
  return 1
}

turtle_new t <0-6> <0-2>
n=1
while is_short "$n"; do
  前に進む "$t"
  (( n++ ))
done
右を向く "$t"
前に進む "$t"`,
    generation: generation.methods,
  },
} satisfies Record<string, Problem>;
