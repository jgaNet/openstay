"""How a guide's numbers are read aloud (the owner, 30 December 2026: « J'entends des chiffres romains X au lieu de 10 »).

Kokoro says what espeak-ng's phonemes give it, and those read a Roman numeral as its letters (« Xe » as « iks ») and an ordinal in
figures as a number and a letter (« 10e » as « dix e »). Before a narration is said, its ordinals are written in words (« XVIIIe
siècle », « 18e siècle » → « dix-huitième siècle », « François Ier » → « François premier ») and a ruler's or a pope's numeral in
figures (« Louis XIV » → « Louis 14 »), which the voice reads as a number. In English, a ruler's numeral is read as its ordinal in
figures (« Louis XIV » → « Louis 14th »). Anything else is left as written.
"""

from __future__ import annotations

import re

_ROMAN = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100, "D": 500, "M": 1000}
_VALID_ROMAN = re.compile(r"^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$")

_UNITS = ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize",
          "quatorze", "quinze", "seize"]
_TENS = {2: "vingt", 3: "trente", 4: "quarante", 5: "cinquante", 6: "soixante"}


def roman(token: str) -> int | None:
    """The value of a Roman numeral written in capitals, or None when it is not one."""
    if not token or not _VALID_ROMAN.match(token):
        return None
    total = 0
    for i, letter in enumerate(token):
        value = _ROMAN[letter]
        total += -value if i + 1 < len(token) and value < _ROMAN[token[i + 1]] else value
    return total


def _below_hundred(n: int) -> str:
    if n <= 16:
        return _UNITS[n]
    if n < 20:
        return f"dix-{_UNITS[n - 10]}"
    tens, unit = divmod(n, 10)
    if tens in (7, 9):
        # soixante-dix, quatre-vingt-dix: the score of the ten below, and the teen after it.
        base = "soixante" if tens == 7 else "quatre-vingt"
        rest = n - (60 if tens == 7 else 80)
        joiner = " et " if rest == 11 and tens == 7 else "-"
        return f"{base}{joiner}{_below_hundred(rest)}"
    base = "quatre-vingt" if tens == 8 else _TENS[tens]
    if unit == 0:
        return "quatre-vingts" if tens == 8 else base
    if unit == 1 and tens != 8:
        return f"{base} et un"
    return f"{base}-{_UNITS[unit]}"


def cardinal(n: int) -> str:
    """A number from 0 to 9999 in French words."""
    if n < 100:
        return _below_hundred(n)
    if n < 1000:
        hundreds, rest = divmod(n, 100)
        head = "cent" if hundreds == 1 else f"{_UNITS[hundreds]} cent{'s' if rest == 0 else ''}"
        return head if rest == 0 else f"{head} {_below_hundred(rest)}"
    thousands, rest = divmod(n, 1000)
    head = "mille" if thousands == 1 else f"{cardinal(thousands)} mille"
    return head if rest == 0 else f"{head} {cardinal(rest)}"


def ordinal(n: int, feminine: bool = False) -> str:
    """The French ordinal of n, in words: premier (première), deuxième… vingt et unième, centième."""
    if n == 1:
        return "première" if feminine else "premier"
    words = cardinal(n)
    if words.endswith("cinq"):
        return words + "uième"
    if words.endswith("neuf"):
        return words[:-1] + "vième"
    if words.endswith("vingts") or words.endswith("cents"):
        words = words[:-1]
    if words.endswith("e"):
        words = words[:-1]
    return words + "ième"


# An ordinal: a Roman numeral or figures, and the suffix French writes it with (« XVIIIe », « 18e », « 18ème », « Ier », « 1re »).
_FR_ORDINAL = re.compile(r"\b(?P<n>[IVXLCDM]+|\d{1,4})(?P<suffix>ᵉʳ|ᵉ|èmes?|es?|ers?|res?|ères?)(?![\w])")
# A ruler's or a pope's numeral: after a name in capitals, a Roman numeral of more than one letter or one of V and X (« I », « C »,
# « D », « L », « M » alone are too often a word or an initial).
_REGNAL = re.compile(r"(?P<name>\b[A-ZÀ-Ý][\wÀ-ÿ'’-]+\s)(?P<n>[IVXLCDM]{2,}|[VX])\b(?![’'.]\w)")
_EN_ORDINAL = re.compile(r"\b(?P<n>[IVXLCDM]+)(?P<suffix>st|nd|rd|th)\b")


def _french(text: str) -> str:
    def ordinal_of(match: re.Match[str]) -> str:
        token, suffix = match.group("n"), match.group("suffix")
        if not token.isdigit() and len(token) == 1 and token not in "IVX":
            return match.group(0)
        value = int(token) if token.isdigit() else roman(token)
        if not value:
            return match.group(0)
        # « Ier », « 1er » is premier; « Ire », « 1re », « 1ère » première; any other is its -ième, in the plural where written so.
        if value == 1 and suffix.startswith(("er", "ᵉʳ")):
            return "premiers" if suffix.endswith("s") else "premier"
        if value == 1 and suffix.startswith(("re", "ère")):
            return "premières" if suffix.endswith("s") else "première"
        if suffix in ("er", "ers", "re", "res", "ère", "ères"):
            return match.group(0)
        return ordinal(value) + ("s" if suffix.endswith("s") else "")

    text = _FR_ORDINAL.sub(ordinal_of, text)
    return _REGNAL.sub(lambda m: m.group("name") + str(roman(m.group("n")) or m.group("n")), text)


def _english(text: str) -> str:
    text = _EN_ORDINAL.sub(lambda m: f"{roman(m.group('n'))}{m.group('suffix')}" if roman(m.group("n")) else m.group(0), text)

    def regnal(match: re.Match[str]) -> str:
        value = roman(match.group("n"))
        if not value:
            return match.group(0)
        name = match.group("name")
        suffix = "th" if 10 <= value % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(value % 10, "th")
        return f"{name}the {value}{suffix}"

    return _REGNAL.sub(regnal, text)


def read_aloud(text: str, language: str) -> str:
    """The text as the voice should read it in its language (fr or en): its numbers written for the ear."""
    return _french(text) if language == "fr" else _english(text) if language == "en" else text
