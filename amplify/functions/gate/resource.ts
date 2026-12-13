import { defineFunction } from '@aws-amplify/backend';

// Gate verification: QR signature + Rekognition CompareFaces + entry/exit logging.
export const gate = defineFunction({
  name: 'gate',
  entry: './handler.ts',
  runtime: 20,
  timeoutSeconds: 20,
  memoryMB: 1024,
});
