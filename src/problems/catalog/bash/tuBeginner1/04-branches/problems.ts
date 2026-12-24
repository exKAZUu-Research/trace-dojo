import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashDoubleLoop1: {
    title: '二重ループ(1)',
    program: `turtle_new t <0-5> <0-5>
for (( i = 0; i < <2-4>; i++ )); do
  for (( j = 0; j < 2; j++ )); do
    前に進む "$t"
  done
  右を向く "$t"
done`,
  },
  bashDoubleLoop2: {
    title: '二重ループ(2)',
    program: `turtle_new t <3-7> <0-4>
for (( i = <3-4>; i > 0; i-- )); do
  for (( j = 0; j < i; j++ )); do
    前に進む "$t"
  done
  左を向く "$t"
done`,
  },
  bashDoubleLoop3: {
    title: '二重ループ(3)',
    program: `turtle_new t <0-3> 0
for (( i = <2-4>; i > 0; i-- )); do
  j=$i
  while (( j >= 0 )); do
    前に進む "$t"
    (( j-- ))
  done
  右を向く "$t"
done`,
  },
  bashDoubleLoop4: {
    title: '二重ループ(4)',
    program: `turtle_new t 0 <0-4>
for (( i = 0; i < 3; i++ )); do
  for (( j = 0; j < i; j++ )); do
    前に進む "$t"
  done
  右を向く "$t"
  for (( k = 0; k < 2; k++ )); do
    前に進む "$t"
  done
  左を向く "$t"
done`,
  },
  bashIf1: {
    title: 'if文を使おう(1)',
    program: `turtle_new t <0-4> <0-4>
for (( i = 0; i < <6-9>; i++ )); do
  前に進む "$t"
  if (( i % 3 == 2 )); then
    右を向く "$t"
  fi
done`,
  },
  bashIf2: {
    title: 'if文を使おう(2)',
    program: `turtle_new t <0-4> <0-5>
for (( i = 0; i < <3-6>; i++ )); do
  if (( i % 2 == 0 )); then
    右を向く "$t"
  else
    左を向く "$t"
  fi
  前に進む "$t"
done`,
  },
  bashIf3: {
    title: 'if文を使おう(3)',
    program: `turtle_new t <2-7> <1-6>
for (( i = 0; i < <3-5>; i++ )); do
  for (( j = 0; j < 2; j++ )); do
    if (( j == 0 )); then
      前に進む "$t"
    else
      左を向く "$t"
    fi
  done
  前に進む "$t"
done`,
  },
  bashIf4: {
    title: 'if文を使おう(4)',
    program: `x=0
y=0
for (( i = 1; i < <4-7>; i++ )); do
  if (( i > 2 )); then
    (( x += 2 ))
  else
    (( y += i ))
  fi
done
turtle_new t "$x" "$y"
前に進む "$t"`,
  },
  bashChallengeI4GridAccumulator: {
    title: '二重ループの合計',
    program: `sum=0
for (( i = 0; i < 2; i++ )); do
  for (( j = 0; j < <2-4>; j++ )); do
    (( sum += i + j ))
  done
done
turtle_new t "$(( sum % 7 ))" <1-5>
右を向く "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.branches,
  },
  bashChallengeI4InnerAlternation: {
    title: '内側の番号で分ける',
    program: `turtle_new t <1-4> <1-5>
for (( i = 0; i < 2; i++ )); do
  for (( j = 0; j < 3; j++ )); do
    if (( j == 1 )); then
      右を向く "$t"
    else
      前に進む "$t"
    fi
  done
done
後に戻る "$t"`,
    generation: generation.branches,
  },
  bashChallengeI4DependentStart: {
    title: '外側から始まる番号',
    program: `turtle_new t <0-6> <0-4>
for (( i = 0; i < 2; i++ )); do
  for (( j = i; j < 2; j++ )); do
    前に進む "$t"
  done
  右を向く "$t"
done
後に戻る "$t"`,
    generation: generation.branches,
  },
  bashChallengeI4UpdatedCondition: {
    title: '更新してから判定',
    program: `turtle_new t <0-5> <2-6>
n=<3-5>
for (( i = 0; i < 3; i++ )); do
  (( n-- ))
  if (( n > 1 )); then
    後に戻る "$t"
  else
    右を向く "$t"
  fi
done
前に進む "$t"`,
    generation: generation.branches,
  },
  bashChallengeI4IndependentConditions: {
    title: '続けて成り立つ二つの判定',
    program: `turtle_new t <3-7> <1-6>
state=1
for (( i = 0; i < <2-4>; i++ )); do
  if (( state == 1 )); then
    state=0
    左を向く "$t"
  fi
  if (( state == 0 )); then
    前に進む "$t"
  fi
done`,
    generation: generation.branches,
  },
  bashChallengeI4NestedConditions: {
    title: '判定の中の判定',
    program: `turtle_new t <0-4> <0-6>
for (( i = 0; i < 3; i++ )); do
  if (( i > 0 )); then
    if (( i == 1 )); then
      右を向く "$t"
    else
      前に進む "$t"
    fi
  fi
  前に進む "$t"
done`,
    generation: generation.branches,
  },
  bashChallengeI4LaggedState: {
    title: '一つ前の番号で判定',
    program: `turtle_new t <2-6> <0-5>
previous=<2-4>
for (( i = 0; i < 3; i++ )); do
  if (( previous == 0 )); then
    左を向く "$t"
  else
    前に進む "$t"
  fi
  previous=$i
done`,
    generation: generation.branches,
  },
} satisfies Record<string, Problem>;
