"use client";

import Editor, { loader, type Monaco, type OnMount } from "@monaco-editor/react";
import { useEffect, useRef, useState } from "react";
import { languages, type Language, type WorkbenchTheme } from "../types/workbench";

loader.config({ paths: { vs: "/api/workbench/editor/vs" } });

function registerTheme(monaco: Monaco, theme: WorkbenchTheme) {
  const t = theme.tokens;
  const name = `train-e-${theme.id.replace(/[^\w-]/g, "-")}`;
  monaco.editor.defineTheme(name, {
    base: theme.base,
    inherit: true,
    colors: {
      "editor.background": t.background,
      "editor.foreground": t.text,
      "editorGutter.background": t.background,
      "editorLineNumber.foreground": t.gutter,
      "editorLineNumber.activeForeground": t.text,
      "editor.lineHighlightBackground": t.line,
      "editor.selectionBackground": t.selection,
      "editorCursor.foreground": t.accent,
      "editorError.foreground": t.error,
    },
    rules: Object.entries(theme.syntax).map(([token, color]) => ({
      token,
      foreground: color.replace(/^#/, ""),
    })),
  });
  monaco.editor.setTheme(name);
}

type EditorInstance = Parameters<OnMount>[0];

export function CodeEditor({
  code,
  onChange,
  language,
  theme,
  fontSize,
  breakpoints,
  toggleBreakpoint,
  activeLine,
  jumpLine,
  readOnly,
  run,
  submit,
}: {
  code: string;
  onChange: (code: string) => void;
  language: Language;
  theme: WorkbenchTheme;
  fontSize: number;
  breakpoints: number[];
  toggleBreakpoint: (line: number) => void;
  activeLine?: number;
  jumpLine?: { line: number };
  readOnly?: boolean;
  run: () => void;
  submit: () => void;
}) {
  const [instance, setInstance] = useState<{ editor: EditorInstance; monaco: Monaco } | null>(null);
  const [fallback, setFallback] = useState(false);
  const commands = useRef({ run, submit, toggleBreakpoint });
  useEffect(() => {
    commands.current = { run, submit, toggleBreakpoint };
  }, [run, submit, toggleBreakpoint]);

  useEffect(() => {
    let active = true;
    const loading = loader.init();
    loading.catch((error: unknown) => {
      if (!active) return;
      if (
        typeof error === "object" &&
        error !== null &&
        "type" in error &&
        (error as { type?: string }).type === "cancelation"
      ) {
        return;
      }
      setFallback(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (instance) registerTheme(instance.monaco, theme);
  }, [instance, theme]);

  useEffect(() => {
    if (!instance) return;
    const { editor, monaco } = instance;
    const decorations = editor.createDecorationsCollection([
      ...breakpoints.map((line) => ({
        range: new monaco.Range(line, 1, line, 1),
        options: { glyphMarginClassName: "cw-breakpoint" },
      })),
      ...(activeLine
        ? [
            {
              range: new monaco.Range(activeLine, 1, activeLine, 1),
              options: {
                isWholeLine: true,
                className: "cw-active-line",
                linesDecorationsClassName: "cw-debug-arrow",
              },
            },
          ]
        : []),
    ]);
    if (activeLine) editor.revealLineInCenterIfOutsideViewport(activeLine);
    return () => decorations.clear();
  }, [activeLine, breakpoints, instance]);

  useEffect(() => {
    if (!instance || !jumpLine) return;
    const line = jumpLine.line;
    instance.editor.setPosition({ lineNumber: line, column: 1 });
    instance.editor.revealLineInCenter(line);
    instance.editor.focus();
  }, [jumpLine, instance]);

  if (fallback) {
    return (
      <textarea
        aria-label={language === "javascript" ? "JavaScript solution" : "Code editor"}
        value={code}
        onChange={(event) => onChange(event.target.value)}
        readOnly={readOnly}
        spellCheck={false}
        style={{ fontSize }}
      />
    );
  }

  const mount: OnMount = (editor, monaco) => {
    setInstance({ editor, monaco });
    editor.onMouseDown(({ target }) => {
      if (target.type === monaco.editor.MouseTargetType.GUTTER_GLYPH_MARGIN && target.position)
        commands.current.toggleBreakpoint(target.position.lineNumber);
    });
    editor.addAction({
      id: "train-e-run",
      label: "Run code",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
      run: () => commands.current.run(),
    });
    editor.addAction({
      id: "train-e-submit",
      label: "Submit code",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.Enter],
      run: () => commands.current.submit(),
    });
  };

  return (
    <Editor
      height="100%"
      language={languages[language].monaco}
      value={code}
      onMount={mount}
      onChange={(value) => onChange(value ?? "")}
      loading={
        <p className="cw-empty" role="status">
          Loading editor…
        </p>
      }
      options={{
        ariaLabel: "Code editor",
        glyphMargin: true,
        minimap: { enabled: false },
        automaticLayout: true,
        readOnly,
        fontSize,
        fontFamily: theme.tokens.mono.startsWith("var(")
          ? getComputedStyle(document.documentElement).getPropertyValue("--font-code")
          : theme.tokens.mono,
        scrollBeyondLastLine: false,
        padding: { top: 9 },
      }}
    />
  );
}
