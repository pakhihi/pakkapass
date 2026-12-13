# Pakka Pass

AWS Code Quest hackathon entry. Track: **Gate Pass — "Faster entry, honest attendance"**.
Deadline: **10 pm today**. Phase 1 must be live by **2:30 pm**.

Build in phases. Each phase must be working **and deployed** before the next one starts.

## Product

Proxy-proof attendance and entry for college classes, events, exams and hostels, for both students **and faculty**, and it keeps working on weak or no internet.

Roles (Cognito groups): `student`, `faculty`, `hod`, `organiser` (event manager / invigilator), `warden`, `admin`.

### Phase 1: core (live by 2:30 pm)
1. **Register + pass:** user registers and uploads a face photo (S3). The photo is compressed client-side to ~480px JPEG (~30 KB). The user gets a rotating QR pass that changes every 15 s, signed so it can be verified offline (see "Pass signing" below).
2. **Gate kiosk** (organiser's/faculty's phone or laptop browser): scans the QR and captures the person's face with the kiosk camera. Lambda verifies the QR signature + timestamp and calls Rekognition `CompareFaces` against the registered photo. Shows a big green ✅ with name + photo, or a red ❌ with the reason. Every entry **and** every denied attempt is logged in DynamoDB.
3. **Exit scan** works the same way. Attendance = entry and exit at least 50 minutes apart (configurable per session).
4. **Faculty gate scan:** faculty use the same face-verified entry/exit scan. **A class session only opens for student check-in after the assigned faculty member (or the assigned substitute) has face-scanned in.** Record actual start/end time against scheduled time.
5. **Organiser dashboard:** who is inside, who left, denied attempts, headcount, and session status (waiting for faculty / open / closed).

### Phase 2
6. **Offline-first PWA:** service worker; the app shell and the student's pass work offline. Online/offline status indicator on every screen.
7. **Kiosk offline mode:** if the network is down, verify the QR locally with the cached public key, capture the face photo, store the scan in IndexedDB, show "Offline: N scans waiting to sync", and allow entry. When back online, auto-sync the queued scans; the backend runs `CompareFaces` on them and flags any mismatch as a **proxy alert** (SNS/SES to the organiser).
8. **HOD dashboard:** faculty attendance, late starts, early ends, classes not held, teaching hours per week. HOD can assign a substitute for a session.
9. **Weekly faculty report** to the HOD via EventBridge Scheduler + SES.
10. **Polly voice** at the kiosk: "Welcome, <name>" / "Access denied, face does not match" (online only; offline uses the browser's speechSynthesis).
11. **Random location check-ins:** EventBridge Scheduler triggers 2 random check-ins per session. The student app (polling) shows "Confirm you're here within 2 minutes" and sends browser geolocation. Lambda checks it against an Amazon Location Service geofence for the venue.
12. **Unauthorised entry alerts:** SNS/SES alert to the organiser when denied attempts happen.
13. **Emergency headcount:** organiser taps Emergency and gets everyone currently inside (from entry/exit data) plus each student's last location. Students tap "I'm safe" and the live list updates. No face scan needed. SNS alert to everyone inside.

### Phase 3
14. **Focus Mode** (exam hall): organiser toggles it per session. The student app goes fullscreen and uses the Page Visibility API + blur events to log every time the student leaves the app (count + duration), shown live on the invigilator dashboard. We do **not** block other apps; we detect leaving.
15. **Attendance warning:** weekly EventBridge job computes each student's attendance %. If it is heading below 75%, send an SES email: "You can miss only N more classes".
16. **Hostel outing pass:** student requests an outing. A Step Functions workflow waits for warden approval (task token), then gate face-scan out and in. If the student is not back by curfew, SNS/SES alert to the warden.
17. **Passkey (fingerprint) login** via Cognito, if time allows.

## Pass signing (offline-verifiable)
- An **AWS KMS asymmetric key** (`ECC_NIST_P256`, `SIGN_VERIFY`) is the root of trust. Its private key never leaves KMS.
- At pass setup (online), the user's device creates its own P-256 key pair with WebCrypto (private key non-extractable, kept in IndexedDB). The backend uses KMS to sign a **pass certificate**: `{userId, devicePublicKey, expiresAt}`.
- Every 15 s the device signs `{userId, window}` with its device key, **offline**. The QR holds the certificate plus that signature.
- The kiosk caches the KMS public key and verifies offline: the certificate's KMS signature, then the device's signature on the current window (±1).
- KMS is called once per device per certificate period, not every 15 s.
- KMS returns DER-encoded ECDSA signatures; convert them to raw `r||s` for WebCrypto verification.

## Tech stack
- **Frontend:** React (Vite) PWA with a service worker, mobile-first, clean UI. Hosted on AWS Amplify Hosting, connected to our GitHub repo. Libraries: `html5-qrcode` (scan), `qrcode` (generate). IndexedDB for the offline scan queue and keys.
- **Backend:** API Gateway HTTP API + Lambda (Node.js 20, AWS SDK v3). Infrastructure in **AWS SAM** so everything is reproducible.
- **Data:** DynamoDB (on-demand). Files in S3, with a lifecycle rule deleting gate captures after 7 days.
- **AWS services:** Cognito, KMS, Rekognition, Location Service, Polly, EventBridge Scheduler, Step Functions, SNS, SES, CloudWatch. (Secrets Manager only if a shared secret is needed.)
- Keep API payloads small: compressed images, no unneeded fields.

## Rules
- **Region: `ap-southeast-2` ALWAYS.** Other regions are blocked on our account. Use the AWS CLI / SAM CLI with the existing credentials (`aws login`).
- **Before building each phase,** check that the services it needs actually work in `ap-southeast-2` on our account. If one is blocked, tell the user and suggest an alternative.
- **NEVER create:** Aurora, RDS, NAT Gateways, OpenSearch, EKS, Redshift, SageMaker endpoints, or anything always-on and expensive.
- **No secrets, keys or account IDs** in code or git. `.env` is in `.gitignore`.
- **Least-privilege IAM role** for each Lambda.
- **Ask the user before creating any AWS resource.** Record every resource created in `RESOURCES.md`.
- **HTTPS is required** for camera and geolocation, so test camera/location features on the deployed Amplify URL, not localhost.
- **After each phase:** deploy, give the user the live URL, and list what to test.
- **Keep `README.md` updated:** problem, features, tech stack, AWS services and why each is used, architecture diagram (Mermaid), setup steps, AI tools used (Claude Code), libraries used, demo login credentials.

## Workflow
- Get the user's approval of the architecture and DynamoDB design before writing code.
- Phase gates: check services, then build, deploy, update README/RESOURCES, then give the live URL and a test list.
