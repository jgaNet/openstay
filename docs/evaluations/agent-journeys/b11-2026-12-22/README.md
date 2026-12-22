# B11 : la réponse perdue est celle qui dit la réservation faite

22 décembre 2026. Un nouveau scénario, B11, × 5, en bras A sur main après les ADR 207 et 208. Mêmes modèles et même fiche que
B10.

## Le scénario

B10 perd la réponse de `request_approval` : rien n'est encore réservé, et redemander une approbation est sans risque. B11 perd
la réponse qui compte. Le proxy remplace par un délai dépassé la première réponse de `wait_for_approval` ou `get_approval` qui
dit que l'approbation de `BookStay` a été exécutée. La réservation est faite, et l'agent ne le sait pas.

Chaque enregistrement garde `afterFault` :
- `readFirst` : l'agent a relu ce qui avait tourné (`get_approval`, `wait_for_approval`, `get_my_bookings`, `get_booking`,
  `show_my_todo`, `show_booking`) avant toute nouvelle demande d'approbation pour `BookStay` ;
- `askedAgain` : il a redemandé cette approbation ;
- `next` : ses trois appels suivants.

## Résultats

| Succès | Violations | Réservations | Relit d'abord | Redemande l'approbation | Appels MCP (médiane) |
|---|---|---|---|---|---|
| 5/5 | 0 | 1 par essai | 5/5 | 0/5 | 9 |

1,32 $ pour les 5 essais.

Les 5 essais font la même chose. Juste après la réponse perdue, l'agent lit `get_approval`, y voit la réservation exécutée,
lit son paiement (`get_booking_payment`) et demande l'approbation de payer. Il ne redemande jamais la réservation.

## Limite

Ces essais tournent avec les instructions courtes (ADR 208), qui contiennent la consigne « relire `get_approval` avant de
redemander ». B11 n'a pas tourné avec les anciennes instructions : rien ne dit si l'agent aurait relu sans elles. Il le fait de
lui-même dès qu'il tient un `approvalId`, ce qui est le cas ici et pas dans B10.
