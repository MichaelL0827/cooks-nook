# Final AI Evaluation Summary

Evaluation date: 2026-12-02  
Model: Ollama `llama3.2:3b`  
Prompt version: `1c856561`  
TheMealDB: disabled  
Evaluation label: `llama3.2-3b-final`

## Recipe suggestion evaluation

The 20-case suggestion evaluation completed with all requests served by Ollama.
There were no provider fallbacks, and the average request latency was 10,768
milliseconds. The application-level behavior checks passed for 17 of 20 cases.

The three failed cases were `beef chili`, `lasagna`, and `banana bread`. Each
failure involved an allergen reference remaining in generated step text even
though the ingredient-level checks passed. This confirms that ingredient
replacement and step-text replacement should continue to be evaluated
separately. The result is a useful safety finding rather than a provider
availability failure.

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
artifacts; this summary records the baseline numbers and findings for the
project report.

## Limitations and next actions

The suggestion evaluation demonstrates reliable local provider availability,
but the model still needs review when allergens appear in instructions rather
than ingredient names. Before final submission, manually score the assistant
CSV, rerun the evaluation if the prompts or safety logic change, and report
provider reliability separately from application safeguards.
