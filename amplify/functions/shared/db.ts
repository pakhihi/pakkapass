import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

export const T = {
  users: process.env.USERS_TABLE!,
  sessions: process.env.SESSIONS_TABLE!,
  presence: process.env.PRESENCE_TABLE!,
  events: process.env.EVENTS_TABLE!,
};

export const BUCKET = process.env.FILES_BUCKET!;
export const PASS_KEY_ID = process.env.PASS_KEY_ID!;

export const faceKey = (userId: string) => `faces/${userId}.jpg`;
