"""The voice itself: Kokoro (kokoro-onnx), on the CPU, its French and one of its English voices, encoded as MP3 (ADR 240)."""

from __future__ import annotations

import lameenc
import numpy as np
from kokoro_onnx import Kokoro

from .phrasing import Piece

#: The voice and the phonemes of each language the voice speaks: Kokoro's one French voice, and one of its English ones.
VOICES = {"fr": ("ff_siwis", "fr-fr"), "en": ("af_heart", "en-us")}
#: A little slower than Kokoro's own pace: a guide is listened to while walking.
SPEED = 0.95
BITRATE = 96


class KokoroVoice:
    languages = frozenset(VOICES)

    def __init__(self, model: str, voices: str) -> None:
        self._kokoro = Kokoro(model, voices)

    def say(self, pieces: list[Piece], language: str) -> tuple[bytes, float]:
        voice, lang = VOICES[language]
        parts: list[np.ndarray] = []
        rate = 24000
        for piece in pieces:
            samples, rate = self._kokoro.create(piece.text, voice=voice, speed=SPEED, lang=lang)
            parts += [samples, np.zeros(int(rate * piece.pause), dtype=samples.dtype)]
        # The last pause is silence nobody waits for.
        sound = np.concatenate(parts[:-1])
        return mp3(sound, rate), len(sound) / rate


def mp3(samples: np.ndarray, rate: int) -> bytes:
    encoder = lameenc.Encoder()
    encoder.set_bit_rate(BITRATE)
    encoder.set_in_sample_rate(rate)
    encoder.set_channels(1)
    encoder.set_quality(2)
    pcm = (np.clip(samples, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    return bytes(encoder.encode(pcm) + encoder.flush())
