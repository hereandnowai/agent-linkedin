declare module "node-schedule" {
  export interface Job {
    cancel(): boolean;
  }

  export function scheduleJob(
    name: string,
    date: Date,
    callback: () => void | Promise<void>,
  ): Job | null;

  const schedule: {
    scheduleJob: typeof scheduleJob;
  };

  export default schedule;
}