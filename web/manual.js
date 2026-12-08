export function setupManualDose({ machine, formatMass, onChange }) {
  const $ = (selector) => document.querySelector(selector);
  const target = $("#manual-grams");
  const status = $("#manual-status");
  const feedback = $("#manual-feedback");
  const list = $("#manual-pumps");
  const template = $("#manual-pump-template");
  let busy = false;
  let previousPumps;
  let cards = [];

  function message() {
    if (!machine.remote) {
      return "Démonstration. Connectez-vous à l’ESP32 pour commander les pompes.";
    }
    if (!machine.connected) {
      return "Connexion à l’ESP32 interrompue.";
    }
    if (!Array.isArray(machine.manualMasses)) {
      return "Mettez à jour le firmware de l’ESP32 pour utiliser le dosage manuel.";
    }
    if (machine.phase === "fault") {
      return machine.fault || "Station arrêtée. Ouvrez le Live pour réarmer.";
    }
    if (machine.calibrating) {
      return "Terminez l’étalonnage de la balance avant de verser.";
    }
    if (machine.calibrationRequired) {
      return "Étalonnez la balance avant de verser.";
    }
    if (machine.manualAvailable) {
      return "Verre taré. Appuyez sur + pour verser.";
    }
    if (machine.current?.manual && machine.phase === "filling") {
      return "Versement en cours. Appuyez sur − pour arrêter avant la cible.";
    }
    if (machine.current?.manual && machine.phase === "settling") {
      return "Attendez la stabilisation de la masse.";
    }
    if (machine.current && !machine.current.manual) {
      return "Attendez que la file de commandes soit vide.";
    }
    return "Posez un verre vide et attendez la tare.";
  }

  function buildCard(pump) {
    const row = template.content.firstElementChild.cloneNode(true);
    row.dataset.manualPump = pump.number;
    row.querySelector(".manual-pump-number").textContent = `Pompe ${pump.number}`;
    row.querySelector(".manual-pump-name").textContent = pump.name;
    const start = row.querySelector(".manual-pump-start");
    const stop = row.querySelector(".manual-pump-stop");
    start.setAttribute("aria-label", `Verser ${pump.name}, pompe ${pump.number}`);
    stop.setAttribute("aria-label", `Arrêter ${pump.name}, pompe ${pump.number}`);
    start.addEventListener("click", () => {
      if (target.reportValidity()) {
        send(() => machine.manualDose(pump.liquidId, target.valueAsNumber));
      }
    });
    stop.addEventListener("click", () => send(() => machine.manualFinish(machine.current.id)));
    return {
      row,
      start,
      stop,
      reading: row.querySelector(".manual-pump-mass"),
      state: row.querySelector(".manual-pump-status"),
    };
  }

  function render(view, circuit) {
    const { pumps, tare } = circuit;
    const currentManual = machine.current?.manual;
    const reachable = machine.remote && machine.connected && Array.isArray(machine.manualMasses);
    const activeLiquid =
      currentManual && ["filling", "settling", "fault"].includes(machine.phase)
        ? machine.recipe?.ingredients[0]?.liquid
        : null;

    $("#manual-live-state").className = `station-state ${view.phase}`;
    $("#manual-live-state span").textContent =
      currentManual && machine.phase === "ready" && reachable ? "Dose terminée" : view.label;
    $("#manual-mass-label").textContent = tare === null ? "Masse mesurée" : "Liquide dans le verre";
    $("#manual-live-mass").textContent = formatMass(circuit.measuredMass);
    $("#manual-measurement-source").textContent =
      machine.remote && !machine.connected ? "Mesure indisponible" : view.measurementSource;
    const hint = message();
    if (status.textContent !== hint) {
      status.textContent = hint;
    }

    const pumpKey = JSON.stringify(
      pumps.map(({ number, liquidId, name }) => [number, liquidId, name]),
    );
    if (pumpKey !== previousPumps) {
      cards = pumps.map(buildCard);
      list.replaceChildren(...cards.map(({ row }) => row));
      previousPumps = pumpKey;
    }
    $("#manual-empty").hidden = pumps.length > 0;
    const totals = new Map(
      currentManual ? machine.manualMasses?.map(({ liquid, grams }) => [liquid, grams]) : [],
    );
    for (const [index, pump] of pumps.entries()) {
      const { row, start, stop, reading, state } = cards[index];
      const active = Boolean(pump.liquidId && pump.liquidId === activeLiquid);
      const measured =
        active && Number.isFinite(machine.manualDoseMass) ? machine.manualDoseMass : 0;
      row.dataset.direction = pump.direction;
      state.textContent = pump.status;
      reading.textContent = `${formatMass(
        reachable && pump.liquidId ? (totals.get(pump.liquidId) || 0) + measured : null,
      )} g`;
      start.disabled = !pump.liquidId || busy || !reachable || !machine.manualAvailable;
      stop.disabled = !active || busy || !reachable || machine.phase !== "filling";
    }
  }

  async function send(action) {
    if (busy) {
      return;
    }
    busy = true;
    feedback.textContent = "";
    onChange();
    try {
      await action();
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      busy = false;
      onChange();
    }
  }

  return render;
}
