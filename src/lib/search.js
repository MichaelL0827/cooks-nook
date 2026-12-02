function normalize(value) {
  return String(value || "").toLowerCase().trim();
}

export function searchTokens(query) {
  return [...new Set(normalize(query).split(/\s+/).filter(Boolean))];
}

function containsWordOrPhrase(value, token) {
  return normalize(value).includes(token);
}

function scoreField(value, token, exactScore, containsScore) {
  const normalized = normalize(value);
  if (!normalized) return 0;
  if (normalized === token) return exactScore;
  return normalized.includes(token) ? containsScore : 0;
}

export function scoreRecipe(recipe, query) {
  const normalizedQuery = normalize(query);
  const tokens = searchTokens(query);
  if (!tokens.length) return 0;

  const name = normalize(recipe.name);
  const tags = (recipe.tags || []).map((item) => item.tag?.name || item.name || "");
  const ingredients = (recipe.ingredients || []).map((item) => item.ingredient?.name || item.name || "");
  let score = 0;

  if (name === normalizedQuery) score += 1000;
  else if (name.startsWith(normalizedQuery)) score += 700;
  else if (name.includes(normalizedQuery)) score += 500;

  for (const token of tokens) {
    score += scoreField(name, token, 140, 90);
    score += tags.reduce((best, tag) => Math.max(best, scoreField(tag, token, 60, 35)), 0);
    score += ingredients.reduce((best, ingredient) => Math.max(best, scoreField(ingredient, token, 45, 25)), 0);
  }

  return score;
}

export function rankRecipes(recipes, query) {
  return recipes
    .map((recipe, index) => ({ recipe, index, score: scoreRecipe(recipe, query) }))
    .sort((a, b) => b.score - a.score || b.recipe.updatedAt - a.recipe.updatedAt || a.index - b.index)
    .map(({ recipe }) => recipe);
}

export function recipeMatchesSearch(recipe, query) {
  const tokens = searchTokens(query);
  if (!tokens.length) return true;
  const searchableText = [
    recipe.name,
    ...(recipe.tags || []).map((item) => item.tag?.name || item.name || ""),
    ...(recipe.ingredients || []).map((item) => item.ingredient?.name || item.name || ""),
  ].map(normalize).join(" ");
  return tokens.some((token) => containsWordOrPhrase(searchableText, token));
}
