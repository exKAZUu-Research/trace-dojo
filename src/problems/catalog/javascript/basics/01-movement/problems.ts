export const problems = {
  forward: {
    title: '亀を動かそう（1）',
    program: `const 亀 = new Turtle();
亀.前に進む();`,
  },
  backtrack: {
    title: '亀を動かそう（2）',
    program: `const 亀 = new Turtle();
亀.前に進む();
亀.前に進む();
亀.後に戻る();`,
  },
  turn: {
    title: '向きを変えよう（1）',
    program: `const 亀 = new Turtle();
亀.右を向く();`,
  },
  zigzag: {
    title: '向きを変えよう（2）',
    program: `const 亀 = new Turtle();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();`,
  },
  square: {
    title: '図形を描こう',
    program: `const 亀 = new Turtle();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();`,
  },
  straight: {
    title: '亀を動かそう（1）',
    program: `const 亀 = new Turtle();
亀.前に進む();
亀.前に進む();
亀.前に進む();`,
  },
  return: {
    title: '亀を動かそう（2）',
    program: `const 亀 = new Turtle(2, 2);
亀.前に進む();
亀.後に戻る();
亀.後に戻る();
亀.前に進む();`,
  },
  faceSouth: {
    title: '亀の向きに注目しよう（1）',
    program: `const 亀 = new Turtle(3, 3);
亀.右を向く();
亀.右を向く();`,
  },
  stepRight: {
    title: '亀の向きに注目しよう（2）',
    program: `const 亀 = new Turtle(1, 1);
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();`,
  },
  arch: {
    title: '図形を描こう',
    program: `const 亀 = new Turtle(1, 1);
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();`,
  },
  advance: {
    title: '亀を動かそう（1）',
    program: `const 亀 = new Turtle(3, 3);
亀.前に進む();
亀.前に進む();`,
  },
  reverse: {
    title: '亀を動かそう（2）',
    program: `const 亀 = new Turtle(2, 3);
亀.後に戻る();
亀.前に進む();
亀.前に進む();`,
  },
  faceLeft: {
    title: '亀の向きに注目しよう（1）',
    program: `const 亀 = new Turtle(3, 1);
亀.前に進む();
亀.前に進む();
亀.左を向く();`,
  },
  stepLeft: {
    title: '亀の向きに注目しよう（2）',
    program: `const 亀 = new Turtle(3, 2);
亀.左を向く();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();`,
  },
  stairs: {
    title: '図形を描こう',
    program: `const 亀 = new Turtle(1, 1);
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();`,
  },
  longLine: {
    title: '亀を動かそう（1）',
    program: `const 亀 = new Turtle(2, 1);
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.前に進む();`,
  },
  retrace: {
    title: '亀を動かそう（2）',
    program: `const 亀 = new Turtle(3, 1);
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.後に戻る();
亀.後に戻る();`,
  },
  halfTurn: {
    title: '亀の向きに注目しよう（1）',
    program: `const 亀 = new Turtle(1, 1);
亀.前に進む();
亀.左を向く();
亀.左を向く();`,
  },
  backwardTurn: {
    title: '亀の向きに注目しよう（2）',
    program: `const 亀 = new Turtle(3, 2);
亀.右を向く();
亀.後に戻る();
亀.後に戻る();
亀.左を向く();
亀.前に進む();`,
  },
  rectangle: {
    title: '図形を描こう',
    program: `const 亀 = new Turtle(1, 2);
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.前に進む();`,
  },
};
