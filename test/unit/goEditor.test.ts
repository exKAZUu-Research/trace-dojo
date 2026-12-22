import { CompletionContext, type CompletionSource } from '@codemirror/autocomplete';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { expect, test } from 'vitest';

import { goEditor } from '../../src/problems/fillInBlank/goEditor';

const program = `package main

type Walker struct {
	steps int
}

func (w *Walker) Walk(t *Turtle, count int) {}

func split(total int, apply func(x int) int) (left int, err error) { return }

const (
	forward = 1
	turnRight, turnLeft = 2, 3
)

var (
	start = NewTurtle(1, 2)
	limit int
	choose func(a int) int
)

func main() {
	walker := Walker{steps: 1}
	label := "hidden := 1" // shadow := 2
	for i, value := range []int{1} {}
	_ = strings.Repeat(label, 2)
	亀 := NewTurtle(1, 2)
	_, _ = split(1, func(n int) int { return n })
	`;

test.each([
  [
    '',
    [
      'walker',
      'label',
      'i',
      'value',
      '亀',
      'split',
      'main',
      'w',
      't',
      'count',
      'total',
      'apply',
      'left',
      'err',
      'forward',
      'turnRight',
      'turnLeft',
      'start',
      'limit',
      'choose',
      'n',
    ],
  ],
  ['walker.', undefined],
  ['亀.', ['前に進む', '後に戻る', '右を向く', '左を向く', '前に進めるか', '前のマスが塗られているか']],
])('completes the names a Go program declares after %j', async (typed, expected) => {
  const doc = program + typed;
  const state = EditorState.create({ doc, extensions: goEditor.extensions });
  ensureSyntaxTree(state, doc.length, 5000);
  const [complete] = state.languageDataAt<CompletionSource>('autocomplete', doc.length);
  const result = await complete?.(new CompletionContext(state, doc.length, true));
  const labels = result?.options.filter(({ type }) => type !== 'keyword' && type !== 'type').map(({ label }) => label);
  expect(labels?.filter((label) => label !== 'NewTurtle').toSorted()).toEqual(expected?.toSorted());
});
