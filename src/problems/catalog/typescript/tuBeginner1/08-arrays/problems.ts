import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  typescriptArray1: {
    title: '配列を使おう(1)',
    program: `function N歩前に進める(亀: Turtle, n: number): void {
  for (let i = 0; i < n; i++) {
    亀.前に進む();
  }
}

const 亀 = new Turtle(<2-5>, 3);
const steps: number[] = [1, <1-3>, <2-4>];
for (let i = 0; i < steps.length; i++) {
  N歩前に進める(亀, steps[i]);
  亀.左を向く();
}`,
  },
  typescriptArray2: {
    title: '配列を使おう(2)',
    program: `const 亀 = new Turtle(<2-5>, 1);
const commands: number[] = [0, 2, 0, 0, 1, 0];
for (let i = 0; i < commands.length; i++) {
  switch (commands[i]) {
    case 0:
      亀.前に進む();
      break;
    case 1:
      亀.右を向く();
      break;
    case 2:
      亀.左を向く();
      break;
  }
}`,
  },
  typescriptArray3: {
    title: '配列を使おう(3)',
    program: `const 亀 = new Turtle(<0-3>, 2);
const commands: number[] = [1, 0, 2, 0, 0];
for (const command of commands) {
  switch (command) {
    case 0:
      亀.前に進む();
      break;
    case 1:
      亀.右を向く();
      break;
    case 2:
      亀.左を向く();
      break;
  }
}`,
  },
  typescriptArray4: {
    title: '配列を使おう(4)',
    program: `const 亀 = new Turtle(<0-4>, 0);
const commands: number[] = [0, 3, 0, 1, 0, 2, 0];
let steps = 1;
for (const command of commands) {
  switch (command) {
    case 0:
      for (let i = 0; i < steps; i++) {
        亀.前に進む();
      }
      break;
    case 1:
      亀.右を向く();
      break;
    case 2:
      亀.左を向く();
      break;
    case 3:
      steps++;
      break;
  }
}`,
  },
  typescriptString1: {
    title: '文字列を使おう(1)',
    program: `const 亀 = new Turtle(<3-6>, 1);
const s = "flffrf";
for (let i = 0; i < s.length; i++) {
  switch (s[i]) {
    case "f":
      亀.前に進む();
      break;
    case "r":
      亀.右を向く();
      break;
    case "l":
      亀.左を向く();
      break;
  }
}`,
  },
  typescriptString2: {
    title: '文字列を使おう(2)',
    program: `const 亀 = new Turtle(<1-4>, 3);
const s = "rffblf";
for (let i = 0; i < s.length; i++) {
  switch (s.charAt(i)) {
    case "f":
      亀.前に進む();
      break;
    case "r":
      亀.右を向く();
      break;
    case "l":
      亀.左を向く();
      break;
    case "b":
      亀.後に戻る();
      break;
  }
}`,
  },
  typescriptString3: {
    title: '文字列を使おう(3)',
    program: `const 亀 = new Turtle(<0-3>, 2);
const s = "frffl";
for (const ch of s) {
  switch (ch) {
    case "f":
      亀.前に進む();
      break;
    case "r":
      亀.右を向く();
      break;
    case "l":
      亀.左を向く();
      break;
  }
}`,
  },
  typescriptString4: {
    title: '文字列を使おう(4)',
    program: `function parse(亀: Turtle, command: string): void {
  if (command === "go") {
    亀.前に進む();
  } else if (command === "left") {
    亀.左を向く();
  }
}

const 亀 = new Turtle(<3-6>, 2);
const commands: string[] = ["left", "stop", "go"];
for (const command of commands) {
  亀.前に進む();
  parse(亀, command);
}`,
  },
  typescriptString5: {
    title: '文字列を使おう(5)',
    program: `function N歩前に進める(亀: Turtle, n: number): void {
  for (let i = 0; i < n; i++) {
    亀.前に進む();
  }
}

function parse(亀: Turtle, command: string, n: number): void {
  if (command === "go") {
    N歩前に進める(亀, n);
  } else if (command === "right") {
    亀.右を向く();
  } else if (command === "left") {
    亀.左を向く();
  }
}

const 亀 = new Turtle(<3-6>, 1);
const commands: string[] = ["go", "add", "left", "go", "add", "right", "go"];
let x = 1;
for (const command of commands) {
  parse(亀, command, x);
  if (command === "add") {
    x++;
  }
}`,
  },
  typescriptChallengeI8BackwardIndex: {
    title: '後ろの要素から引く',
    program: `const values: number[] = [1, 6, 4];
let x = 0;
for (let i = values.length - 1; i >= 1; i--) {
  x = values[i] - x;
}
const 亀 = new Turtle(x, <2-6>);
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.右を向く();`,
    generation: generation.arrays,
  },
  typescriptChallengeI8OverwriteElement: {
    title: '書き換えた要素も足す',
    program: `const values: number[] = [3, 1];
values[1] = values[0] - 1;
let total = 0;
for (let i = 0; i < values.length; i++) {
  total += values[i];
}
const 亀 = new Turtle(total, <1-5>);
亀.後に戻る();
亀.左を向く();
亀.前に進む();
亀.前に進む();`,
    generation: generation.arrays,
  },
  typescriptChallengeI8CompareNext: {
    title: '次の値より大きいとき',
    program: `const 亀 = new Turtle(<2-6>, 3);
const values: number[] = [5, 2, 4];
for (let i = 0; i < values.length - 1; i++) {
  if (values[i] > values[i + 1]) {
    亀.左を向く();
  }
  亀.前に進む();
}
亀.右を向く();
亀.前に進む();
亀.前に進む();`,
    generation: generation.arrays,
  },
  typescriptChallengeI8FindFirst: {
    title: '三が見つかる場所',
    program: `const values: number[] = [1, 5, 3, 3];
let found = 0;
for (let i = 0; i < values.length; i++) {
  if (values[i] === 3) {
    found = i;
    break;
  }
}
const 亀 = new Turtle(found, <2-6>);
亀.後に戻る();
亀.右を向く();`,
    generation: generation.arrays,
  },
  typescriptChallengeI8ElementCopy: {
    title: '写した値だけ増やす',
    program: `const values: number[] = [4, <1-5>];
let copied = values[1];
copied += 2;
const x = values[1];
const y = copied;
const 亀 = new Turtle(x, y);
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.左を向く();`,
    generation: generation.arrays,
  },
  typescriptChallengeI8CountLetters: {
    title: 'moon の o を数える',
    program: `const text = "moon";
let count = 0;
for (const ch of text) {
  if (ch === "o") {
    count++;
  }
}
const 亀 = new Turtle(count, <2-6>);
亀.後に戻る();
亀.右を向く();
亀.前に進む();`,
    generation: generation.arrays,
  },
  typescriptChallengeI8ReversedText: {
    title: '逆さに読む合図',
    program: `const 亀 = new Turtle(<2-6>, 4);
const text = "xxo";
for (let i = text.length - 1; i >= 0; i--) {
  if (text[i] === "o") {
    亀.右を向く();
  } else {
    亀.後に戻る();
  }
}
亀.左を向く();
亀.前に進む();`,
    generation: generation.arrays,
  },
  typescriptChallengeI8DifferentLabel: {
    title: '違う名前なら次の要素',
    program: `const label: string = "west";
const positions: number[] = [5, 2];
let index = 0;
if (label !== "east") {
  index = 1;
}
const 亀 = new Turtle(positions[index], <2-6>);
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.左を向く();`,
    generation: generation.arrays,
  },
  typescriptChallengeI8TotalLength: {
    title: '単語の長さを足す',
    program: `const words: string[] = ["sky", "by"];
let total = 0;
for (const word of words) {
  total += word.length;
}
const 亀 = new Turtle(total, <1-5>);
亀.左を向く();
亀.前に進む();
亀.前に進む();
亀.右を向く();`,
    generation: generation.arrays,
  },
  typescriptChallengeI8UntilComma: {
    title: 'カンマまでの文字数',
    program: `const text = "ab,cd";
let count = 0;
for (const ch of text) {
  if (ch === ",") {
    break;
  }
  count++;
}
const 亀 = new Turtle(count, <2-6>);
亀.後に戻る();
亀.右を向く();
亀.前に進む();`,
    generation: generation.arrays,
  },
} satisfies Record<string, Problem>;
