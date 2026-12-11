/**
 * Report view: renders report.json — the exact artifact `quickstudy report`
 * wrote (embedded verbatim by the export). Summary counts, per-pair pass
 * rates with named checks, comparison-group sections (raw counts or the
 * withheld diff), offered-versus-used surface telemetry, and egress denials.
 * No attribution, no recommendations, no intervals — raw counts are the
 * honest statement at these trial counts.
 */

import type { ReactNode } from "react";
import type { DataMeta } from "../../../src/export-types.ts";
import { displayPassAtK } from "../../../src/report/pass-at-k.ts";
import type { ReportGroup, ReportJson, ReportPair } from "../../../src/report/report.ts";
import { formatAgentLabel } from "../agent-label.ts";
import { isGraded, recordedLabel, UNGRADED_TITLE } from "../checks.ts";
import { PublicationNotice } from "../components/PublicationNotice.tsx";
import { ErrorPanel } from "../components/ErrorPanel.tsx";
import { CostEstimate } from "../components/CostEstimate.tsx";
import { StatBadge } from "../components/StatBadge.tsx";
import { ExperimentUsageSummary } from "../components/SurfaceUsage.tsx";
import { loadReport } from "../data.ts";
import { fmtPassCount, fmtScore, fmtTokens, incompleteReason } from "../format.ts";
import { useAsync } from "../hooks.ts";
import { links, navigate } from "../router.ts";

interface ReportProps {
  meta: DataMeta;
  runId: string;
}

function pct(rate: number | null): string {
  return rate === null ? "—" : `${Math.round(rate * 100)}%`;
}

/** pass@k / pass^k anchors; "—" until a pair has ≥2 scored trials. */
function PassAtKCell({ pair }: { pair: ReportPair }): ReactNode {
  const entries = displayPassAtK(pair.pass_at_k);
  if (entries.length === 0) return <>—</>;
  return (
    <div>
      {entries.map((entry) => (
        <div key={entry.k}>
          k={entry.k}: {pct(entry.pass_at_k)} / {pct(entry.pass_to_the_k)}
        </div>
      ))}
    </div>
  );
}

function WeightedScoreCell({ pair }: { pair: ReportPair }): ReactNode {
  if (!pair.scoring?.length) return <>—</>;
  return pair.scoring.map((scoring) => (
    <details key={scoring.rubric}>
      <summary>
        {scoring.mean === null
          ? "Unscored"
          : <strong data-testid="report-pair-weighted-score">{fmtScore(scoring.mean)}</strong>}
        {" "}({scoring.rubric})
      </summary>
      <div>
        {scoring.scored > 0 && `${scoring.passed}/${scoring.scored} rubric passes · `}
        {scoring.unscored} unscored
      </div>
      {scoring.dimensions.map((dimension) => (
        <div key={dimension.id}>{dimension.id} {fmtScore(dimension.mean)} (n={dimension.scored})</div>
      ))}
    </details>
  ));
}

function ChecksCell({ pair }: { pair: ReportPair }): ReactNode {
  if (pair.checks.length === 0) return <span className="attribution-reason">no named checks recorded</span>;
  return (
    <div className="attribution-effects">
      {pair.checks.map((check) => (
        <span key={check.name} className={check.passed === check.total ? "crit pass" : "crit fail"} title={check.name}>
          {check.passed === check.total ? "✓" : "✗"} {check.name} ({check.passed}/{check.total})
          {!isGraded(check) && (
            <span className="tag" data-testid="ungraded-tag" title={UNGRADED_TITLE}>
              {recordedLabel(check)}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * Card heading: the members' shared pinned model leads, the group name
 * demotes to a sublabel. `labelOf` may return null (mixed-model withheld
 * groups, unpinned models, or pre-v4 report artifacts without identity).
 */
function GroupHeading({ group, labelOf }: { group: ReportGroup; labelOf: (experimentId: string) => string | null }): ReactNode {
  const labels = new Set(group.experiment_ids.map(labelOf));
  const shared = labels.size === 1 ? [...labels][0] ?? null : null;
  if (shared === null) return <h3>{group.group}</h3>;
  return (
    <h3>
      {shared} <span className="group-sub">{group.group}</span>
    </h3>
  );
}

function GroupSection({ group, labelOf }: { group: ReportGroup; labelOf: (experimentId: string) => string | null }): ReactNode {
  if (group.comparison === "withheld") {
    return (
      <div className="card" data-testid={`report-group-${group.group}`}>
        <div className="head">
          <GroupHeading group={group} labelOf={labelOf} />
          <StatBadge tone="amber">comparison withheld</StatBadge>
        </div>
        <div className="body">
          <p className="viewer-note">
            Members differ beyond their declared treatment — the differing components:
          </p>
          <ul>
            {group.details.map((detail) => (
              <li key={detail}>
                <code>{detail}</code>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }
  const evalIds = [...new Set(group.arms.flatMap((arm) => arm.evals.map((entry) => entry.eval_id)))].sort();
  return (
    <div className="card" data-testid={`report-group-${group.group}`}>
      <div className="head">
        <GroupHeading group={group} labelOf={labelOf} />
        <StatBadge tone="green">compared — raw counts</StatBadge>
      </div>
      <div className="body">
        <table className="data">
          <thead>
            <tr>
              <th>eval</th>
              {group.arms.map((arm) => (
                <th key={arm.experiment_id}>
                  <code>{arm.experiment_id}</code>
                  {arm.treatment !== null && <div className="attribution-reason">{arm.treatment}</div>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {evalIds.map((evalId) => (
              <tr key={evalId}>
                <td>
                  <code>{evalId}</code>
                </td>
                {group.arms.map((arm) => {
                  const entry = arm.evals.find((candidate) => candidate.eval_id === evalId);
                  return <td key={arm.experiment_id}>{entry === undefined ? "—" : entry.display}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Report({ meta, runId }: ReportProps): ReactNode {
  const report = useAsync(() => loadReport(runId), [runId]);

  if (report.status === "error") return <ErrorPanel error={report.error} />;
  if (report.status === "loading") return <div className="loading">Loading report…</div>;
  const value: ReportJson = report.value;
  const scored = value.totals.passed + value.totals.failed;
  const showWeighted = value.pairs.some((pair) => pair.scoring?.length);
  // Identity cards are optional on the wire (absent in pre-v4 artifacts).
  const agentLabels = new Map(
    (value.experiments ?? []).map((experiment) => [
      experiment.experiment_id,
      formatAgentLabel(experiment.agent.model, experiment.agent.reasoning),
    ]),
  );
  const labelOf = (experimentId: string): string | null => agentLabels.get(experimentId) ?? null;
  // pass@k / pass^k restate a single scored trial as "—" on every row: the column is dead until trials > 1.
  const multiTrial = value.run.trials > 1;

  return (
    <div data-testid="report-view">
      <PublicationNotice coverage={report.value.publication} />
      <div className="page-head">
        <div>
          <h1>Run report</h1>
          <p className="sub">
            {value.run.eval_ids.length} evals × {value.run.experiment_ids.length} experiments · {value.run.trials}{" "}
            trials/pair · started {value.run.started_at.slice(0, 10)}
          </p>
        </div>
        <div className="control">
          <label htmlFor="report-run">Run</label>
          <select
            id="report-run"
            data-testid="report-run-select"
            value={runId}
            onChange={(event) => navigate(links.report(event.currentTarget.value))}
          >
            {meta.runs.map((run) => (
              <option key={run.id} value={run.id}>
                {run.id.slice(0, 10)}… · {run.started_at.slice(0, 10)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {value.incomplete && (
        <div className="notice" data-testid="incomplete-banner">
          ⚠️ INCOMPLETE RUN — {incompleteReason({ unfinished: value.run.finished_at === null, ...value.totals })}. Numbers
          below are partial and NOT comparable to a full sweep.
        </div>
      )}

      <div className="kpi-row">
        <div className="kpi">
          <div className="kpi-label">Attempts</div>
          <div className="kpi-val">{value.totals.attempts}</div>
          <div className="kpi-meta">
            <StatBadge tone="green">{value.totals.passed} passed</StatBadge>{" "}
            <StatBadge tone="red">{value.totals.failed} failed</StatBadge>{" "}
            <StatBadge tone="gray">{value.totals.incomplete} incomplete</StatBadge>{" "}
            <StatBadge tone="amber">{value.totals.errors} errored</StatBadge>
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Overall official passes/scored</div>
          <div className="kpi-val">{fmtPassCount(value.totals.passed, scored)}</div>
          <div className="kpi-meta">{scored} scored attempt(s)</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Reported cost</div>
          <div className="kpi-val">{value.telemetry.cost_usd === null ? "—" : `$${value.telemetry.cost_usd.toFixed(2)}`}</div>
          <div className="kpi-meta">
            {value.telemetry.cost_usd === null
              ? "unavailable"
              : `${value.telemetry.cost_attempts} of ${value.totals.attempts} attempts reported a cost` +
                (value.totals.attempts > value.telemetry.cost_attempts
                  ? ` · ${value.totals.attempts - value.telemetry.cost_attempts} unpriced, so this understates the spend`
                  : "")}
          </div>
        </div>
        <CostEstimate estimate={value.cost_estimate} />
        <div className="kpi">
          <div className="kpi-label">Tokens</div>
          <div className="kpi-val" style={{ fontSize: 15 }}>
            {value.telemetry.tokens_in === null && value.telemetry.tokens_out === null
              ? "unavailable"
              : `${fmtTokens(value.telemetry.tokens_in)} in / ${fmtTokens(value.telemetry.tokens_out)} out`}
          </div>
          <div className="kpi-meta">
            from {value.telemetry.token_attempts} of {value.totals.attempts} attempts
          </div>
        </div>
      </div>

      <div className="card">
        <div className="head">
          <h3>Results per eval × experiment</h3>
          <span className="kpi-meta">scored = passed + failed; incomplete and errored attempts never enter the denominator</span>
        </div>
        <div className="body">
          <table className="data" data-testid="pairs-table">
            <thead>
              <tr>
                <th>eval</th>
                <th>experiment</th>
                {showWeighted && <th>Weighted score</th>}
                <th>Official passes/scored</th>
                {multiTrial && (
                  <th title="pass@k: fraction of size-k subsets of the scored trials with ≥1 pass; pass^k: (passed/scored)^k">
                    pass@k / pass^k
                  </th>
                )}
                <th>notes</th>
                <th>checks</th>
              </tr>
            </thead>
            <tbody>
              {value.pairs.map((pair) => (
                <tr key={`${pair.eval_id}|${pair.experiment_id}`} data-testid={`report-pair-${pair.eval_id}-${pair.experiment_id}`}>
                  <td>
                    <code>{pair.eval_id}</code>
                    {pair.suite !== "benchmark" && <div className="attribution-reason">{pair.suite}</div>}
                  </td>
                  <td>
                    <code>{pair.experiment_id}</code>
                    {labelOf(pair.experiment_id) !== null && (
                      <div className="attribution-reason">{labelOf(pair.experiment_id)}</div>
                    )}
                  </td>
                  {showWeighted && (
                    <td><WeightedScoreCell pair={pair} /></td>
                  )}
                  <td data-testid="report-pair-official-pass">
                    {pair.scoring?.some((scoring) => scoring.mean !== null)
                      ? fmtPassCount(pair.passed, pair.scored)
                      : <strong>{fmtPassCount(pair.passed, pair.scored)}</strong>}
                  </td>
                  {multiTrial && (
                    <td>
                      <PassAtKCell pair={pair} />
                    </td>
                  )}
                  <td>
                    {[
                      pair.incomplete > 0 ? `${pair.incomplete} incomplete` : "",
                      pair.errors > 0 ? `${pair.errors} errored` : "",
                      pair.flaky ? "trials disagreed" : "",
                    ]
                      .filter(Boolean)
                      .join("; ") || "—"}
                  </td>
                  <td>
                    <ChecksCell pair={pair} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {value.groups.length > 0 && (
        <section data-testid="report-groups">
          <h2>Comparison groups</h2>
          {value.groups.map((group) => (
            <GroupSection key={group.group} group={group} labelOf={labelOf} />
          ))}
        </section>
      )}

      {(value.experiments ?? []).length > 0 && (
        <div className="card">
          <div className="head">
            <h3>SDK recall</h3>
            <span className="kpi-meta">scored attempts whose ungraded checks all passed</span>
          </div>
          <div className="body" data-testid="sdk-recall">
            {(value.experiments ?? []).map((experiment) => {
              // Absent in schema_version < 7 artifacts; null rate when nothing recorded an ungraded check.
              const recall = experiment.sdk_recall;
              return (
                <div key={experiment.experiment_id} className="attribution-arm">
                  <div className="attribution-arm-head">
                    <strong>
                      <code>{experiment.experiment_id}</code>
                    </strong>
                    {experiment.treatment !== null && <StatBadge tone="blue">{experiment.treatment}</StatBadge>}
                    <span>
                      SDK recall {recall && recall.rate !== null ? `${recall.recalled}/${recall.attempts}` : "n/a"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {value.usage.length > 0 && (
        <div className="card">
          <div className="head">
            <h3>Surface usage (offered vs observed)</h3>
            <span className="kpi-meta">null telemetry counts as unavailable, never as zero use</span>
          </div>
          <div className="body" data-testid="usage-summary">
            {value.usage.map((usage) => (
              <div key={usage.experiment_id} className="attribution-arm">
                <div className="attribution-arm-head">
                  <strong>
                    <code>{usage.experiment_id}</code>
                  </strong>
                  {usage.treatment !== null && <StatBadge tone="blue">offered: {usage.treatment}</StatBadge>}
                </div>
                <ExperimentUsageSummary usage={usage} />
              </div>
            ))}
          </div>
        </div>
      )}

      {value.egress_denials.length > 0 && (
        <div className="card">
          <div className="head">
            <h3>Egress denials (proxied run)</h3>
          </div>
          <div className="body">
            <table className="data">
              <thead>
                <tr>
                  <th>attempt</th>
                  <th>eval</th>
                  <th>experiment</th>
                  <th>denials</th>
                  <th>top hosts</th>
                </tr>
              </thead>
              <tbody>
                {value.egress_denials.map((entry) => (
                  <tr key={entry.attempt_id}>
                    <td>
                      <code>{entry.attempt_id.slice(0, 8)}…</code>
                    </td>
                    <td>{entry.eval_id}</td>
                    <td>{entry.experiment_id}</td>
                    <td>{entry.count}</td>
                    <td>{entry.top_hosts.map(({ host, count }) => `${host} (${count})`).join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="methodology" data-testid="methodology">
        <strong>Methodology</strong>: {value.methodology}
      </div>
    </div>
  );
}
