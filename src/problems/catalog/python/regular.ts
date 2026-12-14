export const pythonOrdinaryPrograms: Record<string, string> = {
  pythonStraight: `
亀 = Turtle()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()
`,
  pythonStraight2: `
亀 = Turtle()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.前に進む()
`,
  pythonStepBack: `
亀 = Turtle()
亀.前に進む()
亀.前に進む()
亀.後に戻る()
`,
  pythonStepBack2: `
亀 = Turtle()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.後に戻る()
亀.後に戻る()
`,
  pythonTurnRight: `
亀 = Turtle()
亀.右を向く()
亀.前に進む()
亀.前に進む()
`,
  pythonTurnRight2: `
亀 = Turtle()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
`,
  pythonTurnLeftAndRight: `
亀 = Turtle()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
`,
  pythonTurnLeftAndRight2: `
亀 = Turtle()
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
`,
  pythonTurnLeftAndRight3: `
亀 = Turtle()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.右を向く()
亀.前に進む()
`,
  pythonTurnLeftAndRight4: `
亀 = Turtle()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.後に戻る()
`,
  pythonSquare1: `
亀 = Turtle()
亀.右を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
`,
  pythonSquare2: `
亀 = Turtle(<2-5>, <2-6>)
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
`,
  pythonSquare3: `
亀 = Turtle(<1-4>, <2-5>)
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
亀.右を向く()
亀.前に進む()
`,
  pythonSquare4: `
亀 = Turtle(1, 1)
亀.右を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.左を向く()
亀.前に進む()
亀.前に進む()
亀.前に進む()
亀.左を向く()
亀.前に進む()
`,
  pythonVariable: `
y = <1-6>
亀 = Turtle(<1-6>, y)
亀.後に戻る()
`,
  pythonVariable2: `
b = <1-4>
b = b + 2
亀 = Turtle(b, <1-5>)
亀.後に戻る()
`,
  pythonVariable3: `
y = <2-6>
y = y - 1
x = y + 2
亀 = Turtle(x, y)
亀.前に進む()
`,
  pythonVariable4: `
a = <1-4>
a = a * 2
b = a - 1
亀 = Turtle(b, a - 2)
亀.前に進む()
`,
  pythonVariable5: `
x = <2-6>
x += 3
y = x * 2
y //= 4
亀 = Turtle(x - 4, y)
亀.前に進む()
`,
  pythonVariable6: `
p = <1-4>
q = p + 2
r = q * 2 - 5
亀 = Turtle(q, r)
亀.前に進む()
`,
  pythonVariable7: `
x = <1-3>
y = (x * 3) - 2
z = (x + y) // 2
x = z + 1
亀 = Turtle(x, y)
亀.前に進む()
`,
  pythonVariable8: `
x = <1-3>
y = (x * 4) + 1
z = (y * 2) - x
x = z // 5
y = (y + z) % 6
亀 = Turtle(x, y)
亀.後に戻る()
`,
  pythonVariable9: `
x = <1-4>
y = (x * 3) + 2
z = (y * 2) - (x * 4)
x = ((z // 3) + x) % 6
y = (x + y) % 6
亀 = Turtle(x, y)
亀.前に進む()
`,
  pythonVariable10: `
x = <1-4>
y = (x * 4) - 1
z = y + (x * 2)
w = (z - x) % 4
x = ((z // 2) + w) % 6
y = ((x * 2) + y) % 5
亀 = Turtle(x, y)
亀.前に進む()
`,
  pythonWhile1: `
亀 = Turtle(2, 1)
残り = <3-5>
while 残り > 0:
    亀.前に進む()
    残り -= 1
`,
  pythonWhile2: `
亀 = Turtle(<2-5>, 6)
i = <0-2>
while i < <4-6>:
    亀.後に戻る()
    i += 1
`,
  pythonWhile3: `
亀 = Turtle(1, 4)
i = 0
while i < 2:
    i += 1
    亀.右を向く()
    亀.前に進む()
`,
  pythonWhile4: `
亀 = Turtle(<1-4>, <1-4>)
i = 5
while i > 2:
    亀.前に進む()
    亀.前に進む()
    亀.右を向く()
    i -= 1
`,
  pythonWhile5: `
亀 = Turtle(<4-7>, <0-3>)
i = 0
while i < 2:
    亀.前に進む()
    亀.左を向く()
    亀.前に進む()
    亀.右を向く()
    i += 1
`,
  pythonFor1: `
亀 = Turtle(4, 1)
for i in range(<4-6>):
    亀.前に進む()
`,
  pythonFor2: `
亀 = Turtle(<1-4>, 5)
for i in range(<0-2>, <4-6>):
    亀.後に戻る()
`,
  pythonFor3: `
亀 = Turtle(2, 3)
for i in range(2):
    亀.後に戻る()
    亀.左を向く()
`,
  pythonFor4: `
亀 = Turtle(<2-5>, <1-4>)
for i in range(1, 3):
    亀.前に進む()
    亀.左を向く()
亀.後に戻る()
亀.右を向く()
`,
  pythonFor5: `
total = 0
for i in range(1, 5):
    total += i
total //= 3
亀 = Turtle(total, 2)
亀.前に進む()
`,
  pythonFor6: `
a = 1
b = 50
for i in range(4, 0, -1):
    a += i * 2
    b -= i
a //= 5
b //= 3
亀 = Turtle(a % 6, b % 6)
亀.前に進む()
`,
  pythonFor7: `
亀 = Turtle(3, 3)
total = 0
for i in range(1, <5-7>):
    total += i
    亀.前に進む()
    亀.右を向く()
for j in range(total // 3):
    亀.前に進む()
    亀.前に進む()
    亀.左を向く()
`,
  pythonDoubleLoop1: `
t = Turtle(1, 1)
for i in range(2):
    for j in range(3):
        t.前に進む()
    t.右を向く()
`,
  pythonDoubleLoop2: `
t = Turtle(5, 1)
t.左を向く()
for i in range(2):
    for j in range(3):
        t.前に進む()
    t.右を向く()
`,
  pythonDoubleLoop3: `
t = Turtle(5, 1)
for i in range(4, 1, -1):
    for j in range(i):
        t.前に進む()
    t.左を向く()
`,
  pythonDoubleLoop4: `
t = Turtle(6, 1)
for i in range(3):
    j = i
    while j < 4:
        t.前に進む()
        j += 1
    t.左を向く()
`,
  pythonDoubleLoop5: `
t = Turtle(6, 0)
for i in range(3):
    for j in range(2):
        t.前に進む()
    t.左を向く()
    for k in range(i + 1):
        t.前に進む()
    t.右を向く()
`,
  pythonIf1: `
t = Turtle(6, 1)
for i in range(<7-9>):
    t.前に進む()
    if i % 4 == 3:
        t.左を向く()
`,
  pythonIf2: `
t = Turtle(<3-5>, <4-6>)
t.右を向く()
for i in range(<6-8>):
    t.前に進む()
    if i % 3 == 0:
        t.右を向く()
`,
  pythonIf3: `
t = Turtle(6, 0)
for i in range(<4-6>):
    if i % 2 == 0:
        t.左を向く()
    else:
        t.右を向く()
    t.前に進む()
`,
  pythonIf4: `
t = Turtle(3, 3)
for i in range(<4-6>):
    t.前に進む()
    if i % 3 == 1:
        t.左を向く()
    else:
        t.右を向く()
`,
  pythonIf5: `
t = Turtle(6, 0)
for i in range(3):
    for j in range(3):
        if j % 2 == 0:
            t.前に進む()
        else:
            t.左を向く()
    t.前に進む()
    t.右を向く()
`,
  pythonElif1: `
t = Turtle(3, 2)
for i in range(<4-7>):
    if i < 3:
        t.前に進む()
    elif i == 3:
        t.右を向く()
    else:
        t.後に戻る()
`,
  pythonElif2: `
t = Turtle(6, 1)
for i in range(<5-8>):
    if i % 4 == 0:
        t.左を向く()
    elif i % 4 == 1:
        t.前に進む()
    elif i % 4 == 2:
        t.右を向く()
    else:
        t.前に進む()
`,
  pythonElif3: `
t = Turtle(5, 5)
for i in range(7):
    if i < 2:
        t.後に戻る()
    elif i == 3:
        t.左を向く()
    elif i == <4-6>:
        t.右を向く()
    else:
        t.前に進む()
`,
  pythonElif4: `
t = Turtle(2, 4)
for i in range(<6-8>):
    if i % 5 == 0:
        t.後に戻る()
    elif i % 5 == 1:
        t.右を向く()
    elif i % 5 == 2:
        t.前に進む()
    else:
        t.左を向く()
`,
  pythonElif5: `
t = Turtle(5, 0)
for i in range(<7-9>):
    if i % 5 == 2:
        t.左を向く()
    elif i % 5 == 4:
        t.右を向く()
    else:
        t.前に進む()
`,
  pythonMatch1: `
t = Turtle(3, 5)
for i in range(<5-8>):
    match i:
        case 0 | 2:
            t.後に戻る()
        case 1:
            t.右を向く()
        case _:
            t.前に進む()
`,
  pythonMatch2: `
t = Turtle(2, 2)
for i in range(<5-8>):
    match i % 3:
        case 0:
            t.前に進む()
        case 1:
            t.右を向く()
        case _:
            t.後に戻る()
`,
  pythonMatch3: `
t = Turtle(4, 4)
for i in range(<6-8>):
    match i:
        case 0 | 1:
            t.後に戻る()
        case 2:
            t.右を向く()
        case 3 | 4:
            t.前に進む()
        case _:
            t.左を向く()
`,
  pythonMatch4: `
t = Turtle(3, 4)
for i in range(<7-9>):
    match i % 5:
        case 0:
            t.右を向く()
        case 1:
            t.前に進む()
        case 2:
            t.左を向く()
        case _:
            t.後に戻る()
`,
  pythonMatch5: `
t = Turtle(2, 5)
for i in range(<9-11>):
    match i % 6:
        case 0 | 1:
            t.後に戻る()
        case 2:
            t.左を向く()
        case 3:
            t.後に戻る()
        case _:
            t.前に進む()
`,
  pythonBreak1: `
t = Turtle(1, 3)
t.右を向く()
while True:
    if not t.前に進めるか():
        break
    t.前に進む()
`,
  pythonBreak2: `
t = Turtle(<3-5>, 3)
while True:
    if not t.前に進めるか():
        break
    t.前に進む()
    t.左を向く()

    if not t.前に進めるか():
        break
    t.前に進む()
    t.右を向く()
`,
  pythonBreak3: `
t = Turtle(<1-3>, <1-3>)
for i in range(4):
    while True:
        t.前に進む()
        if not t.前に進めるか():
            break
    t.左を向く()
`,
  pythonBreak4: `
t = Turtle(<2-4>, <2-4>)
for i in range(3):
    while True:
        if not t.前に進めるか():
            break
        t.前に進む()
    t.右を向く()
`,
  pythonBreak5: `
t = Turtle(<2-4>, <4-6>)
for i in range(3):
    for j in range(5):
        if not t.前に進めるか():
            break
        t.前に進む()
        if j % 2 == 0:
            t.右を向く()
        else:
            t.左を向く()
    t.左を向く()
`,
  pythonContinue1: `
t = Turtle(4, 1)
for i in range(<4-6>):
    if i == 2:
        continue
    t.前に進む()
`,
  pythonContinue2: `
t = Turtle(<2-4>, <3-6>)
for i in range(<5-8>):
    if i % 3 == 1:
        t.左を向く()
        continue
    t.前に進む()
`,
  pythonContinue3: `
t = Turtle(6, 0)
for i in range(2):
    for j in range(i * 3, 8):
        if j % 4 == 1:
            t.左を向く()
            continue
        elif j % 4 == 3:
            t.右を向く()
            continue
        t.前に進む()
    t.右を向く()
`,
  pythonContinue4: `
t = Turtle(2, 2)
for i in range(3):
    for j in range(i, 6):
        if j % 2 == 1:
            t.左を向く()
            continue
        if t.前に進めるか():
            t.前に進む()
    t.右を向く()
`,
  pythonContinue5: `
t = Turtle(3, 3)
for i in range(3):
    for j in range(i, 5):
        if j % 4 == 1:
            t.右を向く()
            continue
        elif j % 3 == 0:
            t.左を向く()
            continue
        if t.前に進めるか():
            t.前に進む()
`,
  pythonFunction1: `
def 三歩前に進む(t):
    t.前に進む()
    t.前に進む()
    t.前に進む()

def 二歩前に進む(t):
    t.前に進む()
    t.前に進む()

t = Turtle(4, 1)
三歩前に進む(t)
t.左を向く()
二歩前に進む(t)
`,
  pythonFunction2: `
def 後ろを向く(t):
    t.左を向く()
    t.左を向く()

def 二歩前に進む(t):
    t.前に進む()
    t.前に進む()

t = Turtle(3, 4)
後ろを向く(t)
二歩前に進む(t)
t.右を向く()
`,
  pythonFunction3: `
def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

t = Turtle(1, 3)
N歩前に進む(t, 2)
t.右を向く()
N歩前に進む(t, <3-5>)
`,
  pythonFunction4: `
def 二歩後に戻る(t):
    t.後に戻る()
    t.後に戻る()

def 四歩後に戻る(t):
    二歩後に戻る(t)
    二歩後に戻る(t)

t = Turtle(2, 6)
四歩後に戻る(t)
t.左を向く()
二歩後に戻る(t)
`,
  pythonFunction5: `
def コの字を描く(t):
    for i in range(3):
        t.前に進む()
        t.左を向く()

t = Turtle(4, 1)
コの字を描く(t)
t.前に進む()
t.前に進む()
コの字を描く(t)
`,
  pythonReturn1: `
def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

def 三を足す(a):
    return a + 3

t = Turtle(5, 0)
x = 三を足す(<1-3>)
N歩前に進む(t, x)
`,
  pythonReturn2: `
def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

def 半分にする(a):
    return a // 2

t = Turtle(0, 1)
x = 半分にする(10)
N歩前に進む(t, x)
t.右を向く()
x = 半分にする(x + 7)
N歩前に進む(t, x)
`,
  pythonReturn3: `
def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

def 差を求める(a, b):
    return a - b

t = Turtle(5, 1)
N歩前に進む(t, 差を求める(5, 2))
t.左を向く()
N歩前に進む(t, 差を求める(4, 1))
`,
  pythonReturn4: `
def 二歩前に進む(t):
    t.前に進む()
    t.前に進む()

def 三の倍数か(a):
    return a % 3 == 0

t = Turtle(2, 1)
for i in range(<3-5>):
    if 三の倍数か(i):
        二歩前に進む(t)
        t.左を向く()
    else:
        t.右を向く()
        二歩前に進む(t)
`,
  pythonReturn5: `
def 二歩前に進む(t):
    t.前に進む()
    t.前に進む()

def 大きいか(a, b):
    return a > b

t = Turtle(1, 0)
for i in range(3):
    for j in range(3):
        if 大きいか(i, j):
            t.右を向く()
        else:
            二歩前に進む(t)
    t.右を向く()
`,
  pythonList1: `
def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

t = Turtle(3, 3)
steps = [1, 2, <3-5>]
for i in range(len(steps)):
    N歩前に進む(t, steps[i])
    t.左を向く()
`,
  pythonList2: `
def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

t = Turtle(6, 1)
steps = [<3-5>, 5, 4]
for i in range(len(steps)):
    N歩前に進む(t, steps[i])
    t.左を向く()
`,
  pythonList3: `
t = Turtle(3, 1)
commands = [0, 2, 0, 0, 1, 0]
for i in range(len(commands)):
    match commands[i]:
        case 0:
            t.前に進む()
        case 1:
            t.右を向く()
        case 2:
            t.左を向く()
`,
  pythonList4: `
t = Turtle(1, 2)
commands = [1, 0, 2, 0, 0]
for command in commands:
    match command:
        case 0:
            t.前に進む()
        case 1:
            t.右を向く()
        case 2:
            t.左を向く()
`,
  pythonList5: `
t = Turtle(1, 0)
commands = [0, 3, 0, 1, 0, 2, 0]
steps = 1
for command in commands:
    match command:
        case 0:
            for i in range(steps):
                t.前に進む()
        case 1:
            t.右を向く()
        case 2:
            t.左を向く()
        case 3:
            steps += 1
`,
  pythonString1: `
t = Turtle(4, 1)
s = "flffrf"
for i in range(len(s)):
    match s[i]:
        case "f":
            t.前に進む()
        case "r":
            t.右を向く()
        case "l":
            t.左を向く()
`,
  pythonString2: `
t = Turtle(2, 3)
s = "rffblf"
for i in range(len(s)):
    match s[i]:
        case "f":
            t.前に進む()
        case "r":
            t.右を向く()
        case "l":
            t.左を向く()
        case "b":
            t.後に戻る()
`,
  pythonString3: `
t = Turtle(1, 2)
s = "frffl"
for ch in s:
    match ch:
        case "f":
            t.前に進む()
        case "r":
            t.右を向く()
        case "l":
            t.左を向く()
`,
  pythonString4: `
def parse(t, command):
    if command == "go":
        t.前に進む()
    elif command == "left":
        t.左を向く()

t = Turtle(4, 2)
commands = ["left", "stop", "go"]
for command in commands:
    t.前に進む()
    parse(t, command)
`,
  pythonString5: `
def N歩前に進む(t, n):
    for i in range(n):
        t.前に進む()

def parse(t, command, n):
    if command == "go":
        N歩前に進む(t, n)
    elif command == "right":
        t.右を向く()
    elif command == "left":
        t.左を向く()

t = Turtle(5, 1)
commands = ["go", "add", "left", "go", "add", "right", "go"]
x = 1
for command in commands:
    parse(t, command, x)
    if command == "add":
        x += 1
`,
};

for (const id of Object.keys(pythonOrdinaryPrograms)) pythonOrdinaryPrograms[id] = pythonOrdinaryPrograms[id].trim();
