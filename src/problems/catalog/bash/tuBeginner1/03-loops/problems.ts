import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashWhile1: {
    title: 'while文を使おう(1)',
    program: `turtle_new t <0-7> <0-2>
i=0
while (( i < <3-5> )); do
  前に進む "$t"
  (( i++ ))
done`,
  },
  bashWhile2: {
    title: 'while文を使おう(2)',
    program: `turtle_new t <0-4> <0-4>
rest=<1-4>
while (( rest > 0 )); do
  前に進む "$t"
  右を向く "$t"
  前に進む "$t"
  左を向く "$t"
  (( rest-- ))
done`,
  },
  bashWhile3: {
    title: 'while文を使おう(3)',
    program: `turtle_new t <1-5> <2-6>
i=<1-3>
while (( i <= <3-5> )); do
  右を向く "$t"
  前に進む "$t"
  前に進む "$t"
  (( i++ ))
done`,
  },
  bashWhile4: {
    title: 'while文を使おう(4)',
    program: `n=<7-13>
count=0
while (( n >= 3 )); do
  (( n -= 3 ))
  (( count++ ))
done
turtle_new t "$n" "$count"
前に進む "$t"`,
  },
  bashFor1: {
    title: 'for文を使おう(1)',
    program: `turtle_new t <0-7> <0-2>
for (( i = 0; i < <3-5>; i++ )); do
  前に進む "$t"
done`,
  },
  bashFor2: {
    title: 'for文を使おう(2)',
    program: `turtle_new t <1-5> <1-5>
for (( i = <3-5>; i > 1; i-- )); do
  前に進む "$t"
  左を向く "$t"
done`,
  },
  bashFor3: {
    title: 'for文を使おう(3)',
    program: `turtle_new t <0-7> <0-3>
for (( i = <0-2>; i < <5-8>; i += 2 )); do
  前に進む "$t"
done`,
  },
  bashFor4: {
    title: 'for文を使おう(4)',
    program: `x=0
for (( i = 2; i <= <3-6>; i++ )); do
  (( x += i ))
done
(( x /= 3 ))
turtle_new t "$x" <0-6>
前に進む "$t"`,
  },
  bashFor5: {
    title: 'for文を使おう(5)',
    program: `x=0
for n in 2 1 <1-4>; do
  (( x += n ))
done
turtle_new t "$x" <0-6>
前に進む "$t"`,
  },
  bashFor6: {
    title: 'for文を使おう(6)',
    program: `turtle_new t 3 3
sum=0
for (( i = 1; i <= <4-7>; i++ )); do
  (( sum += i ))
  前に進む "$t"
  左を向く "$t"
done
for (( i = sum / 4; i >= 0; i-- )); do
  前に進む "$t"
  右を向く "$t"
done`,
  },
  bashChallengeI3CountdownRetreat: {
    title: '番号を減らす繰り返し',
    program: `turtle_new t <0-6> <0-4>
前に進む "$t"
前に進む "$t"
前に進む "$t"
for (( i = <2-4>; i > 0; i-- )); do
  後に戻る "$t"
done
右を向く "$t"
前に進む "$t"`,
    generation: generation.loops,
  },
  bashChallengeI3ConsumedBudget: {
    title: 'まとめて使う残り',
    program: `turtle_new t <0-6> <0-3>
budget=<4-7>
while (( budget > 0 )); do
  前に進む "$t"
  (( budget -= 2 ))
done
右を向く "$t"
前に進む "$t"`,
    generation: generation.loops,
  },
  bashChallengeI3MultiplicativeStop: {
    title: '掛け算で増えるカウンター',
    program: `turtle_new t <0-6> <0-3>
n=<1-3>
while (( n < <8-10> )); do
  前に進む "$t"
  (( n *= 2 ))
done
右を向く "$t"
前に進む "$t"`,
    generation: generation.loops,
  },
  bashChallengeI3ChainedLoops: {
    title: '続けて使うカウンター',
    program: `turtle_new t <0-5> <0-3>
n=<3-5>
while (( n > 1 )); do
  前に進む "$t"
  (( n-- ))
done
右を向く "$t"
while (( n < 3 )); do
  前に進む "$t"
  (( n++ ))
done`,
    generation: generation.loops,
  },
  bashChallengeI3ShrinkingLimit: {
    title: '近づく二つの値',
    program: `turtle_new t <1-7> <0-3>
i=0
limit=<4-7>
while (( i < limit )); do
  前に進む "$t"
  (( i++ ))
  (( limit-- ))
done
左を向く "$t"
前に進む "$t"`,
    generation: generation.loops,
  },
  bashChallengeI3PreupdatedBudget: {
    title: '先に減らしてから使う',
    program: `x=<1-4>
rest=<3-5>
while (( rest > 0 )); do
  (( rest-- ))
  (( x += rest ))
done
turtle_new t "$(( x / 2 ))" <1-5>
後に戻る "$t"
左を向く "$t"`,
    generation: generation.loops,
  },
  bashChallengeI3ZeroPassSection: {
    title: '繰り返しの始まりと終わり',
    program: `turtle_new t <0-4> <0-5>
前に進む "$t"
for (( i = <3-5>; i < 2; i++ )); do
  後に戻る "$t"
done
右を向く "$t"
for (( i = 0; i < 2; i++ )); do
  前に進む "$t"
done
左を向く "$t"`,
    generation: generation.loops,
  },
  bashChallengeI3ListDifference: {
    title: '並べた値から引いていく',
    program: `x=<0-4>
for n in 4 7 6; do
  x=$(( n - x ))
done
turtle_new t "$x" <0-5>
前に進む "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.loops,
  },
} satisfies Record<string, Problem>;
