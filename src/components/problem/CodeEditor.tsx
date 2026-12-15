'use client';

import { Box, HStack, IconButton } from '@chakra-ui/react';
import { closeCompletion } from '@codemirror/autocomplete';
import { indentWithTab, isolateHistory, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { java, javaLanguage } from '@codemirror/lang-java';
import { pythonLanguage } from '@codemirror/lang-python';
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { forceLinting } from '@codemirror/lint';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import type React from 'react';
import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { MdOutlineZoomIn, MdOutlineZoomOut } from 'react-icons/md';

import { editingLanguageNames, type EditingProblemLanguage } from '@/problems/fillInBlank/editingSource';
import {
  compilerFeedback,
  editorComposition,
  javaEditorDiagnostics,
  pythonEditorDiagnostics,
} from '@/problems/fillInBlank/editorDiagnostics';
import { javaAssistanceTheme } from '@/problems/fillInBlank/javaAssistanceTheme';
import { javaCompletion } from '@/problems/fillInBlank/javaCompletion';
import type { JavaDiagnostic } from '@/problems/fillInBlank/javaDiagnostics';

import styles from './CodeEditor.module.css';

/**
 * Only Java offers completion, whose candidates come from the Java library the problems use; Python takes the bare
 * language, because `python()` would add CodeMirror's completion of Python built-ins. Python indents by the four spaces
 * of its problems, since a line indented otherwise does not run.
 */
const languageExtensions: Record<EditingProblemLanguage, () => Extension> = {
  java: () => [java(), javaEditorDiagnostics, javaLanguage.data.of({ autocomplete: javaCompletion })],
  python: () => [pythonLanguage, pythonEditorDiagnostics, indentUnit.of('    ')],
};

function languageSetup(programmingLanguageId: EditingProblemLanguage): Extension {
  return [
    languageExtensions[programmingLanguageId](),
    EditorView.contentAttributes.of({ 'aria-label': `${editingLanguageNames[programmingLanguageId]}コード` }),
  ];
}

export interface CodeEditorHandle {
  undo: () => void;
  redo: () => void;
  /** Replaces the whole document as one undoable change; it reaches the parent through `onChange`. */
  replace: (source: string) => void;
}

export interface EditorHistoryAvailability {
  canUndo: boolean;
  canRedo: boolean;
}

interface Props {
  ref?: React.Ref<CodeEditorHandle>;
  programmingLanguageId: EditingProblemLanguage;
  onHistoryChange: (availability: EditorHistoryAvailability) => void;
  initialValue: string;
  disabled: boolean;
  onChange: (value: string) => void;
  diagnostics?: JavaDiagnostic[];
  onInvalidate?: () => void;
}

// code-gauge-allow functionCognitiveComplexity -- Each effect keeps one CodeMirror setting in step with a prop; splitting them would only pass the view around.
// code-gauge-allow functionNcss -- Each effect keeps one CodeMirror setting in step with a prop; splitting them would only pass the view around.
export const CodeEditor: React.FC<Props> = ({
  ref,
  programmingLanguageId,
  initialValue,
  disabled,
  onChange,
  onHistoryChange,
  diagnostics,
  onInvalidate,
}) => {
  const [fontSize, setFontSize] = useState(8);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(undefined);
  const editing = useRef(new Compartment());
  const fontSizeTheme = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onInvalidateRef = useRef(onInvalidate);
  const initialDocument = useRef(initialValue);
  const onHistoryChangeRef = useRef(onHistoryChange);
  const programmingLanguageIdRef = useRef(programmingLanguageId);

  useImperativeHandle(
    ref,
    () => ({
      undo: () => {
        const view = editor.current;
        if (disabled || !view || view.state.readOnly) return;
        undo(view);
        view.focus();
      },
      redo: () => {
        const view = editor.current;
        if (disabled || !view || view.state.readOnly) return;
        redo(view);
        view.focus();
      },
      replace: (source) => {
        const view = editor.current;
        if (!view || source === view.state.doc.toString()) return;
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: source },
          annotations: isolateHistory.of('full'),
        });
      },
    }),
    [disabled]
  );

  useEffect(() => {
    onChangeRef.current = onChange;
    onInvalidateRef.current = onInvalidate;
    onHistoryChangeRef.current = onHistoryChange;
  }, [onChange, onInvalidate, onHistoryChange]);

  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      doc: initialDocument.current,
      extensions: [
        basicSetup,
        languageSetup(programmingLanguageIdRef.current),
        javaAssistanceTheme,
        EditorView.domEventHandlers({
          compositionstart: (_event, view) => {
            closeCompletion(view);
            view.dispatch({ effects: editorComposition.of(true) });
            onInvalidateRef.current?.();
          },
          compositionend: (_event, view) => {
            view.dispatch({ effects: editorComposition.of(false) });
          },
        }),
        syntaxHighlighting(
          HighlightStyle.define([
            { tag: tags.comment, color: '#6e7781' },
            { tag: [tags.keyword, tags.operator], color: '#cf222e' },
            { tag: tags.string, color: '#0a3069' },
            { tag: [tags.number, tags.bool, tags.null, tags.constant(tags.variableName)], color: '#0550ae' },
            { tag: tags.function(tags.variableName), color: '#8250df' },
            { tag: [tags.typeName, tags.className], color: '#953800' },
          ])
        ),
        keymap.of([indentWithTab]),
        editing.current.of([]),
        fontSizeTheme.current.of([]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) onChangeRef.current(update.state.doc.toString());
          onHistoryChangeRef.current({ canUndo: undoDepth(update.state) > 0, canRedo: redoDepth(update.state) > 0 });
        }),
        EditorView.theme({
          '&': { backgroundColor: 'white', color: '#1f2328' },
          '&.cm-focused': { outline: 'none' },
          '.cm-scroller': {
            fontFamily: '"JetBrains Mono", var(--chakra-fonts-mono, monospace)',
            fontVariantLigatures: 'none',
            lineHeight: '1.4',
            overflow: 'auto',
          },
          '.cm-content': { minHeight: '280px' },
          '.cm-gutters': { backgroundColor: 'white', color: '#6e7781', border: 'none' },
          '.cm-activeLine': { backgroundColor: 'rgba(165, 185, 205, 0.1)' },
          '.cm-activeLineGutter': { backgroundColor: '#f6f8fa' },
          '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
            {
              backgroundColor: '#b6e3ff',
            },
          '.cm-cursor, .cm-dropCursor': { borderLeftColor: '#1f2328' },
        }),
      ],
    });
    editor.current = view;
    onHistoryChangeRef.current({ canUndo: false, canRedo: false });
    view.focus();
    return () => {
      view.destroy();
      editor.current = undefined;
    };
  }, []);

  useEffect(() => {
    const view = editor.current;
    if (!view) return;
    view.dispatch({ effects: compilerFeedback.of(diagnostics ?? []) });
    forceLinting(view);
  }, [diagnostics]);

  useEffect(() => {
    if (disabled && editor.current) closeCompletion(editor.current);
    editor.current?.dispatch({
      effects: editing.current.reconfigure([
        EditorState.readOnly.of(disabled),
        EditorView.editable.of(!disabled),
        EditorView.contentAttributes.of({ 'aria-disabled': String(disabled) }),
      ]),
    });
  }, [disabled]);

  useEffect(() => {
    editor.current?.dispatch({
      effects: fontSizeTheme.current.reconfigure(
        EditorView.theme({ '.cm-scroller': { fontSize: `${fontSize / 8}rem` } })
      ),
    });
  }, [fontSize]);

  return (
    <Box className={styles.editor}>
      <div ref={host} className={styles.host} />
      <HStack position="absolute" top="8px" right="8px" spacing="4px" zIndex={1} pointerEvents="none">
        <IconButton
          aria-label="コードを縮小"
          title="コードを縮小"
          type="button"
          icon={<MdOutlineZoomOut size={20} />}
          size="sm"
          width="32px"
          height="32px"
          variant="ghost"
          bg="rgba(255, 255, 255, 0.8)"
          pointerEvents="auto"
          isDisabled={fontSize === 6}
          onClick={() => setFontSize((size) => Math.max(6, size - 1))}
        />
        <IconButton
          aria-label="コードを拡大"
          title="コードを拡大"
          type="button"
          icon={<MdOutlineZoomIn size={20} />}
          size="sm"
          width="32px"
          height="32px"
          variant="ghost"
          bg="rgba(255, 255, 255, 0.8)"
          pointerEvents="auto"
          isDisabled={fontSize === 16}
          onClick={() => setFontSize((size) => Math.min(16, size + 1))}
        />
      </HStack>
    </Box>
  );
};
