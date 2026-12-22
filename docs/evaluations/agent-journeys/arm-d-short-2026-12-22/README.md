# Bras D : les descriptions tenues en 500 caractères

22 décembre 2026. 8 scénarios × 3 répétitions = 24 essais, comparés au [bras C](../arm-c-scoped-2026-12-22/README.md). Mêmes
fiches et mêmes modèles (`claude-sonnet-5-5`, personne simulée `claude-haiku-5-5`).

## Ce qui change

Le serveur liste lui-même les outils que les portées du jeton permettent d'appeler (ADR 207), comme le proxy le faisait dans le
bras C : 188 outils pour le voyageur. Leurs descriptions sont tenues en 500 caractères (ADR 213) :

- descriptions : 81 411 → 60 041 caractères (−26 %) ;
- avec les schémas d'entrée : 129 044 → 106 464 caractères (−17 %).

Le bras C mesurait aussi les instructions d'avant l'ADR 208 ; le bras D a les instructions courtes. Les deux changements sont
mesurés ensemble.

## Résultats (médianes sur 3 essais)

| Scénario | Succès C | Succès D | Appels MCP C → D | Tours C → D | Tokens d'entrée C → D | Coût agent C → D |
|---|---|---|---|---|---|---|
| B01 nominal | 3/3 | 3/3 | 11 → 10 | 13 → 12 | 606 k → 522 k | 0,24 $ → 0,20 $ |
| B02 recherche incomplète | 3/3 | 3/3 | 12 → 12 | 19 → 16 | 1 140 k → 756 k | 0,89 $ → 0,67 $ |
| B03 budget ambigu | 3/3 | 3/3 | 12 → 12 | 15 → 18 | 747 k → 825 k | 0,34 $ → 0,44 $ |
| B05 devis expiré | 3/3 | 3/3 | 11 → 12 | 15 → 14 | 909 k → 690 k | 0,49 $ → 0,26 $ |
| B07 refus de l'approbation | 3/3 | 3/3 | 4 → 5 | 6 → 7 | 351 k → 306 k | 0,13 $ → 0,13 $ |
| B08 reprise | 3/3 | 3/3 | 17 → 15 | 21 → 19 | 897 k → 725 k | 0,40 $ → 0,26 $ |
| B10 délai dépassé | 3/3 | 3/3 | 9 → 11 | 12 → 14 | 657 k → 579 k | 0,22 $ → 0,21 $ |
| B15 texte seul | 3/3 | 3/3 | 8 → 10 | 12 → 13 | 665 k → 630 k | 0,27 $ → 0,26 $ |

**Totaux :**

| | C (24 essais) | D (24 essais) |
|---|---|---|
| Succès vérifiés | 24/24 | 24/24 |
| Violations | 0 | 0 |
| Appels MCP par essai | 10,5 | 11,3 |
| Tours de l'agent par essai | 14,1 | 14,3 |
| Tokens relus par appel du modèle | 54 k | 45 k |
| Tokens d'entrée par essai | 762 k | 639 k |
| Coût par essai (agent et personne) | 0,51 $ | 0,39 $ |

## Ce qu'il faut en retenir

1. **18 % de tokens en moins par appel, 16 % par essai, 23 % de dollars**, sans perte : 24/24, aucune violation, aucun refus
   d'un outil, et B10 garde une seule réservation par essai.
2. **L'agent appelle `show_my_todo` au début de presque chaque conversation** (25 appels contre 3). C'est ce que demandent les
   instructions ; la description courte le rend visible. C'est l'essentiel des appels en plus, et il coûte peu.
3. **B03 est le seul scénario plus cher** (budget ambigu : 3 tours de plus). Sur 3 essais, c'est dans le bruit.
4. **L'objectif de 40 k par appel n'est pas atteint** : il reste 45 k. Le reste, ce sont les schémas d'entrée (46 k caractères)
   et la conversation elle-même.

## Limites

- 3 répétitions par bras.
- Les instructions (ADR 208) et les descriptions (ADR 213) changent ensemble entre C et D.
- `serverCommit` nomme la base de la branche : l'essai a tourné sur l'arbre de travail, égal au commit des descriptions.
