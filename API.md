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
  administration?: {en: string; ta: string}; // Both wordings reviewed
};
type Draft = {
  id: string;
  source: Source;
  rows: unknown[];     // Unverified extraction, may be incomplete
  issues: string[];
  provider: 'gemini' | 'fixture';
  original: {text: string} | {image: {mimeType: string; data: string}};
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
  provider: 'adaption' | 'fixture';
  at: number;
};
type Dose = {id: string; index: number; at: number; reportedAt: number | null};
```

The state snapshot includes `draft`, `plan`, `mapping` keyed by zero-based medicine index, `attempts`, `intake` keyed by event ID, `due`, `notices`, `caregiver` (boolean), `changed` (boolean), `demo`, `providers`, and `metrics`. Each mapping includes `mark` and `confirmedAt`. Each notice contains `id`, `kind` (reminder, followup, escalation), `event`, `createdAt`, `recipient` and optional `sentAt`. Metrics count recorded attempts, passed attempts, reported doses and escalations in the session. Attempts reset on a new plan.

| Method and path | Body or result |
| --- | --- |
| GET /api/state | State snapshot |
| POST /api/profile | `{lang, setup, vision, reading, hearing, numbers, mode, duration, interaction}` |
| POST /api/draft | `{source, key?, text?, image?, fixture?}`; fixture is original or change in demo mode |
| POST /api/verify | `{draftId, rows, reviewer, key?, attest: true, startDate, offset, restart?}`; startDate is local YYYY-MM-DD |
| POST /api/package | `{version, index, text?, image?, barcode?, fixture?}`; returns `scan`; a new barcode needs a matched image or fixture before registration |
| POST /api/map | `{version, scanId, attached: true, tactile?}`; false selects a visual-only marker |
| GET /api/package/photo/:index | Registered package image for the current session and plan `version` query |
| POST /api/teach | `{version, index, dimension, answer?, failure?}`; returns `attempt`; failure is no-speech, capture-failed, or needs-help |
| POST /api/intake | `{version, id, confirm: true}`; repeated reports are idempotent |
| POST /api/caregiver | `{authorize: true, label}` or `{authorize: false}` |
| POST /api/listen | Empty object; returns a short-lived ElevenLabs realtime token |
| POST /api/agent | Empty object; returns `{signed_url}` for a private ElevenLabs session |
| POST /api/speak | `{text, lang, slow?}`; returns MP3 audio |

Additional state fields include the eight next `upcoming` doses within seven days, completed `history` entries that survive plan revisions, a nullable `profile`, and per-medicine `assistance` values `full`, `partial`, or `independent`. A mapping can include a same-session `photo` URL, `barcode` and `tactile` flag. Older sessions may have no historical dose details until a new report.

New drafts never change the active plan. Approving changed instructions or explicitly renewing an identical plan creates a new version and clears mappings and attempts. Stale-version mutations return 409. The service calculates notification times and intake state against the approved schedule. The caregiver relay receives `{id, recipient, scheduledAt, status: "unconfirmed"}` with a matching `Idempotency-Key` header.
