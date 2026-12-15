import { languageKeys, type Language, type Problem } from "./workbench";

type Field = Record<string, unknown>;

function object(value: unknown): value is Field {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function text(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length <= max;
}

function bounded(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function parseProblem(value: unknown): Omit<Problem, "id"> | null {
  if (!object(value)) return null;
  const {
    title,
    slug,
    difficulty,
    tags,
    statement,
    constraints,
    timeMs,
    memoryMb,
    templates,
    cases,
  } = value;
  if (
    !text(title, 160) ||
    !title.trim() ||
    !text(slug, 80) ||
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) ||
    (difficulty !== "Easy" && difficulty !== "Medium" && difficulty !== "Hard") ||
    !Array.isArray(tags) ||
    tags.length > 12 ||
    !tags.every((tag) => text(tag, 40) && tag.trim()) ||
    !text(statement, 20_000) ||
    !statement.trim() ||
    !text(constraints, 6000) ||
    !bounded(timeMs, 100, 3000) ||
    !bounded(memoryMb, 16, 256) ||
    !object(templates) ||
    !Array.isArray(cases) ||
    cases.length > 16 ||
    !cases.length
  )
    return null;

  const nextTemplates: Partial<Record<Language, { starterCode: string; driverCode?: string }>> = {};
  for (const key of languageKeys) {
    const template = templates[key];
    if (template === undefined) continue;
    if (
      !object(template) ||
      !text(template.starterCode, 12_000) ||
      (template.driverCode !== undefined && !text(template.driverCode, 12_000))
    )
      return null;
    nextTemplates[key] = { starterCode: template.starterCode, driverCode: template.driverCode };
  }
  if (!Object.keys(nextTemplates).length) return null;

  const nextCases = [];
  for (const item of cases) {
    if (
      !object(item) ||
      !text(item.input, 12_000) ||
      !text(item.expectedOutput, 12_000) ||
      typeof item.isHidden !== "boolean"
    )
      return null;
    nextCases.push({
      input: item.input,
      expectedOutput: item.expectedOutput,
      isHidden: item.isHidden,
    });
  }
  if (!nextCases.some(({ isHidden }) => !isHidden) || !nextCases.some(({ isHidden }) => isHidden))
    return null;
  return {
    title: title.trim(),
    slug,
    difficulty,
    tags: [...new Set(tags.map((tag: string) => tag.trim()))],
    statement,
    constraints,
    timeMs,
    memoryMb,
    templates: nextTemplates,
    cases: nextCases,
  };
}
