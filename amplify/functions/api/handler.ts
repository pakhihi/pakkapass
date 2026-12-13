import { randomUUID } from 'node:crypto';
import { GetCommand, PutCommand, QueryCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { RekognitionClient, DetectFacesCommand } from '@aws-sdk/client-rekognition';
import { ddb, T, BUCKET, faceKey } from '../shared/db';
import { Event, caller, hasRole, primaryRole, body, json, handle, HttpError } from '../shared/http';
import { issueCert, passPublicKeySpki, b64u } from '../shared/pass';

const s3 = new S3Client({});
const rek = new RekognitionClient({});

const CERT_DAYS = 7;
const STAFF = ['organiser', 'faculty', 'hod', 'admin', 'warden'];

const photoUrl = (key?: string) =>
  key ? getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 3600 }) : undefined;

async function getUser(userId: string) {
  const r = await ddb.send(new GetCommand({ TableName: T.users, Key: { userId } }));
  return r.Item as Record<string, any> | undefined;
}

async function getSession(sessionId: string) {
  const r = await ddb.send(new GetCommand({ TableName: T.sessions, Key: { sessionId } }));
  if (!r.Item) throw new HttpError(404, 'Session not found');
  return r.Item as Record<string, any>;
}

const str = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export const handler = (event: Event) =>
  handle(async () => {
    const me = caller(event);
    const route = event.routeKey;
    const id = event.pathParameters?.id;

    switch (route) {
      case 'GET /me': {
        const u = await getUser(me.userId);
        return json(200, {
          userId: me.userId,
          email: me.email,
          groups: me.groups,
          role: primaryRole(me),
          profile: u ?? null,
          photoUrl: await photoUrl(u?.photoKey),
        });
      }

      case 'PUT /me': {
        const b = body(event);
        const name = str(b.name) || me.name;
        if (!name) throw new HttpError(400, 'Name is required');
        await ddb.send(
          new UpdateCommand({
            TableName: T.users,
            Key: { userId: me.userId },
            UpdateExpression:
              'SET #n = :n, email = :e, #r = :r, rollNo = :roll, dept = :d, updatedAt = :t, createdAt = if_not_exists(createdAt, :t)',
            ExpressionAttributeNames: { '#n': 'name', '#r': 'role' },
            ExpressionAttributeValues: {
              ':n': name,
              ':e': me.email,
              ':r': primaryRole(me),
              ':roll': str(b.rollNo, 40),
              ':d': str(b.dept, 40).toUpperCase(),
              ':t': Date.now(),
            },
          }),
        );
        return json(200, { ok: true });
      }

      case 'POST /me/photo-url': {
        const url = await getSignedUrl(
          s3,
          new PutObjectCommand({ Bucket: BUCKET, Key: faceKey(me.userId), ContentType: 'image/jpeg' }),
          { expiresIn: 300 },
        );
        return json(200, { url });
      }

      case 'POST /me/photo-confirm': {
        const key = faceKey(me.userId);
        let faces;
        try {
          faces = await rek.send(new DetectFacesCommand({ Image: { S3Object: { Bucket: BUCKET, Name: key } } }));
        } catch (e) {
          console.error(e);
          throw new HttpError(400, 'Could not read the photo. Please retake it.');
        }
        const good = (faces.FaceDetails ?? []).filter((f) => (f.Confidence ?? 0) > 90);
        if (good.length === 0) throw new HttpError(400, 'No face found. Face the camera in good light.');
        if (good.length > 1) throw new HttpError(400, 'More than one face found. Only you should be in the photo.');
        await ddb.send(
          new UpdateCommand({
            TableName: T.users,
            Key: { userId: me.userId },
            UpdateExpression: 'SET photoKey = :k, photoAt = :t',
            ExpressionAttributeValues: { ':k': key, ':t': Date.now() },
          }),
        );
        return json(200, { ok: true, photoUrl: await photoUrl(key) });
      }

      case 'GET /pass/pubkey': {
        return json(200, { spki: b64u(await passPublicKeySpki()) });
      }

      case 'POST /pass/cert': {
        const u = await getUser(me.userId);
        if (!u?.name) throw new HttpError(400, 'Complete your profile first');
        if (!u.photoKey) throw new HttpError(400, 'Upload your face photo first');
        const k = str(body(event).publicKey, 200);
        if (!/^[A-Za-z0-9_-]{87}$/.test(k)) throw new HttpError(400, 'Invalid device key');
        const certBody = { u: me.userId, n: u.name, r: primaryRole(me), k, e: Date.now() + CERT_DAYS * 86400_000 };
        const signed = await issueCert(certBody);
        await ddb.send(
          new UpdateCommand({
            TableName: T.users,
            Key: { userId: me.userId },
            UpdateExpression: 'SET deviceKey = :k, certIssuedAt = :t',
            ExpressionAttributeValues: { ':k': k, ':t': Date.now() },
          }),
        );
        return json(200, { ...signed, expiresAt: certBody.e });
      }

      case 'GET /users': {
        if (!hasRole(me, ...STAFF)) throw new HttpError(403, 'Not allowed');
        const role = event.queryStringParameters?.role;
        const r = await ddb.send(
          new ScanCommand({
            TableName: T.users,
            ProjectionExpression: 'userId, #n, #r, dept, rollNo, email',
            ExpressionAttributeNames: { '#n': 'name', '#r': 'role' },
            ...(role
              ? { FilterExpression: '#r = :r', ExpressionAttributeValues: { ':r': role } }
              : {}),
          }),
        );
        return json(200, { users: r.Items ?? [] });
      }

      case 'POST /sessions': {
        if (!hasRole(me, 'organiser', 'faculty', 'hod', 'admin', 'warden')) throw new HttpError(403, 'Not allowed');
        const b = body(event);
        const type = ['class', 'event', 'exam', 'hostel'].includes(String(b.type)) ? String(b.type) : 'class';
        const title = str(b.title);
        if (!title) throw new HttpError(400, 'Title is required');
        const scheduledStart = Number(b.scheduledStart) || Date.now();
        const scheduledEnd = Number(b.scheduledEnd) || scheduledStart + 60 * 60_000;
        let assignedFacultyId = str(b.assignedFacultyId, 64);
        if (type === 'class' && !assignedFacultyId) {
          if (hasRole(me, 'faculty')) assignedFacultyId = me.userId;
          else throw new HttpError(400, 'Pick the faculty member for this class');
        }
        let assignedFacultyName = '';
        if (assignedFacultyId) assignedFacultyName = (await getUser(assignedFacultyId))?.name ?? '';
        const item = {
          sessionId: randomUUID(),
          title,
          type,
          dept: str(b.dept, 40).toUpperCase() || 'GENERAL',
          venue: str(b.venue),
          createdBy: me.userId,
          assignedFacultyId: assignedFacultyId || undefined,
          assignedFacultyName: assignedFacultyName || undefined,
          scheduledStart,
          scheduledEnd,
          minDurationMin: Math.max(1, Math.min(600, Number(b.minDurationMin) || 50)),
          // Classes open only when the assigned faculty face-scans in.
          status: type === 'class' ? 'SCHEDULED' : 'OPEN',
          createdAt: Date.now(),
        };
        await ddb.send(new PutCommand({ TableName: T.sessions, Item: item }));
        return json(201, item);
      }

      case 'GET /sessions': {
        const since = Date.now() - 14 * 86400_000;
        const r = await ddb.send(
          new ScanCommand({
            TableName: T.sessions,
            FilterExpression: 'scheduledStart > :s',
            ExpressionAttributeValues: { ':s': since },
          }),
        );
        let items = (r.Items ?? []) as Record<string, any>[];
        if (!hasRole(me, 'organiser', 'hod', 'admin', 'warden', 'faculty')) {
          items = items.filter((s) => s.status !== 'CLOSED');
        }
        items.sort((a, b) => b.scheduledStart - a.scheduledStart);
        return json(200, { sessions: items });
      }

      case 'GET /sessions/{id}': {
        return json(200, await getSession(id!));
      }

      case 'GET /sessions/{id}/dashboard': {
        if (!hasRole(me, ...STAFF)) throw new HttpError(403, 'Not allowed');
        const session = await getSession(id!);
        const [pres, evs] = await Promise.all([
          ddb.send(new QueryCommand({
            TableName: T.presence,
            KeyConditionExpression: 'sessionId = :s',
            ExpressionAttributeValues: { ':s': id },
          })),
          ddb.send(new QueryCommand({
            TableName: T.events,
            KeyConditionExpression: 'sessionId = :s',
            ExpressionAttributeValues: { ':s': id },
            ScanIndexForward: false,
            Limit: 100,
          })),
        ]);
        const people = (pres.Items ?? []) as Record<string, any>[];
        const events = (evs.Items ?? []) as Record<string, any>[];
        const denied = events.filter((e) => e.type === 'DENIED' || e.type === 'PROXY_ALERT');
        const deniedWithPhotos = await Promise.all(
          denied.slice(0, 30).map(async (e) => ({ ...e, captureUrl: await photoUrl(e.captureKey) })),
        );
        const students = people.filter((p) => p.role !== 'faculty');
        return json(200, {
          session,
          people,
          denied: deniedWithPhotos,
          recent: events.slice(0, 30),
          counts: {
            inside: students.filter((p) => p.status === 'INSIDE').length,
            left: students.filter((p) => p.status === 'LEFT').length,
            attended: students.filter((p) => p.attended).length,
            denied: denied.length,
          },
        });
      }

      case 'POST /sessions/{id}/close': {
        if (!hasRole(me, 'organiser', 'faculty', 'hod', 'admin')) throw new HttpError(403, 'Not allowed');
        await ddb.send(
          new UpdateCommand({
            TableName: T.sessions,
            Key: { sessionId: id },
            UpdateExpression: 'SET #s = :c, closedAt = :t',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: { ':c': 'CLOSED', ':t': Date.now() },
          }),
        );
        return json(200, { ok: true });
      }

      case 'GET /me/attendance': {
        const r = await ddb.send(
          new QueryCommand({
            TableName: T.presence,
            IndexName: 'byUser',
            KeyConditionExpression: 'userId = :u',
            ExpressionAttributeValues: { ':u': me.userId },
          }),
        );
        return json(200, { records: r.Items ?? [] });
      }
    }
    throw new HttpError(404, `No route ${route}`);
  });
