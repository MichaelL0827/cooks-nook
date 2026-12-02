function fold(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function stemToken(token) {
  if (token.length <= 3) return token;
  if (token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.endsWith("es")) return token.slice(0, -2);
  if (token.endsWith("s")) return token.slice(0, -1);
  return token;
}

function words(value) {
  return fold(value).split(/[^a-z0-9]+/).filter(Boolean);
}

export function searchTokens(query) {
  return [...new Set(fold(query).split(/\s+/).filter(Boolean))];
}

function editDistance(left, right) {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const above = row[j];
      row[j] = left[i - 1] === right[j - 1]
        ? diagonal
        : Math.min(diagonal + 1, row[j] + 1, row[j - 1] + 1);
      diagonal = above;
    }
  }
  return row[right.length];
}

function wordMatchScore(word, token, wholeWordScore, wordStartScore, substringScore) {
  const normalizedWord = stemToken(word);
  const normalizedToken = stemToken(token);
  if (normalizedWord === normalizedToken) return wholeWordScore;
  if (word.startsWith(token) || normalizedWord.startsWith(normalizedToken)) return wordStartScore;
  if (word.includes(token)) return substringScore;
  if (token.length >= 5 && word.length >= 5 && editDistance(word, token) <= 1) return substringScore;
  return 0;
}

function fieldScore(value, token, wholeWordScore, wordStartScore, substringScore) {
  return words(value).reduce(
    (best, word) => Math.max(best, wordMatchScore(word, token, wholeWordScore, wordStartScore, substringScore)),
    0,
  );
}

function tagsFor(recipe) {
  return (recipe.tags || []).map((item) => typeof item === "string" ? item : item.tag?.name || item.name || "");
}

function ingredientsFor(recipe) {
  return (recipe.ingredients || []).map((item) => typeof item === "string" ? item : item.ingredient?.name || item.name || "");
}

export function scoreRecipe(recipe, query) {
  const normalizedQuery = fold(query);
  const tokens = searchTokens(query);
  if (!tokens.length) return 0;

  const name = fold(recipe.name);
  let score = 0;

  if (name === normalizedQuery) score += 1000;
  else if (name.startsWith(`${normalizedQuery} `)) score += 700;
  else if (name.includes(normalizedQuery)) score += 120;

  for (const token of tokens) {
    score += fieldScore(name, token, 180, 108, 36);
    score += tagsFor(recipe).reduce((best, tag) => Math.max(best, fieldScore(tag, token, 60, 36, 12)), 0);
    score += ingredientsFor(recipe).reduce((best, ingredient) => Math.max(best, fieldScore(ingredient, token, 45, 27, 9)), 0);
  }

  return score;
}

export function matchesSearch(recipe, query) {
  const tokens = searchTokens(query);
  if (!tokens.length) return true;
  const fields = [recipe.name, ...tagsFor(recipe), ...ingredientsFor(recipe)];
  return tokens.some((token) => fields.some((field) => fieldScore(field, token, 1, 1, 1) > 0));
}

export function rankRecipes(recipes, query) {
  return recipes
    .map((recipe, index) => ({ recipe, index, score: scoreRecipe(recipe, query) }))
    .sort((a, b) => b.score - a.score || new Date(b.recipe.updatedAt || 0) - new Date(a.recipe.updatedAt || 0) || a.index - b.index)
    .map(({ recipe }) => recipe);
}
