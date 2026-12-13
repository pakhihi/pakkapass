import type { APIGatewayProxyEventV2WithJWTAuthorizer, APIGatewayProxyResultV2 } from 'aws-lambda';

export type Event = APIGatewayProxyEventV2WithJWTAuthorizer;

export interface Caller {
  userId: string;
  email: string;
  name: string;
  groups: string[];
}

export function caller(event: Event): Caller {
  const c = event.requestContext.authorizer.jwt.claims as Record<string, unknown>;
  const raw = c['cognito:groups'];
  let groups: string[] = [];
  if (Array.isArray(raw)) groups = raw.map(String);
  else if (typeof raw === 'string') groups = raw.replace(/^\[|\]$/g, '').split(/[ ,]+/).filter(Boolean);
  return {
    userId: String(c.sub),
    email: String(c.email ?? ''),
    name: String(c.fullname ?? c.name ?? c.email ?? ''),
    groups,
  };
}

export const hasRole = (c: Caller, ...roles: string[]) => c.groups.some((g) => roles.includes(g));

export const primaryRole = (c: Caller) =>
  ['admin', 'hod', 'organiser', 'warden', 'faculty', 'student'].find((r) => c.groups.includes(r)) ?? 'student';

export function body<T = Record<string, unknown>>(event: Event): T {
  if (!event.body) return {} as T;
  const text = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export const json = (status: number, data: unknown): APIGatewayProxyResultV2 => ({
  statusCode: status,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(data),
});

export async function handle(fn: () => Promise<APIGatewayProxyResultV2>): Promise<APIGatewayProxyResultV2> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message });
    console.error(e);
    return json(500, { error: 'Internal error' });
  }
}
