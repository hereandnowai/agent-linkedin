import path from "node:path";
import { writeFile } from "node:fs/promises";

import { ChatOllama } from "@langchain/ollama";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { createDeepAgent, type SubAgent } from "deepagents";
import { load } from "cheerio";
import { tool } from "langchain";
import { nanoid } from "nanoid";
import Parser from "rss-parser";
import { z } from "zod";

import { assertLinkedInPublishingIsConfigured, config, hasLinkedInSession } from "./config.js";
import { LinkedInPublisher } from "./linkedin.js";
import {
  linkedInArticleSchema,
  pipelineRequestSchema,
  type HealthSnapshot,
  type LinkedInArticleDraft,
  type PipelineRequest,
  type PipelineRunRecord,
  type PublishResult,
  type ResearchFinding,
} from "./models.js";
import { PersistenceService } from "./persistence.js";

const researchQuerySchema = z.object({
  query: z.string().min(3),
  maxResults: z.number().int().min(1).max(12).default(6),
});

const sourceContentSchema = z.object({
  url: z.string().url(),
});

const PipelineState = Annotation.Root({
  run: Annotation<PipelineRunRecord>(),
  researchReport: Annotation<string>(),
  findings: Annotation<ResearchFinding[]>(),
  articleDraft: Annotation<LinkedInArticleDraft | null>(),
  imagePath: Annotation<string | null>(),
  publishResult: Annotation<PublishResult | null>(),
});

type PipelineStateValue = typeof PipelineState.State;

const articleLengthGuide: Record<PipelineRequest["articleLength"], string> = {
  brief: "600-800 words with tight synthesis and 3 short sections",
  standard: "900-1200 words with a strong narrative arc and 4-5 sections",
  deep: "1200-1500 words with nuanced analysis, practical implications, and explicit references",
};

export class AutonomousPipelineService {
  private readonly parser = new Parser();

  constructor(
    private readonly persistence: PersistenceService,
    private readonly publisher: LinkedInPublisher,
  ) {}

  async start(requestInput: unknown, scheduleId?: string): Promise<PipelineRunRecord> {
    const request = pipelineRequestSchema.parse(requestInput);
    return this.startWithTracking(request, scheduleId);
  }

  async startWithTracking(
    requestInput: unknown,
    scheduleId?: string,
    onSettled?: (run: PipelineRunRecord) => Promise<void> | void,
  ): Promise<PipelineRunRecord> {
    const request = pipelineRequestSchema.parse(requestInput);
    const run = await this.createRunRecord(request, scheduleId);
    void this.execute(run)
      .then(async (finalRun) => {
        await onSettled?.(finalRun);
      })
      .catch(async () => {
        const latestRun = (await this.persistence.getRun(run.id)) ?? run;
        await onSettled?.(latestRun);
      });
    return run;
  }

  private async createRunRecord(
    request: PipelineRequest,
    scheduleId?: string,
  ): Promise<PipelineRunRecord> {
    const now = new Date().toISOString();
    const run: PipelineRunRecord = {
      id: nanoid(12),
      createdAt: now,
      updatedAt: now,
      status: "queued",
      request,
      scheduleId,
      warnings: [],
    };
    await this.persistence.saveRun(run);
    return run;
  }

  async getHealth(pendingJobs: number): Promise<HealthSnapshot> {
    const [ollama, imageGeneration, sessionFilePresent] = await Promise.all([
      this.inspectOllama(),
      this.inspectImageGenerator(),
      hasLinkedInSession(),
    ]);

    return {
      ollama,
      imageGeneration,
      linkedin: {
        configured: Boolean(config.linkedinEmail && config.linkedinPassword),
        sessionFilePresent,
        headless: config.linkedinHeadless,
      },
      scheduler: {
        pendingJobs,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  private async execute(initialRun: PipelineRunRecord): Promise<PipelineRunRecord> {
    const graph = new StateGraph(PipelineState)
      .addNode("research", (state) => this.researchNode(state))
      .addNode("draft", (state) => this.draftNode(state))
      .addNode("image", (state) => this.imageNode(state))
      .addNode("publish", (state) => this.publishNode(state))
      .addEdge(START, "research")
      .addEdge("research", "draft")
      .addEdge("draft", "image")
      .addEdge("image", "publish")
      .addEdge("publish", END)
      .compile();

    try {
      const result = await graph.invoke({
        run: initialRun,
        researchReport: "",
        findings: [],
        articleDraft: null,
        imagePath: null,
        publishResult: null,
      });
      return result.run;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const failedRun = this.patchRun(initialRun, { status: "failed", error: message });
      await this.persistence.saveRun(failedRun);
      throw error;
    }
  }

  private async researchNode(state: PipelineStateValue): Promise<Partial<PipelineStateValue>> {
    let run = this.patchRun(state.run, { status: "researching", error: undefined });
    await this.persistence.saveRun(run);

    const findings = await this.searchLatestAiSources(state.run.request.subjectFocus, 8);
    const researchAgent = this.buildResearchAgent();
    const dateLabel = new Date().toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" });
    const userPrompt = `Today is ${dateLabel}. Conduct deep research on the latest developments in artificial intelligence around the theme "${state.run.request.subjectFocus}".

Your output must:
- prioritize developments from the last ${state.run.request.researchWindowHours} hours where possible
- balance product launches, research breakthroughs, open-source releases, and commercial signal
- call out why each development matters for LinkedIn readers
- include explicit source URLs in the references section
- finish with 3 strategic angles worth turning into a LinkedIn article

Seed sources you should expand on:
${formatFindings(findings)}
`;
    const result = (await researchAgent.invoke({
      messages: [{ role: "user", content: userPrompt }],
    })) as { messages?: Array<{ content?: unknown }> };

    const researchReport = extractLastMessageText(result.messages);
    const artifactDir = await this.persistence.getRunArtifactsDirectory(run.id);
    const researchReportPath = path.join(artifactDir, "research-report.md");
    await writeFile(researchReportPath, `${researchReport.trim()}\n`, "utf8");

    run = this.patchRun(run, { researchReportPath });
    await this.persistence.saveRun(run);

    return {
      run,
      findings,
      researchReport,
    };
  }

  private async draftNode(state: PipelineStateValue): Promise<Partial<PipelineStateValue>> {
    let run = this.patchRun(state.run, { status: "drafting" });
    await this.persistence.saveRun(run);

    const drafter = this.buildBaseModel(0.25).withStructuredOutput(linkedInArticleSchema, {
      name: "LinkedInArticleDraft",
      method: "jsonMode",
    });

    const draft = await drafter.invoke(`You are an elite LinkedIn article editor.

Create a polished LinkedIn article package for the topic "${run.request.subjectFocus}".

Audience: ${run.request.audience}
Voice: ${run.request.voice}
Target length: ${articleLengthGuide[run.request.articleLength]}
Image style: ${run.request.imageStyle}

Research dossier:
${state.researchReport}

Known source list:
${formatFindings(state.findings)}

Return valid JSON matching the requested schema. The articleMarkdown must be publication-ready and should cite the strongest developments naturally in the prose. The teaserPost should be a sharp LinkedIn post that can accompany the article. The heroImagePrompt should describe a single strong, open-source-model-friendly image concept.`);

    const artifactDir = await this.persistence.getRunArtifactsDirectory(run.id);
    const articleDraftPath = path.join(artifactDir, "article-draft.json");
    const articleMarkdownPath = path.join(artifactDir, "article.md");

    await writeFile(articleDraftPath, `${JSON.stringify(draft, null, 2)}\n`, "utf8");
    await writeFile(articleMarkdownPath, `${draft.articleMarkdown.trim()}\n`, "utf8");

    run = this.patchRun(run, {
      articleDraftPath,
      articleMarkdownPath,
    });
    await this.persistence.saveRun(run);

    return {
      run,
      articleDraft: draft,
    };
  }

  private async imageNode(state: PipelineStateValue): Promise<Partial<PipelineStateValue>> {
    if (!state.run.request.includeImage || !state.articleDraft) {
      return { run: state.run, imagePath: null };
    }

    let run = this.patchRun(state.run, { status: "generating-image" });
    await this.persistence.saveRun(run);

    const artifactDir = await this.persistence.getRunArtifactsDirectory(run.id);
    const imagePath = path.join(artifactDir, "hero-image.png");
    await this.generateImage(state.articleDraft.heroImagePrompt, imagePath);

    run = this.patchRun(run, { imagePath });
    await this.persistence.saveRun(run);

    return {
      run,
      imagePath,
    };
  }

  private async publishNode(state: PipelineStateValue): Promise<Partial<PipelineStateValue>> {
    if (!state.run.request.publishOnLinkedIn) {
      const publishResult: PublishResult = {
        message: "Draft completed without publishing because publishOnLinkedIn is disabled.",
      };
      const run = this.patchRun(state.run, { status: "completed", publishResult });
      await this.persistence.saveRun(run);
      return { run, publishResult };
    }

    if (!state.articleDraft) {
      throw new Error("No article draft is available to publish.");
    }

    assertLinkedInPublishingIsConfigured();
    let run = this.patchRun(state.run, { status: "publishing" });
    await this.persistence.saveRun(run);

    const publishResult = await this.publisher.publishArticle({
      title: state.articleDraft.title,
      articleMarkdown: state.articleDraft.articleMarkdown,
      heroImagePath: state.imagePath ?? undefined,
    });

    const warnings = [...run.warnings, ...(publishResult.warnings ?? [])];
    run = this.patchRun(run, {
      status: "completed",
      publishResult,
      warnings,
    });
    await this.persistence.saveRun(run);

    return {
      run,
      publishResult,
    };
  }

  private buildResearchAgent() {
    const searchRecentAiSources = tool(
      async ({ query, maxResults }: { query: string; maxResults: number }) => {
        const findings = await this.searchLatestAiSources(query, maxResults);
        return JSON.stringify(findings, null, 2);
      },
      {
        name: "search_recent_ai_sources",
        description: "Find the latest AI news, model releases, research, and industry signals from curated AI feeds.",
        schema: researchQuerySchema,
      },
    );

    const fetchSourceContent = tool(
      async ({ url }: { url: string }) => this.fetchSourceContent(url),
      {
        name: "fetch_source_content",
        description: "Fetch the readable text from a source URL so the agent can cross-check details and pull evidence.",
        schema: sourceContentSchema,
      },
    );

    const subagents: SubAgent[] = [
      {
        name: "source-scout",
        description: "Use this to rapidly find fresh AI developments, launches, and research outputs.",
        systemPrompt:
          "You are a source scout. Prioritize freshness, relevance, and breadth across open-source models, major labs, startups, and research outlets.",
        tools: [searchRecentAiSources, fetchSourceContent],
      },
      {
        name: "angle-critic",
        description: "Use this to stress-test story angles and identify what matters most to a professional LinkedIn audience.",
        systemPrompt:
          "You are an editorial critic. Identify novelty, commercial significance, and practical implications. Reject vague claims.",
        tools: [searchRecentAiSources, fetchSourceContent],
      },
    ];

    return createDeepAgent({
      model: this.buildBaseModel(0.1),
      tools: [searchRecentAiSources, fetchSourceContent],
      subagents,
      systemPrompt: `You are an autonomous AI research lead preparing source-backed briefings for long-form LinkedIn publishing.

Always behave like a deep research agent:
- break the task down before answering
- use tools repeatedly instead of relying on intuition
- verify claims against source content when facts matter
- favor developments from the last few days and call out when a source is older
- write in clear business-and-technical language

Your final answer must include these sections in markdown:
1. Executive summary
2. Most important developments
3. Why this matters now
4. Three differentiated article angles
5. References with explicit URLs`,
    });
  }

  private buildBaseModel(temperature: number): ChatOllama {
    return new ChatOllama({
      model: config.ollamaModel,
      baseUrl: config.ollamaBaseUrl,
      temperature,
    });
  }

  private async searchLatestAiSources(query: string, maxResults: number): Promise<ResearchFinding[]> {
    const feedResults = await Promise.all(
      config.researchFeeds.map(async (feedUrl) => {
        try {
          const feed = await this.parser.parseURL(feedUrl);
          return (feed.items ?? []).map((item) => {
            const summary = [item.contentSnippet, item.content, item.summary]
              .find((value) => typeof value === "string" && value.trim().length > 0)
              ?.replace(/\s+/g, " ")
              .trim() ?? "No summary available.";

            return {
              title: item.title?.trim() ?? "Untitled source",
              url: item.link?.trim() ?? feed.link ?? feedUrl,
              source: feed.title?.trim() ?? new URL(feedUrl).hostname,
              publishedAt: item.isoDate ?? item.pubDate ?? undefined,
              summary,
            } satisfies ResearchFinding;
          });
        } catch {
          return [];
        }
      }),
    );

    const normalizedQuery = query.toLowerCase();
    const ranked = feedResults
      .flat()
      .filter((item) => Boolean(item.url) && Boolean(item.title))
      .map((item) => ({
        item,
        score: scoreFinding(item, normalizedQuery),
      }))
      .sort((left, right) => {
        if (right.score !== left.score) {
          return right.score - left.score;
        }
        return (right.item.publishedAt ?? "").localeCompare(left.item.publishedAt ?? "");
      })
      .slice(0, maxResults)
      .map(({ item }) => item);

    return ranked;
  }

  private async fetchSourceContent(url: string): Promise<string> {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; autonomous-ai-linkedin-agent/0.1)",
      },
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch ${url} with status ${response.status}.`);
    }

    const html = await response.text();
    const $ = load(html);
    $("script, style, noscript, svg, nav, footer").remove();
    const text = $("main").text() || $("article").text() || $("body").text();

    return text.replace(/\s+/g, " ").trim().slice(0, 8000);
  }

  private async generateImage(prompt: string, outputPath: string): Promise<void> {
    const response = await fetch(`${config.imageApiBaseUrl}/sdapi/v1/txt2img`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({
        prompt,
        negative_prompt: config.imageNegativePrompt,
        steps: config.imageSteps,
        cfg_scale: config.imageCfgScale,
        width: config.imageWidth,
        height: config.imageHeight,
        sampler_name: "DPM++ 2M Karras",
        ...(config.imageModelName
          ? {
              override_settings: {
                sd_model_checkpoint: config.imageModelName,
              },
            }
          : {}),
      }),
    });

    if (!response.ok) {
      throw new Error(`Image generation failed with status ${response.status}.`);
    }

    const payload = (await response.json()) as { images?: string[] };
    const firstImage = payload.images?.[0];
    if (!firstImage) {
      throw new Error("Image generation response did not include image data.");
    }

    const buffer = Buffer.from(firstImage, "base64");
    await writeFile(outputPath, buffer);
  }

  private async inspectOllama(): Promise<HealthSnapshot["ollama"]> {
    try {
      const response = await fetch(`${config.ollamaBaseUrl}/api/tags`, {
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        return {
          reachable: false,
          modelAvailable: false,
          model: config.ollamaModel,
          detail: `Ollama returned ${response.status}.`,
        };
      }
      const payload = (await response.json()) as { models?: Array<{ name?: string }> };
      const available = payload.models?.some((model) => model.name === config.ollamaModel) ?? false;
      return {
        reachable: true,
        modelAvailable: available,
        model: config.ollamaModel,
        detail: available ? undefined : `Model ${config.ollamaModel} is not currently pulled in Ollama.`,
      };
    } catch (error) {
      return {
        reachable: false,
        modelAvailable: false,
        model: config.ollamaModel,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private async inspectImageGenerator(): Promise<HealthSnapshot["imageGeneration"]> {
    try {
      const response = await fetch(`${config.imageApiBaseUrl}/sdapi/v1/options`, {
        signal: AbortSignal.timeout(8000),
      });
      return {
        reachable: response.ok,
        baseUrl: config.imageApiBaseUrl,
        modelName: config.imageModelName || undefined,
        detail: response.ok ? undefined : `Image generator returned ${response.status}.`,
      };
    } catch (error) {
      return {
        reachable: false,
        baseUrl: config.imageApiBaseUrl,
        modelName: config.imageModelName || undefined,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private patchRun(
    run: PipelineRunRecord,
    patch: Partial<PipelineRunRecord>,
  ): PipelineRunRecord {
    return {
      ...run,
      ...patch,
      updatedAt: new Date().toISOString(),
      warnings: patch.warnings ?? run.warnings,
    };
  }
}

function scoreFinding(finding: ResearchFinding, normalizedQuery: string): number {
  const haystack = `${finding.title} ${finding.summary} ${finding.source}`.toLowerCase();
  const queryTerms = normalizedQuery.split(/\s+/).filter((term) => term.length > 2);
  const queryScore = queryTerms.reduce((score, term) => (haystack.includes(term) ? score + 3 : score), 0);
  const freshnessBonus = finding.publishedAt
    ? Math.max(0, 48 - Math.floor((Date.now() - new Date(finding.publishedAt).getTime()) / 3_600_000))
    : 0;
  const aiBonus = /(model|agent|research|open-source|release|paper|inference|benchmark)/.test(haystack)
    ? 4
    : 0;
  return queryScore + freshnessBonus + aiBonus;
}

function formatFindings(findings: ResearchFinding[]): string {
  if (findings.length === 0) {
    return "- No seed sources were fetched. Use your tools to find current AI developments.";
  }

  return findings
    .map(
      (finding) =>
        `- ${finding.title} (${finding.source}${finding.publishedAt ? `, ${finding.publishedAt}` : ""})\n  ${finding.url}\n  ${finding.summary}`,
    )
    .join("\n");
}

function extractLastMessageText(messages: Array<{ content?: unknown }> | undefined): string {
  if (!messages || messages.length === 0) {
    return "No research output was returned by the deep research agent.";
  }

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const candidate = coerceContentToText(messages[index]?.content);
    if (candidate.trim()) {
      return candidate.trim();
    }
  }

  return "No research output was returned by the deep research agent.";
}

function coerceContentToText(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === "string") {
          return item;
        }
        if (item && typeof item === "object" && "text" in item && typeof item.text === "string") {
          return item.text;
        }
        return "";
      })
      .join("\n");
  }
  return "";
}