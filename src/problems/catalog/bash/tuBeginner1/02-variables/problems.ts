import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  bashSquare: {
    title: '図形を描こう(1)',
    program: `turtle_new t <0-6> <0-6>
前に進む "$t"
右を向く "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"`,
  },
  bashRectangle: {
    title: '図形を描こう(2)',
    program: `turtle_new t <0-6> <0-5>
前に進む "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"`,
  },
  bashBackwardSquare: {
    title: '図形を描こう(3)',
    program: `turtle_new t <0-6> <1-7>
後に戻る "$t"
左を向く "$t"
後に戻る "$t"
左を向く "$t"
後に戻る "$t"
左を向く "$t"
後に戻る "$t"`,
  },
  bashVariable: {
    title: '変数を使おう(1)',
    program: `x=<0-7>
turtle_new t "$x" <0-6>
前に進む "$t"`,
  },
  bashReassignment: {
    title: '変数を使おう(2)',
    program: `y=<2-7>
y=$(( y - 1 ))
turtle_new t <0-7> "$y"
後に戻る "$t"`,
  },
  bashExpression: {
    title: '変数を使おう(3)',
    program: `x=<1-4>
y=$(( x * 2 - 1 ))
z=$(( y - x + 2 ))
turtle_new t "$z" "$y"
前に進む "$t"`,
  },
  bashIncrement: {
    title: '変数を使おう(4)',
    program: `x=<0-4>
y=<3-7>
(( x++ ))
(( y-- ))
turtle_new t "$x" "$y"
右を向く "$t"
前に進む "$t"`,
  },
  bashCompoundAssignment: {
    title: '変数を使おう(5)',
    program: `n=<1-5>
(( n *= 3 ))
(( n -= 2 ))
(( n /= 2 ))
turtle_new t "$n" <0-6>
前に進む "$t"`,
  },
  bashQuotientRemainder: {
    title: '変数を使おう(6)',
    program: `total=<8-27>
x=$(( total / 4 ))
y=$(( total % 4 ))
turtle_new t "$x" "$y"
前に進む "$t"`,
  },
  bashParentheses: {
    title: '変数を使おう(7)',
    program: `a=<1-4>
x=$(( (a + 1) * 2 - 3 ))
y=$(( a + 1 * 2 - 3 ))
turtle_new t "$x" "$y"
前に進む "$t"`,
  },
  bashModuloChain: {
    title: '変数を使おう(8)',
    program: `x=<0-5>
y=$(( x * 4 + 3 ))
z=$(( y * 3 - x * 2 ))
x=$(( (z / 5 + x) % 7 ))
y=$(( (x * 2 + y) % 6 ))
turtle_new t "$x" "$y"
前に進む "$t"`,
  },
  bashChallengeI2SnapshotCoordinates: {
    title: '写してから変える座標',
    program: `x=<0-4>
y=$x
(( x += 2 ))
turtle_new t "$x" "$y"
前に進む "$t"
左を向く "$t"
前に進む "$t"
後に戻る "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.variables,
  },
  bashChallengeI2CoordinateExchange: {
    title: '座標を入れ替える',
    program: `x=<0-4>
y=<2-6>
saved=$x
x=$y
y=$saved
turtle_new t "$x" "$y"
前に進む "$t"
左を向く "$t"
前に進む "$t"
前に進む "$t"`,
    generation: generation.variables,
  },
  bashChallengeI2OverwrittenCandidate: {
    title: '上書きの前に残した値',
    program: `n=<2-5>
saved=$(( n + 1 ))
(( n *= 2 ))
n=$(( saved - 2 ))
turtle_new t "$n" "$saved"
右を向く "$t"
前に進む "$t"
左を向く "$t"
前に進む "$t"
後に戻る "$t"`,
    generation: generation.variables,
  },
  bashChallengeI2ConstructionSnapshot: {
    title: '作った後の座標',
    program: `x=<0-3>
y=<0-5>
turtle_new t "$x" "$y"
(( x += 2 ))
y=$x
前に進む "$t"
右を向く "$t"
前に進む "$t"
turtle_new u "$x" "$y"
前に進む "$u"`,
    generation: generation.variables,
  },
  bashChallengeI2DependencyDiamond: {
    title: '合流する計算',
    program: `base=<2-5>
left=$(( base + 1 ))
right=$(( base * 2 ))
x=$(( right - left ))
y=$(( right / base ))
turtle_new t "$x" "$y"
前に進む "$t"
右を向く "$t"
前に進む "$t"
後に戻る "$t"`,
    generation: generation.variables,
  },
  bashChallengeI2DivisionTiming: {
    title: '割る順番',
    program: `n=<3-9>
x=$(( n / 2 ))
(( x += 1 ))
y=$(( (n + 1) / 2 ))
turtle_new t "$x" "$y"
左を向く "$t"
前に進む "$t"
右を向く "$t"
前に進む "$t"
後に戻る "$t"`,
    generation: generation.variables,
  },
  bashChallengeI2CompoundDependency: {
    title: '更新した値を使う',
    program: `x=<1-4>
y=<6-9>
(( x += 2 ))
(( y -= x ))
(( x-- ))
turtle_new t "$x" "$y"
前に進む "$t"
右を向く "$t"
前に進む "$t"`,
    generation: generation.variables,
  },
} satisfies Record<string, Problem>;
