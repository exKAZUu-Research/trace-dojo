import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashCombine1: {
    title: '関数を組み合わせよう(1)',
    program: `draw_line() {
  前に進む "$1"
  前に進む "$1"
}

draw_curve() {
  draw_line "$1"
  右を向く "$1"
  draw_line "$1"
}

turtle_new t <0-5> <0-5>
draw_curve "$t"`,
  },
  bashCombine2: {
    title: '関数を組み合わせよう(2)',
    program: `draw_line() {
  前に進む "$1"
  前に進む "$1"
}

draw_curve() {
  draw_line "$1"
  右を向く "$1"
  draw_line "$1"
}

draw_square() {
  draw_curve "$1"
  右を向く "$1"
  draw_curve "$1"
}

turtle_new t <0-5> <0-5>
draw_square "$t"`,
  },
  bashCombine3: {
    title: '関数を組み合わせよう(3)',
    program: `init_robot() {
  turtle_new 'robot[t]' "$1" "$2"
  robot[size]=2
}

init_corner() {
  init_robot "$(( $1 + 1 ))" "$(( $1 + 2 ))"
  右を向く "\${robot[t]}"
}

draw_line() {
  local i
  for (( i = 0; i < robot[size]; i++ )); do
    前に進む "\${robot[t]}"
  done
}

declare -A robot
init_corner <0-4>
draw_line
左を向く "\${robot[t]}"`,
  },
  bashExtend1: {
    title: '共通の動きに付け足そう(1)',
    program: `draw_line() {
  local i
  for (( i = 0; i < $2; i++ )); do
    前に進む "$1"
  done
}

draw_hook() {
  draw_line "$1" 3
  左を向く "$1"
  draw_line "$1" 2
  後に戻る "$1"
}

turtle_new t <2-7> <0-4>
draw_hook "$t"`,
  },
  bashExtend2: {
    title: '共通の動きに付け足そう(2)',
    program: `normal_length() {
  echo 2
}

fast_length() {
  echo $(( $(normal_length) + 1 ))
}

turtle_new t <0-7> <0-3>
steps=$(fast_length)
for (( i = 0; i < steps; i++ )); do
  前に進む "$t"
done`,
  },
  bashKind1: {
    title: '種類で動きを分けよう(1)',
    program: `draw_line() {
  local i
  for (( i = 0; i < $2; i++ )); do
    前に進む "$1"
  done
}

turtle_new 'turtles[0]' <0-3> 0
turtle_new 'turtles[1]' <3-6> 1
kinds=(normal fast)
for (( n = 0; n < 2; n++ )); do
  case \${kinds[n]} in
    fast)
      draw_line "\${turtles[n]}" 3
      ;;
    *)
      draw_line "\${turtles[n]}" 2
      ;;
  esac
done`,
  },
  bashKind2: {
    title: '種類で動きを分けよう(2)',
    program: `draw_line() {
  local i
  for (( i = 0; i < 2; i++ )); do
    前に進む "$1"
  done
}

draw_curve() {
  draw_line "$1"
  右を向く "$1"
  draw_line "$1"
}

draw() {
  case $2 in
    curve)
      draw_curve "$1"
      ;;
    line)
      draw_line "$1"
      ;;
  esac
}

turtle_new t1 <0-2> 0
turtle_new t2 <4-7> 1
draw "$t1" curve
draw "$t2" line
左を向く "$t2"
draw "$t2" line`,
  },
  bashKind3: {
    title: '種類で動きを分けよう(3)',
    program: `draw() {
  local i steps=2
  if [[ $2 == fast ]]; then
    steps=3
  fi
  for (( i = 0; i < steps; i++ )); do
    前に進む "$1"
  done
}

turtle_new 'turtles[0]' <3-5> 0
turtle_new 'turtles[1]' 0 1
turtle_new 'turtles[2]' 4 4
kinds=(normal fast normal)
for (( n = 0; n < 3; n++ )); do
  draw "\${turtles[n]}" "\${kinds[n]}"
  右を向く "\${turtles[n]}"
  draw "\${turtles[n]}" "\${kinds[n]}"
done`,
  },
  bashChallengeII5ReverseOrder: {
    title: '動く順番が違う種類',
    program: `act() {
  if [[ $2 == reverse ]]; then
    前に進む "$1"
    右を向く "$1"
  else
    右を向く "$1"
    前に進む "$1"
  fi
}

turtle_new a <0-3> 3
turtle_new b <4-6> 2
act "$a" normal
act "$b" reverse
act "$a" normal
act "$b" reverse`,
    generation: generation.modifiers,
  },
  bashChallengeII5SuperSuffix: {
    title: '共通の動きに続きを足す',
    program: `corner() {
  前に進む "$1"
  右を向く "$1"
  前に進む "$1"
}

corner_and_return() {
  corner "$1"
  後に戻る "$1"
}

turtle_new t <0-5> <0-4>
corner_and_return "$t"
左を向く "$t"
corner_and_return "$t"
前に進む "$t"`,
    generation: generation.modifiers,
  },
  bashChallengeII5TemplateDispatch: {
    title: '決まった手順の一部を種類で変える',
    program: `unit() {
  if [[ $2 == turning ]]; then
    右を向く "$1"
  fi
  前に進む "$1"
}

pair() {
  unit "$1" "$2"
  unit "$1" "$2"
}

turtle_new a <0-3> 1
turtle_new b <4-6> 3
pair "$a" straight
pair "$b" turning
pair "$a" turning`,
    generation: generation.modifiers,
  },
  bashChallengeII5ArrayDispatch: {
    title: '並べた種類を順に使う',
    program: `corner() {
  右を向く "$1"
  前に進む "$1"
  左を向く "$1"
}

retreat() {
  後に戻る "$1"
  左を向く "$1"
}

turtle_new t <1-5> <2-6>
for kind in retreat corner retreat; do
  case $kind in
    corner)
      corner "$t"
      ;;
    retreat)
      retreat "$t"
      ;;
  esac
done`,
    generation: generation.modifiers,
  },
  bashChallengeII5MixedHelpers: {
    title: '共通の部分と種類ごとの部分',
    program: `first_half() {
  前に進む "$1"
  右を向く "$1"
}

second_half() {
  if [[ $2 == changed ]]; then
    左を向く "$1"
  fi
  前に進む "$1"
}

draw() {
  first_half "$1"
  second_half "$1" "$2"
}

turtle_new a <0-3> 1
turtle_new b <4-6> 1
draw "$a" normal
draw "$b" changed`,
    generation: generation.modifiers,
  },
  bashChallengeII5SuperChain: {
    title: '三段階の呼び出し',
    program: `base() {
  前に進む "$1"
  右を向く "$1"
}

middle() {
  base "$1"
  前に進む "$1"
}

last() {
  middle "$1"
  左を向く "$1"
}

turtle_new t <0-4> <0-4>
last "$t"
左を向く "$t"
後に戻る "$t"
last "$t"`,
    generation: generation.modifiers,
  },
  bashChallengeII5StateOverride: {
    title: '回数によって共通の動きを選ぶ',
    program: `act() {
  前に進む "$1"
}

alternate() {
  (( COUNT++ ))
  if (( COUNT % 2 == 1 )); then
    act "$1"
  else
    右を向く "$1"
    act "$1"
  fi
}

COUNT=0
turtle_new t <0-5> <0-6>
alternate "$t"
alternate "$t"
alternate "$t"
alternate "$t"`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
