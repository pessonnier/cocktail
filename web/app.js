import { totalMass } from "./recipes.js";
import { drinkIllustration } from "./illustrations.js";
import { Dispenser } from "./simulator.js";
import { BarConfiguration, STORAGE_KEY } from "./configuration.js";
import { setupAdmin } from "./admin.js";
import { connectStation, RemoteDispenser } from "./api.js";

async function startApplication() {
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const formatMass = (value) => Number.isFinite(value) ? value.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : "—";
let toastTimer, selectedRecipe, interrupted = false, seeding = false, page = 0;
const notifications = [];
function showToast(message, warning = false) {
  clearTimeout(toastTimer); $("#toast").textContent = message;
  $("#toast").classList.toggle("warning", warning); $("#toast").hidden = false;
  toastTimer = setTimeout(() => { $("#toast").hidden = true; }, 6500);
}
const api = await connectStation();
let saved, clientId;
try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem("code-cocktails.config.v2") || localStorage.getItem("code-cocktails.config.v1") || "null"); clientId = localStorage.getItem("code-cocktails.client"); } catch { saved = null; }
clientId ||= `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
try { localStorage.setItem("code-cocktails.client", clientId); } catch { /* L’identifiant reste valable pour cette page. */ }
let configuration;
try { configuration = new BarConfiguration(api ? await api.loadConfiguration() : saved); }
catch (error) { if (api) throw error; configuration = new BarConfiguration(); showToast("Les réglages sauvegardés sont invalides. Le catalogue initial a été chargé.", true); }
if (configuration.catalogUpdatePending) showToast("Le catalogue est plein. Libérez une place pour ajouter Python Colada.", true);
async function saveConfiguration() {
  if (api) configuration.replace(await api.saveConfiguration(configuration.snapshot()));
  else {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(configuration.snapshot())); }
    catch { throw new Error("Enregistrement impossible : le stockage est indisponible."); }
  }
}
async function reloadConfiguration() {
  if (api) configuration.replace(await api.loadConfiguration());
  else { const value = localStorage.getItem(STORAGE_KEY); if (value) configuration.replace(JSON.parse(value)); }
}
function notify(message) {
  notifications.unshift(message); notifications.splice(20);
  $("#notification-list").replaceChildren(...notifications.map((text) => { const li = document.createElement("li"); li.textContent = text; return li; }));
  $("#notification-dot").hidden = !$("#notification-panel").hidden; showToast(message);
}
function onMachineEvent(type, order) {
  if (seeding) return;
  if (type === "turn") notify(`${order.name}, c’est votre tour ! Posez un verre vide pour votre ${order.recipe.name}.`);
  if (type === "ready") notify(`${order.name}, votre ${order.recipe.name} est prêt !`);
  if (type === "interrupted") { interrupted = true; showToast("Préparation interrompue. Videz le verre avant de recommencer.", true); }
  if (type === "fault") showToast(machine.fault || "Préparation arrêtée. Vérifiez la station.", true);
}
const machine = api ? new RemoteDispenser(api, configuration, clientId, onMachineEvent) : new Dispenser(onMachineEvent, configuration);
if (api) await machine.refresh();
const admin = setupAdmin({ machine, configuration, saveConfiguration, reloadConfiguration, onChange: () => { page = 0; renderRecipes(); render(); }, escapeHtml, showToast, formatMass });
$(".demo-badge").textContent = api ? "ESP32 connecté" : "Démo";
$("#simulation-controls").hidden = Boolean(api); $("#demo-note").hidden = Boolean(api);
$("#reset-demo").hidden = Boolean(api); $("#hardware-controls").hidden = !api;
$("#gross-reading").hidden = !api;
function renderRecipes() {
  const filter = $("#catalog-category").value || "all";
  $("#catalog-category").innerHTML = '<option value="all">Toutes les catégories</option>' + configuration.categories.map((item) => `<option value="${item.id}">${escapeHtml(item.name)}</option>`).join("");
  $("#catalog-category").value = configuration.categories.some((item) => item.id === filter) ? filter : "all";
  const query = $("#catalog-search").value.trim().toLocaleLowerCase("fr");
  const list = configuration.recipes.filter((recipe) => ($("#catalog-category").value === "all" || recipe.family === $("#catalog-category").value) && recipe.name.toLocaleLowerCase("fr").includes(query))
    .sort((a, b) => Number(configuration.unavailable(a).length > 0) - Number(configuration.unavailable(b).length > 0));
  const pages = Math.max(1, Math.ceil(list.length / 6)); page = Math.min(page, pages - 1);
  $("#recipe-count").textContent = `${list.length} recettes`;
  $("#recipe-grid").innerHTML = list.slice(page * 6, page * 6 + 6).map((recipe) => {
    const unavailable = configuration.unavailable(recipe);
    return `<article class="recipe-card ${recipe.color}"><button type="button" class="drink-art recipe-image-button" data-add="${recipe.id}" aria-label="Ajouter ${escapeHtml(recipe.name)} à la file en cliquant sur son illustration" ${unavailable.length ? "disabled" : ""}><span class="recipe-code">.${escapeHtml(recipe.code)}</span>${drinkIllustration(recipe)}<span class="recipe-tag">${escapeHtml(configuration.categories.find((category) => category.id === recipe.family)?.name || recipe.tag)}</span></button><div class="recipe-body"><div class="recipe-title-row"><h3>${escapeHtml(recipe.name)}</h3><span class="mass-tag">${totalMass(recipe)} g</span></div><p>${escapeHtml(recipe.description)}</p><div class="ingredients-summary">${recipe.ingredients.map((item) => `<span>${escapeHtml(configuration.liquids[item.liquid].name)} · ${item.grams} g</span>`).join("")}</div>${unavailable.length ? `<p class="unavailable-note">${unavailable.length} ingrédient${unavailable.length > 1 ? "s" : ""} à affecter à une pompe</p>` : ""}<div class="recipe-actions"><button class="add-button" data-add="${recipe.id}" aria-label="Ajouter ${escapeHtml(recipe.name)} à la file" ${unavailable.length ? "disabled" : ""}>Ajouter à la file <span>＋</span></button><button class="recipe-details" data-details="${recipe.id}">Recette</button></div></div></article>`;
  }).join("");
  $("#catalog-page").textContent = `${page + 1} / ${pages}`;
  $("#catalog-prev").disabled = page === 0; $("#catalog-next").disabled = page >= pages - 1;
}
function renderQueue() {
  $("#queue-count").textContent = $("#nav-count").textContent = machine.queue.length;
  $("#served-count").textContent = `${machine.served} boisson${machine.served > 1 ? "s" : ""} servie${machine.served > 1 ? "s" : ""}`;
  const queueHtml = machine.queue.map((order, index) => {
    const recipe = order.recipe;
    const status = index ? "En attente" : machine.calibrating ? "Service suspendu" : ({ waiting: "Verre attendu", stabilizing: "Stabilisation", filling: "En cours", settling: "Vérification", returning: "Retour bouteille", ready: "À retirer", fault: "Arrêtée" }[machine.phase] || "En attente");
    const cancellable = order.mine && (index > 0 || machine.phase === "waiting");
    return `<li class="queue-item"><span class="queue-number">${String(index + 1).padStart(2, "0")}</span><div class="queue-avatar ${recipe.color}">${escapeHtml(recipe.code)}</div><div class="queue-info"><strong>${escapeHtml(order.name)} ${order.mine ? '<span class="you-badge">Vous</span>' : ""}</strong><p>${escapeHtml(recipe.name)} · #${String(order.id).padStart(3, "0")}</p></div><span class="queue-status">${status}</span>${cancellable ? `<button class="cancel-order" data-cancel="${order.id}" aria-label="Annuler la commande ${order.id}">×</button>` : ""}</li>`;
  }).join("") || '<li class="empty-queue">La file est vide.<br>Choisissez votre boisson.</li>';
  if ($("#queue-list").innerHTML !== queueHtml) $("#queue-list").innerHTML = queueHtml;
}
function renderStation() {
  const recipe = machine.recipe, phase = machine.phase, target = recipe ? totalMass(recipe) : 0;
  const returnSeconds = Math.ceil((machine.returnRemainingMs || 0) / 1000);
  const offline = machine.remote && !machine.connected;
  const labels = { waiting: "En attente", stabilizing: "Stabilisation", filling: "Dosage en cours", settling: "Vérification", returning: "Retour bouteille", ready: "Boisson prête", fault: "Station arrêtée", calibrating: "Étalonnage" };
  const title = { waiting: "Un verre, puis la magie.", stabilizing: "Le verre se stabilise…", filling: "Ça se compile…", settling: "La dernière vérification.", returning: "Retour vers la bouteille…", ready: "Compilé. À savourer !", fault: "Préparation arrêtée.", calibrating: "Balance en étalonnage" };
  $("#station-title").textContent = machine.calibrating ? title.calibrating : !machine.current && phase === "waiting" ? "À qui le prochain verre ?" : title[phase];
  $("#station-description").textContent = offline ? "Connexion interrompue. Reconnexion en cours…" : machine.fault ? machine.fault : machine.calibrating ? "Terminez l’étalonnage pour reprendre le service." : machine.remote && machine.calibrationRequired ? "Étalonnez la balance avant la première préparation." : !machine.current ? "Choisissez une recette pour lancer la première commande." : phase === "waiting" ? `${machine.current.name}, posez un verre vide sur le plateau.` : phase === "ready" ? `${machine.current.name}, retirez votre ${recipe.name}.` : `${recipe.name} pour ${machine.current.name}. Gardez le verre sur le plateau.`;
  $("#station-led").className = `station-state ${phase}`;
  $("#station-led").innerHTML = `<i></i> ${offline ? "Déconnectée" : machine.calibrating ? labels.calibrating : labels[phase]}`;
  $("#current-mass").textContent = formatMass(machine.measuredMass);
  $("#live-mass").textContent = `${formatMass(machine.measuredMass)} g`;
  $("#live-summary").textContent = offline ? "Connexion perdue" : machine.calibrating ? "Étalonnage" : phase === "returning" ? `Retour bouteille · ${returnSeconds} s` : labels[phase];
  $("#target-mass").textContent = target; $("#scale-display").textContent = `${formatMass(machine.measuredMass)} g`;
  $("#gross-mass").textContent = formatMass(machine.grossMass);
  $("#measurement-source").textContent = machine.remote ? (machine.calibrationRequired ? "Balance à étalonner" : machine.sensorReady ? "HX711 · mesure en direct" : "En attente de la balance") : "Balance simulée · mesure en direct";
  $("#scale-glass").classList.toggle("present", machine.glass);
  $("#scale-liquid").style.height = `${Math.max(0, Math.min(82, target ? machine.mass / target * 82 : 0))}%`;
  $("#progress-fill").style.width = `${Math.max(0, Math.min(100, target ? machine.mass / target * 100 : 0))}%`;
  $("#progress-track").setAttribute("aria-valuemax", target || 500);
  $("#progress-track").setAttribute("aria-valuenow", Math.min(target || 500, Math.max(0, Math.round(machine.mass))));
  const ingredient = recipe?.ingredients[machine.ingredientIndex];
  $("#pump-status").textContent = machine.calibrating ? "Service suspendu · étalonnage" : phase === "returning" && ingredient ? `Pompe ${configuration.liquids[ingredient.liquid]?.pump} · retour bouteille · ${returnSeconds} s` : phase === "filling" && ingredient ? `Pompe ${configuration.liquids[ingredient.liquid]?.pump} · ${machine.priming ? "amorçage du tuyau" : configuration.liquids[ingredient.liquid]?.name}` : phase === "ready" ? "Boisson prête · vous pouvez retirer le verre" : phase === "fault" ? "Toutes les pompes sont arrêtées" : recipe && configuration.unavailable(recipe).length ? "Vérifiez les affectations des ingrédients" : machine.returns?.length ? "Aucun versement en cours" : "Pompes arrêtées";
  $("#place-glass").disabled = machine.glass || !machine.current || machine.calibrating || Boolean(recipe && configuration.unavailable(recipe).length);
  $("#remove-glass").disabled = !machine.glass;
  if (machine.returns?.length && phase !== "fault") $("#pump-status").textContent += " · Retours bouteille : " + machine.returns.map(job => `P${job.pump} (${Math.ceil(job.remainingMs / 1000)} s)`).join(", ");
  $("#remove-glass").textContent = ["filling", "settling", "returning", "stabilizing"].includes(phase) ? "Retirer / interrompre" : "Retirer le verre";
  $("#reset-demo").disabled = machine.calibrating;
  $("#reset-fault").hidden = phase !== "fault";
  $("#interruption-message").hidden = !interrupted;
  $(".hero-tags>span").innerHTML = `<i class="status-dot"></i> ${machine.calibrating ? "Service suspendu" : labels[phase]}`;
  if (machine.remote) $(".demo-badge").textContent = offline ? "Reconnexion…" : "ESP32 connecté";
  admin.renderLive();
}
function render() { renderQueue(); renderStation(); }
async function addOrder(recipeId) {
  const input = $("#customer-name");
  if (!input.value.trim()) { showToast("Indiquez votre prénom.", true); input.focus(); return; }
  try { const order = await machine.add(recipeId, input.value, true); showToast(`Commande #${order.id} ajoutée pour ${order.name}.`); render(); }
  catch (error) { showToast(error.message, true); }
}
function seedDemo() {
  seeding = true; machine.reset(); interrupted = false;
  const available = configuration.recipes.filter((recipe) => !configuration.unavailable(recipe).length);
  if (available[0]) machine.add(available[0].id, "Alex");
  if (available[1]) machine.add(available[1].id, "Camille");
  seeding = false; render();
}
$("#catalog-category").addEventListener("change", () => { page = 0; renderRecipes(); });
$("#catalog-search").addEventListener("input", () => { page = 0; renderRecipes(); });
$("#catalog-prev").addEventListener("click", () => { page--; renderRecipes(); $("#menu").scrollIntoView?.({ block: "start" }); });
$("#catalog-next").addEventListener("click", () => { page++; renderRecipes(); $("#menu").scrollIntoView?.({ block: "start" }); });
$("#recipe-grid").addEventListener("click", (event) => {
  const add = event.target.closest("[data-add]"); if (add && !add.disabled) addOrder(add.dataset.add);
  const details = event.target.closest("[data-details]"); if (!details) return;
  selectedRecipe = configuration.recipes.find((item) => item.id === details.dataset.details);
  $("#dialog-title").textContent = selectedRecipe.name; $("#dialog-total").textContent = `${totalMass(selectedRecipe)} g`;
  $("#dialog-preparation").textContent = selectedRecipe.description;
  $("#dialog-ingredients").innerHTML = selectedRecipe.ingredients.map((item) => `<li><span>${escapeHtml(configuration.liquids[item.liquid].name)}<small>${configuration.liquids[item.liquid].pump ? `POMPE ${configuration.liquids[item.liquid].pump}` : "EN RÉSERVE · AFFECTER UNE POMPE"}</small></span><strong>${item.grams} g</strong></li>`).join("");
  $("#dialog-add").disabled = configuration.unavailable(selectedRecipe).length > 0; $("#recipe-dialog").showModal();
});
$("#dialog-close").addEventListener("click", () => $("#recipe-dialog").close());
$("#dialog-add").addEventListener("click", () => { $("#recipe-dialog").close(); addOrder(selectedRecipe.id); });
$("#queue-list").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-cancel]"); if (!button) return;
  try { if (await machine.cancel(Number(button.dataset.cancel))) showToast("Commande annulée."); render(); } catch (error) { showToast(error.message, true); }
});
$("#place-glass").addEventListener("click", () => { try { if (machine.placeGlass()) interrupted = false; render(); } catch (error) { showToast(error.message, true); } });
$("#remove-glass").addEventListener("click", () => { machine.removeGlass(); render(); });
$("#reset-demo").addEventListener("click", () => { if (!machine.calibrating) seedDemo(); });
for (const [id, action] of [["emergency-stop", "emergencyStop"], ["reset-fault", "resetFault"]]) $("#" + id).addEventListener("click", async () => { try { await machine[action](); render(); } catch (error) { showToast(error.message, true); } });
function closeNotifications() { $("#notification-panel").hidden = true; $("#notification-toggle").setAttribute("aria-expanded", "false"); }
$("#notification-toggle").addEventListener("click", () => { const panel = $("#notification-panel"); panel.hidden = !panel.hidden; $("#notification-toggle").setAttribute("aria-expanded", String(!panel.hidden)); $("#notification-dot").hidden = true; });
$("#notification-close").addEventListener("click", closeNotifications);
document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeNotifications(); });
let polling = false;
setInterval(async () => {
  if (machine.remote) {
    if (polling) return; polling = true;
    try {
      await machine.refresh();
      if (machine.configRevision !== configuration.revision && $("#admin-main").hidden) { await reloadConfiguration(); page = 0; renderRecipes(); }
    } catch { /* Le dernier poids reste affiché avec l’état de déconnexion. */ }
    finally { polling = false; render(); }
  } else { machine.tick(); render(); }
}, machine.remote ? 250 : 100);
renderRecipes();
if (!machine.remote) seedDemo(); else render();
}
startApplication().catch((error) => {
  document.querySelector("#station-description").textContent = error.message;
  document.querySelector("#live-summary").textContent = "Connexion à la station impossible";
  document.querySelector("#place-glass").disabled = true;
});
