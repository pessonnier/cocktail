export function setupStationLogs(configuration, formatMass) {
  const list = document.querySelector("#logs-list");
  const filter = document.querySelector("#logs-incidents");
  const empty = document.querySelector("#logs-empty");
  const timeFormatter = new Intl.DateTimeFormat("fr-FR", { timeStyle: "medium" });
  const entries = [];
  let lastDoseWarningId = 0;
  let lastCalibrationEventId = 0;
  let lastInterruptionId;

  function applyFilter() {
    let visible = 0;
    for (const entry of entries) {
      entry.hidden = filter.checked && !entry.classList.contains("log-incident");
      if (!entry.hidden) {
        visible++;
      }
    }
    empty.hidden = visible > 0;
    empty.textContent = filter.checked
      ? "Aucun incident enregistré."
      : "Aucun événement enregistré.";
    list.hidden = visible === 0;
  }
  filter.addEventListener("change", applyFilter);
  applyFilter();

  function write(message, order, incident = false) {
    const row = document.createElement("li");
    row.className = incident ? "log-entry log-incident" : "log-entry";
    const time = document.createElement("time");
    const now = new Date();
    time.dateTime = now.toISOString();
    time.textContent = timeFormatter.format(now);
    const level = document.createElement("span");
    level.className = "log-level";
    level.textContent = incident ? "Incident" : "Info";
    const text = document.createElement("span");
    text.textContent = order
      ? `Commande #${order.id} · ${order.recipe.name} · ${message}`
      : message;
    row.append(time, level, text);
    entries.unshift(row);
    list.prepend(row);
    if (entries.length > 200) {
      entries.pop().remove();
    }
    applyFilter();
  }

  function describePump(item) {
    const liquid = configuration.liquids[item?.liquid];
    return liquid?.pump ? `Pompe ${liquid.pump} · ${liquid.name}` : "Pompe";
  }

  function observeStation(order, { previous, state }) {
    const calibrationEvents = state.calibrationEvents || [];
    if ((calibrationEvents.at(-1)?.id || 0) < lastCalibrationEventId) {
      lastCalibrationEventId = 0;
    }
    for (const event of calibrationEvents) {
      if (event.id > lastCalibrationEventId) {
        write(`Étalonnage · ${event.message}`, null, event.incident);
        lastCalibrationEventId = event.id;
      }
    }
    const interruption = state.lastInterruption;
    const newInterruption = interruption && lastInterruptionId !== interruption.orderId;
    lastInterruptionId = interruption?.orderId;
    if (newInterruption) {
      write(
        `Commande #${interruption.orderId} abandonnée · Verre retiré pendant le dosage vers ${formatMass(interruption.mass)} g.`,
        null,
        true,
      );
    }
    const warnings = state.doseWarnings || [];
    if ((warnings.at(-1)?.id || 0) < lastDoseWarningId) {
      lastDoseWarningId = 0;
    }
    for (const warning of warnings) {
      if (warning.id > lastDoseWarningId) {
        write(
          `Commande #${warning.orderId} · Pompe ${warning.pump} · dépassement de dose (${formatMass(warning.mass)} g versés pour ${formatMass(warning.target)} g).`,
          null,
          true,
        );
        lastDoseWarningId = warning.id;
      }
    }
    if (!previous?.connected) {
      write(previous ? "Connexion à l’ESP32 rétablie." : "Connexion à l’ESP32 établie.");
    }
    if (
      state.phase === "fault" &&
      (previous?.phase !== "fault" || previous.fault !== state.fault)
    ) {
      write(state.fault || "Préparation arrêtée par la station.", order, true);
    }
    if (previous?.phase === "fault" && state.phase !== "fault") {
      write(
        state.phase === "filling" ? "Dosage repris sur le même verre." : "Station réarmée.",
        order,
      );
    }
    const hasCalibrationEvents = Array.isArray(state.calibrationEvents);
    const calibrationOwnsSignal =
      hasCalibrationEvents && (state.calibrating || previous?.calibrating);
    if (
      previous?.sensorReady &&
      !state.sensorReady &&
      state.phase !== "fault" &&
      !calibrationOwnsSignal
    ) {
      write("Mesure de balance indisponible.", order, true);
    }
    if (state.sensorReady && !previous?.sensorReady && !calibrationOwnsSignal) {
      write("Mesure de balance disponible.");
    }
    if (!hasCalibrationEvents && state.calibrating && !previous?.calibrating) {
      write("Étalonnage de la balance en cours.");
    }
    if (!hasCalibrationEvents && previous?.calibrating && !state.calibrating) {
      write("Étalonnage de la balance terminé.");
    }
    if (state.glass && !previous?.glass) {
      write("Verre détecté sur la balance.", order);
    }
    if (!state.glass && previous?.glass && !newInterruption) {
      write("Verre retiré du plateau.", previous.order);
    }
    if (Number.isFinite(state.glassTare) && !Number.isFinite(previous?.glassTare)) {
      write(`Tare du verre effectuée · ${formatMass(state.glassTare)} g.`, order);
    }
    if (Array.isArray(state.motorStates)) {
      const previousDirections = new Map(
        previous?.motorStates?.map(({ pump, direction }) => [pump, direction]),
      );
      for (const { pump, direction, pwm } of state.motorStates) {
        const before = previousDirections.get(pump);
        if (before === direction) {
          continue;
        }
        if (state.phase === "motor-test" && (direction === "forward" || direction === "reverse")) {
          write(
            `Pompe ${pump} · essai sens ${direction === "forward" ? "avant" : "inverse"} · PWM ${pwm}/255.`,
          );
          continue;
        }
        if (direction === "forward") {
          write(`Pompe ${pump} · commande de dosage active.`, order);
        }
        if (direction === "reverse") {
          write(`Pompe ${pump} · commande de retour bouteille active.`);
        }
        if (direction === "stopped" && before && before !== "stopped") {
          write(`Pompe ${pump} · commande arrêtée.`, before === "forward" ? previous.order : null);
        }
      }
    }
    const newDose =
      previous?.order?.id !== order?.id || previous?.ingredientIndex !== state.ingredientIndex;
    if (state.phase === "filling" && (previous?.phase !== "filling" || newDose)) {
      if (!("glassTare" in state) && previous?.phase === "stabilizing") {
        write("Tare du verre effectuée.", order);
      }
      const item = order?.recipe.ingredients[state.ingredientIndex];
      if (item) {
        write(`${describePump(item)} · dosage en cours, cible ${item.grams} g.`, order);
      }
    }
    if (state.phase === "settling" && (previous?.phase !== "settling" || newDose)) {
      write(`Vérification du dosage · masse nette ${formatMass(state.mass)} g.`, order);
    }
    if (state.phase === "ready" && (previous?.phase !== "ready" || newDose)) {
      write(`Dosage terminé · ${formatMass(state.mass)} g.`, order);
    }
  }

  function onEvent(type, order, details = {}) {
    switch (type) {
      case "station-state":
        observeStation(order, details);
        break;
      case "station-offline":
        write("Connexion à l’ESP32 interrompue.", null, true);
        break;
      case "filling":
        write("Verre détecté sur la balance.", order);
        write("Tare de la balance effectuée, masse nette à 0 g.", order);
        break;
      case "pump-started":
        write(`${describePump(details.item)} · démarrage, cible ${details.item.grams} g.`, order);
        break;
      case "pump-stopped":
        write(
          `${describePump(details.item)} · arrêt après ${details.grams} g sur ${details.item.grams} g.`,
          order,
        );
        break;
      case "ready":
        if (details.grams !== undefined) {
          write(`Dosage terminé · ${details.grams} g.`, order);
        }
        break;
      case "interrupted":
        write(
          `Verre retiré pendant le dosage à ${details.grams} g. Commande abandonnée.`,
          order,
          true,
        );
        break;
      case "reset-during-dose":
        write(`Dosage interrompu par la réinitialisation à ${details.grams} g.`, order, true);
        break;
      case "collected":
        write("Verre retiré du plateau.", order);
        break;
    }
  }

  return { write, onEvent };
}
