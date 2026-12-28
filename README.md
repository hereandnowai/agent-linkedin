# Autonomous AI LinkedIn Publisher

An MIT-licensed, local-first autonomous AI research-to-publication pipeline with
a TypeScript service and Angular dashboard.

This repository contains a JavaScript implementation of an autonomous research-to-publication pipeline built with LangChain, LangGraph, Deep Agents, Ollama, Playwright, and an Angular 21 dashboard.

The backend researches the latest AI developments, drafts a long-form LinkedIn article with `gemma4:31b` via Ollama, generates a hero image against a local open-source image API, and can publish or schedule the article on LinkedIn without further user input.

## What is in the workspace

```text
agent-linkedin/
├── apps/
│   ├── agent-service/   # Node + TypeScript backend
│   └── web/             # Angular 21 dashboard
├── agent.py             # Legacy Python prototype
├── main.py              # Legacy Python prototype
├── linkedin_publisher.py
├── langchain_tools.py
└── package.json         # Top-level helper scripts
```

The Python files are left in place as the original prototype. The new implementation lives under `apps/`.

## Architecture

1. `apps/agent-service` exposes an HTTP API for runs, schedules, and health checks.
2. LangGraph orchestrates the pipeline stages: research, drafting, image generation, and publication.
3. Deep Agents handles the research step with planning, subagents, and tool-driven source expansion.
4. LangChain + Ollama runs Gemma locally for research synthesis and structured article drafting.
5. Playwright automates LinkedIn article publication with reusable session state.
6. `apps/web` provides the Angular 21 control panel for immediate runs and scheduled autonomous jobs.

## Requirements

1. Node.js 22 LTS or later is recommended. The current machine used Node 25; it works here, but it is not an LTS release.
2. Ollama must be running locally, with `gemma4:31b` pulled.
3. A local image generation server exposing an Automatic1111 or Forge-compatible `POST /sdapi/v1/txt2img` endpoint must be available.
4. LinkedIn credentials must be supplied through `apps/agent-service/.env`.
5. Chromium must be installed for Playwright.

## Setup

```bash
ollama pull gemma4:31b
cp apps/agent-service/.env.example apps/agent-service/.env
npm run setup:browsers
```

Update `apps/agent-service/.env` with:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=gemma4:31b

IMAGE_API_BASE_URL=http://127.0.0.1:7860
IMAGE_MODEL_NAME=

LINKEDIN_EMAIL=you@example.com
LINKEDIN_PASSWORD=your_password
LINKEDIN_HEADLESS=false
```

Use `LINKEDIN_HEADLESS=false` the first time if LinkedIn requires a visible browser for checkpoint completion. Once a session file has been created under `apps/agent-service/data/session`, you can switch back to headless mode.

## Running the system

Start the backend:

```bash
npm run dev:agent
```

Start the Angular dashboard in a second terminal:

```bash
npm run dev:web
```

Then open `http://localhost:4200`.

## Build commands

```bash
npm run check:agent
npm run build:agent
npm run build:web
npm run build
```

## How the autonomous flow works

1. Create a run or schedule from the Angular dashboard.
2. At execution time, the backend pulls current AI developments from curated feeds and source pages.
3. Deep Agents decomposes the research task and synthesizes a source-backed briefing.
4. Gemma drafts a LinkedIn article package as structured output.
5. The backend requests a hero image from the configured open-source image server.
6. If publishing is enabled, Playwright signs into LinkedIn and publishes the article automatically.

## API summary

The backend exposes these routes on `http://localhost:4000`:

```text
GET  /api/config
GET  /api/health
GET  /api/runs
GET  /api/runs/:id
POST /api/runs
GET  /api/schedules
POST /api/schedules
POST /api/schedules/:id/run-now
```

## Operational notes

1. LinkedIn automation is sensitive to UI changes and may require selector updates over time.
2. LinkedIn’s terms may restrict automation. Use the publisher carefully and at human-like cadence.
3. The image generator integration is intentionally local-first and expects an A1111-style API rather than a hosted proprietary image service.
4. The research layer currently uses curated AI feeds plus page extraction, which avoids adding a paid search dependency. If you want broader search, add another research tool to the backend and wire it into the Deep Agent.

## License

This project is licensed under the [MIT License](LICENSE).
