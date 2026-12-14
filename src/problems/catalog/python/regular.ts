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
};

for (const id of Object.keys(pythonOrdinaryPrograms)) pythonOrdinaryPrograms[id] = pythonOrdinaryPrograms[id].trim();
