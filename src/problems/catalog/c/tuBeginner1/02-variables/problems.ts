import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cSquare1: {
    title: '図形を描こう(1)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-6>, <0-6>);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  return 0;
}`,
  },
  cSquare3: {
    title: '図形を描こう(2)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<1-7>, <0-6>);
  前に進む(亀);
  左を向く(亀);
  前に進む(亀);
  左を向く(亀);
  前に進む(亀);
  左を向く(亀);
  前に進む(亀);
  return 0;
}`,
  },
  cSquare4: {
    title: '図形を描こう(3)',
    program: `int main(void) {
  Turtle *亀 = new_turtle(<0-5>, <0-5>);
  前に進む(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  右を向く(亀);
  前に進む(亀);
  前に進む(亀);
  return 0;
}`,
  },
  cVariable: {
    title: '変数を使おう(1)',
    program: `int main(void) {
  int x = <1-6>;
  Turtle *亀 = new_turtle(x, <0-6>);
  前に進む(亀);
  return 0;
}`,
  },
  cVariable2: {
    title: '変数を使おう(2)',
    program: `int main(void) {
  int a = <2-7>;
  a = a - 1;
  Turtle *亀 = new_turtle(<0-7>, a);
  前に進む(亀);
  return 0;
}`,
  },
  cVariable3: {
    title: '変数を使おう(3)',
    program: `int main(void) {
  int x = <0-4>;
  x = x + 1;
  int y = x + 1;
  Turtle *亀 = new_turtle(x, y);
  前に進む(亀);
  return 0;
}`,
  },
  cVariable4: {
    title: '変数を使おう(4)',
    program: `int main(void) {
  int b = <1-5>;
  b++;
  int a = b - 2;
  Turtle *亀 = new_turtle(a + 1, b);
  前に進む(亀);
  return 0;
}`,
  },
  cVariable5: {
    title: '変数を使おう(5)',
    program: `int main(void) {
  int x = <1-5>;
  x--;
  int y = x * 2;
  y /= 3;
  Turtle *亀 = new_turtle(x + 1, y + 1);
  前に進む(亀);
  return 0;
}`,
  },
  cVariable6: {
    title: '変数を使おう(6)',
    program: `int main(void) {
  int a = <1-4>;
  int b = a * 2;
  int c = b - 2;
  Turtle *亀 = new_turtle(b, c);
  前に進む(亀);
  return 0;
}`,
  },
  cVariable7: {
    title: '変数を使おう(7)',
    program: `int main(void) {
  int x = <0-3>;
  int y = (x * 2) + 1;
  int z = (y * 2) + (x / 2);
  x = z / 3;
  Turtle *亀 = new_turtle(x, y);
  前に進む(亀);
  return 0;
}`,
  },
  cVariable8: {
    title: '変数を使おう(8)',
    program: `int main(void) {
  int x = <0-3>;
  int y = (x * 3) + 2;
  int z = (y * 2) - (x * 3);
  x = (z / 4) % 7;
  y = (x + y) % 7;
  Turtle *亀 = new_turtle(x, y);
  後に戻る(亀);
  return 0;
}`,
  },
  cVariable10: {
    title: '変数を使おう(9)',
    program: `int main(void) {
  int x = <0-3>;
  int y = (x * 5) + 4;
  int z = (y * 2) - (x * 3);
  int w = (z + x) % 5;
  x = ((z / 6) + w) % 7;
  y = ((x * 3) + y) % 7;
  Turtle *亀 = new_turtle(x, y);
  前に進む(亀);
  return 0;
}`,
  },
  cChallengeI2SnapshotCoordinates: {
    title: '写してから変える座標',
    program: `int main(void) {
  int x = <0-4>;
  int y = x;
  x += 2;
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  後に戻る(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.variables,
  },
  cChallengeI2CoordinateExchange: {
    title: '座標を入れ替える',
    program: `int main(void) {
  int x = <0-3>;
  int y = <3-6>;
  int saved = x;
  x = y;
  y = saved;
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.variables,
  },
  cChallengeI2OverwrittenCandidate: {
    title: '残された候補',
    program: `int main(void) {
  int candidate = <2-5>;
  int saved = candidate + 1;
  candidate *= 2;
  candidate = saved - 2;
  Turtle *t = new_turtle(candidate, saved);
  右を向く(t);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  後に戻る(t);
  return 0;
}`,
    generation: generation.variables,
  },
  cChallengeI2RemainderSplit: {
    title: '商と余りの座標',
    program: `int main(void) {
  int total = <9-15>;
  int x = total / 3;
  int y = total % 3;
  total -= x;
  Turtle *t = new_turtle(x, y);
  左を向く(t);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.variables,
  },
  cChallengeI2ConstructionSnapshot: {
    title: '作った後の座標',
    program: `int main(void) {
  int x = <1-4>;
  int y = <0-3>;
  Turtle *t = new_turtle(x, y);
  x += 2;
  y = x;
  前に進む(t);
  右を向く(t);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.variables,
  },
  cChallengeI2DependencyDiamond: {
    title: '合流する計算',
    program: `int main(void) {
  int base = <2-5>;
  int left = base + 1;
  int right = base * 2;
  int x = right - left;
  int y = right / base;
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  後に戻る(t);
  return 0;
}`,
    generation: generation.variables,
  },
  cChallengeI2SequentialAssignment: {
    title: '順に代入する座標',
    program: `int main(void) {
  int x = <0-4>;
  int y = <2-6>;
  x = y - 1;
  y = x + 1;
  Turtle *t = new_turtle(x, y);
  右を向く(t);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  左を向く(t);
  return 0;
}`,
    generation: generation.variables,
  },
  cChallengeI2DivisionTiming: {
    title: '割る順番',
    program: `int main(void) {
  int n = <3-9>;
  int x = n / 2;
  x += 1;
  int y = (n + 1) / 2;
  Turtle *t = new_turtle(x, y);
  左を向く(t);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  後に戻る(t);
  return 0;
}`,
    generation: generation.variables,
  },
  cChallengeI2CompoundDependency: {
    title: '更新した値を使う',
    program: `int main(void) {
  int x = <0-3>;
  int y = <5-7>;
  x += 2;
  y -= x;
  x--;
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.variables,
  },
} satisfies Record<string, Problem>;
