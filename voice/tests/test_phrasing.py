import unittest

from akoste_voice.phrasing import ELLIPSIS_PAUSE, PARAGRAPH_PAUSE, TITLE_PAUSE, Piece, phrasing


class Phrasing(unittest.TestCase):
    """The pieces the voice says, with the player's pauses (ADR 239)."""

    def test_the_title_then_each_paragraph_cut_after_an_ellipsis(self) -> None:
        text = "Le donjon.\nLevez les yeux… Voyez-vous les arcades ?\nAu quinzième siècle... un château."
        self.assertEqual(
            phrasing(text),
            [
                Piece("Le donjon.", TITLE_PAUSE),
                Piece("Levez les yeux…", ELLIPSIS_PAUSE),
                Piece("Voyez-vous les arcades ?", PARAGRAPH_PAUSE),
                Piece("Au quinzième siècle...", ELLIPSIS_PAUSE),
                Piece("un château.", PARAGRAPH_PAUSE),
            ],
        )

    def test_a_text_of_one_line_is_a_paragraph_and_blank_lines_say_nothing(self) -> None:
        self.assertEqual(phrasing("\n  Bonjour.  \n\n"), [Piece("Bonjour.", PARAGRAPH_PAUSE)])
        self.assertEqual(phrasing(" \n "), [])


if __name__ == "__main__":
    unittest.main()
