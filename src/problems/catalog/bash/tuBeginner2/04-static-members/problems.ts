import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashCommonFunction1: {
    title: '共通の関数を使おう(1)',
    program: `move_two_steps() {
  前に進む "$1"
  前に進む "$1"
}

turtle_new t1 <0-3> 1
move_two_steps "$t1"
turtle_new t2 <3-6> 3
move_two_steps "$t2"`,
  },
  bashCommonFunction2: {
    title: '共通の関数を使おう(2)',
    program: `move_two_steps() {
  前に進む "$1"
  前に進む "$1"
}

for (( i = 0; i < 3; i++ )); do
  turtle_new "turtles[$i]" "$(( i * 2 ))" <0-4>
done
for t in "\${turtles[@]}"; do
  move_two_steps "$t"
done`,
  },
  bashCommonFunction3: {
    title: '共通の関数を使おう(3)',
    program: `draw_line() {
  local i
  for (( i = 0; i < $2; i++ )); do
    前に進む "$1"
  done
}

draw_square() {
  local i
  for (( i = 0; i < 4; i++ )); do
    draw_line "$1" "$2"
    右を向く "$1"
  done
}

turtle_new t1 <0-2> 0
turtle_new t2 <2-4> 3
draw_square "$t1" 4
draw_square "$t2" 2`,
  },
  bashGlobalVariable1: {
    title: 'グローバル変数を使おう(1)',
    program: `move_two_steps() {
  前に進む "$1"
  (( STEP_COUNT++ ))
  前に進む "$1"
  (( STEP_COUNT++ ))
}

STEP_COUNT=0
turtle_new t1 <0-3> 1
move_two_steps "$t1"
turtle_new t2 <4-7> 0
move_two_steps "$t2"
turtle_new t3 3 "$STEP_COUNT"`,
  },
  bashGlobalVariable2: {
    title: 'グローバル変数を使おう(2)',
    program: `move_forward() {
  local i
  for (( i = 0; i < SPEED; i++ )); do
    前に進む "$1"
  done
}

SPEED=3
turtle_new t1 <0-3> 0
turtle_new t2 <3-7> 1
move_forward "$t1"
SPEED=2
move_forward "$t1"
move_forward "$t2"`,
  },
  bashGlobalVariable3: {
    title: 'グローバル変数を使おう(3)',
    program: `draw_line() {
  local i
  for (( i = 0; i < SPEED; i++ )); do
    前に進む "$1"
  done
  (( SPEED++ ))
}

draw_square() {
  local i j
  for (( i = 0; i < 4; i++ )); do
    for (( j = 0; j < SPEED; j++ )); do
      前に進む "$1"
    done
    右を向く "$1"
  done
}

SPEED=1
turtle_new t1 <0-2> 0
turtle_new t2 <2-5> 1
draw_line "$t1"
draw_square "$t2"
draw_line "$t1"`,
  },
  bashGlobalVariable4: {
    title: 'グローバル変数を使おう(4)',
    program: `move_forward() {
  local i
  for (( i = 0; i < bases[$1] + ADDITIONAL; i++ )); do
    前に進む "\${turtles[$1]}"
  done
}

ADDITIONAL=0
turtle_new 'turtles[0]' <0-3> 0
turtle_new 'turtles[1]' <3-6> 0
bases=(1 1)
move_forward 0
move_forward 1
(( bases[0]++ ))
(( ADDITIONAL++ ))
move_forward 0
move_forward 1`,
  },
  bashGlobalVariable5: {
    title: 'グローバル変数を使おう(5)',
    program: `readonly SIZE=<2-5>

draw_line() {
  local i
  for (( i = 0; i < SIZE; i++ )); do
    前に進む "$1"
  done
}

turtle_new t <0-3> 0
draw_line "$t"
右を向く "$t"
draw_line "$t"
右を向く "$t"
draw_line "$t"`,
  },
  bashChallengeII4ConstructionTotal: {
    title: '作った後で全体の数を読む',
    program: `create() {
  turtle_new "turtles[$TOTAL]" "$1" 2
  (( TOTAL++ ))
}

mark() {
  if (( TOTAL == 2 )); then
    右を向く "$1"
  fi
  前に進む "$1"
}

TOTAL=0
create <0-3>
mark "\${turtles[0]}"
create <3-6>
mark "\${turtles[0]}"
mark "\${turtles[1]}"`,
    generation: generation.modifiers,
  },
  bashChallengeII4CommonBudget: {
    title: '二匹で残りを分ける',
    program: `use() {
  if (( LEFT > 0 )); then
    前に進む "$1"
    (( LEFT-- ))
  fi
  左を向く "$1"
}

LEFT=3
turtle_new a <1-3> 2
turtle_new b <4-7> 1
use "$a"
use "$b"
use "$a"
use "$b"`,
    generation: generation.modifiers,
  },
  bashChallengeII4DefaultSnapshot: {
    title: '作った時点の設定を写す',
    program: `create() {
  turtle_new "turtles[$1]" "$2" 2
  modes[$1]=$DEFAULT_MODE
}

move() {
  if (( modes[$1] == 1 )); then
    右を向く "\${turtles[$1]}"
  else
    左を向く "\${turtles[$1]}"
  fi
  前に進む "\${turtles[$1]}"
}

DEFAULT_MODE=1
create 0 <0-2>
DEFAULT_MODE=2
create 1 <4-7>
move 0
move 1
move 0`,
    generation: generation.modifiers,
  },
  bashChallengeII4ResetShared: {
    title: '全体の回数を戻す',
    program: `reset() {
  COUNT=0
}

act() {
  (( COUNT++ ))
  if (( COUNT == 1 )); then
    左を向く "$1"
  fi
  前に進む "$1"
}

COUNT=0
turtle_new a <1-4> 2
turtle_new b <4-7> 1
act "$a"
act "$b"
reset
act "$b"`,
    generation: generation.modifiers,
  },
  bashChallengeII4PairUtility: {
    title: '二匹の亀を渡す関数',
    program: `cross() {
  右を向く "$1"
  左を向く "$2"
  前に進む "$1"
  前に進む "$2"
}

turtle_new a <0-3> 2
turtle_new b <4-6> 0
cross "$a" "$b"
前に進む "$a"
cross "$b" "$a"`,
    generation: generation.modifiers,
  },
  bashChallengeII4LocalAndGlobal: {
    title: '個別の回数と全体の回数',
    program: `act() {
  (( counts[$1]++ ))
  (( TOTAL++ ))
  if (( counts[$1] == TOTAL )); then
    右を向く "\${turtles[$1]}"
  fi
  前に進む "\${turtles[$1]}"
}

TOTAL=0
counts=(0 0)
turtle_new 'turtles[0]' <0-3> 2
turtle_new 'turtles[1]' <5-7> 1
act 0
act 1
act 0`,
    generation: generation.modifiers,
  },
  bashChallengeII4OffsetReturn: {
    title: '全体の差分を使った計算',
    program: `position() {
  echo $(( $1 + SHIFT ))
}

SHIFT=<0-3>
turtle_new a "$(position 1)" 2
SHIFT=4
turtle_new b "$(position 1)" 1
前に進む "$a"
左を向く "$b"
前に進む "$b"
左を向く "$a"
前に進む "$a"
前に進む "$b"`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
