import express from "express";
import cors from "cors";
import { nanoid } from "nanoid";

import { AutonomousPipelineService } from "./ai-pipeline.js";
import { config, publicRuntimeConfig } from "./config.js";
import { LinkedInPublisher } from "./linkedin.js";
import { pipelineRequestSchema, type ScheduleRecord } from "./models.js";
import { PersistenceService } from "./persistence.js";
import { AutonomousScheduler } from "./scheduler.js";

const persistence = new PersistenceService();
await persistence.init();

const publisher = new LinkedInPublisher();
const pipeline = new AutonomousPipelineService(persistence, publisher);
const scheduler = new AutonomousScheduler(persistence, pipeline);
await scheduler.init();

const app = express();

app.use(
  cors({
    origin: config.frontendOrigin,
  }),
);
app.use(express.json({ limit: "2mb" }));

app.get("/api/config", (_request, response) => {
  response.json(publicRuntimeConfig());
});

app.get("/api/health", async (_request, response, next) => {
  try {
    response.json(await pipeline.getHealth(scheduler.getPendingCount()));
  } catch (error) {
    next(error);
  }
});

app.get("/api/runs", async (_request, response, next) => {
  try {
    response.json(await persistence.listRuns());
  } catch (error) {
    next(error);
  }
});

app.get("/api/runs/:id", async (request, response, next) => {
  try {
    const run = await persistence.getRun(request.params.id);
    if (!run) {
      response.status(404).json({ message: "Run not found." });
      return;
    }
    response.json(run);
  } catch (error) {
    next(error);
  }
});

app.post("/api/runs", async (request, response, next) => {
  try {
    const parsed = pipelineRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ message: parsed.error.message });
      return;
    }

    const run = await pipeline.start({
      ...parsed.data,
      scheduledFor: undefined,
    });
    response.status(202).json(run);
  } catch (error) {
    next(error);
  }
});

app.get("/api/schedules", async (_request, response, next) => {
  try {
    response.json(await scheduler.list());
  } catch (error) {
    next(error);
  }
});

app.post("/api/schedules", async (request, response, next) => {
  try {
    const parsed = pipelineRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      response.status(400).json({ message: parsed.error.message });
      return;
    }
    if (!parsed.data.scheduledFor) {
      response.status(400).json({ message: "scheduledFor is required when creating a scheduled autonomous run." });
      return;
    }

    const scheduledAt = new Date(parsed.data.scheduledFor);
    if (Number.isNaN(scheduledAt.getTime())) {
      response.status(400).json({ message: "scheduledFor must be a valid ISO datetime." });
      return;
    }

    const scheduleRecord: ScheduleRecord = {
      id: nanoid(12),
      createdAt: new Date().toISOString(),
      scheduledFor: scheduledAt.toISOString(),
      status: "scheduled",
      request: parsed.data,
    };
    response.status(201).json(await scheduler.create(scheduleRecord));
  } catch (error) {
    next(error);
  }
});

app.post("/api/schedules/:id/run-now", async (request, response, next) => {
  try {
    const run = await scheduler.triggerNow(request.params.id);
    response.status(202).json(run);
  } catch (error) {
    next(error);
  }
});

app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : "Unexpected server error.";
  response.status(500).json({ message });
});

app.listen(config.port, () => {
  console.log(`Agent service listening on http://localhost:${config.port}`);
});