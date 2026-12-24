import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashFunctionName1: {
    title: '関数の名前をそろえよう(1)',
    program: `line_draw() {
  前に進む "$1"
  前に進む "$1"
}

corner_draw() {
  前に進む "$1"
  右を向く "$1"
  前に進む "$1"
}

turtle_new t <0-6> <0-2>
line_draw "$t"
corner_draw "$t"
左を向く "$t"
line_draw "$t"`,
  },
  bashFunctionName2: {
    title: '関数の名前をそろえよう(2)',
    program: `stairs_step() {
  右を向く "$1"
  前に進む "$1"
  左を向く "$1"
  前に進む "$1"
}

stairs_draw() {
  local i
  for (( i = 0; i < $2; i++ )); do
    stairs_step "$1"
  done
}

turtle_new t <0-2> <0-2>
stairs_draw "$t" <3-5>
前に進む "$t"
右を向く "$t"
前に進む "$t"`,
  },
  bashArgumentCount1: {
    title: '引数の数を変えよう(1)',
    program: `draw_line() {
  local i steps=\${2:-2}
  for (( i = 0; i < steps; i++ )); do
    前に進む "$1"
  done
}

turtle_new t <0-5> <0-4>
draw_line "$t" 3
右を向く "$t"
draw_line "$t"`,
  },
  bashArgumentCount2: {
    title: '引数の数を変えよう(2)',
    program: `go() {
  local i
  for (( i = 0; i < $2; i++ )); do
    前に進む "$1"
  done
  if (( $# == 3 )); then
    右を向く "$1"
    for (( i = 0; i < $3; i++ )); do
      前に進む "$1"
    done
    左を向く "$1"
  fi
}

turtle_new t <0-2> 0
go "$t" 2
go "$t" 1 3
go "$t" 2
go "$t" 1 2`,
  },
  bashArgumentCount3: {
    title: '引数の数を変えよう(3)',
    program: `max() {
  local n result=0
  for n in "$@"; do
    if (( n > result )); then
      result=$n
    fi
  done
  echo "$result"
}

turtle_new t <0-4> 0
steps=$(max 2 <3-6>)
for (( i = 0; i < steps; i++ )); do
  前に進む "$t"
done
右を向く "$t"
steps=$(max 1 2 1)
for (( i = 0; i < steps; i++ )); do
  前に進む "$t"
done`,
  },
  bashPassArguments1: {
    title: '引数を渡し直そう(1)',
    program: `draw_line() {
  local i
  for (( i = 0; i < $2; i++ )); do
    前に進む "$1"
  done
}

draw_double() {
  draw_line "$1" "$(( $2 * 2 ))"
}

turtle_new t1 <0-3> 0
turtle_new t2 <3-5> 1
draw_line "$t1" 3
draw_double "$t2" 2
右を向く "$t1"
draw_double "$t1" 2
右を向く "$t2"
draw_double "$t2" 1`,
  },
  bashPassArguments2: {
    title: '引数を渡し直そう(2)',
    program: `draw_line() {
  local i steps=\${2:-1}
  for (( i = 0; i < steps; i++ )); do
    前に進む "$1"
  done
}

draw_corner() {
  draw_line "$@"
  右を向く "$1"
  draw_line "$@"
}

turtle_new t <0-4> <1-5>
draw_corner "$t"
draw_corner "$t" 2`,
  },
  bashChallengeII6StoredDefault: {
    title: '引数がなければ保存した値を使う',
    program: `act() {
  local value=\${1:-\${dial[amount]}}
  if (( value > 0 )); then
    前に進む "\${dial[t]}"
  fi
  右を向く "\${dial[t]}"
}

declare -A dial
turtle_new 'dial[t]' <0-6> <1-6>
dial[amount]=1
act
dial[amount]=0
act
act 2`,
    generation: generation.modifiers,
  },
  bashChallengeII6OneAndTwoFields: {
    title: '引数の数で変わる値が違う',
    program: `change() {
  dial[left]=$1
  if (( $# == 2 )); then
    dial[right]=$2
  fi
}

move() {
  if (( dial[left] > dial[right] )); then
    右を向く "\${dial[t]}"
  else
    左を向く "\${dial[t]}"
  fi
  前に進む "\${dial[t]}"
}

declare -A dial
turtle_new 'dial[t]' <0-5> <0-6>
change 2 1
move
change 0
move
change 3
move
左を向く "\${dial[t]}"`,
    generation: generation.modifiers,
  },
  bashChallengeII6ObjectOrDefault: {
    title: '渡した亀と保存した亀',
    program: `draw() {
  local target=\${1:-$SAVED}
  右を向く "$target"
  前に進む "$target"
}

turtle_new a <0-3> <2-4>
turtle_new b <3-6> 1
SAVED=$a
draw
draw "$b"
後に戻る "$a"
draw`,
    generation: generation.modifiers,
  },
  bashChallengeII6TextAndCount: {
    title: '言葉と数を受け取る関数',
    program: `order() {
  case $1 in
    turn)
      右を向く "\${dial[t]}"
      ;;
    *)
      dial[count]=$1
      ;;
  esac
}

move() {
  if (( dial[count] == 1 )); then
    前に進む "\${dial[t]}"
  fi
  左を向く "\${dial[t]}"
}

declare -A dial
turtle_new 'dial[t]' <1-7> <0-5>
order 1
move
order turn
move
order 0
move
order turn`,
    generation: generation.modifiers,
  },
  bashChallengeII6ArrayOrScalar: {
    title: '渡した数を合計する関数',
    program: `sum() {
  local n total=0
  for n in "$@"; do
    (( total += n ))
  done
  echo "$total"
}

x=$(sum <1-6>)
y=$(sum 1 2)
turtle_new t "$x" "$y"
前に進む "$t"`,
    generation: generation.modifiers,
  },
  bashChallengeII6DelegatedOverride: {
    title: '足りない引数を補って渡す',
    program: `act_with() {
  if (( $2 > 0 )); then
    左を向く "$1"
  fi
  前に進む "$1"
  右を向く "$1"
}

act() {
  act_with "$1" 1
  右を向く "$1"
}

turtle_new t <2-6> <1-6>
act "$t"
act_with "$t" 0
act "$t"`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
