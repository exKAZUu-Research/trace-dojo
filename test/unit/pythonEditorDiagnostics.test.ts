// @vitest-environment jsdom
import { python } from '@codemirror/lang-python';
import { diagnosticCount, forceLinting } from '@codemirror/lint';
import { EditorView } from '@codemirror/view';
import { expect, test } from 'vitest';

import { pythonChallengeBases } from '../../src/problems/catalog/python/definitions';
import { pythonEditorDiagnostics } from '../../src/problems/fillInBlank/editorDiagnostics';
import { instantiatePythonChallenge } from '../../src/problems/generation/languages/python/instantiate';

test.each([
  ['a keyword longer than its placeholder before another placeholder', 'if a:\n    b = [1]\n【1】:\n    b = b[【2】]'],
  ['a case pattern', 'match a:\n    case 1:\n        b = 1\n    【1】 2:\n        b = 2'],
])('a starter with %s shows no local syntax hint for its placeholders', async (_, program) => {
  await expectOnlyProbeReported(program);
});

test.each(pythonChallengeBases.map(({ id }) => id))(
  'the untouched fill-in-blank starter of %s shows no local syntax hint for its placeholders',
  async (id) => {
    const problem = instantiatePythonChallenge(id, 'starter-hints', 'fillInBlank');
    if (problem) await expectOnlyProbeReported(problem.displayProgram);
  }
);

async function expectOnlyProbeReported(program: string): Promise<void> {
  const view = new EditorView({
    parent: document.body,
    doc: `${program}\nprobe = (`,
    extensions: [python(), pythonEditorDiagnostics],
  });
  try {
    forceLinting(view);
    // The appended probe line proves linting ran; only it may be reported.
    await expect.poll(() => diagnosticCount(view.state)).toBe(1);
  } finally {
    view.destroy();
  }
}
