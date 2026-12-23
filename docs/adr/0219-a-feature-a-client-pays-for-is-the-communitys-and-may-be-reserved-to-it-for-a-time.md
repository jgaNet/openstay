# 219. A feature a client pays for is the community's, and may be reserved to it for a time

Date: 2026-12-23. **Accepted**, by the maintainer, who wants to earn from development asked by a client (« faire du développement
spécifique pour certains clients »), keeps one code for the community (« au final le code est pour la communauté »), refused an
environment per client (« je ne veux pas un environnement par client »), lets the feature be « activée pour la communauté ou
seulement pour le client », the price following, and chose an exclusivity limited in time (« exclusivité limitée »). The requests
are not public (« les demandes ne sont pas publiques ») and may come by email.

## Context

Akoste is open source (AGPL-3.0) and takes no commission. A client — any actor of travel: a host, a hotel, an organiser, a tourist
office — may pay for a feature it needs. Three shapes were weighed:

- **Code for one client** (`if (client === 'X')`, a branch, a fork): the code drifts, each change breaks a client nobody tests, and
  under the AGPL the users of the service are owed that code anyway.
- **An instance or an environment per client**: a deployment, secrets and an upgrade to keep for each client, for what is most often
  one behaviour switched on. Refused by the maintainer.
- **One code, one instance, and an activation per feature**: the feature is written once for everyone; who may use it is a fact of
  the instance's data, decided by an administrator and read by the rule that needs it.

A flag read anywhere, or carried by the ExecutionContext, would be a service locator (ARCH-EXECUTION-CONTEXT); who may use a feature
is a business rule, and it belongs to the domain.

## Decision

**A feature a client pays for is written in `openstay`, for the community.**
- The code names no client. The issue it is written from says the need in the product's words, without the client, its budget or
  its context; the request, the exchanges and the quote stay out of the repository (an email thread, a private ticket).
- Its storm and its plan are those of any feature; the code is held to them the same way.

**A feature that may be reserved has an activation, which is data of the instance.**
- An activation is one of two: **open to everyone**, or **reserved** to one or more organisations **until a date**. There is no
  reservation without an end: when its date has passed, the feature is open to everyone, with nothing to do (read at the one
  clock's now, DOMAIN-ONE-CLOCK, ADR 143).
- An administrator decides it — reserve, extend, open to everyone — on their approval, and each decision is one audit entry
  (ADR 70, ADR 117).
- A feature written without a reservation in mind has no activation and is open to everyone, as today.

**A new context holds the activations; the context of the feature asks it through a port it owns.**
- The context (named in its storm, *Activations* until then) holds each reservable feature's activation, and answers whether a
  feature is open to an organisation at a time.
- The context that carries the feature declares a port in its own words and refuses, when the feature is not open, with a rule
  named in the register, `FeatureNotEnabled` (DOMAIN-RULE-NAMED): the refusal is the domain's, at the time of the command.
- **The feature belongs to the organisation that owns the subject, not to the caller**: a hotel's reserved option on its listings
  is used by its travellers on those listings, and by nobody on another host's.
- The transport follows the same answer for comfort only: a tool of a feature not open is not listed (as ADR 207 lists the tools
  of a token's scopes), a button is not shown. The refusal stays in the domain.
- The relationship between the two contexts is declared in the context map before the code that carries it (CTX-MAP-DECLARED).

**Once a feature is open to everyone for good, the check is removed from the code.**
- A reservation over, the port, the refusal and the activation of that feature are taken out in the next release that touches it;
  a feature open to everyone carries no switch.

**The price follows the activation.** It is the maintainer's to set, out of the repository; the shapes are:

| Activation | Price |
|---|---|
| Open to everyone at delivery | The development, funded by the client (« financé par… » said only if the client wants it) |
| Reserved for N months, then open to everyone | The development, plus a premium for the exclusivity that grows with N |

## Consequences

- One code and one instance: a client's feature ships in an ordinary release, and its activation is an administrator's decision,
  not a deployment.
- The repository shows that a feature may be reserved, never to whom; the list of reservations lives in the instance's data.
- The exclusivity holds on Akoste's instance only: under the AGPL anyone who runs their own instance may open every feature. It is
  a commercial promise, written in the client's contract, not a lock in the code.
- The shared kernel's AdministratorDecided gains five actions — `feature-reserved`, `feature-beneficiary-added`,
  `feature-beneficiary-removed`, `feature-reservation-extended`, `feature-opened` — added values only: the pairs that already
  carry it are not changed. The end of a reservation is told as a new integration event, FeatureReservationEnding.
- Each reservable feature costs a port, a refusal and a test until its reservation ends, then a removal; a feature that is not
  reserved costs nothing.
- Left to the storm of the new context: its name; the longest reservation allowed; whether an organisation's members, its listings
  or both carry the activation; what a client sees of its reservation and its end; what happens to what was made with a feature
  when its reservation ends without a renewal (nothing, since it opens to everyone — to be confirmed).
