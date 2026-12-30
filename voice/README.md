# The voice

A deployable of its own (ADR 240), built from this directory beside the API's image and released with it: it says a visit
guide's narrations with [Kokoro](https://github.com/thewh1teagle/kokoro-onnx), in French (`ff_siwis`) and English
(`af_heart`), and answers the API alone, inside the cluster. It is written in Python because Kokoro's French phonemes are
espeak-ng's, which its Python package carries and no JavaScript one does.

It is not a context: it holds no rule and keeps nothing. Trips asks it through its port `INarrationVoice`
(`HttpNarrationVoice`), from the sweep `VoiceVisitGuides`, and keeps what it answers.

```
POST /narrations  {"text": "Le donjon.\nLevez les yeux… Voyez-vous ?", "language": "fr"}
  → 200 audio/mpeg, x-narration-seconds: 5.04
  → 422 LanguageNotSpoken | TextTooLong | NothingToSay, 400 InvalidBody, 503 NotReady
GET /ready        200 once the model is loaded, 503 before
GET /health       200 while the process lives
```

The text is the title on its first line, then a paragraph a line; it is said in the player's pieces and pauses
(`akoste_voice/phrasing.py`, the same as `web/src/lib/narration.ts`).

```bash
python3 -m unittest discover -s tests -t .     # the tests, with the standard library alone
docker build -t akoste-voice voice             # the image, the model in it (checked against its checksum)
```
