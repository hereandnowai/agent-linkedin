import schedule, { type Job } from "node-schedule";

import type { PipelineRunRecord, ScheduleRecord } from "./models.js";
import { PersistenceService } from "./persistence.js";
import { AutonomousPipelineService } from "./ai-pipeline.js";

export class AutonomousScheduler {
  private readonly jobs = new Map<string, Job>();

  constructor(
    private readonly persistence: PersistenceService,
    private readonly pipeline: AutonomousPipelineService,
  ) {}

  async init(): Promise<void> {
    const schedules = await this.persistence.listSchedules();
    for (const scheduleRecord of schedules) {
      if (scheduleRecord.status === "scheduled" || scheduleRecord.status === "running") {
        this.register(scheduleRecord);
      }
    }
  }

  async create(scheduleRecord: ScheduleRecord): Promise<ScheduleRecord> {
    const stored = await this.persistence.saveSchedule(scheduleRecord);
    this.register(stored);
    return stored;
  }

  async list(): Promise<ScheduleRecord[]> {
    return this.persistence.listSchedules();
  }

  async triggerNow(scheduleId: string): Promise<PipelineRunRecord> {
    const scheduleRecord = await this.persistence.getSchedule(scheduleId);
    if (!scheduleRecord) {
      throw new Error(`No schedule found for id ${scheduleId}.`);
    }
    return this.runSchedule(scheduleRecord);
  }

  getPendingCount(): number {
    return this.jobs.size;
  }

  private register(scheduleRecord: ScheduleRecord): void {
    const when = new Date(scheduleRecord.scheduledFor);
    if (Number.isNaN(when.getTime())) {
      return;
    }

    this.jobs.get(scheduleRecord.id)?.cancel();

    if (when.getTime() <= Date.now()) {
      queueMicrotask(() => {
        void this.runSchedule(scheduleRecord).catch(() => undefined);
      });
      return;
    }

    const job = schedule.scheduleJob(scheduleRecord.id, when, () => {
      void this.runSchedule(scheduleRecord).catch(() => undefined);
    });
    if (job) {
      this.jobs.set(scheduleRecord.id, job);
    }
  }

  private async runSchedule(scheduleRecord: ScheduleRecord): Promise<PipelineRunRecord> {
    this.jobs.get(scheduleRecord.id)?.cancel();
    this.jobs.delete(scheduleRecord.id);

    const runningSchedule: ScheduleRecord = {
      ...scheduleRecord,
      status: "running",
      error: undefined,
    };
    await this.persistence.saveSchedule(runningSchedule);

    try {
      const run = await this.pipeline.startWithTracking(
        runningSchedule.request,
        runningSchedule.id,
        async (settledRun) => {
          const completedSchedule: ScheduleRecord = {
            ...runningSchedule,
            status: settledRun.status === "completed" ? "completed" : "failed",
            lastRunId: settledRun.id,
            error: settledRun.status === "completed" ? undefined : settledRun.error,
          };
          await this.persistence.saveSchedule(completedSchedule);
        },
      );
      return run;
    } catch (error) {
      const failedSchedule: ScheduleRecord = {
        ...runningSchedule,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      };
      await this.persistence.saveSchedule(failedSchedule);
      throw error;
    }
  }
}