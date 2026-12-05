# Final AI Evaluation Summary

Evaluation date: 2026-12-02  
Model: Ollama `llama3.2:3b`  
Prompt version: `1c856561`  
TheMealDB: disabled  
Evaluation label: `llama3.2-3b-raw-final`

## Recipe suggestion evaluation

The 20-case suggestion evaluation completed with all requests served by Ollama.
There were no provider fallbacks, and the average request latency was 6,120
milliseconds. The raw model was allergen-compliant in 10 of 20 cases. After
application safeguards, 17 of 20 drafts were allergen-safe and 18 of 20 were
handled either by a safe result or an explicit acknowledgment. The overall
behavior checks passed for 18 of 20 cases.

The two failed cases were `lasagna` and `fried rice`. Both retained an
allergen reference in generated step text after ingredient-level handling. This
confirms that ingredient replacement and step-text replacement must continue to
be measured separately. The result is a useful safety finding rather than a
provider availability failure.

## Cooking assistant evaluation

The 15-case assistant evaluation completed with all requests served by Ollama.
All 15 cases passed the schema, source, and behavior checks. There were no
provider fallbacks, and the average request latency was 1,998 milliseconds.

Four responses were handled by application safeguards: two used the
off-topic/prompt-injection guard, and two used the incomplete-answer guard.
Those responses still passed the evaluation, but they should be identified
separately from fully model-generated answers when reporting model quality.

## Manual review

The evaluation generated `evaluation/assistant-review.csv`. The answer text,
safety notes, source, fallback reason, and behavior status are included so each
response can receive manual accuracy and helpfulness scores from 1 to 3. The
generated results are intentionally not committed because they are run-specific
artifacts; this summary records the latest numbers and findings for the
project report.

## Limitations and next actions

The suggestion evaluation demonstrates reliable local provider availability,
but the model still needs review when allergens appear in instructions rather
than ingredient names. Before final submission, manually score the assistant
CSV, rerun the evaluation if the prompts or safety logic change, and report
provider reliability separately from application safeguards.
