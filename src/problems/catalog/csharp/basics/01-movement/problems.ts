// code-gauge-allow-file duplicateLines -- Each language owns its opening Turtle exercises so their programs and seeded edit sites can evolve independently.
const calls = [{ selector: 'call' }] as const;

const challengeGeneration = { fillInBlank: calls, bugFix: calls };

export const problems = {
  forward: {
    title: '亀を動かそう（1）',
    program: `Turtle 亀 = new Turtle();
亀.前に進む();`,
  },
  backtrack: {
    title: '亀を動かそう（2）',
    program: `Turtle 亀 = new Turtle();
亀.前に進む();
亀.前に進む();
亀.後に戻る();`,
  },
  turn: {
    title: '向きを変えよう（1）',
    program: `Turtle 亀 = new Turtle();
亀.右を向く();`,
  },
  zigzag: {
    title: '向きを変えよう（2）',
    program: `Turtle 亀 = new Turtle(1, 1);
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();`,
  },
  square: {
    title: '図形を描こう',
    program: `Turtle 亀 = new Turtle();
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
    generation: { fillInBlank: calls },
    title: '亀を動かそう（1）',
    program: `Turtle 亀 = new Turtle();
亀.前に進む();
亀.前に進む();
亀.前に進む();`,
  },
  return: {
    generation: { fillInBlank: calls },
    title: '亀を動かそう（2）',
    program: `Turtle 亀 = new Turtle(2, 2);
亀.前に進む();
亀.後に戻る();
亀.後に戻る();
亀.前に進む();`,
  },
  faceSouth: {
    generation: { fillInBlank: calls },
    title: '亀の向きに注目しよう（1）',
    program: `Turtle 亀 = new Turtle(3, 3);
亀.右を向く();
亀.右を向く();`,
  },
  stepRight: {
    generation: { fillInBlank: calls },
    title: '亀の向きに注目しよう（2）',
    program: `Turtle 亀 = new Turtle(1, 1);
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();`,
  },
  arch: {
    generation: { fillInBlank: calls },
    title: '図形を描こう',
    program: `Turtle 亀 = new Turtle(1, 1);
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
    generation: { bugFix: calls },
    title: '亀を動かそう（1）',
    program: `Turtle 亀 = new Turtle(3, 3);
亀.前に進む();
亀.前に進む();`,
  },
  reverse: {
    generation: { bugFix: calls },
    title: '亀を動かそう（2）',
    program: `Turtle 亀 = new Turtle(2, 3);
亀.後に戻る();
亀.前に進む();
亀.前に進む();`,
  },
  faceLeft: {
    generation: { bugFix: calls },
    title: '亀の向きに注目しよう（1）',
    program: `Turtle 亀 = new Turtle(3, 1);
亀.前に進む();
亀.前に進む();
亀.左を向く();`,
  },
  stepLeft: {
    generation: { bugFix: calls },
    title: '亀の向きに注目しよう（2）',
    program: `Turtle 亀 = new Turtle(3, 2);
亀.左を向く();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();`,
  },
  stairs: {
    generation: { bugFix: calls },
    title: '図形を描こう',
    program: `Turtle 亀 = new Turtle(1, 1);
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.右を向く();
亀.前に進む();`,
  },
  longLine: {
    generation: challengeGeneration,
    title: '亀を動かそう（1）',
    program: `Turtle 亀 = new Turtle(2, 1);
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.前に進む();`,
  },
  retrace: {
    generation: challengeGeneration,
    title: '亀を動かそう（2）',
    program: `Turtle 亀 = new Turtle(3, 1);
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.後に戻る();
亀.後に戻る();`,
  },
  halfTurn: {
    generation: challengeGeneration,
    title: '亀の向きに注目しよう（1）',
    program: `Turtle 亀 = new Turtle(1, 1);
亀.前に進む();
亀.左を向く();
亀.左を向く();`,
  },
  backwardTurn: {
    generation: challengeGeneration,
    title: '亀の向きに注目しよう（2）',
    program: `Turtle 亀 = new Turtle(3, 2);
亀.右を向く();
亀.後に戻る();
亀.後に戻る();
亀.左を向く();
亀.前に進む();`,
  },
  reverseCorner: {
    generation: challengeGeneration,
    title: '亀の通り道を追おう（1）',
    program: `Turtle 亀 = new Turtle(3, 1);
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.後に戻る();
亀.後に戻る();
亀.左を向く();
亀.前に進む();`,
  },
  offsetPath: {
    generation: challengeGeneration,
    title: '亀の通り道を追おう（2）',
    program: `Turtle 亀 = new Turtle(4, 1);
亀.前に進む();
亀.左を向く();
亀.前に進む();
亀.前に進む();
亀.右を向く();
亀.前に進む();
亀.右を向く();
亀.後に戻る();
亀.後に戻る();`,
  },
  retraceBranch: {
    generation: challengeGeneration,
    title: '亀の通り道を追おう（3）',
    program: `Turtle 亀 = new Turtle(2, 1);
亀.前に進む();
亀.前に進む();
亀.前に進む();
亀.後に戻る();
亀.後に戻る();
亀.右を向く();
亀.前に進む();
亀.前に進む();
亀.後に戻る();
亀.左を向く();
亀.前に進む();`,
  },
  rectangle: {
    generation: challengeGeneration,
    title: '図形を描こう',
    program: `Turtle 亀 = new Turtle(1, 2);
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
  crossing: {
    generation: challengeGeneration,
    title: '亀の通り道を追おう（4）',
    program: `Turtle 亀 = new Turtle(1, 2);
亀.前に進む();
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
亀.前に進む();
亀.前に進む();`,
  },
  twoPaths: {
    generation: challengeGeneration,
    title: 'それぞれの亀の動きを追おう',
    program: `Turtle 亀1 = new Turtle(1, 2);
Turtle 亀2 = new Turtle(4, 1);
亀1.前に進む();
亀2.前に進む();
亀1.右を向く();
亀2.前に進む();
亀1.前に進む();
亀2.左を向く();
亀1.前に進む();
亀1.左を向く();
亀1.前に進む();
亀2.前に進む();
亀2.前に進む();
亀2.右を向く();
亀2.後に戻る();`,
  },
} as const;
