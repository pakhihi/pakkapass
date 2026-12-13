import { defineFunction } from '@aws-amplify/backend';

// General API: profile, photo upload URL, pass certificates, sessions, dashboard.
export const api = defineFunction({
  name: 'api',
  entry: './handler.ts',
  runtime: 20,
  timeoutSeconds: 15,
  memoryMB: 512,
});
