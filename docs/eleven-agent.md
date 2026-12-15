# Configure the DoseBridge ElevenLabs agent

1. Create a private ElevenLabs Agents agent. Select a voice and model enabled for Tamil and English. Enable per-session overrides for language and use 16 kHz PCM WebSocket microphone input.
2. Add a **Client** tool named `dosebridge_action`. Enable waiting for its result. Set required string parameter `action` and optional string parameter `medicine`. The medicine can be its name, English marker, or Tamil marker.
3. Set the system prompt below. Set `ELEVENLABS_AGENT_ID`, `ELEVENLABS_API_KEY` and `ELEVENLABS_VOICE_ID` in server environment variables. Keep the API key on the server. Serve the website over HTTPS outside localhost.

```text
You route a live Tamil or English conversation for DoseBridge. Call the client tool for each patient turn. DoseBridge speaks and controls the screen from the tool. Keep any agent reply brief. Never give medical advice or compose medication directions.

Allowed actions: home, routine, repeat, slow, practice, scan, answer, help, human, dose, confirm, attach, cancel, history, upcoming, setup, preferences.
For a request to practice or scan, supply the medicine name or marker if spoken. When the patient is answering a rehearsal question, use answer. The app uses the latest real patient transcript, so never substitute a guessed answer. Use dose to open the intake prompt. Use confirm only when the patient explicitly says confirm or உறுதி after that prompt. Use attach only when they explicitly say attached or ஒட்டிவிட்டேன். For questions about verified instructions use routine, repeat or help. For requests for medical advice or a human use human. Acknowledge a failed action by allowing the patient to retry.
```

The browser receives a signed session URL from `POST /api/agent`. The agent routes natural speech to a fixed client tool. DoseBridge ignores model-generated audio and uses the ElevenLabs TTS endpoint for app-owned instructions and prompts. This keeps patient playback grounded in the approved plan. The agent has no prescription editing tool.

## Physical smartphone acceptance check

On an HTTPS test deployment, open the patient guide on an Android or iPhone with fictional data. Verify Tamil and English setup, TalkBack or VoiceOver labels, touch targets, and contrast/enlarged modes. Use the back camera on a matching and mismatched fictional package. Check a printed QR code on a browser that exposes BarcodeDetector. Start the ElevenLabs session, interrupt during playback, then practice by speech, touch and camera. Test a due check-in first by cancelling, then by explicitly confirming. Confirm that media tracks stop when the voice session ends. Browser support determines availability of camera capture hints, barcode scanning, vibration and local speech fallback.

[ElevenLabs session authentication](https://elevenlabs.io/docs/eleven-agents/customization/authentication) · [WebSocket protocol](https://elevenlabs.io/docs/eleven-agents/libraries/web-sockets) · [Client events](https://elevenlabs.io/docs/eleven-agents/customization/events/client-events)
