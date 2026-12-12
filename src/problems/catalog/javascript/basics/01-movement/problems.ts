export const problems = {
  forward: {
    title: 'カメを作って一歩進もう',
    program: `const 亀 = new Turtle();
亀.前に進む();`,
  },
  backtrack: {
    title: '二歩進んで一歩戻ろう',
    program: `const 亀 = new Turtle();
亀.前に進む();
亀.前に進む();
亀.後に戻る();`,
  },
  turn: {
    title: 'その場で右を向こう',
    program: `const 亀 = new Turtle();
亀.右を向く();`,
  },
  zigzag: {
    title: '右と左に曲がって進もう',
    program: `const 亀 = new Turtle();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();`,
  },
  square: {
    title: '正方形を描こう',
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
    title: 'まっすぐ三歩進もう',
    program: `const 亀 = new Turtle();
亀.前に進む();
亀.前に進む();
亀.前に進む();`,
  },
  return: {
    title: '出発したマスに戻ろう',
    program: `const 亀 = new Turtle(2, 2);
亀.前に進む();
亀.後に戻る();
亀.後に戻る();
亀.前に進む();`,
  },
  faceSouth: {
    title: 'その場で反対を向こう',
    program: `const 亀 = new Turtle(3, 3);
亀.右を向く();
亀.右を向く();`,
  },
  stepRight: {
    title: '一歩右にずれて先に進もう',
    program: `const 亀 = new Turtle(1, 1);
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();`,
  },
  arch: {
    title: '門の形を描こう',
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
    title: '真ん中から二歩進もう',
    program: `const 亀 = new Turtle(3, 3);
亀.前に進む();
亀.前に進む();`,
  },
  reverse: {
    title: '一歩下がってから二歩進もう',
    program: `const 亀 = new Turtle(2, 3);
亀.後に戻る();
亀.前に進む();
亀.前に進む();`,
  },
  faceLeft: {
    title: '二歩進んで左を向こう',
    program: `const 亀 = new Turtle(3, 1);
亀.前に進む();
亀.前に進む();
亀.左を向く();`,
  },
  stepLeft: {
    title: '左に曲がってから元の向きに戻そう',
    program: `const 亀 = new Turtle(3, 2);
亀.左を向く();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();`,
  },
  stairs: {
    title: '二段の階段を描こう',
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
    title: '縦に長い線を描こう',
    program: `const 亀 = new Turtle(2, 1);
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.前に進む();`,
  },
  retrace: {
    title: '三歩進んで二歩戻ろう',
    program: `const 亀 = new Turtle(3, 1);
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.後に戻る();
亀.後に戻る();`,
  },
  halfTurn: {
    title: '進んだ先で後ろを向こう',
    program: `const 亀 = new Turtle(1, 1);
亀.前に進む();
亀.左を向く();
亀.左を向く();`,
  },
  backwardTurn: {
    title: '右を向いて後ろに進もう',
    program: `const 亀 = new Turtle(3, 2);
亀.右を向く();
亀.後に戻る();
亀.後に戻る();
亀.左を向く();
亀.前に進む();`,
  },
  rectangle: {
    title: '横に長い長方形を描こう',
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
