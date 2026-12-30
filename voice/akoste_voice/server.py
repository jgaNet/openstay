"""The voice's HTTP server (ADR 240): it answers the API inside the cluster, and nothing else.

- ``POST /narrations`` with ``{"text": …, "language": …}`` answers the narration said aloud, as ``audio/mpeg``, and how long it
  lasts in ``x-narration-seconds``. A language the voice does not speak, or a text that says nothing or is too long, is a 422 the
  API does not ask again; a voice not ready yet is a 503, asked again later.
- ``GET /ready`` answers 200 once the model is loaded, 503 before: the cluster sends no request to a voice not ready.
- ``GET /health`` answers 200 while the process lives.

The voice reads no database, no outbox and no bus: it says what it is asked, one narration at a time, and keeps nothing.
"""

from __future__ import annotations

import json
import logging
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Protocol

from .phrasing import Piece, phrasing
from .reading import read_aloud

#: The longest text the voice says in one narration: a long step, well beyond what a guide's step holds.
MAX_TEXT = 8000
MAX_BODY = 64 * 1024

log = logging.getLogger("akoste_voice")


class Voice(Protocol):
    """What says the pieces aloud: the MP3 and how many seconds it lasts. ``languages`` are the primary languages it speaks."""

    languages: frozenset[str]

    def say(self, pieces: list[Piece], language: str) -> tuple[bytes, float]: ...


class Narrator:
    """The voice once it is loaded, one narration at a time: a narration is CPU-bound, and two at once would only be slower."""

    def __init__(self) -> None:
        self._voice: Voice | None = None
        self._lock = threading.Lock()

    @property
    def ready(self) -> bool:
        return self._voice is not None

    def loaded(self, voice: Voice) -> None:
        self._voice = voice

    def say(self, text: str, language: str) -> tuple[int, dict[str, str], bytes]:
        voice = self._voice
        if voice is None:
            return _refused(HTTPStatus.SERVICE_UNAVAILABLE, "NotReady", "the voice is still loading")
        primary = language.split("-")[0].lower()
        if primary not in voice.languages:
            return _refused(HTTPStatus.UNPROCESSABLE_ENTITY, "LanguageNotSpoken", f"the voice does not speak {language!r}")
        if len(text) > MAX_TEXT:
            return _refused(HTTPStatus.UNPROCESSABLE_ENTITY, "TextTooLong", f"at most {MAX_TEXT} characters")
        pieces = phrasing(read_aloud(text, primary))
        if not pieces:
            return _refused(HTTPStatus.UNPROCESSABLE_ENTITY, "NothingToSay", "the text says nothing")
        with self._lock:
            sound, seconds = voice.say(pieces, primary)
        return HTTPStatus.OK, {"content-type": "audio/mpeg", "x-narration-seconds": f"{seconds:.2f}"}, sound


def _refused(status: HTTPStatus, name: str, message: str) -> tuple[int, dict[str, str], bytes]:
    body = json.dumps({"error": name, "message": message}).encode()
    return status, {"content-type": "application/json"}, body


def handler_for(narrator: Narrator) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        server_version = "akoste-voice"
        sys_version = ""

        def do_GET(self) -> None:  # noqa: N802 (the standard library's name)
            if self.path == "/health":
                self._answer(HTTPStatus.OK, {"content-type": "text/plain"}, b"ok")
            elif self.path == "/ready":
                status = HTTPStatus.OK if narrator.ready else HTTPStatus.SERVICE_UNAVAILABLE
                self._answer(status, {"content-type": "text/plain"}, b"ready" if narrator.ready else b"loading")
            else:
                self._answer(*_refused(HTTPStatus.NOT_FOUND, "NotFound", "no such route"))

        def do_POST(self) -> None:  # noqa: N802
            if self.path != "/narrations":
                return self._answer(*_refused(HTTPStatus.NOT_FOUND, "NotFound", "no such route"))
            length = int(self.headers.get("content-length") or 0)
            if length <= 0 or length > MAX_BODY:
                return self._answer(*_refused(HTTPStatus.BAD_REQUEST, "InvalidBody", "a JSON body of at most 64 KiB"))
            try:
                body = json.loads(self.rfile.read(length))
                text, language = body["text"], body["language"]
                if not isinstance(text, str) or not isinstance(language, str):
                    raise TypeError("text and language are strings")
            except (ValueError, KeyError, TypeError) as error:
                return self._answer(*_refused(HTTPStatus.BAD_REQUEST, "InvalidBody", str(error)))
            try:
                self._answer(*narrator.say(text, language))
            except Exception:  # a crash of the model is the voice's, never the caller's to read
                log.exception("the narration could not be said")
                self._answer(*_refused(HTTPStatus.INTERNAL_SERVER_ERROR, "VoiceFailed", "the narration could not be said"))

        def _answer(self, status: int, headers: dict[str, str], body: bytes) -> None:
            self.send_response(status)
            for name, value in headers.items():
                self.send_header(name, value)
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: object) -> None:  # noqa: A002
            log.info("%s %s", self.address_string(), format % args)

    return Handler


def serve(narrator: Narrator, host: str, port: int) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host, port), handler_for(narrator))
