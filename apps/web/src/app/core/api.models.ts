export interface RuntimeConfig {
  agentServicePort: number;
  ollamaBaseUrl: string;
  ollamaModel: string;
  imageApiBaseUrl: string;
  imageModelName: string;
  linkedinHeadless: boolean;
  researchFeeds: string[];
  frontendOrigin: string;
}

export interface PipelineRequest {
  subjectFocus: string;
  audience: string;
  voice: string;
  articleLength: 'brief' | 'standard' | 'deep';
  researchWindowHours: number;
  includeImage: boolean;
  publishOnLinkedIn: boolean;
  imageStyle: string;
  scheduledFor?: string;
}

export interface PublishResult {
  message: string;
  articleUrl?: string;
  warnings?: string[];
}

export interface PipelineRunRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: 'queued' | 'researching' | 'drafting' | 'generating-image' | 'publishing' | 'completed' | 'failed';
  request: PipelineRequest;
  scheduleId?: string;
  researchReportPath?: string;
  articleDraftPath?: string;
  articleMarkdownPath?: string;
  imagePath?: string;
  publishResult?: PublishResult;
  error?: string;
  warnings: string[];
}

export interface ScheduleRecord {
  id: string;
  createdAt: string;
  scheduledFor: string;
  status: 'scheduled' | 'running' | 'completed' | 'failed';
  request: PipelineRequest;
  lastRunId?: string;
  error?: string;
}

export interface HealthSnapshot {
  ollama: {
    reachable: boolean;
    modelAvailable: boolean;
    model: string;
    detail?: string;
  };
  imageGeneration: {
    reachable: boolean;
    baseUrl: string;
    modelName?: string;
    detail?: string;
  };
  linkedin: {
    configured: boolean;
    sessionFilePresent: boolean;
    headless: boolean;
  };
  scheduler: {
    pendingJobs: number;
  };
  generatedAt: string;
}