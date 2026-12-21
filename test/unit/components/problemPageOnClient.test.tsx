// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { completionStatus } from '@codemirror/autocomplete';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, test, vi } from 'vitest';

import {
  composeWithoutSubmitting,
  expectJavaSource,
  readRenderedJavaSource,
  replaceJavaSource,
} from '../../helpers/javaEditor';

const infrastructure = vi.hoisted(() => ({
  isAdmin: false,
  userId: 'user-1',
  courseId: 'test',
  lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
  admit: vi.fn(),
  problemId: 'test3',
  save: vi.fn(),
  start: vi.fn(),
}));
vi.mock('../../../src/problems/courses/registeredCourses', async (original) => {
  const { javascriptSessionCourse, manifestSessionCourse } = await import('../../helpers/manifestSessionCourse');
  const { bindCourses } = await original<typeof Registry>();
  return {
    bindCourses: (config: Parameters<typeof bindCourses>[0]) => [
      ...bindCourses(config),
      manifestSessionCourse,
      javascriptSessionCourse,
    ],
  };
});
vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  useParams: () => ({
    courseId: infrastructure.courseId,
    lectureId: infrastructure.lectureId,
    problemId: infrastructure.problemId,
  }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('react-idle-timer', () => ({ useIdleTimer: vi.fn() }));
vi.mock('../../../src/contexts/AuthContext', () => ({
  useAuthContextSelector: (selector: (context: { isAdmin: boolean; currentUserId: string }) => unknown) =>
    selector({ isAdmin: infrastructure.isAdmin, currentUserId: infrastructure.userId }),
}));
vi.mock('../../../src/infrastructures/trpcBackend/client', () => ({
  backendTrpcReact: {
    startExercise: { useMutation: () => ({ mutateAsync: infrastructure.start }) },
    nextExercise: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    endExercise: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    submitExercise: { useMutation: () => ({ mutateAsync: infrastructure.save }) },
    submitRegularExercise: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    switchRegularExerciseToStep: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    countIncorrectSubmissions: { useQuery: () => ({ refetch: vi.fn() }) },
    admitGeneratedProblem: { useMutation: () => ({ mutateAsync: infrastructure.admit }) },
    createProblemSubmission: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    createFillInBlankSubmission: {
      useMutation: ({ onError }: { onError: (error: unknown) => void }) => ({
        mutateAsync: async (input: unknown) => {
          try {
            return await infrastructure.save(input);
          } catch (error) {
            onError(error);
            throw error;
          }
        },
      }),
    },
    updateProblemSession: {
      useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn().mockResolvedValue({ elapsedMilliseconds: 10 }) }),
    },
  },
}));
vi.mock('../../../src/problems/browserProblemRunner', async () => {
  const { nodeRunner } = await import('../../helpers/nodeProblems');
  return { getBrowserProblemRunner: () => nodeRunner };
});
vi.mock(import('../../../src/problems/generation/generateInBrowser'), async (importOriginal) => ({
  ...(await importOriginal()),
  generateMainInBrowser: vi.fn(),
}));
vi.mock(import('../../../src/problems/fillInBlank/grade'), async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, gradeFillInBlankCode: vi.fn(original.gradeFillInBlankCode) };
});

import { ChallengePageOnClient } from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/challenge/pageOnClient';
import { ProblemPageOnClient } from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/pageOnClient';
import { getRegularProgram } from '../../../src/problems/courses/mainEntries';
import type * as Registry from '../../../src/problems/courses/registeredCourses';
import { gradeFillInBlankCode } from '../../../src/problems/fillInBlank/grade';
import { generateMainInBrowser } from '../../../src/problems/generation/generateInBrowser';
import { instantiateGeneratedChallenge, instantiateMainExercise } from '../../../src/problems/generation/instantiate';
import { getLecture, getMainEntry } from '../../../src/problems/problemData';
import { instantiateProblem } from '../../helpers/blankProblem';
import { javascriptSessionCourse, manifestSessionCourse } from '../../helpers/manifestSessionCourse';
import { waitForProblemPreparation } from '../../helpers/problemPreparation';

const grade = vi.mocked(gradeFillInBlankCode);

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  infrastructure.courseId = 'test';
  infrastructure.lectureId = '8d692b48-8c19-4679-8d8f-3f27a051d44d';
  infrastructure.isAdmin = false;
  infrastructure.problemId = 'test3';
  infrastructure.userId = 'user-1';
  grade.mockReset();
  infrastructure.save.mockReset();
  infrastructure.start.mockReset();
});

test.each([
  ['executionResult', '諦めてステップ実行モードに移る'],
  ['step', 'ステップ実行モードで最初からやり直す'],
] as const)('keeps the normal header and %s control', async (problemType, controlName) => {
  await renderOrdinaryPage(problemType);
  expect(screen.getByRole('link', { name: '動作確認用' })).toBeVisible();
  expect(screen.getByRole('link', { name: '第1回' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'ステップ実行のテスト用問題(3)' })).toBeVisible();
  const control = screen.getByRole('button', { name: controlName });
  expect(control).toBeVisible();
  if (problemType === 'executionResult') {
    await userEvent.setup().hover(control);
    expect(await screen.findByText('減点になりますが、確実に問題を解けます。')).toBeInTheDocument();
  }
});

test('retains the admin next-step action', async () => {
  infrastructure.isAdmin = true;
  await renderOrdinaryPage('step');
  expect(screen.getByRole('button', { name: '次のステップに進む（管理者のみ）' })).toBeVisible();
});

const renderOrdinaryPage = async (problemType: 'executionResult' | 'step'): Promise<ReturnType<typeof render>> => {
  const rendered = render(
    <ChakraProvider>
      <ProblemPageOnClient
        initialProblemSession={
          {
            id: 10,
            problemId: 'test3',
            problemType,
            problemVariablesSeed: 'normal-component',
            traceItemIndex: problemType === 'step' ? 1 : 0,
          } as never
        }
        mainEntry={getMainEntry('test', infrastructure.lectureId, 'test3')!}
        userId="user-1"
      />
    </ChakraProvider>
  );
  await waitForProblemPreparation();
  return rendered;
};

test('an unadmitted Java exercise reopens with its session seed after the authored seed changes', async () => {
  infrastructure.courseId = manifestSessionCourse.id;
  infrastructure.lectureId = 'movement';
  infrastructure.problemId = 'drawingFixture-corner-fillInBlank';
  const entry = getMainEntry(infrastructure.courseId, infrastructure.lectureId, infrastructure.problemId)!;
  const seed = 'opened-before-authoring-change';
  const input = {
    kind: 'main' as const,
    language: entry.language,
    programTemplate: entry.program,
    seed,
    selectors: entry.selectors,
    format: 'fillInBlank' as const,
  };
  const original = (await instantiateMainExercise(input))!;
  let laterSeed: string | undefined;
  for (let attempt = 0; attempt < 32; attempt++) {
    const candidate = await instantiateMainExercise({ ...input, seed: String(attempt) });
    if (candidate && candidate.displayProgram !== original.displayProgram) {
      laterSeed = String(attempt);
      break;
    }
  }
  expect(laterSeed).toBeDefined();
  vi.mocked(generateMainInBrowser)
    .mockRejectedValueOnce(new Error('Worker unavailable'))
    .mockImplementation(instantiateMainExercise);
  infrastructure.admit.mockImplementation(({ snapshot }) => Promise.resolve(snapshot));
  const session = {
    id: 51,
    problemId: entry.id,
    problemType: 'fillInBlank',
    problemVariablesSeed: seed,
  } as never;
  const open = (authoredSeed: string): ReturnType<typeof render> =>
    render(
      <ChakraProvider>
        <ProblemPageOnClient
          initialProblemSession={session}
          mainEntry={{ ...entry, seed: authoredSeed }}
          userId="user-1"
        />
      </ChakraProvider>
    );
  const first = open(seed);
  await screen.findByRole('button', { name: 'ページを再読み込み' });
  first.unmount();
  open(laterSeed!);
  const editor = await screen.findByRole('textbox', { name: 'Javaコード' });
  expectJavaSource(editor, original.displayProgram);
});

test.each(['main', 'challenge'])('traces a JavaScript regular %s exercise without Java hints', async (mode) => {
  infrastructure.courseId = javascriptSessionCourse.id;
  infrastructure.lectureId = 'movement';
  infrastructure.problemId = 'javascriptFixture-corner-regular';
  const entry = getMainEntry(infrastructure.courseId, infrastructure.lectureId, infrastructure.problemId)!;
  const session = {
    id: 53,
    problemId: entry.id,
    problemType: 'executionResult',
    problemVariablesSeed: entry.seed,
    traceItemIndex: 0,
  };
  infrastructure.start.mockResolvedValue({
    problemFormat: 'regular',
    problemId: entry.sourceId,
    sessionId: session.id,
    programTemplate: entry.program,
    seed: entry.seed,
    problemType: session.problemType,
    traceItemIndex: 0,
    completed: false,
  });
  const { container } = render(
    <ChakraProvider>
      {mode === 'main' ? (
        <ProblemPageOnClient initialProblemSession={session as never} mainEntry={entry} userId="user-1" />
      ) : (
        <ChallengePageOnClient availableFormats={['regular', 'fillInBlank', 'bugFix']} initialFormat="regular" />
      )}
    </ChakraProvider>
  );
  expect(await screen.findByRole('button', { name: /提出/ })).toBeVisible();
  expect(container.querySelector('code')).toHaveTextContent('前に進む');
  expect(screen.queryByRole('group', { name: 'Java の構文ヒント' })).not.toBeInTheDocument();
});

test.each(['fillInBlank', 'bugFix'] as const)('a resumed JavaScript %s accepts a corrected program', async (format) => {
  const user = userEvent.setup();
  const { entry } = await renderCodeExercise(undefined, javascriptSessionCourse, format);
  const editor = await screen.findByRole('textbox', { name: 'JavaScriptコード' });
  if (format === 'fillInBlank') expect(editor).toHaveTextContent('【1】');
  else {
    await user.click(screen.getByRole('button', { name: '提出' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('不正解');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  }
  const code = entry.program + '\nconst label = `【1】`;';
  await replaceJavaSource(editor, code);
  await user.click(screen.getByRole('button', { name: '提出' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('正解です');
  expect(infrastructure.save).toHaveBeenLastCalledWith(
    expect.objectContaining({ problemId: entry.id, code, isCorrect: true })
  );
});

test('a resumed JavaScript challenge reports both verdicts for the same repair session', async () => {
  const user = userEvent.setup();
  infrastructure.courseId = javascriptSessionCourse.id;
  infrastructure.lectureId = 'movement';
  const entry = getMainEntry(infrastructure.courseId, infrastructure.lectureId, 'javascriptFixture-corner-bugFix')!;
  const exercise = (await instantiateMainExercise({
    kind: 'main',
    language: entry.language,
    programTemplate: entry.program,
    format: 'bugFix',
    selectors: entry.selectors,
    seed: entry.seed!,
  }))!;
  infrastructure.start.mockResolvedValue({
    problemId: entry.sourceId,
    problemFormat: 'bugFix',
    sessionId: 54,
    completed: false,
    ...exercise,
  });
  render(
    <ChakraProvider>
      <ChallengePageOnClient availableFormats={['regular', 'fillInBlank', 'bugFix']} initialFormat="bugFix" />
    </ChakraProvider>
  );
  const editor = await screen.findByRole('textbox', { name: 'JavaScriptコード' });
  expectJavaSource(editor, exercise.displayProgram);
  await user.click(screen.getByRole('button', { name: '提出' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('不正解');
  expect(infrastructure.save).toHaveBeenLastCalledWith(
    expect.objectContaining({ sessionId: 54, code: exercise.displayProgram, status: 'incorrect' })
  );
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  await replaceJavaSource(editor, entry.program);
  await user.click(screen.getByRole('button', { name: '提出' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('正解です');
  expect(infrastructure.save).toHaveBeenLastCalledWith(
    expect.objectContaining({ sessionId: 54, code: entry.program, status: 'correct' })
  );
});

test('JavaScript blanks show Turtle signatures and separate help for the selected method', async () => {
  const user = userEvent.setup();
  const editor = await openJavaScriptEditor('fillInBlank');
  const prefix = 'const 亀 = /* 開始位置 */ new Turtle();\n亀';
  await replaceJavaSource(editor, prefix);
  await user.keyboard('.');
  const forward = await screen.findByRole('option', { name: /^前に進む/ });
  expect(forward).toHaveTextContent('void 前に進む()');
  expect(screen.getByRole('option', { name: /^前に進めるか/ })).toHaveTextContent('boolean 前に進めるか()');
  await user.keyboard('前に進む');
  const selected = await screen.findByRole('option', { name: /^前に進む/, selected: true });
  const help = await screen.findByText('向いている方向に1マス進む');
  expect(screen.getByRole('listbox')).not.toContainElement(help);
  await user.click(selected);
  expect(readRenderedJavaSource(editor)).toBe(prefix + '.前に進む()');
});

test('JavaScript completion filters to the cursor and replaces the full call name without changing arguments', async () => {
  const user = userEvent.setup();
  const editor = await openJavaScriptEditor('bugFix');
  const prefix = 'const 亀 = new Turtle(2, 3);\n亀.';
  await replaceJavaSource(editor, prefix + '前に進む();');
  await user.keyboard('{ArrowLeft>6}{Control>} {/Control}');
  await user.click(await screen.findByRole('option', { name: /^前に進めるか/ }));
  expect(readRenderedJavaSource(editor)).toBe(prefix + '前に進めるか();');
  const args = '(2, 3);';
  await replaceJavaSource(editor, 'const 亀 = new Tu' + args);
  await user.keyboard(`{ArrowLeft>${args.length}}{Control>} {/Control}`);
  await user.click(await screen.findByRole('option', { name: /^Turtle/ }));
  expect(readRenderedJavaSource(editor)).toBe('const 亀 = new Turtle(2, 3);');
});

test.each(['Delete', 'Backspace'])(
  'JavaScript repair reopens Turtle methods after %s and refilters while typing',
  async (key) => {
    const user = userEvent.setup();
    const editor = await openJavaScriptEditor('bugFix');
    const prefix = 'const 亀 = new Turtle();\n亀.';
    await replaceJavaSource(editor, prefix + '左を向く();');
    await user.keyboard(`{ArrowLeft>3}{Shift>}{ArrowLeft>4}{/Shift}{${key}}`);
    expect(readRenderedJavaSource(editor)).toBe(prefix + '();');
    await screen.findByRole('option', { name: /^前に進む/ });
    expect(screen.getAllByRole('option')).toHaveLength(6);
    await user.keyboard('m');
    expect(readRenderedJavaSource(editor)).toBe(prefix + 'm();');
    await screen.findByRole('option', { name: /^右を向く/ });
    expect(screen.getAllByRole('option')).toHaveLength(6);
    if (key === 'Backspace') {
      await user.keyboard('{Shift>}{ArrowLeft}{/Shift}右');
      await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    }
    await user.click(screen.getByRole('option', { name: /^右を向く/ }));
    expect(readRenderedJavaSource(editor)).toBe(prefix + '右を向く();');
  }
);

test('JavaScript repair keeps matching Turtle methods when the typed text is inside their names', async () => {
  const user = userEvent.setup();
  const editor = await openJavaScriptEditor('bugFix');
  await replaceJavaSource(editor, 'const 亀 = new Turtle();\n亀.向く();');
  await user.keyboard('{ArrowLeft>3}{Control>} {/Control}');
  await screen.findByRole('option', { name: /^右を向く/ });
  expect(screen.getByRole('option', { name: /^左を向く/ })).toBeVisible();
  expect(screen.getAllByRole('option')).toHaveLength(2);
  expect(screen.getByRole('option', { selected: true })).toHaveTextContent(/^[左右]を向く/);
});

test('JavaScript repair waits for Japanese composition to finish before suggesting a method', async () => {
  const user = userEvent.setup();
  const editor = await openJavaScriptEditor('bugFix');
  const prefix = 'const 亀 = new Turtle();\n亀.';
  await replaceJavaSource(editor, prefix + '();');
  await user.keyboard('{ArrowLeft>3}');
  const view = EditorView.findFromDOM(editor);
  if (!view) throw new Error('Mounted CodeMirror view is unavailable');
  fireEvent.compositionStart(editor);
  act(() => view.dispatch({ ...view.state.replaceSelection('前'), userEvent: 'input.type.compose' }));
  expect(completionStatus(view.state)).toBe('pending');
  await waitFor(() => expect(completionStatus(view.state)).not.toBe('pending'));
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  fireEvent.compositionEnd(editor, { data: '前' });
  await user.click(await screen.findByRole('option', { name: /^前に進む/ }));
  expect(readRenderedJavaSource(editor)).toBe(prefix + '前に進む();');
});

test('JavaScript repairs highlight a Japanese Turtle method like a standalone function call', async () => {
  const editor = await openJavaScriptEditor('bugFix');
  await replaceJavaSource(editor, 'const 亀 = new Turtle();\n亀.前に進む();\n描く();');
  const code = within(editor);
  const method = await code.findByText('前に進む');
  expect(getComputedStyle(method).color).toBe(getComputedStyle(code.getByText('描く')).color);
  expect(getComputedStyle(method).color).not.toBe(getComputedStyle(editor).color);
});

test('JavaScript completion offers editable for and if snippets with Japanese explanations', async () => {
  const user = userEvent.setup();
  const editor = await openJavaScriptEditor('bugFix');
  await replaceJavaSource(editor, 'le');
  await user.keyboard('{Control>} {/Control}');
  expect(await screen.findByRole('option', { name: /^let.*変数/ })).toBeVisible();
  await user.keyboard('{Escape}');
  await replaceJavaSource(editor, 'fo');
  await user.keyboard('{Control>} {/Control}');
  await user.click(await screen.findByRole('option', { name: /^for.*繰り返/ }));
  await user.paste('step');
  await user.keyboard('{Tab}');
  await user.paste('3');
  expect(readRenderedJavaSource(editor)).toMatch(/for\s*\(let step = 0; step < 3; step\+\+\)/);
  await user.keyboard('{Escape}');
  await replaceJavaSource(editor, 'if');
  await user.keyboard('{Control>} {/Control}');
  await user.click(await screen.findByRole('option', { name: /^if.*条件/ }));
  await user.paste('x > 0');
  expect(readRenderedJavaSource(editor)).toMatch(/if\s*\(x > 0\)\s*\{/);
  expect(grade).not.toHaveBeenCalled();
});

test('JavaScript completion distinguishes visible variables from source words after edits', async () => {
  const user = userEvent.setup();
  const editor = await openJavaScriptEditor('fillInBlank');
  for (const name of ['座標X', '座標Y']) {
    await replaceJavaSource(editor, `let ${name} = 3;\n{ const 座標外 = 4; }\nconst 亀 = new Turtle(座`);
    await user.keyboard('{Control>} {/Control}');
    const variable = await screen.findByRole('option', { name });
    expect(variable.querySelector('.cm-completionIcon-variable')).toBeInTheDocument();
    expect(screen.getAllByRole('option', { name: /^座標外/ })).toHaveLength(1);
    expect(screen.getByRole('option', { name: '座標外コード内の単語' })).toBeVisible();
    if (name === '座標Y') expect(screen.queryByRole('option', { name: /^座標X/ })).not.toBeInTheDocument();
    await user.click(variable);
    expect(readRenderedJavaSource(editor).endsWith('new Turtle(' + name)).toBe(true);
  }
});

test('JavaScript completion finds functions and code words in unfinished code, excluding literals and comments', async () => {
  const user = userEvent.setup();
  const editor = await openJavaScriptEditor('bugFix');
  const prefix = `// drawComment
/* drawBlock */
const text = "drawString";
const re = /drawRegex/;
function drawLine() {}
drawOther();
if (`;
  await replaceJavaSource(editor, prefix + 'drawHere');
  await user.keyboard('{ArrowLeft>4}{Control>} {/Control}');
  const fn = await screen.findByRole('option', { name: 'drawLineコード内の関数' });
  expect(screen.getByRole('option', { name: 'drawOtherコード内の単語' })).toBeVisible();
  expect(screen.queryByRole('option', { name: /^draw(Comment|Block|String|Regex|Here)/ })).not.toBeInTheDocument();
  await user.click(fn);
  expect(readRenderedJavaSource(editor)).toBe(prefix + 'drawLine');
});

test('JavaScript completion excludes Java keywords and suppresses unrelated Turtle suggestions', async () => {
  const user = userEvent.setup();
  const editor = await openJavaScriptEditor('bugFix');
  const view = EditorView.findFromDOM(editor);
  if (!view) throw new Error('Mounted CodeMirror view is unavailable');
  for (const source of [
    'pub',
    'const 亀 = new Turtle(); 亀.m',
    '// fo',
    'const s = "fo',
    'const 亀 = new Turtle(); { let 亀 = 0; 亀.前',
    'const 亀 = new Turtle(); 亀.前に進む(); other.前',
  ]) {
    await replaceJavaSource(editor, source);
    fireEvent.keyDown(editor, { key: ' ', code: 'Space', ctrlKey: true });
    fireEvent.keyUp(editor, { key: ' ', code: 'Space', ctrlKey: true });
    expect(completionStatus(view.state)).toBe('pending');
    await waitFor(() => expect(completionStatus(view.state)).not.toBe('pending'));
    expect(screen.queryByRole('option', { name: /^(public|for|前に進む)/ })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
  }
});

async function openJavaScriptEditor(format: 'fillInBlank' | 'bugFix'): Promise<HTMLElement> {
  await renderCodeExercise(undefined, javascriptSessionCourse, format);
  return await screen.findByRole('textbox', { name: 'JavaScriptコード' });
}

const incorrectRepair = 'class Main { public static void main(String[] args) {} }';

test('a resumed repair restores submitted code and grades against the admitted target', async () => {
  vi.mocked(generateMainInBrowser).mockClear();
  const { entry } = await renderCodeExercise(incorrectRepair);
  const editor = await screen.findByRole('textbox', { name: 'Javaコード' });
  expectJavaSource(editor, incorrectRepair);
  await replaceJavaSource(editor, entry.program.trim());
  await userEvent.setup().click(screen.getByRole('button', { name: '提出' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('正解です');
  expect(infrastructure.save).toHaveBeenCalledWith(
    expect.objectContaining({ sessionId: 52, problemId: entry.id, problemFormat: 'bugFix', isCorrect: true })
  );
  expect(generateMainInBrowser).not.toHaveBeenCalled();
});

test('a repair completed in another tab prompts a reload', async () => {
  await renderCodeExercise(incorrectRepair);
  await screen.findByRole('textbox', { name: 'Javaコード' });
  infrastructure.save.mockRejectedValueOnce({ data: { code: 'CONFLICT' } });
  await userEvent.setup().click(screen.getByRole('button', { name: '提出' }));
  expect(await screen.findByRole('button', { name: 'ページを再読み込み' })).toBeVisible();
});

test('a submitted repair does not mask a newer submission from another device', async () => {
  const { view } = await renderCodeExercise();
  await replaceJavaSource(await screen.findByRole('textbox', { name: 'Javaコード' }), incorrectRepair);
  await userEvent.setup().click(screen.getByRole('button', { name: '提出' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('不正解');
  view.unmount();
  const newer = incorrectRepair + ' // revised';
  await renderCodeExercise(newer);
  expectJavaSource(await screen.findByRole('textbox', { name: 'Javaコード' }), newer);
});

test('reset after an incorrect repair survives reopening the session with the submitted code', async () => {
  const user = userEvent.setup();
  const { view } = await renderCodeExercise();
  const editor = await screen.findByRole('textbox', { name: 'Javaコード' });
  const starter = readRenderedJavaSource(editor);
  await replaceJavaSource(editor, incorrectRepair);
  await user.click(screen.getByRole('button', { name: '提出' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('不正解');
  expect(infrastructure.save).toHaveBeenCalledWith(
    expect.objectContaining({ code: incorrectRepair, isCorrect: false })
  );
  await user.keyboard('{Escape}');
  await user.click(await screen.findByRole('button', { name: 'リセット' }));
  await user.click(await screen.findByRole('button', { name: 'リセットする' }));
  await waitFor(() => expectJavaSource(editor, starter));
  view.unmount();
  await renderCodeExercise(incorrectRepair);
  expectJavaSource(await screen.findByRole('textbox', { name: 'Javaコード' }), starter);
});

async function renderCodeExercise(
  lastSubmittedCode?: string,
  course = manifestSessionCourse,
  format: 'bugFix' | 'fillInBlank' = 'bugFix'
): Promise<{
  view: ReturnType<typeof render>;
  entry: NonNullable<ReturnType<typeof getMainEntry>>;
}> {
  infrastructure.courseId = course.id;
  infrastructure.lectureId = 'movement';
  infrastructure.problemId = course.problemIdPrefix + 'corner-' + format;
  const entry = getMainEntry(infrastructure.courseId, infrastructure.lectureId, infrastructure.problemId)!;
  const snapshot = (await instantiateMainExercise({
    kind: 'main',
    language: entry.language,
    programTemplate: entry.program,
    seed: entry.seed!,
    selectors: entry.selectors,
    format,
  }))!;
  const session = {
    id: 52,
    problemId: entry.id,
    problemType: entry.format,
    problemVariablesSeed: entry.seed,
    generatedProblem: JSON.stringify(snapshot),
  } as never;
  const view = render(
    <ChakraProvider>
      <ProblemPageOnClient
        initialProblemSession={session}
        mainEntry={entry}
        lastSubmittedCode={lastSubmittedCode}
        userId="user-1"
      />
    </ChakraProvider>
  );
  return { view, entry };
}

const renderBlankChallenge = async (
  problemId: 'fillInBlank1' | 'fillInBlank2' = 'fillInBlank2',
  userId = 'user-1',
  sessionId = 10
): Promise<ReturnType<typeof render>> => {
  infrastructure.userId = userId;
  const problem = await instantiateProblem(problemId, 'normal-component');
  infrastructure.start.mockResolvedValue({
    problemFormat: 'fillInBlank',
    sessionId,
    problemId,
    displayProgram: problem.displayProgram,
    finalBoard: problem.finalBoard,
    finalTurtles: problem.finalTurtles,
    blankCount: problem.blankAnswers.length,
    completed: false,
  });
  return render(
    <ChakraProvider>
      <ChallengePageOnClient availableFormats={['regular', 'fillInBlank', 'bugFix']} initialFormat="fillInBlank" />
    </ChakraProvider>
  );
};

const expectedSubmission = (code: string): Record<string, unknown> => ({
  courseId: 'test',
  lectureId: '8d692b48-8c19-4679-8d8f-3f27a051d44d',
  sessionId: 10,
  code,
  status: 'incorrect',
});

test('full-source editing submits exact multiline code only on explicit Submit and hides expected variables', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(editor).toHaveAttribute('aria-multiline', 'true');
  expect(editor).not.toHaveAttribute('aria-describedby');
  expect(screen.queryByText(/Tab.*(?:Escape|Esc|インデント)/)).not.toBeInTheDocument();
  expect(editor.textContent).toContain('【1】');
  expect(screen.queryByText('実行後の変数の値')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '実行後の盤面' })).toBeVisible();
  const code = '  class Edited {\n  public static void main(String[] args) { int renamed = 3; }\n}\n';
  await replaceJavaSource(editor, code);
  await user.keyboard('{End}{Enter}');
  composeWithoutSubmitting(editor);
  expect(grade).not.toHaveBeenCalled();
  await replaceJavaSource(editor, code);
  await user.click(screen.getByRole('button', { name: '提出' }));
  await waitFor(() => expect(infrastructure.save).toHaveBeenCalledWith(expectedSubmission(code)));
  expectJavaSource(editor, code);
});

test('unfinished code-context placeholders show local feedback only when Submit is pressed', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  await screen.findByRole('textbox', { name: /Java/ });
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: '提出' }));
  const header = await screen.findByText(/未入力|未完成|空欄.*(?:残|入力)/);
  await waitFor(() => expect(header).toBeVisible());
  expect(grade).not.toHaveBeenCalled();
});

test('marker-looking comments, strings, character literals, and text blocks are submitted as ordinary source', async () => {
  grade.mockResolvedValue({ status: 'ungradable', detail: 'provider offline' });
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const code = `class Literals {
  public static void main(String[] args) {
    // 【1】
    /* 【2】 */
    String text = "【3】";
    char start = '【';
    String block = """
      【4】
      """;
  }
}`;
  await replaceJavaSource(editor, code);
  await user.click(screen.getByRole('button', { name: '提出' }));
  await waitFor(() => expect(grade).toHaveBeenCalledWith(expect.anything(), expect.anything(), code, 'java'));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('採点できませんでした');
  expect(readRenderedJavaSource(editor)).toBe(code);
  expect(editor).toHaveAttribute('contenteditable', 'false');
  expect(screen.getByRole('button', { hidden: true, name: '元に戻す' })).toBeDisabled();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  await user.click(screen.getByRole('button', { name: '元に戻す' }));
  expect(readRenderedJavaSource(editor)).not.toBe(code);
  await user.click(screen.getByRole('button', { name: 'やり直す' }));
  expect(readRenderedJavaSource(editor)).toBe(code);
  expect(grade).toHaveBeenCalledTimes(1);
  expect(infrastructure.save).not.toHaveBeenCalled();
});

test('a network failure preserves edited source and releases the pending state', async () => {
  let reject!: (error: Error) => void;
  infrastructure.save.mockReturnValue(
    new Promise((_resolve, _reject) => {
      reject = _reject;
    })
  );
  const user = userEvent.setup();
  await renderBlankChallenge('fillInBlank1');
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const code = 'class MyProgram { public static void main(String[] args) {} }';
  const starter = readRenderedJavaSource(editor);
  await replaceJavaSource(editor, code);
  await user.click(screen.getByRole('button', { name: '提出' }));
  await waitFor(() => expect(infrastructure.save).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button', { name: '元に戻す' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'やり直す' })).toBeDisabled();
  expect(editor).toHaveAttribute('contenteditable', 'false');
  await act(async () => reject(new Error('controlled offline transport')));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('提出できませんでした');
  expectJavaSource(editor, code);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
  await user.click(screen.getByRole('button', { name: '元に戻す' }));
  expect(readRenderedJavaSource(editor)).toBe(starter);
  await user.click(screen.getByRole('button', { name: 'やり直す' }));
  expect(readRenderedJavaSource(editor)).toBe(code);
  expect(infrastructure.save).toHaveBeenCalledTimes(1);
});

test.each(['edited', 'empty'] as const)(
  'Reset restores the exact starter from %s source without submitting',
  async (source) => {
    const user = userEvent.setup();
    await renderBlankChallenge();
    const editor = await screen.findByRole('textbox', { name: /Java/ });
    const starter = readRenderedJavaSource(editor);
    expect(starter).toContain('【1】');
    expect(starter).toContain('\n');
    const edited = 'class Edited {\n  int value = 42;\n}\n';
    await replaceJavaSource(editor, edited);
    expect(readRenderedJavaSource(editor)).toBe(edited);
    if (source === 'empty') {
      await user.click(editor);
      await user.keyboard('{Control>}a{/Control}{Backspace}');
      await waitFor(() => expect(readRenderedJavaSource(editor)).toBe(''));
    }
    expect(readRenderedJavaSource(editor)).not.toBe(starter);
    const draft = readRenderedJavaSource(editor);
    await user.click(screen.getByRole('button', { name: 'リセット' }));
    await waitFor(() => expect(screen.getByRole('alertdialog')).toBeVisible());
    expect(readRenderedJavaSource(editor)).toBe(draft);
    await user.click(screen.getByRole('button', { name: 'リセットする' }));
    await waitFor(() => expect(readRenderedJavaSource(editor)).toBe(starter));
    expect(grade).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  }
);

test('editor zoom preserves source and both undo and redo history without grading', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const starter = readRenderedJavaSource(editor);
  const draft = 'class Draft {\n  // 日本語のコメント\n  int value = 42;\n}\n';
  await replaceJavaSource(editor, draft);
  const zoomOut = screen.getByRole('button', { name: 'コードを縮小' });
  const zoomIn = screen.getByRole('button', { name: 'コードを拡大' });
  const undo = screen.getByRole('button', { name: '元に戻す' });
  const redo = screen.getByRole('button', { name: 'やり直す' });
  for (const control of [zoomOut, zoomIn]) expect(control).toHaveAttribute('type', 'button');

  await user.click(zoomIn);
  await user.click(zoomOut);
  expect(readRenderedJavaSource(editor)).toBe(draft);
  expect(undo).toBeEnabled();
  expect(redo).toBeDisabled();
  await user.click(undo);
  expect(readRenderedJavaSource(editor)).toBe(starter);
  expect(undo).toBeDisabled();
  expect(redo).toBeEnabled();

  await user.click(zoomOut);
  await user.click(zoomIn);
  expect(readRenderedJavaSource(editor)).toBe(starter);
  expect(undo).toBeDisabled();
  expect(redo).toBeEnabled();
  await user.click(redo);
  expect(readRenderedJavaSource(editor)).toBe(draft);
  expect(grade).not.toHaveBeenCalled();
});

test('editor zoom reaches each bound and permits reversing direction', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const starter = readRenderedJavaSource(editor);
  const zoomOut = screen.getByRole<HTMLButtonElement>('button', { name: 'コードを縮小' });
  const zoomIn = screen.getByRole<HTMLButtonElement>('button', { name: 'コードを拡大' });
  expect(zoomOut).toBeEnabled();
  expect(zoomIn).toBeEnabled();
  for (const [towardBound, reverse] of [
    [zoomIn, zoomOut],
    [zoomOut, zoomIn],
  ] as const) {
    for (let attempts = 0; attempts < 32 && !towardBound.disabled; attempts++) await user.click(towardBound);
    expect(towardBound).toBeDisabled();
    expect(reverse).toBeEnabled();
    await user.click(towardBound);
    expect(towardBound).toBeDisabled();
    await user.click(reverse);
    expect(towardBound).toBeEnabled();
    expect(readRenderedJavaSource(editor)).toBe(starter);
  }
  expect(screen.getByRole('button', { name: '元に戻す' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'やり直す' })).toBeDisabled();
  expect(grade).not.toHaveBeenCalled();
});

test('editor shares keyboard and toolbar history and confirms an isolated undoable reset', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const starter = readRenderedJavaSource(editor);
  const undo = screen.getByRole('button', { name: '元に戻す' });
  const redo = screen.getByRole('button', { name: 'やり直す' });
  const reset = screen.getByRole('button', { name: 'リセット' });
  const submit = screen.getByRole('button', { name: '提出' });
  const controls = screen.getAllByRole('button');
  expect(controls.slice(controls.indexOf(undo), controls.indexOf(submit) + 1)).toEqual([undo, redo, reset, submit]);
  expect(undo).toBeDisabled();
  expect(redo).toBeDisabled();
  await user.click(reset);
  await user.click(await screen.findByRole('button', { name: 'リセットする' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(undo).toBeDisabled();
  expect(redo).toBeDisabled();

  const draft = 'class Draft {\n  int value = 42;\n}\n';
  await replaceJavaSource(editor, draft);
  expect(undo).toBeEnabled();
  await user.click(undo);
  expect(readRenderedJavaSource(editor)).toBe(starter);
  expect(redo).toBeEnabled();
  await user.click(reset);
  const cancel = await screen.findByRole('button', { name: 'キャンセル' });
  await waitFor(() => expect(cancel).toHaveFocus());
  expect(editor).toHaveAttribute('contenteditable', 'false');
  for (const control of [undo, redo, reset, submit]) expect(control).toBeDisabled();
  fireEvent.keyDown(editor, { key: 'y', code: 'KeyY', keyCode: 89, ctrlKey: true });
  expect(readRenderedJavaSource(editor)).toBe(starter);
  await user.click(cancel);
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  await waitFor(() => expect(reset).toHaveFocus());
  expect(redo).toBeEnabled();
  await user.click(redo);
  expect(readRenderedJavaSource(editor)).toBe(draft);

  await user.click(editor);
  fireEvent.keyDown(editor, { key: 'z', code: 'KeyZ', keyCode: 90, ctrlKey: true });
  expect(readRenderedJavaSource(editor)).toBe(starter);
  expect(undo).toBeDisabled();
  expect(redo).toBeEnabled();
  await user.click(reset);
  await screen.findByRole('alertdialog');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(readRenderedJavaSource(editor)).toBe(starter);
  expect(redo).toBeEnabled();
  await user.click(editor);
  fireEvent.keyDown(editor, { key: 'y', code: 'KeyY', keyCode: 89, ctrlKey: true });
  expect(readRenderedJavaSource(editor)).toBe(draft);
  expect(undo).toBeEnabled();
  expect(redo).toBeDisabled();

  await user.click(reset);
  await screen.findByRole('alertdialog');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(readRenderedJavaSource(editor)).toBe(draft);
  await user.click(reset);
  await user.click(await screen.findByRole('button', { name: 'リセットする' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(readRenderedJavaSource(editor)).toBe(starter);
  await user.click(undo);
  expect(readRenderedJavaSource(editor)).toBe(draft);
  await user.click(redo);
  expect(readRenderedJavaSource(editor)).toBe(starter);
  await user.click(undo);
  await user.click(undo);
  expect(readRenderedJavaSource(editor)).toBe(starter);
  expect(undo).toBeDisabled();
  const replacement = 'class Replacement {\n  int other = 7;\n}\n';
  await replaceJavaSource(editor, replacement);
  expect(readRenderedJavaSource(editor)).toBe(replacement);
  expect(redo).toBeDisabled();
  expect(grade).not.toHaveBeenCalled();
});

test('local hints identify a missing operand and disappear after a repair without grading', async () => {
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  await replaceJavaSource(editor, 'class Main { void draw() { int x = ; } }');
  await waitFor(() => expect(document.querySelector('.cm-lintRange-error')).toBeInTheDocument());
  fireEvent.keyDown(editor, { key: 'M', code: 'KeyM', keyCode: 77, ctrlKey: true, shiftKey: true });
  const panel = await screen.findByRole('listbox', { name: 'Diagnostics' });
  expect(await within(panel).findByText(/「=」.*代入する値/)).toBeVisible();
  expect(panel.querySelector('.cm-diagnosticSource')).not.toBeInTheDocument();
  await replaceJavaSource(editor, 'class Main { void draw() { int x = 1 + ; } }');
  expect(await within(panel).findByText(/「\+」.*計算する値/)).toBeVisible();
  expect(within(panel).queryByText(/「=」.*代入する値/)).not.toBeInTheDocument();
  await replaceJavaSource(editor, 'class Main { void draw() { int x = 1 + 2; } }');
  await waitFor(() => expect(document.querySelector('.cm-lintRange-error')).not.toBeInTheDocument());
  expect(within(panel).queryByText(/右側/)).not.toBeInTheDocument();
  await replaceJavaSource(editor, 'class Main { void draw() { int x = true; missing(); } }');
  await waitFor(() => expect(document.querySelector('.cm-lintRange-error')).not.toBeInTheDocument());
  await replaceJavaSource(editor, 'class Main { void draw() { int x = 【1】; } }');
  expect(document.querySelector('.cm-lintRange-error')).not.toBeInTheDocument();
  await replaceJavaSource(editor, 'class Main {\n void draw() {\n  int x = 【1】;\n  int y = ;\n  【2】\n }\n}');
  await waitFor(() => expect(document.querySelectorAll('.cm-lintRange-error')).toHaveLength(1));
  const hinted = document.querySelector('.cm-lintRange-error')?.closest('.cm-line');
  expect(hinted).toHaveTextContent('int y = ;');
  expect(grade).not.toHaveBeenCalled();
});

test('local hints keep uncertain recovery generic without flagging valid literal and empty-expression forms', async () => {
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const user = userEvent.setup();
  await user.click(editor);
  fireEvent.keyDown(editor, { key: 'M', code: 'KeyM', keyCode: 77, ctrlKey: true, shiftKey: true });
  const panel = await screen.findByRole('listbox', { name: 'Diagnostics' });
  const uncertainSources = [
    'class Main { void f() { String s = "broken;\n int x = ; } }',
    'class Main { void f() { /* broken\n int x = ; } }',
    'class Main { void f() { int x = 1; x += ; } }',
    'class Main { void f() { boolean x = true && ; } }',
    'class Main { void f() { int x = -; } }',
    'class Main { void f() { move(1; int x = ; } }',
    String.raw`class Main { void f() { int x = ; } } // \u000a`,
  ];
  for (const code of uncertainSources) {
    await replaceJavaSource(editor, code);
    await waitFor(() => expect(panel, code).toHaveTextContent(/コード全体で/));
    expect(panel).not.toHaveTextContent(/代入する値|計算する値/);
  }
  await replaceJavaSource(
    editor,
    `class Main {
    void f() {
      String 文字 = "= ; + ; /*";
      char 記号 = '+';
      String block = """
        = ; + ; // /*
        """;
      /* = ; + ; */
      for (;;) { break; }
      return;
    }
  }
  class Probe { void f() { move(1; } }`
  );
  expect(await within(panel).findAllByText(/コード全体で/)).toHaveLength(1);
  expect(panel).not.toHaveTextContent(/代入する値|計算する値/);
  const lines = [...editor.querySelectorAll('.cm-line')];
  const probeLine = lines.at(-1);
  expect(probeLine).toHaveTextContent('class Probe');
  expect(probeLine?.querySelector('.cm-lintRange-error')).toBeInTheDocument();
  for (const line of lines.slice(0, -1)) {
    expect(line.querySelector('.cm-lintRange-error, .cm-lintPoint-error')).not.toBeInTheDocument();
  }
  expect(grade).not.toHaveBeenCalled();
});

test('compiler feedback becomes historical on edit and undo never restores compiler annotations', async () => {
  const message = 'この呼び出し方に合う名前が見つかりません。';
  grade.mockResolvedValue({
    status: 'incorrect',
    detail: 'Compile error.',
    diagnostics: [{ line: 3, message }],
  });
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  await replaceJavaSource(editor, 'class Main {\n public static void main(String[] args) {\n  missing();\n }\n}');
  await user.click(screen.getByRole('button', { name: '提出' }));
  await waitFor(() => expect(screen.getByRole('alertdialog')).toBeVisible());
  expect(screen.getAllByText(message, { exact: true, normalizer: (text) => text }).length).toBeGreaterThan(0);
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(screen.getByText(message, { exact: true, normalizer: (text) => text })).toBeVisible();
  await waitFor(() => expect(document.querySelector('.cm-lintRange-error')).toBeInTheDocument());
  await user.click(editor);
  await user.keyboard('{Control>}{End}{/Control} ');
  expect(document.querySelector('.cm-lintRange-error')).not.toBeInTheDocument();
  const report = screen.getByRole('region', { name: '前回提出したコードの確認結果' });
  expect(within(report).getByText(message)).toBeVisible();
  const notice = within(report).getByRole('status');
  expect(notice).toHaveTextContent(/前回提出.*もう一度提出/);
  expect(notice).not.toHaveAttribute('aria-live', 'assertive');
  expect(notice).not.toHaveAttribute('aria-live', 'off');
  expect(within(report).getByRole('heading', { name: '前回提出したコードの確認結果' })).toBeVisible();
  expect(notice).not.toHaveTextContent(message);
  await user.click(screen.getByRole('button', { name: '元に戻す' }));
  expect(readRenderedJavaSource(editor)).toBe(
    'class Main {\n public static void main(String[] args) {\n  missing();\n }\n}'
  );
  expect(screen.getByRole('region', { name: '前回提出したコードの確認結果' })).toHaveTextContent(message);
  expect(document.querySelector('.cm-lintRange-error')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'やり直す' }));
  expect(screen.getByRole('region', { name: '前回提出したコードの確認結果' })).toHaveTextContent(message);
  expect(document.querySelector('.cm-lintRange-error')).not.toBeInTheDocument();
  expect(infrastructure.save).toHaveBeenCalledTimes(1);
});

test.each([
  { input: '亀.前|', option: /前に進む/, expected: '亀.前に進む()' },
  { input: 'if (亀.前|) {}', option: /前に進めるか/, expected: 'if (亀.前に進めるか()) {}' },
  { input: '亀.前|\n亀.右を向く();', option: /前に進む/, expected: '亀.前に進む()\n亀.右を向く();' },
  { input: '亀.前|();', option: /前に進む/, expected: '亀.前に進む();' },
  { input: '亀.|();', option: /前に進む/, expected: '亀.前に進む();' },
  { input: '亀.前|に進む();', option: /前に進めるか/, expected: '亀.前に進めるか();' },
  { input: 'Turtle[] ts = new Tu|[3];', option: /^Turtle亀を作る$/, expected: 'Turtle[] ts = new Turtle[3];' },
  { input: 'new Tu|;', option: /^Turtle亀を作る$/, expected: 'new Turtle();' },
  { input: 'new Tu|(2, 3);', option: /^Turtle亀を作る$/, expected: 'new Turtle(2, 3);' },
  { input: 'new /* start */ Tu| (2, 3);', option: /^Turtle亀を作る$/, expected: 'new /* start */ Turtle (2, 3);' },
])(
  'Turtle call completion inserts exact source and undoes in one step for $input',
  async ({ input, option, expected }) => {
    const user = userEvent.setup();
    await renderBlankChallenge();
    const editor = await screen.findByRole('textbox', { name: /Java/ });
    const prefix = 'class Main { void draw() { Turtle 亀 = new Turtle(); ';
    const original = prefix + input.replace('|', '');
    await replaceJavaSource(editor, original);
    const after = input.length - input.indexOf('|') - 1;
    if (after) await user.keyboard(`{ArrowLeft>${after}}`);
    await user.keyboard('{Control>} {/Control}');
    await user.click(await screen.findByRole('option', { name: option }));
    expect(readRenderedJavaSource(editor)).toBe(prefix + expected);
    await user.click(screen.getByRole('button', { name: '元に戻す' }));
    expect(readRenderedJavaSource(editor)).toBe(original);
    expect(grade).not.toHaveBeenCalled();
  }
);

test.each([
  { input: '亀.\n«  前»();', option: /前に進む/, expected: '亀.\n  前に進む();' },
  { input: 'new\n«  Tu»(2, 3);', option: /^Turtle亀を作る$/, expected: 'new\n  Turtle(2, 3);' },
  { input: 'new«\n  Tu»(2, 3);', option: /^Turtle亀を作る$/, expected: 'new\n  Turtle(2, 3);' },
  { input: '亀.«前()»;', option: /前に進む/, expected: '亀.前に進む();' },
  { input: '亀.«右を向く»();', option: /左を向く/, expected: '亀.左を向く();' },
  { input: 'new «Foo»(2, 3);', option: /^Turtle亀を作る$/, expected: 'new Turtle(2, 3);' },
  { input: 'int[] a = new« Foo»[3];', option: /^Turtle亀を作る$/, expected: 'int[] a = new Turtle[3];' },
  {
    input: 'int[] a = new «Foo»[3];\nString s = "«F»ooCount";',
    option: /^intJavaキーワード$/,
    expected: 'int[] a = new int[3];\nString s = "intooCount";',
  },
  { input: 'new «Tu(2, 3)»;', option: /^Turtle亀を作る$/, expected: 'new Turtle(2, 3);' },
  { input: 'Turtle[] ts = new «Tu[3]»;', option: /^Turtle亀を作る$/, expected: 'Turtle[] ts = new Turtle[3];' },
  { input: '亀.前«に進む»();', option: /前に進めるか/, expected: '亀.前に進めるか();' },
  { input: '亀.\n«  【1】»();', option: /前に進む/, expected: '亀.\n  前に進む();' },
  { input: '亀.前|();\n亀.前|;', option: /前に進む/, expected: '亀.前に進む();\n亀.前に進む();' },
  { input: '亀.前|\n亀.前|()', option: /前に進む/, expected: '亀.前に進む()\n亀.前に進む()' },
  {
    input: '亀.前|\n/* 2 */ 亀.前|',
    option: /前に進む/,
    expected: '亀.前に進む()\n/* 2 */ 亀.前に進む()',
  },
  {
    input: 'Turtle a = new Tu|(2, 3);\nTurtle b = new Tu|;',
    option: /^Turtle亀を作る$/,
    expected: 'Turtle a = new Turtle(2, 3);\nTurtle b = new Turtle();',
  },
  {
    input: 'Turtle[] a = new Tu|[3];\nTurtle b = new Tu|;',
    option: /^Turtle亀を作る$/,
    expected: 'Turtle[] a = new Turtle[3];\nTurtle b = new Turtle();',
  },
  {
    input: '亀.\n«  前»();\n亀.\n«    前»;',
    option: /前に進む/,
    expected: '亀.\n  前に進む();\n亀.\n    前に進む();',
  },
  { input: '亀.前に進む|();\n亀.前に進む|;', option: /前に進む/, expected: '亀.前に進む();\n亀.前に進む();' },
  { input: '亀.前|\n();', option: /前に進む/, expected: '亀.前に進む\n();' },
  { input: '亀.前| /* move */\n();', option: /前に進む/, expected: '亀.前に進む /* move */\n();' },
  { input: '亀.前| // move\n();', option: /前に進む/, expected: '亀.前に進む // move\n();' },
  { input: 'new Tu|\n(2, 3);', option: /^Turtle亀を作る$/, expected: 'new Turtle\n(2, 3);' },
  { input: 'new Tu| /* coords */ (2, 3);', option: /^Turtle亀を作る$/, expected: 'new Turtle /* coords */ (2, 3);' },
  { input: 'new Tu| /* size */\n[3];', option: /^Turtle亀を作る$/, expected: 'new Turtle /* size */\n[3];' },
  { input: '亀.\n  前|();', option: /前に進む/, expected: '亀.\n  前に進む();' },
  {
    input: '亀.|\n  for (int i = 0; i < 4; i++) {}',
    option: /前に進む/,
    expected: '亀.前に進む()\n  for (int i = 0; i < 4; i++) {}',
  },
  { input: '亀.|\n亀.右を向く();', option: /前に進む/, expected: '亀.前に進む()\n亀.右を向く();' },
  {
    input: 'Turtle a = new |\nTurtle b = new Turtle();',
    option: /^Turtle亀を作る$/,
    expected: 'Turtle a = new Turtle()\nTurtle b = new Turtle();',
  },
  { input: '亀.前|\n(亀).右を向く();', option: /前に進む/, expected: '亀.前に進む()\n(亀).右を向く();' },
  { input: '亀.前|\n(x)++;', option: /前に進む/, expected: '亀.前に進む()\n(x)++;' },
  { input: 'new Tu|\n(x)++;', option: /^Turtle亀を作る$/, expected: 'new Turtle()\n(x)++;' },
  {
    input: '亀.前| /* note */\n((Turtle) 亀).右を向く();',
    option: /前に進む/,
    expected: '亀.前に進む() /* note */\n((Turtle) 亀).右を向く();',
  },
  {
    input: '亀.前|\n(new java.util.TreeMap<String, Turtle>(turtles)).firstEntry().getValue().右を向く();',
    option: /前に進む/,
    expected: '亀.前に進む()\n(new java.util.TreeMap<String, Turtle>(turtles)).firstEntry().getValue().右を向く();',
  },
  { input: 'new Tu|\n(2, 3).右を向く();', option: /^Turtle亀を作る$/, expected: 'new Turtle\n(2, 3).右を向く();' },
  {
    input: 'new |\n  for (int i = 0; i < 4; i++) {}',
    option: /^Turtle亀を作る$/,
    expected: 'new Turtle()\n  for (int i = 0; i < 4; i++) {}',
  },
])(
  'Turtle call completion supports selections, multiple cursors, comments and multiline edits for $input',
  async ({ input, option, expected }) => {
    const user = userEvent.setup();
    await renderBlankChallenge();
    const editor = await screen.findByRole('textbox', { name: /Java/ });
    const prefix = 'class Main { void draw() { int x = 0; Turtle 亀 = new Turtle(); ';
    const { text, selection } = parseEditorSelection(prefix + input);
    await replaceJavaSource(editor, text);
    const view = EditorView.findFromDOM(editor)!;
    view.dispatch({ selection });
    fireEvent.keyDown(editor, { key: ' ', code: 'Space', ctrlKey: true });
    await user.click(await screen.findByRole('option', { name: option }));
    expect(readRenderedJavaSource(editor)).toBe(prefix + expected);
    await user.click(screen.getByRole('button', { name: '元に戻す' }));
    expect(readRenderedJavaSource(editor)).toBe(text);
    expect(grade).not.toHaveBeenCalled();
  }
);

test.each([
  { input: '亀.| 前に進む();', option: /前に進む/ },
  { input: '亀.|\n  前に進む();', option: /前に進む/ },
  { input: '亀.|\n  draw();', option: /前に進む/ },
  { input: '亀.\n  |draw();', option: /前に進む/ },
  { input: '亀.«\n  »draw();', option: /前に進む/ },
  { input: 'new«\n  »draw();', option: /^Turtle亀を作る$/ },
  { input: '亀. // note\n  |draw();', option: /前に進む/ },
  { input: 'Turtle[] ts = new\n  |Tu[3];', option: /^Turtle亀を作る$/ },
  { input: 'String value = new |\n  String("x");', option: /^Turtle亀を作る$/ },
  { input: 'int[] values = new |\n  int[3];', option: /^Turtle亀を作る$/ },
  { input: 'int 亀.前|', option: /前に進む/ },
  { input: 'Robot 案内＿亀 = null; 亀.«前»(); 案内＿亀.\n  «前»();', option: /前に進む/ },
  { input: '亀.«前(); 亀.右を向く();»', option: /前に進む/ },
  { input: 'if (亀.«前()) {}»', option: /前に進む/ },
  { input: '亀.«前\n(亀).右を向く();»', option: /前に進む/ },
  { input: '亀.前| /* unclosed\n();', option: /前に進む/ },
  { input: '亀.前|\n(亀', option: /前に進む/ },
  { input: 'new Tu|\n(亀).右を向く();', option: /^Turtle亀を作る$/ },
  { input: '亀.前|();\n亀.右|;', option: /前に進む/ },
  { input: '亀.前|();\n{ int 亀 = 1; 亀.前|; }', option: /前に進む/ },
  { input: 'String s = new «Str»ing("x");', option: /^Turtle亀を作る$/ },
  { input: 'int[] a = new«      »[3];\n// x|', option: /^intJavaキーワード$/ },
  { input: '亀.【|1|2】();', option: /前に進む/ },
])('Turtle completion withholds suggestions when boundaries are unclear for $input', async ({ input, option }) => {
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const prefix = 'class Main { void draw() { Turtle 亀 = new Turtle(); ';
  const { text, selection } = parseEditorSelection(prefix + input);
  await replaceJavaSource(editor, text);
  const view = EditorView.findFromDOM(editor)!;
  view.dispatch({ selection });
  fireEvent.keyDown(editor, { key: ' ', code: 'Space', ctrlKey: true });
  expect(completionStatus(view.state)).toBe('pending');
  await waitFor(() => expect(completionStatus(view.state)).not.toBe('pending'));
  expect(screen.queryByRole('option', { name: option })).not.toBeInTheDocument();
  expect(grade).not.toHaveBeenCalled();
});

function parseEditorSelection(marked: string): { text: string; selection: EditorSelection } {
  let text = '';
  const ranges: ReturnType<typeof EditorSelection.range>[] = [];
  let anchor: number | undefined;
  for (const ch of marked) {
    if (ch === '|') {
      ranges.push(EditorSelection.cursor(text.length));
    } else if (ch === '«') {
      anchor = text.length;
    } else if (ch === '»') {
      ranges.push(EditorSelection.range(anchor!, text.length));
      anchor = undefined;
    } else {
      text += ch;
    }
  }
  return { text, selection: EditorSelection.create(ranges) };
}

test('Turtle member completion follows a return keyword', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  await replaceJavaSource(editor, 'class Main { boolean check(Turtle t) { return t.前');
  await user.keyboard('{Control>} {/Control}');
  expect(await screen.findByRole('option', { name: /前に進めるか/ })).toBeVisible();
});

test.each([
  { option: /^Turtle亀を作る$/, suffix: 'Turtle learner = new Turtle();', inputs: ['learner'] },
  { option: /Turtle\(x, y\)/, suffix: 'Turtle learner = new Turtle(2, 3);', inputs: ['learner', '2', '3'] },
])('Turtle creation completion inserts editable taught arguments: $suffix', async ({ option, suffix, inputs }) => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const prefix = 'class Main { void draw() { ';
  await replaceJavaSource(editor, `${prefix}Tur`);
  await user.keyboard('{Control>} {/Control}');
  await user.click(await screen.findByRole('option', { name: option }));
  for (const [index, input] of inputs.entries()) {
    if (index > 0) await user.keyboard('{Tab}');
    await user.paste(input);
  }
  expect(readRenderedJavaSource(editor)).toBe(prefix + suffix);
  expect(editor).toHaveFocus();
  expect(grade).not.toHaveBeenCalled();
});

test.each([
  'class Main { void draw() { String text = "前',
  'class Main { void draw() { // Turtle 亀 = new Turtle(); 亀.前',
  'class Main { void draw() { int 亀 = 1; 亀.前',
  'class Main { void draw() { { Turtle 亀 = new Turtle(); } 亀.前',
  'class Main { void draw() { Turtle 亀 = new Turtle(); { int 亀 = 1; 亀.前',
  'class Main { void draw(Turtle 亀) { other.亀.前',
])('does not suggest Turtle members outside a visible explicit Turtle local: %s', async (source) => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  await replaceJavaSource(editor, 'class Main { void draw(Turtle 亀) { 亀.前');
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: /前に進む/ });
  await user.keyboard('{Escape}');
  await replaceJavaSource(editor, source);
  const view = EditorView.findFromDOM(editor);
  expect(view, 'The rendered textbox must belong to a mounted CodeMirror view').toBeDefined();
  if (!view) throw new Error('Mounted CodeMirror view is unavailable');
  fireEvent.keyDown(editor, { key: ' ', code: 'Space', ctrlKey: true });
  fireEvent.keyUp(editor, { key: ' ', code: 'Space', ctrlKey: true });
  expect(completionStatus(view.state)).toBe('pending');
  await waitFor(() => expect(completionStatus(view.state)).not.toBe('pending'));
  expect(screen.queryByRole('option', { name: /前に進む/ })).not.toBeInTheDocument();
  expect(grade).not.toHaveBeenCalled();
});

test('Java snippet completion accepts with Enter and Tab navigates source placeholders without grading', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  await replaceJavaSource(editor, 'class Main { void draw() { fo');
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: /for/ });
  // CodeMirror ignores acceptance immediately after opening; model elapsed user time without a wall-clock wait.
  const readyTime = Date.now() + 1000;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(readyTime);
  try {
    await user.keyboard('{Enter}');
  } finally {
    clock.mockRestore();
  }
  expect(readRenderedJavaSource(editor)).toMatch(/for\s*\(/);
  expect(readRenderedJavaSource(editor)).not.toMatch(/\$\{|<span/);
  await user.paste('cursor');
  await user.keyboard('{Tab}');
  await user.paste('7');
  const inserted = readRenderedJavaSource(editor);
  expect(inserted).toMatch(/for\s*\(\s*int\s+cursor\s*=\s*0\s*;\s*cursor\s*<\s*7\s*;\s*cursor\+\+/);
  expect(inserted).not.toContain('\t');
  expect(editor).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  expect(grade).not.toHaveBeenCalled();
});

test('local draft restores exact multiline source and empty edits before explicit submission', async () => {
  const user = userEvent.setup();
  const code = 'class Draft {\n  // 日本語\n  int count = 42;\n}\n';
  let rendered = await renderBlankChallenge();
  await replaceJavaSource(await screen.findByRole('textbox', { name: /Java/ }), code);
  rendered.unmount();
  rendered = await renderBlankChallenge();
  let editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(editor)).toBe(code);
  expect(screen.getByRole('button', { name: '元に戻す' })).toBeDisabled();
  expect(grade).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: '提出' }));
  await waitFor(() => expect(infrastructure.save).toHaveBeenCalledWith(expectedSubmission(code)));
  await screen.findByRole('alertdialog');
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  await user.click(editor);
  await user.keyboard('{Control>}a{/Control}{Backspace}');
  expect(readRenderedJavaSource(editor)).toBe('');
  rendered.unmount();
  await renderBlankChallenge();
  editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(editor)).toBe('');
  expect(screen.getByRole('button', { name: '提出' })).toBeDisabled();
  expect(infrastructure.save).toHaveBeenCalledTimes(1);
});

test('local drafts isolate accounts and attempts while retaining the original attempt', async () => {
  const original = 'class FirstAccount {}';
  let rendered = await renderBlankChallenge();
  await replaceJavaSource(await screen.findByRole('textbox', { name: /Java/ }), original);
  rendered.unmount();
  rendered = await renderBlankChallenge('fillInBlank2', 'user-2');
  let editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(editor)).not.toBe(original);
  await replaceJavaSource(editor, 'class SecondAccount {}');
  rendered.unmount();
  rendered = await renderBlankChallenge('fillInBlank2', 'user-1', 11);
  editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(editor)).not.toBe(original);
  await replaceJavaSource(editor, 'class NextAttempt {}');
  rendered.unmount();
  await renderBlankChallenge();
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(original);
  expect(grade).not.toHaveBeenCalled();
});

test('local draft reset cancellation survives remount and undo of confirmed reset saves again', async () => {
  const user = userEvent.setup();
  let rendered = await renderBlankChallenge();
  let editor = await screen.findByRole('textbox', { name: /Java/ });
  const starter = readRenderedJavaSource(editor);
  const code = 'class ResetDraft {}';
  await replaceJavaSource(editor, code);
  await user.click(screen.getByRole('button', { name: 'リセット' }));
  await user.click(await screen.findByRole('button', { name: 'キャンセル' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  rendered.unmount();
  rendered = await renderBlankChallenge();
  editor = await screen.findByRole('textbox', { name: /Java/ });
  expect(readRenderedJavaSource(editor)).toBe(code);
  await user.click(screen.getByRole('button', { name: 'リセット' }));
  await user.click(await screen.findByRole('button', { name: 'リセットする' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  expect(readRenderedJavaSource(editor)).toBe(starter);
  await user.click(screen.getByRole('button', { name: '元に戻す' }));
  expect(readRenderedJavaSource(editor)).toBe(code);
  rendered.unmount();
  rendered = await renderBlankChallenge();
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(code);
  await user.click(screen.getByRole('button', { name: 'リセット' }));
  await user.click(await screen.findByRole('button', { name: 'リセットする' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  rendered.unmount();
  await renderBlankChallenge();
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(starter);
});

test('local draft quota failure keeps current code usable and both previously saved attempts recoverable', async () => {
  const first = 'class RecoverableFirst {}';
  const second = 'class RecoverableSecond {}';
  let rendered = await renderBlankChallenge();
  await replaceJavaSource(await screen.findByRole('textbox', { name: /Java/ }), first);
  expectStoredDraft(first);
  rendered.unmount();
  rendered = await renderBlankChallenge('fillInBlank2', 'user-1', 11);
  await replaceJavaSource(await screen.findByRole('textbox', { name: /Java/ }), second);
  rendered.unmount();
  rendered = await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage full', 'QuotaExceededError');
  });
  await replaceJavaSource(editor, 'class UnsavedButEditable {}');
  expect(readRenderedJavaSource(editor)).toBe('class UnsavedButEditable {}');
  expect(editor).toHaveAttribute('contenteditable', 'true');
  expect(screen.getByText(/一時保存の処理に失敗/)).toBeVisible();
  expect(screen.queryByText(/保存しました|保存済み/)).not.toBeInTheDocument();
  write.mockRestore();
  rendered.unmount();
  rendered = await renderBlankChallenge();
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(first);
  rendered.unmount();
  await renderBlankChallenge('fillInBlank2', 'user-1', 11);
  expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(second);
});

test.each(['invalid JSON', 'unsupported version'] as const)(
  'local draft with %s falls back to starter without preventing edits',
  async (damage) => {
    const rendered = await renderBlankChallenge();
    const editor = await screen.findByRole('textbox', { name: /Java/ });
    const starter = readRenderedJavaSource(editor);
    await replaceJavaSource(editor, 'class DamagedDraft {}');
    const { key, raw } = expectStoredDraft('class DamagedDraft {}');
    rendered.unmount();
    localStorage.setItem(key, damage === 'invalid JSON' ? '{' : JSON.stringify({ ...JSON.parse(raw), version: -1 }));
    await renderBlankChallenge();
    const restored = await screen.findByRole('textbox', { name: /Java/ });
    expect(readRenderedJavaSource(restored)).toBe(starter);
    await replaceJavaSource(restored, 'class RepairedDraft {}');
    expect(readRenderedJavaSource(restored)).toBe('class RepairedDraft {}');
  }
);

test.each([
  { prefix: 'a', name: 'a' },
  { prefix: 'm', name: 'main' },
])(
  'method completion accepts $name literally despite an unfinished method and never grades',
  async ({ prefix, name }) => {
    const user = userEvent.setup();
    await renderBlankChallenge();
    const editor = await screen.findByRole('textbox', { name: /Java/ });
    const before = `class Main { public static int a(){return 1} public static void main(String[] args) { Turtle turtle = new Turtle(); turtle.前に進む(); ${prefix}`;
    const after = '; } }';
    await replaceJavaSource(editor, before + after);
    await user.keyboard(`{ArrowLeft>${after.length}}`);
    await user.keyboard('{Control>} {/Control}');
    const option = await screen.findByRole('option', { name: `${name}コード内のメソッド` });
    expect(option.querySelector('.cm-completionIcon-method')).toBeInTheDocument();
    if (prefix === 'a') {
      expect(screen.getAllByRole('option', { name: /^args/ })).toHaveLength(1);
      expect(screen.getByRole('option', { name: 'args' })).toBeVisible();
    }
    await user.click(option);
    expect(readRenderedJavaSource(editor)).toBe(before.slice(0, -prefix.length) + name + after);
    if (name !== prefix) {
      await user.click(screen.getByRole('button', { name: '元に戻す' }));
      expect(readRenderedJavaSource(editor)).toBe(before + after);
    }
    expect(grade).not.toHaveBeenCalled();
  }
);

test('source-word completion refreshes edited code and excludes comments, literals and the caret occurrence', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const before = `class Main { void wordOld() {} void draw() {
    // wordComment
    /* wordBlock */
    String text = "wordString";
    String block = """
    wordTextBlock
    """;
    char letter = 'w';
    word`;
  const after = 'CaretOnly; } }';
  await replaceJavaSource(editor, before + after);
  await user.keyboard(`{ArrowLeft>${after.length}}`);
  await user.keyboard('{Control>} {/Control}');
  const original = await screen.findByRole('option', { name: 'wordOldコード内のメソッド' });
  expect(original.querySelector('.cm-completionIcon-method')).toBeInTheDocument();
  for (const name of ['wordComment', 'wordBlock', 'wordString', 'wordTextBlock', 'wordCaretOnly']) {
    expect(screen.queryByRole('option', { name: new RegExp(`^${name}`) })).not.toBeInTheDocument();
  }
  await user.keyboard('{Escape}');
  const edited = before.replace('wordOld', 'word新$名');
  await replaceJavaSource(editor, edited + after);
  await user.keyboard(`{ArrowLeft>${after.length}}`);
  await user.keyboard('{Control>} {/Control}');
  const renamed = await screen.findByRole('option', { name: 'word新$名コード内のメソッド' });
  expect(renamed.querySelector('.cm-completionIcon-method')).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /^wordOld/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /^wordCaretOnly/ })).not.toBeInTheDocument();
  await user.click(renamed);
  expect(readRenderedJavaSource(editor)).toBe(edited.slice(0, -4) + 'word新$名' + after);
  expect(grade).not.toHaveBeenCalled();
});

test('method completion discovers document declarations and preserves a same-named variable without overload duplicates', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const before = `interface Actions { void actionInterface(); }
    class Base { void actionBase() {} }
    class Main extends Base implements Actions {
      void draw() { int actionShared = 1; action`;
  const after = `; }
      void actionLater() {}
      void actionShared() {}
      void actionShared(int amount) {}
    }`;
  await replaceJavaSource(editor, before + after);
  await user.keyboard(`{ArrowLeft>${after.length}}`);
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: 'actionLaterコード内のメソッド' });
  for (const name of ['actionInterface', 'actionBase', 'actionLater', 'actionShared']) {
    const options = screen.getAllByRole('option', { name: `${name}コード内のメソッド` });
    expect(options).toHaveLength(1);
    expect(options[0].querySelector('.cm-completionIcon-method')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: `${name}コード内の単語` })).not.toBeInTheDocument();
  }
  const variable = screen.getByRole('option', { name: 'actionShared' });
  expect(variable.querySelector('.cm-completionIcon-variable')).toBeInTheDocument();
  expect(screen.getAllByRole('option', { name: /^actionShared/ })).toHaveLength(2);
  await user.click(screen.getByRole('option', { name: 'actionSharedコード内のメソッド' }));
  expect(readRenderedJavaSource(editor)).toBe(before.slice(0, -6) + 'actionShared' + after);
  expect(grade).not.toHaveBeenCalled();
});

test('method completion keeps malformed headers, invocation-only names and constructor-only names as neutral words', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const before = `class candidateConstructor { candidateConstructor() {} }
    class Broken { void candidateBroken( { value; } }
    class InvalidThrows { void candidateHeaderError() throws {} }
    class Main {
      void candidateValid() {}
      void draw() { candidateInvoked(); candidate`;
  const after = '; } }';
  await replaceJavaSource(editor, before + after);
  await user.keyboard(`{ArrowLeft>${after.length}}`);
  await user.keyboard('{Control>} {/Control}');
  const valid = await screen.findByRole('option', { name: 'candidateValidコード内のメソッド' });
  expect(valid.querySelector('.cm-completionIcon-method')).toBeInTheDocument();
  for (const name of ['candidateBroken', 'candidateHeaderError', 'candidateInvoked', 'candidateConstructor']) {
    const option = screen.getByRole('option', { name: `${name}コード内の単語` });
    expect(option.querySelector('.cm-completionIcon-text')).toBeInTheDocument();
    expect(screen.getAllByRole('option', { name: new RegExp(`^${name}`) })).toHaveLength(1);
  }
  await user.click(screen.getByRole('option', { name: 'candidateBrokenコード内の単語' }));
  expect(readRenderedJavaSource(editor)).toBe(before.slice(0, -9) + 'candidateBroken' + after);
  expect(grade).not.toHaveBeenCalled();
});

test('variable completion inserts a Unicode parameter literally and undo restores the prefix without grading', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const prefix = 'class Main { void draw(int 歩数) { int counter = 2; 歩';
  await replaceJavaSource(editor, prefix);
  await user.keyboard('{Control>} {/Control}');
  await user.click(await screen.findByRole('option', { name: /^歩数/ }));
  expect(readRenderedJavaSource(editor)).toBe(`${prefix}数`);
  await user.click(screen.getByRole('button', { name: '元に戻す' }));
  expect(readRenderedJavaSource(editor)).toBe(prefix);
  expect(grade).not.toHaveBeenCalled();
});

test('variable completion updates its own visible locals after typing and backspacing', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  await replaceJavaSource(editor, 'class Main { void draw() { int counter = 1, countDown = 2; ');
  await user.keyboard('count');
  await screen.findByRole('option', { name: /^counter/ });
  await screen.findByRole('option', { name: /^countDown/ });
  await user.keyboard('D');
  await waitFor(() => expect(screen.queryByRole('option', { name: /^counter/ })).not.toBeInTheDocument());
  await screen.findByRole('option', { name: /^countDown/ });
  await user.keyboard('{Backspace}');
  await screen.findByRole('option', { name: /^counter/ });
  await user.click(await screen.findByRole('option', { name: /^countDown/ }));
  expect(readRenderedJavaSource(editor)).toMatch(/; countDown$/);
  expect(grade).not.toHaveBeenCalled();
});

test('variable completion preserves richer scoped candidates alongside neutral source words', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const before =
    'class ScopeClass { void scopeMethod(int scopeParameter) { int scopeLocal = 1; { int scopeSibling = 2; } for (int scopeIndex = 0; scopeIndex < 3; scopeIndex++) { sco';
  const after = '; int scopeLater = 4; } } }';
  await replaceJavaSource(editor, before + after);
  await user.keyboard(`{ArrowLeft>${after.length}}`);
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: 'scopeLocal' });
  for (const name of ['scopeLocal', 'scopeParameter', 'scopeIndex']) {
    expect(screen.getByRole('option', { name })).toBeVisible();
    expect(screen.getAllByRole('option', { name: new RegExp(`^${name}`) })).toHaveLength(1);
  }
  for (const name of ['scopeSibling', 'scopeLater', 'ScopeClass']) {
    expect(screen.getByRole('option', { name: `${name}コード内の単語` })).toBeVisible();
    expect(screen.queryByRole('option', { name })).not.toBeInTheDocument();
  }
  expect(screen.getByRole('option', { name: 'scopeMethodコード内のメソッド' })).toBeVisible();
  await user.click(screen.getByRole('option', { name: 'scopeSiblingコード内の単語' }));
  expect(readRenderedJavaSource(editor)).toBe(before.slice(0, -3) + 'scopeSibling' + after);
});

test('variable completion includes later fields and constructor locals while respecting static context', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const before = 'class Main { Main(int speedParameter) { int speedLocal = 1; spe';
  const after = '; } int speedField; static int speedShared; }';
  await replaceJavaSource(editor, before + after);
  await user.keyboard(`{ArrowLeft>${after.length}}`);
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: 'speedLocal' });
  await screen.findByRole('option', { name: 'speedParameter' });
  await screen.findByRole('option', { name: 'speedShared' });
  await user.click(await screen.findByRole('option', { name: 'speedField' }));
  expect(readRenderedJavaSource(editor)).toBe(before.slice(0, -3) + 'speedField' + after);
  await user.click(screen.getByRole('button', { name: '元に戻す' }));
  expect(readRenderedJavaSource(editor)).toBe(before + after);
  const staticBefore = 'class Main { static void draw() { spe';
  const staticAfter = '; } int speedField; static int speedShared; }';
  await replaceJavaSource(editor, staticBefore + staticAfter);
  await user.keyboard(`{ArrowLeft>${staticAfter.length}}`);
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: 'speedShared' });
  expect(screen.getByRole('option', { name: 'speedFieldコード内の単語' })).toBeVisible();
  expect(screen.queryByRole('option', { name: 'speedField' })).not.toBeInTheDocument();
});

test('variable completion distinguishes enhanced-loop scope from neutral source words', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const before = 'class Main { void draw(int[] itemValues) { for (int itemValue : item';
  const after = ') {} } }';
  await replaceJavaSource(editor, before + after);
  await user.keyboard(`{ArrowLeft>${after.length}}`);
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: /^itemValues/ });
  expect(screen.getByRole('option', { name: 'itemValueコード内の単語' })).toBeVisible();
  expect(screen.queryByRole('option', { name: 'itemValue' })).not.toBeInTheDocument();
  await user.keyboard('{Escape}');
  await replaceJavaSource(editor, 'class Main { void draw(int[] itemValues) { for (int itemValue : itemValues) { item');
  await user.keyboard('{Control>} {/Control}');
  await user.click(await screen.findByRole('option', { name: 'itemValue' }));
  expect(readRenderedJavaSource(editor)).toMatch(/\{ itemValue$/);
});

test('local draft storage read failures warn but do not block editing or explicit submission', async () => {
  grade.mockResolvedValue({ status: 'ungradable', detail: 'Offline' });
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage denied', 'SecurityError');
  });
  try {
    const user = userEvent.setup();
    await renderBlankChallenge();
    const editor = await screen.findByRole('textbox', { name: /Java/ });
    expect(screen.getByText(/一時保存の処理に失敗/)).toBeVisible();
    const code = 'class AvailableEditor {}';
    await replaceJavaSource(editor, code);
    await user.click(screen.getByRole('button', { name: '提出' }));
    await waitFor(() => expect(grade).toHaveBeenCalledWith(expect.anything(), expect.anything(), code, 'java'));
    expect(infrastructure.save).not.toHaveBeenCalled();
    expect(readRenderedJavaSource(editor)).toBe(code);
  } finally {
    read.mockRestore();
  }
});

test('local draft reset removal failures warn and preserve the visible reset source', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const starter = readRenderedJavaSource(editor);
  await replaceJavaSource(editor, 'class ResetFailure {}');
  expectStoredDraft('class ResetFailure {}');
  const removal = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new DOMException('Storage denied', 'SecurityError');
  });
  try {
    await user.click(screen.getByRole('button', { name: 'リセット' }));
    await user.click(await screen.findByRole('button', { name: 'リセットする' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(readRenderedJavaSource(editor)).toBe(starter);
    expect(editor).toHaveAttribute('contenteditable', 'true');
    expect(screen.getByText(/一時保存の処理に失敗/)).toBeVisible();
  } finally {
    removal.mockRestore();
  }
});

test('variable completion offers catch and lambda parameters without leaking completed scopes', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  await replaceJavaSource(
    editor,
    'class Main { void draw() { int visibleOuter = 1; try {} catch (Exception visibleError) { use(visibleArgument -> { vis'
  );
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: 'visibleOuter' });
  await screen.findByRole('option', { name: 'visibleError' });
  await user.click(await screen.findByRole('option', { name: 'visibleArgument' }));
  expect(readRenderedJavaSource(editor)).toMatch(/\{ visibleArgument$/);
  await replaceJavaSource(
    editor,
    'class Main { void draw() { int visibleOuter = 1; try {} catch (Exception visibleError) { use(visibleArgument -> {}); } vis'
  );
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: 'visibleOuter' });
  for (const name of ['visibleError', 'visibleArgument']) {
    expect(screen.getByRole('option', { name: `${name}コード内の単語` })).toBeVisible();
    expect(screen.queryByRole('option', { name })).not.toBeInTheDocument();
  }
});

test('variable completion respects local field shadowing before offering Turtle members', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const before = 'class Main { void draw() { 亀.前';
  const after = '; } Turtle 亀 = new Turtle(); }';
  await replaceJavaSource(editor, before + after);
  await user.keyboard(`{ArrowLeft>${after.length}}`);
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: /前に進む/ });
  await user.keyboard('{Escape}');
  const shadowed = 'class Main { void draw() { int 亀 = 1; 亀.前';
  await replaceJavaSource(editor, shadowed + after);
  await user.keyboard(`{ArrowLeft>${after.length}}`);
  const view = EditorView.findFromDOM(editor);
  expect(view, 'The rendered textbox must belong to a mounted CodeMirror view').toBeDefined();
  if (!view) throw new Error('Mounted CodeMirror view is unavailable');
  fireEvent.keyDown(editor, { key: ' ', code: 'Space', ctrlKey: true });
  fireEvent.keyUp(editor, { key: ' ', code: 'Space', ctrlKey: true });
  expect(completionStatus(view.state)).toBe('pending');
  await waitFor(() => expect(completionStatus(view.state)).not.toBe('pending'));
  expect(screen.queryByRole('option')).not.toBeInTheDocument();
});

function expectStoredDraft(code: string): { key: string; raw: string } {
  const entries = Array.from({ length: localStorage.length }, (_, index) => {
    const key = localStorage.key(index)!;
    return { key, raw: localStorage.getItem(key)! };
  });
  const entry = entries.find(({ raw }) => raw.includes(code));
  expect(entry, 'The editor must persist its source before the storage failure is introduced').toBeDefined();
  return entry!;
}

test('variable completion never offers source declarations in literals, comments or arbitrary members', async () => {
  const user = userEvent.setup();
  await renderBlankChallenge();
  const editor = await screen.findByRole('textbox', { name: /Java/ });
  const view = EditorView.findFromDOM(editor);
  expect(view, 'The rendered textbox must belong to a mounted CodeMirror view').toBeDefined();
  if (!view) throw new Error('Mounted CodeMirror view is unavailable');
  const prefix = 'class Main { void draw() { int visibleValue = 1; ';
  await replaceJavaSource(editor, `${prefix}vis`);
  await user.keyboard('{Control>} {/Control}');
  await screen.findByRole('option', { name: /^visibleValue/ });
  await user.keyboard('{Escape}');
  for (const suffix of ['// vis', 'String text = "vis', 'String text = """\nvis', 'object.vis']) {
    await replaceJavaSource(editor, prefix + suffix);
    fireEvent.keyDown(editor, { key: ' ', code: 'Space', ctrlKey: true });
    fireEvent.keyUp(editor, { key: ' ', code: 'Space', ctrlKey: true });
    expect(completionStatus(view.state)).toBe('pending');
    await waitFor(() => expect(completionStatus(view.state)).toBeNull());
    expect(screen.queryByRole('option', { name: /^visibleValue/ })).not.toBeInTheDocument();
  }
});

test.each(['fillInBlank', 'bugFix'] as const)(
  '%s editor restores a draft saved while the shown program kept blanks at the ends of its rows',
  async (format) => {
    const id = 'challengeI7ValueSnapshot';
    const problem = await instantiateGeneratedChallenge(id, 'draft', format);
    expect(problem).toBeDefined();
    if (!problem) throw new Error('Missing draft exercise');
    infrastructure.start.mockResolvedValue({
      ...problem,
      problemFormat: format,
      sessionId: 10,
      problemId: id,
      blankCount: format === 'fillInBlank' ? 1 : 0,
      completed: false,
    });
    const renderChallenge = (): ReturnType<typeof render> =>
      render(
        <ChakraProvider>
          <ChallengePageOnClient availableFormats={['regular', 'fillInBlank', 'bugFix']} initialFormat={format} />
        </ChakraProvider>
      );
    let rendered = renderChallenge();
    let editor = await screen.findByRole('textbox', { name: /Java/ });
    expect(readRenderedJavaSource(editor)).toBe(problem.displayProgram);
    await replaceJavaSource(editor, `${problem.displayProgram}\n// saved learner edit`);
    const entry = expectStoredDraft('// saved learner edit');
    const saved = JSON.parse(entry.raw);
    const paddedBaseline = problem.displayProgram.replaceAll(/;$/gm, '; ');
    expect(paddedBaseline).not.toBe(problem.displayProgram);
    saved.baseline = paddedBaseline;
    saved.code = `${paddedBaseline}\n// saved learner edit`;
    localStorage.setItem(entry.key, JSON.stringify(saved));
    rendered.unmount();
    rendered = renderChallenge();
    editor = await screen.findByRole('textbox', { name: /Java/ });
    expect(readRenderedJavaSource(editor)).toBe(saved.code);
    expect(editor).toHaveAttribute('contenteditable', 'true');
    expect(grade).not.toHaveBeenCalled();
    rendered.unmount();
    saved.baseline = 'class ChangedProblem {}';
    localStorage.setItem(entry.key, JSON.stringify(saved));
    renderChallenge();
    expect(readRenderedJavaSource(await screen.findByRole('textbox', { name: /Java/ }))).toBe(problem.displayProgram);
    expect(localStorage.getItem(entry.key)).toBeNull();
  }
);

test.each(['main', 'challenge'])('resumes C++ %s tracing with Japanese movement commands', async (mode) => {
  const entry = cppEntry('regular');
  const session = {
    id: 63,
    problemId: entry.id,
    problemType: 'step',
    problemVariablesSeed: entry.seed,
    traceItemIndex: 2,
  };
  const source = getLecture(entry.courseId, 'movement')!.challenge.regular[0]!;
  infrastructure.start.mockResolvedValue({
    problemFormat: 'regular',
    problemId: source,
    sessionId: session.id,
    programTemplate: getRegularProgram(source, 'challenge'),
    seed: 'resume',
    problemType: session.problemType,
    traceItemIndex: 2,
    completed: false,
  });
  const { container } = render(
    <ChakraProvider>
      {mode === 'main' ? (
        <ProblemPageOnClient initialProblemSession={session as never} mainEntry={entry} userId="user-1" />
      ) : (
        <ChallengePageOnClient availableFormats={['regular', 'fillInBlank', 'bugFix']} initialFormat="regular" />
      )}
    </ChakraProvider>
  );
  expect(await screen.findByRole('button', { name: /提出/ })).toBeVisible();
  expect(screen.getByRole('button', { name: '1ステップ前を表示' })).toBeVisible();
  expect(screen.getAllByText('3行目')[0]).toBeVisible();
  expect(screen.getAllByText('2行目')[0]).toBeVisible();
  expect(container.querySelector('code')).toHaveTextContent('前に進む');
  expect(screen.queryByRole('group', { name: 'Java の構文ヒント' })).not.toBeInTheDocument();
});

test.each(['fillInBlank', 'bugFix'] as const)('resumes C++ %s from both saved targets', async (format) => {
  const user = userEvent.setup();
  const entry = cppEntry(format);
  const main = await instantiateMainExercise({
    kind: 'main',
    language: entry.language,
    programTemplate: entry.program,
    format,
    selectors: entry.selectors,
    seed: entry.seed!,
  });
  const session = {
    id: 64,
    problemId: entry.id,
    problemType: format,
    problemVariablesSeed: entry.seed,
    generatedProblem: JSON.stringify(main),
  };
  const view = render(
    <ChakraProvider>
      <ProblemPageOnClient initialProblemSession={session as never} mainEntry={entry} userId="user-1" />
    </ChakraProvider>
  );
  const editor = await screen.findByRole('textbox', { name: 'C++コード' });
  expectJavaSource(editor, main!.displayProgram);
  await replaceJavaSource(editor, 'Turtle 亀;\n亀');
  await user.keyboard('.');
  expect(await screen.findByRole('option', { name: /^前に進めるか/ })).toHaveTextContent('bool 前に進めるか()');
  await user.keyboard('{Escape}');
  await replaceJavaSource(editor, entry.program);
  await user.click(screen.getByRole('button', { name: '提出' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('正解です');
  expect(infrastructure.save).toHaveBeenCalledWith(expect.objectContaining({ problemId: entry.id, isCorrect: true }));
  view.unmount();

  const source = getLecture(entry.courseId, 'movement')!.challenge[format][0]!;
  const exercise = (await instantiateGeneratedChallenge(source, 'resume', format))!;
  infrastructure.start.mockResolvedValue({
    problemId: source,
    problemFormat: format,
    sessionId: 65,
    completed: false,
    ...exercise,
  });
  render(
    <ChakraProvider>
      <ChallengePageOnClient availableFormats={['regular', 'fillInBlank', 'bugFix']} initialFormat={format} />
    </ChakraProvider>
  );
  const challengeEditor = await screen.findByRole('textbox', { name: 'C++コード' });
  expectJavaSource(challengeEditor, exercise.displayProgram);
  await replaceJavaSource(challengeEditor, exercise.correctProgram);
  await user.click(screen.getByRole('button', { name: '提出' }));
  expect(await screen.findByRole('alertdialog')).toHaveTextContent('正解です');
  expect(infrastructure.save).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 65, status: 'correct' }));
});

function cppEntry(format: 'regular' | 'fillInBlank' | 'bugFix'): NonNullable<ReturnType<typeof getMainEntry>> {
  infrastructure.courseId = 'cppBasics';
  infrastructure.lectureId = 'movement';
  const lecture = getLecture(infrastructure.courseId, infrastructure.lectureId);
  if (!lecture) throw new Error('C++ movement chapter missing');
  const entry = lecture.main.map((id) => getMainEntry('cppBasics', 'movement', id)).find((e) => e?.format === format);
  if (!entry) throw new Error('C++ exercise missing');
  infrastructure.problemId = entry.id;
  return entry;
}
