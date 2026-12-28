import { z } from "zod";

export const pipelineRequestSchema = z.object({
  subjectFocus: z.string().min(3),
  audience: z.string().default("AI leaders, builders, founders, and technically curious professionals"),
  voice: z.string().default("confident, evidence-led, practical, and accessible"),
  articleLength: z.enum(["brief", "standard", "deep"]).default("standard"),
  researchWindowHours: z.number().int().min(12).max(24 * 30).default(72),
  includeImage: z.boolean().default(true),
  publishOnLinkedIn: z.boolean().default(false),
  imageStyle: z.string().default("editorial illustration with cinematic lighting and modern AI motifs"),
  scheduledFor: z.string().optional(),
});

export type PipelineRequest = z.infer<typeof pipelineRequestSchema>;

export interface ResearchFinding {
  title: string;
  url: string;
  source: string;
  publishedAt?: string;
  summary: string;
}

export const linkedInArticleSchema = z.object({
  title: z.string().min(20).max(120),
  strapline: z.string().min(20).max(220),
  articleMarkdown: z.string().min(500),
  teaserPost: z.string().min(120).max(1800),
  heroImagePrompt: z.string().min(30).max(1000),
  hashtags: z.array(z.string().min(2)).min(3).max(8),
  sourceReferences: z
    .array(
      z.object({
        title: z.string().min(3),
        url: z.string().url(),
      }),
    )
    .min(3)
    .max(10),
});

export type LinkedInArticleDraft = z.infer<typeof linkedInArticleSchema>;

export interface PublishResult {
  message: string;
  articleUrl?: string;
  warnings?: string[];
}

export type RunStatus =
  | "queued"
  | "researching"
  | "drafting"
  | "generating-image"
  | "publishing"
  | "completed"
  | "failed";

export interface PipelineRunRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: RunStatus;
  request: PipelineRequest;
  scheduleId?: string;
  researchReportPath?: string;
  articleDraftPath?: string;
  articleMarkdownPath?: string;
  imagePath?: string;
  publishResult?: PublishResult;
  error?: string;
  warnings: string[];
}

export type ScheduleStatus = "scheduled" | "running" | "completed" | "failed";

export interface ScheduleRecord {
  id: string;
  createdAt: string;
  scheduledFor: string;
  status: ScheduleStatus;
  request: PipelineRequest;
  lastRunId?: string;
  error?: string;
}

export interface HealthSnapshot {
  ollama: {
    reachable: boolean;
    modelAvailable: boolean;
    model: string;
    detail?: string;
  };
  imageGeneration: {
    reachable: boolean;
    baseUrl: string;
    modelName?: string;
    detail?: string;
  };
  linkedin: {
    configured: boolean;
    sessionFilePresent: boolean;
    headless: boolean;
  };
  scheduler: {
    pendingJobs: number;
  };
  generatedAt: string;
}