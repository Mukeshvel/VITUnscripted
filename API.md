# DoseBridge API contract

Requests and responses use JSON except audio. The server issues a same-site HTTP-only session cookie. Always use the current plan version for actions on verified instructions. Successful mutations return the state snapshot, plus action-specific fields where indicated. Errors use `{error: string}` and an HTTP error status.

## Shared types

```ts
type Language = 'en' | 'ta';
type Source = 'patient' | 'caregiver' | 'professional';
type Medicine = {
  name: string;
  count: number;       // Positive integer
  unit: 'tablet' | 'capsule';
  times: string[];     // 24-hour HH:mm, unique
  days: number;        // Positive integer
  meal?: 'before' | 'with' | 'after';
  strength?: string;
  frequency?: string;
  route?: string;
  administration?: {en: string; ta: string}; // Both wordings reviewed
};
type Draft = {
  id: string;
  source: Source;
  rows: unknown[];     // Unverified extraction, may be incomplete
  issues: string[];
  provider: 'gemini' | 'fixture';
  original: {text: string} | {image: {mimeType: string; data: string}} | {document: {mimeType: 'application/pdf'; data: string}};
};
type Plan = {
  version: string;
  draftId: string;
  reviewer: string;
  approvedAt: number;  // Unix milliseconds
  start: number;       // Local start-day midnight as Unix milliseconds
  offset: number;      // Minutes west of UTC, fixed for the plan
  rows: Medicine[];   // Canonical name order
};
type Scan = {id: string; version: string; index: number; match: boolean; label: string | null; provider: 'gemini' | 'fixture' | 'registered'};
type Attempt = {
  index: number;
  dimension: 'medicine' | 'amount' | 'time' | 'administration';
  passed: boolean;
  strategy: 'repeat' | 'isolate' | 'tactile';
  provider: 'adaption' | 'adaption-checkpoint' | 'rules';
  barrier: string;
  recovery: string;
  safetyOverride: boolean;
  degraded: boolean;
  at: number;
};
type Dose = {id: string; index: number; at: number; reportedAt: number | null;
  status: 'unconfirmed' | 'reported-taken' | 'reported-missed'};
```

The state snapshot includes `draft`, `plan`, `mapping` keyed by zero-based medicine index, `attempts`, `intake` keyed by event ID, `due`, `notices`, `caregiver` (boolean), `changed` (boolean), `demo`, `providers`, and `metrics`. Each mapping includes `mark` and `confirmedAt`. Each notice contains `id`, `kind` (reminder, followup, escalation), `event`, `createdAt`, `recipient` and optional `sentAt`. Metrics count recorded attempts, passed attempts, reported doses and escalations in the session. Attempts reset on a new plan.

| Method and path | Body or result |
| --- | --- |
| GET /api/config | `{hosted, demo}`; no credentials |
| POST /api/login | `{email,password,patientId?}`; Supabase-only, returns account ID and HTTP-only session cookie |
| POST /api/logout | Empty object; clears hosted session cookies |
| POST /api/grant | `{userId,role,allow}`; patient delegates or revokes caregiver or reviewer access |
| GET /api/state | State snapshot |
| GET /api/routine | `version` and optional `lang` query; verified medicine, mapped instructions, rehearsal dimensions, and events |
| GET /api/versions | Active plan, previous plans and row-level changes |
| GET /api/prescriptions | Patient or reviewer archive of submitted source records |
| POST /api/profile | `{lang, setup, vision, reading, hearing, numbers, mode, duration, interaction}` |
| POST /api/draft | `{source, key?, text?, image?, document?, fixture?}`; fixture is original or change in demo mode |
| POST /api/verify | `{draftId, rows, reviewer, key?, attest: true, startDate, offset, restart?}`; startDate is local YYYY-MM-DD |
| POST /api/package | `{version, index, text?, image?, barcode?, personalCode?, fixture?}`; scan reports matched, mismatch or unknown |
| POST /api/map | `{version, scanId, attached: true, tactile?, personalQr?}`; personalQr issues an opaque identifier for a custom label |
| GET /api/package/photo/:index | Registered package image for the current session and plan `version` query |
| POST /api/teach | `{version, index, dimension, answer?, failure?}`; returns `attempt`; failure is no-speech, capture-failed, or needs-help |
| POST /api/intake | `{version, id, confirm: true}`; repeated reports are idempotent |
| POST /api/missed | `{version,id,confirm:true}`; requires explicit patient report for an unconfirmed due dose |
| POST /api/assistance | `{reason}`; package, rehearsal, medical-question or general |
| POST /api/caregiver | `{authorize: true, label}` or `{authorize: false}` |
| POST /api/telephony | `{consent: boolean}`; provisioned test patient only |
| POST /api/listen | Empty object; returns a short-lived ElevenLabs realtime token |
| POST /api/agent | Empty object; returns `{signed_url}` for a private ElevenLabs session |
| POST /api/speak | `{text, lang, slow?}`; returns MP3 audio |

Additional state fields include the eight next `upcoming` doses within seven days, completed `history` entries that survive plan revisions, a nullable `profile`, and per-medicine `assistance` values `full`, `partial`, or `independent`. A mapping can include a same-session `photo` URL, `barcode` and `tactile` flag. Older sessions may have no historical dose details until a new report.

New drafts never change the active plan. Approving changed instructions or explicitly renewing an identical plan creates a new version and clears mappings and attempts. Stale-version mutations return 409. The service calculates notification times and intake state against the approved schedule. The caregiver relay receives `{id, recipient, scheduledAt, status: "unconfirmed"}` with a matching `Idempotency-Key` header.
