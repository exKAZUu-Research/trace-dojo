import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashArray1: {
    title: '配列を使おう(1)',
    program: `turtle_new t <3-6> <1-4>
steps=(2 1 <1-3>)
for n in "\${steps[@]}"; do
  for (( i = 0; i < n; i++ )); do
    前に進む "$t"
  done
  左を向く "$t"
done`,
  },
  bashArray2: {
    title: '配列を使おう(2)',
    program: `turtle_new t <0-4> <0-3>
steps=(<2-4> 3 <1-3>)
for (( i = 0; i < \${#steps[@]}; i++ )); do
  for (( j = 0; j < steps[i]; j++ )); do
    前に進む "$t"
  done
  右を向く "$t"
done`,
  },
  bashArray3: {
    title: '配列を使おう(3)',
    program: `steps=(1 <2-6> 3)
steps[0]=$(( steps[1] + 1 ))
(( steps[2]-- ))
turtle_new t "\${steps[0]}" "\${steps[2]}"
for n in "\${steps[@]}"; do
  if (( n > 2 )); then
    前に進む "$t"
  else
    左を向く "$t"
  fi
done`,
  },
  bashArray4: {
    title: '配列を使おう(4)',
    program: `turtle_new t <0-4> <2-5>
steps=(2)
for (( i = 1; i < 3; i++ )); do
  steps+=("$i")
done
for n in "\${steps[@]}"; do
  for (( j = 0; j < n; j++ )); do
    前に進む "$t"
  done
  右を向く "$t"
done`,
  },
  bashArray5: {
    title: '配列を使おう(5)',
    program: `turtle_new t <0-6> <0-3>
commands=(0 1 0 2 0 3 0)
steps=1
for command in "\${commands[@]}"; do
  case $command in
    0)
      for (( i = 0; i < steps; i++ )); do
        前に進む "$t"
      done
      ;;
    1)
      右を向く "$t"
      ;;
    2)
      左を向く "$t"
      ;;
    3)
      (( steps++ ))
      ;;
  esac
done`,
  },
  bashString1: {
    title: '文字列を使おう(1)',
    program: `turtle_new t <1-6> <0-5>
s=ffbrfl
for (( i = 0; i < \${#s}; i++ )); do
  case \${s:i:1} in
    f)
      前に進む "$t"
      ;;
    b)
      後に戻る "$t"
      ;;
    r)
      右を向く "$t"
      ;;
    l)
      左を向く "$t"
      ;;
  esac
done`,
  },
  bashString2: {
    title: '文字列を使おう(2)',
    program: `act() {
  if [[ $2 == go ]]; then
    前に進む "$1"
  elif [[ $2 == turn ]]; then
    左を向く "$1"
  fi
}

turtle_new t <4-7> <0-5>
words=(turn stop go)
for word in "\${words[@]}"; do
  act "$t" "$word"
  前に進む "$t"
done`,
  },
  bashString3: {
    title: '文字列を使おう(3)',
    program: `turtle_new t <0-5> <0-3>
first=ab
second=c
all=$first$second
for (( i = 0; i < \${#all}; i++ )); do
  前に進む "$t"
done
右を向く "$t"
for (( i = 0; i < \${#first}; i++ )); do
  前に進む "$t"
done`,
  },
  bashString4: {
    title: '文字列を使おう(4)',
    program: `turtle_new t <0-5> <0-5>
s=rffrfr
part=\${s:<0-3>:3}
for (( i = 0; i < \${#part}; i++ )); do
  if [[ \${part:i:1} == f ]]; then
    前に進む "$t"
  else
    右を向く "$t"
  fi
done`,
  },
  bashChallengeI8ReverseArray: {
    title: '後ろから読む配列',
    program: `values=(<5-8> 6 4)
x=0
for (( i = \${#values[@]} - 1; i >= 0; i-- )); do
  x=$(( values[i] - x ))
done
turtle_new t "$x" <0-6>
前に進む "$t"
左を向く "$t"
前に進む "$t"`,
    generation: generation.arrays,
  },
  bashChallengeI8AdjacentComparison: {
    title: '隣の値を比べる',
    program: `turtle_new t <0-4> <1-6>
values=(1 3 2 <0-2>)
for (( i = 0; i < \${#values[@]} - 1; i++ )); do
  if (( values[i] < values[i + 1] )); then
    右を向く "$t"
  fi
  前に進む "$t"
done`,
    generation: generation.arrays,
  },
  bashChallengeI8FirstMatch: {
    title: '最初の一致を探す',
    program: `values=(<0-3> 5 3 3)
found=0
for (( i = 0; i < \${#values[@]}; i++ )); do
  if (( values[i] == 3 )); then
    found=$i
    break
  fi
done
turtle_new t "$found" <1-6>
後に戻る "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.arrays,
  },
  bashChallengeI8CopiedElement: {
    title: '要素のコピー',
    program: `values=(<0-4> <1-4>)
copied=\${values[1]}
(( copied += 2 ))
turtle_new t "\${values[0]}" "$copied"
turtle_new u "$(( values[1] + 3 ))" 0
前に進む "$t"
左を向く "$u"
前に進む "$u"`,
    generation: generation.arrays,
  },
  bashChallengeI8CharacterCount: {
    title: '文字を数える',
    program: `text=abca
count=0
for (( i = 0; i < \${#text}; i++ )); do
  if [[ \${text:i:1} == a ]]; then
    (( count++ ))
  fi
done
turtle_new t "$count" <1-6>
後に戻る "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.arrays,
  },
  bashChallengeI8ReverseCharacters: {
    title: '文字列を逆に読む',
    program: `turtle_new t <1-6> <0-5>
text=xoxx
for (( i = \${#text} - 1; i >= 0; i-- )); do
  if [[ \${text:i:1} == o ]]; then
    左を向く "$t"
  else
    前に進む "$t"
  fi
done`,
    generation: generation.arrays,
  },
  bashChallengeI8StringEquality: {
    title: '文字列の一致で選ぶ',
    program: `label=east
positions=(2 <0-4>)
index=0
if [[ $label == east ]]; then
  index=1
fi
turtle_new t "\${positions[index]}" <0-5>
前に進む "$t"
右を向く "$t"
前に進む "$t"
前に進む "$t"`,
    generation: generation.arrays,
  },
  bashChallengeI8DelimiterStop: {
    title: '区切りで止める',
    program: `text=ab,cd
count=0
for (( i = 0; i < \${#text}; i++ )); do
  if [[ \${text:i:1} == , ]]; then
    break
  fi
  (( count++ ))
done
turtle_new t "$count" <1-6>
後に戻る "$t"
左を向く "$t"
前に進む "$t"`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
