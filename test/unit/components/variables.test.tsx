// @vitest-environment jsdom

import { ChakraProvider } from '@chakra-ui/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type React from 'react';
import { expect, test, vi } from 'vitest';

import { Variables } from '../../../src/app/(withAuth)/courses/[courseId]/lectures/[lectureId]/problems/[problemId]/Variables';
import { traceProgram } from '../../../src/interpreter/program';

const Providers: React.FC<React.PropsWithChildren> = ({ children }) => <ChakraProvider>{children}</ChakraProvider>;

const buttonWithLabel = (label: string): HTMLElement => {
  const buttons = screen.getAllByRole('button').filter((button) => {
    const spans = button.querySelectorAll('span');
    return spans[1]?.textContent === label;
  });
  expect(buttons).toHaveLength(1);
  return buttons[0];
};

const scalarRows = (): [string, string][] =>
  screen
    .getAllByRole('row')
    .slice(1)
    .flatMap((row) => {
      const cells = within(row).getAllByRole('cell');
      return cells.length === 2 ? [[cells[0].textContent ?? '', cells[1].textContent ?? ''] as [string, string]] : [];
    });

test('disambiguates dotted, bracketed, and empty-string object keys with independent expansion', async () => {
  const user = userEvent.setup();
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const program = `m = {
  "a": {"b": {"nested": 1}, "items": [{"idx": 2}]},
  "a.b": {"flat": 3},
  "a.items": {"flatItems": 4},
  "": {"a": {"emptyParent": 5}},
  ".a": {"leadingDot": 6},
}
m["a.items[0]"] = {"bracketed": 7}
`;
    const last = traceProgram('python', program, program).traceItems.at(-1)!;
    render(<Variables programmingLanguageId="python" referenceVars={last.referenceVars} traceItemVars={last.vars} />, {
      wrapper: Providers,
    });

    await user.click(buttonWithLabel('m'));
    await user.click(buttonWithLabel('m.a'));
    await user.click(buttonWithLabel('m.a.items'));
    await user.click(buttonWithLabel('m[""]'));

    const nestedAB = buttonWithLabel('m.a.b');
    const flatAB = buttonWithLabel('m["a.b"]');
    const indexedItem = buttonWithLabel('m.a.items[0]');
    const bracketedItem = buttonWithLabel('m["a.items[0]"]');
    const emptyChild = buttonWithLabel('m[""].a');
    const leadingDot = buttonWithLabel('m[".a"]');

    expect(nestedAB).toHaveAttribute('aria-expanded', 'false');
    expect(flatAB).toHaveAttribute('aria-expanded', 'false');
    expect(indexedItem).toHaveAttribute('aria-expanded', 'false');
    expect(bracketedItem).toHaveAttribute('aria-expanded', 'false');
    expect(emptyChild).toHaveAttribute('aria-expanded', 'false');
    expect(leadingDot).toHaveAttribute('aria-expanded', 'false');

    await user.click(flatAB);
    expect(buttonWithLabel('m["a.b"]')).toHaveAttribute('aria-expanded', 'true');
    expect(buttonWithLabel('m.a.b')).toHaveAttribute('aria-expanded', 'false');
    expect(scalarRows()).toContainEqual(['m["a.b"].flat', '3']);
    expect(scalarRows()).not.toContainEqual(['m.a.b.nested', '1']);

    await user.click(buttonWithLabel('m.a.b'));
    expect(buttonWithLabel('m.a.b')).toHaveAttribute('aria-expanded', 'true');
    expect(scalarRows()).toContainEqual(['m.a.b.nested', '1']);

    await user.click(buttonWithLabel('m["a.items[0]"]'));
    expect(buttonWithLabel('m["a.items[0]"]')).toHaveAttribute('aria-expanded', 'true');
    expect(buttonWithLabel('m.a.items[0]')).toHaveAttribute('aria-expanded', 'false');
    expect(scalarRows()).toContainEqual(['m["a.items[0]"].bracketed', '7']);

    await user.click(buttonWithLabel('m[".a"]'));
    expect(buttonWithLabel('m[".a"]')).toHaveAttribute('aria-expanded', 'true');
    expect(buttonWithLabel('m[""].a')).toHaveAttribute('aria-expanded', 'false');
    expect(scalarRows()).toContainEqual(['m[".a"].leadingDot', '6']);

    expect(errorSpy).not.toHaveBeenCalled();
  } finally {
    errorSpy.mockRestore();
  }
});

test('disambiguates JS array own properties containing brackets from nested array indices', async () => {
  const user = userEvent.setup();
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const program = `const arr = [[{ deep: 1 }]];
arr["0][0"] = { own: 2 };
`;
    const last = traceProgram('javascript', program, program).traceItems.at(-1)!;
    render(
      <Variables programmingLanguageId="javascript" referenceVars={last.referenceVars} traceItemVars={last.vars} />,
      { wrapper: Providers }
    );

    await user.click(buttonWithLabel('arr'));
    await user.click(buttonWithLabel('arr[0]'));

    expect(buttonWithLabel('arr[0][0]')).toHaveAttribute('aria-expanded', 'false');
    expect(buttonWithLabel('arr["0][0"]')).toHaveAttribute('aria-expanded', 'false');

    await user.click(buttonWithLabel('arr["0][0"]'));
    expect(buttonWithLabel('arr["0][0"]')).toHaveAttribute('aria-expanded', 'true');
    expect(buttonWithLabel('arr[0][0]')).toHaveAttribute('aria-expanded', 'false');
    expect(scalarRows()).toContainEqual(['arr["0][0"].own', '2']);
    expect(scalarRows()).not.toContainEqual(['arr[0][0].deep', '1']);
    expect(errorSpy).not.toHaveBeenCalled();
  } finally {
    errorSpy.mockRestore();
  }
});

test('keeps receiver scalar alias deduplication intact when this holds dotted keys alongside nested objects', async () => {
  const user = userEvent.setup();
  const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const program = `class Box {
  constructor() {
    this.speed = 2;
    this["a.b"] = 1;
    this.a = { b: 3 };
  }
  inspect() {
    const done = true;
  }
}
new Box().inspect();
`;
    const traced = traceProgram('javascript', program, program);
    const insideMethod = traced.traceItems.find((item) => item.line === 8)!;
    expect(insideMethod.vars).toMatchObject({ 'this.speed': 2, 'this.a.b': 1, done: true });

    render(
      <Variables
        programmingLanguageId="javascript"
        referenceVars={insideMethod.referenceVars}
        traceItemVars={insideMethod.vars}
      />,
      {
        wrapper: Providers,
      }
    );

    expect(buttonWithLabel('this')).toHaveAttribute('aria-expanded', 'true');
    expect(scalarRows()).toEqual([
      ['done', 'true'],
      ['this.speed', '2'],
      ['this["a.b"]', '1'],
    ]);

    await user.click(buttonWithLabel('this.a'));
    expect(scalarRows()).toEqual([
      ['done', 'true'],
      ['this.speed', '2'],
      ['this["a.b"]', '1'],
      ['this.a.b', '3'],
    ]);
    expect(errorSpy).not.toHaveBeenCalled();
  } finally {
    errorSpy.mockRestore();
  }
});

test('keeps Object.prototype variable names collapsed by default and preserves expanded keys across steps', async () => {
  const user = userEvent.setup();
  const program = `toString = {"first": {"v": 1}}
toString = {"inserted": {"v": 0}, "first": {"v": 1}}
`;
  const traced = traceProgram('python', program, program);
  const firstStep = traced.traceItems.find((item) => item.line === 1)!;
  const secondStep = traced.traceItems.find((item) => item.line === 2)!;

  const { rerender } = render(
    <Variables programmingLanguageId="python" referenceVars={firstStep.referenceVars} traceItemVars={firstStep.vars} />,
    {
      wrapper: Providers,
    }
  );

  expect(buttonWithLabel('toString')).toHaveAttribute('aria-expanded', 'false');
  await user.click(buttonWithLabel('toString'));
  await user.click(buttonWithLabel('toString.first'));
  expect(buttonWithLabel('toString.first')).toHaveAttribute('aria-expanded', 'true');

  rerender(
    <Variables
      programmingLanguageId="python"
      referenceVars={secondStep.referenceVars}
      traceItemVars={secondStep.vars}
    />
  );
  expect(buttonWithLabel('toString.inserted')).toHaveAttribute('aria-expanded', 'false');
  expect(buttonWithLabel('toString.first')).toHaveAttribute('aria-expanded', 'true');
  expect(scalarRows()).toContainEqual(['toString.first.v', '1']);
});

test('names the members of a C struct as the program does, through a pointer or not', async () => {
  const user = userEvent.setup();
  const program = `typedef struct { int steps; } Walker;
typedef struct { Walker *first; Walker second; } Pair;
void walk(Walker *self) {
  self->steps++;
}
int main(void) {
  Walker w = {1};
  Pair pair = {&w, {2}};
  Pair *p = &pair;
  walk(&w);
  return 0;
}`;
  const { traceItems } = traceProgram('c', program, program);
  const table = (line: number): React.ReactElement => {
    const { vars, referenceVars } = traceItems.find((item) => item.line === line)!;
    return <Variables programmingLanguageId="c" referenceVars={referenceVars} traceItemVars={vars} />;
  };
  const { rerender } = render(table(9), { wrapper: Providers });
  for (const label of ['w', 'pair', 'p', 'p->first', 'p->second']) await user.click(buttonWithLabel(label));
  buttonWithLabel('pair.first');
  expect(scalarRows()).toEqual([
    ['w.steps', '1'],
    ['p->first->steps', '1'],
    ['p->second.steps', '2'],
  ]);

  rerender(table(4));
  expect(scalarRows()).toEqual([['self->steps', '2']]);
});
