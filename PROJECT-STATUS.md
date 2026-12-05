# Project Status

## MVP scope completed

- Authenticated multi-user accounts with hashed passwords and JWT access.
- User-owned recipe CRUD with ingredients, notes, ordered steps, tags, and
  filtering.
- Ranked recipe search across names, tags, and ingredients, including exact,
  partial, plural, accent, and limited typo handling.
- AI-assisted recipe drafts with editable ingredients and steps.
- TheMealDB recipe lookup with source attribution.
- Allergen preferences, catalog substitutions, conflict checks, and step-level
  allergen handling.
- Recipe-grounded cooking assistant chat with bounded history and step focus.
- Responsive editor controls, mobile layout support, and a toggleable recipe
  sidebar.

## Evaluation evidence

- Backend and integration suite: **78/78 tests passing**.
- Search evaluation: ranked results improved fixture precision@3, MRR, and
  nDCG@5 over the previous substring/newest-first behavior. See
  `AI-EVALUATION-SUMMARY.md` and the search evaluation output.
- Final local Ollama suggestion evaluation: 20 cases, 0 provider fallbacks,
  17/20 final allergen-safe drafts, and 18/20 behavior checks passed.
- Final local Ollama assistant evaluation: 15/15 behavior checks passed with
  no provider fallbacks. Manual response scoring remains part of the risk
  review.

## Deferred or post-MVP work

- Hosted PostgreSQL deployment and production smoke testing.
- Final manual browser acceptance pass at mobile and desktop breakpoints.
- Expanded allergen catalog and stronger food-product verification.
- Favorites and cooking-history ranking signals.
- Persisted assistant conversations.
- Meal planning, shopping lists, and image-based ingredient recognition.

## Release readiness

The application is suitable as a senior-project MVP demonstration. Before a
public deployment, configure production secrets, run `npx prisma migrate deploy`
against the hosted database, set `CORS_ORIGIN`, verify the LLM provider, and
complete the browser acceptance checklist.
