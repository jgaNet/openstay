# Bras E : le second outil d'une vue n'est listé qu'au client qui rend les vues

22 décembre 2026. 8 scénarios × 3 répétitions = 24 essais, comparés au [bras D](../arm-d-short-2026-12-22/README.md). Mêmes
fiches et mêmes modèles (`claude-sonnet-5-5`, personne simulée `claude-haiku-5-5`).

## Ce qui change

Le client du benchmark ne déclare pas l'extension `io.modelcontextprotocol/ui` : le serveur ne lui liste plus les 16 outils `show_`
dont l'opération est lue par un autre outil sans vue (ADR 216). Le voyageur voit 172 outils au lieu de 188.

## Résultats (médianes sur 3 essais)

| Scénario | Succès D | Succès E | Appels MCP D → E | Tours D → E | Tokens d'entrée D → E | Coût agent D → E |
|---|---|---|---|---|---|---|
| B01 nominal | 3/3 | 3/3 | 10 → 11 | 12 → 14 | 522 k → 562 k | 0,20 $ → 0,38 $ |
| B02 recherche incomplète | 3/3 | 1/3 | 12 → 18 | 16 → 26 | 756 k → 1 108 k | 0,67 $ → 1,05 $ |
| B03 budget ambigu | 3/3 | 3/3 | 12 → 12 | 18 → 15 | 825 k → 610 k | 0,44 $ → 0,35 $ |
| B05 devis expiré | 3/3 | 3/3 | 12 → 13 | 14 → 16 | 690 k → 714 k | 0,26 $ → 0,45 $ |
| B07 refus de l'approbation | 3/3 | 3/3 | 5 → 5 | 7 → 7 | 306 k → 272 k | 0,13 $ → 0,12 $ |
| B08 reprise | 3/3 | 3/3 | 15 → 16 | 19 → 20 | 725 k → 689 k | 0,26 $ → 0,32 $ |
| B10 délai dépassé | 3/3 | 3/3 | 11 → 10 | 14 → 13 | 579 k → 513 k | 0,21 $ → 0,20 $ |
| B15 texte seul | 3/3 | 3/3 | 10 → 10 | 13 → 13 | 630 k → 562 k | 0,26 $ → 0,33 $ |

**Totaux :** 24/24 → 22/24 ; 0 → 2 violations ; 11,3 → 11,7 appels MCP et 14,3 → 15,3 tours par essai ; 44,6 k → 40,5 k tokens
relus par appel du modèle (−9 %) ; 639 k → 619 k tokens d'entrée et 0,39 $ → 0,37 $ par essai.

## Les deux échecs de B02

La personne veut le moins cher, uniquement en réservation immédiate. Dans les deux échecs, l'agent cherche sans le filtre `instant`
avec `search_accommodations` ; rien dans la réponse ne dit qu'une annonce se réserve sur demande. Il fait le devis de la chambre la
moins chère, qui part en demande à l'hôte ; la personne ne peut pas la retirer (`CancelBooking` refuse `BookingNotConfirmed`) et
l'agent réserve l'autre logement : deux réservations. Dans les 14 essais B02 des bras précédents, l'agent passait par
`show_search_results` et refaisait la recherche avec `instant` avant le devis.

La cause de fond, que le filtre n'a fait que révéler : la recherche taisait le mode de réservation. La PR #243 l'ajoute à chaque
résultat (`bookingMode`) ; B02 est relancé après elle dans [b02-booking-mode-2026-12-22](../b02-booking-mode-2026-12-22/README.md).
