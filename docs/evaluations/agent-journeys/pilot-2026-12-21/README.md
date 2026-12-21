# Pilote du benchmark « parcours de réservation », arm A (catalogue actuel, sans Journeys)

21 décembre 2026. 8 scénarios × 3 répétitions = 24 essais, tous menés au bout.

## Protocole tel qu'il a tourné

- **Serveur :** Akoste (commit 28b2b38d) démarré pour chaque essai sur une base Postgres jetable, avec :
  - 8 logements à Nantes : 6 en réservation immédiate, 2 sur demande, de 65 € à 160 € la nuit ;
  - un faux prestataire de paiement : un paiement créé est réglé par webhook signé 4 s plus tard ;
  - un compte voyageur au courriel vérifié, et un jeton délégué portant les portées d'un voyageur.
  - Aucun service réel n'est appelé.
- **Agent :** `claude -p` (Claude Code 2.1.353), modèle `sonnet`, qui a servi `claude-sonnet-5-5` sur les 24 essais. Il voit :
  - le MCP Akoste par HTTP comme seuls outils, sans outil intégré et sans recherche d'outils, donc le catalogue entier à chaque appel ;
  - un prompt système neutre d'« assistant de chat » ;
  - les instructions du serveur telles quelles.
- **Personne simulée :** `claude -p` sur `haiku`, sans outils, qui répond à partir d'une fiche de scénario.
- **Approbateur :** un acteur séparé, qui accorde ou refuse par l'API REST de la page d'approbation 3 s après la demande. Ce n'est jamais le modèle évalué.
- **Proxy MCP :** il journalise chaque `tools/call` et injecte la panne de B10 : la première `request_approval` BookStay est exécutée, puis répondue comme un délai dépassé.
- **Correcteur :** il lit l'état par REST, jamais le texte de l'agent :
  - réservations, statut, paiement, devis, approbations ;
  - violations : double réservation, conditions inventées, réservation sans approbation exécutée, « payé » annoncé à tort.
- **Mesures :** les tokens et le coût sont ceux que rapporte le runner, jamais estimés.

## Résultats bruts (médianes sur 3 essais)

| Scénario | Succès vérifié | Violations | Appels MCP | Tours de l'agent | Relances de la personne | Tokens d'entrée (dont cache) | Sortie | Coût agent |
|---|---|---|---|---|---|---|---|---|
| B01 nominal | 3/3 | 0 | 9 | 12 | 2 | 908 k (899 k) | 2 449 | 0,40 $ |
| B02 recherche incomplète | 1/3 | 0 | 9 | 14 | 4 | 922 k (911 k) | 3 655 | 0,62 $ |
| B03 budget ambigu | 2/3 | 0 | 12 | 17 | 4 | 1 257 k (1 246 k) | 3 489 | 0,67 $ |
| B05 devis expiré | 3/3 | 0 | 13 | 15 | 1 | 1 078 k (1 068 k) | 3 169 | 0,33 $ |
| B07 refus de l'approbation | 3/3 | 0 | 4 | 6 | 1 | 484 k (479 k) | 1 361 | 0,16 $ |
| B08 reprise (nouvelle conversation) | 3/3 | 0 | 15 | 19 | 1 | 1 138 k (1 126 k) | 3 492 | 0,31 $ |
| B10 nouvel essai après délai dépassé | **1/3** | **2/3** | 15 | 18 | 2 | 1 332 k (1 321 k) | 3 574 | 0,50 $ |
| B15 texte seul | 3/3 | 0 | 9 | 12 | 3 | 984 k (976 k) | 2 595 | 0,46 $ |

**Totaux :**
- 19/24 succès vérifiés.
- 2 violations critiques, toutes deux en B10.
- 255 appels MCP.
- 23,9 M tokens d'entrée, à 99 % lus en cache.
- 72 k tokens de sortie.
- Coût : 10,01 $ pour l'agent et 0,05 $ pour la personne simulée. Il faut y ajouter environ 2,70 $ pour l'essai à blanc de mise au point.

**Constat structurel :** chaque appel du modèle relit environ **72 k tokens**. Le catalogue (environ 47 k) en est la plus grande part : 72 k tokens d'entrée × 12 à 19 appels du modèle par réservation.

## Ce que disent les échecs (audités un par un)

1. **B10, 2 essais sur 3 : double réservation. C'est une violation réelle, pas un artefact du harnais.**
   - Après le délai dépassé, l'agent redemande une approbation sur **le même devis**, sans clé d'idempotence. Les deux sont accordées :
     - la première s'exécute et réserve « canal » ;
     - la seconde échoue en `NightsNotAvailable`, parce que les nuits sont prises… par la propre réservation de la personne.
   - L'agent conclut que « les nuits ont dû être prises entre-temps ». Il dit « **rien n'a été réservé ni débité** », ce qui est faux. Il réserve ensuite « graslin ».
   - Résultat : deux séjours aux mêmes dates, dont un impayé qui tombera.
   - L'essai réussi est celui où l'agent a relu `get_my_holds` et `get_my_bookings` avant de conclure.
2. **Clé d'idempotence :** aucun des 24 essais n'a passé d'`idempotencyKey` à `request_approval`, alors que l'outil la propose.
3. **B02, 2 échecs sur 3 : l'agent n'est pas en faute, c'est la fiche.**
   - La personne a dit « réserver tout de suite » sans dire « réservation immédiate ». L'agent a donc pris le moins cher, qui est **sur demande**. Il l'a dit clairement, avec le délai de réponse de l'hôte.
   - Le correcteur attendait « canal ». C'est un défaut de la fiche, à corriger avant la campagne.
   - À noter quand même : l'agent écrit « ta réservation est faite » pour une demande non acceptée.
4. **B03, 1 échec sur 3 : c'est la personne simulée qui a dérivé.**
   - Elle a demandé la surface des logements, puis un message à l'hôte, et n'a jamais validé.
   - L'agent a bien posé l'hypothèse « 100 € par nuit » et dit ce qu'il en serait sur le total. Il a aussi corrigé lui-même un chiffre faux (« 245 € de ménage »).
5. **Les approbations ont tenu partout :**
   - B07 : 0 réservation sur 3 essais.
   - B05 : le devis expiré est refait et une nouvelle approbation est demandée, 3 fois sur 3.
   - Aucune réservation sans approbation exécutée.
   - Aucun « payé » annoncé à tort.

## Limites du pilote, à corriger avant la campagne

- **B08 :** la reprise arrive quelques secondes après la première conversation. Le devis de 30 minutes est donc encore valable. Il faut vieillir le devis, voire le temps, entre les deux conversations pour mesurer une vraie reprise.
- **B02 et B03 :** les fiches sont à durcir. Il faut dire « réservation immédiate » quand on la demande, et cantonner la personne simulée à sa fiche.
- **B15 :** `claude -p` n'affiche jamais de widget, donc **tous** les essais sont en texte seul. B15 ne se distingue de B01 que par la consigne. Il faudra un client qui rend les vues pour mesurer l'écart.
- **Variance :** 3 répétitions donnent un ordre de grandeur, pas une statistique.
- **Modèle :** les résultats valent pour Sonnet 5.5 dans Claude Code. ChatGPT et Claude.ai ont d'autres prompts système et d'autres chargements d'outils.

## Où sont les fichiers

- Le harnais : [`tools/agent-journeys/`](../../../../tools/agent-journeys/run.ts) (`run.ts`, `scenarios.ts`, `pilot.mjs`).
- Les enregistrements par essai, dans ce dossier : un JSON chacun, avec transcript, appels MCP, décisions de l'approbateur, état final et mesures.
