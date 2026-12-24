import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  cArray1: {
    title: '配列を使おう(1)',
    program: `void N歩前に進める(Turtle *t, int n) {
  for (int i = 0; i < n; i++) {
    前に進む(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-3>);
  int steps[] = {2, <1-4>, 1};
  for (int i = 0; i < 3; i++) {
    N歩前に進める(t, steps[i]);
    右を向く(t);
  }
  return 0;
}`,
  },
  cArray2: {
    title: '配列を使おう(2)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-3>, <0-2>);
  int steps[3] = {0};
  for (int i = 0; i < 3; i++) {
    steps[i] = i + <0-2>;
  }
  for (int i = 2; i >= 0; i--) {
    for (int j = 0; j < steps[i]; j++) {
      前に進む(t);
    }
    右を向く(t);
  }
  return 0;
}`,
  },
  cArray3: {
    title: '配列を使おう(3)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-5>);
  int cmds[] = {0, 1, 0, 2, 0};
  int count = (int)(sizeof(cmds) / sizeof(cmds[0]));
  for (int i = 0; i < count; i++) {
    switch (cmds[i]) {
    case 0:
      前に進む(t);
      break;
    case 1:
      右を向く(t);
      break;
    case 2:
      左を向く(t);
      break;
    }
  }
  return 0;
}`,
  },
  cArray5: {
    title: '配列を使おう(4)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-2>);
  int cmds[] = {0, 3, 0, 1, 0, 2, 0};
  int steps = 1;
  for (int i = 0; i < 7; i++) {
    switch (cmds[i]) {
    case 0:
      for (int j = 0; j < steps; j++) {
        前に進む(t);
      }
      break;
    case 1:
      右を向く(t);
      break;
    case 2:
      左を向く(t);
      break;
    case 3:
      steps++;
      break;
    }
  }
  return 0;
}`,
  },
  cString1: {
    title: '文字列を使おう(1)',
    program: `#include <string.h>

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-5>);
  char s[] = "frflf";
  int length = (int)strlen(s);
  for (int i = 0; i < length; i++) {
    switch (s[i]) {
    case 'f':
      前に進む(t);
      break;
    case 'r':
      右を向く(t);
      break;
    case 'l':
      左を向く(t);
      break;
    }
  }
  return 0;
}`,
  },
  cString2: {
    title: '文字列を使おう(2)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-6>, <0-5>);
  char s[] = "ffbrf";
  for (int i = 0; s[i] != '\\0'; i++) {
    switch (s[i]) {
    case 'f':
      前に進む(t);
      break;
    case 'r':
      右を向く(t);
      break;
    case 'b':
      後に戻る(t);
      break;
    }
  }
  return 0;
}`,
  },
  cString3: {
    title: '文字列を使おう(3)',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-6>);
  char s[] = "ffrf";
  s[1] = 'r';
  s[2] = 'f';
  for (int i = 0; s[i] != '\\0'; i++) {
    if (s[i] == 'f') {
      前に進む(t);
    } else {
      右を向く(t);
    }
  }
  return 0;
}`,
  },
  cString4: {
    title: '文字列を使おう(4)',
    program: `#include <string.h>

void parse(Turtle *t, const char *c) {
  if (strcmp(c, "fo") == 0) {
    前に進む(t);
  } else if (strcmp(c, "ri") == 0) {
    右を向く(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-4>, <0-6>);
  const char *cmds[] = {"ri", "aa", "fo"};
  for (int i = 0; i < 3; i++) {
    前に進む(t);
    parse(t, cmds[i]);
  }
  return 0;
}`,
  },
  cString5: {
    title: '文字列を使おう(5)',
    program: `#include <string.h>

void N歩前に進める(Turtle *t, int n) {
  for (int i = 0; i < n; i++) {
    前に進む(t);
  }
}

void parse(Turtle *t, const char *c, int x) {
  if (strcmp(c, "fo") == 0) {
    N歩前に進める(t, x);
  } else if (strcmp(c, "ri") == 0) {
    右を向く(t);
  } else if (strcmp(c, "le") == 0) {
    左を向く(t);
  }
}

int main(void) {
  Turtle *t = new_turtle(<0-5>, <0-3>);
  const char *cmds[] = {"ri", "add", "fo", "add", "le", "fo", "fo"};
  int x = 0;
  for (int i = 0; i < 7; i++) {
    parse(t, cmds[i], x);
    if (strcmp(cmds[i], "add") == 0) {
      x++;
    }
  }
  return 0;
}`,
  },
  cChallengeI8ReverseArray: {
    title: '後ろから読む配列',
    program: `int main(void) {
  int values[] = {1, <4-7>, 3};
  int x = 0;
  for (int i = 2; i >= 1; i--) {
    x = values[i] - x;
  }
  Turtle *t = new_turtle(x + 2, <0-3>);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeI8MutateBeforeRead: {
    title: '書き換えてから読む',
    program: `int main(void) {
  int values[] = {5, <0-3>};
  values[0] = values[1] + 1;
  int total = 0;
  for (int i = 0; i < 2; i++) {
    total += values[i];
  }
  Turtle *t = new_turtle(total, <0-3>);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeI8AdjacentComparison: {
    title: '隣の値を比べる',
    program: `int main(void) {
  Turtle *t = new_turtle(<0-5>, <1-6>);
  int values[] = {1, 3, 2};
  for (int i = 0; i < 2; i++) {
    if (values[i] < values[i + 1]) {
      右を向く(t);
    }
    前に進む(t);
  }
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeI8FirstMatch: {
    title: '最初の一致を探す',
    program: `int main(void) {
  int values[] = {2, 4, 4};
  int found = 0;
  for (int i = 0; i < 3; i++) {
    if (values[i] == 4) {
      found = i;
      break;
    }
  }
  Turtle *t = new_turtle(found, <1-5>);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeI8CopiedElement: {
    title: '要素のコピー',
    program: `int main(void) {
  int values[] = {<1-5>, 3};
  int copied = values[0];
  copied++;
  int x = values[0];
  int y = copied;
  Turtle *t = new_turtle(x, y);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  後に戻る(t);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeI8CharacterCount: {
    title: '文字を数える',
    program: `int main(void) {
  char text[] = "aba";
  int count = 0;
  for (int i = 0; text[i] != '\\0'; i++) {
    if (text[i] == 'a') {
      count++;
    }
  }
  Turtle *t = new_turtle(count, <0-5>);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeI8ReverseCharacters: {
    title: '文字列を逆に読む',
    program: `#include <string.h>

int main(void) {
  Turtle *t = new_turtle(<1-7>, <0-6>);
  char text[] = "oxo";
  for (int i = (int)strlen(text) - 1; i >= 0; i--) {
    if (text[i] == 'x') {
      左を向く(t);
    } else {
      前に進む(t);
    }
  }
  後に戻る(t);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeI8StringEquality: {
    title: '文字列の一致で選ぶ',
    program: `#include <string.h>

int main(void) {
  char label[] = "east";
  int positions[] = {1, <3-6>};
  int index = 0;
  if (strcmp(label, "east") == 0) {
    index = 1;
  }
  Turtle *t = new_turtle(positions[index], <0-5>);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeI8WordLengths: {
    title: '単語の長さの合計',
    program: `#include <string.h>

int main(void) {
  const char *words[] = {"go", "up"};
  int total = 0;
  for (int i = 0; i < 2; i++) {
    total += (int)strlen(words[i]);
  }
  Turtle *t = new_turtle(total, <1-5>);
  前に進む(t);
  左を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.arrays,
  },
  cChallengeI8DelimiterStop: {
    title: '区切りで止める',
    program: `int main(void) {
  char text[] = "ab|c";
  int count = 0;
  for (int i = 0; text[i] != '\\0'; i++) {
    if (text[i] == '|') {
      break;
    }
    count++;
  }
  Turtle *t = new_turtle(count, <1-5>);
  前に進む(t);
  右を向く(t);
  前に進む(t);
  return 0;
}`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
