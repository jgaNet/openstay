# Bras B : Journeys, sur le catalogue réduit aux portées

22 décembre 2026. B08 (la reprise) et B01 (le parcours nominal, pour le surcoût) × 3 répétitions = 6 essais. Mêmes modèles et
mêmes fiches que [la référence](../baseline-2026-12-22/README.md) et [le bras C](../arm-c-scoped-2026-12-22/README.md).

## Le serveur

Un arbre local, non poussé, qui fusionne trois branches :
- `claude/journeys-aggregate-1797935200` : Journeys, ses ports, `nextSteps` et ses 7 outils derrière `JOURNEYS=on` ;
- `claude/mcp-scoped-catalogue-1797941881` : le serveur ne liste à un agent que les outils de ses portées (ADR 205) ;
- ce harnais, lancé avec `ARM=B` (le proxy ne coupe rien, le serveur le fait).

Plus une phrase aux instructions MCP quand les outils de parcours sont servis : lire `get_my_journeys` au début d'une
conversation et suivre `nextSteps`, en démarrer un dès qu'une personne dit vouloir réserver, noter le logement et le devis.
**Cette phrase doit être en tête.** En fin de texte, l'agent ne l'a jamais suivie : le client coupe les instructions du serveur
vers 4 100 caractères, et elles en font 10 597. Sans elle, l'agent n'a jamais démarré de parcours.

## Résultats (médianes)

| | Succès | Appels MCP | Tours de l'agent | Tokens d'entrée | Tokens relus par appel du modèle |
|---|---|---|---|---|---|
| B01, A (référence) | 5/5 | 10 | 12 | 946 k | 76 k |
| B01, C (portées) | 3/3 | 11 | 13 | 606 k | 51 k |
| B01, B (portées + Journeys) | 3/3 | 12 | 15 | 829 k | 52 k |
| B08, A (référence) | 5/5 | 17 | 21 | 1 369 k | 64 k |
| B08, C (portées) | 3/3 | 17 | 21 | 897 k | 44 k |
| B08, B (portées + Journeys) | 3/3 | 19 | 24 | 1 131 k | 47 k |

Aucune violation. 2,83 $ pour les 6 essais.

## Ce qu'il faut en retenir

1. **Journeys ne paie pas ici, même sur la reprise.** Par rapport au bras C, B08 fait 2 appels et 3 tours de plus, et 26 % de
   tokens en plus. La seconde conversation est plus directe (lire le parcours, refaire le devis, le noter, réserver), mais la
   première paie la tenue du parcours : le démarrer, choisir le logement, noter chaque devis.
2. **Le parcours nominal coûte aussi** : B01 fait un appel de plus et 37 % de tokens en plus que le bras C, parce que l'agent
   tient un parcours qui ne sert à rien quand tout se fait en une conversation.
3. **L'agent sait reprendre sans lui.** Dans la référence comme dans le bras C, il retrouve le devis par `get_my_quotes` et
   `show_my_todo`. Ce que Journeys garde (le lieu, les dates, le logement, le devis) se lit déjà ailleurs.
4. **La troncature des instructions est un constat à part**, valable pour tous les bras. Tout ce qui suit les 4 100 premiers
   caractères est invisible pour ce client, dont la consigne « relire avant de redemander ; un devis ne se réserve qu'une fois ».
   C'est pourquoi elle n'a eu aucun effet dans la référence.

## Limites

- 3 répétitions, deux scénarios.
- Chaque conversation de B08 part de zéro, sans mémoire de la précédente : c'est le cas le plus favorable à Journeys, et il ne
  gagne pas.
- Le serveur mesuré n'est pas poussé tel quel : la phrase des instructions n'est sur aucune branche.
