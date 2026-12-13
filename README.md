# ✅ Pakka Pass

**Faster entry, honest attendance.** AWS Code Quest hackathon, track: *Gate Pass*.

## Problem
College attendance and entry are easy to fake. Friends mark proxies, QR codes get screenshotted and forwarded, and nobody checks whether the person at the door is the person on the pass. Faculty attendance (late starts, early ends, classes not held) is not tracked at all. Campus Wi-Fi is often weak, so online-only systems fail exactly when the queue is longest.

## What Pakka Pass does
- **Rotating, device-bound QR pass.** The code changes every 15 s and is signed by a key that never leaves the student's phone. A screenshot is useless after 15 seconds, and a copied pass fails on another phone.
- **Face-verified gate.** The kiosk scans the QR and takes a photo. Amazon Rekognition compares it with the registered face, and the kiosk shows a big ✅ (name + photo) or ❌ (reason). Every entry and every denied attempt is logged.
- **Honest attendance.** Attendance counts only when entry and exit are at least *N* minutes apart (default 50, set per session).
- **Faculty accountability.** A class opens for students only after the assigned faculty member (or a substitute) face-scans in. Actual start and end times are recorded against the schedule.
- **Live organiser dashboard.** Shows who is inside, who left, denied attempts with the captured photo, and the headcount.

Coming in later phases: offline kiosk mode with deferred face checks and proxy alerts, HOD dashboard and weekly faculty report, Polly voice, random geofenced check-ins, emergency headcount, exam Focus Mode, attendance warnings, hostel outing passes and passkey login.

## Architecture
```mermaid
flowchart LR
  subgraph PWA["React PWA on Amplify Hosting"]
    S[Student / Faculty app<br/>device key, rotating QR]
    K[Gate kiosk<br/>QR scan + face capture]
    D[Organiser dashboard]
  end
  S & K & D -->|sign-in| COG[Amazon Cognito<br/>role groups]
  S & K & D -->|JWT| API[API Gateway HTTP API]
  API --> A[Lambda: api]
  API --> G[Lambda: gate]
  A -->|Sign cert| KMS[AWS KMS<br/>ECC P-256 key]
  G -->|GetPublicKey| KMS
  A -->|DetectFaces| REK[Amazon Rekognition]
  G -->|CompareFaces| REK
  A & G --> S3[(Amazon S3<br/>faces · captures 7-day expiry)]
  A & G --> DDB[(Amazon DynamoDB<br/>Users · Sessions · Presence · Events)]
```

### How a pass is verified
1. When the pass is set up, the phone creates a P-256 key pair with WebCrypto. The private key is non-extractable and kept in IndexedDB.
2. The backend has **AWS KMS** sign a certificate: `{userId, name, role, devicePublicKey, expiry}`.
3. Every 15 s the phone signs `certificate + time window` offline and shows it as a QR.
4. The gate checks the KMS signature, the device signature and the time window, then runs **Rekognition CompareFaces** (match ≥ 90%). The kiosk only needs KMS's public key, which is what makes offline verification possible in Phase 2.

### Data model (DynamoDB, on-demand)
| Table | Key | Used for |
|---|---|---|
| Users | `userId` | Profile, role, face photo key, registered device key |
| Sessions | `sessionId` (GSIs `byFaculty`, `byDept`) | Schedule, assigned/substitute faculty, actual start/end, status |
| Presence | `sessionId` + `userId` (GSI `byUser`) | Who is inside/left, entry/exit times, attended flag |
| Events | `sessionId` + `ts#id` (GSI `byUser`) | Append-only log: entries, exits, denied attempts |

## AWS services and why
| Service | Why |
|---|---|
| **AWS Amplify (Gen 2)** | Hosts the PWA over HTTPS (needed for camera) and deploys the whole backend from GitHub as code. |
| **Amazon Cognito** | Sign-up/sign-in, role groups (student, faculty, hod, organiser, warden, admin), JWTs for the API. |
| **API Gateway (HTTP API)** | Low-cost API with a Cognito JWT authorizer on every route. |
| **AWS Lambda (Node.js 20)** | Serverless logic, one least-privilege role per function. |
| **Amazon DynamoDB** | On-demand, serverless storage for users, sessions, presence and the event log. |
| **Amazon S3** | Face photos and gate captures, with a lifecycle rule deleting captures after 7 days. |
| **Amazon Rekognition** | `DetectFaces` checks for exactly one face at registration; `CompareFaces` verifies the person at the gate. |
| **AWS KMS** | Asymmetric (ECC P-256) root of trust for passes; the private key never leaves KMS. |
| **Amazon CloudWatch** | Lambda and API logs. |

## Setup
1. Fork or clone this repo and push it to GitHub.
2. In the AWS console (region **ap-southeast-2**), open **AWS Amplify → Create app → GitHub**, pick the repo and the `main` branch, and let Amplify create a service role.
3. Amplify detects the Gen 2 backend (`amplify/`) and `amplify.yml`, deploys the backend, then builds the site.
4. Open the `https://main.<app-id>.amplifyapp.com` URL. Camera features need HTTPS, so test on this URL, not localhost.

Local development: `npm install`, then `npx ampx sandbox` (needs AWS credentials) and `npm run dev`.

## Demo logins
_To be added after the first deploy._

## Built with
- **AI tools:** Claude Code (Anthropic) for architecture, code and infrastructure.
- **Libraries:** React, Vite, AWS Amplify JS + UI React, AWS SDK for JavaScript v3, AWS CDK, `html5-qrcode` (QR scanning), `qrcode` (QR generation), `idb-keyval` (IndexedDB).
