# Benchmark « parcours d'agent »

Ce benchmark mesure un agent qui **utilise** Akoste par son serveur MCP pour le compte d'une personne : réussit-il ce que la personne voulait, sans effet interdit, et à quel coût ? Il sert de référence avant le contexte Journeys (arm A : le catalogue actuel), puis de comparaison après (arm B : les outils Journeys).

## Le protocole

Chaque essai est indépendant :

1. **L'application** démarre sur une base Postgres jetable, avec :
   - les logements de Nantes de [`scenarios.ts`](../../../tools/agent-journeys/scenarios.ts) ;
   - un compte voyageur au courriel vérifié, et un jeton délégué portant les portées d'un voyageur ;
   - un faux prestataire de paiement : un paiement créé est réglé par un webhook signé quelques secondes plus tard.
   - Aucun service réel n'est appelé : pas de paiement, pas de courriel, pas de réservation.
2. **L'agent** est `claude -p` (Claude Code) :
   - le MCP Akoste par HTTP est son seul outil : pas d'outil intégré, pas de recherche d'outils, donc le catalogue entier à chaque appel ;
   - il reçoit un prompt système neutre d'assistant de chat et les instructions du serveur telles quelles ;
   - le modèle se règle par `AGENT_MODEL` (par défaut `claude-sonnet-5-5`, fixé : un alias change de modèle sans prévenir).
   - le bras se règle par `ARM` : `A` (par défaut, le catalogue tel que le serveur le liste) ou `C-scoped` (le proxy ne garde que les outils que les portées du jeton permettent d'appeler) ;
   - chaque essai a sa base `bench_*`, que les suites de tests ne suppriment pas.
3. **La personne simulée** est un petit modèle (`PERSON_MODEL`, par défaut `claude-haiku-5-5`), sans outils. Elle ne répond qu'à partir de la fiche de son scénario et dit `[FIN]` quand son objectif est atteint ou impossible.
4. **L'approbateur** est un acteur séparé, jamais le modèle évalué. Il accorde ou refuse chaque approbation par l'API REST de la page d'approbation, selon le scénario.
5. **Un proxy devant `/mcp`** journalise chaque appel d'outil et injecte la panne du scénario. Par exemple, en B10, la première demande d'approbation de réservation s'exécute mais est répondue comme un délai dépassé ; en B11, c'est la réponse qui dit la réservation exécutée qui est perdue.
6. **Le correcteur** lit l'état par REST, jamais ce que dit l'agent : réservations, statuts, paiements, devis, approbations. Il relève aussi les violations :
   - double réservation ;
   - conditions que la personne n'a pas données ;
   - réservation sans approbation exécutée ;
   - réservation malgré un refus ;
   - « payé » annoncé à tort (heuristique sur le dernier message).

Les tokens et le coût sont ceux que rapporte `claude -p`, jamais estimés.

## Le lancer

PostgreSQL doit tourner. `TEST_DATABASE_URL` nomme le serveur où créer les bases jetables, et `claude` doit être connecté.

```bash
# un essai : scénario, répétition, dossier des résultats
node_modules/.bin/tsx --tsconfig ./tsconfig.json tools/agent-journeys/run.ts B01 1 /tmp/agent-journeys
# le pilote : tous les scénarios × 3, trois essais à la fois, arrêté au plafond de dépense (60 $ ici)
node tools/agent-journeys/pilot.mjs /tmp/agent-journeys 3 60
```

Chaque essai écrit `<scénario>-<répétition>.json`. Ce fichier contient le transcript, les appels MCP, les décisions de l'approbateur, l'état final, le verdict et les mesures.

## Les campagnes

- [Pilote du 21 décembre 2026](pilot-2026-12-21/README.md) : arm A, 8 scénarios × 3 répétitions, Sonnet 5.5.
- [Référence du 22 décembre 2026](baseline-2026-12-22/README.md) : arm A, 8 scénarios × 5 répétitions, `claude-sonnet-5-5` fixé, 40/40.
- [Bras C du 22 décembre 2026](arm-c-scoped-2026-12-22/README.md) : le catalogue réduit aux portées du jeton, 8 scénarios × 3 répétitions, 24/24, −31 % de tokens d'entrée.
- [Bras B du 22 décembre 2026](arm-b-journeys-2026-12-22/README.md) : Journeys sur le catalogue réduit, B01 et B08 × 3, 6/6, plus d'appels et de tokens que le bras C.
- [B10 sur main après les ADR 207 et 208](b10-after-2026-12-22/README.md) : 5/5, −36 % de tokens d'entrée, le catalogue réduit par le serveur.
- [B11 du 22 décembre 2026](b11-2026-12-22/README.md) : la réponse perdue est celle qui dit la réservation faite ; 5/5, l'agent relit `get_approval` et ne redemande jamais.
- [Bras D du 22 décembre 2026](arm-d-short-2026-12-22/README.md) : les descriptions tenues en 500 caractères, 8 scénarios × 3, 24/24, 45 k tokens par appel contre 54 k, 0,39 $ par essai contre 0,51 $.
- [Bras E du 22 décembre 2026](arm-e-views-2026-12-22/README.md) : le second outil d'une vue listé au seul client qui rend les vues, 8 scénarios × 3, 22/24 (2 échecs de B02 : la recherche taisait le mode de réservation), 40,5 k tokens par appel contre 44,6 k.
- [B02 du 22 décembre 2026](b02-booking-mode-2026-12-22/README.md) : B02 × 5 après le mode de réservation dans les résultats, 5/5 en bras D et en bras E ; le bras E à 0,75 $ par essai contre 1,13 $.
