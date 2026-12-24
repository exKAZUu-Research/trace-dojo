import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashStatus1: {
    title: '終了ステータスを使おう(1)',
    program: `draw_line() {
  local i
  for (( i = 0; i < 4; i++ )); do
    if ! 前に進めるか "$1"; then
      return 1
    fi
    前に進む "$1"
  done
}

turtle_new t <0-6> <0-3>
draw_line "$t"
if ! draw_line "$t"; then
  右を向く "$t"
  前に進む "$t"
fi`,
  },
  bashStatus2: {
    title: '終了ステータスを使おう(2)',
    program: `check() {
  if (( $1 > 2 )); then
    return 1
  fi
}

turtle_new t <0-6> <0-5>
for (( n = 1; n < 5; n++ )); do
  check "$n" || 右を向く "$t"
  前に進む "$t"
done`,
  },
  bashStatus3: {
    title: '終了ステータスを使おう(3)',
    program: `draw_line() {
  local i
  for (( i = 0; i < 4; i++ )); do
    if ! 前に進めるか "$1"; then
      return 1
    fi
    前に進む "$1"
  done
}

draw_and_turn() {
  if ! draw_line "$1"; then
    右を向く "$1"
    return 1
  fi
}

turtle_new t <0-6> <0-3>
draw_and_turn "$t"
if ! draw_and_turn "$t"; then
  前に進む "$t"
fi`,
  },
  bashStatus4: {
    title: '終了ステータスを使おう(4)',
    program: `draw_line() {
  local i
  for (( i = 0; i < 4; i++ )); do
    if ! 前に進めるか "$1"; then
      右を向く "$1"
      exit 1
    fi
    前に進む "$1"
  done
}

turtle_new t <0-7> <0-3>
draw_line "$t"
draw_line "$t"
左を向く "$t"
draw_line "$t"`,
  },
  bashErrorKind1: {
    title: 'エラーを種類で分けよう(1)',
    program: `draw_square() {
  local i
  for (( i = 0; i < 4; i++ )); do
    if ! 前に進めるか "$1"; then
      return 1
    fi
    if 前のマスが塗られているか "$1"; then
      return 2
    fi
    前に進む "$1"
    右を向く "$1"
  done
}

turtle_new t <0-6> <1-6>
draw_square "$t"
status=$?
case $status in
  1)
    右を向く "$t"
    ;;
  2)
    左を向く "$t"
    ;;
esac
後に戻る "$t"`,
  },
  bashErrorKind2: {
    title: 'エラーを種類で分けよう(2)',
    program: `check() {
  if (( $1 < 1 )); then
    return 1
  elif (( $1 > 4 )); then
    return 2
  fi
}

turtle_new t <0-7> 0
for n in 0 9; do
  check "$n"
  case $? in
    1)
      n=1
      ;;
    2)
      n=<2-5>
      ;;
  esac
  for (( i = 0; i < n; i++ )); do
    前に進む "$t"
  done
done`,
  },
  bashErrorKind3: {
    title: 'エラーを種類で分けよう(3)',
    program: `draw_square() {
  local i j
  for (( i = 0; i < 4; i++ )); do
    for (( j = 0; j < $2; j++ )); do
      if ! 前に進めるか "$1"; then
        return 1
      fi
      if 前のマスが塗られているか "$1"; then
        return 2
      fi
      前に進む "$1"
    done
    右を向く "$1"
  done
}

turtle_new t <3-6> 5
for (( n = 1; n < 4; n++ )); do
  draw_square "$t" "$n"
  case $? in
    1)
      右を向く "$t"
      右を向く "$t"
      ;;
    2)
      前に進む "$t"
      前に進む "$t"
      ;;
  esac
done`,
  },
  bashChallengeII7ValidateBeforeMove: {
    title: '動く前に調べて断る',
    program: `advance() {
  local i
  if (( $2 < 0 )); then
    return 1
  fi
  for (( i = 0; i < $2; i++ )); do
    前に進む "$1"
  done
}

turtle_new t <0-6> <0-5>
if ! advance "$t" -1; then
  右を向く "$t"
  前に進む "$t"
fi
左を向く "$t"
advance "$t" 2`,
    generation: generation.exceptions,
  },
  bashChallengeII7PartialProgress: {
    title: '途中まで動いた後の失敗',
    program: `risky() {
  前に進む "$1"
  if (( $2 == 0 )); then
    return 1
  fi
  左を向く "$1"
}

turtle_new t <1-6> <0-5>
risky "$t" 1
if ! risky "$t" 0; then
  右を向く "$t"
  前に進む "$t"
fi
左を向く "$t"
後に戻る "$t"`,
    generation: generation.exceptions,
  },
  bashChallengeII7LocalRecovery: {
    title: '関数の中で立て直す',
    program: `check() {
  if (( $1 == 0 )); then
    return 1
  fi
}

visit() {
  前に進む "$1"
  if ! check "$2"; then
    左を向く "$1"
    後に戻る "$1"
  fi
}

turtle_new t <1-5> <0-5>
visit "$t" 0
右を向く "$t"
visit "$t" 1`,
    generation: generation.exceptions,
  },
  bashChallengeII7BudgetException: {
    title: '残りがなくなったら終える',
    program: `use() {
  if (( LEFT <= 0 )); then
    return 1
  fi
  (( LEFT-- ))
  前に進む "$1"
}

LEFT=3
turtle_new t <2-7> <0-6>
while use "$t"; do
  左を向く "$t"
done
後に戻る "$t"`,
    generation: generation.exceptions,
  },
  bashChallengeII7CatchEachIteration: {
    title: '各回の失敗を受け止める',
    program: `check() {
  if (( $1 == 1 )); then
    return 1
  fi
}

turtle_new t <0-5> <0-6>
for (( i = 0; i < 3; i++ )); do
  if check "$i"; then
    前に進む "$t"
  else
    右を向く "$t"
  fi
done
前に進む "$t"
左を向く "$t"`,
    generation: generation.exceptions,
  },
  bashChallengeII7CatchWholeLoop: {
    title: '失敗したら繰り返しから抜ける',
    program: `check() {
  if (( $1 == 1 )); then
    return 1
  fi
}

turtle_new t <0-6> <0-4>
for (( i = 0; i < 4; i++ )); do
  前に進む "$t"
  check "$i" || break
done
右を向く "$t"
前に進む "$t"
左を向く "$t"
後に戻る "$t"`,
    generation: generation.exceptions,
  },
  bashChallengeII7TranslatedException: {
    title: '失敗の番号を変えて伝える',
    program: `inner() {
  前に進む "$1"
  if (( $2 == 0 )); then
    return 1
  fi
}

convert() {
  if ! inner "$1" "$2"; then
    右を向く "$1"
    return 2
  fi
}

turtle_new t <0-6> <0-5>
convert "$t" 0
case $? in
  2)
    前に進む "$t"
    左を向く "$t"
    ;;
  *)
    後に戻る "$t"
    ;;
esac
前に進む "$t"
右を向く "$t"
後に戻る "$t"`,
    generation: generation.exceptions,
  },
} satisfies Record<string, Problem>;
