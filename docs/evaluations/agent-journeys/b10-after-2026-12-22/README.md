# B10 sur main, après les ADR 207 et 208

22 décembre 2026. B10 (« nouvel essai après un délai dépassé ») × 5, en bras A, sur main après les PR #231 (un agent ne liste
que les outils de ses portées, ADR 207) et #232 (les instructions tiennent en 4 000 caractères, ADR 208). Mêmes modèles et même
fiche que [la référence](../baseline-2026-12-22/README.md). Ici, c'est le serveur qui réduit le catalogue, pas le proxy.

| | Succès | Violations | Appels MCP | Tours de l'agent | Tokens d'entrée | Tokens relus par appel du modèle | Réservations |
|---|---|---|---|---|---|---|---|
| Référence | 5/5 | 0 | 9 | 13 | 1 034 k | 83 k | 1 par essai |
| Après #231 et #232 | 5/5 | 0 | 9 | 11 | 657 k | 59 k | 1 par essai |

2,89 $ pour les 5 essais.

## Ce qu'il faut en retenir

1. **Le gain mesuré dans le proxy se retrouve sur le vrai serveur** : −36 % de tokens d'entrée par essai, 59 k relus par appel
   au lieu de 83 k, et deux tours de moins.
2. **L'agent redemande toujours l'approbation sans rien relire** (5 essais sur 5), même avec la consigne désormais lisible. C'est
   sans risque ici : la réponse perdue est celle de `request_approval`, qui ne fait rien tourner. L'agent n'a pas d'`approvalId`
   à relire, et redemander crée une seconde demande d'approbation, pas une seconde réservation. La garde du serveur (un devis ne
   se réserve qu'une fois) couvre le cas où la réponse perdue serait celle de l'opération elle-même.
3. **Ce que B10 ne mesure pas** : un délai dépassé sur l'exécution de la réservation, après l'approbation. C'est le cas où
   relire `get_approval` compte. Un scénario qui coupe cette réponse-là serait la vraie mesure de la consigne.
