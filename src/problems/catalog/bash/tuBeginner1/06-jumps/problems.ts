import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashBreak1: {
    title: 'break文を使おう(1)',
    program: `turtle_new t <0-3> <0-7>
右を向く "$t"
while true; do
  if ! 前に進めるか "$t"; then
    break
  fi
  前に進む "$t"
done`,
  },
  bashBreak2: {
    title: 'break文を使おう(2)',
    program: `turtle_new t <0-7> <0-3>
for (( i = 0; i < 6; i++ )); do
  if (( i == <2-5> )); then
    break
  fi
  前に進む "$t"
done`,
  },
  bashBreak3: {
    title: 'break文を使おう(3)',
    program: `turtle_new t <3-6> <3-6>
for (( i = 0; i < 3; i++ )); do
  while true; do
    前に進む "$t"
    if ! 前に進めるか "$t"; then
      break
    fi
  done
  左を向く "$t"
done`,
  },
  bashBreak4: {
    title: 'break文を使おう(4)',
    program: `turtle_new t <2-5> <3-5>
while true; do
  if ! 前に進めるか "$t"; then
    break
  fi
  前に進む "$t"
  右を向く "$t"
  if ! 前に進めるか "$t"; then
    break
  fi
  前に進む "$t"
  左を向く "$t"
done`,
  },
  bashContinue1: {
    title: 'continue文を使おう(1)',
    program: `turtle_new t <0-7> <0-3>
for (( i = 0; i < <3-5>; i++ )); do
  if (( i == 1 )); then
    continue
  fi
  前に進む "$t"
done`,
  },
  bashContinue2: {
    title: 'continue文を使おう(2)',
    program: `turtle_new t <0-4> <2-5>
for (( i = 0; i < <5-8>; i++ )); do
  if (( i % 3 == 1 )); then
    右を向く "$t"
    continue
  fi
  前に進む "$t"
done`,
  },
  bashContinue3: {
    title: 'continue文を使おう(3)',
    program: `turtle_new t <0-4> <0-4>
for (( i = 0; i < 3; i++ )); do
  for (( j = 0; j < 4; j++ )); do
    if (( j == i )); then
      continue
    fi
    前に進む "$t"
  done
  右を向く "$t"
done`,
  },
  bashContinue4: {
    title: 'continue文を使おう(4)',
    program: `turtle_new t <0-7> <0-3>
n=0
while (( n < <4-7> )); do
  (( n++ ))
  if (( n % 2 == 0 )); then
    continue
  fi
  前に進む "$t"
done`,
  },
  bashChallengeI6ThresholdBreak: {
    title: '合計が届いたら終了',
    program: `sum=<0-3>
for (( i = 1; i < 5; i++ )); do
  (( sum += i ))
  if (( sum >= 3 )); then
    break
  fi
done
turtle_new t "$sum" <1-6>
後に戻る "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.jumps,
  },
  bashChallengeI6BreakAfterAction: {
    title: '動いた後に終了',
    program: `turtle_new t <0-6> <0-4>
for (( i = 0; i < 4; i++ )); do
  前に進む "$t"
  if (( i == <1-3> )); then
    break
  fi
done
後に戻る "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.jumps,
  },
  bashChallengeI6InnerBreak: {
    title: '内側だけを抜ける',
    program: `turtle_new t <2-7> <0-4>
for (( i = 0; i < 2; i++ )); do
  for (( j = 0; j < 3; j++ )); do
    前に進む "$t"
    if (( j == i )); then
      break
    fi
  done
  左を向く "$t"
done`,
    generation: generation.jumps,
  },
  bashChallengeI6SkippedSum: {
    title: '引かない回',
    program: `total=<8-13>
for (( i = 1; i < 5; i++ )); do
  if (( i == 3 )); then
    continue
  fi
  (( total -= i ))
done
turtle_new t "$total" <2-6>
右を向く "$t"
前に進む "$t"`,
    generation: generation.jumps,
  },
  bashChallengeI6SkipThenStop: {
    title: '飛ばしてから止める',
    program: `turtle_new t <0-6> <0-4>
for (( i = 0; i < 5; i++ )); do
  if (( i == 1 )); then
    continue
  fi
  if (( i == 3 )); then
    break
  fi
  前に進む "$t"
done
右を向く "$t"
前に進む "$t"`,
    generation: generation.jumps,
  },
  bashChallengeI6GuardedExit: {
    title: '進めるかを確かめて抜ける',
    program: `turtle_new t <1-6> <2-5>
for (( i = 0; i < 6; i++ )); do
  if ! 前に進めるか "$t"; then
    左を向く "$t"
    break
  fi
  前に進む "$t"
done
前に進む "$t"`,
    generation: generation.jumps,
  },
  bashChallengeI6SwitchAndLoopExit: {
    title: 'case の中から抜ける',
    program: `turtle_new t <0-4> <0-6>
for (( i = 0; i < 5; i++ )); do
  case $i in
    0)
      右を向く "$t"
      ;;
    3)
      break
      ;;
    *)
      前に進む "$t"
      ;;
  esac
done
左を向く "$t"
前に進む "$t"`,
    generation: generation.jumps,
  },
} satisfies Record<string, Problem>;
