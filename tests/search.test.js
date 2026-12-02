import assert from "node:assert/strict";
import { test } from "node:test";
import { rankRecipes, scoreRecipe } from "../src/lib/search.js";

const recipe = (name, extra = {}) => ({ name, ...extra });

test("search scoring prefers exact and whole-word name matches", () => {
  assert.ok(scoreRecipe(recipe("Egg"), "egg") > scoreRecipe(recipe("Eggplant Parmesan"), "egg"));
  assert.ok(scoreRecipe(recipe("Scrambled Eggs"), "egg") > scoreRecipe(recipe("Eggplant Parmesan"), "egg"));
  assert.ok(scoreRecipe(recipe("Eggplant Parmesan"), "egg") > scoreRecipe(recipe("Sublime Pie"), "egg"));
  assert.ok(scoreRecipe(recipe("Lime Cake"), "lime") > scoreRecipe(recipe("Sublime Pie"), "lime"));
});

test("recipe names rank above tags and ingredients", () => {
  const ranked = rankRecipes([
    recipe("Dinner", { tags: [{ name: "pasta" }] }),
    recipe("Dinner", { ingredients: [{ name: "pasta" }] }),
    recipe("Pasta", { tags: [{ name: "dinner" }] }),
  ], "pasta");

  assert.equal(ranked[0].name, "Pasta");
  assert.equal(scoreRecipe(ranked[1], "pasta") > scoreRecipe(ranked[2], "pasta"), true);
});

test("search handles token order, plurals, accents, and a one-letter typo", () => {
  const ranked = rankRecipes([
    recipe("Jalapeño Tacos", { ingredients: [{ name: "chicken" }] }),
    recipe("Chicken Lime Bowl"),
  ], "lime chicken");
  assert.equal(ranked[0].name, "Chicken Lime Bowl");
  assert.ok(scoreRecipe(recipe("Taco Salad"), "tacos") > 0);
  assert.ok(scoreRecipe(recipe("Jalapeño Tacos"), "jalapeno") > 0);
  assert.ok(scoreRecipe(recipe("Chicken Dinner"), "chiken") > 0);
});

test("an empty query has no score and ties preserve input order", () => {
  const first = recipe("First");
  const second = recipe("Second");
  assert.equal(scoreRecipe(first, ""), 0);
  assert.deepEqual(rankRecipes([first, second], ""), [first, second]);
});
