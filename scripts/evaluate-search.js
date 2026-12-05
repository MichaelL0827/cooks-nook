import { readFile } from "node:fs/promises";
import { matchesSearch, rankRecipes } from "../src/lib/search.js";

const fixturePath = process.env.SEARCH_FIXTURE || "evaluation/search-fixtures.json";
const recipes = JSON.parse(await readFile(fixturePath, "utf8"));
const cases = [
  { query: "egg", relevant: ["Scrambled Eggs", "Eggplant Parmesan"] },
  { query: "lime", relevant: ["Lime Cake", "Chicken Lime Bowl", "Chicken Tacos"] },
  { query: "tacos", relevant: ["Chicken Tacos", "Taco Salad", "Roasted Vegetable Tacos"] },
  { query: "taco", relevant: ["Chicken Tacos", "Taco Salad", "Roasted Vegetable Tacos"] },
  { query: "chicken lime", relevant: ["Chicken Lime Bowl", "Chicken Tacos"] },
  { query: "lime chicken", relevant: ["Chicken Lime Bowl", "Chicken Tacos"] },
  { query: "chiken", relevant: ["Chicken Tacos", "Chicken Lime Bowl", "Chicken Noodle Soup"] },
  { query: "jalapeno", relevant: ["Jalapeño Chicken"] },
  { query: "pasta", relevant: ["Mushroom Pasta", "Penne Arrabbiata"] },
  { query: "dinner", relevant: ["Chicken Tacos", "Beef Chili", "Mushroom Pasta"] },
  { query: "breakfast", relevant: ["Scrambled Eggs", "Blueberry Muffins"] },
  { query: "vegetarian", relevant: ["Eggplant Parmesan", "Vegetable Chili", "Greek Salad"] },
  { query: "rice", relevant: ["Fried Rice", "Coconut Curry", "Salmon Rice Bowl"] },
  { query: "soup", relevant: ["Tomato Soup", "Chicken Noodle Soup"] },
  { query: "dessert", relevant: ["Lime Cake", "Chocolate Cake", "Apple Pie"] },
  { query: "seafood", relevant: ["Shrimp Scampi", "Salmon Rice Bowl"] },
  { query: "mushroom", relevant: ["Mushroom Pasta"] },
  { query: "chocolate", relevant: ["Chocolate Cake"] },
  { query: "quick", relevant: ["Scrambled Eggs", "Chicken Tacos", "Taco Salad"] },
  { query: "tomato chicken", relevant: ["Chicken Noodle Soup", "Chicken Tacos", "Tomato Soup"] },
];

function oldResults(query) {
  const needle = query.toLowerCase();
  return recipes
    .filter((recipe) => recipe.name.toLowerCase().includes(needle))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
}

function rankedResults(query) {
  return rankRecipes(recipes.filter((recipe) => matchesSearch(recipe, query)), query);
}

function metrics(results, relevantNames) {
  const relevant = new Set(relevantNames);
  const topThree = results.slice(0, 3);
  const precisionAt3 = topThree.filter((recipe) => relevant.has(recipe.name)).length / 3;
  const firstRelevant = results.findIndex((recipe) => relevant.has(recipe.name));
  const reciprocalRank = firstRelevant === -1 ? 0 : 1 / (firstRelevant + 1);
  const grade = (recipe) => {
    const position = relevantNames.indexOf(recipe.name);
    return position === -1 ? 0 : relevantNames.length - position;
  };
  const dcg = results.slice(0, 5).reduce((sum, recipe, index) => sum + ((2 ** grade(recipe) - 1) / Math.log2(index + 2)), 0);
  const ideal = relevantNames.slice(0, 5).reduce((sum, _, index) => sum + ((2 ** (relevantNames.length - index) - 1) / Math.log2(index + 2)), 0);
  return { precisionAt3, reciprocalRank, ndcgAt5: ideal ? dcg / ideal : 0 };
}

function average(rows, key) {
  return rows.reduce((sum, row) => sum + row[key], 0) / rows.length;
}

const rows = cases.map(({ query, relevant }) => {
  const old = metrics(oldResults(query), relevant);
  const ranked = metrics(rankedResults(query), relevant);
  return {
    query,
    oldPrecisionAt3: old.precisionAt3,
    rankedPrecisionAt3: ranked.precisionAt3,
    oldMrr: old.reciprocalRank,
    rankedMrr: ranked.reciprocalRank,
    oldNdcgAt5: old.ndcgAt5,
    rankedNdcgAt5: ranked.ndcgAt5,
    topResults: rankedResults(query).slice(0, 3).map((recipe) => recipe.name).join(" | "),
  };
});

console.table(rows);
console.log(`Old name-only averages: precision@3=${average(rows, "oldPrecisionAt3").toFixed(3)}, MRR=${average(rows, "oldMrr").toFixed(3)}, nDCG@5=${average(rows, "oldNdcgAt5").toFixed(3)}`);
console.log(`Ranked search averages: precision@3=${average(rows, "rankedPrecisionAt3").toFixed(3)}, MRR=${average(rows, "rankedMrr").toFixed(3)}, nDCG@5=${average(rows, "rankedNdcgAt5").toFixed(3)}`);
