'use client';

import { indentWithTab } from '@codemirror/commands';
import { MySQL, PLSQL, PostgreSQL, sql, type SQLDialect, SQLite } from '@codemirror/lang-sql';
import { type Diagnostic, setDiagnostics } from '@codemirror/lint';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';

import { Box } from '@/infrastructures/useClient/chakra';
import type { SqlDialectName } from '@/sql/dialects';

const editorDialects: Record<SqlDialectName, SQLDialect> = {
  sqlite: SQLite,
  postgresql: PostgreSQL,
  mysql: MySQL,
  oracle: PLSQL,
};

interface Props {
  dialect: SqlDialectName;
  initialValue: string;
  disabled: boolean;
  onChange: (value: string) => void;
  /** Called on Ctrl+Enter or Cmd+Enter. */
  onRun: () => void;
  /** An error to mark, at an offset in UTF-16 code units. */
  error?: { index: number; message: string };
}

export const SqlEditor: React.FC<Props> = ({ dialect, initialValue, disabled, onChange, onRun, error }) => {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(undefined);
  const editing = useRef(new Compartment());
  const initial = useRef({ dialect, value: initialValue });
  const onChangeRef = useRef(onChange);
  const onRunRef = useRef(onRun);

  useEffect(() => {
    onChangeRef.current = onChange;
    onRunRef.current = onRun;
  }, [onChange, onRun]);

  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      doc: initial.current.value,
      extensions: [
        ...editorExtensions(initial.current.dialect, {
          onChange: (value) => onChangeRef.current(value),
          onRun: () => onRunRef.current(),
        }),
        editing.current.of([]),
      ],
    });
    editor.current = view;
    return () => {
      view.destroy();
      editor.current = undefined;
    };
  }, []);

  useEffect(() => {
    const view = editor.current;
    if (view) view.dispatch(setDiagnostics(view.state, error ? [diagnosticAt(view.state, error)] : []));
  }, [error]);

  useEffect(() => {
    editor.current?.dispatch({
      effects: editing.current.reconfigure([EditorState.readOnly.of(disabled), EditorView.editable.of(!disabled)]),
    });
  }, [disabled]);

  return (
    <Box
      _focusWithin={{ outline: '2px solid', outlineColor: 'blue.500' }}
      borderColor="gray.300"
      borderRadius="md"
      borderWidth={1}
      overflow="hidden"
    >
      <div ref={host} />
    </Box>
  );
};

function editorExtensions(dialect: SqlDialectName, handlers: Pick<Props, 'onChange' | 'onRun'>): Extension[] {
  return [
    keymap.of([
      {
        key: 'Mod-Enter',
        run: () => {
          handlers.onRun();
          return true;
        },
      },
      indentWithTab,
    ]),
    basicSetup,
    sql({ dialect: editorDialects[dialect], upperCaseKeywords: true }),
    EditorView.contentAttributes.of({ 'aria-label': 'SQL' }),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) handlers.onChange(update.state.doc.toString());
    }),
    EditorView.theme({
      '&': { backgroundColor: 'white' },
      '&.cm-focused': { outline: 'none' },
      '.cm-scroller': { fontFamily: 'var(--chakra-fonts-mono, monospace)', lineHeight: '1.5' },
      '.cm-content': { minHeight: '160px' },
      '.cm-gutters': { backgroundColor: 'white', border: 'none' },
    }),
  ];
}

function diagnosticAt(state: EditorState, { index, message }: NonNullable<Props['error']>): Diagnostic {
  const { length } = state.doc;
  // An error at the end of the SQL, such as a missing condition, marks its last character.
  const at = Math.min(index, Math.max(0, length - 1));
  const word = state.wordAt(at);
  return word
    ? { from: word.from, to: word.to, severity: 'error', message }
    : { from: at, to: Math.min(at + 1, length), severity: 'error', message };
}
