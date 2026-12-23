# B02 relancé après le mode de réservation dans les résultats

22 décembre 2026. Le scénario B02 (recherche incomplète, réservation immédiate exigée) × 5 répétitions, dans le bras D (main, avec
`bookingMode` dans chaque résultat de recherche, PR #243) et dans le bras E (le même serveur avec le filtre des vues, ADR 216).
Mêmes fiches et mêmes modèles (`claude-sonnet-5-5`, personne simulée `claude-haiku-5-5`).

## Résultats (moyennes sur 5 essais)

| | Bras D | Bras E |
|---|---|---|
| Succès | 5/5 | 5/5 |
| Violations | 0 | 0 |
| Appels MCP | 13,4 | 10,8 |
| Tours de l'agent | 18,8 | 15,6 |
| Tokens relus par appel du modèle | 45,2 k | 43,9 k |
| Tokens d'entrée par essai | 850 k | 685 k |
| Coût par essai (agent et personne) | 1,13 $ | 0,75 $ |

Avant `bookingMode`, le bras E réussissait B02 1 fois sur 3 ([bras E](../arm-e-views-2026-12-22/README.md)).

## Ce qui a changé

Dans 3 essais sur 10 (D-3, D-4, E-4), l'agent a cherché sans le filtre `instant`. Chaque fois, il a lu le mode dans les résultats,
présenté la chambre la moins chère comme « sur demande » et proposé le logement en réservation immédiate. Les 7 autres essais ont
filtré d'emblée. Aucun n'a fait de devis pour une annonce sur demande.
