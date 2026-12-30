# 240. One repository, several deployables; a guide's narration is told by the server's own voice

Date: 2026-12-30. **Accepted**, by the maintainer, after listening to a step of the Fort Vauban guide read by Kokoro: « c'est mieux que
la voix du téléphone ». The maintainer chose a voice made by our own server rather than a paid provider, made by a deployment of its own
built from this same repository, « un bon exemple de monolithe modulaire ». The maintainer decided the storm `visit-guide-voice`'s
questions the same day.

## Context

A visit's guide is read aloud by the device's voice (ADR 239), and the device decides how it sounds. On many phones it sounds flat, and
two companions hear two voices. Kokoro is an open model (Kokoro-82M, Apache 2.0). It speaks French with one voice (`ff_siwis`) and English
with several. It runs on a processor with no graphics card, as ONNX: 21 seconds of a step were made in under 6 seconds, at about 250 KB a
step in MP3.

Making that sound is heavy work. The API's process asks for 0.1 of a processor and at most 1 GiB, and runs as two replicas (ADR 220).
Kokoro there would hold 300 to 500 MB and take the processor while it speaks, so requests would wait behind a narration.

That work could listen to the guide's events in a process of its own, but the processes share one outbox, and an entry is relayed by
whichever process claims it (ADR 184). A process that held only the voice would claim entries meant for the API's handlers and
acknowledge them undelivered.

## Decision

- **One repository, several deployables.** A deployable is a process with an entry point of its own, a Deployment of its own in
  `deployments/k8s`, its own command, its own resources and its own number of replicas. It is built from this repository and released
  with it, by the same pipeline, in the same pull request as the code that calls it. The application's code is one tree, held to one
  contract and tested together: a module of it is moved to another process by its wiring, never by copying it. The API stays
  `src/Bootstrap/Fastify/application.ts`, in the image built from `Dockerfile`.
- **A deployable is written in the language its work needs.** The voice is written in Python, in `voice/` at the root, with its own
  `Dockerfile` and its own tests. Kokoro's French needs the phonemes espeak-ng gives it, and only its Python runtime (kokoro-onnx) has
  them; the Node one (kokoro-js) speaks English alone. It is not a context and holds no rule of the application: it turns a text into a
  sound and nothing else, as a mailer turns a message into a mail.
- **The voice is a deployable that answers, never one that listens.** It serves the narration voice over HTTP inside the cluster only.
  It has no database, no outbox, no bus and no sweep, and nothing outside the cluster reaches it (a NetworkPolicy lets only the API's
  pods in). It loads Kokoro once at start. It is ready once the model has loaded (ADR 200), and stops cleanly at the orchestrator's
  signal. It says a text as the player reads one (ADR 239's pieces): its title, each paragraph, cut after an ellipsis, each with its
  pause.
- **Trips does not know Kokoro.** It owns a port named for what it decides, `INarrationVoice`: say this text in this language, and answer
  the sound and how long it lasts, or `NarrationVoiceUnavailable`. That is DOMAIN-NON-DETERMINISM: the voice proposes and the guide keeps
  what it answers. In the API, the adapter calls the voice's deployable. In tests, a voice made in memory answers. A server where no voice
  is configured has none, and tells the guide in the device's voice, as today: never a `5xx`.
- **The sound is kept with the photos' store** (Google Cloud Storage, as ADR 108 keeps the photos), under a key that is not guessed, and
  read at the bucket's public address. A step's sound is made for its narration as it is: changing the narration leaves the old sound
  behind and asks for a new one.
- **Made soon after the guide is saved**, by a sweep of Trips on the one clock: it finds the steps whose narration has no sound yet,
  asks the voice, keeps the sound, and the guide records it (`VisitGuideStepVoiced`). Saving answers at once, and a step is told by the
  device's voice until its sound is there. A narration the voice could not say is asked again at the next sweep, at most three times;
  then that step is left to the device's voice until its narration changes.
- **French and English**: French with Kokoro's one French voice (`ff_siwis`), English with one of its English voices. Every other
  language is left to the device's voice, and no sweep asks for it.
- **The player prefers the server's voice** whenever a step has one, in « Aujourd'hui » and in the conversation's widget. The voice
  picker still offers the device's voices, and one chosen there is kept on the device and used instead.
- **A sound no step tells any more is removed from the store**: when its step's narration changes, or its guide is removed.

## Consequences

- A guide sounds the same on every device, and better than most devices' own voices, at no cost per character and with no provider's key.
- The API's replicas never wait behind a narration. The voice's deployable is sized for Kokoro alone, and can be stopped without stopping
  the API: the guides are then told by the device's voice.
- The voice's image carries the model (about 90 MB, quantized to int8) and the API's image does not grow. Each deployable is one more
  image to build and one more Deployment to watch.
- A later heavy or isolated piece of work (an import, a model) follows the same shape: a deployable that answers, behind a port of the
  context that needs it.
- Not decided here: Kokoro's French has one voice and its English several; a better French voice, or another model, would replace the
  voice's deployable and leave the port and Trips unchanged.

## Addendum, 30 December 2026: a voice not there counts no attempt

The first deploy updated the API before the voice's deployable existed: the deployer may change the objects it holds and create
none (ADR 158), so an administrator creates a new deployable's objects once, then the deploy keeps them up to date. Meanwhile each
run counted an attempt against a step. A voice that cannot be reached, or answers that it is not ready, now counts none
(`NarrationVoiceAbsent`); only a voice asked and failing does (`NarrationVoiceUnavailable`). The attempts counted that day are
forgotten once by a migration.
