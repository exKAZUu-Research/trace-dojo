'use client';

import { Box, HStack, IconButton } from '@chakra-ui/react';
import { closeCompletion } from '@codemirror/autocomplete';
import { indentWithTab, isolateHistory, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { java, javaLanguage } from '@codemirror/lang-java';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { forceLinting } from '@codemirror/lint';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import type React from 'react';
import { lazy, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { MdOutlineZoomIn, MdOutlineZoomOut } from 'react-icons/md';

import { type CourseLanguage, languageNames } from '@/problems/courses/manifest';
import { javaAssistanceTheme } from '@/problems/fillInBlank/javaAssistanceTheme';
import { javaCompletion } from '@/problems/fillInBlank/javaCompletion';
import type { JavaDiagnostic } from '@/problems/fillInBlank/javaDiagnostics';
import { compilerFeedback, javaComposition, javaEditorDiagnostics } from '@/problems/fillInBlank/javaEditorDiagnostics';
import { hasIncompleteJavaPlaceholders } from '@/problems/fillInBlank/javaSource';

import styles from './CodeEditor.module.css';

export interface CodeEditorHandle {
  hasIncompletePlaceholders: () => boolean;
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
  language: CourseLanguage;
  ref?: React.Ref<CodeEditorHandle>;
  onHistoryChange: (availability: EditorHistoryAvailability) => void;
  initialValue: string;
  disabled: boolean;
  onChange: (value: string) => void;
  diagnostics?: JavaDiagnostic[];
  onInvalidate?: () => void;
}

interface EditorSupport {
  extensions: Extension;
  hasIncompletePlaceholders: (source: string) => boolean;
}

const javaEditor: EditorSupport = {
  extensions: [java(), javaEditorDiagnostics, javaLanguage.data.of({ autocomplete: javaCompletion })],
  hasIncompletePlaceholders: hasIncompleteJavaPlaceholders,
};

export const CodeEditor: React.FC<Props> = (props) => {
  if (props.language === 'java') return <MountedEditor {...props} support={javaEditor} />;
  if (props.language === 'python') return <PythonEditor {...props} />;
  if (props.language === 'rust') return <RustEditor {...props} />;
  if (props.language === 'typescript') return <TypeScriptEditor {...props} />;
  if (props.language === 'kotlin') return <KotlinEditor {...props} />;
  if (props.language === 'php') return <PhpEditor {...props} />;
  if (props.language === 'haskell') return <HaskellEditor {...props} />;
  if (props.language === 'bash') return <BashEditor {...props} />;
  if (props.language === 'c') return <CEditor {...props} />;
  if (props.language === 'ruby') return <RubyEditor {...props} />;
  if (props.language === 'dart') return <DartEditor {...props} />;
  if (props.language === 'zig') return <ZigEditor {...props} />;
  if (props.language === 'go') return <GoEditor {...props} />;
  return <JavaScriptEditor {...props} />;
};

const DartEditor = lazy(async () => {
  const { dartEditor } = await import('@/problems/fillInBlank/dartEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={dartEditor} /> };
});

const PythonEditor = lazy(async () => {
  const { pythonEditor } = await import('@/problems/fillInBlank/pythonEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={pythonEditor} /> };
});

const RustEditor = lazy(async () => {
  const { rustEditor } = await import('@/problems/fillInBlank/rustEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={rustEditor} /> };
});

const KotlinEditor = lazy(async () => {
  const { kotlinEditor } = await import('@/problems/fillInBlank/kotlinEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={kotlinEditor} /> };
});

const PhpEditor = lazy(async () => {
  const { phpEditor } = await import('@/problems/fillInBlank/phpEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={phpEditor} /> };
});

const HaskellEditor = lazy(async () => {
  const { haskellEditor } = await import('@/problems/fillInBlank/haskellEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={haskellEditor} /> };
});

const BashEditor = lazy(async () => {
  const { bashEditor } = await import('@/problems/fillInBlank/bashEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={bashEditor} /> };
});

const CEditor = lazy(async () => {
  const { cEditor } = await import('@/problems/fillInBlank/cEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={cEditor} /> };
});

const RubyEditor = lazy(async () => {
  const { rubyEditor } = await import('@/problems/fillInBlank/rubyEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={rubyEditor} /> };
});

const ZigEditor = lazy(async () => {
  const { zigEditor } = await import('@/problems/fillInBlank/zigEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={zigEditor} /> };
});

const GoEditor = lazy(async () => {
  const { goEditor } = await import('@/problems/fillInBlank/goEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={goEditor} /> };
});

const JavaScriptEditor = lazy(async () => {
  const { javascriptEditor } = await import('@/problems/fillInBlank/javascriptEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={javascriptEditor} /> };
});

const TypeScriptEditor = lazy(async () => {
  const { typescriptEditor } = await import('@/problems/fillInBlank/javascriptEditor');
  return { default: (props: Props) => <MountedEditor {...props} support={typescriptEditor} /> };
});

// code-gauge-allow functionCognitiveComplexity -- The mounted view shares its refs across the composition, history, and diagnostics handlers.
// code-gauge-allow functionNcss -- Keep CodeMirror setup and teardown together so reconfiguration preserves the same document and undo history.
const MountedEditor: React.FC<Props & { support: EditorSupport }> = ({
  support,
  ref,
  language,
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

  useImperativeHandle(
    ref,
    () => ({
      hasIncompletePlaceholders: () => support.hasIncompletePlaceholders(editor.current?.state.doc.toString() ?? ''),
      undo: () => changeHistory(editor.current, disabled, undo),
      redo: () => changeHistory(editor.current, disabled, redo),
      replace: (source) => {
        const view = editor.current;
        if (!view || source === view.state.doc.toString()) return;
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: source },
          annotations: isolateHistory.of('full'),
        });
      },
    }),
    [disabled, support]
  );

  useEffect(() => {
    onHistoryChangeRef.current = onHistoryChange;
  }, [onHistoryChange]);

  useEffect(() => {
    onChangeRef.current = onChange;
    onInvalidateRef.current = onInvalidate;
  }, [onChange, onInvalidate]);

  useEffect(() => {
    if (!host.current) return;
    const view = new EditorView({
      parent: host.current,
      doc: initialDocument.current,
      extensions: [
        basicSetup,
        support.extensions,
        javaAssistanceTheme,
        EditorView.domEventHandlers({
          compositionstart: (_event, view) => {
            closeCompletion(view);
            if (language === 'java') view.dispatch({ effects: javaComposition.of(true) });
            onInvalidateRef.current?.();
          },
          compositionend: (_event, view) => {
            if (language === 'java') view.dispatch({ effects: javaComposition.of(false) });
          },
        }),
        syntaxHighlighting(
          HighlightStyle.define([
            { tag: tags.comment, color: '#6e7781' },
            { tag: [tags.keyword, tags.operator], color: '#cf222e' },
            { tag: tags.string, color: '#0a3069' },
            { tag: [tags.number, tags.bool, tags.null, tags.constant(tags.variableName)], color: '#0550ae' },
            {
              tag:
                language === 'java'
                  ? tags.function(tags.variableName)
                  : [tags.function(tags.variableName), tags.function(tags.propertyName)],
              color: '#8250df',
            },
            { tag: [tags.typeName, tags.className], color: '#953800' },
          ])
        ),
        keymap.of([indentWithTab]),
        editing.current.of([]),
        fontSizeTheme.current.of([]),
        EditorView.contentAttributes.of({ 'aria-label': `${languageNames[language]}コード` }),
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
  }, [language, support]);

  useEffect(() => {
    const view = editor.current;
    if (!view || language !== 'java') return;
    view.dispatch({ effects: compilerFeedback.of(diagnostics ?? []) });
    forceLinting(view);
  }, [diagnostics, language]);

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

function changeHistory(view: EditorView | undefined, disabled: boolean, command: typeof undo): void {
  if (disabled || !view || view.state.readOnly) return;
  command(view);
  view.focus();
}
