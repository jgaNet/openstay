# Akoste 2.0 — Milestone 0 : analyse de l'existant et architecture cible

*Dossier rédigé à partir du STORM « Akoste — Open Travel, Experiences & Trust Ecosystem » v2.0 et de l'état du dépôt au
commit `0561184d` (main, 15 décembre 2026). C'est une proposition : aucune ligne de code, aucune entrée du contrat
(`conventions/`), du domaine (`conventions/domain.yaml`) ou des ADR n'est modifiée tant que l'architecture cible n'est pas
validée (§ 21). Les noms de produit (Stay, Explore, Trip, Access…) sont des capacités, pas des services.*

## Sommaire

1. Audit de l'existant · 2. Cartographie fonctionnelle · 3. Event storming global · 4. Context map cible ·
5. Agrégats · 6. Invariants · 7. Séquences · 8. Modèle de données · 9. Contrats API · 10. Contrats MCP ·
11. UX · 12. Threat model · 13. Confidentialité · 14. Décisions (ADR proposées) · 15. Backlog priorisé ·
16. Graphe des dépendances · 17. Complexité · 18. Migration · 19. Tests · 20. MVP · 21. Risques et décisions ouvertes

---

## 1. Audit de l'existant

### 1.1 Architecture

| Sujet | Constat dans le dépôt | Conséquence pour Akoste 2.0 |
|---|---|---|
| Style | Monolithe modulaire TypeScript (Fastify 5), clean-ddd vendu dans `vendor/`, contrat dans `conventions/architecture.yaml`, import rules générées pour ESLint | Chaque nouvelle capacité = un ou plusieurs **contextes** déclarés dans `conventions/typescript.yaml` et `conventions/domain.yaml`. Pas de microservice. |
| Contextes | 17 : Accounts, Backoffice, Booking, Distribution, Hotels, Listings, Messaging, Moderation, Notifications, Payments, Pricing, Regulations, Reviews, Support, Sustainability, Tracker (+ README) | Le passeport, les organisations, les approbations et la vérification e-mail sont déjà dans **Accounts**. |
| Commandes | Bus unique, chaque commande répond `202` + opération suivie par **Tracker** (`GET /operations/{id}`) | Les nouvelles mutations suivent la même grammaire HTTP (API-ONE-SURFACE). |
| Persistance | PostgreSQL (`pg`), un dépôt par agrégat, verrou optimiste `version` (CONC-OPTIMISTIC), outbox par unité de travail (EVENT-AFTER-COMMIT) | Les garanties « pas de surbooking » et « pas de double consommation » s'obtiennent avec le même mécanisme : un agrégat qui porte la capacité / l'usage, `UPDATE … WHERE version = ?`. |
| Temps | Une horloge unique (`CLOCK_OFFSET_DAYS`, DOMAIN-ONE-CLOCK) passée par le câblage | Expirations (QR, réservations temporaires, droits) testables avec une horloge fixe. |
| Non-déterminisme | Derrière un port nommé pour ce qu'il décide (DOMAIN-NON-DETERMINISM) | Classement, planification, vérification d'identité : ports, résultat validé par le domaine. Aucun LLM n'est autorité. |
| Inter-contextes | Événements d'intégration du *published language* (`conventions/integration-events.yaml`) + ports côté demandeur sur read models | Chaque nouvelle relation est déclarée dans la context map **avant** le code (CTX-MAP-DECLARED), éventuellement `planned: true`. |
| Storms | 140 storms dans `conventions/storms/`, tenus au code par le check | Chaque milestone commence par un storm (skill `storm`), pas par du code. |

### 1.2 Briques réutilisables

| Besoin du STORM | Existant | Réutilisation |
|---|---|---|
| Passeport | `Accounts/Domain/Passport/TravellerPassport` : description, visibilité par élément, photo (lien d'envoi 30 min, signalement), **préférences de voyage** (`setPreferences`), effacement | Base du Passport 2.0. Le portefeuille (billets, droits) est une **vue composée**, pas un agrégat élargi. |
| Organisations | `Accounts/Domain/Organisation` : propriétaire + membres `manager` / `viewer` sur les annonces | À étendre par des rôles **à périmètre** (événement, ressource d'accès). |
| Consentement explicite | `Approval` (request / grant / refuse / execute) + `request_approval` MCP | Toute mutation engageante (réservation payante, révocation, consommation manuelle) passe par là depuis un assistant. |
| Réservation temporaire de capacité | `Booking/Domain/Hold` (`place`, `placeInGroup`, `use`, expiration) | Modèle à reproduire pour les créneaux, **sans** coupler aux nuits. |
| Paiement | `Payments` (Stripe, webhooks idempotents, remboursements, reversements, `PaymentCosts`, `ProviderFee`) | `Payment` est aujourd'hui lié à `bookingId` / `hostId` / première nuit : il faut généraliser l'objet payé (§ 21, D3). |
| Calendrier / ICS | `Booking/Domain/Calendar` : export ICS, import iCal, conflits | Format ICS et lien rotatif réutilisés pour l'export du voyage. |
| Lieux / recherche | `Booking/Domain/Search` + `SearchArea` (zone, sans PostGIS) | Suffisant pour le MVP ; PostGIS à évaluer pour le temps de trajet et le volume (§ 21, D8). |
| Salles pour événements | `event-venues` (ADR 150) : type d'événement, caution | À ne pas confondre avec Akoste Events (billetterie). |
| Notifications | `Notifications` : e-mail, push web, préférences, boîte de réception | Nouveaux avis = nouveaux `Notice`, préférences existantes. |
| Modération | `Moderation` + signalements | Les expériences et photos publiées entrent dans le même circuit. |
| MCP | 224 fichiers `exposure/*.yaml`, catalogue `plugins/akoste/tools.json`, 15 skills | Outils et skills ajoutés avec les mêmes conventions (snake_case, `show_` pour les vues). |
| Widgets | 10 vues `mcp-apps/*.html` + `shared/view.css`, URIs versionnées | Les widgets Discovery / Trip / Ticket suivent le même gabarit. |
| Sécurité de compte | 2FA TOTP + codes de récupération hachés, OAuth (DCR) pour MCP, Auth0 en déploiement | Passkeys : à ajouter (M9), pas de prérequis pour le MVP. |
| Déploiement | `deployments/k8s`, `demo`, `auth0`, Dockerfile | Aucun nouveau service à déployer pour M1–M5. |

### 1.3 Risques de régression

1. **Booking** est le contexte cœur et le plus dense : y loger les réservations d'activités mélangerait deux jeux de règles (nuits vs créneaux). → contexte séparé (§ 4).
2. **Payments** suppose une réservation de logement (première nuit, reversement à l'arrivée, ADR 37). Le généraliser touche des invariants financiers : à faire derrière un nouvel objet payé, sans modifier le comportement des réservations existantes.
3. **Accounts / Passport** : ajouter des éléments au passeport change ce que voit un hôte (`show_traveller_passport`) ; la visibilité par défaut doit rester « privé ».
4. **Le *published language*** : tout nouvel événement d'intégration est déclaré, versionné ; ne jamais changer en place un événement de réservation existant (on ajoute un champ optionnel ou une version).
5. **Benchmark** : `docs/brief.md` indique qu'un changement de produit passe par le *framing* et les *requests* du benchmark clean-ddd. Voir § 21, D0.

---

## 2. Cartographie fonctionnelle

| Capacité produit | Couverture actuelle | Écart |
|---|---|---|
| Akoste Stay | Complète (logements, hôtels, salles, calendriers, prix, paiements, avis) | Proposer « créer un voyage » après réservation. |
| Akoste Explore | Absente | Catalogue, découverte, swipe, classement explicable. |
| Akoste Experiences | Absente | Expériences, occurrences, créneaux, publication. |
| Akoste Events | Partielle (salles louées à la journée) | Événements multi-sessions, catégories de billets. |
| Akoste Trip | Absente | Voyage, participants, calendrier, export ICS. |
| Akoste Passport | Partielle (profil, photo, préférences, visibilité) | Portefeuille (billets, droits, justificatifs), niveaux de vérification. |
| Akoste Access | Absente | Ressources, politiques, droits, présentation QR, contrôle, consommation. |
| Akoste Pay | Logements seulement | Paiement d'un billet ou d'un créneau. |
| Akoste Organizations | Partielle (membres sur annonces) | Rôles à périmètre, contrôleurs d'accès, comptes techniques, API partenaires. |

---

## 3. Event storming global

*Hypothèse à confronter en session (skill `storm`, une session par milestone). Les noms suivent le vocabulaire du dépôt :
le nom public d'un fait est sans suffixe (`ExperiencePublished`).*

### 3.1 Experiences (catalogue et gestion d'événements)

| Commande | Acteur | Agrégat | Fait | Invariants | Politiques / consommateurs |
|---|---|---|---|---|---|
| `DraftExperience` | Organisateur (compte ou membre `event_manager`) | Experience | `ExperienceDrafted` | Titre, lieu, catégorie valides ; mode d'accès déclaré | — |
| `DescribeExperience`, `PriceExperience`, `AddExperiencePhoto` | Organisateur | Experience | `ExperienceDescribed`… | Prix en unité mineure, devise connue ; photo modérable | Moderation |
| `PublishExperience` | Organisateur (approbation si MCP) | Experience | `ExperiencePublished` | Checklist complète (comme `get_listing_checklist`) ; mode d'accès cohérent avec tarif | Discovery indexe |
| `ScheduleOccurrence` | Organisateur | Experience *(occurrences dans l'agrégat tant qu'elles sont peu nombreuses)* ou ExperienceOccurrence | `ExperienceOccurrenceScheduled` | Dans le fuseau du lieu ; fin > début ; capacité ≥ 0 | Tickets ouvre l'inventaire |
| `CancelOccurrence` | Organisateur | ExperienceOccurrence | `ExperienceOccurrenceCancelled` | Pas déjà passée | Tickets annule/rembourse ; Trips marque l'élément ; Notifications |
| `UnpublishExperience`, `ArchiveExperience` | Organisateur / admin | Experience | `ExperienceUnpublished`, `ExperienceArchived` | — | Discovery retire la carte |

### 3.2 Discovery

| Commande | Acteur | Agrégat | Fait | Invariants | Politiques |
|---|---|---|---|---|---|
| `StartDiscovery` | Voyageur | DiscoverySession | `DiscoverySessionStarted` | Origine (lieu, voyage ou réservation) et filtres valides | — |
| `VoteExperience` (like / pass / priority) | Voyageur | DiscoverySession | `ExperienceLiked` / `ExperienceDismissed` | Un vote par carte ; carte appartenant à la session | Si session de voyage : Trips recalcule les matchs |
| `UndoVote` | Voyageur | DiscoverySession | `ExperienceVoteReverted` | Seulement le dernier vote | idem |
| — (politique) | — | Trip | `GroupMatchFound` | Stratégie (unanimité / majorité / seuil) du voyage | Notifications |

Un vote **ne réserve rien, ne paie rien, n'ouvre aucun droit** : il ne traverse aucune frontière transactionnelle hors Discovery/Trips.

### 3.3 Trips

| Commande | Acteur | Agrégat | Fait | Invariants |
|---|---|---|---|---|
| `CreateTrip` | Voyageur | Trip | `TripCreated` | Dates cohérentes ; propriétaire = appelant |
| `AttachStayToTrip` | Voyageur | Trip | `StayAttachedToTrip` | La réservation appartient à l'appelant (port sur read model Booking) ; une réservation dans un seul voyage du même propriétaire |
| `AddOutsideBookingToTrip` | Voyageur | Trip | `OutsideBookingAddedToTrip` | Données déclarées, jamais présentées comme vérifiées |
| `InviteTripParticipant` / `JoinTrip` / `RemoveTripParticipant` | Propriétaire, organisateur / invité | Trip | `TripParticipantInvited` / `…Joined` / `…Removed` | Rôles et permissions ; un propriétaire unique |
| `ProposeExperienceForTrip` | Participant | Trip | `ExperienceProposedForTrip` | Expérience publiée |
| `ScheduleTripItem` / `MoveTripItem` / `LockTripItem` | Participant habilité | TripSchedule | `TripItemScheduled`, `…Moved`, `…Locked` | Un élément confirmé (réservation) **ne bouge jamais** ; conflit individuel signalé, pas interdit (`TripScheduleConflictDetected`) |
| `OptimiseTripSchedule` | Participant habilité | TripSchedule | `TripScheduleOptimised` | Propositions seulement, jamais d'achat ni de déplacement d'un élément confirmé |
| Politique sur `BookingCancelled` | — | Trip | `StayDetachedFromTrip` | Le voyage **n'est pas supprimé** |

### 3.4 Tickets (réservation d'expériences et billetterie)

| Commande | Acteur | Agrégat | Fait | Invariants |
|---|---|---|---|---|
| `QuoteTickets` | Voyageur | — (lecture) | — | Prix total annoncé avant engagement, frais du prestataire séparés, **0 % Akoste** |
| `HoldTickets` | Voyageur | SlotInventory | `TicketsHeld` | `vendus + tenus + demandés ≤ capacité` ; expiration courte |
| `ConfirmTicketOrder` | Voyageur (approbation) | TicketOrder + SlotInventory | `TicketOrderConfirmed` | Gratuit : confirmé à la consommation du hold ; payant : confirmé **après** paiement et **si** le hold est encore valide, sinon remboursement automatique |
| `CancelTicketOrder` | Voyageur / organisateur | TicketOrder | `TicketOrderCancelled` | Politique d'annulation de l'expérience |
| Politique sur `PaymentSucceeded` | — | TicketOrder | `TicketOrderConfirmed` ou `TicketOrderRefused` (+ remboursement) | Compensation si le hold a expiré |

### 3.5 Access

| Commande | Acteur | Agrégat | Fait | Invariants |
|---|---|---|---|---|
| `CreateAccessResource` | Organisation (`access_manager`) / hôte | AccessResource | `AccessResourceCreated` | Propriétaire unique (compte ou organisation) |
| `ConfigureAccessPolicy` | idem | AccessResource *(la politique est une valeur de la ressource)* | `AccessPolicyConfigured` | Conditions d'une liste fermée, sans code arbitraire |
| `IssueAccessGrant` | Politique (ticket confirmé, séjour confirmé) ou manuel | AccessGrant | `AccessGrantIssued` | Un droit par (source, bénéficiaire, ressource) : idempotent sur la source |
| `PresentAccessGrant` | Titulaire | AccessGrant | `AccessPresentationCreated` | Jeton opaque, expiration courte, un seul jeton vivant |
| `VerifyAccessPresentation` | Contrôleur habilité | AccessGrant | `AccessVerified` (résultat : Granted / Denied / …) | **Ne consomme pas** |
| `ConsumeAccessGrant` / `RecordAccessExit` | Contrôleur habilité | AccessGrant | `AccessGrantConsumed`, `AccessEntryRecorded`, `AccessExitRecorded` | `usages < limite`, dans la fenêtre, non révoqué ; verrou optimiste = pas de double consommation |
| `RevokeAccessGrant` / `SuspendAccessGrant` | Émetteur, politique d'annulation | AccessGrant | `AccessGrantRevoked` / `…Suspended` | Révocation immédiate des présentations vivantes |

### 3.6 Organisations, identité, justificatifs (plus tard)

- Organisations : `AuthoriseAccessController` / `RevokeAccessController` → `AccessControllerAuthorised` / `…AuthorisationRevoked`, sur l'agrégat **Organisation existant**, rôle à périmètre `{ ressource | événement }`, expiration.
- Identité : `RequestIdentityVerification` → `IdentityVerificationRequested` ; le prestataire répond par webhook → `IdentityVerificationCompleted` / `…Failed` ; seuls le **niveau** et les **attributs attestés** (ex. `majeur: true`) sont conservés, jamais le document.
- Justificatifs : `Credential` (issuer = Akoste ou tiers, holder, statut, expiration, révocation). Standards (SD-JWT VC, OpenID4VP) **évalués** en M9, pas adoptés d'avance.

Aucun événement ne porte de document d'identité, de date de naissance, de jeton de présentation ni de secret.

---

## 4. Context map cible

Proposition : **4 nouveaux contextes** au lieu des 16 candidats du STORM, plus des extensions de contextes existants.

| Contexte candidat du STORM | Proposition | Raison |
|---|---|---|
| Experience Catalog + Event Management | **Experiences** (nouveau) | Même cycle de vie (brouillon → publié → archivé), même acteur ; un événement est une expérience à occurrences datées. |
| Experience Discovery + Trip Management + Trip Planning + Trip Collaboration | **Trips** (nouveau) | La session de découverte, les votes, les participants et le calendrier partagent les mêmes acteurs et la même règle de confidentialité ; quatre contextes seraient quatre câblages pour un seul agrégat central. Le classement est un service de domaine sans état. |
| Experience Booking | **Tickets** (nouveau) | Règles de capacité par créneau, listes d'attente, billets : indépendantes des nuits de Booking. |
| Access Management + Access Control | **Access** (nouveau) | L'invariant critique (pas de double consommation) vit sur le droit lui-même : séparer gestion et contrôle obligerait à une coordination inter-contextes sur le chemin critique. |
| Passport | **Accounts** (existant) | Le passeport y est déjà ; le portefeuille est une requête composée par ports. |
| Identity Verification + Credentials | **Accounts** (M9), extraction en contexte **Credentials** si le modèle grossit | Éviter un contexte vide avant M9. |
| Organizations | **Accounts** (existant, rôles étendus) | L'agrégat existe. |
| Payments | **Payments** (existant, objet payé généralisé) | Ne pas dupliquer Stripe. |
| External Ingestion | **Experiences** (adaptateurs + `ImportedExperience` en M8) | Une source externe est une provenance d'expérience, pas un domaine. |

```mermaid
flowchart LR
  subgraph existing[Existant]
    Accounts[Accounts<br/>Passport · Organisation · Approval]
    Booking[Booking]
    Payments[Payments]
    Notifications[Notifications]
    Moderation[Moderation]
  end
  subgraph new[Nouveau]
    Experiences[Experiences]
    Trips[Trips<br/>Discovery · Planning · Collaboration]
    Tickets[Tickets]
    Access[Access]
  end
  Experiences -- ExperiencePublished / OccurrenceCancelled --> Trips
  Experiences -- OccurrenceScheduled / Cancelled --> Tickets
  Trips -. port : catalogue publié .-> Experiences
  Trips -. port : mes réservations .-> Booking
  Booking -- BookingCancelled --> Trips
  Tickets -- TicketOrderConfirmed / Cancelled --> Access
  Booking -- BookingConfirmed / Cancelled --> Access
  Tickets -- paiement demandé --> Payments
  Payments -- PaymentSucceeded / Refunded --> Tickets
  Access -. port : contrôleur habilité ? .-> Accounts
  Accounts -. port wallet : billets, droits .-> Access
  Accounts -. port wallet .-> Tickets
  Experiences & Trips & Tickets & Access --> Notifications
  Experiences --> Moderation
```

Patterns : Experiences est **upstream** (open host + published language) de Trips et Tickets ; Booking et Tickets sont **upstream** d'Access (customer/supplier : Access définit le contrat qu'il consomme via événements) ; Trips et Accounts lisent par **ports possédés par le demandeur** (conformist sur read model). Aucun cycle : Access ne lit jamais Tickets pour décider, il reçoit des faits.

---

## 5. Agrégats

| Agrégat | Contexte | Frontière transactionnelle | Contient (entités / VO) |
|---|---|---|---|
| Experience | Experiences | Définition, médias, tarifs, politique d'annulation, mode d'accès | `GeoLocation`, `Money`, `AccessMode`, `AgeRestriction`, `Provenance` |
| ExperienceOccurrence | Experiences | Une occurrence datée (ou une règle de récurrence + exceptions) | `TimeRange` (fuseau du lieu), `Capacity` |
| DiscoverySession | Trips | Les votes d'un votant dans une session | `ExperienceVote`, filtres, curseur |
| Trip | Trips | Participants, rôles, destinations, réservations associées, stratégie de décision | `TripParticipant`, `TripRole`, `DecisionStrategy`, `Budget` |
| TripSchedule | Trips | Les éléments planifiés d'un voyage (séparé de Trip pour réduire les conflits d'écriture) | `ScheduledItem`, `Lock`, `Assignees` |
| SlotInventory | Tickets | La capacité d'une occurrence (ou d'une catégorie de billet sur une occurrence) | holds, ventes, liste d'attente |
| TicketOrder | Tickets | Une commande : billets nominatifs, état, paiement attendu | `Ticket`, `Holder` |
| AccessResource | Access | Ressource, points d'accès, politique | `AccessPoint`, `AccessPolicy` (valeur), `AccessCondition` |
| AccessGrant | Access | Un droit : validité, limite d'usage, présentation vivante, journal d'usages | `ValidityPeriod`, `UsageLimit`, `AccessPresentation`, `AccessUsage` |
| Organisation *(existant)* | Accounts | Membres et rôles à périmètre | `OrganisationMembership`, `Scope` |
| TravellerPassport *(existant)* | Accounts | Profil, visibilité, préférences | `TravelPreferences` |
| IdentityVerification *(M9)* | Accounts | Une demande à un prestataire et son résultat | `VerificationLevel`, `VerifiedClaim` |
| Credential *(M9)* | Accounts / Credentials | Un justificatif émis | `CredentialSubject`, statut |

Ne sont **pas** des agrégats : `AccessDecision` (valeur rendue par un service de domaine pur), le classement, l'optimiseur, `GroupMatch` (requête calculée sur les votes), le portefeuille du passeport (vue).

---

## 6. Invariants

| # | Invariant | Où il est tenu | Mécanisme |
|---|---|---|---|
| I1 | Pas de surbooking d'un créneau | SlotInventory | Un agrégat par capacité, verrou optimiste, 3 tentatives (CONC-OPTIMISTIC) |
| I2 | Un hold expire seul | SlotInventory | Horloge injectée ; un hold expiré ne compte plus, balayage pour libérer la liste d'attente |
| I3 | Paiement réussi ≠ billet confirmé | TicketOrder | Confirmation si hold valide, sinon `TicketOrderRefused` + remboursement (compensation) |
| I4 | Webhook dupliqué sans effet | Payments | Mécanisme existant (id du message, bus idempotent) |
| I5 | Un droit à usage unique ne se consomme qu'une fois | AccessGrant | Verrou optimiste sur le droit : de deux contrôleurs simultanés, un seul gagne, l'autre reçoit `AccessAlreadyConsumed` |
| I6 | Une vérification ne consomme pas | Access | Deux commandes distinctes (`Verify` lecture-décision, `Consume` mutation) |
| I7 | Une présentation rejouée est refusée | AccessGrant | Jeton opaque haché, une seule présentation vivante, expiration courte, invalidée à la consommation |
| I8 | Annulation ⇒ révocation | Access (politique) | Politique sur `BookingCancelled` / `TicketOrderCancelled`, idempotente par source |
| I9 | Paiement échoué ⇒ aucun droit actif | Access | Le droit n'est émis que sur `TicketOrderConfirmed` |
| I10 | Un élément confirmé n'est jamais déplacé automatiquement | TripSchedule | `Lock` posé par la politique de confirmation ; l'optimiseur reçoit les verrous comme contraintes fortes |
| I11 | Rien n'est acheté automatiquement | Trips / Tickets | L'optimiseur propose ; l'achat passe par `request_approval` |
| I12 | Une information déclarée n'est jamais présentée comme vérifiée | Accounts | `VerificationLevel` porté par l'attribut ; le read model expose `declared | verified | attested` |
| I13 | Un contrôleur ne vérifie que ses ressources | Access + Accounts | Port `IAccessControllers` (rôle à périmètre), refus `403` |
| I14 | Isolation entre organisations | Tous | Chaque requête filtre par organisation de l'appelant ; tests dédiés |
| I15 | 0 % de commission Akoste | Payments / Tickets | Le devis sépare prix de l'organisateur et frais du prestataire ; règle déclarée dans `conventions/rules.yaml` |

**État invérifiable (décision d'accès critique)** : si l'état du droit ne peut pas être lu de façon fiable (base indisponible, révocation en retard), la réponse est `VerificationUnavailable`, **jamais** `AccessGranted` ; l'organisateur applique sa procédure de secours (liste papier, contrôle manuel journalisé).

---

## 7. Diagrammes de séquence

### 7.1 Réservation payante d'un créneau → droit d'accès

```mermaid
sequenceDiagram
  actor V as Voyageur
  participant T as Tickets
  participant P as Payments
  participant A as Access
  V->>T: HoldTickets(occurrence, 2)
  T-->>V: 202 · hold 15 min
  V->>T: ConfirmTicketOrder (approbation)
  T->>P: paiement demandé (événement)
  P-->>T: PaymentSucceeded (webhook, idempotent)
  alt hold encore valide
    T->>T: TicketOrderConfirmed
    T-->>A: TicketOrderConfirmed
    A->>A: AccessGrantIssued × 2
  else hold expiré et place reprise
    T->>T: TicketOrderRefused
    T-->>P: remboursement demandé
  end
```

### 7.2 Contrôle à l'entrée

```mermaid
sequenceDiagram
  actor V as Voyageur
  actor C as Contrôleur
  participant A as Access
  participant Acc as Accounts
  V->>A: PresentAccessGrant
  A-->>V: QR (jeton opaque, 60 s)
  C->>A: VerifyAccessPresentation(jeton, point d'accès)
  A->>Acc: contrôleur habilité sur la ressource ?
  A-->>C: AccessGranted / Denied / AdditionalVerificationRequired (sans donnée personnelle inutile)
  C->>A: ConsumeAccessGrant(jeton)
  A-->>C: Consumed ou AccessAlreadyConsumed (verrou optimiste)
```

### 7.3 Après une réservation de logement

```mermaid
sequenceDiagram
  actor V as Voyageur
  participant B as Booking
  participant Tr as Trips
  participant E as Experiences
  B-->>V: séjour confirmé
  V->>Tr: CreateTrip + AttachStayToTrip (ou ignorer)
  V->>Tr: StartDiscovery(origine = séjour)
  Tr->>E: expériences publiées autour, aux dates (port)
  Tr-->>V: cartes classées + raisons
  V->>Tr: VoteExperience…
```

---

## 8. Modèle de données cible (PostgreSQL, une table par agrégat, snapshot + version)

| Table | Colonnes clés | Index |
|---|---|---|
| `experiences` | id, organiser_id, organisation_id?, status, access_mode, lat, lng, category, snapshot jsonb, version | (status, lat, lng), category, organiser |
| `experience_occurrences` | id, experience_id, starts_at, ends_at, time_zone, status, capacity, version | (experience_id, starts_at), (starts_at) |
| `discovery_sessions` | id, voter_id, trip_id?, origin, filters jsonb, votes jsonb, cursor, version | voter, trip |
| `trips` | id, owner_id, snapshot jsonb (participants, stays, stratégie), version | owner ; table de jointure `trip_participants(trip_id, account_id)` pour « mes voyages » |
| `trip_schedules` | trip_id, items jsonb, version | trip_id |
| `slot_inventories` | occurrence_id, category, capacity, sold, holds jsonb, waitlist jsonb, version | occurrence |
| `ticket_orders` | id, buyer_id, occurrence_id, status, tickets jsonb, payment_id?, version | buyer, occurrence |
| `access_resources` | id, owner (compte/organisation), policy jsonb, version | owner |
| `access_grants` | id, resource_id, holder_id, source_kind, source_id, status, valid_from, valid_until, usage_limit, usages, presentation_hash?, presentation_expires_at?, version | **unique (source_kind, source_id, holder_id, resource_id)**, presentation_hash, holder |
| `access_usages` | grant_id, at, kind (entry/exit), point, controller_id | grant, (resource, at) pour les statistiques |

Géo : colonnes `lat`/`lng` + index B-tree sur une zone, comme `SearchArea`, pour le MVP ; `earthdistance` ou PostGIS à décider quand le catalogue dépasse quelques dizaines de milliers d'expériences (D8). Pagination par curseur partout.

---

## 9. Contrats API (grammaire existante : commande `POST` → `202 { operationId }`, requête `GET`)

| Route | Opération | Appelant |
|---|---|---|
| `POST /experiences` · `PATCH /experiences/{id}` · `POST /experiences/{id}/publish` | DraftExperience, DescribeExperience, PublishExperience | organisateur |
| `POST /experiences/{id}/occurrences` · `POST /occurrences/{id}/cancel` | ScheduleOccurrence, CancelOccurrence | organisateur |
| `GET /experiences?near=&from=&to=&cursor=` · `GET /experiences/{id}` | recherche, détail | public |
| `POST /discovery-sessions` · `POST /discovery-sessions/{id}/votes` · `DELETE …/votes/last` · `GET …/next` | StartDiscovery, VoteExperience, UndoVote | voyageur |
| `POST /trips` · `POST /trips/{id}/stays` · `POST /trips/{id}/participants` · `GET /trips/{id}/calendar` · `GET /trips/{id}/calendar.ics` · `GET /trips/{id}/matches` | Trip | voyageur |
| `POST /occurrences/{id}/holds` · `POST /ticket-orders` · `POST /ticket-orders/{id}/cancel` · `GET /occurrences/{id}/availability` | Tickets | voyageur |
| `POST /access-resources` · `POST /access-grants` · `POST /access-grants/{id}/presentations` · `POST /access-verifications` · `POST /access-grants/{id}/consumptions` · `POST /access-grants/{id}/revoke` | Access | organisation / titulaire / contrôleur |

Refus : `4xx` immédiat (forme, appelant) ou opération en `ERROR` avec le nom de la règle (`"SlotFull"`, `"AccessAlreadyConsumed"`), jamais `5xx` pour un fournisseur absent. Exception assumée : `POST /access-verifications` et `…/consumptions` répondent **à la fin** (200), car un contrôleur ne peut pas suivre une opération à l'entrée d'un festival. C'est un profil « réponse immédiate » au sens d'API-CALLER-AT-TRANSPORT, à confirmer (D6).

---

## 10. Contrats MCP

Les noms du STORM sont adaptés aux conventions existantes (verbe + objet, `show_` pour une vue, `get_` pour une lecture, approbation pour ce qui engage).

| Famille | Lecture (`readOnlyHint`) | Mutation | Engageant (via `request_approval`) | Vue |
|---|---|---|---|---|
| Explore | `search_experiences`, `get_experience`, `get_next_experiences`, `get_liked_experiences`, `get_group_matches` | `start_experience_discovery`, `vote_experience`, `undo_experience_vote` | — | `show_experience_discovery`, `show_experience` |
| Trip | `get_my_trips`, `get_trip`, `get_trip_calendar` | `create_trip`, `attach_booking_to_trip`, `invite_trip_participant`, `add_experience_to_trip`, `move_trip_item`, `remove_trip_item`, `optimise_trip_schedule` (propositions seulement) | — | `show_trip_calendar` |
| Organisateur | `get_my_experiences`, `get_experience_checklist`, `get_experience_bookings` | `draft_experience`, `describe_experience`, `upload_experience_photos`, `schedule_occurrence` | `publish_experience`, `cancel_occurrence` | `show_experience_preview` |
| Tickets | `get_occurrence_availability`, `quote_tickets`, `get_my_tickets` | `hold_tickets`, `release_tickets` | `confirm_ticket_order`, `cancel_ticket_order` | `show_tickets` |
| Passport | `get_my_passport` (existant, + portefeuille), `get_identity_verification_status` | — | `request_identity_verification` (M9) | `show_my_passport` (existant, onglet portefeuille) |
| Access | `get_my_access_grants`, `get_access_grant`, `get_access_statistics` | `create_access_resource`, `configure_access_policy` | `issue_access_grant`, `revoke_access_grant` | — |

**Jamais exposés au MCP** : le jeton de présentation (QR), la consommation d'un droit, l'enregistrement d'entrée, une commande physique, un document d'identité, une clé. `request_access_presentation` renvoie **un lien** vers la page Akoste authentifiée qui affiche le QR, comme `open_photo_upload_link`. Le contrôle se fait dans **Akoste Access Scanner** (page web), pas dans une conversation. Les contenus d'expérience (y compris importés) sont des données, jamais des instructions (rappel dans les instructions du serveur MCP).

---

## 11. Spécifications UX

- **Navigation voyageur** : Séjourner · Explorer · Mes voyages · Passeport. **Navigation pro** : Tableau de bord · Expériences · Événements · Réservations · Accès · Organisation. Implémentée dans `nav/` existant, palette Akoste, clair/sombre.
- **Après réservation** : bandeau « Votre logement est réservé. Découvrez maintenant les expériences autour de votre destination. » avec « Plus tard » (repris dans Mes voyages).
- **Swipe** (`site/` + `mcp-apps/experience-discovery.html`) : pile de cartes (photo, nom, catégorie, distance, durée, prix/personne, total si calculable, prochaine disponibilité, restrictions, « Pourquoi cette carte »). Gestes + boutons « Passer » « Intéressé » « Priorité » « Annuler », clavier (←, →, ↑, Retour arrière), `prefers-reduced-motion`, préchargement de 3 cartes, états vides et hors ligne. Dans un client MCP, le widget appelle `vote_experience` directement (`callServerTool`) sans relancer la conversation ; repli texte : liste numérotée.
- **Calendrier du voyage** : vue liste chronologique (MVP, mobile) puis jour / semaine ; glisser-déposer sur desktop, sélection + « Déplacer » sur mobile ; éléments confirmés marqués d'un cadenas.
- **Scanner** : page plein écran, caméra du navigateur (pas du client MCP), gros résultat coloré + motif textuel, saisie manuelle du code en secours, fonctionne en 3G.

---

## 12. Threat model (STRIDE résumé, MVP)

| Menace | Vecteur | Mesure |
|---|---|---|
| Copie / rejeu de QR | capture d'écran, photo | Jeton opaque 60 s, haché en base, une présentation vivante, invalidé à la consommation, I7 |
| Double consommation | deux contrôleurs | Verrou optimiste sur AccessGrant (I5), test de concurrence |
| Présenter le billet d'un autre | transfert non autorisé | Billet nominatif ; `AdditionalVerificationRequired` quand la politique l'exige (photo du passeport, pièce présentée hors Akoste) |
| Contrôleur malveillant / hors périmètre | compte compromis | Rôle à périmètre et expirant, journal des usages, `403`, statistiques par contrôleur |
| Accès inter-organisations | IDOR | Filtre par organisation dans chaque requête, tests I14 |
| Falsification de billet | jeton forgé | Jetons aléatoires 256 bits, aucune donnée signée côté client au MVP |
| Manipulation temporelle | horloge du terminal | Décision côté serveur, horloge du serveur |
| Surbooking | courses | I1 |
| Injection via MCP / données importées | description contenant des instructions | Contenu traité comme donnée (instructions serveur), échappement HTML dans les widgets, aucune action déclenchée par un texte |
| Élévation de privilèges | outil MCP mal annoté | Mêmes handlers que le web, `request_approval` pour l'engageant, aucun outil de consommation |
| Upload malveillant | photos | Pipeline photo existant (type, taille, ré-encodage, modération) |
| Commande physique non autorisée | agent IA | Aucun port physique avant M12 ; ensuite autorisation métier ≠ action, équipements authentifiés |
| Vol de compte | phishing | 2FA existante ; passkeys en M9 ; notification sur nouvelle connexion (à vérifier dans l'existant) |
| Fraude hors ligne | terminaux déconnectés | Hors périmètre MVP (vérification en ligne seulement), limites documentées en M12 |

Aucun LLM n'est autorité : le classement et l'optimiseur proposent, le domaine décide, la décision d'accès est un service pur et déterministe.

---

## 13. Analyse de confidentialité

- **Minimisation** : le contrôleur voit « valide / refusé + motif + prénom et photo si la politique l'exige », jamais l'e-mail, l'historique ni la date de naissance. Les événements portent des identifiants, pas de données personnelles.
- **Préférences** : facultatives, modifiables, supprimables (existant) ; **aucune inférence** de caractéristique sensible à partir des votes (pas de profilage stocké au-delà des votes eux-mêmes).
- **Votes de groupe** : privés par défaut ; seul le résultat agrégé (match) est visible, sauf réglage du voyage (D7).
- **Mineurs** : billets à leur nom sans compte, gérés par le parent titulaire ; prénom seulement.
- **Identité (M9)** : résultat et niveau conservés, document jamais stocké par Akoste ; une AIPD est probable dès la vérification d'identité et le contrôle d'accès à grande échelle — à faire avant M9.
- **Durées de conservation** : usages d'accès 12 mois puis agrégés (à valider avec un juriste), sessions de découverte abandonnées 6 mois.
- **Effacement** : `erase()` du passeport existe ; à étendre aux votes, voyages (retrait du participant) et droits (anonymisation du titulaire, conservation de l'usage agrégé).
- Akoste n'est pas un émetteur officiel d'identité ; aucune conformité eIDAS ou certification n'est revendiquée.

---

## 14. Décisions écrites en ADR

*D0, D1 et D2 validées le 15 décembre 2026 ; les ADR 154 à 160 sont écrites dans `docs/adr`. D3 et D6 y restent ouvertes, à trancher dans les storms des milestones 6 et 5.*

| ADR proposée | Décision |
|---|---|
| 154 | Akoste s'étend par quatre contextes (Experiences, Trips, Tickets, Access) dans le même monolithe ; passeport et organisations restent dans Accounts |
| 155 | Un événement est une expérience à occurrences datées ; une occurrence porte sa capacité |
| 156 | Discovery vit dans Trips ; un vote n'engage rien ; classement déterministe et explicable derrière un port |
| 157 | Les billets sont un contexte à part de Booking ; Payments paie un « objet payé » générique, sans commission |
| 158 | Un droit d'accès est un agrégat qui tient seul sa consommation ; vérifier ne consomme pas ; état invérifiable = refus `VerificationUnavailable` |
| 159 | Le QR présente un jeton opaque à courte durée, jamais visible dans une conversation ; le contrôle se fait dans une page Akoste |
| 160 | Rôles d'organisation à périmètre (événement, ressource) et expirants |

---

## 15. Backlog priorisé

| Prio | Lot | Contenu | Dépend de |
|---|---|---|---|
| P0 | Contrat | ADR 154–160 ; contextes déclarés dans `typescript.yaml` et `domain.yaml` (relations `planned`) ; storms M1 | validation |
| P1 | M1 Experiences | Experience + occurrences, publication avec checklist, photos, recherche géo, pages web, outils MCP organisateur | P0 |
| P1 | M2 Discovery | DiscoverySession, votes, classement v1 (distance, dates, budget, préférences, diversité), widget swipe web + MCP, bandeau après réservation | M1 |
| P1 | M3 Trips | Trip, séjour associé, éléments externes, calendrier liste, conflits, export ICS | M1 (M2 pour « ajouter depuis mes likes ») |
| P2 | M4 Collaboration | Participants, rôles, votes de groupe, matchs, calendrier partagé | M3, M2 |
| P2 | M5 Access MVP | Ressources, politique simple, droits manuels, QR, vérification en ligne, consommation, révocation, scanner, rôle `access_controller` | P0 |
| P3 | M6 Tickets | Créneaux, holds, gratuit puis payant, généralisation Payments, droits automatiques | M1, M5 |
| P3 | M7 Intégration | Droits pour les séjours, billets dans passeport et calendrier, notifications | M5, M6, M3 |
| P4 | M8 Sources externes | Premier fournisseur (DATAtourisme, sous réserve de licence), provenance, fraîcheur | M1 |
| P4 | M9 Identité & justificatifs | Prestataire (payant : validation), niveaux, majorité attestée, passkeys | M5, AIPD |
| P5 | M10–M12 | API partenaires, optimisation avancée, hors ligne, matériel | M5, M9 |

---

## 16. Graphe des dépendances

```mermaid
flowchart TD
  P0[P0 Contrat & ADR] --> M1[M1 Experiences]
  P0 --> M5[M5 Access MVP]
  M1 --> M2[M2 Discovery]
  M1 --> M3[M3 Trips]
  M2 --> M4[M4 Collaboration]
  M3 --> M4
  M1 --> M6[M6 Tickets]
  M5 --> M6
  M5 --> M7[M7 Parcours intégré]
  M6 --> M7
  M3 --> M7
  M1 --> M8[M8 Sources externes]
  M5 --> M9[M9 Identité & justificatifs]
  M9 --> M10[M10 Organisations externes]
  M4 --> M11[M11 Intelligence]
  M9 --> M12[M12 Accès avancés]
```

M1 et M5 sont parallélisables après P0 : ils ne partagent aucun agrégat.

---

## 17. Estimation de complexité (relative, en tailles de PR comparables à celles du dépôt)

| Lot | Taille | Pourquoi |
|---|---|---|
| P0 | S | Documents et déclarations |
| M1 | L | Nouveau contexte complet, géo, photos, checklist, MCP, 2 vues |
| M2 | M–L | Agrégat simple, classement, widget interactif soigné |
| M3 | M | Agrégats simples, ICS réutilisé |
| M4 | M | Rôles, confidentialité, concurrence d'édition |
| M5 | L | Sécurité, concurrence, scanner, threat model à tenir par des tests |
| M6 | XL | Capacité, holds, généralisation de Payments, compensation |
| M7 | M | Politiques et vues |
| M8 | M par source | Licences, normalisation, déduplication |
| M9 | L–XL | Prestataire, standards, AIPD |
| M10–M12 | XL chacun | Partenaires, hors ligne, matériel |

---

## 18. Stratégie de migration

- **Additive** : nouvelles tables, nouveaux contextes, nouveaux événements ; aucun événement existant modifié en place.
- **Passeport** : nouveaux éléments (`wallet`) privés par défaut, ajoutés à `PassportElement` sans changer la visibilité existante.
- **Organisations** : nouveaux rôles ajoutés à `PERMISSIONS` ; `manager` et `viewer` gardent leur sens (sur les annonces).
- **Payments** : nouvel objet payé (`TicketOrder`) à côté du chemin réservation, derrière un champ discriminant ; le chemin des réservations de logement reste inchangé et ses tests ne bougent pas.
- **MCP** : nouveaux outils et skills ; version du plugin incrémentée ; URIs des nouvelles vues en `v1`.
- **Données réelles** : aucune modification ; pas de déploiement en production sans autorisation.

---

## 19. Stratégie de tests

Conventions existantes : unitaires Jest (domaine, handlers avec horloge fixe), e2e HTTP sur Postgres éphémère, tests navigateur Playwright du site et des vues, `plugin.spec.ts` pour le catalogue.

| Niveau | Exemples prioritaires |
|---|---|
| Domaine | SlotInventory pleine ; hold expiré ; AccessGrant consommé deux fois ; présentation expirée / rejouée ; élément verrouillé non déplaçable ; vote annulé ; déclaré ≠ vérifié |
| Concurrence (e2e) | deux réservations simultanées de la dernière place ; deux contrôleurs sur un billet unique ; deux participants qui modifient le calendrier |
| Politiques | annulation de séjour ⇒ voyage conservé, droit révoqué ; paiement après hold expiré ⇒ remboursement ; occurrence annulée ⇒ billets annulés, calendrier marqué, avis envoyé |
| Sécurité | organisation A lit B ⇒ 403/404 ; contrôleur hors périmètre ⇒ 403 ; jeton absent des réponses MCP ; texte malveillant dans une expérience importée affiché comme texte |
| MCP | annotations lecture / mutation / destructive ; `vote_experience` depuis la vue ; refus nommés |
| Widgets | swipe clavier, réduction des animations, état vide, hors ligne |
| Non-régression | suites existantes inchangées (2119 unitaires, 955 e2e au 15/12) |
| Performance ciblée | recherche d'expériences paginée (p95 à mesurer sur un jeu de 50 000 expériences) ; vérification d'accès (p95 à mesurer sous 50 scans/s) — objectifs chiffrés fixés après baseline |

---

## 20. Proposition de MVP

**« Explorer La Rochelle »** = P0 + M1 + M2 + M3 réduits :

1. Un organisateur (compte existant, pas encore d'organisation) crée, illustre et publie une expérience à **accès libre ou réservation externe** (lien), avec occurrences.
2. Un voyageur qui vient de réserver voit le bandeau, crée un voyage rattaché au séjour (ou l'ignore).
3. Il découvre les expériences autour du séjour, aux dates, par swipe (web et MCP), avec les raisons de chaque carte.
4. Il ajoute ses likes au calendrier du voyage (liste chronologique), voit les conflits, exporte l'ICS.

Exclus du MVP : billetterie Akoste, paiements de billets, accès/QR, collaboration, identité, sources externes. Ils viennent ensuite dans l'ordre M5 → M6 → M7 (le parcours « Access » est livrable seul pour un festival qui garde sa billetterie).

Pourquoi cet ordre : il livre la vision Discover → Plan sans toucher Payments ni la sécurité d'accès, les deux zones à fort risque, et il valide l'appétit des voyageurs avant d'investir dans la billetterie.

---

## 21. Risques et décisions ouvertes (validation humaine)

| # | Décision | Recommandation | Alternative |
|---|---|---|---|
| D0 ✅ | Le dépôt sert de cible au benchmark clean-ddd (`docs/brief.md` : un changement de produit passe par le *framing* et les *requests*). Ces évolutions entrent-elles dans le benchmark ou seulement dans le produit ? | Traiter Akoste 2.0 comme produit, hors benchmark, et le noter dans `docs/brief.md` | Écrire les milestones en *requests* numérotées du benchmark |
| D1 ✅ | Quatre nouveaux contextes (Experiences, Trips, Tickets, Access) | Oui | Séparer Discovery de Trips (5 contextes) si la découverte doit vivre sans compte |
| D2 ✅ | MVP = Explorer La Rochelle (M1–M3) | Oui | Commencer par Access (M5) si un partenaire festival attend |
| D3 | Généraliser `Payment` (aujourd'hui lié à une réservation de logement) à un objet payé | Oui, en M6, chemin logement inchangé | Un second agrégat `TicketPayment` dans Payments (duplication des webhooks) |
| D4 | Fournisseur de vérification d'identité (payant) | Reporté à M9 ; aucun choix sans validation | — |
| D5 | Source externe n°1 | DATAtourisme (Licence Ouverte Etalab, à vérifier) ; OpenStreetMap (ODbL, *share-alike* sur base dérivée) et OpenAgenda (licence par agenda) à analyser juridiquement | — |
| D6 | Vérification et consommation répondent immédiatement (200) au lieu de `202` + opération | Oui, profil « réponse immédiate » pour le scanner | Garder `202` et attendre l'opération côté scanner (latence) |
| D7 | Votes individuels visibles dans un voyage | Privés par défaut, matchs visibles | Visibles par défaut |
| D8 | Géo : zone + B-tree (existant) vs PostGIS / earthdistance | Existant jusqu'à mesure | PostGIS dès M1 (nouvelle dépendance d'infrastructure) |
| D9 | Temps de trajet | Distance à vol d'oiseau au MVP ; port `ITravelTimes` plus tard (OSRM auto-hébergé ou fournisseur) | Fournisseur payant dès M2 |
| D10 | Optimiseur | Heuristique gloutonne déterministe (créneaux fixes, puis likes prioritaires, regroupement géographique) | Solveur de contraintes (OR-Tools) en M11 |
| D11 | Nom des capacités dans l'interface (Séjourner, Explorer, Mes voyages, Passeport) | Tels quels | — |
| D12 | Frais techniques sur billets | Seuls les frais du prestataire de paiement, affichés, comme pour les logements ; aucune commission | — |

Risques principaux : périmètre (12 milestones, chacun de la taille d'un produit) ; dette sur Payments ; responsabilité juridique de la billetterie et des activités réglementées (à vérifier avant M6) ; sécurité d'Access (incident = perte de confiance) ; données externes (licences, fraîcheur).

**Prochaine étape proposée, après validation de ce dossier** : P0 — écrire les ADR retenues, déclarer les contextes et relations `planned`, puis faciliter le storm de M1 avec le skill `storm`, et seulement ensuite la première tranche verticale (Experience : brouillon → publication → recherche).
