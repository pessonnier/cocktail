const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const root = path.resolve(__dirname, "..");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const css = require("css-tree");
const html = fs.readFileSync(path.join(root, "dist/cocktail-demo.html"), "utf8");
const errors = [];
css.parse(fs.readFileSync(path.join(root, "web/styles.css"), "utf8"), {
  onParseError: (error) => errors.push(error.message),
});
assert.deepEqual(errors, []);
const copy = (value) => JSON.parse(JSON.stringify(value));
const pause = () => new Promise((resolve) => setImmediate(resolve));
async function settle() {
  for (let i = 0; i < 10; i++) {
    await pause();
  }
}
async function open({
  station,
  saved,
  storageBlocked,
  standalone = !station,
  fetch: fetchOverride,
  url = "https://cocktail.test",
} = {}) {
  const failures = [];
  const intervals = [];
  // Le serveur ESP32 sert index.html sans le marqueur propre à l’export autonome.
  const source = standalone ? html : html.replace(' data-dispenser-mode="demo"', "");
  const dom = new JSDOM(source, {
    url,
    runScripts: "dangerously",
    beforeParse(window) {
      window.addEventListener("error", (event) => failures.push(event.error));
      window.fetch = fetchOverride || (station ? station.fetch : async () => ({ status: 404 }));
      window.scrollTo = () => {};
      window.setInterval = (callback) => {
        intervals.push(callback);
        return 1;
      };
      window.setTimeout = () => 1;
      window.HTMLDialogElement.prototype.showModal = function () {
        this.setAttribute("open", "");
      };
      window.HTMLDialogElement.prototype.close = function () {
        this.removeAttribute("open");
      };
      if (saved) {
        window.localStorage.setItem("code-cocktails.config.v3", saved);
      }
      if (storageBlocked) {
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new Error("Storage unavailable");
          },
        });
      }
    },
  });
  await settle();
  const $ = (selector) => dom.window.document.querySelector(selector);
  assert.ok($(".recipe-card"), $("#station-description").textContent);
  const click = async (selector) => {
    assert.ok($(selector), selector);
    $(selector).click();
    await settle();
    assert.deepEqual(failures, []);
  };
  const fill = (selector, value) => {
    assert.ok($(selector), selector);
    $(selector).value = value;
    $(selector).dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  };
  const change = (selector, value) => {
    fill(selector, value);
    $(selector).dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  };
  const submit = async (selector) => {
    $(selector).dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    assert.deepEqual(failures, []);
  };
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      await intervals[0]();
      await settle();
    }
  };
  return {
    dom,
    $,
    click,
    fill,
    change,
    submit,
    tick,
    saved: () => dom.window.localStorage.getItem("code-cocktails.config.v3"),
  };
}
(async () => {
  assert.match(html, /<html[^>]+data-dispenser-mode="demo"/);
  assert.ok(
    !fs
      .readFileSync(path.join(root, "web/index.html"), "utf8")
      .includes('data-dispenser-mode="demo"'),
  );
  let demoRequests = 0;
  for (const fetch of [
    async () => {
      demoRequests++;
      return { status: 403, ok: false };
    },
    async () => {
      demoRequests++;
      throw new Error("Network unavailable");
    },
    async () => {
      demoRequests++;
      return {
        status: 200,
        ok: true,
        json: async () => {
          throw new Error("Not JSON");
        },
      };
    },
    async () => {
      demoRequests++;
      return { status: 200, ok: true, json: async () => ({ device: "code-cocktails-esp32" }) };
    },
  ]) {
    const standalone = await open({ fetch });
    assert.equal(standalone.$("#recipe-count").textContent, "43 recettes");
    assert.match(standalone.$("#catalog-category").textContent, /Pétillantes/);
    assert.match(standalone.$("#catalog-category").textContent, /BdD/);
    assert.equal(standalone.$(".demo-badge").textContent, "Démo");
    standalone.dom.window.close();
  }
  assert.equal(demoRequests, 0, "The exported demo never probes the hosting server API");
  const app = await open();
  const { $, click, fill, change, submit, tick, dom } = app;
  assert.match($('link[rel="icon"]').href, /^data:image\/svg\+xml,/);
  assert.equal($(".brand-icon").src, $('link[rel="icon"]').href);
  assert.match(decodeURIComponent($(".brand-icon").src), /\{;\}/);
  assert.equal(dom.window.document.querySelectorAll(".recipe-card").length, 6);
  assert.equal($("#play-carlos"), null);
  const audio = $("#carlos-audio");
  assert.match(audio.getAttribute("src"), /^data:audio\/mpeg;base64,/);
  let paused = true;
  Object.defineProperty(audio, "paused", { get: () => paused });
  audio.play = async () => {
    paused = false;
    audio.dispatchEvent(new dom.window.Event("play"));
  };
  audio.pause = () => {
    paused = true;
    audio.dispatchEvent(new dom.window.Event("pause"));
  };
  await click("#catalog-next");
  assert.match($("#catalog-page").textContent, /^2 \/ /);
  assert.match($("#play-carlos").closest("article").textContent, /Carlos/);
  await click("#play-carlos");
  assert.match($("#play-carlos").textContent, /Pause/);
  await click("#play-carlos");
  assert.match($("#play-carlos").textContent, /Lecture/);
  await click("#catalog-prev");
  assert.equal($("#play-carlos"), null);
  assert.ok(
    !dom.window.document.body.textContent.includes("Réglages enregistrés dans ce navigateur"),
  );
  assert.ok(!dom.window.document.body.textContent.includes("Accès libre"));
  assert.equal($("#admin-toggle"), null);
  assert.equal(dom.window.document.querySelectorAll(".topbar nav a").length, 10);
  assert.equal($("#web-version").textContent, `v${require("../package.json").version}`);
  assert.equal($("#firmware-version").hidden, true);
  assert.equal(dom.window.document.querySelector(".admin-tabs"), null);
  await click("#tab-motors");
  assert.equal($("#panel-motors").hidden, false);
  assert.equal(dom.window.location.hash, "#configuration");
  assert.match($("#wiring-diagram").textContent, /GPIO25/);
  change("#wiring-pump", "3");
  assert.match($("#wiring-diagram").textContent, /L298N, canal A.*ENA sur GPIO21/);
  change("#wiring-pump", "4");
  assert.match($("#wiring-diagram").textContent, /L298N, canal B.*ENB sur GPIO22/);
  change("#wiring-pump", "1");
  change("#wiring-driver", "l298n");
  change("#wiring-channel", "B");
  change("#wiring-enable", "16");
  assert.match($("#wiring-diagram").textContent, /ENB.*GPIO16/);
  assert.match($("#wiring-diagram").textContent, /OUT3/);
  await submit("#wiring-form");
  assert.match($("#wiring-feedback").textContent, /enregistré/);
  assert.equal(
    JSON.parse(dom.window.localStorage.getItem("code-cocktails.config.v3")).pumps[0].wiring.enable,
    16,
  );
  change("#wiring-in1", "27");
  await submit("#wiring-form");
  assert.match($("#wiring-feedback").textContent, /GPIO27.*plusieurs fois/);
  await click("#wiring-cancel");
  assert.equal($("#wiring-in1").value, "25");
  assert.equal($('[data-motor-test="forward"]').disabled, true);
  assert.match($("#motor-test-status").textContent, /Connectez-vous à l’ESP32/);
  await click("#tab-recipes");
  assert.equal($("#panel-recipes").hidden, false);
  assert.equal($("#shop-main").hidden, true);
  assert.equal($("#settings-title-text").textContent, "Recettes");
  await click("#tab-categories");
  assert.equal($("#panel-categories").hidden, false);
  assert.equal($("#panel-recipes").hidden, true);
  await click("#tab-scale");
  assert.equal($("#panel-scale").hidden, false);
  await click("#nav-queue");
  assert.equal($("#shop-main").hidden, false);
  assert.equal($("#nav-queue").getAttribute("aria-current"), "page");
  await click("#nav-live");
  assert.equal($("#nav-live").getAttribute("aria-current"), "page");
  await click("#nav-menu");
  const ids = [...dom.window.document.querySelectorAll("[id]")].map((node) => node.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(
    $("#menu").compareDocumentPosition($("#queue")) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
  );
  assert.ok(
    $("#queue").compareDocumentPosition($("#live")) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
  );
  change("#catalog-category", "bdd");
  assert.match($("#recipe-grid").textContent, /Gin tonic/);
  fill("#catalog-search", "Margarita");
  assert.match($("#recipe-grid").textContent, /Margarita/);
  change("#catalog-category", "fizz");
  fill("#catalog-search", "Python Colada");
  assert.match($("#recipe-grid").textContent, /Menthe concentrée/);
  assert.match($("#recipe-grid").textContent, /Coca-Cola/);
  assert.equal($("#recipe-grid svg").getAttribute("data-illustration"), "cola-mint");
  assert.equal($('.recipe-image-button[data-add="python-colada"]').disabled, true);
  const beforeUnavailable = $("#queue-count").textContent;
  await click('.recipe-image-button[data-add="python-colada"]');
  assert.equal($("#queue-count").textContent, beforeUnavailable);
  fill("#catalog-search", "");
  change("#catalog-category", "all");
  const beforeImageOrder = Number($("#queue-count").textContent);
  await click('.recipe-image-button[data-add="java"]');
  assert.equal(Number($("#queue-count").textContent), beforeImageOrder + 1);
  assert.equal($("#recipe-dialog").hasAttribute("open"), false);
  await click("#place-glass");
  await tick(12);
  assert.equal($("#live-mass").textContent, "36,0 g");
  await click("#remove-glass");
  assert.equal(Number($("#queue-count").textContent), beforeImageOrder);
  await click("#nav-logs");
  assert.equal($("#logs").hidden, false);
  assert.equal($("#nav-logs").getAttribute("aria-current"), "page");
  assert.match($("#logs-list").textContent, /Tare de la balance/);
  assert.match($("#logs-list").textContent, /arrêt après 36 g/);
  $("#logs-incidents").checked = true;
  $("#logs-incidents").dispatchEvent(new dom.window.Event("change"));
  assert.equal(dom.window.document.querySelectorAll("#logs-list li:not([hidden])").length, 1);
  assert.match(
    $("#logs-list li:not([hidden])").textContent,
    /Verre retiré pendant le dosage à 36 g/,
  );
  assert.ok($("#logs-list time").dateTime);
  await click("#nav-queue");
  await click("#reset-demo");
  assert.match($("#queue-list li:first-child").textContent, /Alex.*Verre attendu/);
  await click('#queue-list [data-cancel="1"]');
  assert.match($("#queue-list li:first-child").textContent, /Camille.*Retour bouteille/);
  assert.equal($("#place-glass").disabled, true);
  await tick();
  const returningPumps = $("#station-circuit").querySelectorAll('[data-direction="reverse"]');
  assert.equal(returningPumps.length, 4);
  await tick(100);
  assert.match($("#queue-list li:first-child").textContent, /Camille.*Verre attendu/);
  assert.equal($("#queue-count").textContent, "1");
  await click("#cancel-waiting-order");
  assert.equal($("#queue-count").textContent, "0");
  assert.equal($("#cancel-waiting-order").hidden, true);
  assert.equal($("#served-count").textContent, "0 boisson servie");
  await tick(101);
  await click("#tab-drinks");
  assert.equal($("#logs").hidden, true);
  assert.equal($("#ingredient-count").textContent, "72");
  assert.equal($("#drink-name"), null, "No duplicate name field");
  assert.equal($("#pump-count").textContent, "4");
  await click("#add-pump");
  await click("#add-pump");
  assert.equal($("#pump-count").textContent, "5");
  assert.match($("#pump-feedback").textContent, /Deux GPIO libres/);
  await click("#tab-motors");
  change("#wiring-driver", "drv8871");
  change("#wiring-pump", "3");
  change("#wiring-driver", "drv8871");
  await submit("#wiring-form");
  await click("#tab-drinks");
  await click("#add-pump");
  assert.equal($("#pump-count").textContent, "6");
  await click("#new-drink");
  fill("#drink-existing", "Jus de litchi");
  fill("#drink-group", "Jus");
  change("#drink-pump", "1");
  await click("#drink-in-cupboard");
  await submit("#drink-form");
  assert.equal($("#drink-dialog").hasAttribute("open"), false);
  let saved = JSON.parse(app.saved());
  const ingredientId = Object.keys(saved.liquids).find(
    (id) => saved.liquids[id].name === "Jus de litchi",
  );
  assert.equal(saved.liquids[ingredientId].pump, 1);
  assert.equal(saved.liquids[ingredientId].inCupboard, true);
  assert.equal(saved.liquids.orange.pump, null);
  assert.equal($("#place-glass").disabled, true);
  assert.equal($("#drink-pwm"), null);
  await click('[data-advanced-pump="1"]');
  assert.match($("#pump-advanced-title").textContent, /Réglages avancés.*Pompe 1/);
  fill("#pump-advanced-pwm", "180");
  fill("#pump-advanced-flow", "240");
  await submit("#pump-advanced-form");
  assert.equal($("#pump-advanced-dialog").open, false);
  assert.equal(JSON.parse(app.saved()).pumps[0].pwm, 180);
  assert.equal(JSON.parse(app.saved()).pumps[0].flowMlMin, 240);
  assert.equal(JSON.parse(app.saved()).pumps[0].returnToBottle, true);
  await click('[data-configure-pump="1"]');
  change("#drink-existing", "Jus d’orange");
  await submit("#drink-form");
  assert.equal(JSON.parse(app.saved()).liquids.orange.pump, 1);
  assert.equal(JSON.parse(app.saved()).pumps[0].pwm, 180);
  await click('[data-edit-drink="' + ingredientId + '"]');
  assert.equal($("#drink-in-cupboard").checked, true);
  await click("#drink-cancel");
  await click('[data-delete-pump="2"]');
  await click("#delete-confirm");
  saved = JSON.parse(app.saved());
  assert.deepEqual(
    saved.pumps.map((pump) => pump.number),
    [1, 3, 4, 5, 6],
  );
  assert.equal(saved.liquids.tonic.pump, 3);
  assert.equal(saved.liquids.grenadine.pump, null);
  assert.equal($("#add-pump").disabled, false);
  await click("#add-pump");
  assert.deepEqual(
    JSON.parse(app.saved()).pumps.map((pump) => pump.number),
    [1, 2, 3, 4, 5, 6],
  );
  await click('[data-configure-pump="2"]');
  change("#drink-existing", "Grenadine");
  await submit("#drink-form");
  await click('[data-delete-pump="6"]');
  await click("#delete-confirm");
  await click('[data-configure-pump="5"]');
  change("#drink-existing", "Jus de litchi");
  await submit("#drink-form");
  assert.equal(JSON.parse(app.saved()).liquids[ingredientId].pump, 5);
  await click("#add-pump");
  await click('[data-configure-pump="6"]');
  change("#drink-existing", "Menthe concentrée");
  await submit("#drink-form");
  await click('[data-configure-pump="4"]');
  change("#drink-existing", "Coca-Cola");
  await submit("#drink-form");
  await click("#nav-menu");
  change("#catalog-category", "fizz");
  fill("#catalog-search", "Python Colada");
  const beforePython = Number($("#queue-count").textContent);
  assert.equal($('.recipe-image-button[data-add="python-colada"]').disabled, false);
  await click('.recipe-image-button[data-add="python-colada"]');
  assert.equal(Number($("#queue-count").textContent), beforePython + 1);
  assert.match($("#queue-list").textContent, /Python Colada/);
  fill("#catalog-search", "");
  change("#catalog-category", "all");
  await click("#tab-categories");
  fill("#category-name", "Favoris");
  await submit("#category-form");
  saved = JSON.parse(app.saved());
  const categoryId = saved.categories.find((item) => item.name === "Favoris").id;
  await click("#tab-recipes");
  await click("#new-recipe");
  assert.equal($("#edit-recipe-tag"), null);
  assert.match($("#edit-recipe-extension").closest("label").textContent, /Extension.*\.java/);
  assert.equal($("#recipe-illustrations").querySelectorAll('input[type="radio"]').length, 28);
  assert.equal($("#illustration-options").open, false);
  await click("#illustration-options summary");
  await click('[name="recipe-illustration"][value="tiki"]');
  assert.match($("#recipe-illustration-current").textContent, /Tiki/);
  fill("#edit-recipe-name", "Test portrait");
  fill("#edit-recipe-description", "Secouer avec des glaçons avant de servir.");
  fill("#edit-recipe-extension", ".tiki");
  change("#edit-recipe-family", categoryId);
  fill("#ingredient-search", "litchi");
  assert.match(
    $(`[data-add-ingredient="${ingredientId}"]`).textContent,
    /Jus de litchi.*P5.*raccordé/,
  );
  await click(`[data-add-ingredient="${ingredientId}"]`);
  assert.equal(dom.window.document.activeElement, $(`[data-dose="${ingredientId}"]`));
  fill(`[data-dose="${ingredientId}"]`, "85.5");
  assert.equal($("#recipe-editor-total").textContent, "85,5 g");
  assert.equal($("#recipe-dose-fields").querySelectorAll("[data-dose]").length, 1);
  await click("#recipe-code-panel summary");
  assert.equal($("#recipe-code-filename").textContent, "test-portrait.tiki");
  assert.match($("#recipe-code-preview").textContent, /verser\("Jus de litchi", 85\.5\).*P5/);
  const beforeVerification = app.saved();
  await click("#verify-recipe");
  assert.match($("#recipe-verification").textContent, /Compilation réussie.*85,5 g/);
  assert.equal(app.saved(), beforeVerification);
  await submit("#recipe-form");
  saved = JSON.parse(app.saved());
  assert.equal(saved.recipes.at(-1).ingredients[0].grams, 85.5);
  assert.equal(saved.recipes.at(-1).family, categoryId);
  assert.equal(saved.recipes.at(-1).illustration, "tiki");
  assert.equal(saved.recipes.at(-1).code, "tiki");
  assert.equal(saved.recipes.at(-1).tag, "");
  fill("#admin-recipe-search", "GLAÇONS");
  assert.match($("#admin-recipe-list").textContent, /Test portrait/);
  fill("#admin-recipe-search", "");
  await click("#nav-menu");
  change("#catalog-category", categoryId);
  fill("#catalog-search", "des glaçons");
  assert.equal($("#recipe-grid svg").getAttribute("data-illustration"), "tiki");
  assert.equal($("#recipe-grid .recipe-code").textContent, ".tiki");
  fill("#catalog-search", "");
  const original = saved.recipes.at(-1);
  await click("#tab-recipes");
  await click(`[data-duplicate-recipe="${original.id}"]`);
  assert.equal($("#recipe-diff-panel").open, true);
  assert.equal($("#edit-recipe-name").value, "Test portrait (copie)");
  fill(`[data-dose="${ingredientId}"]`, "501");
  await click("#verify-recipe");
  assert.match($("#recipe-verification").textContent, /500 g/);
  fill(`[data-dose="${ingredientId}"]`, "90");
  assert.match($("#recipe-diff").textContent, /Jus de litchi.*85,5 g → 90,0 g/);
  fill("#ingredient-search", "Sirop de yuzu");
  assert.equal($("#quick-new-ingredient").textContent, "Créer et ajouter « Sirop de yuzu »");
  await click("#quick-new-ingredient");
  assert.equal($("#drink-existing").value, "Sirop de yuzu");
  await submit("#drink-form");
  const [yuzu] = Object.entries(JSON.parse(app.saved()).liquids).find(
    ([, liquid]) => liquid.name === "Sirop de yuzu",
  );
  assert.equal($(`[data-dose="${yuzu}"]`).value, "20");
  assert.equal(dom.window.document.activeElement, $(`[data-dose="${yuzu}"]`));
  assert.match($("#recipe-diff").textContent, /Sirop de yuzu.*— → 20,0 g/);
  await click("#verify-recipe");
  assert.match($("#recipe-verification").textContent, /Raccordez les ingrédients/);
  await click(`[data-connect-ingredient="${yuzu}"]`);
  assert.equal($("#drink-existing").value, "Sirop de yuzu");
  await click("#drink-cancel");
  await submit("#recipe-form");
  saved = JSON.parse(app.saved());
  assert.deepEqual(
    saved.recipes.find((recipe) => recipe.id === original.id),
    original,
  );
  assert.notEqual(saved.recipes.at(-1).id, original.id);
  assert.deepEqual(saved.recipes.at(-1).ingredients, [
    { liquid: ingredientId, grams: 90 },
    { liquid: yuzu, grams: 20 },
  ]);
  await click("#tab-drinks");
  await click("#tab-scale");
  fill("#mass-tolerance", "0.65");
  await submit("#mass-tolerance-form");
  assert.equal(JSON.parse(app.saved()).massToleranceGrams, 0.65);
  fill("#calibration-reference", "500");
  await click("#start-calibration");
  await click("#capture-zero");
  assert.equal($("#capture-reference").disabled, true);
  await click("#reference-loaded");
  assert.equal($("#admin-mass").textContent, "500,0 g");
  await click("#capture-reference");
  assert.equal(JSON.parse(app.saved()).calibration.referenceGrams, 200);
  await click("#cancel-calibration");
  assert.equal(JSON.parse(app.saved()).calibration.referenceGrams, 200);
  await click("#start-calibration");
  await click("#capture-zero");
  await click("#reference-loaded");
  await click("#capture-reference");
  await click("#finish-calibration");
  assert.match($("#calibration-feedback").textContent, /Retirez/);
  await click("#reference-empty");
  await click("#finish-calibration");
  assert.equal(JSON.parse(app.saved()).calibration.referenceGrams, 500);
  await click("#start-calibration");
  await click("#cancel-calibration");
  assert.match($("#calibration-feedback").textContent, /Étalonnage annulé/);
  const restored = await open({ saved: app.saved() });
  await restored.click("#tab-drinks");
  await restored.click("#tab-scale");
  assert.equal(restored.$("#calibration-reference").value, "500");
  assert.equal(restored.$("#mass-tolerance").value, "0.65");
  assert.equal(JSON.parse(restored.saved()).recipes.at(-1).illustration, "tiki");
  assert.equal(JSON.parse(restored.saved()).liquids[ingredientId].inCupboard, true);
  const blocked = await open({ storageBlocked: true });
  await blocked.click("#tab-drinks");
  await blocked.click("#new-drink");
  blocked.fill("#drink-existing", "Ingrédient non enregistré");
  await blocked.submit("#drink-form");
  assert.match(blocked.$("#drink-feedback").textContent, /Enregistrement impossible/);
  assert.equal(blocked.$("#ingredient-count").textContent, "72");
  const { BarConfiguration } = await import(
    pathToFileURL(path.join(root, "web/configuration.js")).href
  );
  let persisted = new BarConfiguration().snapshot();
  const initial = () => ({
    queue: [],
    phase: "waiting",
    mass: 0,
    measuredMass: 0,
    grossMass: 0,
    glass: false,
    served: 0,
    ingredientIndex: 0,
    calibrating: false,
    zeroCaptured: false,
    calibrationComplete: false,
    calibrationReference: persisted.calibration.referenceGrams,
    massToleranceGrams: persisted.massToleranceGrams,
    sensorReady: true,
    calibrationRequired: true,
    calibrationEvents: [],
    calibrationDiagnostic: null,
    manualMasses: [],
    manualAvailable: false,
    motorTestAvailable: true,
    motorTest: null,
    returningAfterCancellation: false,
    manualRecipeAvailable: false,
    manualRecipeOrderId: 0,
    doseWarnings: [],
    fault: "",
    configRevision: persisted.revision,
  });
  let state = initial(),
    manualOrderId = 2,
    stagedCalibration,
    rejectSave = false,
    failState = false,
    writes = 0,
    pumpWiring = false,
    firmwareVersion = "0.8.9";
  const station = {
    fetch: async (url, options = {}) => {
      const path = url.replace("/api/", "");
      let status = 200,
        result;
      const body = options.body ? JSON.parse(options.body) : {};
      if (path === "info") {
        result = { device: "code-cocktails-esp32", version: 3, firmwareVersion, pumpWiring };
      } else if (path === "config" && options.method !== "PUT") {
        result = persisted;
      } else if (path === "config") {
        if (rejectSave || body.revision !== persisted.revision) {
          status = 409;
          result = { error: "Réglages modifiés. Rechargez-les." };
        } else {
          persisted = { ...copy(body), revision: persisted.revision + 1 };
          state.configRevision = persisted.revision;
          writes++;
          result = persisted;
        }
      } else if (path === "state") {
        if (failState) {
          throw new Error("Station indisponible");
        }
        result = state;
      } else if (path === "scale/tolerance") {
        persisted.massToleranceGrams = body.massToleranceGrams;
        persisted.revision++;
        state.massToleranceGrams = persisted.massToleranceGrams;
        state.configRevision = persisted.revision;
        writes++;
        result = { configuration: persisted, state };
      } else if (path === "calibration/start") {
        state.calibrating = true;
        state.phase = "calibrating";
        state.calibrationReference = body.referenceGrams;
        result = state;
      } else if (path === "calibration/zero") {
        state.zeroCaptured = true;
        result = state;
      } else if (path === "calibration/reference") {
        stagedCalibration = {
          zeroRaw: 1000,
          countsPerGram: 250,
          referenceGrams: state.calibrationReference,
          calibratedAt: body.calibratedAt,
        };
        state.calibrationComplete = true;
        result = state;
      } else if (path === "calibration/cancel") {
        stagedCalibration = null;
        state.calibrating = false;
        state.zeroCaptured = false;
        state.calibrationComplete = false;
        state.calibrationDiagnostic = null;
        state.phase = state.sensorReady ? "waiting" : "fault";
        state.fault = state.sensorReady ? "" : "Balance indisponible. Réarmez la station.";
        result = state;
      } else if (path === "calibration/finish") {
        if (state.grossMass > 5) {
          status = 409;
          result = { error: "Retirez la masse." };
        } else {
          persisted.calibration = stagedCalibration;
          stagedCalibration = null;
          persisted.revision++;
          state.configRevision = persisted.revision;
          writes++;
          state.calibrating = false;
          state.zeroCaptured = false;
          state.calibrationComplete = false;
          state.phase = "waiting";
          result = { configuration: persisted, state };
        }
      } else if (path === "resume") {
        state.phase = "filling";
        state.fault = "";
        state.canResume = false;
        result = state;
      } else if (path === "motor-test/start") {
        assert.equal(state.motorTestAvailable, true);
        const expected = pumpWiring
          ? { pump: 1, direction: "reverse", pwm: persisted.pumps[0].pwm }
          : { pump: 2, direction: "reverse", pwm: 130 };
        assert.deepEqual(body, expected);
        state.motorTestAvailable = false;
        state.phase = "motor-test";
        state.motorTest = { ...body, remainingMs: 890 };
        state.motorStates[body.pump - 1] = body;
        result = state;
      } else if (path === "motor-test/stop") {
        const pump = state.motorTest.pump;
        state.motorTest = null;
        state.motorTestAvailable = true;
        state.phase = "waiting";
        state.motorStates[pump - 1] = { pump, direction: "stopped", pwm: 0 };
        result = state;
      } else if (path === "manual/dose") {
        const recipe = { ...persisted.recipes[0], ingredients: [body] };
        state.queue = [{ id: manualOrderId++, name: "Dosage manuel", manual: true, recipe }];
        state.phase = "filling";
        state.manualAvailable = false;
        state.manualRecipeAvailable = false;
        state.manualRecipeOrderId = 0;
        state.manualDoseMass = { 1: 0.8, 5: 4.7, 20: 7.5 }[body.grams];
        state.mass = state.measuredMass =
          state.manualDoseMass + state.manualMasses.reduce((sum, item) => sum + item.grams, 0);
        state.motorStates = [
          { pump: persisted.liquids[body.liquid].pump, direction: "forward", pwm: 120 },
        ];
        result = state;
      } else if (path === "manual/finish") {
        assert.equal(body.orderId, state.queue[0].id);
        state.phase = "ready";
        state.manualAvailable = true;
        const { liquid } = state.queue[0].recipe.ingredients[0];
        const previous = state.manualMasses.find((item) => item.liquid === liquid);
        if (previous) {
          previous.grams += state.manualDoseMass;
        } else {
          state.manualMasses.push({ liquid, grams: state.manualDoseMass });
        }
        state.manualDoseMass = null;
        state.manualRecipeOrderId = body.orderId;
        state.returns = [{ pump: state.motorStates[0].pump, remainingMs: 10000 }];
        state.motorStates = [{ pump: state.motorStates[0].pump, direction: "reverse", pwm: 120 }];
        result = state;
      } else if (path === "manual/recipe") {
        assert.equal(body.orderId, state.manualRecipeOrderId);
        assert.equal(body.name, "Cocktail mesuré");
        assert.equal(state.manualRecipeAvailable, true);
        const recipe = {
          ...persisted.recipes[0],
          id: "manuel-test",
          name: body.name,
          ingredients: copy(body.ingredients),
        };
        persisted.recipes.push(recipe);
        persisted.revision++;
        state.configRevision = persisted.revision;
        result = { configuration: persisted, state };
      } else if (/^orders\/\d+\/cancel$/.test(path)) {
        const orderId = Number(path.split("/")[1]);
        const index = state.queue.findIndex((order) => order.id === orderId);
        if (index < 0 || (index === 0 && state.phase !== "waiting" && !state.calibrating)) {
          status = 409;
          result = { error: "Cette commande ne peut plus être annulée." };
        } else {
          state.queue.splice(index, 1);
          if (index === 0 && state.phase === "waiting") {
            state.phase = "returning";
            state.returningAfterCancellation = true;
            state.returnRemainingMs = 10000;
            state.returns = persisted.pumps.map(({ number }) => ({
              pump: number,
              remainingMs: 10000,
            }));
          }
          result = { cancelled: true, state };
        }
      } else if (path === "orders") {
        const recipe = persisted.recipes.find((item) => item.id === body.recipeId);
        const order = { id: state.queue.length + 1, ...body, recipe: copy(recipe) };
        state.queue.push(order);
        result = { order, state };
      } else {
        throw new Error("Unexpected API route " + path);
      }
      return { status, ok: status === 200, json: async () => copy(result) };
    },
  };
  const device = await open({ station });
  assert.equal(device.$("#firmware-version").hidden, false);
  assert.equal(device.$("#firmware-version-value").textContent, "v0.8.9");
  assert.equal(device.$("#simulation-controls").hidden, true);
  assert.equal(device.$("#queue-count").textContent, "0", "No fake orders on device");
  state.calibrationRequired = false;
  state.queue = [
    { id: 101, name: "Alex", recipe: copy(persisted.recipes[0]), clientId: "another-client" },
    { id: 102, name: "Camille", recipe: copy(persisted.recipes[1]), clientId: "another-client" },
  ];
  await device.tick();
  assert.equal(device.$("#queue-list .you-badge"), null);
  assert.equal(device.$('#queue-list [data-cancel="101"]').textContent, "Annuler");
  state.phase = "filling";
  await device.click("#cancel-waiting-order");
  assert.match(device.$("#toast").textContent, /ne peut plus être annulée/);
  assert.equal(device.$("#queue-count").textContent, "2");
  await device.tick();
  assert.equal(device.$("#cancel-waiting-order").hidden, true);
  assert.equal(device.$('#queue-list [data-cancel="101"]'), null);
  state.phase = "waiting";
  await device.tick();
  await device.click('#queue-list [data-cancel="101"]');
  assert.match(device.$("#live-summary").textContent, /Retour bouteille.*10 s/);
  assert.match(device.$("#station-description").textContent, /ramènent le liquide/);
  assert.equal(device.$("#cancel-waiting-order").hidden, true);
  state.phase = "waiting";
  state.returningAfterCancellation = false;
  state.returnRemainingMs = 0;
  state.returns = [];
  await device.tick();
  assert.match(device.$("#station-description").textContent, /Camille.*posez un verre vide/);
  await device.click("#cancel-waiting-order");
  assert.equal(device.$("#queue-count").textContent, "0");
  assert.equal(state.served, 0);
  assert.match(device.$("#logs-list li").textContent, /Commande #102.*Commande annulée/);
  state = initial();
  state.motorTestAvailable = false;
  state.motorStates = persisted.pumps.map(({ number }) => ({
    pump: number,
    direction: "stopped",
    pwm: 0,
  }));
  await device.tick();
  await device.click("#tab-motors");
  assert.equal(device.$("#panel-motors").hidden, false);
  assert.equal(device.$('[data-motor-test="forward"]').disabled, true);
  state.motorTestAvailable = true;
  await device.tick();
  device.change("#motor-test-pump", "2");
  assert.equal(device.$("#motor-test-pwm").valueAsNumber, persisted.pumps[1].pwm);
  device.fill("#motor-test-pwm", "130");
  await device.click('[data-motor-test="reverse"]');
  assert.match(device.$("#motor-test-status").textContent, /P2.*PWM 130/);
  assert.equal(device.$('[data-motor-test="forward"]').disabled, true);
  assert.match(device.$('[data-test-pump="2"]').lastElementChild.textContent, /IN2 · GPIO14 = 130/);
  assert.equal(device.$("#motor-test-stop").disabled, false);
  assert.match(device.$("#logs-list li").textContent, /Pompe 2.*essai sens inverse.*130/);
  await device.click("#motor-test-stop");
  assert.match(device.$('[data-test-pump="2"]').lastElementChild.textContent, /IN2 · GPIO14 = 0/);
  assert.equal(device.$("#motor-test-stop").disabled, true);
  assert.equal(device.$("#motor-test-pwm").value, "130");
  assert.equal(writes, 0, "Les essais ne modifient pas les réglages");
  state = initial();
  await device.tick();
  await device.click("#tab-drinks");
  await device.click("#new-drink");
  device.fill("#drink-existing", "Sauvegarde ESP32");
  device.change("#drink-pump", "1");
  await device.click("#drink-in-cupboard");
  assert.equal(device.$("#drink-return-to-bottle").checked, true);
  await device.submit("#drink-form");
  assert.equal(writes, 1);
  assert.ok(
    Object.values(persisted.liquids).some(
      (item) => item.name === "Sauvegarde ESP32" && item.inCupboard,
    ),
  );
  assert.equal(persisted.pumps[0].returnToBottle, true);
  rejectSave = true;
  await device.click('[data-configure-pump="1"]');
  assert.equal(device.$("#drink-return-to-bottle").checked, true);
  await device.click("#drink-return-to-bottle");
  await device.submit("#drink-form");
  assert.match(device.$("#drink-feedback").textContent, /Rechargez/);
  await device.click("#drink-cancel");
  await device.click('[data-configure-pump="1"]');
  assert.equal(
    device.$("#drink-return-to-bottle").checked,
    true,
    "Failed write restores the return option",
  );
  await device.click("#drink-cancel");
  await device.click("#new-drink");
  device.fill("#drink-existing", "Non sauvegardé");
  await device.submit("#drink-form");
  assert.match(device.$("#drink-feedback").textContent, /Rechargez/);
  assert.equal(device.$("#ingredient-count").textContent, "73");
  assert.ok(!Object.values(persisted.liquids).some((item) => item.name === "Non sauvegardé"));
  await device.click("#drink-cancel");
  rejectSave = false;
  await device.click("#tab-scale");
  state.phase = "fault";
  await device.tick();
  assert.equal(device.$("#start-calibration").disabled, false);
  device.fill("#calibration-reference", "500");
  await device.click("#start-calibration");
  state.sensorReady = false;
  state.calibrationDiagnostic = {
    message: "Aucune mesure récente du HX711.",
    samples: 0,
    requiredSamples: 12,
    canCaptureZero: false,
  };
  state.calibrationEvents = [
    { id: 1, message: state.calibrationDiagnostic.message, incident: true },
  ];
  await device.tick(2);
  assert.equal(device.$("#zero-step").getAttribute("aria-current"), "step");
  assert.equal(device.$("#capture-zero").disabled, true);
  assert.match(device.$("#calibration-signal").textContent, /HX711/);
  assert.equal(device.$("#cancel-calibration").disabled, false);
  await device.click("#cancel-calibration");
  assert.equal(device.$("#cancel-calibration").hidden, true);
  assert.match(device.$("#calibration-feedback").textContent, /Réarmez/);
  await device.click("#nav-logs");
  assert.equal(
    [...device.dom.window.document.querySelectorAll("#logs-list li")].filter((row) =>
      row.textContent.includes("Aucune mesure récente du HX711"),
    ).length,
    1,
  );
  assert.equal(writes, 1, "Annuler avant la capture ne modifie pas la configuration");
  state = initial();
  await device.tick();
  await device.click("#tab-scale");
  device.fill("#calibration-reference", "500");
  await device.click("#start-calibration");
  await device.click("#capture-zero");
  assert.equal(device.$("#reference-step").getAttribute("aria-current"), "step");
  state.measuredMass = state.grossMass = 500;
  await device.tick();
  assert.equal(device.$("#reference-controls").hidden, true);
  await device.click("#capture-reference");
  assert.equal(persisted.calibration.referenceGrams, 200);
  assert.equal(writes, 1, "Reference capture is provisional");
  state.measuredMass = state.grossMass = 0;
  await device.tick();
  assert.equal(device.$("#finish-step").getAttribute("aria-current"), "step");
  await device.click("#finish-calibration");
  assert.equal(persisted.calibration.referenceGrams, 500);
  assert.equal(writes, 2, "One persistent calibration write");
  device.fill("#mass-tolerance", "0.65");
  await device.submit("#mass-tolerance-form");
  assert.equal(persisted.massToleranceGrams, 0.65);
  assert.equal(writes, 3, "One persistent tolerance write");
  await device.click("#nav-logs");
  assert.match(device.$("#logs-source").textContent, /ESP32/);
  state.queue = [{ id: 1, name: "Alex", recipe: copy(persisted.recipes[0]) }];
  state.glass = true;
  state.phase = "stabilizing";
  await device.tick();
  state.phase = "filling";
  state.glassTare = 47;
  state.motorStates = [{ pump: 2, direction: "forward", pwm: 120 }];
  await device.tick();
  assert.match(device.$("#logs-list").textContent, /Tare du verre effectuée.*47,0 g/);
  assert.match(device.$("#logs-list").textContent, /Pompe 2.*commande de dosage active/);
  state.motorStates = [{ pump: 2, direction: "reverse", pwm: 120 }];
  await device.tick();
  assert.match(device.$("#logs-list").textContent, /Pompe 2.*commande de retour bouteille/);
  state.phase = "fault";
  state.fault = "Capteur débranché ou saturé.";
  state.motorStates = [{ pump: 2, direction: "stopped", pwm: 0 }];
  await device.tick(2);
  assert.ok(device.$("#logs-list .log-incident").textContent.includes(state.fault));
  assert.match(device.$("#logs-list").textContent, /Pompe 2.*commande arrêtée/);
  const incidentsBeforeDisconnect = device.dom.window.document.querySelectorAll(
    "#logs-list .log-incident",
  ).length;
  failState = true;
  await device.tick(2);
  assert.equal(
    device.dom.window.document.querySelectorAll("#logs-list .log-incident").length,
    incidentsBeforeDisconnect + 1,
  );
  failState = false;
  await device.tick();
  assert.match(device.$("#logs-list li").textContent, /Connexion à l’ESP32 rétablie/);
  state.fault = "Le poids ne progresse plus.";
  state.canResume = true;
  await device.tick();
  await device.click("#nav-live");
  assert.equal(device.$("#resume-service").hidden, false);
  await device.click("#resume-service");
  assert.equal(device.$("#resume-service").hidden, true);
  state.doseWarnings = [{ id: 1, orderId: 1, pump: 2, mass: 21, target: 20 }];
  await device.tick(2);
  await device.click("#nav-logs");
  const logged = [...device.dom.window.document.querySelectorAll("#logs-list li")];
  assert.equal(logged.filter((row) => row.textContent.includes("dépassement de dose")).length, 1);
  assert.match(device.$("#logs-list").textContent, /21,0 g versés pour 20,0 g/);
  state.lastInterruption = { orderId: 1, mass: 21 };
  state.queue = [];
  state.glass = false;
  state.phase = "waiting";
  await device.tick(2);
  assert.match(device.$("#logs-list li").textContent, /Commande #1 abandonnée.*21,0 g/);
  assert.match(device.$("#toast").textContent, /la file a avancé/);
  state = {
    ...initial(),
    calibrationRequired: false,
    glass: true,
    glassTare: 55,
    manualAvailable: true,
  };
  await device.tick();
  await device.click("#nav-manual");
  assert.equal(device.$("#manual").hidden, false);
  const firstLiquid = Object.keys(persisted.liquids).find((id) => persisted.liquids[id].pump === 1);
  const firstPump = '[data-manual-pump="1"]';
  const startFirst = firstPump + ' [data-grams="20"]';
  const stopFirst = firstPump + " .manual-pump-stop";
  const startSecond = '[data-manual-pump="2"] [data-grams="5"]';
  const stopSecond = '[data-manual-pump="2"] .manual-pump-stop';
  assert.equal(
    device.$(firstPump + " .manual-pump-name").textContent,
    persisted.liquids[firstLiquid].name,
  );
  assert.equal(device.$(startFirst).textContent, "+20 g");
  assert.equal(device.$(firstPump + ' [data-grams="1"]').textContent, "+1 g");
  assert.equal(device.$(startSecond).textContent, "+5 g");
  assert.equal(device.$(stopFirst).textContent, "−");
  assert.equal(device.$(startFirst).disabled, false);
  assert.equal(device.$(stopFirst).disabled, true);
  assert.equal(device.$("#manual-live-tare").textContent, "55,0 g");
  assert.equal(device.$('#manual-circuit svg [id="circuit-title"]'), null);
  assert.equal(device.$("#manual-grams"), null);
  assert.equal(device.$("#manual-save").disabled, true);
  await device.click(startFirst);
  assert.deepEqual(state.queue[0].recipe.ingredients[0], { liquid: firstLiquid, grams: 20 });
  assert.equal(device.$(startSecond).disabled, true);
  assert.equal(device.$(stopSecond).disabled, true);
  assert.equal(device.$(stopFirst).disabled, false);
  assert.equal(device.$("#manual-live-mass").textContent, "7,5");
  assert.equal(device.$(firstPump + " .manual-pump-mass").textContent, "7,5 g");
  assert.equal(device.$('#manual-circuit [data-pump="1"]').dataset.direction, "forward");
  await device.click(stopFirst);
  assert.equal(device.$(stopFirst).disabled, true);
  assert.equal(device.$(startSecond).disabled, false);
  assert.equal(device.$(firstPump + " .manual-pump-mass").textContent, "7,5 g");
  assert.equal(device.$('#manual-circuit [data-pump="1"]').dataset.direction, "reverse");
  assert.equal(device.$("#manual-save").disabled, true, "Le retour bouteille est encore actif");
  const secondLiquid = Object.keys(persisted.liquids).find(
    (id) => persisted.liquids[id].pump === 2,
  );
  const circuitSecond = '#manual-circuit [data-pump="2"]';
  const activateSecond = (event) => device.$(circuitSecond).dispatchEvent(event);
  activateSecond(new device.dom.window.MouseEvent("click", { bubbles: true }));
  await settle();
  assert.deepEqual(state.queue[0].recipe.ingredients[0], { liquid: secondLiquid, grams: 1 });
  await device.click(stopSecond);
  await device.click(startSecond);
  assert.deepEqual(state.queue[0].recipe.ingredients[0], { liquid: secondLiquid, grams: 5 });
  await device.click(stopSecond);
  state.returns = [];
  state.manualRecipeAvailable = true;
  await device.tick();
  await device.click("#manual-save");
  assert.equal(device.$("#manual-save-dialog").open, true);
  const firstMass = `#manual-recipe-ingredients [data-liquid="${firstLiquid}"]`;
  const secondMass = `#manual-recipe-ingredients [data-liquid="${secondLiquid}"]`;
  assert.equal(device.$(firstMass).valueAsNumber, 7.5);
  assert.equal(device.$(secondMass).valueAsNumber, 5.5);
  device.fill(firstMass, "8.2");
  device.fill("#manual-recipe-name", "Cocktail mesuré");
  await device.submit("#manual-save-form");
  assert.equal(device.$("#manual-save-dialog").open, false);
  assert.deepEqual(persisted.recipes.at(-1).ingredients, [
    { liquid: firstLiquid, grams: 8.2 },
    { liquid: secondLiquid, grams: 5.5 },
  ]);
  assert.equal(device.$("#manual-saved-recipes").hidden, false);
  await device.click("#tab-recipes");
  assert.match(device.$("#admin-recipe-list").textContent, /Cocktail mesuré/);
  await device.click("#nav-manual");
  failState = true;
  await device.tick();
  assert.equal(device.$(startFirst).disabled, true);
  assert.equal(device.$("#manual-live-mass").textContent, "—");
  assert.equal(device.$('#manual-circuit [data-pump="1"]').dataset.direction, "unknown");
  failState = false;
  state = initial();
  firmwareVersion = undefined;
  const rebooted = await open({ station });
  assert.equal(rebooted.$("#firmware-version-value").textContent, "version inconnue");
  await rebooted.click("#tab-recipes");
  assert.match(rebooted.$("#admin-recipe-list").textContent, /Cocktail mesuré/);
  await rebooted.click("#tab-drinks");
  await rebooted.click("#tab-scale");
  assert.equal(rebooted.$("#mass-tolerance").value, "0.65");
  assert.equal(
    rebooted.$("#calibration-reference").value,
    "500",
    "Settings read from device after simulated reboot",
  );
  await rebooted.click("#tab-drinks");
  await rebooted.click('[data-configure-pump="1"]');
  assert.equal(
    rebooted.$("#drink-return-to-bottle").checked,
    true,
    "Return option read from ESP32 after reload",
  );
  await rebooted.click("#drink-cancel");
  await rebooted.click("#nav-live");
  state.queue = [{ id: 1, name: "Alex", recipeId: "java", recipe: copy(persisted.recipes[0]) }];
  state.phase = "ready";
  state.returns = [{ pump: 1, remainingMs: 3700 }];
  state.ingredientIndex = 0;
  state.mass = state.measuredMass = 9.3;
  state.grossMass = 64.3;
  state.glass = true;
  state.returnRemainingMs = 3700;
  state.glassTare = 55;
  state.motorStates = [
    { pump: 1, direction: "reverse", pwm: 180 },
    { pump: 2, direction: "stopped", pwm: 0 },
  ];
  await rebooted.tick();
  assert.match(rebooted.$("#live-summary").textContent, /Boisson prête/);
  assert.equal(rebooted.$("#live-mass").textContent, "9,3 g");
  assert.match(rebooted.$("#pump-status").textContent, /P1 \(4 s\)/);
  assert.equal(rebooted.$("#live-tare").textContent, "55,0 g");
  assert.equal(rebooted.$('[data-pump="1"]').dataset.direction, "reverse");
  state.phase = "filling";
  state.motorStates = [
    { pump: 1, direction: "reverse", pwm: 180 },
    { pump: 2, direction: "forward", pwm: 200 },
  ];
  state.priming = true;
  state.returnRemainingMs = 0;
  state.returns = [];
  await rebooted.tick();
  assert.match(rebooted.$("#pump-status").textContent, /amorçage du tuyau/);
  assert.equal(
    rebooted.$("#live-mass").textContent,
    "9,3 g",
    "Priming never invents measured mass",
  );

  assert.equal(rebooted.$('[data-pump="2"]').dataset.direction, "forward");
  state.phase = "fault";
  await rebooted.tick();
  assert.equal(rebooted.$('[data-pump="1"]').dataset.direction, "stopped");
  assert.equal(rebooted.$('[data-pump="2"]').dataset.direction, "stopped");
  const returnSettings = new BarConfiguration().snapshot();
  returnSettings.pumps[0].returnToBottle = true;
  returnSettings.recipes = [
    { ...returnSettings.recipes[0], ingredients: [{ liquid: "orange", grams: 3 }] },
  ];
  const returning = await open({ saved: JSON.stringify(returnSettings) });
  await returning.click("#place-glass");
  await returning.tick();
  assert.match(returning.$("#live-summary").textContent, /Boisson prête/);
  assert.match(returning.$("#pump-status").textContent, /P1 \(10 s\)/);
  assert.equal(returning.$("#live-mass").textContent, "3,0 g");
  await returning.click("#remove-glass");
  assert.match(returning.$("#pump-status").textContent, /Retours bouteille/);
  assert.equal(returning.$("#live-tare").textContent, "— g");
  await returning.tick(101);
  assert.doesNotMatch(returning.$("#pump-status").textContent, /Retours bouteille/);
  const prioritySettings = new BarConfiguration().snapshot();
  prioritySettings.liquids.gin.inCupboard = true; // Le placard seul ne rend pas une boisson réalisable par les pompes.
  prioritySettings.recipes = Array.from({ length: 8 }, (_, index) => ({
    ...prioritySettings.recipes[0],
    id: "priority-" + index,
    name: index === 7 ? "Boisson 7 aux épices" : "Boisson " + index,
    description: index === 6 ? "Mélanger avec des épices." : "",
    family: index < 4 ? "bdd" : "fizz",
    ingredients: [{ liquid: index < 6 ? "gin" : "tonic", grams: 60 }],
  }));
  const priority = await open({ saved: JSON.stringify(prioritySettings) });
  const displayed = () =>
    [...priority.dom.window.document.querySelectorAll(".recipe-image-button")].map(
      (button) => button.dataset.add,
    );
  assert.deepEqual(displayed(), [
    "priority-6",
    "priority-7",
    "priority-0",
    "priority-1",
    "priority-2",
    "priority-3",
  ]);
  priority.change("#catalog-category", "fizz");
  assert.deepEqual(displayed(), ["priority-6", "priority-7", "priority-4", "priority-5"]);
  priority.fill("#catalog-search", "Boisson");
  assert.deepEqual(displayed().slice(0, 2), ["priority-6", "priority-7"]);
  priority.fill("#catalog-search", "  ÉPICES ");
  assert.deepEqual(displayed(), ["priority-7", "priority-6"]);
  await priority.click("#tab-recipes");
  priority.fill("#admin-recipe-search", "épices");
  assert.deepEqual(
    [...priority.dom.window.document.querySelectorAll("[data-edit-recipe]")].map(
      (button) => button.dataset.editRecipe,
    ),
    ["priority-7", "priority-6"],
  );
  await priority.click("#nav-menu");
  priority.fill("#catalog-search", "");
  priority.change("#catalog-category", "all");
  await priority.click("#catalog-next");
  assert.deepEqual(displayed(), ["priority-4", "priority-5"]);
  await priority.click("#tab-drinks");
  await priority.click('[data-configure-pump="3"]');
  priority.change("#drink-existing", "Gin");
  await priority.submit("#drink-form");
  await priority.click("#nav-menu");
  assert.equal(priority.$("#catalog-page").textContent, "1 / 2");
  assert.deepEqual(displayed(), [
    "priority-0",
    "priority-1",
    "priority-2",
    "priority-3",
    "priority-4",
    "priority-5",
  ]);
  assert.ok(
    [...priority.dom.window.document.querySelectorAll(".recipe-image-button")].every(
      (button) => !button.disabled,
    ),
  );
  assert.deepEqual(
    JSON.parse(priority.saved()).recipes.map((recipe) => recipe.id),
    prioritySettings.recipes.map((recipe) => recipe.id),
    "Display order does not rewrite saved recipes",
  );
  pumpWiring = true;
  state = initial();
  state.motorStates = persisted.pumps.map(({ number }) => ({
    pump: number,
    direction: "stopped",
    pwm: 0,
  }));
  const wired = await open({ station, url: "https://cocktail.test/#moteurs" });
  assert.equal(wired.$("#panel-motors").hidden, false, "L’ancien lien ouvre Configuration");
  wired.change("#wiring-driver", "l298n");
  wired.change("#wiring-enable", "16");
  assert.ok(wired.$('[data-motor-test="forward"]').disabled);
  await wired.submit("#wiring-form");
  assert.deepEqual(persisted.pumps[0].wiring, {
    driver: "l298n",
    in1: 25,
    in2: 26,
    channel: "A",
    enable: 16,
  });
  await wired.click('[data-motor-test="reverse"]');
  const signals = [...wired.$('[data-test-pump="1"]').lastElementChild.children];
  assert.equal(signals[1].textContent, "IN2 · GPIO26 = 1");
  assert.equal(signals[2].textContent, `ENA · GPIO16 = ${persisted.pumps[0].pwm}`);
  await wired.click("#motor-test-stop");
  for (const item of [app, restored, blocked, device, rebooted, returning, priority, wired]) {
    item.dom.window.close();
  }
  console.log(
    "PASS: cupboard state, dynamic pumps and stable numbering, illustration selector and card rendering, migration,  exported UI, 72 ingredients, BdD search/paging, merged pump form, categories, ingredient picker, configurable calibration, persistence ACK/rollback, device reload, live, DOM order, CSS.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
