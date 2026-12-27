import { registerSourceModule } from '../sourceModules';

const SOURCE = String.raw`
import os
import sys
from types import GenericAlias

__all__ = ["input", "close", "nextfile", "filename", "lineno", "filelineno",
           "fileno", "isfirstline", "isstdin", "FileInput", "hook_compressed", "hook_encoded"]

_state = None

def input(files=None, inplace=False, backup="", *, mode="r", openhook=None,
          encoding=None, errors=None):
    global _state
    if _state is not None and _state._file:
        raise RuntimeError("input() already active")
    _state = FileInput(files, inplace, backup, mode=mode, openhook=openhook,
                       encoding=encoding, errors=errors)
    return _state

def close():
    global _state
    state, _state = _state, None
    if state is not None:
        state.close()

def _active():
    if _state is None:
        raise RuntimeError("no active input()")
    return _state

def nextfile():
    return _active().nextfile()

def filename():
    return _active().filename()

def lineno():
    return _active().lineno()

def filelineno():
    return _active().filelineno()

def fileno():
    return _active().fileno()

def isfirstline():
    return _active().isfirstline()

def isstdin():
    return _active().isstdin()

class FileInput:
    __class_getitem__ = classmethod(GenericAlias)

    def __init__(self, files=None, inplace=False, backup="", *, mode="r",
                 openhook=None, encoding=None, errors=None):
        self._file = None
        self._isstdin = False
        self._filename = None
        self._lineno = self._filelineno = 0
        if files is None:
            files = sys.argv[1:]
        if isinstance(files, (str, os.PathLike)):
            files = (os.fspath(files),)
        self._files = iter(tuple(files or ('-',)))
        if mode not in ('r', 'rb'):
            raise ValueError("FileInput opening mode must be 'r' or 'rb'")
        if openhook and inplace:
            raise ValueError("FileInput cannot use an opening hook in inplace mode")
        if openhook and not callable(openhook):
            raise ValueError("FileInput openhook must be callable")
        if inplace:
            _unsupported("fileinput の inplace モード")
        self._mode = mode
        self._openhook = openhook
        self._encoding = encoding
        self._errors = errors

    def __del__(self):
        self.close()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.close()

    def __iter__(self):
        return self

    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line

    def readline(self):
        while True:
            if self._file is None:
                try:
                    self._filename = next(self._files)
                except StopIteration:
                    return b'' if self._mode == 'rb' else ''
                self._filelineno = 0
                self._isstdin = self._filename == '-'
                if self._isstdin:
                    self._filename = '<stdin>'
                    self._file = sys.stdin
                    if self._mode == 'rb':
                        self._file = getattr(self._file, 'buffer', self._file)
                else:
                    self._file = self._open()
            line = self._file.readline()
            if line:
                self._filelineno += 1
                self._lineno += 1
                return line
            self.nextfile()

    def _open(self):
        if self._openhook:
            if self._encoding is None:
                return self._openhook(self._filename, self._mode)
            return self._openhook(self._filename, self._mode,
                                  encoding=self._encoding, errors=self._errors)
        encoding = None if self._mode == "rb" else self._encoding
        return open(self._filename, self._mode, encoding=encoding, errors=self._errors)

    def nextfile(self):
        stream, self._file = self._file, None
        try:
            if stream is not None and not self._isstdin:
                stream.close()
        finally:
            self._isstdin = False

    def close(self):
        self._files = iter(())
        self.nextfile()

    def filename(self):
        return self._filename

    def lineno(self):
        return self._lineno

    def filelineno(self):
        return self._filelineno

    def fileno(self):
        if self._file is None:
            return -1
        try:
            return self._file.fileno()
        except ValueError:
            return -1

    def isfirstline(self):
        return self._filelineno == 1

    def isstdin(self):
        return self._isstdin

def hook_encoded(encoding, errors=None):
    def openhook(filename, mode):
        return open(filename, mode, encoding=encoding, errors=errors)
    return openhook

def hook_compressed(filename, mode, *, encoding=None, errors=None):
    _unsupported("fileinput.hook_compressed")
`;

registerSourceModule('fileinput', SOURCE);
