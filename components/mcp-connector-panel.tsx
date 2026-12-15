"use client";

import { useEffect, useState, useTransition } from "react";
import type { AssessmentContent, LessonBlock } from "@/lib/courses/content";
import { checkMcpConnectorStatus, proposeMcpDraftChanges } from "@/lib/courses/mcp-actions";
import type { ActivityKind } from "@/lib/courses/outline";
import type { McpConnectionStatus, McpProposalResult } from "@/lib/mcp/connector";
import { LessonRenderer } from "./lesson-renderer";
import { Button, Status } from "./ui";

type McpConnectorPanelProps = {
  slug: string;
  courseTitle: string;
  milestoneTitle: string;
  levelTitle: string;
  activityTitle: string;
  activityKind: ActivityKind;
  existingBlocks?: LessonBlock[];
  existingAssessment?: AssessmentContent;
  initialStatus?: McpConnectionStatus | null;
  onStatusChange?: (status: McpConnectionStatus) => void;
  onApplyBlocks?: (blocks: LessonBlock[]) => void;
  onApplyAssessment?: (assessment: AssessmentContent) => void;
};

export function McpStatusBadge({ status }: { status: McpConnectionStatus | null }) {
  if (!status) return <Status tone="locked">Checking MCP…</Status>;
  if (status.status === "connected") return <Status tone="success">{status.label}</Status>;
  if (status.status === "local-fixture") return <Status tone="pending">{status.label}</Status>;
  if (status.status === "setup-required") return <Status tone="locked">{status.label}</Status>;
  return <Status tone="error">{status.label}</Status>;
}

export function McpConnectorPanel({
  slug,
  courseTitle,
  milestoneTitle,
  levelTitle,
  activityTitle,
  activityKind,
  existingBlocks,
  existingAssessment,
  initialStatus,
  onStatusChange,
  onApplyBlocks,
  onApplyAssessment,
}: McpConnectorPanelProps) {
  const [status, setStatus] = useState<McpConnectionStatus | null>(initialStatus ?? null);
  const [instruction, setInstruction] = useState("");
  const [proposal, setProposal] = useState<McpProposalResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState<string | null>(null);
  const [checking, startCheck] = useTransition();
  const [proposing, startPropose] = useTransition();

  useEffect(() => {
    if (initialStatus) {
      setStatus(initialStatus);
      return;
    }
    let active = true;
    startCheck(async () => {
      const result = await checkMcpConnectorStatus(slug);
      if (!active) return;
      if (result.kind === "success") {
        setStatus(result.status);
        onStatusChange?.(result.status);
      } else {
        setError(result.message);
      }
    });
    return () => {
      active = false;
    };
  }, [initialStatus, onStatusChange, slug]);

  const refreshStatus = () => {
    setError(null);
    startCheck(async () => {
      const result = await checkMcpConnectorStatus(slug);
      if (result.kind === "success") {
        setStatus(result.status);
        onStatusChange?.(result.status);
      } else {
        setError(result.message);
      }
    });
  };

  const handlePropose = () => {
    setError(null);
    setAppliedNotice(null);
    startPropose(async () => {
      const result = await proposeMcpDraftChanges(slug, {
        courseTitle,
        milestoneTitle,
        levelTitle,
        activityTitle,
        activityKind,
        instruction,
        existingBlocks: activityKind === "lesson" ? existingBlocks : undefined,
        existingAssessment: activityKind !== "lesson" ? existingAssessment : undefined,
      });
      if (result.kind === "error") {
        setError(result.message);
        return;
      }
      setProposal(result.proposal);
    });
  };

  const handleApply = () => {
    if (!proposal) return;
    if (proposal.blocks && onApplyBlocks) {
      onApplyBlocks(proposal.blocks);
      setAppliedNotice("Proposed blocks added to your unsaved draft. Save or publish when ready.");
      setProposal(null);
      setInstruction("");
      return;
    }
    if (proposal.assessment && onApplyAssessment) {
      onApplyAssessment(proposal.assessment);
      setAppliedNotice("Proposed questions added to your unsaved draft. Save or publish when ready.");
      setProposal(null);
      setInstruction("");
    }
  };

  const canPropose = status?.status === "connected" || status?.status === "local-fixture";

  return (
    <section className="panel mcp-panel" aria-label="MCP Connector">
      <div className="mcp-panel-head">
        <div>
          <h3>MCP Connector</h3>
          <p className="mcp-detail">
            {status?.detail ?? "Checking approved MCP connector availability…"}
          </p>
        </div>
        <div className="mcp-status-controls">
          <McpStatusBadge status={status} />
          <Button variant="quiet" onClick={refreshStatus} disabled={checking}>
            {checking ? "Checking…" : "Refresh status"}
          </Button>
        </div>
      </div>

      {status && status.tools.length > 0 && (
        <p className="mcp-tools-note">Available tools: {status.tools.join(", ")}</p>
      )}

      {(status?.status === "setup-required" || status?.status === "error") && (
        <div className="mcp-setup-box">
          <strong>Connector setup</strong>
          <p>
            Start an approved MCP server (for local development run <code>npm run mcp:start</code>),
            configure the server environment variables <code>TRAIN_E_MCP_CONNECTOR_URL</code> and{" "}
            <code>TRAIN_E_MCP_ALLOWED_HOSTS</code>, and refresh status. See the MCP Connector
            runbook in the repository documentation for full details.
          </p>
        </div>
      )}

      <div className="mcp-prompt-row">
        <div className="field">
          <label htmlFor="mcp-instruction">Drafting prompt for MCP</label>
          <textarea
            id="mcp-instruction"
            className="input textarea-input"
            rows={2}
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder={
              activityKind === "lesson"
                ? "e.g., Add a guided section explaining semantic landmarks with a code example"
                : "e.g., Add a multiple-choice question testing semantic HTML landmarks"
            }
            disabled={!canPropose || proposing}
          />
        </div>
        <div className="mcp-prompt-actions">
          <Button
            variant="secondary"
            onClick={handlePropose}
            disabled={!canPropose || proposing || !instruction.trim()}
          >
            {proposing ? "Generating proposal…" : "Propose draft changes"}
          </Button>
        </div>
      </div>

      {error && (
        <p className="auth-feedback auth-error" role="alert">
          {error}
        </p>
      )}

      {appliedNotice && (
        <p className="auth-feedback auth-success" role="status">
          {appliedNotice}
        </p>
      )}

      {proposal && (
        <section className="mcp-proposal-review" aria-label="Proposed MCP changes">
          <div className="mcp-proposal-head">
            <div>
              <Status tone="pending">Proposed changes ready for review</Status>
              <p className="mcp-proposal-summary">{proposal.summary}</p>
              <small className="mcp-proposal-source">Source: {proposal.sourceLabel}</small>
            </div>
            <div className="editor-item-actions">
              <Button onClick={handleApply}>Apply to draft</Button>
              <Button variant="quiet" onClick={() => setProposal(null)}>
                Discard
              </Button>
            </div>
          </div>

          {proposal.warnings.length > 0 && (
            <div className="auth-feedback auth-error" role="status">
              {proposal.warnings.join(" ")}
            </div>
          )}

          {proposal.blocks && (
            <div className="mcp-proposal-preview">
              <p className="course-kicker">Preview of proposed lesson canvas</p>
              <LessonRenderer blocks={proposal.blocks} />
            </div>
          )}

          {proposal.assessment && (
            <div className="mcp-proposal-preview">
              <p className="course-kicker">
                Preview of proposed questions ({proposal.assessment.questions.length} total)
              </p>
              <ul className="mcp-question-preview">
                {proposal.assessment.questions.map((q, idx) => (
                  <li key={q.id}>
                    <strong>Q{idx + 1}:</strong> {q.prompt} ({q.points}{" "}
                    {q.points === 1 ? "pt" : "pts"})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </section>
  );
}
