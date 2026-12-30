import unittest

from akoste_voice.reading import cardinal, ordinal, read_aloud, roman


class Reading(unittest.TestCase):
    """A guide's numbers, written for the ear before the voice says them."""

    def test_roman_numerals(self) -> None:
        self.assertEqual([roman(t) for t in ["X", "XIV", "XVIII", "MCMXC", "IIII", "XM", ""]], [10, 14, 18, 1990, None, None, None])

    def test_french_words(self) -> None:
        cases = {1: "un", 17: "dix-sept", 21: "vingt et un", 71: "soixante et onze", 80: "quatre-vingts", 81: "quatre-vingt-un",
                 91: "quatre-vingt-onze", 200: "deux cents", 210: "deux cent dix", 1689: "mille six cent quatre-vingt-neuf"}
        for n, words in cases.items():
            self.assertEqual(cardinal(n), words, n)
        ordinals = {2: "deuxième", 5: "cinquième", 9: "neuvième", 10: "dixième", 11: "onzième", 18: "dix-huitième",
                    21: "vingt et unième", 80: "quatre-vingtième", 100: "centième", 1000: "millième"}
        for n, words in ordinals.items():
            self.assertEqual(ordinal(n), words, n)

    def test_french_ordinals_and_rulers(self) -> None:
        cases = {
            "Au Xe siècle, puis au XVIIIe siècle.": "Au dixième siècle, puis au dix-huitième siècle.",
            "Du 12e au 18ème siècle": "Du douzième au dix-huitième siècle",
            "Les XVe et XVIes siècles": "Les quinzième et seizièmes siècles",
            "François Ier et la 1re pierre, au 1er étage": "François premier et la première pierre, au premier étage",
            "Louis XIV reçut Napoléon III et Charles V.": "Louis 14 reçut Napoléon 3 et Charles 5.",
            "le XIXᵉ siècle": "le dix-neuvième siècle",
        }
        for written, heard in cases.items():
            self.assertEqual(read_aloud(written, "fr"), heard)

    def test_french_leaves_alone_what_is_no_numeral(self) -> None:
        for text in ["Il voit la tour.", "Vitamine C", "La salle D", "Elle a dit oui, et Marie I aussi", "Le CIC et la MDC", "10 euros", "Les mes ces De Le Me", "Ce lieu, De Gaulle"]:
            self.assertEqual(read_aloud(text, "fr"), text)

    def test_english(self) -> None:
        self.assertEqual(read_aloud("Louis XIV built it in the XVIIth century.", "en"), "Louis the 14th built it in the 17th century.")
        self.assertEqual(read_aloud("Then I saw it.", "en"), "Then I saw it.")
        self.assertEqual(read_aloud("Xe siècle", "de"), "Xe siècle")


if __name__ == "__main__":
    unittest.main()
