import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustMultiObject1: {
    title: '複数の亀を使おう(1)',
    program: `fn main() {
    let mut t1 = Turtle::new(<0-3>, <0-3>);
    let mut t2 = Turtle::new(<4-6>, <3-6>);
    t1.前に進む();
    t1.右を向く();
    t2.前に進む();
    t2.左を向く();
}`,
  },
  rustMultiObject4: {
    title: '複数の亀を使おう(2)',
    program: `fn main() {
    let mut t1 = Turtle::new(0, <5-7>);
    let mut t2 = Turtle::new(6, <0-2>);
    t1.右を向く();
    t1.右を向く();
    for i in 0..5 {
        t1.前に進む();
        t2.前に進む();
        if i % 2 == 0 {
            t1.左を向く();
            t2.左を向く();
        } else {
            t1.右を向く();
            t2.右を向く();
        }
    }
}`,
  },
  rustMultiObject5: {
    title: '複数の亀を使おう(3)',
    program: `fn main() {
    let mut others = [
        Turtle::new(<3-6>, 3),
        Turtle::new(0, 0),
        Turtle::new(1, 6),
        Turtle::new(6, 4),
    ];
    for t in &mut others {
        t.左を向く();
    }
    // 他の亀がいるマスには進めない。
    let mut t1 = Turtle::new(0, 3);
    t1.右を向く();
    while t1.前に進めるか() {
        while t1.前に進めるか() {
            t1.前に進む();
        }
        t1.右を向く();
    }
}`,
  },
  rustMultiObject6: {
    title: '複数の亀を使おう(4)',
    program: `fn main() {
    let mut turtles = Vec::new();
    for i in 0..3 {
        turtles.push(Turtle::new(<0-3> + i * 2, 0));
    }
    for _ in 0..<2-4> {
        for j in 0..turtles.len() {
            n歩前に進める(&mut turtles[j], j);
        }
    }
}

fn n歩前に進める(t: &mut Turtle, n: usize) { // atomic
    for _ in 0..n {
        t.前に進む();
    }
}`,
  },
  rustOwnershipMove: {
    title: '所有権を使おう(1)',
    program: `fn main() {
    let mut t1 = Turtle::new(<0-3>, <0-3>);
    t1.前に進む();
    t1.右を向く();
    let mut t2 = Turtle::new(4, 3);
    t2.前に進む();
    // t1の亀の所有権がt2に移り、t2が所有していた亀は消える。
    t2 = t1;
    t2.前に進む();
}`,
  },
  rustOwnershipDrop: {
    title: '所有権を使おう(2)',
    program: `fn main() {
    let mut t1 = Turtle::new(<0-3>, <0-5>);
    let mut t2 = Turtle::new(<4-7>, 3);
    t1.前に進む();
    t2.前に進む();
    // dropに渡した亀は、その場で消える。
    drop(t2);
    t1.右を向く();
    t1.前に進む();
}`,
  },
  rustOwnershipLocal: {
    title: '所有権を使おう(3)',
    program: `fn main() {
    線を描く(<0-3>, 1, 1, 4);
    線を描く(<0-3>, 5, 2, 5);
    let mut t = Turtle::new(3, 3);
    t.前に進む();
}

fn 線を描く(x: i32, y: i32, dir: i32, len: i32) {
    let mut t = Turtle::new(x, y);
    for _ in 0..dir {
        t.右を向く();
    }
    for _ in 0..len - 1 {
        t.前に進む();
    }
    // 関数が終わると、変数tが所有していた亀も消える。
}`,
  },
  rustOwnershipArgument: {
    title: '所有権を使おう(4)',
    program: `fn main() {
    let mut t1 = Turtle::new(<0-3>, <0-4>);
    let t2 = Turtle::new(<4-6>, <0-4>);
    借りて進める(&mut t1);
    // &mutを付けずに渡すと、亀の所有権が関数の引数に移る。
    もらって進める(t2);
    t1.右を向く();
}

fn 借りて進める(t: &mut Turtle) {
    t.前に進む();
    t.前に進む();
}

fn もらって進める(mut t: Turtle) {
    t.前に進む();
    t.左を向く();
    // 関数が終わると、引数tが所有していた亀も消える。
}`,
  },
  rustGarbageCollection4: {
    title: '所有権を使おう(5)',
    program: `fn main() {
    let mut turtles = Vec::new();
    for i in 0..<3-6> {
        turtles.push(Turtle::new(i, <0-3>));
    }
    while turtles.len() > 1 {
        // 先頭の亀をVecから取り出して消す。
        drop(turtles.remove(0));
        for t in &mut turtles {
            t.前に進む();
        }
    }
}`,
  },
  rustChallengeII1BorrowedName: {
    title: '借りた亀を動かす',
    program: `fn main() {
    let mut first = Turtle::new(<0-3>, <0-3>);
    let mut other = Turtle::new(<4-6>, 2);
    first.前に進む();
    let borrowed = &mut first;
    borrowed.右を向く();
    borrowed.前に進む();
    other.左を向く();
    first.後に戻る();
    first.左を向く();
    first.前に進む();
    other.後に戻る();
}`,
    generation: generation.arrays,
  },
  rustChallengeII1SwapHandles: {
    title: '名前を交換した後の進路',
    program: `fn main() {
    let mut left = Turtle::new(<1-3>, <1-3>);
    let mut right = Turtle::new(<4-6>, <1-3>);
    left.右を向く();
    right.左を向く();
    let saved = left;
    left = right;
    right = saved;
    left.後に戻る();
    right.後に戻る();
    left.右を向く();
    left.前に進む();
    right.前に進む();
}`,
    generation: generation.arrays,
  },
  rustChallengeII1ActiveBorrow: {
    title: '借りる相手の付け替え',
    program: `fn main() {
    let mut first = Turtle::new(<0-3>, <0-3>);
    let mut second = Turtle::new(<4-6>, <0-3>);
    let mut active = &mut first;
    active.前に進む();
    active.右を向く();
    active = &mut second;
    active.前に進む();
    active.左を向く();
    active.後に戻る();
    first.前に進む();
}`,
    generation: generation.arrays,
  },
  rustChallengeII1ReplaceSlot: {
    title: '要素の上書き',
    program: `fn main() {
    let mut slots = [Turtle::new(<0-3>, 1), Turtle::new(<4-7>, 1)];
    slots[0].前に進む();
    slots[1].前に進む();
    // 上書きされた要素の亀は消える。
    slots[0] = Turtle::new(<0-3>, 4);
    slots[0].右を向く();
    slots[0].前に進む();
    slots[1].左を向く();
}`,
    generation: generation.arrays,
  },
  rustChallengeII1ReturnedTurtle: {
    title: '渡して返してもらう',
    program: `fn main() {
    let t = Turtle::new(<0-5>, <0-5>);
    let t = draw(t);
    let mut t = draw(t);
    t.左を向く();
    t.前に進む();
}

fn draw(mut t: Turtle) -> Turtle {
    t.前に進む();
    t.右を向く();
    t
}`,
    generation: generation.arrays,
  },
  rustChallengeII1LoopLocal: {
    title: '繰り返しごとに作られる亀',
    program: `fn main() {
    let mut walker = Turtle::new(<0-6>, <3-6>);
    for i in 0..3 {
        // 本体の終わりで、その回に作られた亀は消える。
        let mut t = Turtle::new(i * 2, 0);
        t.前に進む();
        walker.右を向く();
    }
    walker.後に戻る();
    walker.左を向く();
}`,
    generation: generation.arrays,
  },
  rustChallengeII1MovedIntoVec: {
    title: 'ムーブされた亀',
    program: `fn main() {
    let mut a = Turtle::new(<0-3>, <0-3>);
    let b = Turtle::new(<4-6>, <0-3>);
    a.前に進む();
    let mut list = Vec::new();
    list.push(b);
    list.push(a);
    list[0].右を向く();
    list[0].前に進む();
    list[1].左を向く();
    for t in &mut list {
        t.左を向く();
    }
}`,
    generation: generation.arrays,
  },
  rustChallengeII1BlockScope: {
    title: 'ブロックの終わり',
    program: `fn main() {
    let mut outer = Turtle::new(<0-3>, <0-4>);
    {
        let mut inner = Turtle::new(<4-7>, 3);
        outer.前に進む();
        inner.左を向く();
        inner.前に進む();
        // ブロックが終わると、変数innerが所有していた亀は消える。
    }
    outer.右を向く();
    outer.前に進む();
}`,
    generation: generation.arrays,
  },
  rustChallengeII1BlockedLane: {
    title: '道をふさぐ亀',
    program: `fn main() {
    let x = <0-6>;
    let mut walker = Turtle::new(x, <0-2>);
    let blocker = Turtle::new(x, 3);
    for _ in 1..=3 {
        if walker.前に進めるか() {
            walker.前に進む();
        }
    }
    // dropに渡した亀は、その場で消える。
    drop(blocker);
    walker.前に進む();
    walker.右を向く();
    walker.前に進む();
}`,
    generation: generation.arrays,
  },
} as const satisfies Record<string, Problem>;
