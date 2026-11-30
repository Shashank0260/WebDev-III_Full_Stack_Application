# Healix — Healthcare Management Platform

Healix is a full-stack healthcare organisation application for patient profiles, medicine reminders, health records, appointment requests, wellbeing logs and controlled sharing with authorised clinicians. It includes an administrator-controlled clinician onboarding workflow and a patient-facing Find a doctor directory.

> **Academic project and health-data caution:** Healix is not a certified medical device, emergency service or substitute for a registered medical practitioner. It does not diagnose, prescribe or verify a clinician independently. Administrators must check professional registration against the relevant official register before approving an account. Appointment requests are stored in Healix and are not automatically bookings at an external clinic. In India, call **112** for emergencies.

## Technology stack

| Layer | Technology | Use |
|---|---|---|
| Frontend | HTML5, CSS3, browser JavaScript | Responsive patient, doctor and administrator interfaces |
| Backend | Node.js 22.5+ built-in HTTP server | REST API, routing, sessions, validation and file handling |
| Database | SQLite through `node:sqlite` | Persistent relational storage, foreign keys and WAL |
| Security | `node:crypto` (`scrypt`, SHA-256, random tokens) | Password hashing and session-token protection |
| Tests | Node.js built-in test runner | API workflow and persistence smoke tests |

There is no frontend build pipeline and no third-party npm runtime dependency. The browser application is served by the Node.js server.

## Requirements

- Node.js **22.5 or later** (the built-in `node:sqlite` module is required)
- npm (included with Node.js)
- Git, if cloning from GitHub
- A modern browser

## Fresh installation

### Windows PowerShell

```powershell
git clone YOUR_GITHUB_REPOSITORY_URL
cd Healix-main
Copy-Item .env.example .env
npm install
npm test
npm start
```

Open `http://127.0.0.1:3000`.

### macOS / Linux

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
cd Healix-main
cp .env.example .env
npm install
npm test
npm start
```

Replace the repository URL and folder name with the actual GitHub repository details. `npm install` is safe even though the project currently has no third-party runtime dependencies.

### Environment configuration

The server loads `.env` automatically on Node.js 22.5+. Edit the copied `.env` file before starting Healix. For PowerShell, you can alternatively set variables in the terminal:

```powershell
$env:PORT="3000"
$env:HOST="127.0.0.1"
$env:TZ="Asia/Kolkata"
$env:ADMIN_SETUP_KEY="use-a-long-random-one-time-secret"
npm start
```

For macOS/Linux:

```bash
export PORT=3000 HOST=127.0.0.1 TZ=Asia/Kolkata
export ADMIN_SETUP_KEY='use-a-long-random-one-time-secret'
npm start
```

The app creates `data/healix.sqlite` and the `uploads/` directory automatically on first start. These are runtime data and must not be committed. The server binds to `127.0.0.1` by default. Do not expose it to a public network without HTTPS termination, secure secret management, backups, monitoring and a production security review.

Development mode (automatic restart):

```bash
npm run dev
```

Run tests:

```bash
npm test
```

## First administrator setup

1. Start Healix with a strong, one-time `ADMIN_SETUP_KEY` environment variable.
2. Send one `POST /api/admin/bootstrap` request with the setup key, administrator name, email and a password of at least 14 characters.
3. The endpoint is permanently disabled as soon as an administrator exists. Remove `ADMIN_SETUP_KEY` from the environment after successful setup.
4. Sign in through the normal sign-in screen. Administrator pages are available only to accounts with the `admin` role.

Example (PowerShell):

```powershell
$body = @{ setupKey=$env:ADMIN_SETUP_KEY; name="Healix Administrator"; email="admin@example.com"; password="Use-A-Unique-14-Character-Password" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:3000/api/admin/bootstrap -ContentType "application/json" -Body $body
```

Do not put the setup key or administrator password in source control, screenshots or shared project files.

## Roles and clinician onboarding

### Patient

Patients register publicly. They can manage their own profile, reminders, reports, appointment requests and wellbeing entries. Patients explicitly grant time-limited access to individual reports and can revoke it.

### Administrator

There is no public administrator registration. The first administrator is created through the one-time bootstrap procedure. Administrators can create clinician accounts, inspect their submitted professional registration details, approve accounts after independent verification, and disable accounts. Administrator access is enforced by backend role checks.

### Doctor

Doctors cannot self-register. An administrator creates a doctor account with a temporary password and professional registration number. The new account remains `pending` and cannot sign in until the administrator has checked the licence/registration and approved it. Approval activates the doctor and makes the profile visible in the patient directory. Disabling an account blocks doctor access and removes the profile from the public directory. The software records administrator approval; it does **not** connect to a medical council registry or independently authenticate licence validity.


## API documentation

Base URL: `http://127.0.0.1:3000`. JSON endpoints use `Content-Type: application/json`. Authenticated browser requests use the `cn_session` HttpOnly cookie set by login/register. State-changing browser requests must be same-origin. IDs shown below are illustrative.

### Response and error conventions

Successful responses return JSON objects described below. Errors use:

```json
{ "error": "Human-readable explanation", "code": "request_error" }
```

Common status codes: `400` invalid input, `401` missing/expired session or invalid credentials, `403` role/approval/origin denied, `404` resource unavailable, `409` duplicate/conflicting state, `413` body/file too large, `429` sign-in throttled, `500` unexpected server error.

### Public and authentication endpoints

| Method | Path | Access | Request | Success |
|---|---|---|---|---|
| GET | `/api/health` | Public | — | `{ "ok": true, "name": "Healix API", "database": "sqlite", "time": "ISO-8601" }` |
| POST | `/api/auth/register` | Public; patient only | `{ "name":"A User", "email":"user@example.com", "password":"At-least-10-chars" }` | `201 { "user": {"id":"…","name":"A User","email":"user@example.com","role":"patient","profile":{…}} }` and session cookie |
| POST | `/api/auth/login` | Public | `{ "email":"user@example.com", "password":"…" }` | `200 { "user": {…} }` and session cookie; pending/disabled doctors are rejected |
| POST | `/api/auth/logout` | Authenticated | `{}` | `200 { "ok": true }`; clears session cookie |
| GET | `/api/me` | Authenticated | — | `200 { "user": {…} }` |
| POST | `/api/admin/bootstrap` | Public only before first admin; setup key required | `{ "setupKey":"…", "name":"Admin", "email":"admin@example.com", "password":"14+ characters" }` | `201 { "user": {…} }` and session cookie; one-time only |

### Administrator endpoints

| Method | Path | Access | Request | Success |
|---|---|---|---|---|
| GET | `/api/admin/doctors` | Admin | — | `200 { "doctors": [{"id":"…","name":"…","status":"pending|verified|disabled",…}] }` |
| POST | `/api/admin/doctors` | Admin | `{ "name":"Dr A User", "email":"doctor@example.com", "temporaryPassword":"12+ characters", "specialty":"Cardiology", "city":"Delhi", "qualification":"MBBS, MD", "experience":5, "consultationFee":500, "licenseNumber":"REG-123", "verificationNote":"Checked against official register on YYYY-MM-DD" }` | `201 { "doctor": {…}, "account": {…}, "message":"Account created pending licence verification and approval." }` |
| PATCH | `/api/admin/doctors/:id/approve` | Admin | `{}` | `200 { "doctor": {"status":"verified","active":true,…} }` |
| PATCH | `/api/admin/doctors/:id/disable` | Admin | `{}` | `200 { "doctor": {"status":"disabled","active":false,…} }` |

### Patient endpoints

All paths in this section require a patient session.

| Method | Path | Request | Success |
|---|---|---|---|
| GET | `/api/profile` | — | `200 { "profile": {…} }` |
| PATCH | `/api/profile` | Profile fields: `phone`, `dateOfBirth`, `bloodGroup`, `city`, `emergencyContact`, `allergies`, `conditions`, `notes` | `200 { "profile": {…} }` |
| GET | `/api/doctors?q=cardio&specialty=cardiology` | Optional `q`, `specialty` query parameters | `200 { "doctors": [{…verified doctor…}] }` |
| GET | `/api/dashboard` | — | `200 { "stats": {"activeMedications":0,"upcomingAppointments":0,"savedReports":0,"dosesLoggedToday":0}, "medications":[], "appointments":[], "doctors":[] }` |
| GET | `/api/medications` | — | `200 { "medications": [{…,"takenToday":[]}] }` |
| POST | `/api/medications` | `{ "name":"Medicine", "strength":"10 mg", "dose":"1 tablet", "times":["08:00"], "instructions":"As prescribed", "startDate":"YYYY-MM-DD", "endDate":"YYYY-MM-DD" }` | `201 { "medication": {…} }` |
| POST | `/api/medications/:id/taken` | `{ "time":"08:00" }` | `201 { "log": {…} }`; duplicate same-day dose returns `409` |
| DELETE | `/api/medications/:id` | — | `200 { "ok": true }` (archives reminder) |
| GET | `/api/records` | — | `200 { "records": [{…}] }` |
| POST | `/api/records` | `{ "name":"Report", "category":"Lab", "mimeType":"application/pdf", "dataBase64":"BASE64_FILE_BYTES" }` | `201 { "record": {…} }`; PDF/JPG/PNG only, maximum 6 MB |
| GET | `/api/records/:id/download` | — | File bytes with attachment headers |
| DELETE | `/api/records/:id` | — | `200 { "ok": true }` |
| GET | `/api/record-shares` | — | `200 { "shares": [{…,"active":true,"doctor":{…},"record":{…}}] }` |
| POST | `/api/records/:id/share` | `{ "doctorId":"doctor_id", "expiryHours":24 }` (1–168 hours) | `201 { "share": {…} }` |
| PATCH | `/api/record-shares/:id/revoke` | `{}` | `200 { "ok": true }` |
| GET | `/api/appointments` | — | `200 { "appointments": [{…,"doctor":{…}}] }` |
| POST | `/api/appointments` | `{ "doctorId":"doctor_id", "date":"YYYY-MM-DD", "time":"11:00", "reason":"Consultation" }` | `201 { "appointment": {…,"status":"pending","doctor":{…}} }` |
| PATCH | `/api/appointments/:id/cancel` | `{}` | `200 { "appointment": {…,"status":"cancelled"} }` |
| GET | `/api/wellness` | — | `200 { "logs": [{…}] }` |
| POST | `/api/wellness` | `{ "waterMl":1500, "steps":4500, "calories":1800, "note":"Optional" }` | `201 { "log": {…} }` |

### Doctor endpoints

All paths require an approved and active doctor session. Doctors can access only appointments assigned to their doctor profile and reports explicitly shared with that profile.

| Method | Path | Request | Success |
|---|---|---|---|
| GET | `/api/doctor/appointments` | — | `200 { "appointments": [{…,"patient":{"name":"…","email":"…"}}] }` |
| PATCH | `/api/doctor/appointments/:id` | `{ "status":"confirmed" }`, `declined` or `completed` | `200 { "appointment": {…} }` |
| GET | `/api/doctor/shared-records` | — | `200 { "sharedRecords": [{…,"patient":{…},"record":{…}}] }` |
| GET | `/api/doctor/shared-records/:shareId/download` | — | File bytes while share remains valid and unrevoked |


## Project structure

```text
Healix-main/
├── public/                 # Browser frontend
│   ├── app.js
│   ├── index.html
│   └── styles.css
├── test/                   # Automated tests
│   └── smoke.test.js
├── data/                   # Runtime SQLite database (ignored by Git)
├── uploads/                # Runtime uploaded files (ignored by Git)
├── server.js               # HTTP server, API, auth and persistence
├── package.json
├── .env.example
├── .gitignore
└── README.md
```

## Security and operational limitations

- Passwords use Node.js `scrypt`; session tokens are random and only their SHA-256 hashes are stored.
- Sessions use an HttpOnly, SameSite cookie; production mode adds the Secure flag.
- Mutating browser requests are checked for same-origin requests; security headers and sign-in throttling are enabled.
- SQLite foreign keys and WAL are enabled. Uploads are restricted to PDF/JPG/PNG and checked against file signatures.
- Administrator setup is one-time and requires an environment secret. Never commit `.env`, database files, uploaded documents, passwords or API tokens.
- Clinician verification is a human administrative process; the application does not query official registration databases.
- This academic application is not production-ready for real patient records. A real deployment needs an independent security/privacy assessment, HTTPS, CSRF strategy appropriate to deployment, persistent distributed rate limiting, secure secret storage, backup/restore drills, audit retention controls, incident response, clinical governance and applicable Indian data-protection/regulatory review.

## Contributors

Add all team members and their actual contributions before submission.

---

**Healix — Healthcare organisation with people at the centre.**
