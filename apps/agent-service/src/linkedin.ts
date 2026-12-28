import path from "node:path";
import { access, mkdir } from "node:fs/promises";

import { chromium, type Browser, type BrowserContext, type Locator, type Page } from "playwright";

import { assertLinkedInPublishingIsConfigured, config, runtimePaths } from "./config.js";
import type { PublishResult } from "./models.js";

const LINKEDIN_FEED_URL = "https://www.linkedin.com/feed/";
const LINKEDIN_LOGIN_URL = "https://www.linkedin.com/login";
const LINKEDIN_ARTICLE_URL = "https://www.linkedin.com/pulse/new/";

export interface PublishArticleInput {
  title: string;
  articleMarkdown: string;
  heroImagePath?: string;
}

export class LinkedInPublisher {
  async publishArticle(input: PublishArticleInput): Promise<PublishResult> {
    assertLinkedInPublishingIsConfigured();

    await mkdir(runtimePaths.sessionDir, { recursive: true });
    const browser = await chromium.launch({
      headless: config.linkedinHeadless,
      args: ["--disable-blink-features=AutomationControlled"],
    });

    try {
      const context = await this.createContext(browser);
      const page = await context.newPage();
      await this.ensureAuthenticated(page, context);
      const warnings: string[] = [];

      await page.goto(LINKEDIN_ARTICLE_URL, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);

      if (input.heroImagePath) {
        const uploaded = await this.tryUploadCoverImage(page, input.heroImagePath);
        if (!uploaded) {
          warnings.push("The article was published without the generated cover image because no upload control could be confirmed.");
        }
      }

      const titleEditor = await this.findFirstVisible(page, [
        "textarea[placeholder*='Title']",
        "h1[contenteditable='true']",
        "[data-placeholder*='Title']",
      ]);
      await this.replaceEditableContent(page, titleEditor, input.title);

      const bodyEditor = await this.findFirstVisible(page, [
        "div[role='textbox']",
        "article[contenteditable='true']",
        "[data-placeholder*='Tell your story']",
        ".ql-editor",
      ]);
      await this.replaceEditableContent(page, bodyEditor, toLinkedInArticleText(input.articleMarkdown));

      const publishButton = await this.findFirstVisible(page, [
        "button:has-text('Publish')",
        "button[aria-label='Publish']",
      ]);
      await publishButton.click();

      const confirmButton = await this.findOptionalVisible(page, [
        "button:has-text('Publish')",
        "button:has-text('Post')",
      ]);
      if (confirmButton) {
        await confirmButton.click();
      }

      await page.waitForTimeout(3000);
      await context.storageState({ path: config.sessionFile });

      return {
        message: warnings.length > 0 ? "Article published with warnings." : "Article published successfully.",
        articleUrl: page.url(),
        warnings,
      };
    } finally {
      await browser.close();
    }
  }

  private async createContext(browser: Browser): Promise<BrowserContext> {
    const hasSession = await this.sessionFileExists();
    return browser.newContext({
      viewport: { width: 1440, height: 1080 },
      storageState: hasSession ? config.sessionFile : undefined,
    });
  }

  private async ensureAuthenticated(page: Page, context: BrowserContext): Promise<void> {
    const alreadyAuthenticated = await this.hasValidSession(page);
    if (alreadyAuthenticated) {
      return;
    }

    await page.goto(LINKEDIN_LOGIN_URL, { waitUntil: "domcontentloaded" });
    await page.fill("#username", config.linkedinEmail);
    await page.fill("#password", config.linkedinPassword);
    await page.click("button[type='submit']");

    try {
      await page.waitForURL("**/feed/**", { timeout: 30000 });
    } catch {
      if (config.linkedinHeadless) {
        throw new Error(
          "LinkedIn authentication did not complete in headless mode. Run once with LINKEDIN_HEADLESS=false to complete any checkpoint and create a reusable session.",
        );
      }
      await page.waitForURL("**/feed/**", { timeout: 120000 });
    }

    await context.storageState({ path: config.sessionFile });
  }

  private async hasValidSession(page: Page): Promise<boolean> {
    await page.goto(LINKEDIN_FEED_URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    return !page.url().includes("/login");
  }

  private async tryUploadCoverImage(page: Page, heroImagePath: string): Promise<boolean> {
    const fileInput = await this.findOptionalVisible(page, ["input[type='file']"]);
    if (!fileInput) {
      return false;
    }
    await fileInput.setInputFiles(path.resolve(heroImagePath));
    await page.waitForTimeout(2000);
    return true;
  }

  private async replaceEditableContent(page: Page, locator: Locator, text: string): Promise<void> {
    await locator.click();
    await page.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A");
    await page.keyboard.press("Backspace");
    await page.keyboard.insertText(text);
  }

  private async findFirstVisible(page: Page, selectors: string[]): Promise<Locator> {
    const locator = await this.findOptionalVisible(page, selectors);
    if (!locator) {
      throw new Error(`Could not find a visible LinkedIn selector from: ${selectors.join(", ")}`);
    }
    return locator;
  }

  private async findOptionalVisible(page: Page, selectors: string[]): Promise<Locator | undefined> {
    for (const selector of selectors) {
      const locator = page.locator(selector).first();
      try {
        await locator.waitFor({ state: "visible", timeout: 5000 });
        return locator;
      } catch {
        continue;
      }
    }
    return undefined;
  }

  private async sessionFileExists(): Promise<boolean> {
    try {
      await access(config.sessionFile);
      return true;
    } catch {
      return false;
    }
  }
}

function toLinkedInArticleText(markdown: string): string {
  return markdown
    .replace(/^###\s+/gm, "")
    .replace(/^##\s+/gm, "")
    .replace(/^#\s+/gm, "")
    .replace(/^[-*]\s+/gm, "• ")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}