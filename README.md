# DoseBridge

DoseBridge is a voice-first medication rehearsal and check-in prototype for UNSCRIPTED 2026 Track 02. Use the fictional prescription and packages supplied with the app.

## Run locally

Use Node.js 22 or later. The app has no npm dependencies.

```sh
npm start
npm test
```

Open [DoseBridge locally](http://localhost:3000). The patient guide uses pictograms and screen reader names. Open the gear for voice-guided accessibility setup. The plus button opens the conventional prescription forms. Select **Load demo prescription**, enter a fictional reviewer and attest after comparing the source. Set the verified start date, approve, then match each mock package and confirm either a raised or visual marker. For English demo teach-back, say “circle”, “one”, and “eight AM” for Lumora, or use the visual answer choices. Recognition and playback in demo mode depend on browser support and installed voices. Tamil is the initial language.

Once a mapped dose is due, choose **Report taken** and then **Confirm report**, or say “dose” and then “confirm”. Reports are patient attestations. The server creates reminder, follow-up and escalation events at 0, 15 and 30 minutes after the due time. Escalation requires active caregiver authorization. Load **Demo change** to repeat extraction and review with a changed dose. Approval creates a new version and resets mapping and rehearsal.

## Enable the connected workflow

Copy `.env.example` to `.env` and supply the three services' credentials. Keep demo mode enabled if you want fixture shortcuts to call the configured services. Use the printable fictional materials in setup to exercise actual photo extraction and package recognition.

1. Gemini reads a fictional prescription or package photo. Its extraction appears as an editable draft with the original source. A human compares and attests to the complete instructions, including the start date. After approval, Gemini reads the name on each package. A recognized name must match the verified plan before the patient confirms attachment of a raised marker.
2. Configure the private [ElevenLabs agent](docs/eleven-agent.md) for a live, tool-driven conversation. DoseBridge plays verified templates via ElevenLabs TTS. Without an agent ID the microphone uses single-turn ElevenLabs Scribe where configured. The camera tool focuses the capture control for the requested package. The browser still owns permissions and capture.
3. Each spoken rehearsal answer is sent to Adaption with the expected dimension and recent attempt outcomes. The specialized prompt classifies the answer and selects an allowlisted communication strategy. Set `ADAPTION_MODEL=stack/<slug>` to use a dedicated Adaption stack. The default uses a hosted model with the rubric in the repository. DoseBridge speaks the selected template using the same verified plan. Three demonstrated dimensions complete rehearsal. A failed attempt returns focused guidance and another attempt.
4. A timer persists due events while the server runs. The patient page speaks active alerts after voice has been used. Authorized caregiver alerts appear in setup and can also be delivered to the configured HTTPS relay with an idempotency key. The relay must route the supplied recipient ID to the caregiver and handle duplicates. Configure it for alerts outside the patient's session.

Provider references: [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output), [Adaption Responses API](https://docs.adaptionlabs.ai/api/resources/responses/methods/create), [ElevenLabs realtime transcription](https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime), [ElevenLabs speech models](https://elevenlabs.io/docs/overview/models).

## Host the prototype

Deploy the Dockerfile or run `npm start`. In hosted mode, configure Supabase and set `DEMO_MODE=false`. See the [Team 2 backend guide](docs/backend.md) for account delegation, migration, live services, and Adaption training and evaluation. Serve behind HTTPS for microphone and camera access. Use one running application instance. The demo without Supabase stores records at `DATA_DIR` (container default `/app/data`). Spoken in-app reminders require the patient page to be open. The server schedules follow-up and escalation independently. The prototype uses a fixed UTC offset per course and supports one to six uniquely named medicines, whole tablets or capsules, explicit clock times, and whole-day durations. Use fictional prescriptions completely expressible in this format.

## Shared team integration

The [API contract](API.md) defines the common types and transitions. Keep provider adapters on the server. The two implementation teams can branch from `main`, open focused draft pull requests, and use GitHub CI to check the shared workflow before merging. Update the contract and cross-flow test in the same PR for any schema change. Keep keys and local data out of Git.
