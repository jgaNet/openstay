import json
import threading
import unittest
import urllib.error
import urllib.request

from akoste_voice.phrasing import Piece
from akoste_voice.server import MAX_TEXT, Narrator, serve


class FakeVoice:
    """Says each piece as its text, a second each: what the server does with the voice, not Kokoro."""

    languages = frozenset({"fr", "en"})

    def __init__(self) -> None:
        self.said: list[tuple[list[Piece], str]] = []

    def say(self, pieces: list[Piece], language: str) -> tuple[bytes, float]:
        self.said.append((pieces, language))
        return "|".join(p.text for p in pieces).encode(), float(len(pieces))


class Server(unittest.TestCase):
    """The voice's HTTP answers (ADR 240), on a server of its own on a free port."""

    def setUp(self) -> None:
        self.narrator = Narrator()
        self.server = serve(self.narrator, "127.0.0.1", 0)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def ask(self, path: str, body: object | None = None) -> tuple[int, dict[str, str], bytes]:
        data = None if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode())
        request = urllib.request.Request(self.url + path, data=data, method="POST" if data is not None else "GET")
        try:
            with urllib.request.urlopen(request) as response:
                return response.status, dict(response.headers), response.read()
        except urllib.error.HTTPError as error:
            return error.code, dict(error.headers), error.read()

    def test_not_ready_until_the_model_is_loaded(self) -> None:
        self.assertEqual(self.ask("/health")[0], 200)
        self.assertEqual(self.ask("/ready")[0], 503)
        status, _, body = self.ask("/narrations", {"text": "Bonjour.", "language": "fr"})
        self.assertEqual((status, json.loads(body)["error"]), (503, "NotReady"))
        self.narrator.loaded(FakeVoice())
        self.assertEqual(self.ask("/ready")[0], 200)

    def test_says_the_narration_in_its_pieces_and_answers_the_mp3_and_its_length(self) -> None:
        voice = FakeVoice()
        self.narrator.loaded(voice)
        status, headers, body = self.ask("/narrations", {"text": "Le donjon.\nLevez les yeux… Voyez !", "language": "fr-FR"})
        self.assertEqual(status, 200)
        self.assertEqual(headers["content-type"], "audio/mpeg")
        self.assertEqual(headers["x-narration-seconds"], "3.00")
        self.assertEqual(body, "Le donjon.|Levez les yeux…|Voyez !".encode())
        self.assertEqual(voice.said[0][1], "fr")

    def test_refuses_what_it_cannot_say(self) -> None:
        self.narrator.loaded(FakeVoice())
        cases = [
            ({"text": "Guten Tag.", "language": "de"}, 422, "LanguageNotSpoken"),
            ({"text": "x" * (MAX_TEXT + 1), "language": "fr"}, 422, "TextTooLong"),
            ({"text": "  \n ", "language": "fr"}, 422, "NothingToSay"),
            ({"text": 3, "language": "fr"}, 400, "InvalidBody"),
            ({"language": "fr"}, 400, "InvalidBody"),
            (b"not json", 400, "InvalidBody"),
        ]
        for body, status, name in cases:
            with self.subTest(name=name, body=str(body)[:40]):
                answered, _, payload = self.ask("/narrations", body)
                self.assertEqual((answered, json.loads(payload)["error"]), (status, name))

    def test_a_voice_that_fails_answers_500_and_keeps_serving(self) -> None:
        class Broken(FakeVoice):
            def say(self, pieces: list[Piece], language: str) -> tuple[bytes, float]:
                raise RuntimeError("onnx")

        self.narrator.loaded(Broken())
        self.assertEqual(self.ask("/narrations", {"text": "Bonjour.", "language": "fr"})[0], 500)
        self.assertEqual(self.ask("/health")[0], 200)


if __name__ == "__main__":
    unittest.main()
