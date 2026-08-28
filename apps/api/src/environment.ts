export function environmentName(): string {
  return process.env.RAILWAY_ENVIRONMENT_NAME ?? 'local';
}
