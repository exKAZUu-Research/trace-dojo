import type { Problem } from '../../../../courses/manifest';
import { generation } from '../../../java/selectors';

export const problems = {
  rustException1: {
    title: 'Resultを使おう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-3>);
    for _ in 0..2 {
        match draw_line(&mut t) {
            Ok(()) => t.後に戻る(),
            Err(_) => {
                t.右を向く();
                t.前に進む();
            }
        }
    }
}

fn draw_line(t: &mut Turtle) -> Result<(), String> {
    for _ in 0..4 {
        if !t.前に進めるか() {
            return Err(String::from("前に進めない！"));
        }
        t.前に進む();
    }
    Ok(())
}`,
  },
  rustException3: {
    title: 'Resultを使おう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-3>);
    if draw_twice(&mut t).is_err() {
        t.右を向く();
        t.前に進む();
    }
}

fn draw_twice(t: &mut Turtle) -> Result<(), String> {
    // ?は、Errならこの関数から直ちに返し、Okなら先へ進む。
    draw_line(t)?;
    t.後に戻る();
    draw_line(t)?;
    t.左を向く();
    Ok(())
}

fn draw_line(t: &mut Turtle) -> Result<(), String> {
    for _ in 0..4 {
        if !t.前に進めるか() {
            return Err(String::from("前に進めない！"));
        }
        t.前に進む();
    }
    Ok(())
}`,
  },
  rustException4: {
    title: 'Resultを使おう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <3-6>);
    if draw_curve(&mut t).is_err() {
        t.前に進む();
        t.右を向く();
    }
}

fn draw_curve(t: &mut Turtle) -> Result<(), String> {
    match draw_line(t) {
        Ok(()) => Ok(()),
        Err(e) => {
            t.右を向く();
            Err(e)
        }
    }
}

fn draw_line(t: &mut Turtle) -> Result<(), String> {
    for _ in 0..4 {
        if !t.前に進めるか() {
            return Err(String::from("前に進めない！"));
        }
        t.前に進む();
    }
    Ok(())
}`,
  },
  rustResultValue: {
    title: 'Resultを使おう(4)',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-3>);
    for request in [<2-4>, 5] {
        match limit(request) {
            Ok(n) => {
                for _ in 0..n {
                    t.前に進む();
                }
            }
            Err(_) => {
                t.右を向く();
                t.前に進む();
            }
        }
    }
}

fn limit(request: i32) -> Result<i32, String> {
    if request > 3 {
        return Err(String::from("遠すぎる！"));
    }
    Ok(request)
}`,
  },
  rustResultDefault: {
    title: 'Resultを使おう(5)',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <0-2>);
    let a = divide(<4-7>, 2).unwrap_or(1);
    let b = divide(5, 0).unwrap_or(1);
    for _ in 0..a {
        t.前に進む();
    }
    t.右を向く();
    for _ in 0..b {
        t.前に進む();
    }
}

fn divide(a: i32, b: i32) -> Result<i32, String> {
    if b == 0 {
        Err(String::from("0では割れない！"))
    } else {
        Ok(a / b)
    }
}`,
  },
  rustOriginalException3: {
    title: 'エラーの型を作ろう(1)',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <3-5>);
    for steps in [4, <1-3>, 2] {
        match draw_line(&mut t, steps) {
            Ok(()) => t.左を向く(),
            Err(DrawError::OutOfBoard) => t.右を向く(),
            Err(DrawError::Colored) => t.後に戻る(),
        }
    }
}

enum DrawError {
    OutOfBoard,
    Colored,
}

fn draw_line(t: &mut Turtle, steps: i32) -> Result<(), DrawError> {
    for _ in 0..steps {
        if !t.前に進めるか() {
            return Err(DrawError::OutOfBoard);
        }
        if t.前のマスが塗られているか() {
            return Err(DrawError::Colored);
        }
        t.前に進む();
    }
    Ok(())
}`,
  },
  rustErrorWithValue: {
    title: 'エラーの型を作ろう(2)',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <3-6>);
    if let Err(DrawError::Blocked(rest)) = draw_line(&mut t, 5) {
        t.右を向く();
        t.右を向く();
        for _ in 0..rest {
            t.前に進む();
        }
    }
}

enum DrawError {
    // 進めなかった歩数を持つ。
    Blocked(i32),
}

fn draw_line(t: &mut Turtle, steps: i32) -> Result<(), DrawError> {
    for i in 0..steps {
        if !t.前に進めるか() {
            return Err(DrawError::Blocked(steps - i));
        }
        t.前に進む();
    }
    Ok(())
}`,
  },
  rustOriginalException4: {
    title: 'エラーの型を作ろう(3)',
    program: `fn main() {
    let mut t = Turtle::new(<0-2>, <0-5>);
    match draw_square(&mut t) {
        Ok(()) => t.前に進む(),
        Err(DrawError::OutOfBoard) => t.右を向く(),
        Err(DrawError::Colored) => {
            t.左を向く();
            t.前に進む();
        }
    }
}

enum DrawError {
    OutOfBoard,
    Colored,
}

fn draw_square(t: &mut Turtle) -> Result<(), DrawError> {
    for _ in 0..4 {
        for _ in 0..2 {
            check(t)?;
            t.前に進む();
        }
        t.左を向く();
    }
    Ok(())
}

fn check(t: &Turtle) -> Result<(), DrawError> { // atomic
    if !t.前に進めるか() {
        return Err(DrawError::OutOfBoard);
    }
    if t.前のマスが塗られているか() {
        return Err(DrawError::Colored);
    }
    Ok(())
}`,
  },
  rustChallengeII7ValidateBeforeMove: {
    title: '引数を先に調べるエラー',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <1-6>);
    match advance(&mut t, -1) {
        Ok(()) => t.左を向く(),
        Err(_) => t.右を向く(),
    }
    match advance(&mut t, <1-3>) {
        Ok(()) => t.左を向く(),
        Err(_) => t.後に戻る(),
    }
}

fn advance(t: &mut Turtle, count: i32) -> Result<(), String> {
    if count < 0 {
        return Err(String::from("負の数では進めない！"));
    }
    for _ in 0..count {
        t.前に進む();
    }
    Ok(())
}`,
    generation: generation.exceptions,
  },
  rustChallengeII7LocalRecovery: {
    title: '呼び出し元に伝えずに回復する',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <1-5>);
    visit(&mut t, 0);
    t.前に進む();
    visit(&mut t, <1-4>);
    t.前に進む();
}

fn visit(t: &mut Turtle, value: i32) {
    if check(value).is_err() {
        t.後に戻る();
        return;
    }
    t.右を向く();
}

fn check(value: i32) -> Result<(), String> {
    if value == 0 {
        return Err(String::from("0は使えない！"));
    }
    Ok(())
}`,
    generation: generation.exceptions,
  },
  rustChallengeII7BudgetException: {
    title: '残りがなくなったエラー',
    program: `fn main() {
    let mut t = Turtle::new(<0-6>, <0-3>);
    if walk(&mut t, <1-4>).is_err() {
        t.右を向く();
        t.前に進む();
    }
    t.左を向く();
}

struct NoBudget;

fn walk(t: &mut Turtle, budget: i32) -> Result<(), NoBudget> {
    let mut remaining = budget;
    for _ in 0..4 {
        check(remaining)?;
        t.前に進む();
        remaining -= 1;
    }
    Ok(())
}

fn check(remaining: i32) -> Result<(), NoBudget> {
    if remaining <= 0 {
        return Err(NoBudget);
    }
    Ok(())
}`,
    generation: generation.exceptions,
  },
  rustChallengeII7TranslatedException: {
    title: 'エラーを別の種類に変える',
    program: `fn main() {
    let mut t = Turtle::new(<0-4>, <0-4>);
    if convert(&mut t, 0).is_err() {
        t.前に進む();
        t.左を向く();
        t.前に進む();
    }
    t.後に戻る();
}

struct EmptyRequest;

struct RouteAlert;

fn request(steps: i32) -> Result<i32, EmptyRequest> {
    if steps == 0 {
        return Err(EmptyRequest);
    }
    Ok(steps)
}

fn convert(t: &mut Turtle, steps: i32) -> Result<(), RouteAlert> {
    t.前に進む();
    match request(steps) {
        Ok(n) => {
            for _ in 0..n {
                t.前に進む();
            }
            Ok(())
        }
        Err(EmptyRequest) => {
            t.右を向く();
            Err(RouteAlert)
        }
    }
}`,
    generation: generation.exceptions,
  },
  rustChallengeII7FindOption: {
    title: '見つからない場合',
    program: `fn main() {
    let mut t = Turtle::new(<0-3>, <0-4>);
    let values = [4, 2, 3];
    for target in [<2-4>, 9] {
        match find(&values, target) {
            Some(index) => {
                for _ in 0..index {
                    t.前に進む();
                }
            }
            None => t.右を向く(),
        }
    }
    t.前に進む();
}

fn find(values: &[i32], target: i32) -> Option<usize> {
    for i in 0..values.len() {
        if values[i] == target {
            return Some(i);
        }
    }
    None
}`,
    generation: generation.exceptions,
  },
  rustChallengeII7CountFailures: {
    title: '失敗した回数を数える',
    program: `fn main() {
    let mut t = Turtle::new(<0-5>, <4-6>);
    let mut failures = 0;
    for _ in 1..=4 {
        if step(&mut t).is_err() {
            failures += 1;
        }
    }
    t.右を向く();
    t.右を向く();
    for _ in 0..failures {
        t.前に進む();
    }
}

fn step(t: &mut Turtle) -> Result<(), String> {
    if !t.前に進めるか() {
        return Err(String::from("前に進めない！"));
    }
    t.前に進む();
    Ok(())
}`,
    generation: generation.exceptions,
  },
  rustChallengeII7FirstError: {
    title: '先に見つかったエラー',
    program: `fn main() {
    let mut t = Turtle::new(<1-5>, <0-5>);
    match check(0, <10-13>) {
        Ok(()) => t.後に戻る(),
        Err(RequestError::TooSmall) => t.右を向く(),
        Err(RequestError::TooLarge) => t.左を向く(),
    }
    t.前に進む();
    match check(<1-5>, 10) {
        Ok(()) => t.後に戻る(),
        Err(RequestError::TooSmall) => t.右を向く(),
        Err(RequestError::TooLarge) => t.左を向く(),
    }
}

enum RequestError {
    TooSmall,
    TooLarge,
}

fn check(first: i32, second: i32) -> Result<(), RequestError> {
    if first < 1 {
        return Err(RequestError::TooSmall);
    }
    if second > 9 {
        return Err(RequestError::TooLarge);
    }
    Ok(())
}`,
    generation: generation.exceptions,
  },
} as const satisfies Record<string, Problem>;
