import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { ApiService } from '../core/api.service';
import type { HealthSnapshot, PipelineRequest, PipelineRunRecord, RuntimeConfig, ScheduleRecord } from '../core/api.models';

type ArticleLength = PipelineRequest['articleLength'];

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [ReactiveFormsModule, DatePipe],
  templateUrl: './dashboard-page.html',
  styleUrl: './dashboard-page.scss'
})
export class DashboardPage implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private refreshTimer: ReturnType<typeof window.setInterval> | null = null;

  protected readonly runtimeConfig = signal<RuntimeConfig | null>(null);
  protected readonly health = signal<HealthSnapshot | null>(null);
  protected readonly runs = signal<PipelineRunRecord[]>([]);
  protected readonly schedules = signal<ScheduleRecord[]>([]);
  protected readonly loading = signal(true);
  protected readonly mutating = signal(false);
  protected readonly statusMessage = signal('');
  protected readonly statusTone = signal<'info' | 'success' | 'error'>('info');

  protected readonly articleLengths: ArticleLength[] = ['brief', 'standard', 'deep'];

  protected readonly pipelineForm = new FormGroup({
    subjectFocus: new FormControl('latest breakthroughs in agentic AI for enterprise teams', {
      nonNullable: true,
      validators: [Validators.required, Validators.minLength(3)]
    }),
    audience: new FormControl('AI operators, engineering leaders, founders, and growth-minded professionals', {
      nonNullable: true
    }),
    voice: new FormControl('confident, evidence-led, practical, and clear', { nonNullable: true }),
    articleLength: new FormControl<ArticleLength>('standard', { nonNullable: true }),
    researchWindowHours: new FormControl(72, {
      nonNullable: true,
      validators: [Validators.required, Validators.min(12), Validators.max(720)]
    }),
    includeImage: new FormControl(true, { nonNullable: true }),
    publishOnLinkedIn: new FormControl(false, { nonNullable: true }),
    imageStyle: new FormControl('editorial illustration with cinematic lighting and modern AI motifs', {
      nonNullable: true
    }),
    scheduledFor: new FormControl('', { nonNullable: true })
  });

  protected readonly latestRun = computed(() => this.runs()[0] ?? null);
  protected readonly activeSchedules = computed(() =>
    this.schedules().filter((schedule) => schedule.status === 'scheduled' || schedule.status === 'running'),
  );

  async ngOnInit(): Promise<void> {
    await this.refreshAll();
    this.refreshTimer = window.setInterval(() => {
      void this.refreshAll(false);
    }, 15000);
  }

  ngOnDestroy(): void {
    if (this.refreshTimer !== null) {
      window.clearInterval(this.refreshTimer);
    }
  }

  protected async refreshAll(showSpinner = true): Promise<void> {
    if (showSpinner) {
      this.loading.set(true);
    }

    try {
      const [runtimeConfig, health, runs, schedules] = await Promise.all([
        this.api.getRuntimeConfig(),
        this.api.getHealth(),
        this.api.getRuns(),
        this.api.getSchedules()
      ]);

      this.runtimeConfig.set(runtimeConfig);
      this.health.set(health);
      this.runs.set(runs);
      this.schedules.set(schedules);
    } catch (error) {
      this.setStatus(error instanceof Error ? error.message : 'Failed to refresh dashboard data.', 'error');
    } finally {
      if (showSpinner) {
        this.loading.set(false);
      }
    }
  }

  protected async runPipelineNow(): Promise<void> {
    if (this.pipelineForm.invalid) {
      this.pipelineForm.markAllAsTouched();
      return;
    }

    await this.withMutation(async () => {
      const run = await this.api.createRun(this.buildPayload(false));
      this.setStatus(`Pipeline ${run.id} started. The backend is now researching and drafting autonomously.`, 'success');
      await this.refreshAll(false);
    });
  }

  protected async schedulePipeline(): Promise<void> {
    if (this.pipelineForm.invalid) {
      this.pipelineForm.markAllAsTouched();
      return;
    }

    const scheduledFor = this.pipelineForm.controls.scheduledFor.value;
    if (!scheduledFor) {
      this.setStatus('Choose a schedule time before queueing an autonomous run.', 'error');
      return;
    }

    await this.withMutation(async () => {
      const schedule = await this.api.createSchedule(this.buildPayload(true));
      this.setStatus(`Scheduled autonomous run ${schedule.id} for ${new Date(schedule.scheduledFor).toLocaleString()}.`, 'success');
      await this.refreshAll(false);
    });
  }

  protected async runScheduleNow(scheduleId: string): Promise<void> {
    await this.withMutation(async () => {
      const run = await this.api.runScheduleNow(scheduleId);
      this.setStatus(`Scheduled pipeline ${scheduleId} was launched immediately as run ${run.id}.`, 'success');
      await this.refreshAll(false);
    });
  }

  protected trackById(_index: number, item: { id: string }): string {
    return item.id;
  }

  protected healthTone(isOnline: boolean): 'good' | 'bad' {
    return isOnline ? 'good' : 'bad';
  }

  protected runTone(status: PipelineRunRecord['status'] | ScheduleRecord['status']): 'good' | 'warn' | 'bad' | 'idle' {
    switch (status) {
      case 'completed':
        return 'good';
      case 'failed':
        return 'bad';
      case 'publishing':
      case 'researching':
      case 'drafting':
      case 'generating-image':
      case 'running':
        return 'warn';
      default:
        return 'idle';
    }
  }

  private buildPayload(includeSchedule: boolean): PipelineRequest {
    const raw = this.pipelineForm.getRawValue();
    return {
      subjectFocus: raw.subjectFocus,
      audience: raw.audience,
      voice: raw.voice,
      articleLength: raw.articleLength,
      researchWindowHours: raw.researchWindowHours,
      includeImage: raw.includeImage,
      publishOnLinkedIn: raw.publishOnLinkedIn,
      imageStyle: raw.imageStyle,
      scheduledFor: includeSchedule && raw.scheduledFor ? new Date(raw.scheduledFor).toISOString() : undefined
    };
  }

  private async withMutation(work: () => Promise<void>): Promise<void> {
    this.mutating.set(true);
    try {
      await work();
    } catch (error) {
      this.setStatus(error instanceof Error ? error.message : 'The request failed.', 'error');
    } finally {
      this.mutating.set(false);
    }
  }

  private setStatus(message: string, tone: 'info' | 'success' | 'error'): void {
    this.statusMessage.set(message);
    this.statusTone.set(tone);
  }
}