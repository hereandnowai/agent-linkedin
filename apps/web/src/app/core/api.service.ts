import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import type { HealthSnapshot, PipelineRequest, PipelineRunRecord, RuntimeConfig, ScheduleRecord } from './api.models';

function resolveApiBase(): string {
  const hostname = globalThis.location?.hostname || 'localhost';
  return `${globalThis.location?.protocol || 'http:'}//${hostname}:4000/api`;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = resolveApiBase();

  getRuntimeConfig(): Promise<RuntimeConfig> {
    return firstValueFrom(this.http.get<RuntimeConfig>(`${this.baseUrl}/config`));
  }

  getHealth(): Promise<HealthSnapshot> {
    return firstValueFrom(this.http.get<HealthSnapshot>(`${this.baseUrl}/health`));
  }

  getRuns(): Promise<PipelineRunRecord[]> {
    return firstValueFrom(this.http.get<PipelineRunRecord[]>(`${this.baseUrl}/runs`));
  }

  createRun(payload: PipelineRequest): Promise<PipelineRunRecord> {
    return firstValueFrom(this.http.post<PipelineRunRecord>(`${this.baseUrl}/runs`, payload));
  }

  getSchedules(): Promise<ScheduleRecord[]> {
    return firstValueFrom(this.http.get<ScheduleRecord[]>(`${this.baseUrl}/schedules`));
  }

  createSchedule(payload: PipelineRequest): Promise<ScheduleRecord> {
    return firstValueFrom(this.http.post<ScheduleRecord>(`${this.baseUrl}/schedules`, payload));
  }

  runScheduleNow(scheduleId: string): Promise<PipelineRunRecord> {
    return firstValueFrom(
      this.http.post<PipelineRunRecord>(`${this.baseUrl}/schedules/${scheduleId}/run-now`, {}),
    );
  }
}