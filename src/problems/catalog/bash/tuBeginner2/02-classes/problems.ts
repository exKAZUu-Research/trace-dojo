import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashRecord1: {
    title: '連想配列でまとめよう(1)',
    program: `move_forward() {
  local i
  for (( i = 0; i < robot[speed]; i++ )); do
    前に進む "\${robot[t]}"
  done
}

declare -A robot
turtle_new 'robot[t]' <0-7> <0-4>
robot[speed]=2
move_forward
robot[speed]=1
move_forward`,
  },
  bashRecord2: {
    title: '連想配列でまとめよう(2)',
    program: `move_forward() {
  local i
  for (( i = 0; i < robot[speed]; i++ )); do
    前に進む "\${robot[t]}"
  done
  (( robot[speed]++ ))
}

declare -A robot
turtle_new 'robot[t]' <0-5> <0-3>
robot[speed]=1
move_forward
右を向く "\${robot[t]}"
move_forward
左を向く "\${robot[t]}"
move_forward`,
  },
  bashRecord3: {
    title: '連想配列でまとめよう(3)',
    program: `draw_square() {
  local i
  for (( i = 0; i < robot[size] * 4; i++ )); do
    if (( i % robot[size] == robot[size] - 1 )); then
      右を向く "\${robot[t]}"
    else
      前に進む "\${robot[t]}"
    fi
  done
}

declare -A robot
turtle_new 'robot[t]' <0-4> <0-4>
robot[size]=2
draw_square
robot[size]=3
draw_square`,
  },
  bashRecord4: {
    title: '連想配列でまとめよう(4)',
    program: `move_forward() {
  local i
  for (( i = 0; i < robot[speed]; i++ )); do
    前に進む "\${robot[fast]}"
    前に進む "\${robot[fast]}"
    前に進む "\${robot[slow]}"
  done
}

declare -A robot
turtle_new 'robot[fast]' <0-3> 0
turtle_new 'robot[slow]' <4-6> 1
robot[speed]=2
move_forward
robot[speed]=1
右を向く "\${robot[slow]}"
move_forward`,
  },
  bashRecord5: {
    title: '連想配列でまとめよう(5)',
    program: `operate() {
  local i
  for (( i = 0; i < \${#robot[operation]}; i++ )); do
    case \${robot[operation]:i:1} in
      F)
        前に進む "\${robot[t]}"
        ;;
      R)
        右を向く "\${robot[t]}"
        ;;
      L)
        左を向く "\${robot[t]}"
        ;;
    esac
  done
}

declare -A robot
turtle_new 'robot[t]' <0-4> <0-4>
robot[operation]=FRFLF
operate
robot[operation]=FRFF
operate`,
  },
  bashInit1: {
    title: '初期化する関数を使おう(1)',
    program: `init_robot() {
  turtle_new 'robot[t]' "$1" "$2"
  robot[speed]=$3
}

move_forward() {
  local i
  for (( i = 0; i < robot[speed]; i++ )); do
    前に進む "\${robot[t]}"
  done
}

declare -A robot
init_robot <0-7> 1 2
move_forward
robot[speed]=<1-4>
move_forward`,
  },
  bashInit2: {
    title: '初期化する関数を使おう(2)',
    program: `init_mover() {
  mover[t]=$1
}

move_square() {
  local i
  for (( i = 0; i < $1 * 4; i++ )); do
    if (( i % $1 == $1 - 1 )); then
      右を向く "\${mover[t]}"
    else
      前に進む "\${mover[t]}"
    fi
  done
}

turtle_new t1 <0-2> 3
turtle_new t2 <3-5> 0
declare -A mover
init_mover "$t1"
move_square 3
init_mover "$t2"
move_square 3
init_mover "$t1"
move_square 2`,
  },
  bashInit3: {
    title: '初期化する関数を使おう(3)',
    program: `init_robot() {
  turtle_new 'robot[t]' "$1" 0
  右を向く "\${robot[t]}"
  robot[speed]=$2
}

move_forward() {
  local i
  for (( i = 0; i < robot[speed]; i++ )); do
    前に進む "\${robot[t]}"
  done
  (( robot[speed]-- ))
}

declare -A robot
init_robot <0-4> 2
move_forward
左を向く "\${robot[t]}"
move_forward
move_forward`,
  },
  bashInit4: {
    title: '初期化する関数を使おう(4)',
    program: `init_robot() {
  turtle_new "turtles[$1]" "$2" 1
  speeds[$1]=$3
}

move_forward() {
  local i
  for (( i = 0; i < speeds[$1]; i++ )); do
    前に進む "\${turtles[$1]}"
  done
}

init_robot 0 <0-3> 2
init_robot 1 <3-6> <1-4>
move_forward 0
move_forward 1
move_forward 0`,
  },
  bashChallengeII2ConsumeMoves: {
    title: '残り回数を使うたびに減らす',
    program: `init_budget() {
  turtle_new 'budget[t]' "$1" 2
  budget[remaining]=$2
}

use() {
  if (( budget[remaining] > 0 )); then
    前に進む "\${budget[t]}"
    (( budget[remaining]-- ))
  fi
}

declare -A budget
init_budget <0-5> 2
use
右を向く "\${budget[t]}"
use
use
左を向く "\${budget[t]}"
後に戻る "\${budget[t]}"`,
    generation: generation.objects,
  },
  bashChallengeII2OrientedStart: {
    title: '最初に動かしておく亀',
    program: `init_compass() {
  turtle_new 'compass[t]' "$1" "$2"
  右を向く "\${compass[t]}"
  前に進む "\${compass[t]}"
}

advance() {
  前に進む "\${compass[t]}"
  左を向く "\${compass[t]}"
}

declare -A compass
init_compass <0-5> <1-6>
advance
左を向く "\${compass[t]}"
advance
後に戻る "\${compass[t]}"`,
    generation: generation.objects,
  },
  bashChallengeII2IndependentCounters: {
    title: 'それぞれが持つ呼び出し回数',
    program: `init_counter() {
  turtle_new "turtles[$1]" "$2" 2
  counts[$1]=0
}

tick() {
  (( counts[$1]++ ))
  if (( counts[$1] == 2 )); then
    右を向く "\${turtles[$1]}"
  fi
  前に進む "\${turtles[$1]}"
}

init_counter 0 <0-3>
init_counter 1 <4-6>
tick 0
tick 1
tick 0
tick 1`,
    generation: generation.objects,
  },
  bashChallengeII2DelayedRequest: {
    title: '前の要求を次の呼び出しで使う',
    program: `init_delayed() {
  turtle_new 'delayed[t]' "$1" 2
  delayed[previous]=0
}

request() {
  if (( delayed[previous] > 0 )); then
    前に進む "\${delayed[t]}"
  fi
  delayed[previous]=$1
}

declare -A delayed
init_delayed <1-6>
request 1
右を向く "\${delayed[t]}"
request 0
左を向く "\${delayed[t]}"
request 2
request 0`,
    generation: generation.objects,
  },
  bashChallengeII2PairedFields: {
    title: '曲がるかどうかの設定',
    program: `init_signal() {
  turtle_new 'signal[t]' "$1" <1-6>
  signal[turn]=no
}

act() {
  if [[ \${signal[turn]} == yes ]]; then
    右を向く "\${signal[t]}"
  fi
  前に進む "\${signal[t]}"
}

declare -A signal
init_signal <0-4>
act
signal[turn]=yes
act
act
signal[turn]=no
act
後に戻る "\${signal[t]}"`,
    generation: generation.objects,
  },
  bashChallengeII2ReplaceField: {
    title: '途中で動かす亀を交換',
    program: `init_holder() {
  holder[t]=$1
}

stroke() {
  前に進む "\${holder[t]}"
  右を向く "\${holder[t]}"
}

turtle_new a <0-3> 2
turtle_new b <3-6> 0
declare -A holder
init_holder "$a"
stroke
holder[t]=$b
stroke
前に進む "$a"
stroke`,
    generation: generation.objects,
  },
  bashChallengeII2ComposedAction: {
    title: '二つの関数が同じ数を使う',
    program: `init_action() {
  turtle_new 'action[t]' "$1" "$2"
  action[count]=0
}

mark() {
  (( action[count]++ ))
  前に進む "\${action[t]}"
}

choose() {
  if (( action[count] == 1 )); then
    右を向く "\${action[t]}"
  else
    左を向く "\${action[t]}"
  fi
}

declare -A action
init_action <0-5> <0-5>
mark
choose
mark
choose
後に戻る "\${action[t]}"
左を向く "\${action[t]}"`,
    generation: generation.objects,
  },
} satisfies Record<string, Problem>;
