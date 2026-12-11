import { expect, test } from "bun:test";
import { validEvalResult } from "../src/evals/result.ts";
import type { EvalResult } from "../src/evals/types.ts";
import { collectPairs } from "../src/report/report.ts";

const result = {
  passed: false,
  checks: [{ name: "output_exists", passed: true }],
  scoring: {
    rubric: "example-v1", threshold: 0.5, score: 1, passed: true, failedRequired: [],
    dimensions: [{ id: "output", score: 1, weight: 1, contribution: 1, checks: ["output_exists"] }],
  },
} satisfies EvalResult;

test("optional scoring validates the candidate verdict and referenced checks", () => {
  expect(validEvalResult(result)).toBe(true);
  expect(validEvalResult({ passed: false, checks: [] })).toBe(true);
  expect(validEvalResult({ ...result, scoring: { ...result.scoring, passed: false } })).toBe(false);
  expect(validEvalResult({ ...result, scoring: { ...result.scoring, score: NaN } })).toBe(false);
  expect(validEvalResult({ ...result, checks: [] })).toBe(false);
});

test("pair scoring reports candidate means separately from the official pass rate", () => {
  const attempt = { evalId: "example", experimentId: "sample", suite: "benchmark", status: "completed", result } as const;
  const [pair] = collectPairs([
    attempt,
    { ...attempt, result: { ...result, scoring: { rubric: "example-v1", threshold: 0.5, score: null, reason: "Probe unavailable" } } },
    { ...attempt, result: { passed: true, checks: [] } },
  ]);
  expect(pair?.pass_rate).toBe(1 / 3);
  expect(pair?.scoring).toEqual([{
    rubric: "example-v1", mean: 1, scored: 1, unscored: 1, passed: 1,
    dimensions: [{ id: "output", mean: 1, scored: 1 }],
  }]);
});
