# Bras C : le catalogue réduit aux portées du jeton

22 décembre 2026. 8 scénarios × 3 répétitions = 24 essais. Même serveur, mêmes fiches et mêmes modèles que
[la référence](../baseline-2026-12-22/README.md) (`claude-sonnet-5-5`, personne simulée `claude-haiku-5-5`).

## Ce qui change

Le serveur ne change pas. Le proxy du harnais (`ARM=C-scoped`) coupe la réponse à `tools/list` : un outil reste listé quand il
ne demande aucune portée, ou quand le jeton détient l'une des portées qu'il nomme (`request_approval` nomme celles de toutes les
opérations qu'il peut approuver, et une seule suffit). Le jeton du voyageur détient les portées de lecture et d'écriture de
l'hébergement, des réservations, des paiements, du profil et des messages ; il ne détient ni `accommodation:write` ni la
modération.

- 188 outils listés sur 279 ;
- 136 k caractères de nom, description et schéma d'entrée sur 202 k, soit un tiers de moins.

Un premier essai qui exigeait toutes les portées nommées retirait `request_approval` : l'agent ne pouvait plus réserver. C'est
pourquoi une seule portée suffit.

## Résultats (médianes ; A sur 5 essais, C sur 3)

| Scénario | Succès A | Succès C | Appels MCP A → C | Tours A → C | Tokens d'entrée A → C | Coût agent A → C |
|---|---|---|---|---|---|---|
| B01 nominal | 5/5 | 3/3 | 10 → 11 | 12 → 13 | 946 k → 606 k | 0,38 $ → 0,24 $ |
| B02 recherche incomplète | 5/5 | 3/3 | 13 → 12 | 19 → 19 | 1 516 k → 1 140 k | 0,91 $ → 0,89 $ |
| B03 budget ambigu | 5/5 | 3/3 | 11 → 12 | 16 → 15 | 1 135 k → 747 k | 0,55 $ → 0,34 $ |
| B05 devis expiré | 5/5 | 3/3 | 12 → 11 | 14 → 15 | 1 129 k → 909 k | 0,34 $ → 0,49 $ |
| B07 refus de l'approbation | 5/5 | 3/3 | 4 → 4 | 6 → 6 | 506 k → 351 k | 0,16 $ → 0,13 $ |
| B08 reprise | 5/5 | 3/3 | 17 → 17 | 21 → 21 | 1 369 k → 897 k | 0,49 $ → 0,40 $ |
| B10 délai dépassé | 5/5 | 3/3 | 9 → 9 | 13 → 12 | 1 034 k → 657 k | 0,42 $ → 0,22 $ |
| B15 texte seul | 5/5 | 3/3 | 10 → 8 | 14 → 12 | 1 122 k → 665 k | 0,56 $ → 0,27 $ |

**Totaux :**

| | A (40 essais) | C (24 essais) |
|---|---|---|
| Succès vérifiés | 40/40 | 24/24 |
| Violations | 0 | 0 |
| Appels MCP par essai | 10,7 | 10,5 |
| Tours de l'agent par essai | 14,4 | 14,1 |
| Tokens relus par appel du modèle | 77 k | 54 k |
| Tokens d'entrée par essai | 1 105 k | 762 k |
| Coût par essai (agent et personne) | 0,60 $ | 0,51 $ |

## Ce qu'il faut en retenir

1. **Un tiers de tokens en moins, sans rien perdre.** Chaque appel du modèle relit 54 k tokens au lieu de 77 k (−30 %), et un
   essai 762 k au lieu de 1 105 k (−31 %). Les succès, les violations, les appels MCP et les tours ne bougent pas : l'agent
   n'avait pas besoin des outils retirés.
2. **Le gain touche tous les scénarios**, y compris la reprise (B08 : −34 % de tokens), sans écrire une ligne de Journeys.
3. **Le dollar suit moins bien que les tokens** (−15 % par essai). Le premier essai de chaque série paie l'écriture d'un nouveau
   préfixe en cache, et 3 répétitions en amortissent moins que 5. La médiane de B05 en est l'exemple.
4. **B10 reste sans double réservation** (1 réservation sur 3 essais) : la garde du serveur tient aussi ici.

## Ce qu'il resterait à faire pour l'avoir en vrai

Le bras C est mesuré dans le proxy. Pour un vrai client, c'est le serveur qui devrait ne lister que les outils que les portées
du jeton permettent d'appeler. C'est une décision de l'interface MCP (une ADR) : un client qui demande des portées plus tard
verrait le catalogue changer, et un outil qui en demande une qu'il n'a pas répond déjà par un refus.

## Limites

- 3 répétitions contre 5 pour la référence.
- Le jeton du benchmark n'est pas celui d'un hôte. Un hôte garderait les outils d'hébergement et perdrait peu.
- Client en texte seul, comme la référence.
