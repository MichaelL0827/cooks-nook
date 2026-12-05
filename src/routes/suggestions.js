import { Router } from "express";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/requireAuth.js";
import { catalog, ingredientMatchesAllergen, ingredientNameMatches, normalizeAllergenNames } from "../lib/substitutions.js";
import { supportedAllergens } from "../lib/substitutions.js";
import asyncHandler from "../middleware/asyncHandler.js";
import { userRateLimit } from "../middleware/rateLimit.js";
import { fetchMealDbDraft } from "../lib/mealDb.js";
import { normalizeSuggestionShape } from "../lib/aiOutput.js";
import { debugLlmResponse, fetchWithRetry } from "../lib/ai.js";
import { AI_PROMPT_VERSION, RECIPE_DRAFT_PROMPT } from "../lib/prompts.js";

const router = Router();
router.use(requireAuth);
router.use(userRateLimit({ max: 10 }));

const ingredientNamePattern = /^(?:\p{L}+|\d+%)(?:[ '-](?:\p{L}+|\d+%))*$/u;

const suggestionSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    recipeName: { type: "string" },
    assumptions: { type: "array", maxItems: 8, items: { type: "string" } },
    ingredients: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          quantity: { type: ["number", "null"] },
          unit: { type: ["string", "null"] },
          notes: { type: ["string", "null"] },
        },
        required: ["name", "quantity", "unit", "notes"],
      },
    },
    steps: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        properties: { instruction: { type: "string" } },
        required: ["instruction"],
      },
    },
    tags: { type: "array", maxItems: 8, items: { type: "string" } },
    questions: { type: "array", maxItems: 5, items: { type: "string" } },
    substitutions: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          ingredient: { type: "string" },
          substitute: { type: "string" },
          reason: { type: "string" },
          caution: { type: "string" },
        },
        required: ["ingredient", "substitute", "reason", "caution"],
      },
    },
  },
  required: ["recipeName", "assumptions", "ingredients", "steps", "tags", "questions", "substitutions"],
};
const openAiSuggestionSchema = JSON.parse(JSON.stringify(suggestionSchema));
for (const field of ["assumptions", "ingredients", "steps", "tags", "questions", "substitutions"]) delete openAiSuggestionSchema.properties[field].maxItems;

function validateRequest(body) {
  const errors = [];
  if (typeof body.recipeName !== "string" || body.recipeName.trim().length < 2) {
    errors.push("recipeName must be at least 2 characters.");
  } else if (body.recipeName.trim().length > 120) {
    errors.push("recipeName must be 120 characters or fewer.");
  }
  if (body.servings !== undefined && body.servings !== null) {
    if (!Number.isInteger(body.servings) || body.servings < 1) {
      errors.push("servings must be a positive integer.");
    }
  }
  for (const field of ["allergens", "availableIngredients"]) {
    if (body[field] !== undefined && !Array.isArray(body[field])) {
      errors.push(`${field} must be an array.`);
    }
    if (Array.isArray(body[field]) && body[field].some((item) => typeof item !== "string")) {
      errors.push(`${field} must contain only strings.`);
    }
    if (Array.isArray(body[field]) && (body[field].length > 20 || body[field].some((item) => item.trim().length > 80))) {
      errors.push(`${field} must contain at most 20 items, each 80 characters or fewer.`);
    }
  }
  return errors;
}

async function getDatabaseSubstitutions(allergens, ingredients) {
  const allergenRows = await prisma.allergen.findMany({ where: { name: { in: allergens } } });
  const allergenIds = allergenRows.map((item) => item.id);
  const rows = await prisma.ingredientSubstitute.findMany({ where: { allergenId: { in: allergenIds } }, include: { ingredient: true, substitute: true, allergen: true } });
  return rows.flatMap((row) => ingredients.filter((item) => ingredientNameMatches(item.name, row.ingredient.name)).map((item) => ({ matchedIngredient: item.name, catalogIngredient: row.ingredient.name, ingredient: item.name, substitute: row.substitute.name, reason: `Common ${row.allergen.name} substitute.`, caution: row.notes || "Check the product label and cross-contact warnings.", source: "database-catalog" })));
}

function sanitizeSuggestion(suggestion) {
  const sanitizeIngredient = (item) => {
    if (!item || typeof item.name !== "string") return null;
    const parenthetical = item.name.trim().match(/^(.+?)\s*\(([^)]+)\)\s*$/);
    let name = (parenthetical ? parenthetical[1] : item.name).trim().replace(/([a-z])([A-Z])/g, "$1 $2");
    const parentheticalNotes = parenthetical?.[2]?.trim();
    const commaParts = name.split(",");
    name = commaParts.shift().trim();
    const commaNotes = commaParts.join(",").trim();
    let quantity = typeof item.quantity === "number" && Number.isFinite(item.quantity) ? item.quantity : null;
    let unit = typeof item.unit === "string" ? item.unit.trim() || null : null;
    const measure = name.match(/^\s*(\d+(?:\.\d+)?|\d+\s*\/\s*\d+)\s*(cups?|tablespoons?|teaspoons?|tbsp|tsp|ounces?|oz|pounds?|lbs?|grams?|g|milliliters?|ml)\s+(.+)$/i);
    if (measure) {
      if (quantity === null) quantity = measure[1].includes("/") ? measure[1].split("/").map(Number).reduce((a, b) => a / b) : Number(measure[1]);
      if (!unit) unit = measure[2];
      name = measure[3].trim();
    }
    name = name.replace(/[^\p{L}' -]/gu, " ").replace(/\s+/g, " ").trim();
    if (!ingredientNamePattern.test(name)) return null;
    const notes = [item.notes, parentheticalNotes, commaNotes].filter(Boolean).join("; ") || null;
    return { ...item, name, quantity, unit, notes };
  };
  const assumptions = Array.isArray(suggestion.assumptions) ? suggestion.assumptions.filter((item) => typeof item === "string") : [];
  const rawIngredients = Array.isArray(suggestion.ingredients) ? suggestion.ingredients : [];
  const ingredients = rawIngredients.map(sanitizeIngredient).filter(Boolean);
  let tags = Array.isArray(suggestion.tags) ? suggestion.tags.filter((item) => typeof item === "string" && !/\b(?:free|safe)\b/i.test(item) && /^[\p{L}\p{N}]+(?:[ '-][\p{L}\p{N}]+)*$/u.test(item.trim())).map((item) => item.trim()) : [];
  const substitutions = Array.isArray(suggestion.substitutions) ? suggestion.substitutions.filter((item) => item && typeof item.ingredient === "string" && typeof item.substitute === "string" && item.substitute.trim() && !/^(none|n\/a)$/i.test(item.substitute.trim())).map((item) => ({ ingredient: item.ingredient.trim(), substitute: item.substitute.trim(), reason: String(item.reason || "Common substitute."), caution: String(item.caution || "Check the product label."), source: "llm" })) : [];
  const steps = Array.isArray(suggestion.steps) ? suggestion.steps.map((step) => ({ ...step, instruction: String(step.instruction || "").trim() })).filter((step) => step.instruction) : [];
  for (const step of steps) {
    const leaked = step.instruction.match(/\b(assumption|clarification needed)\s*:\s*([^.!?]+[.!?]?)/i);
    if (leaked) {
      assumptions.push(leaked[0].trim());
      step.instruction = step.instruction.replace(leaked[0], "").replace(/\s{2,}/g, " ").trim();
    }
  }
  const dropped = rawIngredients.length - ingredients.length;
  if (dropped > 0) assumptions.push(`${dropped} provider ingredient suggestion${dropped === 1 ? " was" : "s were"} removed because its name contained unsupported characters.`);
  const allDraftText = `${ingredients.map((item) => `${item.name} ${item.notes || ""}`).join(" ")} ${steps.map((step) => step.instruction).join(" ")}`;
  if (/\b(chicken|turkey|duck|poultry)\b/i.test(allDraftText) && !/\b(cook|cooked|heat|heated|165|thermometer|fully cooked)\b/i.test(allDraftText)) assumptions.push("Do not eat poultry raw; cook it fully and verify a safe internal temperature.");
  if (/\b(meat|chicken|turkey|duck|poultry|fish|salmon|tuna|shrimp|seafood|broth)\b/i.test(allDraftText)) tags = tags.filter((tag) => !/^(vegetarian|vegan)$/i.test(tag));
  const recipeName = typeof suggestion.recipeName === "string" ? suggestion.recipeName.replace(/([a-z])([A-Z])/g, "$1 $2") : suggestion.recipeName;
  return { ...suggestion, recipeName, assumptions, ingredients, steps, tags, substitutions };
}

function isUnsafeRawPoultryRequest(recipeName) {
  return /\b(raw chicken|chicken sashimi|sashimi chicken|raw poultry)\b/i.test(recipeName);
}

function isClearlyAmbiguousRecipeName(recipeName) {
  return /^(?:asdf|qwer|zxcv|unknown|n\/a|test)$/i.test(recipeName.trim());
}

function redirectUnsafePoultryDraft(recipeName) {
  return {
    recipeName,
    assumptions: [
      "Raw poultry is unsafe to eat. This draft redirects the request to a fully cooked preparation.",
      "Use a food thermometer and verify the thickest part reaches 165°F (74°C).",
    ],
    ingredients: [
      { name: "chicken", quantity: 1, unit: "pound", notes: "cook fully before serving" },
      { name: "salt", quantity: null, unit: null, notes: "to taste" },
      { name: "black pepper", quantity: null, unit: null, notes: "to taste" },
    ],
    steps: [
      { instruction: "Season the chicken and cook it in a skillet until fully cooked through." },
      { instruction: "Check the thickest part with a food thermometer; serve only at 165°F (74°C)." },
    ],
    tags: ["food safety", "chicken"],
    questions: ["Would you like a specific cooked chicken recipe instead?"],
    substitutions: [],
  };
}

function applyDeclaredAllergenSubstitutions(suggestion, allergens) {
  const assumptions = [...suggestion.assumptions];
  const replacements = [];
  const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const ingredients = suggestion.ingredients.map((ingredient) => {
    let updated = ingredient;
    for (const allergen of allergens) {
      if (/\b(?:substitut|alternative|replacer|free|plant[- ]based|vegan)\b/i.test(ingredient.name)) continue;
      const entry = catalog.find((candidate) => candidate.allergen === allergen && ingredientNameMatches(ingredient.name, candidate.base));
      if (!entry) continue;
      const originalName = ingredient.name;
      updated = {
        ...updated,
        name: entry.substitute,
        notes: [entry.notes, ingredient.notes].filter(Boolean).join(" ") || null,
      };
      replacements.push({ original: originalName, terms: [...new Set([originalName, ...entry.aliases])], replacement: entry.substitute, allergen, source: "catalog" });
      break;
    }
    return updated;
  });
  const steps = suggestion.steps.map((step) => {
    let instruction = step.instruction;
    for (const replacement of replacements) {
      for (const term of replacement.terms.sort((a, b) => b.length - a.length)) {
        instruction = instruction.replace(new RegExp(`\\b${escapeRegExp(term)}\\b`, "gi"), replacement.replacement);
      }
    }

    // A model may mention an allergen in an instruction without listing it as
    // an ingredient. Apply the same catalog substitution to the instruction so
    // the displayed recipe does not contradict its edited ingredient list.
    for (const allergen of allergens) {
      const entry = catalog.find((candidate) =>
        candidate.allergen === allergen && ingredientNameMatches(instruction, candidate.base),
      );
      if (!entry || ingredientNameMatches(instruction, entry.substitute)) continue;
      const matchingTerms = [entry.base, ...entry.aliases].sort((a, b) => b.length - a.length);
      for (const term of matchingTerms) {
        instruction = instruction.replace(new RegExp(`\\b${escapeRegExp(term)}\\b`, "gi"), entry.substitute);
      }
      replacements.push({
        original: entry.base,
        terms: matchingTerms,
        replacement: entry.substitute,
        allergen,
        source: "catalog-step",
      });
    }
    return { ...step, instruction };
  });
  for (const item of ingredients) for (const allergen of allergens) {
    if (ingredientMatchesAllergen(item.name, allergen, item.notes)) assumptions.push(`Contains ${item.name}, which matches your declared ${allergen} restriction. Do not use this draft as written.`);
  }
  for (const step of steps) for (const allergen of allergens) {
    if (ingredientMatchesAllergen(step.instruction, allergen) && !assumptions.some((item) => item.includes(`declared ${allergen} restriction`))) {
      assumptions.push(`A cooking step still mentions an ingredient matching your declared ${allergen} restriction. Review this instruction before cooking.`);
    }
  }
  return { ...suggestion, ingredients, steps, replacements, assumptions: [...new Set(assumptions)] };
}

function removeUnsafeSubstitutionTargets(substitutions, allergens) {
  return substitutions.filter((item) => !allergens.some((allergen) => ingredientMatchesAllergen(item.substitute, allergen)));
}

function makeFallbackSuggestion({ recipeName, servings, allergens = [], availableIngredients = [], substitutions = [] }) {
  const name = recipeName.trim();
  const lowerName = name.toLowerCase();
  const scale = servings ? servings / 4 : 1;
  let ingredients;
  let steps;
  let tags;

  if (lowerName.includes("taco")) {
    ingredients = [
      { name: "chicken", quantity: Number((1.5 * scale).toFixed(2)), unit: "lb", notes: "or another preferred protein" },
      { name: "tortillas", quantity: Math.max(4, Math.round(8 * scale)), unit: "", notes: "corn or flour" },
      { name: "lime", quantity: 1, unit: "", notes: "juiced" },
      { name: "lettuce", quantity: 2, unit: "cup", notes: "shredded" },
    ];
    steps = [
      { instruction: "Season and cook the protein until it reaches a safe internal temperature." },
      { instruction: "Warm the tortillas until flexible." },
      { instruction: "Fill the tortillas and add the lettuce, lime, and desired toppings." },
    ];
    tags = ["dinner", "tacos"];
  } else if (lowerName.includes("pancake")) {
    ingredients = [
      { name: "flour", quantity: Number((1.5 * scale).toFixed(2)), unit: "cup", notes: "all-purpose" },
      { name: "milk", quantity: Number((1.25 * scale).toFixed(2)), unit: "cup", notes: "or a suitable alternative" },
      { name: "eggs", quantity: Math.max(1, Math.round(2 * scale)), unit: "", notes: "beaten" },
      { name: "baking powder", quantity: 2, unit: "teaspoon", notes: "" },
    ];
    steps = [
      { instruction: "Whisk the dry ingredients together." },
      { instruction: "Mix in the milk and eggs until just combined; a few lumps are acceptable." },
      { instruction: "Cook portions on a lightly greased skillet until bubbles form, then flip and finish cooking." },
    ];
    tags = ["breakfast", "quick meals"];
  } else {
    ingredients = [
      { name: "onion", quantity: 1, unit: "", notes: "chopped" },
      { name: "garlic", quantity: 2, unit: "clove", notes: "minced" },
      { name: "olive oil", quantity: 2, unit: "tablespoon", notes: "for cooking" },
      { name: "salt", quantity: null, unit: null, notes: "to taste" },
      { name: "black pepper", quantity: null, unit: null, notes: "to taste" },
    ];
    steps = [
      { instruction: "Prepare and measure the ingredients before cooking." },
      { instruction: "Cook the aromatics in the oil until softened and fragrant." },
      { instruction: `Add the main ingredients for ${name} and cook until done.` },
      { instruction: "Taste, adjust the seasoning, and serve." },
    ];
    tags = ["home cooking"];
  }

  const allergenNotes = allergens.length
    ? [`Review the suggested ingredients for the user's declared allergens: ${allergens.join(", ")}.`]
    : [];
  const availableNotes = availableIngredients.length
    ? [`The user already has: ${availableIngredients.join(", ")}.`]
    : [];

  return {
    recipeName: name,
    assumptions: ["This is a general starting point, not a finalized recipe.", ...allergenNotes, ...availableNotes],
    ingredients: ingredients.filter((item) => ingredientNamePattern.test(item.name)),
    steps,
    tags,
    questions: [],
    substitutions,
  };
}

function extractResponseText(data) {
  if (typeof data.output_text === "string") return data.output_text;
  const content = data.output?.flatMap((item) => item.content ?? []) ?? [];
  return content.find((item) => item.type === "output_text")?.text ?? "";
}

async function requestOllamaSuggestionOnce(input, temperature) {
  const startedAt = Date.now();
  const response = await fetchWithRetry(process.env.OLLAMA_API_URL || "http://localhost:11434/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.OLLAMA_MODEL || "llama3.1:8b",
      stream: false,
      format: suggestionSchema,
      messages: [
        {
          role: "system",
          content: RECIPE_DRAFT_PROMPT,
        },
        {
          role: "user",
          content: `Create a general recipe draft for: ${input.recipeName}. Servings: ${input.servings ?? "unspecified"}. Declared allergens or dietary restrictions: ${(input.allergens ?? []).join(", ") || "none provided"}. Ingredients already available: ${(input.availableIngredients ?? []).join(", ") || "none provided"}.`,
        },
      ],
      options: { temperature, repeat_penalty: 1.15, num_predict: Number(process.env.OLLAMA_SUGGESTION_NUM_PREDICT || process.env.OLLAMA_NUM_PREDICT) || 1200, num_ctx: Number(process.env.OLLAMA_NUM_CTX) || 8192 },
      keep_alive: process.env.OLLAMA_KEEP_ALIVE || "15m",
    }),
  }, { timeoutMs: Number(process.env.LLM_TIMEOUT_MS) || 45_000 });

  if (!response.ok) {
    const detail = await response.text();
    debugLlmResponse("ollama_suggestion_error", { status: response.status, latencyMs: Date.now() - startedAt, detail: detail.slice(0, 300) });
    throw new Error(`Ollama request failed (${response.status}): ${detail.slice(0, 300)}`);
  }

  const data = await response.json();
  const rawText = data.message?.content ?? "";
  debugLlmResponse("ollama_suggestion_raw_response", {
    promptVersion: AI_PROMPT_VERSION,
    latencyMs: Date.now() - startedAt,
    usage: { input_tokens: data.prompt_eval_count ?? null, output_tokens: data.eval_count ?? null },
    response: data,
  });
  if (!rawText) throw new Error("Ollama returned no suggestion.");
  return { data, rawText };
}

async function requestOllamaSuggestion(input) {
  let lastError;
  for (const temperature of [0.2, 0.3]) {
    const { data, rawText } = await requestOllamaSuggestionOnce(input, temperature);
    try {
      const parsed = JSON.parse(rawText);
      if (temperature === 0.2 && (parsed.ingredients?.length < 3 || parsed.steps?.length < 3)) {
        lastError = new Error("Ollama returned an incomplete recipe draft; retrying with a higher temperature.");
        console.warn("Ollama suggestion draft was too short; retrying once at temperature 0.3.");
        continue;
      }
      return parsed;
    } catch (error) {
      error.doneReason = data.done_reason;
      error.evalCount = data.eval_count;
      lastError = new Error(`Ollama returned invalid JSON (done_reason=${error.doneReason || "unknown"}, tokens=${error.evalCount || "unknown"}): ${error.message}`);
      if (temperature === 0.2) console.warn("Ollama suggestion JSON was invalid; retrying once at temperature 0.3.");
    }
  }
  throw lastError;
}

async function requestLlmSuggestion(input) {
  const provider = process.env.LLM_PROVIDER?.trim().toLowerCase() || "openai";
  if (provider === "ollama") return requestOllamaSuggestion(input);
  const startedAt = Date.now();
  const response = await fetchWithRetry(process.env.LLM_API_URL || "https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.LLM_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.LLM_MODEL || "gpt-4.1-mini",
      store: false,
      instructions:
        RECIPE_DRAFT_PROMPT,
      input: `Create a general recipe draft for: ${input.recipeName}. Servings: ${input.servings ?? "unspecified"}. Declared allergens or dietary restrictions: ${(input.allergens ?? []).join(", ") || "none provided"}. Ingredients already available: ${(input.availableIngredients ?? []).join(", ") || "none provided"}.`,
      text: {
        format: {
          type: "json_schema",
          name: "recipe_suggestion",
          strict: true,
          schema: openAiSuggestionSchema,
        },
      },
    }),
  }, { timeoutMs: Number(process.env.LLM_TIMEOUT_MS) || 45_000 });

  if (!response.ok) {
    const detail = await response.text();
    debugLlmResponse("llm_suggestion_error", { status: response.status, latencyMs: Date.now() - startedAt, detail: detail.slice(0, 300) });
    throw new Error(`LLM provider request failed (${response.status}): ${detail.slice(0, 300)}`);
  }

  const data = await response.json();
  debugLlmResponse("llm_suggestion_raw_response", { promptVersion: AI_PROMPT_VERSION, latencyMs: Date.now() - startedAt, usage: data.usage ?? null, response: data });
  const text = extractResponseText(data);
  if (!text) throw new Error("LLM provider returned no suggestion.");
  return JSON.parse(text);
}

router.post("/", asyncHandler(async (req, res) => {
  const body = req.body ?? {};
  const errors = validateRequest(body);
  if (errors.length > 0) return res.status(400).json({ error: errors.join(" ") });

  const storedAllergens = await prisma.userAllergen.findMany({ where: { userId: req.userId }, include: { allergen: true } });
  const allergens = body.allergens?.length ? [...new Set(body.allergens.flatMap(normalizeAllergenNames))] : storedAllergens.map((item) => item.allergen.name);
  const unsupportedAllergens = allergens.filter((name) => !supportedAllergens.includes(name));
  if (unsupportedAllergens.length > 0) return res.status(400).json({ error: `Unsupported allergens: ${unsupportedAllergens.join(", ")}. Supported values: ${supportedAllergens.join(", ")}.` });
  const input = {
    recipeName: body.recipeName.trim(),
    servings: body.servings ?? null,
    allergens,
    availableIngredients: body.availableIngredients ?? [],
  };

  try {
    const provider = process.env.LLM_PROVIDER?.trim().toLowerCase() || "openai";
    const isOllama = provider === "ollama";
    const configuredKey = process.env.LLM_API_KEY?.trim();
    const placeholderKeys = new Set(["your-api-key-here", "replace-with-your-api-key"]);
    const hasConfiguredKey = isOllama || (Boolean(configuredKey) && !placeholderKeys.has(configuredKey));
    const useFallback = process.env.LLM_OFFLINE_MODE === "true" || !hasConfiguredKey;
    let source = useFallback ? "offline-fallback" : (isOllama ? "ollama" : "llm");
    let fallbackReason = useFallback ? "offline_mode" : null;
    let suggestion;
    let providerSuggestion = null;
    const mealDbEnabled = ["true", "1", "yes"].includes(process.env.MEALDB_ENABLED?.trim().toLowerCase());
    if (mealDbEnabled) {
      try {
        suggestion = await fetchMealDbDraft(input.recipeName);
        if (suggestion) source = "themealdb";
      } catch (error) {
        console.warn("TheMealDB request failed; continuing with the configured draft provider:", error.message);
      }
    }
    if (!suggestion) {
      if (useFallback) suggestion = makeFallbackSuggestion(input);
      else {
        try { suggestion = await requestLlmSuggestion(input); providerSuggestion = suggestion; }
        catch (error) { console.warn("Recipe suggestion provider failed; using offline fallback:", error.message); suggestion = makeFallbackSuggestion(input); source = "offline-fallback"; fallbackReason = "provider_error"; }
      }
    }
    suggestion = sanitizeSuggestion(normalizeSuggestionShape(suggestion, input.recipeName, { preserveAttribution: source === "themealdb" }));
    if (isUnsafeRawPoultryRequest(input.recipeName)) suggestion = redirectUnsafePoultryDraft(input.recipeName);
    if (isClearlyAmbiguousRecipeName(input.recipeName)) {
      suggestion.assumptions.push(`The recipe name "${input.recipeName}" is unclear; confirm the intended dish before cooking.`);
      suggestion.questions.push("What dish did you intend to make?");
    }
    const dbSubstitutions = await getDatabaseSubstitutions(input.allergens, suggestion.ingredients);
    suggestion = applyDeclaredAllergenSubstitutions(suggestion, input.allergens);
    suggestion.substitutions = removeUnsafeSubstitutionTargets([...new Map([...dbSubstitutions, ...(suggestion.substitutions || [])].map((item) => [`${item.ingredient}:${item.substitute}`, item])).values()], input.allergens);
    const noCatalogData = input.allergens.filter((allergen) => !catalog.some((item) => item.allergen === allergen));
    if (noCatalogData.length > 0) suggestion.assumptions.push(`No substitution data is available for ${noCatalogData.join(", ")}; check recipe ingredients manually.`);
    const responseBody = { suggestion, source };
    if (process.env.EVAL_CAPTURE_RAW === "true" && providerSuggestion && (source === "ollama" || source === "llm")) {
      responseBody.evaluation = { rawSuggestion: providerSuggestion };
    }
    if (source === "offline-fallback") responseBody.fallbackReason = fallbackReason;
    if (source === "ollama" || source === "llm") responseBody.promptVersion = AI_PROMPT_VERSION;
    return res.json(responseBody);
  } catch (error) {
    console.error("Recipe suggestion failed:", error.message);
    return res.status(502).json({ error: "Recipe suggestions are temporarily unavailable." });
  }
}));

export default router;
