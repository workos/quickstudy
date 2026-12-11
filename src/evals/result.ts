import type { EvalResult, EvalScoring } from "./types.ts";
function unitInterval(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function validScoring(scoring: EvalScoring, checks: Set<string>): boolean {
  if (!scoring || typeof scoring.rubric !== "string" || !scoring.rubric.trim() || !unitInterval(scoring.threshold)) return false;
  if (scoring.score === null) return typeof scoring.reason === "string" && scoring.reason.trim().length > 0;
  return unitInterval(scoring.score) && typeof scoring.passed === "boolean" &&
    Array.isArray(scoring.failedRequired) && scoring.failedRequired.every((name) => checks.has(name)) &&
    scoring.passed === (scoring.score >= scoring.threshold && scoring.failedRequired.length === 0) &&
    Array.isArray(scoring.dimensions) && scoring.dimensions.length > 0 &&
    scoring.dimensions.every((d) => d && typeof d.id === "string" && d.id.trim() && unitInterval(d.score) &&
      Number.isFinite(d.weight) && d.weight > 0 && unitInterval(d.contribution) &&
      Array.isArray(d.checks) && d.checks.length > 0 && d.checks.every((name) => checks.has(name))) &&
    new Set(scoring.dimensions.map((d) => d.id)).size === scoring.dimensions.length;
}

export function validEvalResult(value: unknown): value is EvalResult {
  if (!value || typeof value !== "object") return false;
  const result = value as EvalResult;
  if (typeof result.passed !== "boolean" || !Array.isArray(result.checks)) return false;
  if (result.checks.some((c) => !c || typeof c.name !== "string" || c.name === "" || typeof c.passed !== "boolean" || (c.graded !== undefined && typeof c.graded !== "boolean") || (c.kind !== undefined && (typeof c.kind !== "string" || c.kind === "")))) return false;
  const checkNames = new Set(result.checks.map((check) => check.name));
  if (checkNames.size !== result.checks.length) return false;
  if (result.scoring !== undefined && !validScoring(result.scoring, checkNames)) return false;
  return result.judgments === undefined || (Array.isArray(result.judgments) && result.judgments.every((j) => j && typeof j === "object" && j.provenance === "semantic-judge" &&
    typeof j.provider === "string" && typeof j.model === "string" && [j.tokensIn, j.tokensOut, j.costUsd].every((v) => v === null || (typeof v === "number" && Number.isFinite(v) && v >= 0))));
}
