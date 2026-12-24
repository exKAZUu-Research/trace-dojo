import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartSquare1: {
    title: '図形を描こう(1)',
    program: `void main() {
  final t = Turtle(<0-6>, <0-6>);
  t.forward();
  t.turnRight();
  t.forward();
  t.turnRight();
  t.forward();
}`,
  },
  dartSquare4: {
    title: '図形を描こう(2)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-5>);
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
}`,
  },
  dartBackwardSide: {
    title: '図形を描こう(3)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-5>);
  t.forward();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
  t.turnLeft();
  t.backward();
  t.backward();
}`,
  },
  dartVariable: {
    title: '変数を使おう(1)',
    program: `void main() {
  var x = <1-6>;
  final t = Turtle(x, <0-6>);
  t.forward();
}`,
  },
  dartVariable2: {
    title: '変数を使おう(2)',
    program: `void main() {
  var a = <2-7>;
  a = a - 1;
  final t = Turtle(<0-7>, a);
  t.forward();
}`,
  },
  dartVariable3: {
    title: '変数を使おう(3)',
    program: `void main() {
  var x = <0-4>;
  x = x + 1;
  var y = x + 1;
  final t = Turtle(x, y);
  t.forward();
}`,
  },
  dartVariable4: {
    title: '変数を使おう(4)',
    program: `void main() {
  int b = <1-5>;
  b = b + 1;
  int a = b - 2;
  final t = Turtle(a + 1, b);
  t.forward();
}`,
  },
  dartVariable5: {
    title: '変数を使おう(5)',
    program: `void main() {
  var x = <1-5>;
  x--;
  var y = x * 2;
  y ~/= 3; // ~/ は割り算の商（整数）を求める。
  final t = Turtle(x + 1, y + 1);
  t.forward();
}`,
  },
  dartVariable6: {
    title: '変数を使おう(6)',
    program: `void main() {
  final a = <1-4>;
  final b = a * 2;
  final c = b - 2;
  final t = Turtle(b, c);
  t.forward();
}`,
  },
  dartVariable7: {
    title: '変数を使おう(7)',
    program: `void main() {
  var x = <0-3>;
  final y = (x * 2) + 1;
  final z = (y * 2) + (x ~/ 2);
  x = z ~/ 3;
  final t = Turtle(x, y);
  t.forward();
}`,
  },
  dartVariable8: {
    title: '変数を使おう(8)',
    program: `void main() {
  var x = <0-3>;
  var y = (x * 3) + 2;
  final z = (y * 2) - (x * 3);
  x = (z ~/ 4) % 7;
  y = (x + y) % 7;
  final t = Turtle(x, y);
  t.backward();
}`,
  },
  dartVariable10: {
    title: '変数を使おう(9)',
    program: `void main() {
  var x = <0-3>;
  var y = (x * 5) + 4;
  final z = (y * 2) - (x * 3);
  final w = (z + x) % 5;
  x = ((z ~/ 6) + w) % 7;
  y = ((x * 3) + y) % 7;
  final t = Turtle(x, y);
  t.forward();
}`,
  },
  dartChallengeI2SnapshotCoordinates: {
    title: '写してから変える変数',
    program: `void main() {
  var x = <1-5>;
  final y = x;
  x += 2;
  final t = Turtle(x, y);
  t.forward();
  t.turnLeft();
  t.forward();
  t.backward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.variables,
  },
  dartChallengeI2CoordinateExchange: {
    title: '二つの値を入れ替える',
    program: `void main() {
  var x = <0-4>;
  var y = <2-7>;
  final saved = x;
  x = y;
  y = saved;
  final t = Turtle(x, y);
  t.forward();
  t.turnLeft();
  t.forward();
  t.forward();
}`,
    generation: generation.variables,
  },
  dartChallengeI2OverwrittenCandidate: {
    title: '上書きされて残らない計算',
    program: `void main() {
  var candidate = <1-5>;
  final saved = candidate + 1;
  candidate *= 2;
  candidate = saved - 2;
  final t = Turtle(candidate, saved);
  t.turnRight();
  t.forward();
  t.turnLeft();
  t.forward();
  t.backward();
}`,
    generation: generation.variables,
  },
  dartChallengeI2RemainderSplit: {
    title: '商と余りに分ける',
    program: `void main() {
  final total = <7-20>;
  final x = total ~/ 4;
  final y = total % 4;
  final t = Turtle(x, y);
  t.turnLeft();
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
}`,
    generation: generation.variables,
  },
  dartChallengeI2ConstructionSnapshot: {
    title: '亀を作った後の変数',
    program: `void main() {
  var x = <0-4>;
  var y = <0-4>;
  final t = Turtle(x, y);
  x += 2;
  y = x;
  t.forward();
  t.turnRight();
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.variables,
  },
  dartChallengeI2DependencyDiamond: {
    title: '分かれて合流する計算',
    program: `void main() {
  final base = <2-6>;
  final left = base + 1;
  final right = base * 2;
  final x = right - left;
  final y = right ~/ base;
  final t = Turtle(x, y);
  t.forward();
  t.turnRight();
  t.forward();
  t.backward();
}`,
    generation: generation.variables,
  },
  dartChallengeI2DivisionTiming: {
    title: '割るのが先か、足すのが先か',
    program: `void main() {
  final n = <3-10>;
  var x = n ~/ 2;
  x += 1;
  final y = (n + 1) ~/ 2;
  final t = Turtle(x, y);
  t.turnLeft();
  t.forward();
  t.turnRight();
  t.forward();
  t.backward();
}`,
    generation: generation.variables,
  },
  dartChallengeI2CompoundDependency: {
    title: '増えた値で減らす',
    program: `void main() {
  var x = <0-3>;
  var y = <4-7>;
  x += 2;
  y -= x;
  x--;
  final t = Turtle(x, y);
  t.forward();
  t.turnRight();
  t.forward();
  t.forward();
}`,
    generation: generation.variables,
  },
} satisfies Record<string, Problem>;
