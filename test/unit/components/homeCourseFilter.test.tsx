// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';

import { CourseList } from '../../../src/app/(withoutAuth)/CourseList';

const javaCourses = [
  { id: 'beginner', title: '初級プログラミングⅠ', language: 'java' },
  { id: 'advanced', title: '初級プログラミングⅡ', language: 'java' },
] as const;

test('shows single-language courses without a filter', () => {
  render(<CourseList courses={javaCourses} />, { wrapper: ChakraProvider });
  expect(screen.queryByRole('radiogroup')).toBeNull();
  expect(screen.getAllByRole('link')).toHaveLength(2);
});

test('filters the home course links by language and restores their original order using the keyboard', async () => {
  const user = userEvent.setup();
  render(
    <CourseList courses={[{ id: 'basics', title: 'JavaScript 基礎', language: 'javascript' }, ...javaCourses]} />,
    { wrapper: ChakraProvider }
  );
  const javaScript = ['JavaScript 基礎', '/courses/basics'];
  const java = [
    ['初級プログラミングⅠ', '/courses/beginner'],
    ['初級プログラミングⅡ', '/courses/advanced'],
  ];

  expect(visibleCourses()).toEqual([javaScript, ...java]);
  const filters = within(screen.getByRole('radiogroup', { name: 'プログラミング言語' }));
  const all = filters.getByRole('radio', { name: 'すべて' });
  expect(all).toBeChecked();
  await user.tab();
  expect(all).toHaveFocus();
  await user.click(filters.getByRole('radio', { name: 'Java' }));
  expect(visibleCourses()).toEqual(java);
  await user.keyboard('{ArrowRight}');
  const javaScriptFilter = filters.getByRole('radio', { name: 'JavaScript' });
  expect(javaScriptFilter).toBeChecked();
  expect(javaScriptFilter).toHaveFocus();
  expect(visibleCourses()).toEqual([javaScript]);
  await user.keyboard('{ArrowRight}');
  expect(all).toBeChecked();
  expect(all).toHaveFocus();
  expect(visibleCourses()).toEqual([javaScript, ...java]);
  await user.tab();
  expect(screen.getByRole('link', { name: 'JavaScript 基礎' })).toHaveFocus();
});

function visibleCourses(): (string | null)[][] {
  return screen.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
}
