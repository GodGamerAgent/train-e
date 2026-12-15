"use server";

import { currentPrincipal, scopedCourse } from "@/lib/access/server";
import {
  type AssessmentContent,
  type LessonBlock,
  parseAssessment,
  parseLessonBlocks,
} from "@/lib/courses/content";
import { type ActivityKind, isActivityKind } from "@/lib/courses/outline";
import {
  getMcpConnectorStatus,
  type McpConnectionStatus,
  type McpProposalResult,
  requestMcpProposal,
} from "@/lib/mcp/connector";

export type McpStatusActionResult =
  | { kind: "success"; status: McpConnectionStatus }
  | { kind: "error"; message: string };

export async function checkMcpConnectorStatus(slug: string): Promise<McpStatusActionResult> {
  try {
    const principal = await currentPrincipal();
    const course = principal && (await scopedCourse(principal, "instructor", slug));
    if (!principal || !course) {
      return { kind: "error", message: "You don’t have permission to use MCP tools here." };
    }
    const status = await getMcpConnectorStatus();
    return { kind: "success", status };
  } catch {
    return { kind: "error", message: "Could not check the MCP connector status." };
  }
}

export type McpProposeActionResult =
  | { kind: "success"; proposal: McpProposalResult }
  | { kind: "error"; message: string };

export async function proposeMcpDraftChanges(
  slug: string,
  input: {
    courseTitle: string;
    milestoneTitle: string;
    levelTitle: string;
    activityTitle: string;
    activityKind: ActivityKind;
    instruction: string;
    existingBlocks?: LessonBlock[];
    existingAssessment?: AssessmentContent;
  },
): Promise<McpProposeActionResult> {
  try {
    const principal = await currentPrincipal(true);
    const course = principal && (await scopedCourse(principal, "instructor", slug));
    if (!principal || !course) {
      return { kind: "error", message: "You don’t have permission to make this change." };
    }

    const instruction = input.instruction.trim();
    if (!instruction || instruction.length > 2000) {
      return {
        kind: "error",
        message: instruction
          ? "Keep the MCP prompt under 2,000 characters."
          : "Describe what you want the MCP connector to draft or update.",
      };
    }

    if (!isActivityKind(input.activityKind)) {
      return { kind: "error", message: "Unsupported activity type." };
    }

    let validatedExistingBlocks: LessonBlock[] | undefined;
    if (input.existingBlocks !== undefined) {
      validatedExistingBlocks = parseLessonBlocks(input.existingBlocks);
      if (!validatedExistingBlocks) {
        return { kind: "error", message: "Current lesson blocks failed content validation." };
      }
    }

    let validatedExistingAssessment: AssessmentContent | undefined;
    if (input.existingAssessment !== undefined) {
      validatedExistingAssessment = parseAssessment(input.existingAssessment);
      if (!validatedExistingAssessment) {
        return { kind: "error", message: "Current assessment data failed content validation." };
      }
    }

    const { proposal, error } = await requestMcpProposal({
      courseTitle: input.courseTitle.slice(0, 160),
      milestoneTitle: input.milestoneTitle.slice(0, 160),
      levelTitle: input.levelTitle.slice(0, 160),
      activityTitle: input.activityTitle.slice(0, 160),
      activityKind: input.activityKind,
      instruction,
      existingBlocks: validatedExistingBlocks,
      existingAssessment: validatedExistingAssessment,
    });

    if (error || !proposal) {
      return { kind: "error", message: error || "Could not generate an MCP proposal." };
    }

    return { kind: "success", proposal };
  } catch {
    return { kind: "error", message: "Could not contact the MCP connector right now." };
  }
}
