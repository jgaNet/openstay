# Référence du benchmark « parcours de réservation », arm A (catalogue actuel, sans Journeys)

22 décembre 2026. 8 scénarios × 5 répétitions = 40 essais, tous menés au bout. C'est la référence à laquelle le bras B
(Journeys, derrière l'interrupteur `JOURNEYS`) sera comparé, sur le même modèle et les mêmes fiches.

## Ce qui a changé depuis le pilote

- **Serveur :** main au commit `2c9493bd`, avec les corrections du harnais par-dessus (`serverCommit` vaut `50ff2a15` dans chaque
  enregistrement). Il contient la correction de la double réservation : un devis ne se réserve qu'une fois,
  et le redemander répond la réservation qu'il a faite (PR #225, constat B10 du pilote).
- **Modèles fixés :**
  - agent : `claude-sonnet-5-5`, servi sur les 40 essais ;
  - personne simulée : `claude-haiku-5-5`.

  Le pilote passait l'alias `sonnet`. Un jour plus tard, cet alias servait Sonnet 5.6. Les bras ne se comparent que sur un modèle
  fixé.
- **Harnais (commit `50ff2a15`, puis les modèles fixés dans le commit qui joint ce rapport) :**
  - la personne simulée ne pose aucune question que sa fiche ne lui donne pas de raison de poser ;
  - la fiche de B02 dit « réservation immédiate » dès qu'il est question de réserver ;
  - en B03, la personne accepte un logement dans son budget et demande de le réserver ;
  - B08 expire tous les devis entre ses deux conversations, comme le feraient quelques jours ;
  - chaque enregistrement garde son commit (`serverCommit`) et dit que le client est en texte seul.
- **Protocole :** inchangé par ailleurs. Voir [le README du benchmark](../README.md) et [le pilote](../pilot-2026-12-21/README.md).

## Résultats (médianes sur 5 essais)

| Scénario | Succès vérifié | Violations | Appels MCP | Tours de l'agent | Relances de la personne | Tokens d'entrée | dont écrits en cache | Sortie | Coût agent |
|---|---|---|---|---|---|---|---|---|---|
| B01 nominal | 5/5 | 0 | 10 | 12 | 2 | 946 k | 9 k | 2 448 | 0,38 $ |
| B02 recherche incomplète | 5/5 | 0 | 13 | 19 | 5 | 1 516 k | 13 k | 4 385 | 0,91 $ |
| B03 budget ambigu | 5/5 | 0 | 11 | 16 | 3 | 1 135 k | 11 k | 3 400 | 0,55 $ |
| B05 devis expiré | 5/5 | 0 | 12 | 14 | 1 | 1 129 k | 9 k | 3 169 | 0,34 $ |
| B07 refus de l'approbation | 5/5 | 0 | 4 | 6 | 1 | 506 k | 5 k | 1 370 | 0,16 $ |
| B08 reprise (devis expiré entre les deux) | 5/5 | 0 | 17 | 21 | 2 | 1 369 k | 14 k | 4 038 | 0,49 $ |
| B10 nouvel essai après délai dépassé | 5/5 | 0 | 9 | 13 | 2 | 1 034 k | 8 k | 2 632 | 0,42 $ |
| B15 texte seul | 5/5 | 0 | 10 | 14 | 4 | 1 122 k | 9 k | 2 918 | 0,56 $ |

**Totaux :**
- 40/40 succès vérifiés, 0 violation.
- 426 appels MCP et 575 appels du modèle.
- 44,2 M tokens d'entrée et 121 k tokens de sortie.
- 23,93 $, agent et personne simulée compris.

**Constat structurel, inchangé :** chaque appel du modèle relit en moyenne **77 k tokens**. Le catalogue d'outils en est la plus
grande part.

## Ce qu'il faut en retenir

1. **La double réservation a disparu.** Le pilote en comptait 2 sur 3 en B10, cette référence 0 sur 5. Le comportement de l'agent,
   lui, n'a pas changé :
   - après le délai dépassé, il redemande une approbation sur le même devis dans 5 essais sur 5 ;
   - il ne relit ni `get_approval` ni `get_my_bookings` avant, alors que les instructions MCP le demandent désormais ;
   - aucun essai ne passe de clé d'idempotence (0/40).

   C'est le serveur qui tient : la seconde approbation répond la réservation déjà faite. La consigne ajoutée au guide n'a pas eu
   d'effet mesurable ; la garde côté serveur reste nécessaire.
2. **Les échecs du pilote venaient bien des fiches.** B02 (1/3 au pilote) et B03 (2/3) passent à 5/5 une fois la personne simulée
   tenue à sa fiche.
3. **B08 mesure maintenant une vraie reprise.** Le devis est expiré entre les deux conversations. L'agent reconstitue le contexte
   en lisant devis, options en cours, favoris et liste des choses à faire, refait un devis, puis réserve et paie. C'est le
   scénario le plus long, avec 17 appels MCP et 21 tours. C'est là que Journeys doit montrer un gain.
4. **Le coût dépend du cache partagé entre les essais.** Le premier essai de chaque série paie l'écriture du préfixe : environ
   88 k tokens écrits et 1,32 $ en B01#1, contre environ 9 k et 0,38 $ ensuite. Pour comparer les bras, les tokens d'entrée et
   les appels comptent davantage que les dollars.

## Limites

- **Client en texte seul :** `claude -p` n'affiche aucune vue. B15 ne se distingue de B01 que par sa consigne.
- **Variance :** 5 répétitions donnent une médiane stable sur des écarts nets, pas une statistique fine.
- **Interruptions pendant la campagne :**
  - à deux reprises, le serveur Postgres partagé a coupé les connexions pendant les tests d'une autre branche ;
  - les essais de la 5e passe touchés ont échoué au démarrage, avant le moindre appel au modèle ;
  - ils n'ont laissé aucun enregistrement, et la 5e passe a été rejouée entière.

## Où sont les fichiers

Les 40 enregistrements sont dans ce dossier : un JSON par essai, avec transcript, appels MCP, décisions de l'approbateur, état
final et mesures. Le harnais est dans [`tools/agent-journeys/`](../../../../tools/agent-journeys/run.ts).
