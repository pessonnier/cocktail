import { recipes, liquids, totalMass } from "./recipes.js";
import { Dispenser } from "./simulator.js";

// L'interface ne connaît que le simulateur. Un futur adaptateur HTTP/SSE
// pourra fournir l'état de l'ESP32 sans déplacer le pilotage des pompes ici.
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
let toastTimer;
let interrupted = false;
let selectedRecipe;
let seeding = false;
const notifications = [];
const hardwareLogs = [];
const logTime = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium" });

function showToast(message, warning = false) {
  clearTimeout(toastTimer);
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.toggle("warning", warning);
  toast.hidden = false;
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 6500);
}

function notify(message) {
  notifications.unshift(message);
  notifications.splice(20);
  const list = $("#notification-list");
  list.replaceChildren(
    ...notifications.map((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    }),
  );
  $("#notification-dot").hidden = !$("#notification-panel").hidden;
  showToast(message);
}

function renderLogs() {
  const incidentsOnly = $("#logs-incidents").checked;
  const entries = incidentsOnly
    ? hardwareLogs.filter((entry) => entry.incident)
    : hardwareLogs;
  const list = $("#logs-list");
  $("#logs-empty").hidden = entries.length > 0;
  list.hidden = entries.length === 0;
  list.innerHTML = entries
    .map(({ time, message, incident }) => `
    <li class="log-entry${incident ? " log-incident" : ""}">
      <time datetime="${time.toISOString()}">${logTime.format(time)}</time>
      <span class="log-level">${incident ? "Incident" : "Info"}</span>
      <span>${escapeHtml(message)}</span>
    </li>`)
    .join("");
}

function logHardware(message, incident = false) {
  hardwareLogs.unshift({ time: new Date(), message, incident });
  hardwareLogs.splice(200);
  if (!$("#logs").hidden) renderLogs();
}

function logMachineEvent(type, order, recipe, { item, grams, reason, mass }) {
  const liquid = item && liquids[item.liquid];
  let message;
  switch (type) {
    case "glass-detected":
      message = "Verre détecté sur la balance.";
      break;
    case "tared":
      message = "Tare de la balance effectuée, masse nette à 0 g.";
      break;
    case "pump-started":
      message = `Pompe ${liquid.pump} démarrée · ${liquid.name}, cible ${item.grams} g.`;
      break;
    case "pump-stopped":
      message = `Pompe ${liquid.pump} arrêtée · ${liquid.name}, ${grams} g sur ${item.grams} g versés.`;
      if (reason === "reset") message += " Réinitialisation pendant le dosage.";
      break;
    case "ready":
      message = `Dosage terminé · ${mass} g au total.`;
      break;
    case "collected":
      message = "Retrait du verre détecté. Plateau libéré.";
      break;
    case "interrupted":
      message = `Verre retiré pendant le dosage à ${mass} g. Videz le verre avant de reprendre.`;
      break;
    default:
      return;
  }
  const context = `Commande #${String(order.id).padStart(3, "0")} · ${recipe.name}`;
  logHardware(`${context} · ${message}`, type === "interrupted" || reason === "reset");
}

function onMachineEvent(type, order, details = {}) {
  if (seeding) return;
  const recipe = recipes.find((item) => item.id === order?.recipeId);
  logMachineEvent(type, order, recipe, details);
  if (type === "turn")
    notify(
      `${order.name}, c’est votre tour ! Posez un verre vide pour votre ${recipe.name}.`,
    );
  if (type === "ready")
    notify(
      `${order.name}, votre ${recipe.name} est prêt ! Vous pouvez retirer votre verre.`,
    );
  if (type === "interrupted") {
    interrupted = true;
    notify(
      `${order.name}, remplissage interrompu. Videz le verre avant de recommencer.`,
    );
    $("#toast").classList.add("warning");
  }
}

const machine = new Dispenser(onMachineEvent);

/** Petites illustrations vectorielles locales, sans téléchargement d'images. */
function drinkIllustration(recipe) {
  const id = recipe.id;
  const stemmed = id === "python" || id === "ruby";
  return `<svg viewBox="0 0 140 140" aria-hidden="true"><defs><linearGradient id="juice-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--juice)"/><stop offset="100%" stop-color="var(--juice-bottom)"/></linearGradient></defs>
    ${stemmed ? `<path d="M69 94v30m-20 1h40" fill="none" stroke="#9b9e8a" stroke-width="2"/><path d="M37 33h65L91 79q-4 18-21 18T48 79Z" fill="#fff9e9" fill-opacity=".35" stroke="#a9ae9980" stroke-width="1.5"/><path d="M42 49h55L87 79q-4 13-17 13T53 79Z" fill="url(#juice-${id})" fill-opacity=".85"/><path d="M46 39l8 32" stroke="#fff" stroke-opacity=".7" stroke-width="3" stroke-linecap="round"/>` : `<path d="M40 23h61l-7 100q-24 7-47 0Z" fill="#fff9e9" fill-opacity=".4" stroke="#b5b39a" stroke-width="1.2"/><path d="M44 48h53l-6 71q-22 6-41 0Z" fill="url(#juice-${id})" fill-opacity=".85"/><path d="M47 29l4 71" stroke="#fff" stroke-opacity=".6" stroke-width="3" stroke-linecap="round"/><path d="M83 100l8-96h18" fill="none" stroke="#71836c" stroke-width="3.5" stroke-linejoin="round"/>`}
    <rect x="55" y="53" width="19" height="18" rx="4" fill="#fffce5" fill-opacity=".43" transform="rotate(12 65 62)"/><rect x="76" y="65" width="16" height="17" rx="3" fill="#fffce5" fill-opacity=".33" transform="rotate(-15 84 73)"/>
    <circle cx="99" cy="37" r="18" fill="#e6b45e"/><circle cx="99" cy="37" r="15" fill="#f8e5a1"/><circle cx="99" cy="37" r="12" fill="#eac66d"/><path d="M99 24v26m-13-13h26m-22-9l18 18m0-18l-18 18" stroke="#fff3c8" stroke-width="1.2"/>
    ${id === "python" ? '<path d="M86 29q-21-19-24-1 16 15 24 1Z" fill="#8b9b61"/>' : ""}</svg>`;
}

function renderRecipes(filter = "all") {
  $("#recipe-grid").innerHTML = recipes
    .filter((recipe) => filter === "all" || recipe.family === filter)
    .map(
      (recipe) => `
    <article class="recipe-card ${recipe.color}">
      <div class="drink-art"><span class="recipe-code">.${recipe.code}</span>${drinkIllustration(recipe)}<span class="recipe-tag">${recipe.tag}</span></div>
      <div class="recipe-body"><div class="recipe-title-row"><h3>${recipe.name}</h3><span class="mass-tag">${totalMass(recipe)} g</span></div><p>${recipe.description}</p>
      <div class="ingredients-summary">${recipe.ingredients.map((item) => `<span>${liquids[item.liquid].name} · ${item.grams} g</span>`).join("")}</div>
      <div class="recipe-actions"><button class="add-button" data-add="${recipe.id}" aria-label="Ajouter ${recipe.name} à la file">Ajouter à la file <span>＋</span></button><button class="recipe-details" data-details="${recipe.id}" aria-label="Voir la recette ${recipe.name}">Recette</button></div></div>
    </article>`,
    )
    .join("");
}

function renderQueue() {
  const count = machine.queue.length;
  $("#queue-count").textContent = count;
  $("#nav-count").textContent = count;
  $("#served-count").textContent =
    `${machine.served} boisson${machine.served > 1 ? "s" : ""} servie${machine.served > 1 ? "s" : ""}`;
  $("#queue-list").innerHTML = count
    ? machine.queue
        .map((order, index) => {
          const recipe = recipes.find((item) => item.id === order.recipeId);
          const status =
            index > 0
              ? "En attente"
              : {
                  waiting: "Verre attendu",
                  filling: "En cours",
                  ready: "À retirer",
                }[machine.phase];
          const cancellable =
            order.mine && (index > 0 || machine.phase === "waiting");
          return `<li class="queue-item"><span class="queue-number">${String(index + 1).padStart(2, "0")}</span><div class="queue-avatar ${recipe.color}">${recipe.code}</div><div class="queue-info"><strong>${escapeHtml(order.name)} ${order.mine ? '<span class="you-badge">Vous</span>' : ""}</strong><p>${recipe.name} · #${String(order.id).padStart(3, "0")}</p></div><span class="queue-status">${status}</span>${cancellable ? `<button class="cancel-order" data-cancel="${order.id}" aria-label="Annuler votre ${recipe.name}, commande ${order.id}">×</button>` : ""}</li>`;
        })
        .join("")
    : '<li class="empty-queue">La file est vide.<br>Et si on compilait un cocktail ?</li>';
}

function renderStation() {
  const recipe = machine.recipe;
  const target = recipe ? totalMass(recipe) : 0;
  const phase = machine.phase;
  const name = machine.current?.name;
  const titles = {
    waiting: "Un verre, puis la magie.",
    filling: "Ça se compile…",
    ready: "Compilé. À savourer !",
  };
  $("#station-title").textContent = machine.current
    ? titles[phase]
    : "À qui le prochain verre ?";
  $("#station-description").textContent = !machine.current
    ? "Choisissez une recette pour lancer la première commande."
    : phase === "waiting"
      ? `${name}, c’est à vous ! Posez un verre vide sur le plateau.`
      : phase === "filling"
        ? `${recipe.name} pour ${name}. Gardez le verre sur le plateau.`
        : `${name}, votre ${recipe.name} est prêt. Retirez votre verre.`;
  $("#station-led").className = `station-state ${phase}`;
  $("#station-led").innerHTML =
    `<i></i> ${{ waiting: "En attente", filling: "Dosage en cours", ready: "Boisson prête" }[phase]}`;
  $("#current-mass").textContent = Math.round(machine.mass);
  $("#target-mass").textContent = target;
  $("#scale-display").textContent = `${Math.round(machine.mass)} g`;
  $("#scale-glass").classList.toggle("present", machine.glass);
  $("#scale-glass").style.visibility = machine.current ? "visible" : "hidden";
  $("#scale-liquid").style.height =
    `${target ? (machine.mass / target) * 82 : 0}%`;
  $("#progress-fill").style.width =
    `${target ? (machine.mass / target) * 100 : 0}%`;
  $("#progress-track").setAttribute("aria-valuemax", target || 180);
  $("#progress-track").setAttribute("aria-valuenow", Math.round(machine.mass));
  $("#pump-status").textContent =
    "// " +
    (phase === "filling"
      ? `pompe_${liquids[machine.activeIngredient.liquid].pump} → ${liquids[machine.activeIngredient.liquid].name.toLowerCase()}`
      : phase === "ready"
        ? "recette terminée · pompes arrêtées"
        : "en attente d’un verre");
  $("#place-glass").disabled = machine.glass || !machine.current;
  $("#remove-glass").disabled = !machine.glass;
  $("#remove-glass").textContent =
    phase === "filling" ? "Retirer / interrompre" : "Retirer le verre";
  $("#interruption-message").hidden = !interrupted;
  $(".hero-tags>span").innerHTML =
    `<i class="status-dot"></i> ${{ waiting: "Station disponible", filling: "Préparation en cours", ready: "Verre à retirer" }[phase]}`;
}

function render() {
  renderQueue();
  renderStation();
}

function addOrder(recipeId) {
  const input = $("#customer-name");
  if (!input.value.trim()) {
    showToast("Indiquez votre prénom pour retrouver votre boisson.", true);
    input.focus();
    return false;
  }
  try {
    const order = machine.add(recipeId, input.value, true);
    const position = machine.queue.indexOf(order) + 1;
    if (position > 1)
      showToast(
        `${order.name}, commande #${String(order.id).padStart(3, "0")} ajoutée. Vous êtes en position ${position}.`,
      );
    render();
    return true;
  } catch (error) {
    showToast(error.message, true);
    return false;
  }
}

function seedDemo() {
  machine.reset();
  seeding = true;
  interrupted = false;
  machine.add("java", "Alex");
  machine.add("python", "Camille");
  seeding = false;
  render();
}

function syncNavigation() {
  const hash = location.hash;
  const logs = $("#logs");
  const wasShowingLogs = !logs.hidden;
  const showLogs = hash === "#logs";
  const active = showLogs || hash === "#queue" ? hash : "#menu";
  logs.hidden = !showLogs;
  $(".intro").hidden = showLogs;
  $("#menu").hidden = showLogs;
  $(".workspace").classList.toggle("logs-view", showLogs);
  document.querySelectorAll(".topbar nav a").forEach((link) => {
    const current = link.getAttribute("href") === active;
    link.classList.toggle("nav-active", current);
    if (current) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
  if (showLogs) {
    renderLogs();
    $("#logs-title").focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  } else if (wasShowingLogs && hash) {
    document.getElementById(hash.slice(1))?.scrollIntoView();
  }
}

// Événements de l'interface : délégation pour conserver le code compact.
window.addEventListener("hashchange", syncNavigation);
$("#logs-incidents").addEventListener("change", renderLogs);
$(".filters").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-filter]");
  if (!button) return;
  document.querySelectorAll("[data-filter]").forEach((item) => {
    item.classList.toggle("selected", item === button);
    item.setAttribute("aria-pressed", String(item === button));
  });
  renderRecipes(button.dataset.filter);
});

$("#recipe-grid").addEventListener("click", (event) => {
  const addButton = event.target.closest("[data-add]");
  if (addButton) addOrder(addButton.dataset.add);
  const detailsButton = event.target.closest("[data-details]");
  if (!detailsButton) return;
  selectedRecipe = recipes.find(
    (recipe) => recipe.id === detailsButton.dataset.details,
  );
  $("#dialog-title").textContent = selectedRecipe.name;
  $("#dialog-total").textContent = `${totalMass(selectedRecipe)} g`;
  $("#dialog-ingredients").innerHTML = selectedRecipe.ingredients
    .map(
      (item) =>
        `<li><span>${liquids[item.liquid].name}<small>POMPE ${liquids[item.liquid].pump}</small></span><strong>${item.grams} g</strong></li>`,
    )
    .join("");
  $("#recipe-dialog").showModal();
});
$("#dialog-close").addEventListener("click", () => $("#recipe-dialog").close());
$("#dialog-add").addEventListener("click", () => {
  // Fermer d'abord permet de placer le focus sur le prénom s'il est vide.
  $("#recipe-dialog").close();
  addOrder(selectedRecipe.id);
});
$("#queue-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-cancel]");
  if (!button) return;
  if (machine.cancel(Number(button.dataset.cancel)))
    showToast("Votre commande a été annulée.");
  render();
});
$("#place-glass").addEventListener("click", () => {
  if (machine.placeGlass()) interrupted = false;
  render();
});
$("#remove-glass").addEventListener("click", () => {
  machine.removeGlass();
  render();
});
$("#reset-demo").addEventListener("click", () => {
  notifications.length = 0;
  $("#notification-list").innerHTML =
    "<li>Aucun avertissement pour le moment.</li>";
  $("#notification-dot").hidden = true;
  seedDemo();
  logHardware("Station simulée réinitialisée. Plateau en attente d’un verre.");
  showToast("Démo réinitialisée. Alex et Camille sont dans la file.");
});
function closeNotifications() {
  $("#notification-panel").hidden = true;
  $("#notification-toggle").setAttribute("aria-expanded", "false");
}
$("#notification-toggle").addEventListener("click", () => {
  const panel = $("#notification-panel");
  panel.hidden = !panel.hidden;
  $("#notification-toggle").setAttribute(
    "aria-expanded",
    String(!panel.hidden),
  );
  $("#notification-dot").hidden = true;
});
$("#notification-close").addEventListener("click", closeNotifications);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeNotifications();
});

// Temps accéléré pour tester le parcours sans matériel : ~6 s pour 180 g.
setInterval(() => {
  if (machine.phase !== "filling") return;
  const before = machine.phase;
  machine.tick();
  renderStation();
  if (machine.phase !== before) renderQueue();
}, 100);

renderRecipes();
seedDemo();
logHardware("Station simulée démarrée. Plateau en attente d’un verre.");
syncNavigation();
