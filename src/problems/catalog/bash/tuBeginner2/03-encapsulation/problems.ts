import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashPassTurtle1: {
    title: '関数に亀を渡そう(1)',
    program: `draw_square() {
  local i j
  for (( i = 0; i < 4; i++ )); do
    for (( j = 0; j < $2; j++ )); do
      前に進む "$1"
    done
    右を向く "$1"
  done
}

turtle_new t <0-5> <0-5>
draw_square "$t" 1
draw_square "$t" 2`,
  },
  bashPassTurtle2: {
    title: '関数に亀を渡そう(2)',
    program: `draw_line() {
  local i
  for (( i = 0; i < $2; i++ )); do
    前に進む "$1"
  done
}

draw_curve() {
  draw_line "$1" "$2"
  右を向く "$1"
  draw_line "$1" "$2"
}

turtle_new t <0-4> <0-4>
draw_curve "$t" 3`,
  },
  bashSetter1: {
    title: '値を読み書きする関数を使おう(1)',
    program: `move_forward() {
  local i
  for (( i = 0; i < robot[speed]; i++ )); do
    前に進む "\${robot[t]}"
  done
}

change_speed() {
  robot[speed]=$1
}

declare -A robot
turtle_new 'robot[t]' <0-6> <0-3>
robot[speed]=2
move_forward
change_speed <1-3>
move_forward`,
  },
  bashSetter2: {
    title: '値を読み書きする関数を使おう(2)',
    program: `init_robot() {
  turtle_new 'robot[t]' "$1" "$2"
  robot[speed]=$3
}

get_speed() {
  echo "\${robot[speed]}"
}

move_forward() {
  local i
  for (( i = 0; i < robot[speed]; i++ )); do
    前に進む "\${robot[t]}"
  done
}

declare -A robot
init_robot <0-3> 0 1
move_forward
speed=$(get_speed)
remove "\${robot[t]}"
init_robot <3-6> 2 "$(( speed * 3 ))"
move_forward`,
  },
  bashCheckedChange1: {
    title: '値を確かめてから変えよう(1)',
    program: `set_speed() {
  if (( $1 < 0 )); then
    robot[speed]=0
  elif (( $1 > 4 )); then
    robot[speed]=4
  else
    robot[speed]=$1
  fi
}

move_forward() {
  local i
  for (( i = 0; i < robot[speed]; i++ )); do
    前に進む "\${robot[t]}"
  done
}

declare -A robot
turtle_new 'robot[t]' <0-3> <0-5>
set_speed 2
move_forward
set_speed -1
move_forward
右を向く "\${robot[t]}"
set_speed 99
move_forward
右を向く "\${robot[t]}"
set_speed 1
move_forward`,
  },
  bashCheckedChange2: {
    title: '値を確かめてから変えよう(2)',
    program: `change_speed() {
  if (( $1 < robot[speed] )); then
    右を向く "\${robot[t]}"
    右を向く "\${robot[t]}"
  fi
  robot[speed]=$1
}

move_forward() {
  local i
  for (( i = 0; i < robot[speed]; i++ )); do
    前に進む "\${robot[t]}"
  done
}

declare -A robot
turtle_new 'robot[t]' <0-7> 3
robot[speed]=3
move_forward
change_speed 2
move_forward
change_speed 4
move_forward`,
  },
  bashCheckedChange3: {
    title: '値を確かめてから変えよう(3)',
    program: `move_forward() {
  前に進む "\${robot[t]}"
}

teleport() {
  if (( $1 >= 0 && $1 <= 6 )); then
    remove "\${robot[t]}"
    turtle_new 'robot[t]' "$1" "$2"
  fi
}

declare -A robot
turtle_new 'robot[t]' <2-4> 3
move_forward
teleport <4-7> 0
move_forward
teleport 7 6
move_forward`,
  },
  bashCheckedChange4: {
    title: '値を確かめてから変えよう(4)',
    program: `set_operation() {
  robot[operation]=$1
}

operate() {
  local i
  for (( i = 0; i < \${#robot[operation]}; i++ )); do
    case \${robot[operation]:i:1} in
      F)
        前に進む "\${robot[t]}"
        ;;
      B)
        後に戻る "\${robot[t]}"
        ;;
      R)
        右を向く "\${robot[t]}"
        ;;
    esac
  done
}

declare -A robot
turtle_new 'robot[t]' <0-6> <0-4>
set_operation FFRFR
operate
set_operation ABC
operate`,
  },
  bashChallengeII3SpendRequest: {
    title: 'まとめて使える残り回数',
    program: `spend() {
  if (( $1 <= vault[left] )); then
    (( vault[left] -= $1 ))
    前に進む "\${vault[t]}"
  fi
  右を向く "\${vault[t]}"
}

declare -A vault
turtle_new 'vault[t]' <0-6> <1-6>
vault[left]=3
spend 2
spend 2
spend 1`,
    generation: generation.modifiers,
  },
  bashChallengeII3ToggleMode: {
    title: '方向を切り替える関数',
    program: `toggle() {
  if [[ \${vault[turn]} == right ]]; then
    vault[turn]=left
  else
    vault[turn]=right
  fi
}

move() {
  if [[ \${vault[turn]} == right ]]; then
    右を向く "\${vault[t]}"
  else
    左を向く "\${vault[t]}"
  fi
  前に進む "\${vault[t]}"
}

declare -A vault
turtle_new 'vault[t]' <0-4> <2-6>
vault[turn]=right
move
toggle
move
toggle
move`,
    generation: generation.modifiers,
  },
  bashChallengeII3ResetCounter: {
    title: '位置を戻さず回数だけ戻す',
    program: `reset() {
  vault[count]=0
}

pulse() {
  (( vault[count]++ ))
  if (( vault[count] == 1 )); then
    右を向く "\${vault[t]}"
  fi
  前に進む "\${vault[t]}"
}

declare -A vault
turtle_new 'vault[t]' <0-5> <1-6>
vault[count]=0
pulse
pulse
reset
pulse`,
    generation: generation.modifiers,
  },
  bashChallengeII3SavedGetter: {
    title: '取り出した数と現在の数',
    program: `get_count() {
  echo "\${vault[count]}"
}

increase() {
  (( vault[count]++ ))
  前に進む "\${vault[t]}"
}

choose() {
  if (( $1 < vault[count] )); then
    右を向く "\${vault[t]}"
  else
    左を向く "\${vault[t]}"
  fi
  前に進む "\${vault[t]}"
}

declare -A vault
turtle_new 'vault[t]' <0-5> <0-5>
vault[count]=1
saved=$(get_count)
increase
choose "$saved"
increase
choose "$(get_count)"`,
    generation: generation.modifiers,
  },
  bashChallengeII3PairedUpdate: {
    title: '二つの状態を一緒に更新',
    program: `resize() {
  vault[width]=$1
  vault[height]=$2
}

mark() {
  if (( vault[width] > vault[height] )); then
    右を向く "\${vault[t]}"
  fi
  前に進む "\${vault[t]}"
}

declare -A vault
turtle_new 'vault[t]' <0-4> <0-7>
resize 2 1
mark
resize 1 2
mark
mark`,
    generation: generation.modifiers,
  },
  bashChallengeII3ThresholdPulse: {
    title: '要求がたまったら動く',
    program: `request() {
  (( vault[pending]++ ))
  if (( vault[pending] == 2 )); then
    前に進む "\${vault[t]}"
    右を向く "\${vault[t]}"
    vault[pending]=0
  fi
}

declare -A vault
turtle_new 'vault[t]' <0-6> <0-6>
vault[pending]=0
request
request
request
request`,
    generation: generation.modifiers,
  },
  bashChallengeII3BoundedChanges: {
    title: '上限と下限のある増減',
    program: `raise() {
  if (( vault[level] < 2 )); then
    (( vault[level]++ ))
  fi
}

lower() {
  if (( vault[level] > 0 )); then
    (( vault[level]-- ))
  fi
}

mark() {
  if (( vault[level] == 2 )); then
    右を向く "\${vault[t]}"
  fi
  前に進む "\${vault[t]}"
}

declare -A vault
turtle_new 'vault[t]' <0-5> <1-7>
vault[level]=1
raise
raise
mark
lower
mark
raise
mark`,
    generation: generation.modifiers,
  },
} satisfies Record<string, Problem>;
