import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  dartArray1: {
    title: 'リストを使おう(1)',
    program: `void main() {
  final t = Turtle(0, 0);
  final list = [<4-7>, <1-4>, <1-4>];
  for (var i = 0; i < list.length; i++) {
    moveSteps(t, list[i]);
    t.turnRight();
  }
}

void moveSteps(Turtle t, int n) {
  for (var i = 0; i < n; i++) {
    t.forward();
  }
}`,
  },
  dartArray4: {
    title: 'リストを使おう(2)',
    program: `void main() {
  final t = Turtle(<0-6>, <0-5>);
  final list = [0, 1, 0, 2, 0];
  for (final command in list) {
    switch (command) {
      case 0:
        t.forward();
      case 1:
        t.turnRight();
      case 2:
        t.turnLeft();
    }
  }
}`,
  },
  dartArray5: {
    title: 'リストを使おう(3)',
    program: `void main() {
  final t = Turtle(<0-6>, <0-4>);
  final list = [0, 1, 0, 2, 3, 0];
  var steps = 1;
  for (final command in list) {
    switch (command) {
      case 0:
        for (var i = 0; i < steps; i++) {
          t.forward();
        }
      case 1:
        t.turnRight();
      case 2:
        t.turnLeft();
      case 3:
        steps++;
    }
  }
}`,
  },
  dartListAdd: {
    title: 'リストを使おう(4)',
    program: `void main() {
  final list = <int>[];
  for (var i = <2-5>; i > 0; i--) {
    list.add(i);
  }
  final t = Turtle(<0-3>, <0-3>);
  for (final n in list) {
    for (var i = 0; i < n; i++) {
      t.forward();
    }
    t.turnRight();
  }
}`,
  },
  dartString1: {
    title: '文字列を使おう(1)',
    program: `void main() {
  final t = Turtle(<0-6>, <0-5>);
  final s = 'frflf';
  for (var i = 0; i < s.length; i++) {
    switch (s[i]) {
      case 'f':
        t.forward();
      case 'r':
        t.turnRight();
      case 'l':
        t.turnLeft();
    }
  }
}`,
  },
  dartString3: {
    title: '文字列を使おう(2)',
    program: `void main() {
  final t = Turtle(<0-6>, <0-5>);
  final s = 'ffbrf';
  // s.split('') は、s を1文字ずつに分けたリストを返す。
  for (final ch in s.split('')) {
    switch (ch) {
      case 'f':
        t.forward();
      case 'b':
        t.backward();
      default:
        t.turnRight();
    }
  }
}`,
  },
  dartString4: {
    title: '文字列を使おう(3)',
    program: `void main() {
  final t = Turtle(<0-4>, <0-6>);
  final commands = ['ri', 'aa', 'fo'];
  for (final command in commands) {
    t.forward();
    parse(t, command);
  }
}

void parse(Turtle t, String c) {
  if (c == 'fo') {
    t.forward();
  } else if (c == 'ri') {
    t.turnRight();
  }
}`,
  },
  dartString5: {
    title: '文字列を使おう(4)',
    program: `void main() {
  final t = Turtle(<0-5>, <0-4>);
  final commands = ['ri', 'add', 'fo', 'add', 'le', 'fo'];
  var x = 0;
  for (final command in commands) {
    parse(t, command, x);
    if (command == 'add') {
      x++;
    }
  }
}

void parse(Turtle t, String c, int x) {
  if (c == 'fo') {
    moveSteps(t, x);
  } else if (c == 'ri') {
    t.turnRight();
  } else if (c == 'le') {
    t.turnLeft();
  }
}

void moveSteps(Turtle t, int n) {
  for (var i = 0; i < n; i++) {
    t.forward();
  }
}`,
  },
  dartChallengeI8ReverseArray: {
    title: '後ろから読むリスト',
    program: `void main() {
  final values = [1, <1-3>, <3-6>];
  var x = 0;
  for (var i = values.length - 1; i >= 1; i--) {
    x = values[i] - x;
  }
  final t = Turtle(x + 4, <0-6>);
  t.forward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeI8MutateBeforeRead: {
    title: '書き換えてから読む',
    program: `void main() {
  final values = [1, <1-4>];
  values[0] = values[1] - 1;
  var total = 0;
  for (var i = 0; i < values.length; i++) {
    total += values[i];
  }
  final t = Turtle(total, <0-6>);
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeI8AdjacentComparison: {
    title: '隣の値を比べる',
    program: `void main() {
  final t = Turtle(<1-5>, <0-6>);
  final values = [1, 3, 2];
  for (var i = 0; i < values.length - 1; i++) {
    if (values[i] < values[i + 1]) {
      t.turnRight();
    }
    t.forward();
  }
  t.turnLeft();
  t.forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeI8FirstMatch: {
    title: '最初に見つかる番号',
    program: `void main() {
  final values = [2, 4, 4];
  var found = 0;
  for (var i = 0; i < values.length; i++) {
    if (values[i] == 4) {
      found = i;
      break;
    }
  }
  final t = Turtle(found, <0-6>);
  t.forward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeI8CopiedElement: {
    title: '要素の値を写す',
    program: `void main() {
  final values = [<1-5>, 3];
  var copied = values[0];
  copied++;
  final x = values[0];
  final y = copied;
  final t = Turtle(x, y);
  t.forward();
  t.turnLeft();
  t.forward();
  t.backward();
}`,
    generation: generation.arrays,
  },
  dartChallengeI8CharacterCount: {
    title: '文字を数える',
    program: `void main() {
  final text = 'aba';
  var count = 0;
  for (var i = 0; i < text.length; i++) {
    if (text[i] == 'a') {
      count++;
    }
  }
  final t = Turtle(count, <0-6>);
  t.forward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeI8WordLengths: {
    title: '単語の長さの合計',
    program: `void main() {
  final words = ['go', 'up'];
  var total = 0;
  for (final word in words) {
    total += word.length;
  }
  final t = Turtle(total, <0-6>);
  t.forward();
  t.turnLeft();
  t.forward();
}`,
    generation: generation.arrays,
  },
  dartChallengeI8DelimiterStop: {
    title: '区切りの前まで数える',
    program: `void main() {
  final text = 'ab|c';
  var count = 0;
  for (var i = 0; i < text.length; i++) {
    if (text[i] == '|') {
      break;
    }
    count++;
  }
  final t = Turtle(count, <0-6>);
  t.forward();
  t.turnRight();
  t.forward();
}`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
