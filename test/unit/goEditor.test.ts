import { CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';

import { goEditor } from '../../src/problems/fillInBlank/goEditor';

const program = `package main

import "strings"

type Walker struct {
	steps int
}

func walk(w *Walker, count int) {}

func main() {
	walker := Walker{steps: 1}
	label := "hidden := 1" // shadow := 2
	_ = strings.Repeat(label, walker.steps)
	亀 := NewTurtle(1, 2)
	`;

test.each([
  ['', ['main', 'Walker', 'steps', 'walk', 'w', 'count', 'walker', 'label', 'strings', '亀']],
  ['walker.', undefined],
  ['亀.', ['前に進む', '後に戻る', '右を向く', '左を向く', '前に進めるか', '前のマスが塗られているか']],
])('completes the names written in a Go program after %j', async (typed, expected) => {
  const doc = program + typed;
  const state = EditorState.create({ doc, extensions: goEditor.extensions });
  ensureSyntaxTree(state, doc.length, 5000);
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', doc.length);
  const result = await complete?.(new CompletionContext(state, doc.length, true));
  const labels = result?.options.filter(({ type }) => type !== 'keyword' && type !== 'type').map(({ label }) => label);
  expect(labels?.filter((label) => label !== 'NewTurtle').toSorted()).toEqual(expected?.toSorted());
});
