import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartMultiObject1: {
    title: '複数のオブジェクトを使おう(1)',
    program: `void main() {
  final t1 = Turtle(<0-2>, <0-5>);
  final t2 = Turtle(<3-6>, <0-5>);
  t1.forward();
  t1.turnRight();
  t2.forward();
  t2.turnLeft();
  t2.forward();
}`,
  },
  dartMultiObject4: {
    title: '複数のオブジェクトを使おう(2)',
    program: `void main() {
  final t1 = Turtle(<0-2>, <0-4>);
  final t2 = Turtle(6, <3-7>);
  t2.turnLeft();
  t2.turnLeft();
  for (var i = 0; i < <3-6>; i++) {
    t1.forward();
    t2.forward();
    if (i % 2 == 0) {
      t1.turnRight();
      t2.turnRight();
    } else {
      t1.turnLeft();
      t2.turnLeft();
    }
  }
}`,
  },
  dartMultiObject5: {
    title: '複数のオブジェクトを使おう(3)',
    program: `void main() {
  final t1 = Turtle(0, 3);
  final t2 = Turtle(<4-7>, 3);
  final t3 = Turtle(<0-3>, 0);
  t2.turnLeft();
  t3.turnLeft();
  t1.turnRight();
  for (var i = 0; i < 3; i++) {
    while (t1.canMoveForward()) {
      t1.forward();
    }
    t1.turnRight();
  }
}`,
  },
  dartMultiObject6: {
    title: '複数のオブジェクトを使おう(4)',
    program: `void main() {
  final turtles = [Turtle(<0-2>, 0), Turtle(<2-4>, 0), Turtle(<4-7>, 0)];
  for (var i = 0; i < 3; i++) {
    for (var j = 0; j < turtles.length; j++) {
      moveSteps(turtles[j], j);
    }
  }
}

void moveSteps(Turtle t, int n) { // atomic
  for (var i = 0; i < n; i++) {
    t.forward();
  }
}`,
  },
  dartGarbageCollection1: {
    title: 'ガベージコレクション(1)',
    program: `void main() {
  final t1 = Turtle(<0-2>, <0-5>);
  t1.forward();
  t1.turnRight();
  var t2 = Turtle(<3-6>, <0-6>);
  t2.forward();
  // ガベージコレクションで亀が消えることとする。
  t2 = t1;
  t2.forward();
}`,
  },
  dartGarbageCollection2: {
    title: 'ガベージコレクション(2)',
    program: `void main() {
  final t1 = Turtle(<0-2>, <0-3>);
  var t2 = Turtle(<2-4>, <0-3>);
  var t3 = Turtle(<4-7>, <0-3>);
  t1.forward();
  t2.forward();
  t3.forward();
  // ガベージコレクションで亀が消えることとする。
  t2 = t1;
  // ガベージコレクションで亀が消えることとする。
  t3 = t2;
  t3.forward();
  t2.forward();
  t1.forward();
}`,
  },
  dartGarbageCollection3: {
    title: 'ガベージコレクション(3)',
    program: `void main() {
  final turtles = [Turtle(<0-2>, 3), Turtle(2, <4-7>)];
  for (var i = 0; i < turtles.length; i++) {
    turnRightTimes(turtles[i], i);
    moveSteps(turtles[i], 3);
  }
  // ガベージコレクションで亀が消えることとする。
  turtles[0] = Turtle(<4-7>, 3);
  // ガベージコレクションで亀が消えることとする。
  turtles[1] = Turtle(3, <0-3>);
  for (var i = 0; i < turtles.length; i++) {
    turnRightTimes(turtles[i], i);
    moveSteps(turtles[i], 3);
  }
}

void moveSteps(Turtle t, int n) { // atomic
  for (var i = 0; i < n; i++) {
    t.forward();
  }
}

void turnRightTimes(Turtle t, int n) { // atomic
  for (var i = 0; i < n; i++) {
    t.turnRight();
  }
}`,
  },
  dartGarbageCollection4: {
    title: 'ガベージコレクション(4)',
    program: `void main() {
  // Turtle? は、亀か null のどちらかを入れられる型。
  final turtles = <Turtle?>[];
  for (var i = 0; i < 5; i++) {
    turtles.add(Turtle(i + <0-3>, <0-3>));
  }
  for (var i = 0; i < turtles.length - 1; i++) {
    // null は、何も参照していないことを示す特別な値。
    // ガベージコレクションで亀が消えることとする。
    turtles[i] = null;
    for (final t in turtles) {
      if (t != null) {
        t.forward();
      }
    }
  }
}`,
  },
  dartGarbageCollection5: {
    title: 'ガベージコレクション(5)',
    program: `void main() {
  drawLine(1, <0-3>, 1, <2-6>);
  drawLine(<3-6>, 6, 2, <2-5>);
  final t = Turtle(3, 3);
  t.forward();
}

void drawLine(int x, int y, int direction, int length) {
  final t = Turtle(x, y);
  for (var i = 0; i < direction; i++) {
    t.turnRight();
  }
  for (var i = 0; i < length - 1; i++) {
    t.forward();
  }
  // drawLine 関数が終わると変数 t はなくなり、亀も消えることとする。
}`,
  },
  dartGarbageCollectionLoop: {
    title: 'ガベージコレクション(6)',
    program: `void main() {
  final last = Turtle(<4-7>, <0-6>);
  for (var i = 0; i < 3; i++) {
    final t = Turtle(i, <1-5>);
    for (var j = 0; j < i; j++) {
      t.forward();
    }
    // 1回分が終わるたびに変数 t はなくなり、亀も消えることとする。
  }
  last.forward();
}`,
  },
  dartChallengeII1SharedHeading: {
    title: '同じ亀を指す二つの名前',
    program: `void main() {
  final first = Turtle(<0-2>, <1-5>);
  final alias = first;
  final other = Turtle(<4-7>, <0-7>);
  first.forward();
  alias.turnRight();
  first.forward();
  other.turnLeft();
  other.forward();
  alias.backward();
  first.turnLeft();
  alias.forward();
  other.backward();
}`,
    generation: generation.arrays,
  },
  dartChallengeII1SwapHandles: {
    title: '名前を交換した後',
    program: `void main() {
  var left = Turtle(<0-2>, <0-3>);
  var right = Turtle(<3-5>, <4-6>);
  final saved = left;
  left = right;
  right = saved;
  left.turnRight();
  left.forward();
  right.forward();
  left.turnLeft();
  right.turnRight();
  left.forward();
  right.forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeII1ReplaceSlot: {
    title: '入れ替えた要素と残った別名',
    program: `void main() {
  final old = Turtle(<0-2>, <0-6>);
  final replacement = Turtle(<4-6>, <0-6>);
  final slots = [old, replacement];
  final held = slots[0];
  slots[0] = replacement;
  held.forward();
  slots[0].turnLeft();
  slots[0].forward();
  held.turnRight();
  old.forward();
  replacement.turnRight();
  slots[1].forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeII1BlockedLane: {
    title: '隣の亀が動くと通れる',
    program: `void main() {
  final x = <1-6>;
  final walker = Turtle(x, 2);
  final blocker = Turtle(x, 3);
  if (walker.canMoveForward()) {
    walker.forward();
  }
  blocker.turnRight();
  blocker.forward();
  if (walker.canMoveForward()) {
    walker.forward();
  }
  walker.turnLeft();
  walker.forward();
  blocker.turnLeft();
  blocker.forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeII1RepeatedEntry: {
    title: '同じ亀が二つの要素にある',
    program: `void main() {
  final shared = Turtle(<0-2>, <1-6>);
  final separate = Turtle(<4-7>, <0-6>);
  final turns = [shared, shared, separate];
  turns[0].turnRight();
  turns[1].turnRight();
  shared.forward();
  turns[2].turnLeft();
  separate.forward();
  turns[0].turnLeft();
  shared.forward();
  separate.turnRight();
  separate.forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeII1ParameterRebind: {
    title: '引数に別の亀を代入する',
    program: `void main() {
  final a = Turtle(<0-2>, <0-6>);
  final b = Turtle(<4-6>, <1-7>);
  shift(a, b);
  a.forward();
  b.backward();
  b.turnLeft();
  b.forward();
}

void shift(Turtle selected, Turtle other) {
  selected.turnRight();
  selected = other;
  selected.turnLeft();
  selected.forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeII1KeepOriginal: {
    title: '元の亀を残して新しい亀へ',
    program: `void main() {
  var current = Turtle(<0-2>, <0-5>);
  final original = current;
  current.forward();
  current = Turtle(<4-6>, <0-6>);
  current.turnLeft();
  current.forward();
  original.turnRight();
  original.forward();
  current.turnRight();
  current.forward();
}`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
