import path from "node:path";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";

import { runtimePaths } from "./config.js";
import type { PipelineRunRecord, ScheduleRecord } from "./models.js";

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export class PersistenceService {
  async init(): Promise<void> {
    await mkdir(runtimePaths.artifactsDir, { recursive: true });
    await mkdir(runtimePaths.sessionDir, { recursive: true });
    await this.ensureCollectionFile(runtimePaths.runsFile);
    await this.ensureCollectionFile(runtimePaths.schedulesFile);
  }

  async listRuns(): Promise<PipelineRunRecord[]> {
    return this.readCollection<PipelineRunRecord>(runtimePaths.runsFile);
  }

  async getRun(runId: string): Promise<PipelineRunRecord | undefined> {
    const runs = await this.listRuns();
    return runs.find((run) => run.id === runId);
  }

  async saveRun(run: PipelineRunRecord): Promise<PipelineRunRecord> {
    const runs = await this.listRuns();
    const index = runs.findIndex((entry) => entry.id === run.id);
    if (index >= 0) {
      runs[index] = run;
    } else {
      runs.unshift(run);
    }
    runs.sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    await this.writeCollection(runtimePaths.runsFile, runs);
    return run;
  }

  async listSchedules(): Promise<ScheduleRecord[]> {
    return this.readCollection<ScheduleRecord>(runtimePaths.schedulesFile);
  }

  async getSchedule(scheduleId: string): Promise<ScheduleRecord | undefined> {
    const schedules = await this.listSchedules();
    return schedules.find((schedule) => schedule.id === scheduleId);
  }

  async saveSchedule(schedule: ScheduleRecord): Promise<ScheduleRecord> {
    const schedules = await this.listSchedules();
    const index = schedules.findIndex((entry) => entry.id === schedule.id);
    if (index >= 0) {
      schedules[index] = schedule;
    } else {
      schedules.unshift(schedule);
    }
    schedules.sort((left, right) => left.scheduledFor.localeCompare(right.scheduledFor));
    await this.writeCollection(runtimePaths.schedulesFile, schedules);
    return schedule;
  }

  async getRunArtifactsDirectory(runId: string): Promise<string> {
    const directory = path.join(runtimePaths.artifactsDir, runId);
    await mkdir(directory, { recursive: true });
    return directory;
  }

  private async ensureCollectionFile(filePath: string): Promise<void> {
    if (!(await fileExists(filePath))) {
      await writeFile(filePath, "[]\n", "utf8");
    }
  }

  private async readCollection<T>(filePath: string): Promise<T[]> {
    const raw = await readFile(filePath, "utf8");
    const trimmed = raw.trim();
    if (!trimmed) {
      return [];
    }
    return JSON.parse(trimmed) as T[];
  }

  private async writeCollection<T>(filePath: string, items: T[]): Promise<void> {
    await writeFile(filePath, `${JSON.stringify(items, null, 2)}\n`, "utf8");
  }
}