# Team 2 backend setup

## Supabase and roles

Apply [the migration](../supabase/migrations/202612150001_dosebridge.sql) through the Supabase SQL editor or CLI. Provision separate fictional patient, caregiver and reviewer users in Supabase Auth. Set reviewer app metadata to `{"dosebridge_role":"reviewer"}` with the Auth Admin API. The reviewer role simulates professional review for the hackathon.

Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and server-only `SUPABASE_SECRET_KEY` in the server environment. The app uses Supabase password authentication and puts its short-lived access token in a same-site HTTP-only cookie. Sign in again when the token expires. Hosted builds require Supabase. A single server worker serializes updates by patient. The database stores a private medication aggregate per Auth user. PostgREST access is revoked from browser roles, with authorization enforced by the server on each request. Use one application instance with this storage design.

1. The patient signs in, then grants the caregiver and reviewer access in the support panel with their Supabase Auth user IDs.
2. The caregiver or reviewer signs in using their own credentials plus the patient's Auth user ID. The caregiver can submit prescriptions. The reviewer needs both the patient grant and the server-managed reviewer role to approve. The patient can revoke either grant.
3. Upload a fictional photo or PDF. Gemini extracts structured fields and flags gaps. Compare the draft against the source and the active plan before attesting. DoseBridge archives reviewed prescriptions and previous plan versions. `GET /api/versions` returns row-level differences.

The startup loader reads private records so reminders work after a restart. Use the dose and package APIs with the active plan version. Package matching checks the printed name and verified strength where present. It refuses uncertain results. Mapping still requires explicit confirmation. Record registered barcode values or generate an optional personal identifier via `personalQr: true` when mapping. Encode the returned `personalCode` as the payload of a personal QR label. An existing identifier can look up a known mapping, while an unregistered identifier does not override Gemini and human confirmation.

## Adaption training and evaluation

```text
node --env-file-if-exists=.env training/adaption.mjs evaluate
node --env-file-if-exists=.env training/adaption.mjs train
node --env-file-if-exists=.env training/adaption.mjs status
node --env-file-if-exists=.env training/adaption.mjs download
node --env-file-if-exists=.env training/adaption.mjs evaluate --model
```

Training uploads only the labelled synthetic training split. A separate set of 18 hand-authored cases stays local. The evaluator scores pass judgment, barrier classification, and recovery selection against the rules baseline. These are engineering examples and haven't been independently reviewed by a clinician. Review the labels before starting a paid Adaption run.

After AutoScientist succeeds, serve the downloaded checkpoint with a compatible OpenAI chat-completions endpoint. For a LoRA checkpoint, use the run's base model and adapter together. Set `TRAINED_MODEL_URL` to the full chat-completions URL and set the served model name in `TRAINED_MODEL_NAME`. Add endpoint credentials in `TRAINED_MODEL_KEY` if required. The app otherwise uses the configured Adaption Responses model, or explicitly identified rules. Record the AutoScientist run ID, dataset hash, checkpoint-serving configuration and held-out scores for the presentation. Local evidence is generated under `data/adaption/`, which is Git-ignored. Model inference errors fall back to the deterministic rules and are tagged as degraded.

The credential-free baseline scored 14/18 for pass judgment and 9/18 each for barrier and recovery. No actual AutoScientist training or trained-checkpoint inference was run in this workspace because service credentials and a serving endpoint were unavailable.

## Notifications and voice tools

The worker creates reminder, follow-up, authorized escalation and second follow-up events at 0, 15, 30 and 60 minutes. It stores explicit reported intake separately from explicit reported missed events. Unconfirmed events stay unconfirmed. A caregiver relay can deliver dose escalations and human assistance requests. Store the relay secret only on the server.

Optional telephone reminders require a separate ElevenLabs reminder agent, provisioned Twilio number, a single controlled test phone number and the matching `REMINDER_PATIENT_ID`. The patient must consent via `POST /api/telephony`. Configure the reminder agent to ask the patient to open DoseBridge for their scheduled check-in, with no medication details in the call. DoseBridge records that an outbound request was accepted, failed, or returned an uncertain outcome. It does not retry an uncertain request or interpret a call as ingestion.

Use the [ElevenLabs setup](eleven-agent.md) for the realtime tool session. `GET /api/routine` compiles localized instructions for mapped packages, verification data, rehearsal dimensions, assistance and event lists from the active plan. The agent uses the same package, teach-back, intake, and human support endpoints available to the patient. Provider keys are server-side.

[Supabase Auth](https://supabase.com/docs/guides/auth/architecture) · [Adaption training API](https://docs.adaptionlabs.ai/api/resources/autoscientist) · [ElevenLabs Twilio call API](https://elevenlabs.io/docs/eleven-agents/api-reference/integrations/twilio/outbound-call)
