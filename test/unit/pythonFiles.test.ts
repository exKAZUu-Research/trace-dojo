import { expect, test } from 'vitest';

import { executeProgram } from '../../src/interpreter/program';

test('open, os, and pathlib share the files of a run', () => {
  const program = `import glob, os
from pathlib import Path

path = Path('a.txt')
with path.open('a+', encoding='utf-8') as file:
    print('é', 2, file=file)
    file.seek(0)
    print(file.readlines(), file.closed)
print(file.closed, file.name, file.mode, os.path.getsize('a.txt'), path.read_bytes())
directory = Path('x/y')
directory.mkdir(parents=True)
(directory / 'z.py').touch()
print(open('empty', 'wb').write(b''))
os.remove('empty')
print(sorted(os.listdir('.')), list(Path('.').rglob('*.py')), glob.glob('**/*.py', recursive=True))
os.rename('a.txt', 'b.txt')
for operation in (
    lambda: open(path),
    lambda: open(path, 'z'),
    lambda: file.read(),
    lambda: open('b.txt').write('x'),
    lambda: open('b.txt', 'w').read(),
    lambda: directory.mkdir(),
    lambda: Path('x').rmdir(),
    lambda: os.rename(path, 'c.txt'),
):
    try:
        operation()
    except (OSError, ValueError) as error:
        print(type(error).__name__, error)`;
  expect(executeProgram('python', program)).toMatchObject({
    kind: 'executed',
    stdout: `['é 2\\n'] False
True a.txt a+ 5 b'\\xc3\\xa9 2\\n'
0
['a.txt', 'x'] [PosixPath('x/y/z.py')] ['x/y/z.py']
FileNotFoundError [Errno 2] No such file or directory: 'a.txt'
ValueError invalid mode: 'z'
ValueError I/O operation on closed file.
UnsupportedOperation not writable
UnsupportedOperation not readable
FileExistsError [Errno 17] File exists: 'x/y'
OSError [Errno 66] Directory not empty: 'x'
FileNotFoundError [Errno 2] No such file or directory: 'a.txt' -> 'c.txt'
`,
    uncaughtException: undefined,
  });
});

test('a later run pickles the functions of an accelerator module', () => {
  const program = `import operator, pickle
print(pickle.loads(pickle.dumps(operator.add)) is operator.add)`;
  for (let run = 0; run < 2; run++) {
    expect(executeProgram('python', program)).toMatchObject({ stdout: 'True\n', uncaughtException: undefined });
  }
});

test('relative paths follow the working directory when its parent moves', () => {
  const program = `import os
from pathlib import Path

os.chdir(Path("before/child"))
os.rename("../../before", "../../after")
try:
    os.chdir("note.txt")
except NotADirectoryError as error:
    print(error.filename)
print(os.getcwd(), os.path.abspath(b"note.txt"))
Path("note.txt").write_text("edited")
os.chdir(b"..")
print(open("child/note.txt").read())`;
  expect(executeProgram('python', program, { files: { 'before/child/note.txt': 'original' } })).toMatchObject({
    stdout: "note.txt\n/after/child b'/after/child/note.txt'\nedited\n",
    finalFiles: { 'after/child/note.txt': 'edited' },
    uncaughtException: undefined,
  });
});

test('a bottom-up walk can remove each directory after its children', () => {
  const program = `import os
from pathlib import Path

Path("top/inner/leaf").mkdir(parents=True)
for root, dirs, files in Path("top").walk(top_down=False):
    print(root)
    root.rmdir()
errors = []
print(list(os.walk("top", onerror=errors.append)), errors[0].filename)`;
  expect(executeProgram('python', program)).toMatchObject({
    stdout: `top/inner/leaf
top/inner
top
[] top
`,
    uncaughtException: undefined,
  });
});
