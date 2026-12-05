# Requirements Traceability

This document maps the current Cooks Nook implementation to the functional
requirements in the senior-project proposal.

| Requirement area | Current implementation | Evidence | Status |
| --- | --- | --- | --- |
| FR-1.1–FR-1.4 User accounts | Registration and login use email/password, bcrypt password hashing, and JWT tokens. | `src/routes/auth.js`, `tests/auth.test.js` | Implemented |
| FR-1.5–FR-1.6 Protected ownership | Protected recipe routes require a JWT and scope reads, edits, and deletes to the authenticated user. | `src/middleware/requireAuth.js`, `tests/recipes.test.js` | Implemented |
| FR-2.1–FR-2.5 Recipe CRUD | Recipes support create, read, update, and delete operations with ingredients and ordered steps. | `src/routes/recipes.js`, `tests/recipes.test.js` | Implemented |
| FR-2.6 Ingredient reuse | Ingredient names use shared master records through Prisma relations. | `src/routes/recipes.js`, `prisma/schema.prisma` | Implemented |
| FR-3.1–FR-3.4 Organization and search | Tags, name search, ingredient filtering, time filtering, allergen hiding, and ranked search are supported. | `src/lib/search.js`, `tests/search.test.js`, `scripts/evaluate-search.js` | Implemented |
| FR-4.1–FR-4.4 Recipe suggestions | Ollama/OpenAI-compatible generation, TheMealDB lookup, offline fallback, editable drafts, validation, and AI disclosure are supported. | `src/routes/suggestions.js`, `scripts/evaluate-suggestions.js` | Implemented with limitations |
| FR-5.1–FR-5.3 Allergen substitutions | Persisted account restrictions, catalog substitutions, ingredient flags, step checks, and single-draft substitutions are supported. | `src/lib/substitutions.js`, `tests/substitution-matcher.test.js` | Implemented with limited catalog coverage |
| FR-6.1–FR-6.5 Cooking assistant | Recipe-grounded chat supports bounded history, step questions, substitutions, safety notes, and provider/offline fallback. | `src/routes/assistant.js`, `tests/assistant.test.js`, `scripts/evaluate-assistant.js` | Implemented with local-model limitations |

## Known limitations

- Allergen detection uses a finite catalog and cannot guarantee that an
  ingredient or recipe is allergen-free.
- Local Ollama output can vary and may require post-processing or manual review.
- The assistant is stateless on the server; recent conversation history is
  supplied by the client and is capped for safety and cost control.
- Favorites, cooking history, meal planning, shopping lists, and image-based
  ingredient recognition are not part of the MVP.
- A hosted database and production deployment still need to be configured.
