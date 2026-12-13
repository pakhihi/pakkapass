import { fetchAuthSession } from 'aws-amplify/auth';
import outputs from '../../amplify_outputs.json';

export const API_URL = outputs.custom?.apiUrl?.replace(/\/$/, '');

export async function api(path, { method = 'GET', body } = {}) {
  const session = await fetchAuthSession();
  const token = session.tokens?.idToken?.toString();
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || data.message || `Request failed (${res.status})`);
  return data;
}

export async function myGroups() {
  const session = await fetchAuthSession();
  return session.tokens?.idToken?.payload?.['cognito:groups'] ?? [];
}
