const state = { token: localStorage.getItem("cooks-nook-token"), email: localStorage.getItem("cooks-nook-email"), allergens: [], recipes: [], selectedId: null, authMode: "login", editingId: null, assistantHistory: [] };
const $ = (selector) => document.querySelector(selector);

async function api(path, options = {}) {
  const headers = { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}) };
  const response = await fetch(path, { ...options, headers });
  const text = await response.text();
  const body = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(body?.error || "Something went wrong.");
  return body;
}

async function showApp() { $("#auth-view").classList.add("hidden"); $("#app-view").classList.remove("hidden"); $("#user-email").textContent = state.email; await loadAllergens(); loadRecipes(); }
function showAuth() { $("#app-view").classList.add("hidden"); $("#auth-view").classList.remove("hidden"); }
function setMessage(selector, message = "") { $(selector).textContent = message; }

async function loadAllergens() {
  try { state.allergens = (await api("/me/allergens")).allergens; $("#user-allergens").value = state.allergens.join(", "); renderSavedAllergens(); }
  catch (error) { setMessage("#recipe-message", error.message); }
}

function renderSavedAllergens() {
  const list = $("#saved-allergens");
  if (!list) return;
  list.textContent = state.allergens.length ? state.allergens.join(", ") : "No restrictions saved.";
}

async function saveAllergens() {
  try {
    const allergens = $("#user-allergens").value.split(",").map((item) => item.trim()).filter(Boolean);
    state.allergens = (await api("/me/allergens", { method: "PUT", body: JSON.stringify({ allergens }) })).allergens;
    $("#user-allergens").value = state.allergens.join(", ");
    renderSavedAllergens();
    setMessage("#restrictions-message", "Saved dietary restrictions.");
  } catch (error) { setMessage("#restrictions-message", error.message); }
}

async function clearAllergens() {
  $("#user-allergens").value = "";
  await saveAllergens();
}

function showRestrictions() {
  $("#empty-state").classList.add("hidden"); $("#recipe-form").classList.add("hidden"); $("#recipe-detail").classList.add("hidden"); $("#restrictions-view").classList.remove("hidden");
  $("#restrictions-message").textContent = ""; renderSavedAllergens();
}

async function loadRecipes() {
  const params = new URLSearchParams();
  const search = $("#recipe-search").value.trim();
  const tag = $("#tag-filter").value.trim();
  const ingredient = $("#ingredient-filter").value.trim();
  if ($("#hide-allergen-recipes").checked) params.set("hideAllergens", "true");
  if (search) params.set("search", search);
  if (tag) params.set("tag", tag);
  if (ingredient) params.set("ingredient", ingredient);
  try { state.recipes = (await api(`/recipes${params.toString() ? `?${params}` : ""}`)).recipes; renderRecipeList(); if (state.selectedId && state.recipes.some((recipe) => recipe.id === state.selectedId)) await selectRecipe(state.selectedId); else if (state.recipes[0]) await selectRecipe(state.recipes[0].id); else showEmpty(); }
  catch (error) { logout(error.message); }
}

function renderRecipeList() {
  const recipes = state.recipes;
  $("#recipe-list").innerHTML = recipes.length ? recipes.map((recipe) => `<button class="recipe-card ${recipe.id === state.selectedId ? "selected" : ""}" data-recipe-id="${recipe.id}"><strong>${escapeHtml(recipe.name)}</strong><small>${recipe.servings ? `${recipe.servings} servings` : "Recipe"}</small></button>`).join("") : `<p class="muted">No recipes found.</p>`;
  document.querySelectorAll("[data-recipe-id]").forEach((button) => button.addEventListener("click", () => selectRecipe(button.dataset.recipeId)));
}

async function selectRecipe(id) {
  const data = await api(`/recipes/${id}`); state.selectedId = id; state.assistantHistory = []; renderRecipeList(); $("#empty-state").classList.add("hidden"); $("#recipe-form").classList.add("hidden"); $("#restrictions-view").classList.add("hidden"); $("#recipe-detail").classList.remove("hidden");
  const recipe = data.recipe; const tags = recipe.tags.map(({ tag }) => `<span class="tag">${escapeHtml(tag.name)}</span>`).join("");
  let substitutionResult = { substitutions: [], flags: [], warning: null };
  try { substitutionResult = await api(`/recipes/${id}/substitutions`); } catch { /* the recipe itself can still be viewed */ }
  const substitutions = substitutionResult.substitutions || [];
  const substitutionLines = substitutions.length ? `<h3>Saved substitutions</h3><ul class="ingredient-list">${substitutions.map((item) => `<li>${escapeHtml(item.ingredient)} → ${escapeHtml(item.substitute)} <small class="muted">(${escapeHtml(item.allergen)}) · ${escapeHtml(item.source || "database catalog")}</small></li>`).join("")}</ul>` : `<p class="muted substitution-warning">${escapeHtml(substitutionResult.warning || (state.allergens.length ? "No known substitutions found." : "Save dietary restrictions to see recipe-specific substitution checks."))}</p>`;
  const noCatalogWarning = substitutionResult.noCatalogData?.length ? `<p class="muted substitution-warning">No substitution data is available for ${escapeHtml(substitutionResult.noCatalogData.join(", "))}; check those ingredients manually.</p>` : "";
  const substitutionCaveat = `<p class="muted substitution-warning">Checked against a limited catalog; absence of a flag is not a safety guarantee.</p>`;
  const flags = substitutionResult.flags?.length ? `<p class="warning-text">Potential allergen matches: ${substitutionResult.flags.map((item) => `${escapeHtml(item.ingredient)} (${escapeHtml(item.allergen)})`).join(", ")}. Verify labels and cross-contact warnings.</p>` : "";
  const stepMarkup = recipe.steps.map((step, index) => `<li><span>${escapeHtml(step.instruction)}</span> <button type="button" class="step-question" aria-label="Ask about step ${index + 1}" data-step-number="${index + 1}">Ask about this step</button></li>`).join("");
  $("#recipe-detail").innerHTML = `<div class="detail-heading"><div><p class="eyebrow">Saved recipe</p><h1>${escapeHtml(recipe.name)}</h1><div class="detail-meta">${recipe.servings ? `${recipe.servings} servings` : ""}${recipe.prepMinutes !== null ? ` · ${recipe.prepMinutes} min prep` : ""}${recipe.cookMinutes !== null ? ` · ${recipe.cookMinutes} min cook` : ""}</div><div>${tags}</div></div><div class="detail-actions"><button class="button ghost" id="edit-recipe">Edit</button><button class="button ghost" id="delete-recipe">Delete</button></div></div><div class="detail-columns"><section><h3>Ingredients</h3><ul class="ingredient-list">${recipe.ingredients.map((item) => `<li>${item.quantity ?? ""} ${escapeHtml(item.unit || "")} ${escapeHtml(item.ingredient.name)}${item.notes ? `, ${escapeHtml(item.notes)}` : ""}</li>`).join("")}</ul>${substitutionLines}${noCatalogWarning}${flags}${substitutionCaveat}</section><section><h3>Steps</h3><ol class="step-list">${stepMarkup}</ol></section></div><section class="assistant"><h3>Cooking assistant</h3><p class="muted">Ask about a step, timing cue, technique, or ingredient substitution.</p><div id="assistant-transcript" class="assistant-transcript" aria-live="polite"></div><form id="assistant-form" class="assistant-form"><input id="assistant-question" required maxlength="500" placeholder="What does 'until golden' mean?" /><button class="button primary" type="submit">Ask</button></form><p id="assistant-message" class="form-message"></p><div id="assistant-followups" class="assistant-followups"></div></section>`;
  $("#edit-recipe").addEventListener("click", () => openEditor(recipe)); $("#delete-recipe").addEventListener("click", () => deleteRecipe(recipe.id)); $("#assistant-form").addEventListener("submit", (event) => askAssistant(event, recipe.id));
  document.querySelectorAll(".step-question").forEach((button) => button.addEventListener("click", () => { const question = `Can you explain step ${button.dataset.stepNumber}?`; $("#assistant-question").value = question; askAssistant(null, recipe.id, question, Number(button.dataset.stepNumber)).finally(() => button.focus()); }));
}

function appendAssistantTranscript(messages) {
  const transcript = $("#assistant-transcript");
  for (const message of messages) {
    const entry = document.createElement("div");
    entry.className = `assistant-message ${message.role}`;
    const label = document.createElement("strong");
    label.textContent = message.role === "user" ? "You" : "Assistant";
    const content = document.createElement("p");
    content.textContent = message.content;
    entry.append(label, content);
    transcript.append(entry);
  }
  transcript.classList.remove("hidden");
  transcript.scrollTop = transcript.scrollHeight;
}

async function askAssistant(event, recipeId, requestedQuestion, stepNumber) {
  event?.preventDefault();
  const question = (requestedQuestion ?? $("#assistant-question").value).trim();
  if (!question) return;
  const form = $("#assistant-form");
  form.querySelectorAll("input, button").forEach((control) => { control.disabled = true; });
  document.querySelectorAll(".step-question, .followup-chip").forEach((control) => { control.disabled = true; });
  setMessage("#assistant-message", "Thinking...");
  try {
    const response = await api("/recipes/assistant", { method: "POST", body: JSON.stringify({ recipeId, question, history: state.assistantHistory.slice(-6), ...(stepNumber ? { stepNumber } : {}) }) });
    const answer = response.answer;
    const newMessages = [{ role: "user", content: question }, { role: "assistant", content: answer.answer }];
    state.assistantHistory.push(...newMessages);
    appendAssistantTranscript(newMessages);
    const safety = answer.safetyNotes.length ? `<strong>Safety notes</strong><ul>${answer.safetyNotes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>` : "";
    const followups = answer.followUpQuestions.length ? `<strong>Follow-up ideas</strong>${answer.followUpQuestions.map((item) => `<button type="button" class="followup-chip">${escapeHtml(item)}</button>`).join("")}` : "";
    $("#assistant-followups").innerHTML = `${safety}${followups}<small class="muted">Source: ${escapeHtml(response.source)}</small>`;
    document.querySelectorAll(".followup-chip").forEach((chip) => chip.addEventListener("click", () => { $("#assistant-question").value = chip.textContent; $("#assistant-form").requestSubmit(); }));
    $("#assistant-question").value = "";
    setMessage("#assistant-message", "");
  } catch (error) { setMessage("#assistant-message", error.message); }
  finally { form.querySelectorAll("input, button").forEach((control) => { control.disabled = false; }); document.querySelectorAll(".step-question, .followup-chip").forEach((control) => { control.disabled = false; }); if (!stepNumber) $("#assistant-question").focus(); }
}

function showEmpty() { $("#empty-state").classList.remove("hidden"); $("#recipe-form").classList.add("hidden"); $("#recipe-detail").classList.add("hidden"); $("#restrictions-view").classList.add("hidden"); state.selectedId = null; renderRecipeList(); }
function openNewEditor() { state.editingId = null; $("#editor-eyebrow").textContent = "New recipe"; $("#recipe-form").reset(); $("#recipe-allergens").value = state.allergens.join(", "); renderIngredientFields([{}]); renderStepFields([{}]); openEditorView(); }
function openEditor(recipe) { state.editingId = recipe.id; $("#editor-eyebrow").textContent = "Edit recipe"; $("#recipe-name").value = recipe.name; $("#recipe-servings").value = recipe.servings ?? ""; $("#recipe-prep").value = recipe.prepMinutes ?? ""; $("#recipe-cook").value = recipe.cookMinutes ?? ""; $("#recipe-tags").value = recipe.tags.map(({ tag }) => tag.name).join(", "); $("#recipe-allergens").value = state.allergens.join(", "); renderIngredientFields(recipe.ingredients); renderStepFields(recipe.steps); openEditorView(); }
function openEditorView() { $("#empty-state").classList.add("hidden"); $("#recipe-detail").classList.add("hidden"); $("#restrictions-view").classList.add("hidden"); $("#recipe-form").classList.remove("hidden"); }
function toggleIngredientDetails(row) { const name = row.querySelector('[data-field="name"]'); const details = row.querySelector(".ingredient-details"); if (!name || !details) return; const hasName = Boolean(name.value.trim()); details.classList.toggle("hidden", !hasName); details.setAttribute("aria-hidden", String(!hasName)); }
function resizeNoteField(field) { field.style.height = "auto"; field.style.height = `${field.scrollHeight}px`; }
function renderIngredientFields(items) { $("#ingredient-fields").innerHTML = items.map((item) => { const name = item.ingredient?.name || item.name || ""; return `<div class="field-row ingredient-row"><div class="ingredient-name-field"><input data-field="name" value="${escapeAttr(name)}" placeholder="Ingredient" required /><button type="button" class="remove-button" data-remove="ingredient" aria-label="Remove ingredient">×</button></div><div class="ingredient-details${name.trim() ? "" : " hidden"}" aria-hidden="${name.trim() ? "false" : "true"}"><input data-field="quantity" value="${item.quantity ?? ""}" type="number" min="0" step="any" placeholder="Qty" /><input data-field="unit" value="${escapeAttr(item.unit || "")}" placeholder="Unit" /><textarea data-field="notes" rows="1" placeholder="Notes">${escapeHtml(item.notes || "")}</textarea></div></div>`; }).join(""); document.querySelectorAll('#ingredient-fields textarea[data-field="notes"]').forEach(resizeNoteField); }
function resizeInstructionField(field) { field.style.height = "auto"; field.style.height = `${field.scrollHeight}px`; }
function resizeInstructionFields() { document.querySelectorAll('.field-row.step textarea[data-field="instruction"]').forEach(resizeInstructionField); }
function renderStepFields(items) { $("#step-fields").innerHTML = items.map((item, index) => `<div class="field-row step"><span class="step-number">${index + 1}</span><textarea data-field="instruction" rows="1" placeholder="Describe this step" required>${escapeHtml(item.instruction || "")}</textarea><button type="button" class="remove-button" data-remove="step" aria-label="Remove step">×</button></div>`).join(""); resizeInstructionFields(); }
function estimateInstructionTimes(steps) {
  const durationPattern = /\b(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)?\s*(minutes?|mins?|hours?|hrs?)\b/gi;
  let prepMinutes = 0;
  let cookMinutes = 0;
  let foundPrep = false;
  let foundCook = false;
  for (const step of steps || []) {
    const instruction = String(step.instruction || "");
    const isCooking = /\b(bake|boil|simmer|cook|fry|saute|sauté|roast|grill|broil|heat|steam|poach)\b/i.test(instruction);
    const isPreparation = /\b(chop|dice|slice|mix|whisk|combine|prepare|marinate|rest|proof|chill|stand)\b/i.test(instruction);
    for (const match of instruction.matchAll(durationPattern)) {
      const first = Number(match[1]);
      const second = match[2] ? Number(match[2]) : first;
      const amount = Math.max(first, second) * (/hours?|hrs?/i.test(match[3]) ? 60 : 1);
      if (isCooking) { cookMinutes += amount; foundCook = true; }
      else if (isPreparation) { prepMinutes += amount; foundPrep = true; }
    }
  }
  return { prepMinutes: foundPrep ? Math.round(prepMinutes) : null, cookMinutes: foundCook ? Math.round(cookMinutes) : null };
}
function collectRecipe() { const ingredients = [...document.querySelectorAll(".ingredient-row")].map((row) => ({ name: row.querySelector('[data-field="name"]').value, quantity: row.querySelector('[data-field="quantity"]').value ? Number(row.querySelector('[data-field="quantity"]').value) : undefined, unit: row.querySelector('[data-field="unit"]').value || undefined, notes: row.querySelector('[data-field="notes"]').value || undefined })).filter((item) => item.name.trim()); const steps = [...document.querySelectorAll(".field-row.step")].map((row) => ({ instruction: row.querySelector('[data-field="instruction"]').value })).filter((step) => step.instruction.trim()); const body = { name: $("#recipe-name").value, ingredients, steps, tags: $("#recipe-tags").value.split(",").map((tag) => tag.trim()).filter(Boolean) }; for (const [key, id] of [["servings", "recipe-servings"], ["prepMinutes", "recipe-prep"], ["cookMinutes", "recipe-cook"]]) if ($("#" + id).value) body[key] = Number($("#" + id).value); return body; }

async function saveRecipe(event) { event.preventDefault(); try { const body = collectRecipe(); const result = await api(state.editingId ? `/recipes/${state.editingId}` : "/recipes", { method: state.editingId ? "PUT" : "POST", body: JSON.stringify(body) }); state.selectedId = result.recipe.id; await loadRecipes(); } catch (error) { setMessage("#recipe-message", error.message); } }
async function deleteRecipe(id) { if (!confirm("Delete this recipe?")) return; try { await api(`/recipes/${id}`, { method: "DELETE" }); state.selectedId = null; await loadRecipes(); } catch (error) { alert(error.message); } }
async function generateSuggestion() {
  const recipeName = $("#recipe-name").value.trim();
  if (recipeName.length < 2) { setMessage("#recipe-message", "Enter a recipe name before generating a draft."); return; }
  const button = $("#suggest-button");
  const allergens = $("#recipe-allergens").value.split(",").map((item) => item.trim()).filter(Boolean);
  button.disabled = true;
  button.textContent = "Generating...";
  setMessage("#recipe-message", "");
  try {
    const response = await api("/recipes/suggest", {
      method: "POST",
      body: JSON.stringify({
        recipeName,
        servings: $("#recipe-servings").value ? Number($("#recipe-servings").value) : undefined,
        allergens: allergens.length ? allergens : state.allergens,
        availableIngredients: $("#recipe-available").value.split(",").map((item) => item.trim()).filter(Boolean),
      }),
    });
    const suggestion = response.suggestion;
    $("#recipe-name").value = suggestion.recipeName;
    if (suggestion.servings !== null && suggestion.servings !== undefined) $("#recipe-servings").value = suggestion.servings;
    if (suggestion.prepMinutes !== null && suggestion.prepMinutes !== undefined) $("#recipe-prep").value = suggestion.prepMinutes;
    if (suggestion.cookMinutes !== null && suggestion.cookMinutes !== undefined) $("#recipe-cook").value = suggestion.cookMinutes;
    $("#recipe-allergens").value = allergens.join(", ");
    renderIngredientFields(suggestion.ingredients);
    renderStepFields(suggestion.steps);
    const instructionTimes = estimateInstructionTimes(suggestion.steps);
    if (instructionTimes.prepMinutes !== null) $("#recipe-prep").value = instructionTimes.prepMinutes;
    if (instructionTimes.cookMinutes !== null) $("#recipe-cook").value = instructionTimes.cookMinutes;
    $("#recipe-tags").value = suggestion.tags.join(", ");
    const assumptions = suggestion.assumptions.length ? ` Assumptions: ${suggestion.assumptions.join(" ")}` : "";
    const substitutions = suggestion.substitutions?.length ? ` Substitutions: ${suggestion.substitutions.map((item) => `${item.ingredient} → ${item.substitute} [${item.source || response.source}]`).join("; ")}.` : (state.allergens.length ? " No known substitutions found." : "");
    const caveat = allergens.length || state.allergens.length || suggestion.substitutions?.length ? " Checked against a limited catalog; absence of a flag is not a safety guarantee." : "";
    const fallbackMessage = response.fallbackReason === "provider_error" ? " The AI provider did not respond, so this is a basic offline draft." : "";
    setMessage("#recipe-message", `Draft generated (${response.source}). Review it before saving.${fallbackMessage}${substitutions}${assumptions}${caveat}`);
    if (response.source === "themealdb" && /^https?:\/\//i.test(suggestion.sourceUrl || "")) {
      const link = document.createElement("a");
      link.textContent = "View source";
      link.href = suggestion.sourceUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      $("#recipe-message").append(" Imported from TheMealDB: ", link, ".");
    }
  } catch (error) { setMessage("#recipe-message", error.message); }
  finally { button.disabled = false; button.textContent = "Generate draft"; }
}
function logout(message = "") { localStorage.removeItem("cooks-nook-token"); localStorage.removeItem("cooks-nook-email"); state.token = null; state.email = null; state.recipes = []; state.selectedId = null; setMessage("#auth-message", message); $("#auth-form").reset(); showAuth(); }
function escapeHtml(value) { return String(value).replace(/[&<>'"]/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", "'":"&#39;", '"':"&quot;" })[char]); }
function escapeAttr(value) { return escapeHtml(value); }

document.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => { state.authMode = button.dataset.mode; document.querySelectorAll("[data-mode]").forEach((item) => item.classList.toggle("active", item === button)); $("#auth-submit").textContent = state.authMode === "login" ? "Log in" : "Create account"; $("#auth-password").setAttribute("autocomplete", state.authMode === "login" ? "current-password" : "new-password"); setMessage("#auth-message"); }));
$("#auth-form").addEventListener("submit", async (event) => { event.preventDefault(); setMessage("#auth-message", ""); try { const response = await api(`/auth/${state.authMode === "login" ? "login" : "register"}`, { method: "POST", body: JSON.stringify({ email: $("#auth-email").value, password: $("#auth-password").value }) }); state.token = response.token; state.email = response.user.email; localStorage.setItem("cooks-nook-token", state.token); localStorage.setItem("cooks-nook-email", state.email); showApp(); } catch (error) { setMessage("#auth-message", error.message); } });
$("#logout-button").addEventListener("click", () => logout()); $("#save-allergens").addEventListener("click", saveAllergens); $("#clear-allergens").addEventListener("click", clearAllergens); $("#restrictions-button").addEventListener("click", showRestrictions); $("#sidebar-toggle").addEventListener("click", () => { const workspace = $(".workspace"); const closed = workspace.classList.toggle("sidebar-closed"); const button = $("#sidebar-toggle"); button.setAttribute("aria-expanded", String(!closed)); button.setAttribute("aria-label", closed ? "Open recipe sidebar" : "Close recipe sidebar"); button.textContent = closed ? "☰" : "×"; }); $("#new-recipe-button").addEventListener("click", openNewEditor); $("#empty-new-button").addEventListener("click", openNewEditor); $("#cancel-button").addEventListener("click", () => state.selectedId ? selectRecipe(state.selectedId) : showEmpty()); $("#suggest-button").addEventListener("click", generateSuggestion); $("#recipe-form").addEventListener("submit", saveRecipe); ["#recipe-search", "#tag-filter", "#ingredient-filter"].forEach((selector) => $(selector).addEventListener("input", loadRecipes)); $("#hide-allergen-recipes").addEventListener("change", loadRecipes);
$("#add-ingredient").addEventListener("click", () => { const rows = [...document.querySelectorAll(".ingredient-row")].map((row) => ({ name: row.querySelector('[data-field="name"]').value, quantity: row.querySelector('[data-field="quantity"]').value, unit: row.querySelector('[data-field="unit"]').value, notes: row.querySelector('[data-field="notes"]').value })); rows.push({}); renderIngredientFields(rows); });
$("#add-step").addEventListener("click", () => { const rows = [...document.querySelectorAll(".field-row.step")].map((row) => ({ instruction: row.querySelector('[data-field="instruction"]').value })); rows.push({}); renderStepFields(rows); });
document.addEventListener("click", (event) => { const button = event.target.closest("[data-remove]"); if (!button) return; const row = button.closest(".field-row"); row.remove(); document.querySelectorAll(".field-row.step .step-number").forEach((item, index) => { item.textContent = index + 1; }); });
document.addEventListener("input", (event) => { if (event.target.matches('.field-row.step textarea[data-field="instruction"]')) resizeInstructionField(event.target); if (event.target.matches('.ingredient-row [data-field="name"]')) toggleIngredientDetails(event.target.closest(".ingredient-row")); if (event.target.matches('.ingredient-row textarea[data-field="notes"]')) resizeNoteField(event.target); });
if (state.token) showApp();
