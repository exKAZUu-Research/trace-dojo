const arithmetic = [{ selector: 'arithmeticOperator' }] as const;
const calls = [{ selector: 'call' }] as const;
const returns = [{ selector: 'return' }] as const;
const updates = [{ selector: 'assignmentOperator' }] as const;

const numberChallenge = { fillInBlank: arithmetic, bugFix: arithmetic };
const callChallenge = { fillInBlank: calls, bugFix: calls };
const returnChallenge = { fillInBlank: returns, bugFix: arithmetic };

const makeCounter = `function makeCounter(start) {
  let count = start;
  function next() {
    count++;
    return count;
  }
  return next;
}`;

export const problems = {
  innerFunction: {
    title: '内側の関数から外側の変数を使おう',
    program: `function endpoint(start) {
  function move(steps) {
    const end = start + steps;
    return end;
  }
  const position = move(2);
  return position;
}
const x = endpoint(1);
const 亀 = new Turtle(x, 2);`,
  },
  returnFunction: {
    title: '関数を戻り値として受け取ろう',
    program: `function makeMove(start) {
  function move(steps) {
    const end = start + steps;
    return end;
  }
  return move;
}
const moveFromStart = makeMove(1);
const x = moveFromStart(3);
const 亀 = new Turtle(x, 2);`,
  },
  keepOffsets: {
    title: 'それぞれの関数が覚えた値を追おう',
    program: `function makeMove(start) {
  function move(steps) {
    const end = start + steps;
    return end;
  }
  return move;
}
const fromLeft = makeMove(1);
const fromBottom = makeMove(3);
const x = fromLeft(2);
const y = fromBottom(2);
const 亀 = new Turtle(x, y);`,
  },
  repeatCounter: {
    title: '呼び出すたびに変わる値を追おう',
    program: `${makeCounter}
const next = makeCounter(1);
const x = next();
const y = next();
const 亀 = new Turtle(x, y);`,
  },
  separateCounters: {
    title: '独立した二つのカウンタを使おう',
    program: `${makeCounter}
const horizontal = makeCounter(1);
const vertical = makeCounter(3);
const x = horizontal();
const y = vertical();
const 亀 = new Turtle(x, y);`,
  },
  innerValue: {
    generation: { fillInBlank: arithmetic },
    title: '内側の関数で計算しよう',
    program: `function distance(start) {
  function measure(end) {
    const result = end - start;
    return result;
  }
  return measure(5);
}
const y = distance(2);
const 亀 = new Turtle(1, y);`,
  },
  returnShift: {
    generation: { fillInBlank: returns },
    title: '関数を受け取って使おう',
    program: `function makeShift(offset) {
  function shift(value) {
    const result = value + offset;
    return result;
  }
  return shift;
}
const adjust = makeShift(2);
const x = adjust(3);
const 亀 = new Turtle(x, 1);`,
  },
  keepScale: {
    generation: { fillInBlank: calls },
    title: '覚えた値で計算しよう',
    program: `function makeStep(start, size) {
  let position = start;
  function move() {
    position -= size;
    return position;
  }
  return move;
}
const next = makeStep(6, 2);
const x = next();
const y = next();
const 亀 = new Turtle(x, y);`,
  },
  accumulateSteps: {
    generation: { fillInBlank: updates },
    title: '呼び出しごとの変化を追おう',
    program: `function makeMove(start) {
  let position = start;
  function move(steps) {
    position += steps;
    return position;
  }
  return move;
}
const move = makeMove(1);
const x = move(2);
const y = move(1);
const 亀 = new Turtle(x, y);`,
  },
  chooseCounter: {
    generation: { fillInBlank: calls },
    title: '二つのカウンタを使おう',
    program: `${makeCounter}
const redTeam = makeCounter(2);
const blueTeam = makeCounter(4);
const x = blueTeam();
const y = redTeam();
const 亀 = new Turtle(x, y);`,
  },
  innerCalculation: {
    generation: { bugFix: returns },
    title: '内側の関数で計算しよう',
    program: `function endpoint(start) {
  function shift(value) {
    const result = start + value;
    return result;
  }
  const end = shift(3);
  return end;
}
const y = endpoint(1);
const 亀 = new Turtle(2, y);`,
  },
  storedRate: {
    generation: { bugFix: arithmetic },
    title: '関数を受け取って使おう',
    program: `function makeChange(amount) {
  function change(value) {
    const result = value * amount;
    return result;
  }
  return change;
}
const adjust = makeChange(2);
const x = adjust(3);
const 亀 = new Turtle(x, 4);`,
  },
  chooseOffset: {
    generation: { bugFix: calls },
    title: '覚えた値で計算しよう',
    program: `function makeMove(start, steps) {
  function move() {
    const result = start - steps;
    return result;
  }
  return move;
}
const walk = makeMove(5, 2);
const run = makeMove(6, 1);
const x = walk();
const y = run();
const 亀 = new Turtle(x, y);`,
  },
  updateDistance: {
    generation: { bugFix: arithmetic },
    title: '呼び出しごとの変化を追おう',
    program: `function makeMove(start) {
  let position = start;
  function move(steps) {
    position = position - steps;
    return position;
  }
  return move;
}
const move = makeMove(6);
const x = move(2);
const y = move(1);
const 亀 = new Turtle(x, y);`,
  },
  chooseCountdown: {
    generation: { bugFix: calls },
    title: '二つのカウンタを使おう',
    program: `function makeCountdown(start) {
  let count = start;
  function next() {
    count--;
    return count;
  }
  return next;
}
const home = makeCountdown(5);
const away = makeCountdown(3);
const x = away();
const y = home();
const 亀 = new Turtle(x, y);`,
  },
  enclosedOffset: {
    generation: numberChallenge,
    title: '関数の中で値を使おう',
    program: `function position(start) {
  function advance(step) {
    const result = start + step;
    return result;
  }
  return advance(2);
}
const x = position(3);
const 亀 = new Turtle(x, 2);`,
  },
  storedScale: {
    generation: returnChallenge,
    title: '二つの値を計算しよう',
    program: `function makeChange(amount) {
  function change(value) {
    const result = value + amount;
    return result;
  }
  return change;
}
const adjust = makeChange(1);
const x = adjust(2);
const y = adjust(4);
const 亀 = new Turtle(x, y);`,
  },
  counterPair: {
    generation: callChallenge,
    title: 'カウンタの値を追おう（1）',
    program: `${makeCounter}
const east = makeCounter(0);
const west = makeCounter(4);
const x = east();
const y = west();
const 亀 = new Turtle(x, y);`,
  },
  sharedBalance: {
    generation: numberChallenge,
    title: '前の値を使って計算しよう',
    program: `function makeAccount(start) {
  let balance = start;
  function change(amount) {
    balance = balance + amount;
    return balance;
  }
  return change;
}
const update = makeAccount(3);
const x = update(1);
const y = update(2);
const 亀 = new Turtle(x, y);`,
  },
  independentSteps: {
    generation: callChallenge,
    title: 'カウンタの値を追おう（2）',
    program: `function makeMove(step) {
  let position = 0;
  function move() {
    position += step;
    return position;
  }
  return move;
}
const walk = makeMove(1);
const run = makeMove(2);
const start = walk();
const x = run();
const y = walk() + start;
const 亀 = new Turtle(x, y);`,
  },
  mapOffset: {
    generation: returnChallenge,
    title: '覚えた値を使って配列を変換しよう',
    program: `function makeShift(offset) {
  function shift(value) {
    const result = value + offset;
    return result;
  }
  return shift;
}
const values = [2, 4];
const adjust = makeShift(2);
const positions = values.map(adjust);
const 亀 = new Turtle(positions[0], positions[1]);`,
  },
  storedLimit: {
    generation: returnChallenge,
    title: '条件を覚えた関数を使おう',
    program: `function makeTest(limit) {
  function check(value) {
    const result = value - limit;
    return result > 0;
  }
  return check;
}
const values = [1, 3, 4];
const check = makeTest(2);
const selected = values.filter(check);
const 亀 = new Turtle(selected.length, 2);`,
  },
  parallelCounters: {
    generation: callChallenge,
    title: 'カウンタを交互に使おう',
    program: `${makeCounter}
const home = makeCounter(0);
const away = makeCounter(1);
const first = home();
const second = away();
const x = home() + first;
const y = away() + second;
const 亀 = new Turtle(x, y);`,
  },
  numberedValues: {
    generation: numberChallenge,
    title: '配列の順に値を更新しよう',
    program: `function makeMove(start) {
  let position = start;
  function move(step) {
    position = position + step;
    return position;
  }
  return move;
}
const move = makeMove(1);
const steps = [1, 2, 1];
const positions = steps.map(move);
const 亀 = new Turtle(positions[1], positions[2]);`,
  },
  twoBalances: {
    generation: callChallenge,
    title: '二つの変化を組み合わせよう',
    program: `function makeScore(points) {
  let score = 0;
  function earn() {
    score += points;
    return score;
  }
  return earn;
}
const goal = makeScore(2);
const bonus = makeScore(1);
const first = goal();
const x = bonus() + first;
const y = goal() + bonus();
const 亀 = new Turtle(x, y);`,
  },
};
