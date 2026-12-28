Here's your complete battle plan for finishing the agent with Claude Code:

---

## 📦 Step 1 — Install Claude Code & Set Up

```bash
npm install -g @anthropic-ai/claude-code
cd linkedin-ai-agent
claude
```

Once inside the Claude Code session, it will read your project files automatically. You're now ready to give it prompts.

---

## 🗺️ The Full Completion Plan

Your agent is ~70% done. Here's what remains and  **the exact prompts to use** :

---

### ✅ Phase 1 — Environment Verification

*Make sure everything installs and connects correctly.*

**Prompt 1:**

```
Set up this project for local development. 
1. Create a setup.sh script that: creates a venv, installs requirements.txt, runs `playwright install chromium`, and copies .env.example to .env if .env doesn't exist.
2. Then add an `health_check.py` script that verifies: Ollama is reachable at OLLAMA_BASE_URL, the model from OLLAMA_MODEL exists, and LinkedIn credentials are set in .env. Print a clear pass/fail for each check.
```

---

### ✅ Phase 2 — Fix LinkedIn Selectors (Most Critical)

*LinkedIn's DOM changes often — the selectors need to be battle-hardened.*

**Prompt 2:**

```
In tools/linkedin_publisher.py, the CSS selectors for the post composer may break as LinkedIn updates their UI. 
Refactor the publish_post() and _upload_image() methods to:
1. Use multiple fallback selectors in a try/except chain for every element (start post button, editor, photo button, post submit button).
2. Add a take_screenshot(name) helper method that saves a screenshot to ./debug_screenshots/ on any selector failure.
3. Add a slow_type() helper that types text character by character with random delays between 10-40ms to mimic human typing.
4. Add retry logic (3 attempts) around the full publish flow.
```

---

### ✅ Phase 3 — Session Persistence (Skip Login Every Time)

*Avoid logging in on every run — saves time and reduces ban risk.*

**Prompt 3:**

```
In tools/linkedin_publisher.py, add browser session persistence:
1. Save the browser storage state to a file `session/linkedin_session.json` after a successful login.
2. On startup, check if this file exists and load it — skip the login flow entirely if the session is still valid (check by navigating to /feed/ and verifying no redirect to /login).
3. If the session is expired, fall back to full login and save a new session file.
4. Add a `logout()` method that deletes the session file.
```

---

### ✅ Phase 4 — Content Quality Upgrade

**Prompt 4:**

```
In tools/langchain_tools.py, upgrade the ContentWriterTool:
1. Add a new input field `post_style` with options: "storytelling", "listicle", "hot-take", "how-to", "behind-the-scenes". Each style should inject a different writing structure into the system prompt.
2. Add a `ContentRefineTool` that takes a draft post and a critique instruction (e.g. "make the hook stronger", "add more vulnerability") and rewrites it using the LLM.
3. Both tools should stream output token-by-token to the terminal using Ollama's streaming API so the user can watch the content being written in real time.
```

---

### ✅ Phase 5 — Post Scheduler

**Prompt 5:**

```
Create a new file `scheduler.py` that:
1. Accepts a list of scheduled posts from a JSON file `schedule.json` (format: [{topic, tone, image_path, post_at: "2025-06-01 09:00"}]).
2. Uses APScheduler (add it to requirements.txt) to run each post at its scheduled datetime using the existing LinkedInAgent.
3. Adds CLI commands to main.py: `schedule add`, `schedule list`, `schedule run` (starts the scheduler daemon).
4. Prints a Rich table showing all pending scheduled posts when `schedule list` is called.
```

---

### ✅ Phase 6 — End-to-End Test (No Real Posting)

**Prompt 6:**

```
Create a `tests/` folder with:
1. `test_content_writer.py` — uses unittest.mock to mock the Ollama LLM call and verifies ContentWriterTool returns non-empty text containing hashtags when include_hashtags=True.
2. `test_publisher_dry_run.py` — adds a `dry_run=True` flag to LinkedInPublisher that skips the actual Post button click and instead saves the final post content + image path to `dry_run_output.json`. Test this flow end-to-end with a real browser but no actual posting.
3. A `Makefile` with targets: `make test`, `make dry-run`, `make run`.
```

---

### ✅ Phase 7 — Polish & Hardening

**Prompt 7 (final):**

```
Do a full project hardening pass:
1. Add structured logging to a file `logs/agent.log` using Python's logging module (INFO level to file, WARNING+ to terminal). Log every tool call, LLM prompt, and LinkedIn action with timestamps.
2. In agent.py, add a `--no-publish` flag to the CLI that runs the content generation step only and prints the result without opening a browser.
3. Create a `config.py` that centralizes all env variable reads with clear error messages if required vars are missing.
4. Add a top-level try/except in main.py that catches all exceptions, logs them, and prints a user-friendly error with a suggestion to run `health_check.py`.
```

---

## 🧠 Pro Tips for Claude Code Sessions

**Give context at the start of each session:**

```
We're building a LinkedIn AI agent. Key files: agent.py (LangChain ReAct), 
tools/langchain_tools.py (ContentWriterTool, LinkedInPostTool), 
tools/linkedin_publisher.py (Playwright automation). 
Local LLM: gemma4:31b via Ollama. Read all files before making changes.
```

**When something breaks, use this prompt:**

```
The LinkedIn post composer selector is failing. Here is the error: [paste error]
Here is a screenshot of the current LinkedIn UI: [attach screenshot from debug_screenshots/]
Update the selectors in linkedin_publisher.py to match the current UI.
```

**To iterate on content quality:**

```
Run the content_writer tool with topic "X" and show me the output. 
Then critique it and rewrite it to be 30% more punchy in the opening hook.
```

---

## 📋 Recommended Execution Order

```
Day 1:  Prompts 1 → 2 → 3   (get it working reliably)
Day 2:  Prompts 4 → 5        (make content great + schedule posts)
Day 3:  Prompts 6 → 7        (test + harden for production)
```

The **Phase 2 (selector hardening)** is the most important — LinkedIn's frontend changes frequently and that's where most automation breaks. Start there after setup.
