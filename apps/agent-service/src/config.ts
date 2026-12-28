import path from "node:path";
import { access } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { config as loadEnv } from "dotenv";

loadEnv();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appRoot = path.resolve(__dirname, "..");

function getString(name: string, fallback?: string): string {
  const value = process.env[name]?.trim();
  if (value) {
    return value;
  }
  if (fallback !== undefined) {
    return fallback;
  }
  throw new Error(`Missing required environment variable ${name}.`);
}

function getNumber(name: string, fallback: number): number {
  const value = process.env[name];
  if (!value) {
    return fallback;
  }
  const parsed = Number(value);
  if (Number.isNaN(parsed)) {
    throw new Error(`Environment variable ${name} must be a number.`);
  }
  return parsed;
}

function getBoolean(name: string, fallback: boolean): boolean {
  const value = process.env[name];
  if (!value) {
    return fallback;
  }
  return ["1", "true", "yes", "on"].includes(value.toLowerCase());
}

function splitCsv(value: string): string[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export const config = {
  appRoot,
  port: getNumber("PORT", 4000),
  frontendOrigin: getString("FRONTEND_ORIGIN", "http://localhost:4200"),
  ollamaBaseUrl: getString("OLLAMA_BASE_URL", "http://127.0.0.1:11434"),
  ollamaModel: getString("OLLAMA_MODEL", "gemma4:31b"),
  ollamaTemperature: getNumber("OLLAMA_TEMPERATURE", 0.2),
  imageApiBaseUrl: getString("IMAGE_API_BASE_URL", "http://127.0.0.1:7860"),
  imageModelName: process.env.IMAGE_MODEL_NAME?.trim() || "",
  imageWidth: getNumber("IMAGE_WIDTH", 1344),
  imageHeight: getNumber("IMAGE_HEIGHT", 768),
  imageSteps: getNumber("IMAGE_STEPS", 28),
  imageCfgScale: getNumber("IMAGE_CFG_SCALE", 7),
  imageNegativePrompt: getString(
    "IMAGE_NEGATIVE_PROMPT",
    "blurry, distorted, malformed hands, watermark, text artifacts, low contrast",
  ),
  linkedinEmail: process.env.LINKEDIN_EMAIL?.trim() || "",
  linkedinPassword: process.env.LINKEDIN_PASSWORD?.trim() || "",
  linkedinHeadless: getBoolean("LINKEDIN_HEADLESS", true),
  researchFeeds: splitCsv(
    getString(
      "RESEARCH_FEEDS",
      "https://www.marktechpost.com/feed/,https://venturebeat.com/category/ai/feed/,https://techcrunch.com/category/artificial-intelligence/feed/,https://www.artificialintelligence-news.com/feed/,https://huggingface.co/blog/feed.xml,https://blog.google/technology/ai/rss/",
    ),
  ),
  dataDir: path.resolve(process.env.DATA_DIR?.trim() || path.join(appRoot, "data")),
  sessionFile: path.resolve(
    process.env.LINKEDIN_SESSION_FILE?.trim() || path.join(appRoot, "data", "session", "linkedin.json"),
  ),
};

export const runtimePaths = {
  runsFile: path.join(config.dataDir, "runs.json"),
  schedulesFile: path.join(config.dataDir, "schedules.json"),
  artifactsDir: path.join(config.dataDir, "artifacts"),
  sessionDir: path.dirname(config.sessionFile),
};

export async function hasLinkedInSession(): Promise<boolean> {
  try {
    await access(config.sessionFile);
    return true;
  } catch {
    return false;
  }
}

export function assertLinkedInPublishingIsConfigured(): void {
  if (!config.linkedinEmail || !config.linkedinPassword) {
    throw new Error(
      "LINKEDIN_EMAIL and LINKEDIN_PASSWORD must be set before autonomous publishing can run.",
    );
  }
}

export function publicRuntimeConfig() {
  return {
    agentServicePort: config.port,
    ollamaBaseUrl: config.ollamaBaseUrl,
    ollamaModel: config.ollamaModel,
    imageApiBaseUrl: config.imageApiBaseUrl,
    imageModelName: config.imageModelName,
    linkedinHeadless: config.linkedinHeadless,
    researchFeeds: config.researchFeeds,
    frontendOrigin: config.frontendOrigin,
  };
}