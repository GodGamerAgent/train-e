export const languages = {
  python: { label: "Python 3", monaco: "python", judgeId: 71 },
  javascript: { label: "JavaScript / Node", monaco: "javascript", judgeId: 63 },
  cpp: { label: "C++", monaco: "cpp", judgeId: 54 },
  java: { label: "Java", monaco: "java", judgeId: 62 },
} as const;

export type Language = keyof typeof languages;
export const languageKeys = Object.keys(languages) as Language[];

export type TestCase = { input: string; expectedOutput: string; isHidden: boolean };
export type LanguageTemplate = { starterCode: string; driverCode?: string };
export type ProblemScope = { course: string; level: string };
export type Problem = {
  id: string;
  slug: string;
  title: string;
  difficulty: "Easy" | "Medium" | "Hard";
  tags: string[];
  statement: string;
  constraints: string;
  timeMs: number;
  memoryMb: number;
  templates: Partial<Record<Language, LanguageTemplate>>;
  cases: TestCase[];
  scope?: ProblemScope;
};
export type PublicProblem = Omit<Problem, "templates" | "difficulty"> & {
  difficulty?: Problem["difficulty"];
  hasHint?: boolean;
  hintXpCost?: number;
  defaultLanguage?: Language;
  starters: Partial<Record<Language, string>>;
};

export type ExecutionStatus =
  | "Accepted"
  | "Wrong answer"
  | "Time limit exceeded"
  | "Runtime error"
  | "Compilation error"
  | "Judge unavailable";
export type ExecutionResult = {
  status: ExecutionStatus;
  stdout: string;
  stderr: string;
  compileOutput: string;
  timeMs: number | null;
  memoryKb: number | null;
  exitCode: number | null;
  sourceLineOffset?: number;
};
export type CaseResult = {
  index: number;
  status: ExecutionStatus;
  hidden: boolean;
  timeMs: number | null;
  memoryKb: number | null;
  input?: string;
  expected?: string;
  actual?: string;
};
export type SubmissionResult = {
  status: ExecutionStatus;
  passed: number;
  total: number;
  timeMs: number | null;
  memoryKb: number | null;
  cases: CaseResult[];
};
export type DebugStep = {
  line: number;
  locals: Record<string, string>;
  stack: { name: string; line: number }[];
  stdout: string;
};

export type WorkbenchTheme = {
  id: string;
  label: string;
  base: "vs" | "vs-dark" | "hc-black";
  tokens: {
    background: string;
    surface: string;
    raised: string;
    border: string;
    text: string;
    muted: string;
    accent: string;
    onAccent: string;
    success: string;
    error: string;
    warning: string;
    gutter: string;
    selection: string;
    line: string;
    debugLine: string;
    breakpoint: string;
    font: string;
    mono: string;
    radius: string;
  };
  syntax: { keyword: string; string: string; comment: string; number: string; identifier: string };
};
export type ThemeConfig = Partial<Omit<WorkbenchTheme, "tokens" | "syntax">> & {
  tokens?: Partial<WorkbenchTheme["tokens"]>;
  syntax?: Partial<WorkbenchTheme["syntax"]>;
};
