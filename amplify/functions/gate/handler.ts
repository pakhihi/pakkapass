import { randomUUID } from 'node:crypto';
import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { RekognitionClient, CompareFacesCommand } from '@aws-sdk/client-rekognition';
import { ddb, T, BUCKET } from '../shared/db';
import { Event, caller, hasRole, body, json, handle, HttpError } from '../shared/http';
import { verifyPass } from '../shared/pass';

const s3 = new S3Client({});
const rek = new RekognitionClient({});

const MATCH_THRESHOLD = Number(process.env.FACE_MATCH_THRESHOLD || 90);
const MIN_RESCAN_MS = 60_000; // ignore an exit scan within 60 s of entry (double scan)
const MAX_IMAGE_BYTES = 400_000;

interface ScanBody {
  sessionId: string;
  qr: string;
  image: string; // base64 JPEG (no data: prefix), ~480px
  kioskId?: string;
}

interface Outcome {
  result: 'ALLOW' | 'DENY';
  direction?: 'ENTRY' | 'EXIT';
  reason?: string;
  name?: string;
  role?: string;
  userId?: string;
  similarity?: number;
  photoUrl?: string;
  attended?: boolean;
  durationMin?: number;
  sessionStatus?: string;
}

const signedGet = (key: string) =>
  getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: key }), { expiresIn: 3600 });

export const handler = (event: Event) =>
  handle(async () => {
    const me = caller(event);
    if (!hasRole(me, 'organiser', 'faculty', 'hod', 'admin', 'warden'))
      throw new HttpError(403, 'Only staff can run a gate kiosk');
    if (event.routeKey !== 'POST /gate/scan') throw new HttpError(404, 'Not found');

    const b = body<ScanBody>(event);
    if (!b.sessionId || !b.qr || !b.image) throw new HttpError(400, 'sessionId, qr and image are required');
    const img = Buffer.from(String(b.image).replace(/^data:image\/\w+;base64,/, ''), 'base64');
    if (img.length < 1000 || img.length > MAX_IMAGE_BYTES) throw new HttpError(400, 'Image missing or too large');

    const now = Date.now();
    const sessionRes = await ddb.send(new GetCommand({ TableName: T.sessions, Key: { sessionId: b.sessionId } }));
    const session = sessionRes.Item as Record<string, any> | undefined;
    if (!session) throw new HttpError(404, 'Session not found');

    const captureKey = `captures/${b.sessionId}/${now}-${randomUUID().slice(0, 8)}.jpg`;
    const saveCapture = s3.send(
      new PutObjectCommand({ Bucket: BUCKET, Key: captureKey, Body: img, ContentType: 'image/jpeg' }),
    );

    const log = async (o: Outcome, extra: Record<string, unknown> = {}) => {
      await ddb.send(
        new PutCommand({
          TableName: T.events,
          Item: {
            sessionId: b.sessionId,
            sk: `${new Date(now).toISOString()}#${randomUUID().slice(0, 8)}`,
            ts: now,
            type: o.result === 'ALLOW' ? o.direction : 'DENIED',
            userId: o.userId ?? 'unknown',
            name: o.name,
            role: o.role,
            reason: o.reason,
            similarity: o.similarity,
            captureKey,
            kioskId: b.kioskId,
            scannedBy: me.userId,
            ...extra,
          },
        }),
      );
    };

    const deny = async (o: Omit<Outcome, 'result'>) => {
      const out: Outcome = { ...o, result: 'DENY', sessionStatus: session.status };
      await saveCapture;
      await log(out);
      return json(200, out);
    };

    // 1. Pass signature + freshness (offline-verifiable format).
    const pass = await verifyPass(b.qr, now);
    if (!pass.ok) return deny({ reason: pass.reason, userId: pass.cert?.u, name: pass.cert?.n });
    const { cert, window } = pass;

    const userRes = await ddb.send(new GetCommand({ TableName: T.users, Key: { userId: cert.u } }));
    const user = userRes.Item as Record<string, any> | undefined;
    const who = { userId: cert.u, name: user?.name ?? cert.n, role: user?.role ?? cert.r };
    if (user?.rollNo) (who as Record<string, unknown>).rollNo = user.rollNo;
    if (!user?.photoKey) return deny({ ...who, reason: 'Not registered (no face photo)' });
    if (user.deviceKey && user.deviceKey !== cert.k)
      return deny({ ...who, reason: 'Pass is from an old device, re-open the app on the registered phone' });

    // 2. Current presence decides entry vs exit.
    const presRes = await ddb.send(
      new GetCommand({ TableName: T.presence, Key: { sessionId: b.sessionId, userId: cert.u } }),
    );
    const presence = presRes.Item as Record<string, any> | undefined;
    if (presence?.lastWindow !== undefined && window <= presence.lastWindow)
      return deny({ ...who, reason: 'QR already used, wait for the next code' });
    const direction: 'ENTRY' | 'EXIT' = presence?.status === 'INSIDE' ? 'EXIT' : 'ENTRY';
    if (direction === 'EXIT' && now - (presence?.entryAt ?? 0) < MIN_RESCAN_MS)
      return json(200, { result: 'ALLOW', direction: 'ENTRY', ...who, reason: 'Already inside', photoUrl: await signedGet(user.photoKey) });

    // 3. Session rules: a class opens only after its assigned faculty face-scans in.
    const isClass = session.type === 'class';
    const isAssignedFaculty =
      isClass && (cert.u === session.assignedFacultyId || cert.u === session.substituteFacultyId);
    if (isClass && who.role === 'faculty' && !isAssignedFaculty && direction === 'ENTRY')
      return deny({ ...who, reason: 'Not the assigned faculty for this class' });
    if (!isAssignedFaculty && direction === 'ENTRY') {
      if (session.status === 'SCHEDULED') return deny({ ...who, reason: 'Class not started: waiting for faculty' });
      if (session.status === 'CLOSED') return deny({ ...who, reason: 'Session is closed' });
    }

    // 4. Face match against the registered photo.
    let similarity = 0;
    try {
      const r = await rek.send(
        new CompareFacesCommand({
          SourceImage: { Bytes: img },
          TargetImage: { S3Object: { Bucket: BUCKET, Name: user.photoKey } },
          SimilarityThreshold: 50,
          QualityFilter: 'AUTO',
        }),
      );
      similarity = Math.round((r.FaceMatches?.[0]?.Similarity ?? 0) * 10) / 10;
    } catch (e: any) {
      if (e?.name === 'InvalidParameterException')
        return deny({ ...who, reason: 'No face visible in the kiosk photo' });
      throw e;
    }
    if (similarity < MATCH_THRESHOLD)
      return deny({ ...who, similarity, reason: 'Face does not match the registered photo' });

    // 5. Record the entry / exit.
    const entryAt = direction === 'ENTRY' ? now : presence?.entryAt;
    const durationMin = direction === 'EXIT' ? Math.round((now - entryAt) / 60_000) : undefined;
    const attended = direction === 'EXIT' ? durationMin! >= (session.minDurationMin ?? 50) : presence?.attended ?? false;

    await ddb.send(
      new PutCommand({
        TableName: T.presence,
        Item: {
          ...(presence ?? {}),
          sessionId: b.sessionId,
          userId: cert.u,
          name: who.name,
          role: who.role,
          rollNo: user.rollNo,
          sessionTitle: session.title,
          status: direction === 'ENTRY' ? 'INSIDE' : 'LEFT',
          entryAt,
          exitAt: direction === 'EXIT' ? now : undefined,
          durationMin,
          attended,
          lastWindow: window,
          lastSimilarity: similarity,
          updatedAt: now,
        },
      }),
    );

    let sessionStatus = session.status;
    if (isAssignedFaculty) {
      if (direction === 'ENTRY' && session.status === 'SCHEDULED') {
        sessionStatus = 'OPEN';
        await ddb.send(
          new UpdateCommand({
            TableName: T.sessions,
            Key: { sessionId: b.sessionId },
            UpdateExpression: 'SET #s = :o, actualStartAt = :t, actualFacultyId = :f, actualFacultyName = :n',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: { ':o': 'OPEN', ':t': now, ':f': cert.u, ':n': who.name },
          }),
        );
      } else if (direction === 'EXIT' && session.status === 'OPEN') {
        sessionStatus = 'CLOSED';
        await ddb.send(
          new UpdateCommand({
            TableName: T.sessions,
            Key: { sessionId: b.sessionId },
            UpdateExpression: 'SET #s = :c, actualEndAt = :t',
            ExpressionAttributeNames: { '#s': 'status' },
            ExpressionAttributeValues: { ':c': 'CLOSED', ':t': now },
          }),
        );
      }
    }

    const out: Outcome = {
      result: 'ALLOW',
      direction,
      ...who,
      similarity,
      attended,
      durationMin,
      sessionStatus,
      photoUrl: await signedGet(user.photoKey),
    };
    await saveCapture;
    await log(out, { durationMin, attended });
    return json(200, out);
  });
