import { canEditConfiguration } from "./station-state.js";
import { MAX_PUMPS } from "./configuration.js";
import { searchRecipes, totalMass } from "./recipes.js";
import { illustrations, drinkIllustration } from "./illustrations.js";

export function setupAdmin({
  machine,
  configuration,
  saveConfiguration,
  reloadConfiguration,
  onChange,
  escapeHtml: safe,
  showToast,
  formatMass,
  logCalibration,
}) {
  const $ = (selector) => document.querySelector(selector);
  const newId = (prefix) =>
    `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  let pendingDelete,
    recipeDoses = [],
    saving = false,
    calibratingRequest = false,
    cancelQueued = false,
    cancelling = false,
    savingTolerance = false,
    displayedTolerance;
  function feedback(selector, message, error = false) {
    $(selector).textContent = message;
    $(selector).classList.toggle("error", error);
  }
  function ensureIdle() {
    if (!canEditConfiguration(machine)) {
      throw new Error(
        "Libérez le plateau, terminez l’étalonnage et attendez la fin des retours avant de modifier les réglages.",
      );
    }
  }
  async function commit(change, selector, message) {
    if (saving) {
      throw new Error("Un enregistrement est déjà en cours.");
    }
    ensureIdle();
    const previous = configuration.snapshot();
    saving = true;
    try {
      change();
      await saveConfiguration();
      feedback(selector, message);
      renderLists();
      onChange();
    } catch (error) {
      configuration.replace(previous);
      feedback(selector, error.message, true);
      throw error;
    } finally {
      saving = false;
    }
  }
  function ingredientOptions(selected = "", excluded = []) {
    const groups = new Map();
    const search = $("#ingredient-search").value.trim().toLocaleLowerCase("fr");
    for (const [id, liquid] of Object.entries(configuration.liquids).sort((a, b) =>
      a[1].name.localeCompare(b[1].name, "fr"),
    )) {
      if (
        excluded.includes(id) ||
        (search && !liquid.name.toLocaleLowerCase("fr").includes(search))
      ) {
        continue;
      }
      if (!groups.has(liquid.group)) {
        groups.set(liquid.group, []);
      }
      groups
        .get(liquid.group)
        .push(
          `<option value="${id}" ${selected === id ? "selected" : ""}>${safe(liquid.name)}</option>`,
        );
    }
    return [...groups]
      .map(([group, values]) => `<optgroup label="${safe(group)}">${values.join("")}</optgroup>`)
      .join("");
  }
  function renderPicker(selected = $("#ingredient-picker").value) {
    $("#ingredient-picker").innerHTML = ingredientOptions(
      selected,
      recipeDoses.map((item) => item.liquid),
    );
  }
  function categoryOptions(selected) {
    return configuration.categories
      .map(
        (item) =>
          `<option value="${item.id}" ${item.id === selected ? "selected" : ""}>${safe(item.name)}</option>`,
      )
      .join("");
  }
  function renderLists() {
    const entries = Object.entries(configuration.liquids);
    $("#ingredient-count").textContent = entries.length;
    $("#pump-count").textContent = configuration.pumps.length;
    $("#add-pump").disabled = configuration.pumps.length >= MAX_PUMPS;
    $("#pump-overview").innerHTML =
      configuration.pumps
        .map((pump) => {
          const entry = entries.find(([, liquid]) => liquid.pump === pump.number);
          return `<article class="pump-tile"><span class="pump-number">P${pump.number}</span><strong>${entry ? safe(entry[1].name) : "Non affectée"}</strong><small>${pump.flowMlMin} ml/min · PWM ${pump.pwm}</small><small>${pump.returnToBottle ? "Retour bouteille · 10 s" : "Retour bouteille désactivé"}</small><div class="pump-tile-actions"><button class="secondary-button" data-configure-pump="${pump.number}" aria-label="Configurer la pompe ${pump.number}">Configurer</button><button class="delete-button" data-delete-pump="${pump.number}" aria-label="Supprimer la pompe ${pump.number}">Supprimer</button></div></article>`;
        })
        .join("") || '<p class="subtle">Ajoutez une pompe pour raccorder un ingrédient.</p>';
    const query = $("#drink-search").value.trim().toLocaleLowerCase("fr");
    $("#admin-drink-list").innerHTML =
      entries
        .filter(([, liquid]) =>
          `${liquid.name} ${liquid.group}`.toLocaleLowerCase("fr").includes(query),
        )
        .sort((a, b) => a[1].name.localeCompare(b[1].name, "fr"))
        .map(
          ([id, liquid]) =>
            `<div class="admin-item"><div><strong>${safe(liquid.name)}</strong><small>${safe(liquid.group)} · ${liquid.pump ? `Pompe ${liquid.pump}` : "Sans pompe"} · ${liquid.inCupboard ? "Dans le placard" : "Absent du placard"}</small></div><div class="item-actions"><button class="secondary-button" data-edit-drink="${id}" aria-label="Modifier ${safe(liquid.name)}">Modifier</button><button class="delete-button" data-delete-drink="${id}" aria-label="Supprimer ${safe(liquid.name)}">Supprimer</button></div></div>`,
        )
        .join("") || '<p class="empty-queue">Aucun ingrédient trouvé.</p>';
    $("#admin-recipe-list").innerHTML = searchRecipes(
      configuration.recipes,
      $("#admin-recipe-search").value,
    )
      .map(
        (recipe) =>
          `<div class="admin-item"><div><strong>${safe(recipe.name)}</strong><small>${safe(configuration.categories.find((category) => category.id === recipe.family)?.name || "")} · ${totalMass(recipe)} g · ${recipe.ingredients.length} ingrédients</small></div><div class="item-actions"><button class="secondary-button" data-edit-recipe="${recipe.id}" aria-label="Modifier ${safe(recipe.name)}">Modifier</button><button class="delete-button" data-delete-recipe="${recipe.id}" aria-label="Supprimer ${safe(recipe.name)}">Supprimer</button></div></div>`,
      )
      .join("");
    $("#category-list").innerHTML = configuration.categories
      .map(
        (category) =>
          `<div class="admin-item"><div><strong>${safe(category.name)}</strong><small>${configuration.recipes.filter((recipe) => recipe.family === category.id).length} recettes</small></div><div class="item-actions"><button class="secondary-button" data-edit-category="${category.id}">Modifier</button><button class="delete-button" data-delete-category="${category.id}">Supprimer</button></div></div>`,
      )
      .join("");
    const selectedCategory = $("#edit-recipe-family").value;
    $("#edit-recipe-family").innerHTML = categoryOptions(selectedCategory);
    renderPicker();
    renderLive();
  }
  function renderLive() {
    const active = machine.calibrating;
    const diagnostic = machine.calibrationDiagnostic;
    const reachable = !machine.remote || machine.connected;
    const actionLocked = calibratingRequest || !reachable || machine.phase === "fault";
    const reference = active
      ? machine.calibrationReference || machine.calibrationSession?.referenceGrams || 200
      : Number($("#calibration-reference").value);
    $("#admin-mass").textContent = `${formatMass(machine.measuredMass)} g`;
    $("#admin-busy").hidden = canEditConfiguration(machine);
    $("#start-calibration").hidden = active;
    $("#start-calibration").disabled = calibratingRequest || !reachable;
    $("#calibration-reference").disabled = active;
    $("#reference-label").textContent = reference;
    $("#cancel-calibration").hidden = !active;
    $("#cancel-calibration").disabled = cancelling || cancelQueued || !reachable;
    const tolerance = $("#mass-tolerance");
    if (displayedTolerance !== configuration.massToleranceGrams) {
      displayedTolerance = configuration.massToleranceGrams;
      tolerance.value = displayedTolerance;
    }
    const canSaveTolerance =
      reachable &&
      !calibratingRequest &&
      !savingTolerance &&
      !machine.calibrationComplete &&
      (!machine.remote || Number.isFinite(machine.massToleranceGrams)) &&
      !["filling", "settling"].includes(machine.phase);
    $("#save-mass-tolerance").disabled = !canSaveTolerance;
    $("#reference-controls").hidden = !active || machine.remote;
    $("#capture-zero").disabled =
      !active ||
      actionLocked ||
      machine.zeroCaptured ||
      diagnostic?.canCaptureZero === false ||
      (!machine.remote && machine.referenceMass !== 0);
    $("#capture-reference").disabled =
      !active ||
      actionLocked ||
      machine.calibrationComplete ||
      !machine.zeroCaptured ||
      diagnostic?.canCaptureReference === false ||
      (!machine.remote && machine.referenceMass !== reference);
    $("#finish-calibration").disabled =
      !active || actionLocked || !machine.calibrationComplete || diagnostic?.canFinish === false;
    $("#reference-empty").setAttribute("aria-pressed", String(machine.referenceMass === 0));
    $("#reference-loaded").setAttribute(
      "aria-pressed",
      String(machine.referenceMass === reference),
    );
    $("#reference-loaded").textContent = `Poser ${reference} g`;
    $("#reference-empty").disabled = calibratingRequest;
    $("#reference-loaded").disabled = calibratingRequest || !machine.zeroCaptured;
    $("#zero-step").classList.toggle("complete", Boolean(machine.zeroCaptured));
    $("#reference-step").classList.toggle("complete", Boolean(machine.calibrationComplete));
    const currentStep = machine.calibrationComplete
      ? "finish-step"
      : machine.zeroCaptured
        ? "reference-step"
        : "zero-step";
    for (const id of ["zero-step", "reference-step", "finish-step"]) {
      const step = $("#" + id);
      if (active && id === currentStep) {
        step.setAttribute("aria-current", "step");
      } else {
        step.removeAttribute("aria-current");
      }
    }
    const signal = $("#calibration-signal");
    signal.hidden = !active || (!diagnostic && reachable);
    const signalText = !reachable
      ? "Connexion interrompue. Attendez la reconnexion pour continuer ou quitter."
      : diagnostic?.message || "";
    if (signal.textContent !== signalText) {
      signal.textContent = signalText;
    }
    const samples = $("#calibration-samples");
    samples.hidden = !active || !diagnostic || !reachable;
    if (!samples.hidden) {
      const count = Math.min(diagnostic.samples, diagnostic.requiredSamples);
      const range = Number.isFinite(diagnostic.rawRange)
        ? ` · variation ${Math.round(diagnostic.rawRange)} points bruts`
        : "";
      samples.textContent = `${count} / ${diagnostic.requiredSamples} mesures requises${range}`;
    }
    $("#calibration-status").textContent = !active
      ? machine.phase === "fault"
        ? "Station arrêtée · voir le Live"
        : "Étalonnage inactif"
      : machine.calibrationComplete
        ? "Référence mesurée · retirez la masse avant d’enregistrer"
        : machine.zeroCaptured
          ? `Posez la référence de ${reference} g`
          : "Validez le plateau vide";
    $("#calibration-saved").textContent = configuration.calibration.calibratedAt
      ? `Référence enregistrée : ${configuration.calibration.referenceGrams} g.`
      : "Balance à étalonner.";
  }
  const navigation = [...document.querySelectorAll(".topbar nav a")];
  function showPage(link, { scroll = false, focus = false } = {}) {
    const settings = Boolean(link.dataset.tab);
    const logs = link.id === "nav-logs";
    const manual = link.id === "nav-manual";
    $("#shop-main").hidden = settings || logs || manual;
    $("#admin-main").hidden = !settings;
    $("#logs").hidden = !logs;
    $("#manual").hidden = !manual;
    for (const item of navigation) {
      item.classList.toggle("nav-active", item === link);
      if (item === link) {
        item.setAttribute("aria-current", "page");
      } else {
        item.removeAttribute("aria-current");
      }
    }
    if (settings) {
      for (const item of navigation.filter((entry) => entry.dataset.tab)) {
        $(`#panel-${item.dataset.tab}`).hidden = item !== link;
      }
      $("#settings-title-text").textContent = link.textContent.trim();
      $("#calibration-reference").value = machine.calibrating
        ? machine.calibrationReference ||
          machine.calibrationSession?.referenceGrams ||
          configuration.calibration.referenceGrams
        : configuration.calibration.referenceGrams;
      renderLists();
      if (focus) {
        $("#settings-title").focus({ preventScroll: true });
      }
      if (scroll) {
        window.scrollTo({ top: 0 });
      }
    } else if (logs || manual) {
      if (focus) {
        $(logs ? "#logs-title" : "#manual-title").focus({ preventScroll: true });
      }
      if (scroll) {
        window.scrollTo({ top: 0 });
      }
    } else if (scroll) {
      $(link.hash)?.scrollIntoView?.({ block: "start" });
    }
    $("#notification-panel").hidden = true;
    $("#notification-toggle").setAttribute("aria-expanded", "false");
  }
  function routeFromHash({ scroll = false } = {}) {
    const link = navigation.find((item) => item.hash === location.hash) || $("#nav-menu");
    showPage(link, { scroll });
  }
  $(".topbar nav").addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link || !navigation.includes(link)) {
      return;
    }
    event.preventDefault();
    if (location.hash !== link.hash) {
      history.pushState(null, "", link.hash);
    }
    showPage(link, { scroll: true, focus: true });
  });
  $(".brand").addEventListener("click", (event) => {
    event.preventDefault();
    if (location.hash !== "#menu") {
      history.pushState(null, "", "#menu");
    }
    showPage($("#nav-menu"));
    window.scrollTo({ top: 0 });
  });
  window.addEventListener("hashchange", () => routeFromHash({ scroll: true }));
  window.addEventListener("popstate", () => routeFromHash({ scroll: true }));
  routeFromHash();
  $("#reload-config").addEventListener("click", async () => {
    try {
      await reloadConfiguration();
      renderLists();
      $("#recipe-form").hidden = true;
      feedback("#admin-feedback", "Réglages rechargés.");
      onChange();
    } catch (error) {
      feedback("#admin-feedback", error.message, true);
    }
  });
  $("#drink-search").addEventListener("input", renderLists);
  $("#admin-recipe-search").addEventListener("input", renderLists);

  function updatePumpFields() {
    const pump = Number($("#drink-pump").value);
    $("#drink-pump-settings").hidden = !pump;
    if (pump) {
      $("#drink-pwm").value = configuration.pump(pump).pwm;
      $("#drink-flow").value = configuration.pump(pump).flowMlMin;
      $("#drink-return-to-bottle").checked = configuration.pump(pump).returnToBottle;
    }
  }
  function populateDrink(id, pumpOverride) {
    const item = configuration.liquids[id];
    $("#drink-id").value = id || "";
    $("#drink-existing").value = item?.name || "";
    $("#drink-in-cupboard").checked = item?.inCupboard ?? false;
    $("#drink-group").value = item?.group || "Autres";
    $("#drink-pump").value = pumpOverride || item?.pump || "";
    updatePumpFields();
  }
  function editDrink(id, pump) {
    $("#drink-form").reset();
    $("#ingredient-options").innerHTML = Object.values(configuration.liquids)
      .sort((a, b) => a.name.localeCompare(b.name, "fr"))
      .map((item) => `<option value="${safe(item.name)}"></option>`)
      .join("");
    $("#drink-pump").innerHTML =
      '<option value="">Aucune pompe</option>' +
      configuration.pumps
        .map(
          (pump) =>
            `<option value="${pump.number}">Pompe ${pump.number} · ${safe(Object.values(configuration.liquids).find((liquid) => liquid.pump === pump.number)?.name || "libre")}</option>`,
        )
        .join("");
    $("#ingredient-groups").innerHTML = [
      ...new Set(Object.values(configuration.liquids).map((item) => item.group)),
    ]
      .map((group) => `<option value="${safe(group)}"></option>`)
      .join("");
    populateDrink(id, pump);
    feedback("#drink-feedback", "");
    $("#drink-dialog").showModal();
  }
  $("#new-drink").addEventListener("click", () => editDrink());
  $("#quick-new-ingredient").addEventListener("click", () => editDrink());
  $("#drink-existing").addEventListener("input", () => {
    const value = $("#drink-existing").value.trim().toLocaleLowerCase("fr");
    const id = Object.entries(configuration.liquids).find(
      ([, item]) => item.name.toLocaleLowerCase("fr") === value,
    )?.[0];
    if (id && id !== $("#drink-id").value) {
      populateDrink(id, $("#drink-pump").value);
    } else if (!id) {
      $("#drink-id").value = "";
    }
  });
  $("#drink-pump").addEventListener("change", updatePumpFields);
  $("#drink-cancel").addEventListener("click", () => $("#drink-dialog").close());
  $("#add-pump").addEventListener("click", async () => {
    try {
      await commit(() => configuration.addPump(), "#pump-feedback", "Pompe ajoutée.");
    } catch (error) {
      feedback("#pump-feedback", error.message, true);
    }
  });
  $("#pump-overview").addEventListener("click", (event) => {
    const button = event.target.closest("[data-configure-pump]");
    if (button) {
      const pump = Number(button.dataset.configurePump);
      editDrink(
        Object.entries(configuration.liquids).find(([, item]) => item.pump === pump)?.[0],
        pump,
      );
    }
    const remove = event.target.closest("[data-delete-pump]");
    if (remove) {
      askDelete("pump", Number(remove.dataset.deletePump), `Pompe ${remove.dataset.deletePump}`);
    }
  });
  $("#drink-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const id = $("#drink-id").value || newId("ingredient");
      const pump = Number($("#drink-pump").value) || null;
      await commit(
        () => {
          configuration.saveLiquid({
            id,
            name: $("#drink-existing").value,
            group: $("#drink-group").value,
            pump,
            inCupboard: $("#drink-in-cupboard").checked,
          });
          if (pump) {
            configuration.setPump(pump, {
              pwm: Number($("#drink-pwm").value),
              flowMlMin: Number($("#drink-flow").value),
              returnToBottle: $("#drink-return-to-bottle").checked,
            });
          }
        },
        "#drink-feedback",
        "Ingrédient enregistré.",
      );
      $("#drink-dialog").close();
      renderPicker(id);
      showToast("Ingrédient et affectation enregistrés.");
    } catch (error) {
      feedback("#drink-feedback", error.message, true);
    }
  });
  $("#admin-drink-list").addEventListener("click", (event) => {
    const edit = event.target.closest("[data-edit-drink]");
    if (edit) {
      editDrink(edit.dataset.editDrink);
    }
    const remove = event.target.closest("[data-delete-drink]");
    if (remove) {
      askDelete(
        "drink",
        remove.dataset.deleteDrink,
        configuration.liquids[remove.dataset.deleteDrink].name,
      );
    }
  });

  function renderDoses() {
    $("#recipe-dose-fields").innerHTML =
      recipeDoses
        .map(
          (item) =>
            `<div class="recipe-dose-row"><div><strong>${safe(configuration.liquids[item.liquid].name)}</strong><small>${configuration.liquids[item.liquid].pump ? `Pompe ${configuration.liquids[item.liquid].pump}` : "Sans pompe"}</small></div><label>Masse (g)<input data-dose="${item.liquid}" type="number" min="0.1" max="500" step="0.1" inputmode="decimal" required value="${item.grams}" /></label><button type="button" class="delete-button" data-remove-dose="${item.liquid}" aria-label="Retirer ${safe(configuration.liquids[item.liquid].name)}">Retirer</button></div>`,
        )
        .join("") || '<p class="subtle">Ajoutez le premier ingrédient de votre recette.</p>';
    $("#recipe-editor-total").textContent =
      `${formatMass(recipeDoses.reduce((sum, item) => sum + item.grams, 0))} g`;
    renderPicker();
  }
  function renderIllustrations(
    selected = $("input[name='recipe-illustration']:checked")?.value || "highball",
  ) {
    const color = $("#edit-recipe-color").value || "orange";
    $("#recipe-illustrations").innerHTML = illustrations
      .map(
        (item) =>
          `<label class="illustration-choice ${color}"><input type="radio" name="recipe-illustration" value="${item.id}" ${item.id === selected ? "checked" : ""} required /><span class="illustration-preview">${drinkIllustration({ id: item.id, illustration: item.id }, `picker-${item.id}`)}</span><span>${safe(item.name)}</span></label>`,
      )
      .join("");
    renderSelectedIllustration();
  }
  function renderSelectedIllustration() {
    const selected = $("input[name='recipe-illustration']:checked")?.value || "highball";
    const illustration = illustrations.find((item) => item.id === selected);
    $("#recipe-illustration-current").className =
      `recipe-illustration-current ${$("#edit-recipe-color").value || "orange"}`;
    $("#recipe-illustration-current").innerHTML =
      `${drinkIllustration({ id: selected, illustration: selected }, "selected-illustration")}<strong>${safe(illustration.name)}</strong>`;
  }
  $("#recipe-illustrations").addEventListener("change", renderSelectedIllustration);
  $("#edit-recipe-color").addEventListener("change", () => renderIllustrations());
  function editRecipe(id) {
    const recipe = configuration.recipes.find((item) => item.id === id);
    $("#recipe-form").reset();
    $("#recipe-form").hidden = false;
    $("#recipe-form-title").textContent = recipe ? `Modifier ${recipe.name}` : "Nouvelle recette";
    $("#edit-recipe-id").value = recipe?.id || "";
    $("#edit-recipe-family").innerHTML = categoryOptions(recipe?.family);
    $("#edit-recipe-name").value = recipe?.name ?? "";
    $("#edit-recipe-description").value = recipe?.description ?? "";
    $("#edit-recipe-extension").value = `.${recipe?.code ?? "mix"}`;
    $("#edit-recipe-color").value = recipe?.color ?? "orange";
    recipeDoses = recipe ? recipe.ingredients.map((item) => ({ ...item })) : [];
    renderIllustrations(recipe?.illustration || "highball");
    $("#illustration-options").open = false;
    renderDoses();
    feedback("#recipe-feedback", "");
    $("#edit-recipe-name").focus();
  }
  $("#new-recipe").addEventListener("click", () => editRecipe());
  $("#recipe-cancel").addEventListener("click", () => {
    $("#recipe-form").hidden = true;
    $("#new-recipe").focus();
  });
  $("#ingredient-search").addEventListener("input", () => renderPicker());
  $("#add-recipe-ingredient").addEventListener("click", () => {
    const id = $("#ingredient-picker").value;
    if (!id) {
      return;
    }
    if (recipeDoses.length >= 16) {
      feedback("#recipe-feedback", "Une recette accepte 16 ingrédients.", true);
      return;
    }
    recipeDoses.push({ liquid: id, grams: 20 });
    renderDoses();
  });
  $("#recipe-dose-fields").addEventListener("input", (event) => {
    const input = event.target.closest("[data-dose]");
    if (!input) {
      return;
    }
    recipeDoses.find((item) => item.liquid === input.dataset.dose).grams = Number(input.value);
    $("#recipe-editor-total").textContent =
      `${formatMass(recipeDoses.reduce((sum, item) => sum + item.grams, 0))} g`;
  });
  $("#recipe-dose-fields").addEventListener("click", (event) => {
    const button = event.target.closest("[data-remove-dose]");
    if (button) {
      recipeDoses = recipeDoses.filter((item) => item.liquid !== button.dataset.removeDose);
      renderDoses();
    }
  });
  $("#admin-recipe-list").addEventListener("click", (event) => {
    const edit = event.target.closest("[data-edit-recipe]");
    if (edit) {
      editRecipe(edit.dataset.editRecipe);
    }
    const remove = event.target.closest("[data-delete-recipe]");
    if (remove) {
      askDelete(
        "recipe",
        remove.dataset.deleteRecipe,
        configuration.recipes.find((item) => item.id === remove.dataset.deleteRecipe).name,
      );
    }
  });
  $("#recipe-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      const id = $("#edit-recipe-id").value || newId("recette");
      const recipe = {
        id,
        code: $("#edit-recipe-extension").value.trim().replace(/^\./, ""),
        tag: configuration.recipes.find((item) => item.id === id)?.tag ?? "",
        illustration: $("input[name='recipe-illustration']:checked")?.value,
        ingredients: recipeDoses.map((item) => ({ ...item })),
      };
      for (const key of ["name", "description", "family", "color"]) {
        recipe[key] = $(`#edit-recipe-${key}`).value;
      }
      await commit(
        () => configuration.saveRecipe(recipe),
        "#recipe-feedback",
        "Recette enregistrée.",
      );
      $("#recipe-form").hidden = true;
      $("#new-recipe").focus();
      showToast("Recette enregistrée.");
    } catch (error) {
      feedback("#recipe-feedback", error.message, true);
    }
  });

  function clearCategory() {
    $("#category-form").reset();
    $("#category-id").value = "";
    $("#category-save").textContent = "Ajouter une catégorie";
    $("#category-cancel").hidden = true;
  }
  $("#category-cancel").addEventListener("click", clearCategory);
  $("#category-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await commit(
        () =>
          configuration.saveCategory({
            id: $("#category-id").value || newId("categorie"),
            name: $("#category-name").value,
          }),
        "#category-feedback",
        "Catégorie enregistrée.",
      );
      clearCategory();
    } catch (error) {
      feedback("#category-feedback", error.message, true);
    }
  });
  $("#category-list").addEventListener("click", (event) => {
    const edit = event.target.closest("[data-edit-category]");
    if (edit) {
      $("#category-id").value = edit.dataset.editCategory;
      $("#category-name").value = configuration.categories.find(
        (item) => item.id === edit.dataset.editCategory,
      ).name;
      $("#category-save").textContent = "Enregistrer la catégorie";
      $("#category-cancel").hidden = false;
      $("#category-name").focus();
    }
    const remove = event.target.closest("[data-delete-category]");
    if (remove) {
      askDelete(
        "category",
        remove.dataset.deleteCategory,
        configuration.categories.find((item) => item.id === remove.dataset.deleteCategory).name,
      );
    }
  });
  function askDelete(type, id, name) {
    pendingDelete = { type, id };
    $("#delete-title").textContent = `Supprimer « ${name} » ?`;
    $("#delete-description").textContent =
      type === "pump"
        ? "Les ingrédients associés seront détachés de cette pompe. Les autres numéros de pompe sont conservés."
        : type === "recipe"
          ? "Les commandes déjà passées conservent leurs doses."
          : type === "category"
            ? "La catégorie doit être vide pour pouvoir être supprimée."
            : "Un ingrédient utilisé par une recette ou une commande doit être conservé.";
    feedback("#delete-feedback", "");
    $("#delete-dialog").showModal();
  }
  $("#delete-cancel").addEventListener("click", () => $("#delete-dialog").close());
  $("#delete-confirm").addEventListener("click", async () => {
    if (!pendingDelete) {
      return;
    }
    try {
      await commit(
        () => {
          const { type, id } = pendingDelete;
          if (type === "drink") {
            configuration.deleteLiquid(
              id,
              machine.queue.map((order) => order.recipe),
            );
          } else if (type === "category") {
            configuration.deleteCategory(id);
          } else if (type === "pump") {
            configuration.removePump(id);
          } else {
            configuration.deleteRecipe(id);
          }
        },
        "#delete-feedback",
        "Suppression enregistrée.",
      );
      $("#delete-dialog").close();
      $("#recipe-form").hidden = true;
      pendingDelete = null;
      showToast("Suppression enregistrée.");
    } catch (error) {
      feedback("#delete-feedback", error.message, true);
    }
  });

  $("#calibration-reference").addEventListener("input", renderLive);
  $("#mass-tolerance-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if ($("#save-mass-tolerance").disabled) {
      return;
    }
    const grams = $("#mass-tolerance").valueAsNumber;
    const previous = machine.remote ? null : configuration.snapshot();
    savingTolerance = true;
    renderLive();
    try {
      if (machine.remote) {
        await machine.saveMassTolerance(grams);
      } else {
        configuration.setMassTolerance(grams);
        await saveConfiguration();
      }
      feedback("#tolerance-feedback", "Tolérance enregistrée.");
      onChange();
    } catch (error) {
      if (previous) {
        configuration.replace(previous);
      }
      feedback("#tolerance-feedback", error.message, true);
    } finally {
      savingTolerance = false;
      renderLive();
    }
  });
  async function calibrationAction(action, message) {
    if (calibratingRequest) {
      return;
    }
    calibratingRequest = true;
    const previous = machine.remote ? null : configuration.snapshot();
    renderLive();
    try {
      await action();
      const result = machine.phase === "fault" ? `${message} ${machine.fault}` : message;
      feedback("#calibration-feedback", result, machine.phase === "fault");
      if (!machine.remote || !Array.isArray(machine.calibrationEvents)) {
        logCalibration(result, machine.phase === "fault");
      }
      onChange();
    } catch (error) {
      if (previous) {
        configuration.replace(previous);
      }
      feedback("#calibration-feedback", error.message, true);
      if (!machine.remote || !Array.isArray(machine.calibrationEvents)) {
        logCalibration(error.message, true);
      }
    } finally {
      calibratingRequest = false;
      if (cancelQueued) {
        cancelQueued = false;
        await cancelCalibration();
      }
      renderLive();
    }
  }
  $("#start-calibration").addEventListener("click", () =>
    calibrationAction(
      () => machine.startCalibration(Number($("#calibration-reference").value)),
      "Validez le plateau vide.",
    ),
  );
  $("#capture-zero").addEventListener("click", () =>
    calibrationAction(
      () => machine.captureZero(),
      "Zéro capturé. Posez la masse de référence, puis validez.",
    ),
  );
  $("#capture-reference").addEventListener("click", () =>
    calibrationAction(
      () => machine.captureReference(),
      "Référence mesurée. Retirez la masse avant d’enregistrer.",
    ),
  );
  $("#reference-empty").addEventListener("click", () => {
    machine.referenceMass = 0;
    renderLive();
    onChange();
  });
  $("#reference-loaded").addEventListener("click", () => {
    machine.referenceMass = machine.calibrationSession.referenceGrams;
    renderLive();
    onChange();
  });
  $("#finish-calibration").addEventListener("click", () =>
    calibrationAction(async () => {
      if (!machine.remote && machine.referenceMass !== 0) {
        throw new Error("Retirez d’abord la masse de référence.");
      }
      if (machine.remote) {
        await machine.stopCalibration();
      } else {
        configuration.setCalibration(machine.pendingCalibration);
        await saveConfiguration();
        machine.cancelCalibration();
      }
    }, "Étalonnage enregistré."),
  );
  async function cancelCalibration() {
    if (!machine.calibrating || cancelling) {
      return;
    }
    if (calibratingRequest) {
      cancelQueued = true;
      feedback("#calibration-feedback", "Annulation en attente de la réponse de la station…");
      renderLive();
      return;
    }
    cancelling = true;
    try {
      await calibrationAction(
        () => machine.cancelCalibration(),
        "Étalonnage annulé. Le réglage précédent est conservé.",
      );
    } finally {
      cancelling = false;
      renderLive();
    }
  }
  $("#cancel-calibration").addEventListener("click", cancelCalibration);
  return { renderLive, renderLists };
}
