import type { CSSProperties } from "react";
import type { ThemeConfig, WorkbenchTheme } from "../types/workbench";

const dark: WorkbenchTheme = {
  id: "dark-modern",
  label: "Dark modern",
  base: "vs-dark",
  tokens: {
    background: "#101318",
    surface: "#171c24",
    raised: "#222a36",
    border: "#354054",
    text: "#f5f7ff",
    muted: "#afb9ce",
    accent: "#69aaff",
    onAccent: "#071225",
    success: "#7be2aa",
    error: "#ff9da7",
    warning: "#ffd787",
    gutter: "#828fab",
    selection: "#284a78",
    line: "#1d2634",
    debugLine: "#3b341a",
    breakpoint: "#ff6476",
    font: "var(--font-ui, system-ui)",
    mono: "var(--font-code, monospace)",
    radius: "0.85rem",
  },
  syntax: {
    keyword: "#bfadff",
    string: "#a4da9c",
    comment: "#929fb5",
    number: "#ffc895",
    identifier: "#dce8ff",
  },
};

export const themes: WorkbenchTheme[] = [
  dark,
  {
    ...dark,
    id: "light-clean",
    label: "Light clean",
    base: "vs",
    tokens: {
      ...dark.tokens,
      background: "#fbfcff",
      surface: "#eff4fc",
      raised: "#e1eafa",
      border: "#a5b5ce",
      text: "#17233a",
      muted: "#4b5d79",
      accent: "#004da9",
      onAccent: "#ffffff",
      success: "#116446",
      error: "#9d2037",
      warning: "#75520d",
      gutter: "#526484",
      selection: "#c9ddfb",
      line: "#e8f0ff",
      debugLine: "#fff1bd",
      breakpoint: "#b52245",
    },
    syntax: {
      keyword: "#6446a7",
      string: "#196846",
      comment: "#526484",
      number: "#8b411a",
      identifier: "#182849",
    },
  },
  {
    ...dark,
    id: "high-contrast",
    label: "High contrast",
    base: "hc-black",
    tokens: {
      ...dark.tokens,
      background: "#000000",
      surface: "#0c0c0c",
      raised: "#191919",
      border: "#b4c3da",
      text: "#ffffff",
      muted: "#e4edf8",
      accent: "#8de8ff",
      selection: "#29496f",
      line: "#262e39",
      debugLine: "#524500",
    },
  },
];

export function workbenchTheme(id: string, custom?: ThemeConfig): WorkbenchTheme {
  const preset = themes.find((item) => item.id === id) ?? dark;
  return {
    ...preset,
    ...custom,
    tokens: { ...preset.tokens, ...custom?.tokens },
    syntax: { ...preset.syntax, ...custom?.syntax },
  };
}

export function themeStyle(theme: WorkbenchTheme): CSSProperties {
  const t = theme.tokens;
  return {
    colorScheme: theme.base === "vs" ? "light" : "dark",
    "--cw-bg-primary": t.background,
    "--cw-bg-surface": t.surface,
    "--cw-raised": t.raised,
    "--cw-border": t.border,
    "--cw-text-primary": t.text,
    "--cw-muted": t.muted,
    "--cw-accent": t.accent,
    "--cw-on-accent": t.onAccent,
    "--cw-success": t.success,
    "--cw-error": t.error,
    "--cw-warning": t.warning,
    "--cw-debug-line-bg": t.debugLine,
    "--cw-breakpoint-color": t.breakpoint,
    "--cw-font": t.font,
    "--cw-font-mono": t.mono,
    "--cw-radius": t.radius,
  } as CSSProperties;
}
