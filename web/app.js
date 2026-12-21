import { circuitState, setupStationCircuit } from "./station-circuit.js";
import { stationPresentation } from "./station-view.js";
import { carlosRecipe, searchRecipes, totalMass } from "./recipes.js";
import { drinkIllustration } from "./illustrations.js";
import { Dispenser } from "./simulator.js";
import { BarConfiguration, STORAGE_KEY } from "./configuration.js";
import { setupAdmin } from "./admin.js";
import { connectStation, RemoteDispenser } from "./api.js";
import { setupStationLogs } from "./logs.js";
import { setupManualDose } from "./manual.js";
import { setupMotorTest } from "./motor-test.js";
import { setupMotorWiring } from "./motor-wiring.js";

async function startApplication() {
  const $ = (selector) => document.querySelector(selector);
  const escapeHtml = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
    );
  const formatMass = (value) =>
    Number.isFinite(value)
      ? value.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })
      : "—";
  const renderCircuit = setupStationCircuit({
    root: $("#station-circuit"),
    escapeHtml,
    formatMass,
  });
  const renderManualCircuit = setupStationCircuit({
    root: $("#manual-circuit"),
    idPrefix: "manual-",
    selectable: true,
    escapeHtml,
    formatMass,
  });
  let toastTimer,
    selectedRecipe,
    interrupted = false,
    seeding = false,
    cancellingOrder = false,
    page = 0;
  const notifications = [];
  const carlosAudio = $("#carlos-audio");
  function updateCarlosButton() {
    const button = $("#play-carlos");
    if (button) {
      button.textContent = carlosAudio.paused ? "▶ Lecture" : "⏸ Pause";
    }
  }
  for (const event of ["play", "pause", "ended"]) {
    carlosAudio.addEventListener(event, updateCarlosButton);
  }
  function showToast(message, warning = false) {
    clearTimeout(toastTimer);
    $("#toast").textContent = message;
    $("#toast").classList.toggle("warning", warning);
    $("#toast").hidden = false;
    toastTimer = setTimeout(() => {
      $("#toast").hidden = true;
    }, 6500);
  }
  const api = await connectStation();
  if (api) {
    $("#firmware-version-value").textContent =
      typeof api.firmwareVersion === "string" && api.firmwareVersion
        ? `v${api.firmwareVersion}`
        : "version inconnue";
    $("#firmware-version").hidden = false;
  }
  let saved, clientId;
  try {
    saved = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ||
        localStorage.getItem("code-cocktails.config.v2") ||
        localStorage.getItem("code-cocktails.config.v1") ||
        "null",
    );
    clientId = localStorage.getItem("code-cocktails.client");
  } catch {
    saved = null;
  }
  clientId ||= `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    localStorage.setItem("code-cocktails.client", clientId);
  } catch {
    /* L’identifiant reste valable pour cette page. */
  }
  let configuration;
  try {
    configuration = new BarConfiguration(api ? await api.loadConfiguration() : saved);
  } catch (error) {
    if (api) {
      throw error;
    }
    configuration = new BarConfiguration();
    showToast("Les réglages sauvegardés sont invalides. Le catalogue initial a été chargé.", true);
  }
  if (configuration.catalogUpdatePending) {
    showToast("Le catalogue est plein. Libérez une place pour ajouter Python Colada.", true);
  }
  const logs = setupStationLogs(configuration, formatMass);
  if (api) {
    $("#logs-source").textContent = "Événements observés depuis l’ESP32 pendant cette session.";
  }
  async function saveConfiguration(next) {
    const snapshot = next ?? configuration.snapshot();
    if (api) {
      configuration.replace(await api.saveConfiguration(snapshot));
    } else {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
      } catch {
        throw new Error("Enregistrement impossible : le stockage est indisponible.");
      }
      if (next) {
        configuration.replace(next);
      }
    }
  }
  async function reloadConfiguration() {
    if (api) {
      configuration.replace(await api.loadConfiguration());
    } else {
      const value = localStorage.getItem(STORAGE_KEY);
      if (value) {
        configuration.replace(JSON.parse(value));
      }
    }
  }
  function notify(message) {
    notifications.unshift(message);
    notifications.splice(20);
    $("#notification-list").replaceChildren(
      ...notifications.map((text) => {
        const li = document.createElement("li");
        li.textContent = text;
        return li;
      }),
    );
    $("#notification-dot").hidden = !$("#notification-panel").hidden;
    showToast(message);
  }
  function onMachineEvent(type, order, details) {
    logs.onEvent(type, order, details);
    if (seeding) {
      return;
    }
    if (type === "turn" && !order.manual) {
      notify(
        `${order.name}, c’est votre tour ! Posez un verre vide pour votre ${order.recipe.name}.`,
      );
    }
    if (type === "ready" && !order.manual) {
      notify(`${order.name}, votre ${order.recipe.name} est prêt !`);
    }
    if (type === "interrupted" || type === "abandoned") {
      interrupted = true;
      showToast("Verre retiré. La préparation a été abandonnée et la file a avancé.", true);
    }
    if (type === "fault") {
      showToast(machine.fault || "Préparation arrêtée. Vérifiez la station.", true);
    }
  }
  const machine = api
    ? new RemoteDispenser(api, configuration, clientId, onMachineEvent, logs.onEvent)
    : new Dispenser(onMachineEvent, configuration);
  if (api) {
    try {
      await machine.refresh();
    } catch {
      /* La prochaine lecture retentera la connexion. */
    }
  }
  const renderManual = setupManualDose({
    machine,
    configuration,
    formatMass,
    onChange: renderStation,
    onRecipeSaved: renderRecipes,
  });
  const renderMotorTest = setupMotorTest({ machine, configuration, escapeHtml, onChange: render });
  const renderMotorWiring = setupMotorWiring({
    machine,
    configuration,
    saveConfiguration,
    escapeHtml,
    onChange: render,
  });
  const admin = setupAdmin({
    machine,
    configuration,
    saveConfiguration,
    reloadConfiguration,
    onChange: () => {
      page = 0;
      renderRecipes();
      render();
    },
    escapeHtml,
    showToast,
    formatMass,
    logCalibration: (message, incident) => logs.write(`Étalonnage · ${message}`, null, incident),
  });
  $(".demo-badge").textContent = api ? "ESP32 connecté" : "Démo";
  $("#simulation-controls").hidden = Boolean(api);
  $("#demo-note").hidden = Boolean(api);
  $("#reset-demo").hidden = Boolean(api);
  $("#hardware-controls").hidden = !api;
  $("#gross-reading").hidden = !api;
  function renderRecipes() {
    const filter = $("#catalog-category").value || "all";
    $("#catalog-category").innerHTML =
      '<option value="all">Toutes les catégories</option>' +
      configuration.categories
        .map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`)
        .join("");
    $("#catalog-category").value = configuration.categories.some((item) => item.id === filter)
      ? filter
      : "all";
    const category = $("#catalog-category").value;
    const eligible = configuration.recipes
      .filter((recipe) => category === "all" || recipe.family === category)
      .sort(
        (a, b) =>
          Number(configuration.unavailable(a).length > 0) -
          Number(configuration.unavailable(b).length > 0),
      );
    const query = $("#catalog-search").value;
    const list = searchRecipes(eligible, query);
    const carlosIndex =
      category === "all" && !query.trim()
        ? list.findIndex((recipe) => recipe.id === carlosRecipe.id)
        : -1;
    const firstPageSize = carlosIndex >= 0 ? Math.min(6, list.length - 1) : 6;
    if (carlosIndex >= 0) {
      const [carlos] = list.splice(carlosIndex, 1);
      list.splice(firstPageSize, 0, carlos);
    }
    const pages = 1 + Math.max(0, Math.ceil((list.length - firstPageSize) / 6));
    page = Math.min(page, pages - 1);
    const start = page === 0 ? 0 : firstPageSize + (page - 1) * 6;
    $("#recipe-count").textContent = `${list.length} recettes`;
    $("#recipe-grid").innerHTML = list
      .slice(start, page === 0 ? firstPageSize : start + 6)
      .map((recipe) => {
        const unavailable = configuration.unavailable(recipe);
        const player =
          recipe.id === carlosRecipe.id
            ? '<button id="play-carlos" class="recipe-details" type="button"></button>'
            : "";
        return `<article class="recipe-card ${recipe.color}"><button type="button" class="drink-art recipe-image-button" data-add="${recipe.id}" aria-label="Ajouter ${escapeHtml(recipe.name)} à la file en cliquant sur son illustration" ${unavailable.length ? "disabled" : ""}><span class="recipe-code">.${escapeHtml(recipe.code)}</span>${drinkIllustration(recipe)}<span class="recipe-tag">${escapeHtml(configuration.categories.find((category) => category.id === recipe.family)?.name || "")}</span></button><div class="recipe-body"><div class="recipe-title-row"><h3>${escapeHtml(recipe.name)}</h3><span class="mass-tag">${totalMass(recipe)} g</span></div><p>${escapeHtml(recipe.description)}</p><div class="ingredients-summary">${recipe.ingredients.map((item) => `<span>${escapeHtml(configuration.liquids[item.liquid].name)} · ${item.grams} g</span>`).join("")}</div>${unavailable.length ? `<p class="unavailable-note">${unavailable.length} ingrédient${unavailable.length > 1 ? "s" : ""} à affecter à une pompe</p>` : ""}<div class="recipe-actions"><button class="add-button" data-add="${recipe.id}" aria-label="Ajouter ${escapeHtml(recipe.name)} à la file" ${unavailable.length ? "disabled" : ""}>Ajouter à la file <span>＋</span></button><button class="recipe-details" data-details="${recipe.id}">Recette</button>${player}</div></div></article>`;
      })
      .join("");
    updateCarlosButton();
    $("#catalog-page").textContent = `${page + 1} / ${pages}`;
    $("#catalog-prev").disabled = page === 0;
    $("#catalog-next").disabled = page >= pages - 1;
  }
  function waitingOrderId() {
    const order = machine.current;
    return order && !order.manual && !machine.calibrating && machine.phase === "waiting"
      ? order.id
      : null;
  }
  function canSendCancellation() {
    return !cancellingOrder && (!machine.remote || machine.connected);
  }
  function renderQueue() {
    const awaitingGlass = waitingOrderId();
    $("#queue-count").textContent = $("#nav-count").textContent = machine.queue.length;
    $("#served-count").textContent =
      `${machine.served} boisson${machine.served > 1 ? "s" : ""} servie${machine.served > 1 ? "s" : ""}`;
    const queueHtml =
      machine.queue
        .map((order, index) => {
          const recipe = order.recipe;
          const status = index
            ? "En attente"
            : machine.calibrating
              ? "Service suspendu"
              : {
                  waiting: "Verre attendu",
                  stabilizing: "Stabilisation",
                  filling: "En cours",
                  settling: "Vérification",
                  returning: "Retour bouteille",
                  ready: "À retirer",
                  fault: "Arrêtée",
                }[machine.phase] || "En attente";
          const cancellable = order.id === awaitingGlass || (index > 0 && order.mine);
          const cancelButton = cancellable
            ? `<button type="button" class="cancel-order" data-cancel="${order.id}" aria-label="Annuler la commande ${order.id} de ${escapeHtml(order.name)}"${canSendCancellation() ? "" : " disabled"}>Annuler</button>`
            : "";
          return `<li class="queue-item"><span class="queue-number">${String(index + 1).padStart(2, "0")}</span><div class="queue-avatar ${recipe.color}">${escapeHtml(recipe.code)}</div><div class="queue-info"><strong>${escapeHtml(order.name)} ${order.mine ? '<span class="you-badge">Vous</span>' : ""}</strong><p>${escapeHtml(recipe.name)} · #${String(order.id).padStart(3, "0")}</p></div><div class="queue-actions"><span class="queue-status">${status}</span>${cancelButton}</div></li>`;
        })
        .join("") || '<li class="empty-queue">La file est vide.<br>Choisissez votre boisson.</li>';
    if ($("#queue-list").innerHTML !== queueHtml) {
      $("#queue-list").innerHTML = queueHtml;
    }
  }
  function renderStation() {
    const recipe = machine.recipe,
      phase = machine.phase,
      target = recipe ? totalMass(recipe) : 0;
    const view = stationPresentation(machine, configuration);
    const circuit = circuitState(machine, configuration);
    $("#station-title").textContent = view.title;
    $("#station-description").textContent = view.description;
    $("#cancel-waiting-order").hidden = waitingOrderId() === null;
    $("#cancel-waiting-order").disabled = !canSendCancellation();
    $("#station-led").className = `station-state ${view.phase}`;
    $("#station-led").innerHTML = `<i></i> ${view.label}`;
    $("#current-mass").textContent = formatMass(machine.measuredMass);
    $("#live-mass").textContent = `${formatMass(machine.measuredMass)} g`;
    $("#live-summary").textContent = view.summary;
    $("#target-mass").textContent = target;
    $("#gross-mass").textContent = formatMass(machine.grossMass);
    $("#measurement-source").textContent = view.measurementSource;
    renderCircuit(machine, configuration, circuit);
    const progressMass = machine.current?.manual
      ? (machine.manualDoseMass ?? target)
      : machine.mass;
    $("#progress-fill").style.width =
      `${Math.max(0, Math.min(100, target ? (progressMass / target) * 100 : 0))}%`;
    $("#progress-track").setAttribute("aria-valuemax", target || 500);
    $("#progress-track").setAttribute(
      "aria-valuenow",
      Math.min(target || 500, Math.max(0, Math.round(progressMass))),
    );
    $("#pump-status").textContent = view.pumpStatus;
    $("#place-glass").disabled = view.placeDisabled;
    $("#remove-glass").disabled = !machine.glass;
    $("#remove-glass").textContent = view.removeLabel;
    $("#reset-demo").disabled = machine.calibrating;
    $("#reset-fault").hidden = phase !== "fault";
    $("#reset-fault").textContent = machine.current
      ? "Recommencer avec un verre vide"
      : "Réarmer la station";
    $("#resume-service").hidden = phase !== "fault" || !machine.canResume || !machine.connected;
    if (phase === "filling") {
      interrupted = false;
    }
    $("#interruption-message").hidden = !interrupted;
    $(".hero-tags>span").innerHTML = `<i class="status-dot"></i> ${view.heroLabel}`;
    if (machine.remote) {
      $(".demo-badge").textContent = view.deviceLabel;
    }
    admin.renderLive();
    renderManualCircuit(machine, configuration, circuit);
    renderManual(view, circuit);
    const wiringPending = renderMotorWiring(circuit.pumps);
    renderMotorTest(circuit.pumps, wiringPending);
  }
  function render() {
    renderQueue();
    renderStation();
  }
  async function addOrder(recipeId) {
    const input = $("#customer-name");
    if (!input.value.trim()) {
      showToast("Indiquez votre prénom.", true);
      input.focus();
      return;
    }
    try {
      const order = await machine.add(recipeId, input.value, true);
      showToast(`Commande #${order.id} ajoutée pour ${order.name}.`);
      render();
    } catch (error) {
      showToast(error.message, true);
    }
  }
  function seedDemo() {
    seeding = true;
    machine.reset();
    interrupted = false;
    const available = configuration.recipes.filter(
      (recipe) => !configuration.unavailable(recipe).length,
    );
    if (available[0]) {
      machine.add(available[0].id, "Alex");
    }
    if (available[1]) {
      machine.add(available[1].id, "Camille");
    }
    seeding = false;
    render();
  }
  $("#catalog-category").addEventListener("change", () => {
    page = 0;
    renderRecipes();
  });
  $("#catalog-search").addEventListener("input", () => {
    page = 0;
    renderRecipes();
  });
  $("#catalog-prev").addEventListener("click", () => {
    page--;
    renderRecipes();
    $("#menu").scrollIntoView?.({ block: "start" });
  });
  $("#catalog-next").addEventListener("click", () => {
    page++;
    renderRecipes();
    $("#menu").scrollIntoView?.({ block: "start" });
  });
  $("#recipe-grid").addEventListener("click", (event) => {
    if (event.target.closest("#play-carlos")) {
      if (carlosAudio.paused) {
        carlosAudio.play().catch(() => showToast("La lecture audio a échoué.", true));
      } else {
        carlosAudio.pause();
      }
      return;
    }
    const add = event.target.closest("[data-add]");
    if (add && !add.disabled) {
      addOrder(add.dataset.add);
    }
    const details = event.target.closest("[data-details]");
    if (!details) {
      return;
    }
    selectedRecipe = configuration.recipes.find((item) => item.id === details.dataset.details);
    $("#dialog-title").textContent = selectedRecipe.name;
    $("#dialog-total").textContent = `${totalMass(selectedRecipe)} g`;
    $("#dialog-preparation").textContent = selectedRecipe.description;
    $("#dialog-ingredients").innerHTML = selectedRecipe.ingredients
      .map(
        (item) =>
          `<li><span>${escapeHtml(configuration.liquids[item.liquid].name)}<small>${configuration.liquids[item.liquid].pump ? `POMPE ${configuration.liquids[item.liquid].pump}` : "EN RÉSERVE · AFFECTER UNE POMPE"}</small></span><strong>${item.grams} g</strong></li>`,
      )
      .join("");
    $("#dialog-add").disabled = configuration.unavailable(selectedRecipe).length > 0;
    $("#recipe-dialog").showModal();
  });
  $("#dialog-close").addEventListener("click", () => $("#recipe-dialog").close());
  $("#dialog-add").addEventListener("click", () => {
    $("#recipe-dialog").close();
    addOrder(selectedRecipe.id);
  });
  async function cancelOrder(id) {
    if (id === null || !canSendCancellation()) {
      return;
    }
    const order = machine.queue.find((item) => item.id === id);
    const wasHead = machine.current?.id === id;
    cancellingOrder = true;
    render();
    try {
      if (await machine.cancel(id)) {
        const message =
          wasHead && machine.returningAfterCancellation
            ? "Commande annulée. Retour bouteille lancé."
            : "Commande annulée.";
        logs.write(message, order);
        showToast(message);
      } else {
        showToast("Cette commande ne peut plus être annulée.", true);
      }
    } catch (error) {
      showToast(error.message, true);
    } finally {
      cancellingOrder = false;
      render();
    }
  }
  $("#queue-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-cancel]");
    if (button && !button.disabled) {
      cancelOrder(Number(button.dataset.cancel));
    }
  });
  $("#cancel-waiting-order").addEventListener("click", () => cancelOrder(waitingOrderId()));
  $("#place-glass").addEventListener("click", () => {
    try {
      if (machine.placeGlass()) {
        interrupted = false;
      }
      render();
    } catch (error) {
      showToast(error.message, true);
    }
  });
  $("#remove-glass").addEventListener("click", () => {
    machine.removeGlass();
    render();
  });
  $("#reset-demo").addEventListener("click", () => {
    if (!machine.calibrating) {
      seedDemo();
      logs.write("Station simulée réinitialisée.");
    }
  });
  for (const [id, action] of [
    ["emergency-stop", "emergencyStop"],
    ["reset-fault", "resetFault"],
    ["resume-service", "resume"],
  ]) {
    $("#" + id).addEventListener("click", async () => {
      try {
        await machine[action]();
        render();
      } catch (error) {
        showToast(error.message, true);
      }
    });
  }
  function closeNotifications() {
    $("#notification-panel").hidden = true;
    $("#notification-toggle").setAttribute("aria-expanded", "false");
  }
  $("#notification-toggle").addEventListener("click", () => {
    const panel = $("#notification-panel");
    panel.hidden = !panel.hidden;
    $("#notification-toggle").setAttribute("aria-expanded", String(!panel.hidden));
    $("#notification-dot").hidden = true;
  });
  $("#notification-close").addEventListener("click", closeNotifications);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeNotifications();
    }
  });
  let polling = false;
  setInterval(
    async () => {
      if (machine.remote) {
        if (polling) {
          return;
        }
        polling = true;
        try {
          await machine.refresh();
          if (
            machine.configRevision !== configuration.revision &&
            ($("#admin-main").hidden || !$("#panel-motors").hidden)
          ) {
            await reloadConfiguration();
            page = 0;
            renderRecipes();
          }
        } catch {
          /* Le dernier poids reste affiché avec l’état de déconnexion. */
        } finally {
          polling = false;
          render();
        }
      } else {
        machine.tick();
        render();
      }
    },
    machine.remote ? 250 : 100,
  );
  renderRecipes();
  if (!machine.remote) {
    seedDemo();
    logs.write("Station simulée démarrée.");
  } else {
    render();
  }
}
startApplication().catch((error) => {
  document.querySelector("#station-description").textContent = error.message;
  document.querySelector("#live-summary").textContent = "Connexion à la station impossible";
  document.querySelector("#place-glass").disabled = true;
});
