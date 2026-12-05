# Cooks Nook

An AI-assisted cookbook prototype with authenticated recipe CRUD, search and
filtering, persisted allergen settings, database-backed substitutions, an
ingredient draft generator, and a recipe-grounded cooking assistant.

Project completion and requirements evidence are tracked in
[`PROJECT-STATUS.md`](PROJECT-STATUS.md) and
[`REQUIREMENTS-TRACEABILITY.md`](REQUIREMENTS-TRACEABILITY.md).

## Stack

- **Runtime:** Node.js + Express
- **Database:** PostgreSQL
- **ORM:** Prisma (`prisma/schema.prisma`)
- **Auth:** JWT + bcrypt
- **Frontend:** browser prototype served by Express from `frontend/`

## Schema overview

- `User` — account + auth info
- `Recipe` — belongs to a user; has servings/prep/cook time
- `Step` — ordered instructions for a recipe
- `Ingredient` — master ingredient list, shared across all recipes
- `RecipeIngredient` — join table holding the quantity/unit of an ingredient
  *within* a specific recipe
- `Tag` / `RecipeTag` — categorization and filtering
- `Allergen` / `UserAllergen` — a user's declared dietary restrictions
- `IngredientSubstitute` — suggested swap for an ingredient, optionally tied
  to a specific allergen (e.g., butter → olive oil for a dairy restriction)

## Getting set up in VS Code

1. Install extensions: **Prisma** (by Prisma) and **ESLint**.
2. Install PostgreSQL locally (with pgAdmin 4), or use a free hosted
   instance on [Neon](https://neon.tech) or [Railway](https://railway.app).
3. In this folder:
   ```bash
   npm install
   cp .env.example .env
   # edit .env with your real DATABASE_URL and JWT_SECRET
   npx prisma migrate dev --name init
   ```
4. `npx prisma studio` opens a browser-based GUI to inspect your tables.
5. `npm run dev` starts the API on `http://localhost:3001` (auto-restarts on
   file changes). Visit `http://localhost:3001/health` to confirm it's up.

## Hosting checklist

For a hosted deployment, use a managed PostgreSQL database and set the
following environment variables in the hosting provider's secret settings:

- `DATABASE_URL` — the provider's PostgreSQL connection string.
- `JWT_SECRET` — a long, randomly generated secret; never reuse the example
  value or commit a real secret.
- `NODE_ENV=production`.
- `PORT` — usually supplied by the hosting provider; the app uses it when set.
- `CORS_ORIGIN` — the exact frontend origin, such as
  `https://cooks-nook.example.com`, when the frontend is hosted separately.
  Multiple origins may be comma-separated. Leave it blank when this server
  serves the frontend from the same origin.
- LLM settings appropriate for the deployment. A local Ollama URL such as
  `http://localhost:11434` is not reachable from most cloud hosts; use a
  reachable provider or intentionally set `LLM_OFFLINE_MODE=true`.

Deploy database migrations before starting the application:

```bash
npm ci
npx prisma generate
npx prisma migrate deploy
npm start
```

Use `prisma migrate deploy` in hosting environments; `prisma migrate dev` is
for local development and may reset or modify a development database. Confirm
`GET /health` returns `{ "status": "ok" }` after deployment, then test login,
recipe ownership, CRUD, search, and the configured AI provider against the
hosted URL. Do not enable `LLM_DEBUG_LOG` or `EVAL_CAPTURE_RAW` in production.

## Authentication (Task 3)

- `POST /auth/register` — body `{ email, password }`, returns `{ user, token }`.
- `POST /auth/login` — body `{ email, password }`, returns `{ user, token }`.
- `GET /me` — protected example route. Requires `Authorization: Bearer <token>`.

Passwords are hashed with bcrypt (12 salt rounds). Tokens are signed JWTs
valid for 7 days.

## Recipe CRUD (Task 4)

All routes below live under `/recipes`, require `Authorization: Bearer <token>`,
and are scoped to the logged-in user — one user can never read, edit, or
delete another user's recipes.

- `GET /recipes` — list the current user's recipes (summary fields). Optional
  query filters include `search`, `tag`, and `ingredient`, such as
  `/recipes?tag=dinner&ingredient=chicken`.
- `GET /recipes/:id` — full detail for one recipe, including its steps,
  ingredients, and tags.
- `POST /recipes` — create a recipe. Body:
  ```json
  {
    "name": "Spaghetti Carbonara",
    "servings": 4,
    "prepMinutes": 10,
    "cookMinutes": 20,
    "ingredients": [
      { "name": "Spaghetti", "quantity": 1, "unit": "lb" },
      { "name": "Eggs", "quantity": 4 },
      { "name": "Parmesan", "quantity": 1, "unit": "cup", "notes": "grated" }
    ],
    "steps": [
      { "instruction": "Boil the pasta until al dente." },
      { "instruction": "Whisk eggs and parmesan together." },
      { "instruction": "Toss hot pasta with the egg mixture off heat." }
    ],
    "tags": ["dinner", "quick meals"]
  }
  ```
  Ingredient names are matched against a shared `Ingredient` table — typing
  "Eggs" on two different recipes reuses the same ingredient row rather than
  creating duplicates.
  Tags are matched against a shared `Tag` table and can be used to organize
  recipes. Duplicate tag names in one request are ignored.
- `PUT /recipes/:id` — full update. Same body shape as `POST`; steps and
  ingredients are replaced wholesale (not merged/diffed).
- `DELETE /recipes/:id` — deletes a recipe and its steps/ingredient links.

## Dietary restrictions and substitutions

- `GET /me/allergens` — returns the authenticated user's persisted allergen settings.
- `PUT /me/allergens` — replaces the user's allergen settings. Supported values include `dairy`, `peanuts`, `tree nuts`, `eggs`, `gluten`, `soy`, `shellfish`, `fish`, and `sesame`; common synonyms are normalized.
- `GET /recipes/:id/substitutions` — returns database-backed substitutions for the saved recipe and the user's persisted allergens.
- The substitution catalog is stored in the `Allergen`, `UserAllergen`, `Ingredient`, and `IngredientSubstitute` tables. Shared aliases cover common forms such as `whole milk`, `unsalted butter`, `almonds`, `walnuts`, `pasta`, `flour tortillas`, and `soy sauce`; matching is exact against those aliases so broad substrings do not create unsafe false matches.
- Catalog synchronization removes mappings from older catalog versions so stale bases cannot continue producing suggestions.
- Saved-recipe checks return both possible allergen flags and substitutions. A missing substitution is explicitly presented as unknown rather than as evidence that the recipe is safe.

## Ingredient Maker

- `POST /recipes/suggest` — protected route that accepts a recipe name,
  servings, allergens, and available ingredients, then returns an editable
  ingredient and step draft. The draft is not saved until the user submits it
  through `POST /recipes`.
- When `LLM_API_KEY` is configured, the route uses structured JSON output from
  the configured LLM provider. When no key is configured, it uses an offline
  fallback for local development and testing.
- Set `LLM_DEBUG_LOG=true` temporarily when validating a live provider call to
  print the raw provider response, latency, and reported usage before the
  response is sanitized. Keep this disabled during normal development because
  raw model output may contain recipe-related input and output.
- To use Ollama locally, set `LLM_PROVIDER=ollama`, start Ollama, and set
  `OLLAMA_MODEL` to a model installed on the machine. The app uses Ollama's
  local `/api/chat` endpoint with the recipe suggestion JSON schema and does
  not require a cloud API key.
- When `MEALDB_ENABLED=true`, the route first searches TheMealDB by recipe name
  and converts the first matching result into the same editable draft format.
  Results are cached in memory for ten minutes. The app falls back to the
  configured LLM or offline generator when TheMealDB has no match or is
  unavailable. TheMealDB content should be credited in the application before
  public release; the free development endpoint is intended for testing.
- When allergens are provided, the response includes editable substitution
  recommendations with a reason and a caution instead of claiming that a
  substitute is automatically safe.
- Draft requests are bounded and rate-limited per authenticated user. Provider
  ingredient names are sanitized before they reach recipe CRUD validation.
- The substitution catalog is initialized once at application startup and uses
  a unique ingredient/substitute/allergen constraint to prevent duplicate rows.
- Gluten is used as a conservative starter category for wheat-containing
  ingredients; it is not a medical claim that wheat allergy and celiac disease
  are identical.

### Environment variables

The main provider settings are configured in `.env`:

| Variable | Purpose |
| --- | --- |
| `LLM_PROVIDER` | `openai` or `ollama`; determines which LLM adapter is used. |
| `LLM_API_KEY` | API key for the OpenAI-compatible provider. Keep it out of Git. |
| `LLM_API_URL` / `LLM_MODEL` | OpenAI-compatible endpoint and model. |
| `LLM_OFFLINE_MODE` | Forces deterministic offline drafts when set to `true`. |
| `LLM_TIMEOUT_MS` | Provider request timeout in milliseconds; useful for slow local model startup. |
| `OLLAMA_NUM_PREDICT` / `OLLAMA_SUGGESTION_NUM_PREDICT` / `OLLAMA_ASSISTANT_NUM_PREDICT` | Maximum generated tokens for Ollama requests; defaults are 1500 for drafts and 400 for assistant answers. |
| `OLLAMA_NUM_CTX` | Ollama context size, defaulting to 8192. |
| `OLLAMA_KEEP_ALIVE` | Ollama model keep-alive duration, defaulting to `15m`. |
| `LLM_DEBUG_LOG` | Logs raw provider output, latency, usage, and prompt version when `true`. |
| `OLLAMA_API_URL` / `OLLAMA_MODEL` | Local Ollama `/api/chat` endpoint and installed model name. |
| `MEALDB_ENABLED` / `MEALDB_API_URL` | Enables TheMealDB lookup and selects its API base URL. |

Provider failures return an offline draft with `source: "offline-fallback"` and
`fallbackReason: "provider_error"`. Deliberate offline operation uses
`fallbackReason: "offline_mode"`.

## Cooking Assistant

- `POST /recipes/assistant` — protected route that accepts `{ recipeId, question }` and returns an answer grounded in the user's saved recipe.
- The assistant explains vague cooking language, answers technique questions, and provides cautious substitution guidance with food-safety notes.
- It uses the configured LLM provider when available and an offline fallback when `LLM_OFFLINE_MODE=true` or no provider key is configured.

### Try it

```bash
# Create a recipe (replace <token> with a real one from /auth/login)
curl -X POST http://localhost:3001/recipes \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <token>" \
  -d '{"name":"Toast","ingredients":[{"name":"Bread","quantity":2,"unit":"slices"}],"steps":[{"instruction":"Toast the bread."}]}'

# List your recipes
curl http://localhost:3001/recipes -H "Authorization: Bearer <token>"
```

(On Windows PowerShell, use `curl.exe` and escape inner quotes, or use
`Invoke-RestMethod` — see chat history for examples.)

## Development status

The local prototype is covered by automated API, ownership, validation, offline
fallback, and fake-provider tests. Live LLM behavior requires a configured
provider key; local development defaults to the offline path.

## AI evaluation script

`scripts/evaluate-suggestions.js` runs 20 recipe-name cases against the
authenticated `/recipes/suggest` endpoint. It records schema validity, source
matching, ingredient and step counts, assumptions, questions, allergen
acknowledgement, ingredient conflicts, substitution coverage, safety language
for safety-relevant cases, latency, fallback reason, and prompt version.

Start the API with MealDB disabled when measuring an LLM:

```powershell
$env:MEALDB_ENABLED="false"
$env:LLM_PROVIDER="ollama"
$env:LLM_TIMEOUT_MS="120000"
npm start
```

Then provide a valid JWT and run the evaluation from a second terminal:

```powershell
$env:EVAL_TOKEN="<token>"
$env:EVAL_LABEL="llama3.1-8b"
$env:EVAL_EXPECT_SOURCE="ollama"
node scripts/evaluate-suggestions.js
```

Evaluation-specific variables are:

| Variable | Default | Purpose |
| --- | --- | --- |
| `EVAL_TOKEN` | none | Required JWT for the protected suggestion route. |
| `EVAL_BASE_URL` | `http://localhost:3001` | API base URL. |
| `EVAL_LABEL` | expected source | Model or prompt label stored with the results. |
| `EVAL_EXPECT_SOURCE` | `ollama` | Expected response source; another source counts as a failed case. |
| `EVAL_DELAY_MS` | `6500` | Delay between cases to stay below the per-user suggestion rate limit. |
| `EVAL_OUTPUT` | `evaluation/results.json` | Results file path. |
| `EVAL_LIMIT` | all cases | Number of cases for a smoke test; three consecutive unexpected sources stop the run early. |
| `EVAL_TIMEOUT_MS` | `240000` | Timeout for each evaluation request. |
| `EVAL_CAPTURE_RAW` | `false` | When `true`, includes the local provider's pre-sanitization suggestion in the evaluation response so raw model compliance can be compared with final safeguarded output. Do not enable this in a public deployment. |

The script prints a table and a summary containing overall passes, raw model
compliance, final allergen safety, allergen handling, unresolved conflicts,
provider fallbacks, and average latency. Set `EVAL_CAPTURE_RAW=true` when
running a local provider evaluation to distinguish model compliance from
application safeguards. Generated results
are ignored by Git through `evaluation/` in `.gitignore`; copy the summary into
the project report when recording an experiment.

The assistant endpoint accepts optional `history` and `stepNumber` fields in
addition to `recipeId` and `question`. History is limited to six user or
assistant messages, and `stepNumber` focuses the answer on a recipe step.

`scripts/evaluate-assistant.js` runs 15 authenticated assistant questions,
including follow-up history, step focus, safety, substitutions, allergen
handling, off-topic requests, and prompt-injection resistance. It saves answer
text, safety notes, follow-up questions, source, prompt version, latency, and
behavior checks. It uses the same `EVAL_*` variables as the suggestion
evaluation and writes `evaluation/assistant-results.json` by default.
It also writes `evaluation/assistant-review.csv` for manual 1–3 accuracy and
helpfulness scoring. Pressing Ctrl+C can skip cleanup; if that happens, restore
the account allergens and delete the temporary “Assistant Evaluation” recipe
manually.

Use `GET /recipes?hideAllergens=true` to hide recipes matching the account's
saved allergens. This uses a limited catalog; visible recipes are not
guaranteed to be allergen-free.

## Search relevance evaluation

General recipe search checks names, tags, and ingredients. Results are ranked
with exact and whole-word recipe-name matches above prefix and partial matches,
followed by tag and ingredient matches. Search terms are folded for accents,
support simple plural forms, and use a low-weight one-edit typo fallback.
Dedicated `tag` and `ingredient` filters remain available.

The offline search evaluation uses 25 fixture recipes and 20 graded queries:

```powershell
node scripts/evaluate-search.js
```

It compares the previous name-only/newest-first behavior with the ranked
search behavior using precision@3, mean reciprocal rank (MRR), and nDCG@5.
