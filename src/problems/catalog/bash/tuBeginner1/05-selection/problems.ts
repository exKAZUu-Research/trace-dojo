import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashElif1: {
    title: 'elif文を使おう(1)',
    program: `turtle_new t <3-7> <0-5>
for (( i = 0; i < <4-7>; i++ )); do
  if (( i < 2 )); then
    前に進む "$t"
  elif (( i == 2 )); then
    右を向く "$t"
  else
    後に戻る "$t"
  fi
done`,
  },
  bashElif2: {
    title: 'elif文を使おう(2)',
    program: `turtle_new t <0-4> <0-3>
for (( i = 0; i < <5-8>; i++ )); do
  if (( i % 4 == 0 )); then
    前に進む "$t"
  elif (( i % 4 == 1 )); then
    右を向く "$t"
  elif (( i % 4 == 2 )); then
    前に進む "$t"
  else
    左を向く "$t"
  fi
done`,
  },
  bashElif3: {
    title: 'elif文を使おう(3)',
    program: `turtle_new t <1-6> <3-7>
for (( i = 0; i < <5-8>; i++ )); do
  if (( i >= 4 )); then
    左を向く "$t"
  elif (( i >= 2 )); then
    前に進む "$t"
  else
    右を向く "$t"
  fi
done`,
  },
  bashElif4: {
    title: 'elif文を使おう(4)',
    program: `turtle_new t <2-6> <2-6>
for (( i = 0; i < <4-7>; i++ )); do
  if (( i % 3 == 0 )); then
    左を向く "$t"
  elif (( i % 3 == 1 )); then
    後に戻る "$t"
  fi
  前に進む "$t"
done`,
  },
  bashCase1: {
    title: 'case文を使おう(1)',
    program: `turtle_new t <0-4> <0-5>
for (( i = 0; i < <4-7>; i++ )); do
  case $i in
    0 | 1)
      前に進む "$t"
      ;;
    2)
      左を向く "$t"
      ;;
    *)
      後に戻る "$t"
      ;;
  esac
done`,
  },
  bashCase2: {
    title: 'case文を使おう(2)',
    program: `turtle_new t <0-4> <0-4>
for (( i = 0; i < <4-7>; i++ )); do
  case $(( i % 4 )) in
    1)
      右を向く "$t"
      ;;
    3)
      左を向く "$t"
      ;;
    *)
      前に進む "$t"
      ;;
  esac
done`,
  },
  bashCase3: {
    title: 'case文を使おう(3)',
    program: `turtle_new t <4-7> <0-5>
for (( i = 0; i < <5-8>; i++ )); do
  case $(( i % 5 )) in
    0)
      左を向く "$t"
      ;;
    2)
      後に戻る "$t"
      ;;
    3)
      右を向く "$t"
      ;;
  esac
  前に進む "$t"
done`,
  },
  bashCase4: {
    title: 'case文を使おう(4)',
    program: `x=<0-3>
y=<2-5>
for n in 1 3 2 1; do
  case $n in
    1)
      (( x++ ))
      ;;
    2)
      (( y += 2 ))
      ;;
    3)
      (( y-- ))
      ;;
  esac
done
turtle_new t "$x" "$y"
右を向く "$t"
前に進む "$t"`,
  },
  bashChallengeI5OverlappingRanges: {
    title: '重なる条件',
    program: `turtle_new t <1-6> <0-4>
for (( n = 1; n < 5; n++ )); do
  if (( n < 3 )); then
    前に進む "$t"
  elif (( n < 4 )); then
    左を向く "$t"
  else
    後に戻る "$t"
  fi
done`,
    generation: generation.selection,
  },
  bashChallengeI5ComputedSelector: {
    title: '計算した番号で選ぶ',
    program: `turtle_new t <2-7> <0-7>
total=1
for (( i = 1; i < 4; i++ )); do
  (( total += i ))
  case $(( total % 3 )) in
    1)
      後に戻る "$t"
      ;;
    *)
      右を向く "$t"
      ;;
  esac
done`,
    generation: generation.selection,
  },
  bashChallengeI5GroupedState: {
    title: 'まとめられた番号',
    program: `x=<0-3>
for (( n = 1; n < 4; n++ )); do
  case $n in
    1 | 3)
      (( x++ ))
      ;;
    *)
      (( x += 2 ))
      ;;
  esac
done
turtle_new t "$x" <1-5>
前に進む "$t"
左を向く "$t"
前に進む "$t"`,
    generation: generation.selection,
  },
  bashChallengeI5DefaultTransition: {
    title: 'それ以外から次の状態へ',
    program: `turtle_new t <1-6> <2-6>
state=<4-7>
for (( i = 0; i < 2; i++ )); do
  case $state in
    1)
      後に戻る "$t"
      ;;
    *)
      state=1
      左を向く "$t"
      ;;
  esac
done
左を向く "$t"
前に進む "$t"`,
    generation: generation.selection,
  },
  bashChallengeI5CaseSequence: {
    title: '一つの選択肢に二つの動き',
    program: `turtle_new t <0-5> <1-6>
for (( n = 0; n < 2; n++ )); do
  case $n in
    0)
      右を向く "$t"
      前に進む "$t"
      ;;
    *)
      後に戻る "$t"
      左を向く "$t"
      ;;
  esac
done
前に進む "$t"`,
    generation: generation.selection,
  },
  bashChallengeI5SwitchThenCondition: {
    title: '選んだ後に判定',
    program: `turtle_new t <0-5> <2-6>
state=0
for (( i = 0; i < 2; i++ )); do
  case $i in
    0)
      state=3
      ;;
    *)
      state=1
      ;;
  esac
  if (( state < 3 )); then
    左を向く "$t"
  fi
  後に戻る "$t"
done`,
    generation: generation.selection,
  },
  bashChallengeI5NestedSelection: {
    title: '選択肢の中の判定',
    program: `turtle_new t <0-4> <0-5>
for (( i = 0; i < 3; i++ )); do
  case $(( i % 2 )) in
    0)
      if (( i == 0 )); then
        右を向く "$t"
      else
        左を向く "$t"
      fi
      ;;
    *)
      前に進む "$t"
      ;;
  esac
  前に進む "$t"
done`,
    generation: generation.selection,
  },
  bashChallengeI5StateCycle: {
    title: '巡る状態',
    program: `turtle_new t <2-7> <0-5>
state=0
for (( i = 0; i < 3; i++ )); do
  case $state in
    0)
      前に進む "$t"
      state=2
      ;;
    2)
      左を向く "$t"
      state=1
      ;;
    *)
      前に進む "$t"
      state=0
      ;;
  esac
done`,
    generation: generation.selection,
  },
} satisfies Record<string, Problem>;
