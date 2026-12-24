import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashMultiTurtle1: {
    title: '複数の亀を使おう(1)',
    program: `turtle_new t1 <0-3> <0-5>
turtle_new t2 <4-7> 3
前に進む "$t1"
右を向く "$t1"
前に進む "$t2"
左を向く "$t2"`,
  },
  bashMultiTurtle2: {
    title: '複数の亀を使おう(2)',
    program: `turtle_new a <1-6> <0-5>
b=$a
前に進む "$a"
右を向く "$b"
前に進む "$a"
左を向く "$b"`,
  },
  bashMultiTurtle3: {
    title: '複数の亀を使おう(3)',
    program: `turtle_new t1 <0-3> 6
turtle_new t2 <4-7> 0
右を向く "$t1"
右を向く "$t1"
for (( i = 0; i < 4; i++ )); do
  前に進む "$t1"
  前に進む "$t2"
  if (( i % 2 == 0 )); then
    左を向く "$t1"
    左を向く "$t2"
  else
    右を向く "$t1"
    右を向く "$t2"
  fi
done`,
  },
  bashMultiTurtle4: {
    title: '複数の亀を使おう(4)',
    program: `turtle_new t1 0 <1-4>
turtle_new t2 <4-7> 6
turtle_new t3 0 0
turtle_new t4 1 1
while 前に進めるか "$t1"; do
  while 前に進めるか "$t1"; do
    前に進む "$t1"
  done
  右を向く "$t1"
done`,
  },
  bashMultiTurtle5: {
    title: '複数の亀を使おう(5)',
    program: `for (( i = 0; i < 3; i++ )); do
  turtle_new "turtles[$i]" "$(( i * 2 ))" <0-3>
done
for (( i = 0; i < \${#turtles[@]}; i++ )); do
  for (( j = 0; j < i + 2; j++ )); do
    前に進む "\${turtles[i]}"
  done
done`,
  },
  bashRemoveTurtle1: {
    title: '亀を片付けよう(1)',
    program: `turtle_new t1 <0-3> 1
前に進む "$t1"
右を向く "$t1"
turtle_new t2 <4-6> 3
前に進む "$t2"
remove "$t2"
前に進む "$t1"`,
  },
  bashRemoveTurtle2: {
    title: '亀を片付けよう(2)',
    program: `turtle_new t <0-3> <0-5>
前に進む "$t"
turtle_new t <3-6> 0
右を向く "$t"
前に進む "$t"`,
  },
  bashRemoveTurtle3: {
    title: '亀を片付けよう(3)',
    program: `draw_line() {
  local t i
  turtle_new t "$1" "$2"
  for (( i = 0; i < $3; i++ )); do
    前に進む "$t"
  done
  remove "$t"
}

draw_line <0-2> 0 4
draw_line <2-4> 1 5
turtle_new t 5 <1-5>
右を向く "$t"`,
  },
  bashRemoveTurtle4: {
    title: '亀を片付けよう(4)',
    program: `for (( i = 0; i < 4; i++ )); do
  turtle_new "turtles[$i]" "$(( i + 1 ))" <0-4>
done
for (( i = 0; i < 3; i++ )); do
  remove "\${turtles[i]}"
  for (( j = i + 1; j < 4; j++ )); do
    前に進む "\${turtles[j]}"
  done
done`,
  },
  bashRemoveTurtle5: {
    title: '亀を片付けよう(5)',
    program: `turtle_new walker <0-3> 2
turtle_new blocker 4 2
右を向く "$walker"
while 前に進めるか "$walker"; do
  前に進む "$walker"
done
remove "$blocker"
前に進む "$walker"
前に進む "$walker"`,
  },
  bashChallengeII1SwapHandles: {
    title: '名前を交換した後の進路',
    program: `turtle_new left <0-3> 2
turtle_new right <4-7> 3
saved=$left
left=$right
right=$saved
前に進む "$left"
後に戻る "$right"
右を向く "$left"
左を向く "$right"
後に戻る "$left"
後に戻る "$right"`,
    generation: generation.arrays,
  },
  bashChallengeII1ReplaceSlot: {
    title: '入れ替えた要素と残った名前',
    program: `turtle_new old <0-3> 2
turtle_new new <4-7> 2
slots=("$old" "$new")
held=\${slots[0]}
slots[0]=$new
前に進む "$held"
左を向く "\${slots[0]}"
前に進む "\${slots[0]}"
右を向く "$held"
右を向く "$new"
前に進む "\${slots[1]}"`,
    generation: generation.arrays,
  },
  bashChallengeII1DetachAlias: {
    title: '途中で指す亀を変える',
    program: `turtle_new first <0-3> 2
turtle_new second <4-7> 2
active=$first
前に進む "$active"
右を向く "$active"
active=$second
左を向く "$active"
前に進む "$active"
後に戻る "$second"
前に進む "$first"
右を向く "$active"
前に進む "$active"`,
    generation: generation.arrays,
  },
  bashChallengeII1BlockedLane: {
    title: '他の亀がいるマス',
    program: `turtle_new walker 2 <0-2>
turtle_new blocker 2 <3-5>
while 前に進めるか "$walker"; do
  前に進む "$walker"
done
右を向く "$blocker"
前に進む "$blocker"
if 前に進めるか "$walker"; then
  前に進む "$walker"
fi
左を向く "$walker"
前に進む "$walker"`,
    generation: generation.arrays,
  },
  bashChallengeII1RepeatedEntry: {
    title: '同じ亀が二つの要素にある',
    program: `turtle_new shared <0-3> 2
turtle_new separate <3-6> 0
turns=("$shared" "$separate" "$shared")
for t in "\${turns[@]}"; do
  前に進む "$t"
  右を向く "$t"
done
前に進む "$separate"
後に戻る "$shared"`,
    generation: generation.arrays,
  },
  bashChallengeII1KeepOriginal: {
    title: '元の亀を残して新しい亀へ',
    program: `turtle_new current <0-3> 2
original=$current
前に進む "$current"
turtle_new current <3-6> 1
左を向く "$current"
後に戻る "$current"
右を向く "$original"
前に進む "$original"
右を向く "$current"
前に進む "$original"`,
    generation: generation.arrays,
  },
  bashChallengeII1ParameterRebind: {
    title: '関数の中で指す亀を変える',
    program: `switch_turtle() {
  local selected=$1
  右を向く "$selected"
  selected=$2
  左を向く "$selected"
  前に進む "$selected"
}

turtle_new a <0-3> 2
turtle_new b <5-7> 2
switch_turtle "$a" "$b"
前に進む "$a"
後に戻る "$b"
左を向く "$a"
前に進む "$a"`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
