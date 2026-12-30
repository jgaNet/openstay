"""What a narration says, in the pieces the voice says one after the other, as the player reads them (ADR 239).

The API sends a step's text as the guide tells it: its title on the first line, then its narration, a paragraph a line. The title is
followed by a short pause, each paragraph by a longer one, and a paragraph is cut again after an ellipsis (« … » or « ... »), where
the pause is the longest: the same pauses the device's voice makes in the player, so that both voices tell a step alike.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

#: The pauses after a piece, in seconds: those of the player (web/src/lib/narration.ts).
TITLE_PAUSE = 0.5
PARAGRAPH_PAUSE = 0.7
ELLIPSIS_PAUSE = 1.0

_ELLIPSIS = re.compile(r"(?:(?<=…)|(?<=\.\.\.))\s+")


@dataclass(frozen=True)
class Piece:
    text: str
    pause: float


def phrasing(text: str) -> list[Piece]:
    """The pieces of the text, each with the pause that follows it; none for a text that says nothing."""
    lines = [line.strip() for line in text.splitlines()]
    lines = [line for line in lines if line]
    pieces: list[Piece] = []
    for index, line in enumerate(lines):
        if index == 0 and len(lines) > 1:
            pieces.append(Piece(line, TITLE_PAUSE))
            continue
        parts = [part.strip() for part in _ELLIPSIS.split(line)]
        parts = [part for part in parts if part]
        for k, part in enumerate(parts):
            pieces.append(Piece(part, ELLIPSIS_PAUSE if k < len(parts) - 1 else PARAGRAPH_PAUSE))
    return pieces
