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
  pythonMultiObject1: `
t1 = Turtle(2, 4)
t2 = Turtle(5, 1)
t1.左を向く()
t1.前に進む()
t2.前に進む()
t2.左を向く()
`,
  pythonMultiObject2: `
t1 = Turtle(4, 1)
t1.左を向く()
t1.前に進む()
t2 = Turtle(2, 4)
t2.後に戻る()
t2.右を向く()
t2.前に進む()
`,
  pythonMultiObject3: `
t1 = Turtle(1, 1)
t2 = Turtle(4, 5)
t3 = Turtle(6, 2)

t1.右を向く()
t1.前に進む()
t1.前に進む()

t2.左を向く()
t2.前に進む()
t2.前に進む()

t3.左を向く()
t3.左を向く()
t3.後に戻る()
`,
  pythonMultiObject4: `
t1 = Turtle(3, 0)
t2 = Turtle(3, 6)

t2.左を向く()
t2.左を向く()

for i in range(5):
    t1.前に進む()
    t2.前に進む()
    if i % 2 == 0:
        t1.右を向く()
        t2.右を向く()
    else:
        t1.左を向く()
        t2.左を向く()
`,
  pythonMultiObject5: `
t1 = Turtle(4, 2)
t2 = Turtle(4, 4)
t3 = Turtle(2, 3)
t4 = Turtle(0, 4)
t5 = Turtle(6, 6)

while t1.前に進めるか():
    while t1.前に進めるか():
        t1.前に進む()
    t1.左を向く()
`,
  pythonMultiObject6: `
def N歩後に戻る(t, n):  # atomic
    for i in range(n):
        t.後に戻る()

turtles = []
for i in range(3):
    turtles.append(Turtle(5 - i * 2, 6))

for i in range(3):
    for j in range(len(turtles)):
        N歩後に戻る(turtles[j], j)
`,
  pythonGarbageCollection1: `
t1 = Turtle(4, 4)
t1.左を向く()
t1.前に進む()
t2 = Turtle(1, 1)
t2.前に進む()
# どの変数からも参照されなくなった亀は、盤面から消えることとする。
t1 = t2
t1.前に進む()
`,
  pythonGarbageCollection2: `
t1 = Turtle(1, 5)
t2 = Turtle(3, 3)
t3 = Turtle(5, 1)

t1.後に戻る()
t2.後に戻る()
t3.後に戻る()

# どの変数からも参照されなくなった亀は、盤面から消えることとする。
t1 = t3
# どの変数からも参照されなくなった亀は、盤面から消えることとする。
t2 = t1

t1.左を向く()
t2.前に進む()
t3.前に進む()
`,
  pythonGarbageCollection3: `
def N回前に進む(t, n):  # atomic
    for i in range(n):
        t.前に進む()

def N回右を向く(t, n):  # atomic
    for i in range(n):
        t.右を向く()

def N回左を向く(t, n):  # atomic
    for i in range(n):
        t.左を向く()

turtles = [Turtle(3, 5), Turtle(4, 4), Turtle(1, 2)]

for i in range(len(turtles)):
    N回左を向く(turtles[i], i + 1)
for i in range(len(turtles)):
    N回前に進む(turtles[i], 2)

# リストから参照されなくなった亀は、盤面から消えることとする。
turtles[0] = Turtle(2, 3)
# リストから参照されなくなった亀は、盤面から消えることとする。
turtles[1] = Turtle(3, 1)

for i in range(len(turtles)):
    N回右を向く(turtles[i], i)
for i in range(len(turtles)):
    N回前に進む(turtles[i], 3)
`,
  pythonGarbageCollection4: `
turtles = []
for i in range(5):
    turtles.append(Turtle(i + 1, 6))

for i in range(4):
    # del は、リストから要素を取り除く。
    # どこからも参照されなくなった亀は、盤面から消えることとする。
    del turtles[0]

    for t in turtles:
        t.後に戻る()
`,
  pythonGarbageCollection5: `
def 線を描く(x, y, turns, length):
    t = Turtle(x, y)
    for i in range(turns):
        t.左を向く()
    for i in range(length - 1):
        t.前に進む()
    # 線を描く() が終わると変数 t はなくなり、亀も消えることとする。

線を描く(5, 5, 2, 6)
線を描く(6, 2, 1, 6)
t = Turtle(1, 3)
`,
  pythonGarbageCollection6: `
def 線を描く(x, y, turns, length):
    t = Turtle(x, y)
    for i in range(turns):
        t.左を向く()
    for i in range(length - 1):
        t.前に進む()
    # 線を描く() が終わると変数 t はなくなり、亀も消えることとする。

def 四角を描く(x, y, size):
    線を描く(x, y, 0, size)
    線を描く(x, y + size, 1, size)
    線を描く(x - size, y + size, 2, size)
    線を描く(x - size, y, 3, size)

四角を描く(6, 0, 5)
四角を描く(4, 1, 4)
t = Turtle(3, 3)
`,
  pythonMakeClass1: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(2, 1)
        self.speed = 1

    def move_forward(self):
        for i in range(self.speed):
            self.t.前に進む()

kame = MyTurtle()
kame.move_forward()
kame.speed = 2
kame.move_forward()
`,
  pythonMakeClass2: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(6, 0)
        self.speed = 2

    def move_diagonally(self):
        for i in range(self.speed):
            self.t.前に進む()
            self.t.左を向く()
            self.t.前に進む()
            self.t.右を向く()

kame = MyTurtle()
kame.move_diagonally()
kame.speed = 1
kame.move_diagonally()
`,
  pythonMakeClass3: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(5, 1)
        self.size = 4

    def draw_square(self):
        for i in range(self.size * 4):
            if i % self.size == self.size - 1:
                self.t.左を向く()
            else:
                self.t.前に進む()

kame = MyTurtle()
kame.draw_square()
kame.size = 2
kame.draw_square()
`,
  pythonMakeClass4: `
class MyTurtle:
    def __init__(self):
        self.fast = Turtle(1, 6)
        self.slow = Turtle(5, 0)
        self.speed = 1

    def move(self):
        for i in range(self.speed):
            self.fast.後に戻る()
            self.fast.後に戻る()
            self.slow.前に進む()

    def turn_left(self):
        self.fast.左を向く()
        self.slow.左を向く()

kame = MyTurtle()
kame.move()
kame.speed = 2
kame.turn_left()
kame.move()
`,
  pythonMakeClass5: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(5, 1)
        self.operation = "FLFFR"

    def operate(self):
        for ch in self.operation:
            match ch:
                case "F":
                    self.t.前に進む()
                case "R":
                    self.t.右を向く()
                case "L":
                    self.t.左を向く()

kame = MyTurtle()
kame.operate()
kame.operation = "FFRFFL"
kame.operate()
`,
  pythonMakeClass6: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(5, 1)
        self.speed = 3

    def move_forward(self):
        for i in range(self.speed):
            self.t.前に進む()
        self.speed -= 1

    def turn_right(self):
        self.t.右を向く()

    def turn_left(self):
        self.t.左を向く()

kame = MyTurtle()
kame.turn_left()
kame.move_forward()
kame.turn_right()
kame.move_forward()
kame.move_forward()
`,
  pythonInit1: `
class MyTurtle:
    def __init__(self, x, y, speed):
        self.t = Turtle(x, y)
        self.speed = speed

    def move_backward(self):
        for i in range(self.speed):
            self.t.後に戻る()

kame = MyTurtle(4, 6, 2)
kame.move_backward()
kame.speed = 1
kame.move_backward()
`,
  pythonInit2: `
class MyTurtle:
    def __init__(self, x, y, operation):
        self.t = Turtle(x, y)
        self.operation = operation

    def operate(self):
        for ch in self.operation:
            match ch:
                case "F":
                    self.t.前に進む()
                case "B":
                    self.t.後に戻る()
                case "R":
                    self.t.右を向く()
                case "L":
                    self.t.左を向く()

kame = MyTurtle(5, 2, "FLFRFFB")
kame.operate()
`,
  pythonInit3: `
class MyTurtle:
    def __init__(self, speed):
        self.t = Turtle(4, 3)
        self.speed = speed

    def move_forward(self):
        for i in range(self.speed):
            self.t.前に進む()
        self.speed += 1

    def turn_right(self):
        self.t.右を向く()

    def turn_left(self):
        self.t.左を向く()

kame = MyTurtle(0)
kame.move_forward()
kame.move_forward()
kame.turn_left()
kame.move_forward()
kame.turn_right()
`,
  pythonInit4: `
class TurtleMover:
    def __init__(self, t):
        self.t = t

    def move_square(self, size):
        for i in range(size * 4):
            if i % size == size - 1:
                self.t.左を向く()
            else:
                self.t.前に進む()

t1 = Turtle(5, 3)
t2 = Turtle(6, 0)
mover = TurtleMover(t1)
mover.move_square(2)
mover.t = Turtle(2, 3)
mover.move_square(3)
mover.t = t2  # 参照されなくなった亀は、盤面から消えることとする。
mover.move_square(3)
`,
  pythonEncapsulation: `
class MyTurtle:
    def __init__(self):
        self._t = Turtle(3, 0)
        self._speed = 1

    def move_forward(self):
        for i in range(self._speed):
            self._t.前に進む()

    def change_speed(self, speed):
        self._speed = speed

kame = MyTurtle()
kame.move_forward()
kame.change_speed(3)
kame.move_forward()
`,
  pythonWithoutEncapsulation: `
def draw_square(t, size):
    for i in range(4):
        for j in range(size - 1):
            t.前に進む()
        t.左を向く()

t = Turtle(5, 2)
draw_square(t, 3)
draw_square(t, 2)
`,
  pythonWithEncapsulation: `
class SquareTurtle:
    def __init__(self):
        self._t = Turtle(4, 5)

    def draw(self, size):
        for i in range(4):
            for j in range(size - 1):
                self._t.後に戻る()
            self._t.右を向く()

kame = SquareTurtle()
kame.draw(2)
kame.draw(3)
`,
  pythonWithoutEncapsulation2: `
def draw_line(t, speed):
    for i in range(speed):
        t.前に進む()

def draw_curve(t, speed):
    draw_line(t, speed)
    t.左を向く()
    draw_line(t, speed)

t = Turtle(5, 1)
draw_curve(t, 3)
`,
  pythonWithEncapsulation2: `
class CurveTurtle:
    def __init__(self):
        self._t = Turtle(1, 5)

    def draw(self, speed):
        self._draw_line(speed)
        self._t.左を向く()
        self._draw_line(speed)

    # 名前が _ で始まるメソッドや属性は、クラスの外から使わない約束である。
    def _draw_line(self, speed):
        for i in range(speed):
            self._t.後に戻る()

kame = CurveTurtle()
kame.draw(2)
`,
  pythonWithEncapsulation3: `
class MyTurtle:
    def __init__(self, x, y, speed):
        self._t = Turtle(x, y)
        self._speed = speed

    @property
    def speed(self):
        return self._speed

    def move_forward(self):
        for i in range(self._speed):
            self._t.前に進む()

kame = MyTurtle(5, 0, 1)
kame.move_forward()
kame.move_forward()
# 参照されなくなった亀は、盤面から消えることとする。
kame = MyTurtle(1, 1, kame.speed + 2)
kame.move_forward()
`,
  pythonWithEncapsulation4: `
class MyTurtle:
    def __init__(self, x, y, speed):
        self._t = Turtle(x, y)
        self.speed = speed

    @property
    def speed(self):
        return self._speed

    @speed.setter
    def speed(self, value):
        if value < 0:
            self._speed = 0
        elif value > 4:
            self._speed = 4
        else:
            self._speed = value

    def move_forward(self):
        for i in range(self._speed):
            self._t.前に進む()

    def move_backward(self):
        for i in range(self._speed):
            self._t.後に戻る()

kame = MyTurtle(4, 6, 3)
kame.move_backward()
kame.speed = kame.speed * 2 - 4
kame.move_backward()
kame.speed = -5
kame.move_backward()
kame.speed = 50
kame.move_forward()
`,
  pythonWithEncapsulation5: `
class MyTurtle:
    def __init__(self, x, y, speed):
        self._t = Turtle(x, y)
        self._speed = speed

    def move_forward(self):
        # abs(self._speed) は、self._speed の絶対値を返す。
        for i in range(abs(self._speed)):
            self._t.前に進む()

    def change_speed(self, speed):
        if self._speed * speed < 0:
            self._t.左を向く()
            self._t.左を向く()
        self._speed = speed

kame = MyTurtle(2, 1, -2)
kame.move_forward()
kame.change_speed(3)
kame.move_forward()
kame.change_speed(-5)
kame.move_forward()
`,
  pythonWithEncapsulation6: `
class MyTurtle:
    def __init__(self, x, y):
        self._t = Turtle(x, y)

    def move_forward(self):
        self._t.前に進む()

    def teleport(self, x, y):
        # 参照されなくなった元の亀は、盤面から消えることとする。
        self._t = Turtle(x, y)

kame = MyTurtle(1, 1)
kame.move_forward()
kame.teleport(5, 3)
kame.move_forward()
kame.move_forward()
kame.teleport(3, 2)
`,
  pythonWithEncapsulation7: `
class MyTurtle:
    def __init__(self, x, y):
        self._t = Turtle(x, y)
        self._operation = "B"

    def set_operation(self, operation):
        self._operation = operation

    def operate(self):
        for ch in self._operation:
            match ch:
                case "F":
                    self._t.前に進む()
                case "B":
                    self._t.後に戻る()
                case "R":
                    self._t.右を向く()
                case "L":
                    self._t.左を向く()

kame = MyTurtle(2, 1)
kame.set_operation("FRFFL")
kame.operate()
kame.set_operation("XBL")
kame.operate()
`,
  pythonStaticMethod1: `
class Controller:
    @staticmethod
    def move_back_two_steps(t):
        t.後に戻る()
        t.後に戻る()

t1 = Turtle(5, 5)
Controller.move_back_two_steps(t1)
t2 = Turtle(2, 3)
Controller.move_back_two_steps(t2)
`,
  pythonStaticMethod2: `
class Controller:
    @staticmethod
    def turn_and_move(t):
        t.左を向く()
        t.前に進む()

t1 = Turtle(2, 1)
t2 = Turtle(4, 5)
Controller.turn_and_move(t1)
Controller.turn_and_move(t2)
t2.前に進む()
`,
  pythonStaticMethod3: `
class Controller:
    @staticmethod
    def draw_hook(t):
        t.前に進む()
        t.右を向く()
        t.前に進む()

t1 = Turtle(0, 3)
Controller.draw_hook(t1)
t2 = Turtle(3, 1)
t3 = Turtle(5, 4)
Controller.draw_hook(t2)
Controller.draw_hook(t3)
`,
  pythonStaticMethod4: `
class Controller:
    @staticmethod
    def draw_square(t, size):
        for i in range(4):
            Controller.draw_line(t, size - 1)
            t.左を向く()

    @staticmethod
    def draw_line(t, n):
        for i in range(n):
            t.前に進む()

t1 = Turtle(6, 0)
t2 = Turtle(2, 2)
Controller.draw_square(t1, 4)
t3 = Turtle(5, 5)
Controller.draw_square(t2, 3)
Controller.draw_square(t3, 2)
`,
  pythonClassVariable1: `
class Controller:
    step_count = 0

    @staticmethod
    def turn_and_move(t):
        t.左を向く()
        t.前に進む()
        Controller.step_count += 1
        t.前に進む()
        Controller.step_count += 1

t1 = Turtle(5, 4)
Controller.turn_and_move(t1)
t2 = Turtle(3, 2)
Controller.turn_and_move(t2)
count = Controller.step_count
`,
  pythonClassVariable2: `
class Settings:
    speed = 1

class MyTurtle:
    def __init__(self, x):
        self._t = Turtle(x, 1)

    def move_forward(self):
        for i in range(Settings.speed):
            self._t.前に進む()

t1 = MyTurtle(1)
t1.move_forward()
Settings.speed = 3
t2 = MyTurtle(4)
t1.move_forward()
t2.move_forward()
`,
  pythonClassVariable3: `
class Settings:
    speed = 2

class LineTurtle:
    def __init__(self):
        self._t = Turtle(6, 0)

    def draw_line(self):
        for i in range(Settings.speed):
            self._t.前に進む()

class SquareTurtle:
    def __init__(self):
        self._t = Turtle(4, 2)

    def draw_square(self):
        for i in range(4):
            for j in range(Settings.speed):
                self._t.前に進む()
            self._t.左を向く()

t1 = LineTurtle()
t2 = SquareTurtle()
t1.draw_line()
t2.draw_square()
Settings.speed = 3
t1.draw_line()
`,
  pythonClassVariable4: `
class Settings:
    speed = 2

class AcceleratedTurtle:
    def __init__(self):
        self._t = Turtle(6, 6)

    def draw_line(self):
        for i in range(Settings.speed):
            self._t.後に戻る()
        Settings.speed += 1

class SquareTurtle:
    def __init__(self):
        self._t = Turtle(4, 1)

    def draw_square(self):
        for i in range(4):
            for j in range(Settings.speed):
                self._t.前に進む()
            self._t.左を向く()

t1 = AcceleratedTurtle()
t2 = SquareTurtle()
t1.draw_line()
t2.draw_square()
Settings.speed = 1
t1.draw_line()
`,
  pythonClassVariable5: `
class Settings:
    additional_speed = 1

class SlowTurtle:
    def __init__(self):
        self._t = Turtle(1, 1)
        self._base = 1

    def move_forward(self):
        for i in range(self._base + Settings.additional_speed):
            self._t.前に進む()

class FastTurtle:
    def __init__(self):
        self._t = Turtle(4, 0)
        self._base = 2

    def move_forward(self):
        for i in range(self._base + Settings.additional_speed):
            self._t.前に進む()

t1 = SlowTurtle()
t2 = FastTurtle()
t1.move_forward()
t2.move_forward()
Settings.additional_speed -= 1
t1.move_forward()
t2.move_forward()
`,
  pythonClassVariable6: `
class Settings:
    additional_speed = 0

class MyTurtle:
    def __init__(self, x, y):
        self._t = Turtle(x, y)
        self.base = 1

    def move_forward(self):
        for i in range(self.base + Settings.additional_speed):
            self._t.前に進む()

t1 = MyTurtle(2, 1)
t2 = MyTurtle(5, 1)
t1.move_forward()
t2.move_forward()
t2.base += 1
Settings.additional_speed += 1
t1.move_forward()
t2.move_forward()
`,
  pythonInheritance1: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(4, 1)

    def draw_line(self):
        self.t.前に進む()
        self.t.前に進む()

class CurveTurtle(MyTurtle):
    def draw_curve(self):
        self.draw_line()
        self.t.左を向く()
        self.draw_line()

kame = CurveTurtle()
kame.draw_curve()
`,
  pythonInheritance2: `
class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self):
        self.t.前に進む()
        self.t.前に進む()

class StepTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, 1)

    def draw_step(self):
        self.t.左を向く()
        self.draw_line()
        self.t.右を向く()
        self.draw_line()

kame = StepTurtle(5)
kame.draw_step()
`,
  pythonInheritance3: `
class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self):
        self.t.前に進む()
        self.t.前に進む()

class CurveTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p * 2, p)

    def draw_curve(self):
        self.draw_line()
        self.t.左を向く()
        self.draw_line()

kame = CurveTurtle(2)
kame.draw_curve()
kame.draw_line()
`,
  pythonInheritance4: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(5, 2)

    def draw_line(self):
        self.t.前に進む()
        self.t.前に進む()

class CurveTurtle(MyTurtle):
    def draw_curve(self):
        self.draw_line()
        self.t.左を向く()
        self.draw_line()

class SquareTurtle(CurveTurtle):
    def draw_square(self):
        self.draw_curve()
        self.t.左を向く()
        self.draw_curve()

kame = SquareTurtle()
kame.draw_square()
`,
  pythonOverride1: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(2, 2)

    def draw_line(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 1

class FastTurtle(MyTurtle):
    def length(self):
        return 4

kame = FastTurtle()
kame.draw_line()
`,
  pythonOverride2: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(4, 1)

    def draw_line(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 3

class LongTurtle(MyTurtle):
    def length(self):
        # 親クラス (MyTurtle) の length() を呼び出す。
        return super().length() * 2

class ShortTurtle(LongTurtle):
    def length(self):
        # 親クラス (LongTurtle) の length() を呼び出す。
        return super().length() - 1

kame = ShortTurtle()
kame.draw_line()
`,
  pythonOverride3: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(5, 1)

    def draw(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 4

class CurveTurtle(MyTurtle):
    def draw(self):
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()
        self.t.左を向く()
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()

    def length(self):
        # 親クラス (MyTurtle) の length() を呼び出す。
        return super().length() - 1

kame = CurveTurtle()
kame.draw()
`,
  pythonPolymorphism1: `
class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 4

class SlowTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, 2)

    def length(self):
        return 3

turtles = [SlowTurtle(5), MyTurtle(2, 1)]
for turtle in turtles:
    turtle.draw_line()
`,
  pythonPolymorphism2: `
class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 2

class FastTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, 0)

    def length(self):
        return 4

class CurveTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, p - 2)

    def draw(self):
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()
        self.t.左を向く()
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()

turtles = [CurveTurtle(5), FastTurtle(1)]
for turtle in turtles:
    turtle.draw()
`,
  pythonPolymorphism3: `
class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw(self):
        for i in range(self.length()):
            self.t.前に進む()

    def length(self):
        return 2

class FastTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, 0)

    def length(self):
        return 4

class CurveTurtle(MyTurtle):
    def __init__(self, p):
        super().__init__(p, p - 1)

    def draw(self):
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()
        self.t.右を向く()
        # 親クラス (MyTurtle) の draw() を呼び出す。
        super().draw()

turtles = [MyTurtle(6, 3), FastTurtle(5), CurveTurtle(1)]
for turtle in turtles:
    turtle.draw()
    turtle.t.左を向く()
    turtle.draw()
`,
  pythonModule1: `
# 標準モジュール math を読み込む。
import math

class MyTurtle:
    def __init__(self):
        self._t = Turtle(3, 1)

    def draw_line(self):
        for i in range(self._length()):
            self._t.前に進む()

    def _length(self):
        return 1

class FastTurtle(MyTurtle):
    def _length(self):
        # math.isqrt(n) は、n の平方根の整数部分を返す。
        return math.isqrt(17)

fast = FastTurtle()
fast.draw_line()
`,
  pythonModule2: `
# math モジュールから、最大公約数を返す関数 gcd だけを取り込む。
from math import gcd

class LineTurtle:
    def __init__(self):
        self._t = Turtle(3, 0)

    def draw(self):
        for i in range(gcd(6, 9)):
            self._forward()

    def _forward(self):
        self._t.前に進む()

class BoldLineTurtle(LineTurtle):
    def _forward(self):
        self._t.左を向く()
        self._t.前に進む()
        self._t.右を向く()
        self._t.前に進む()
        self._t.右を向く()
        self._t.前に進む()
        self._t.左を向く()

kame = BoldLineTurtle()
kame.draw()
`,
  pythonModule3: `
import math

# math.gcd とは別の、自分で定義した関数。
def gcd(a, b):
    return a - b

class LineTurtle:
    def __init__(self, x, y):
        self._t = Turtle(x, y)

    def draw(self, steps):
        for i in range(steps):
            self._forward()

    def _forward(self):
        self._t.前に進む()

class LongLineTurtle(LineTurtle):
    def _forward(self):
        self._t.前に進む()
        self._t.前に進む()

line = LineTurtle(1, 1)
line.draw(gcd(6, 2))
long_line = LongLineTurtle(4, 1)
long_line.draw(math.gcd(6, 2))
`,
  pythonDefaultArgument1: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(5, 2)

    def draw_line(self, steps=3):
        for i in range(steps):
            self.t.前に進む()

class CurveTurtle(MyTurtle):
    def draw_curve(self):
        self.draw_line(2)
        self.t.左を向く()
        self.draw_line()

kame = CurveTurtle()
kame.draw_curve()
`,
  pythonVariableArguments1: `
class MyTurtle:
    def __init__(self):
        self._t = Turtle(4, 1)

    def operate(self, *commands):
        for command in commands:
            if command == "up":
                self._t.前に進む()
            elif command == "left":
                self._t.左を向く()
                self._t.前に進む()
                self._t.右を向く()

kame = MyTurtle()
kame.operate("up", "left")
kame.operate()
kame.operate("up", "up")
`,
  pythonDefaultArgument2: `
def largest(a, b, c=0):
    if a >= b and a >= c:
        return a
    elif b >= c:
        return b
    else:
        return c

class MyTurtle:
    def __init__(self):
        self.t = Turtle(5, 1)

    def draw_line(self, steps):
        for i in range(steps):
            self.t.前に進む()

kame = MyTurtle()
kame.draw_line(largest(1, 4))
kame.t.左を向く()
kame.draw_line(largest(2, 1, 3))
kame.t.左を向く()
kame.draw_line(largest(3, 2))
kame.t.左を向く()
kame.draw_line(largest(1, 2, 2))
kame.t.左を向く()
`,
  pythonDefaultArgument3: `
class MyTurtle:
    def __init__(self):
        self._t = Turtle(3, 3)

    def move(self, dy, dx=0):
        while dy > 0:
            dy -= 1
            self._t.前に進む()
        while dy < 0:
            dy += 1
            self._t.後に戻る()
        if dx != 0:
            self._t.右を向く()
            while dx > 0:
                dx -= 1
                self._t.前に進む()
            while dx < 0:
                dx += 1
                self._t.後に戻る()
            self._t.左を向く()

kame = MyTurtle()
kame.move(3)
kame.move(-2, 3)
kame.move(-3)
kame.move(0, -5)
kame.move(2, 1)
kame.move(1)
`,
  pythonOverrideDefault1: `
class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self, steps=2):
        for i in range(steps):
            self.t.前に進む()

class MyTurtle2(MyTurtle):
    def draw_line(self, steps=4):
        super().draw_line(steps)

class MyTurtle3(MyTurtle):
    def draw_line(self, steps=3):
        super().draw_line(steps)

m2 = MyTurtle2(5, 0)
m2.draw_line()
m3 = MyTurtle3(3, 0)
m3.draw_line()
turtles = [m2, m3]
for turtle in turtles:
    turtle.t.左を向く()
    turtle.draw_line()
`,
  pythonOverrideDefault2: `
class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self, steps=2):
        for i in range(steps):
            self.t.前に進む()

class MyTurtle2(MyTurtle):
    def draw_line(self, steps=3):
        super().draw_line(steps)

class MyTurtle3(MyTurtle):
    def draw_line(self, steps=4):
        super().draw_line(steps)

m2 = MyTurtle2(6, 1)
m2.draw_line(1)
m3 = MyTurtle3(4, 3)
m3.draw_line(2)
turtles = [m2, m3]
for turtle in turtles:
    turtle.t.左を向く()
    turtle.draw_line()
`,
  pythonOverrideDefault3: `
class MyTurtle:
    def __init__(self, x, y):
        self.t = Turtle(x, y)

    def draw_line(self, steps=2):
        for i in range(steps):
            self.t.前に進む()

class MyTurtle2(MyTurtle):
    def draw_line(self, steps=3):
        super().draw_line(steps)

class MyTurtle3(MyTurtle2):
    def draw_line(self, steps=3):
        # MyTurtle2 クラスの draw_line() を呼ぶ。
        super().draw_line(steps * 2)

m1 = MyTurtle(2, 0)
m1.draw_line(4)
m2 = MyTurtle2(5, 3)
m2.draw_line(3)
m3 = MyTurtle3(6, 0)
m3.draw_line(1)
turtles = [m1, m2, m3]
for turtle in turtles:
    turtle.t.左を向く()
    turtle.draw_line()
`,
  pythonException1: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(5, 0)

    def draw_line(self):
        for i in range(4):
            if not self.t.前に進めるか():
                raise RuntimeError("前に進めない！")
            self.t.前に進む()

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except Exception:
    m.t.左を向く()
    m.t.前に進む()
`,
  pythonException2: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(3, 0)

    def draw_line(self):
        for i in range(4):
            if not self.t.前に進めるか():
                raise RuntimeError("前に進めない！")
            self.t.前に進む()

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except ZeroDivisionError:
    m.t.左を向く()
    m.t.前に進む()
`,
  pythonException3: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(0, 3)
        self.t.右を向く()

    def draw_line(self):
        for i in range(4):
            if not self.t.前に進めるか():
                raise RuntimeError("前に進めない！")
            self.t.前に進む()

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except Exception:
    m.t.左を向く()
    m.t.前に進む()
    m.t.右を向く()
`,
  pythonException4: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(4, 0)

    def draw_line(self):
        try:
            for i in range(4):
                if not self.t.前に進めるか():
                    raise RuntimeError("前に進めない！")
                self.t.前に進む()
        except RuntimeError:
            self.t.左を向く()
            raise  # 捕まえた例外をもう一度発生させる。

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except Exception:
    m.t.前に進む()
    m.t.左を向く()
`,
  pythonException5: `
class MyTurtle:
    def __init__(self):
        self.t = Turtle(6, 0)

    def draw_line(self):
        try:
            for i in range(4):
                if not self.t.前に進めるか():
                    raise RuntimeError("前に進めない！")
                self.t.前に進む()
        except RuntimeError:
            self.t.左を向く()
            raise  # 捕まえた例外をもう一度発生させる。

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except RuntimeError:
    m.t.前に進む()
    m.t.前に進む()
    raise  # 捕まえた例外をもう一度発生させる。
`,
  pythonCustomException1: `
class OutOfBoardError(Exception):
    pass

class MyTurtle:
    def __init__(self):
        self.t = Turtle(5, 0)

    def draw_line(self):
        try:
            for i in range(4):
                if not self.t.前に進めるか():
                    raise OutOfBoardError()
                self.t.前に進む()
        except OutOfBoardError:
            self.t.左を向く()
            self.t.前に進む()

m = MyTurtle()
m.draw_line()
m.draw_line()
`,
  pythonCustomException2: `
class OutOfBoardError(Exception):
    pass

class MyTurtle:
    def __init__(self):
        self.t = Turtle(0, 5)
        self.t.右を向く()

    def draw_line(self):
        for i in range(4):
            if not self.t.前に進めるか():
                raise OutOfBoardError()
            self.t.前に進む()

m = MyTurtle()
try:
    m.draw_line()
    m.draw_line()
except OutOfBoardError:
    m.t.右を向く()
    m.t.前に進む()
`,
  pythonCustomException3: `
class OutOfBoardError(Exception):
    pass

class ColoredError(Exception):
    pass

class MyTurtle:
    def __init__(self):
        self.t = Turtle(4, 1)

    def draw_square(self):
        for i in range(4):
            if not self.t.前に進めるか():
                raise OutOfBoardError()
            if self.t.前のマスが塗られているか():
                raise ColoredError()
            self.t.前に進む()
            self.t.左を向く()

m = MyTurtle()
try:
    m.draw_square()
except OutOfBoardError:
    m.t.左を向く()
    m.t.前に進む()
except ColoredError:
    m.t.後に戻る()
    m.t.右を向く()
`,
  pythonCustomException4: `
class OutOfBoardError(Exception):
    pass

class ColoredError(Exception):
    pass

class MyTurtle:
    def __init__(self):
        self.t = Turtle(1, 2)

    def draw_square(self):
        for i in range(4):
            for j in range(2):
                if not self.t.前に進めるか():
                    raise OutOfBoardError()
                if self.t.前のマスが塗られているか():
                    raise ColoredError()
                self.t.前に進む()
            self.t.左を向く()

m = MyTurtle()
try:
    m.draw_square()
except Exception:
    m.t.左を向く()
    m.t.前に進む()
    m.t.右を向く()
`,
  pythonCustomException5: `
class OutOfBoardError(Exception):
    pass

class ColoredError(Exception):
    pass

class MyTurtle:
    def __init__(self):
        self.t = Turtle(1, 5)

    def draw_square(self, size):
        for i in range(4):
            for j in range(size):
                if not self.t.前に進めるか():
                    raise OutOfBoardError()
                if self.t.前のマスが塗られているか():
                    raise ColoredError()
                self.t.前に進む()
            self.t.左を向く()

m = MyTurtle()
for n in range(3):
    try:
        m.draw_square(n + 1)
    except OutOfBoardError:
        m.t.左を向く()
        m.t.左を向く()
    except ColoredError:
        m.t.前に進む()
        m.t.前に進む()
`,
  pythonNestedList1: `
commands = [[0, 3], [2, 1], [0, 3], [1, 3], [0, 2]]
t = Turtle(5, 0)
for i in range(len(commands)):
    count = commands[i][1]
    match commands[i][0]:
        case 0:
            for j in range(count):
                t.前に進む()
        case 1:
            for j in range(count):
                t.右を向く()
        case 2:
            for j in range(count):
                t.左を向く()
`,
  pythonNestedList2: `
commands = [[0, 2], [1], [0, 3], [2], [0, 2]]
t = Turtle(1, 1)
for i in range(len(commands)):
    match commands[i][0]:
        case 0:
            count = commands[i][1]
            for j in range(count):
                t.前に進む()
        case 1:
            t.右を向く()
        case 2:
            t.左を向く()
`,
  pythonNestedList3: `
def move_turtle(t, command):
    match command[0]:
        case "forward":
            steps = command[1]
            for i in range(steps):
                t.前に進む()
        case "right":
            t.右を向く()
        case "left":
            t.左を向く()

commands = [
    ["forward", 2],
    ["left"],
    ["forward", 4],
    ["right"],
    ["forward", 1],
]
t = Turtle(5, 2)
for i in range(len(commands)):
    move_turtle(t, commands[i])
`,
  pythonNestedList4: `
commands = [
    ["put", 4, 1],
    ["forward", 2],
    ["left"],
    ["forward", 3],
    ["right"],
    ["forward", 2],
]
t = None
for i in range(len(commands)):
    name = commands[i][0]
    match name:
        case "put":
            t = Turtle(commands[i][1], commands[i][2])
        case "forward":
            steps = commands[i][1]
            for j in range(steps):
                t.前に進む()
        case "right":
            t.右を向く()
        case "left":
            t.左を向く()
`,
  pythonNestedList5: `
commands = [
    ["put", 3, 4],
    ["left"],
    ["forward", 3],
    ["put", 1, 0],
    ["forward", 2],
    ["right"],
    ["forward", 4],
]
t = None
for i in range(len(commands)):
    name = commands[i][0]
    match name:
        case "put":
            # 変数 t が上書きされ、どこからも参照されなくなった亀は、
            # 盤面から消えることとする。
            t = Turtle(commands[i][1], commands[i][2])
        case "forward":
            steps = commands[i][1]
            for j in range(steps):
                t.前に進む()
        case "right":
            t.右を向く()
        case "left":
            t.左を向く()
`,
  pythonNestedList6: `
commands = [
    ["F", "F", "F"],
    ["F", "F", "L", "F", "F"],
    ["R", "F", "L", "F", "F"],
]
turtles = []
for n in range(len(commands)):
    turtles.append(Turtle(n + 3, 1))

for n in range(len(commands)):
    for i in range(len(commands[n])):
        command = commands[n][i]
        match command:
            case "F":
                turtles[n].前に進む()
            case "R":
                turtles[n].右を向く()
            case "L":
                turtles[n].左を向く()
`,
  pythonTripleNestedList1: `
data = [
    [[5, 0], [2, 1], [0, 4]],
    [[1, 4], [1, 1], [0, 3]],
]
turtles = []
for i in range(len(data)):
    turtles.append(Turtle(data[i][0][0], data[i][0][1]))
    for j in range(1, len(data[i])):
        count = data[i][j][1]
        match data[i][j][0]:
            case 0:
                for k in range(count):
                    turtles[i].前に進む()
            case 1:
                for k in range(count):
                    turtles[i].右を向く()
            case 2:
                for k in range(count):
                    turtles[i].左を向く()
`,
  pythonTripleNestedList2: `
data = [
    [[6, 1], ["left", 1], ["forward", 2]],
    [[1, 4], ["forward", 2], ["right", 3], ["forward", 1]],
    [[3, 5], ["right", 2], ["forward", 3]],
]
turtles = []
for i in range(len(data)):
    turtles.append(Turtle(data[i][0][0], data[i][0][1]))
    for j in range(1, len(data[i])):
        command = data[i][j][0]
        times = data[i][j][1]
        match command:
            case "forward":
                for k in range(times):
                    turtles[i].前に進む()
            case "right":
                for k in range(times):
                    turtles[i].右を向く()
            case "left":
                for k in range(times):
                    turtles[i].左を向く()
`,
  pythonTripleNestedList3: `
data = [
    [[5, 1], ["F", "L", "F", "F"]],
    [[2, 4], ["R", "F", "R", "F"]],
]
turtles = []
for i in range(len(data)):
    turtles.append(Turtle(data[i][0][0], data[i][0][1]))
    for j in range(len(data[i][1])):
        command = data[i][1][j]
        match command:
            case "F":
                turtles[i].前に進む()
            case "R":
                turtles[i].右を向く()
            case "L":
                turtles[i].左を向く()
`,
  pythonTripleNestedList4: `
data = [
    [[4, 1], ["F", "R", "F", "F"]],
    [[3, 4], ["L", "F", "L", "F"]],
    [[5, 5], ["R", "R", "F", "L", "F"]],
    [[1, 0], ["F", "L", "F", "R", "F"]],
]
turtles = []
for i in range(len(data)):
    turtles.append(Turtle(data[i][0][0], data[i][0][1]))
    for j in range(len(data[i][1])):
        command = data[i][1][j]
        match command:
            case "F":
                turtles[i].前に進む()
            case "R":
                turtles[i].右を向く()
            case "L":
                turtles[i].左を向く()
`,
};

for (const id of Object.keys(pythonOrdinaryPrograms)) pythonOrdinaryPrograms[id] = pythonOrdinaryPrograms[id].trim();
