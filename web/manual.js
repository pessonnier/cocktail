export function setupManualDose({ machine, configuration, formatMass, onChange, onRecipeSaved }) {
  const $ = (selector) => document.querySelector(selector);
  const status = $("#manual-status");
  const feedback = $("#manual-feedback");
  const list = $("#manual-pumps");
  const template = $("#manual-pump-template");
  const diagram = $("#manual-circuit");
  const save = $("#manual-save");
  const saveDialog = $("#manual-save-dialog");
  const saveForm = $("#manual-save-form");
  const saveFeedback = $("#manual-save-feedback");
  const saveStatus = $("#manual-save-status");
  const takeover = $("#manual-takeover");
  const resume = $("#manual-resume");
  let busy = false;
  let previousPumps;
  let cards = [];
  let recipeOrderId;
  let savedRecipeOrderId;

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
    if (machine.phase === "motor-test") {
      return "Attendez la fin de l’essai moteur avant de verser.";
    }
    if (machine.returningAfterCancellation) {
      return "Attendez la fin du retour bouteille avant de verser.";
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
      return machine.manualTakeoverAvailable
        ? "Passez en dosage manuel pour garder le verre et arrêter la suite de la recette."
        : "Attendez que la file de commandes soit vide.";
    }
    return "Posez un verre vide et attendez la tare.";
  }

  function buildCard(pump) {
    const row = template.content.firstElementChild.cloneNode(true);
    row.dataset.manualPump = pump.number;
    row.querySelector(".manual-pump-number").textContent = `Pompe ${pump.number}`;
    row.querySelector(".manual-pump-name").textContent = pump.name;
    const starts = [...row.querySelectorAll(".manual-pump-start")];
    const stop = row.querySelector(".manual-pump-stop");
    stop.setAttribute("aria-label", `Arrêter ${pump.name}, pompe ${pump.number}`);
    for (const button of starts) {
      const grams = Number(button.dataset.grams);
      button.setAttribute("aria-label", `Ajouter ${grams} g de ${pump.name}, pompe ${pump.number}`);
      button.addEventListener("click", () => send(() => machine.manualDose(pump.liquidId, grams)));
    }
    stop.addEventListener("click", () => send(() => machine.manualFinish(machine.current.id)));
    return {
      row,
      starts,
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
    takeover.hidden = !reachable || !machine.manualTakeoverAvailable;
    takeover.disabled = busy;
    resume.hidden = !reachable || machine.phase !== "fault" || !machine.canResume;
    resume.disabled = busy;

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
      currentManual || machine.manualRecipeOrderId
        ? machine.manualMasses?.map(({ liquid, grams }) => [liquid, grams])
        : [],
    );
    for (const [index, pump] of pumps.entries()) {
      const { row, starts, stop, reading, state } = cards[index];
      const active = Boolean(pump.liquidId && pump.liquidId === activeLiquid);
      const measured =
        active && Number.isFinite(machine.manualDoseMass) ? machine.manualDoseMass : 0;
      row.dataset.direction = pump.direction;
      state.textContent = pump.status;
      reading.textContent = `${formatMass(
        reachable && pump.liquidId ? (totals.get(pump.liquidId) || 0) + measured : null,
      )} g`;
      const canPour = Boolean(pump.liquidId && !busy && reachable && machine.manualAvailable);
      for (const button of starts) {
        button.disabled = !canPour;
      }
      stop.disabled = !active || busy || !reachable || machine.phase !== "filling";
      const circuitRow = diagram.querySelector(`[data-pump="${pump.number}"]`);
      circuitRow.setAttribute("aria-label", `Ajouter 1 g de ${pump.name}, pompe ${pump.number}`);
      circuitRow.setAttribute("aria-disabled", String(!canPour));
      circuitRow.setAttribute("tabindex", canPour ? "0" : "-1");
    }
    save.disabled = busy || !reachable || !machine.manualRecipeAvailable;
    $("#manual-save-confirm").disabled =
      save.disabled || recipeOrderId !== machine.manualRecipeOrderId;
    $("#manual-save-cancel").disabled = busy;
    $("#manual-saved-recipes").hidden =
      !savedRecipeOrderId || savedRecipeOrderId !== machine.manualRecipeOrderId;
    const saveHint = $("#manual-saved-recipes").hidden
      ? reachable && machine.manualRecipeOrderId && machine.returns?.length
        ? "La recette peut être enregistrée après le retour bouteille."
        : ""
      : "Cocktail enregistré dans les recettes.";
    if (saveStatus.textContent !== saveHint) {
      saveStatus.textContent = saveHint;
    }
    if (saveDialog.open && recipeOrderId !== machine.manualRecipeOrderId) {
      saveFeedback.textContent = "La composition a changé. Fermez puis rouvrez l’enregistrement.";
    }
  }

  async function send(action, message = feedback) {
    if (busy) {
      return;
    }
    busy = true;
    message.textContent = "";
    onChange();
    try {
      await action();
    } catch (error) {
      message.textContent = error.message;
    } finally {
      busy = false;
      onChange();
    }
  }

  function selectPump(event) {
    const row = event.target.closest('[data-pump][aria-disabled="false"]');
    if (row) {
      list.querySelector(`[data-manual-pump="${row.dataset.pump}"] [data-grams="1"]`).click();
    }
  }
  diagram.addEventListener("click", selectPump);
  diagram.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!event.repeat) {
        selectPump(event);
      }
    }
  });
  takeover.addEventListener("click", () => send(() => machine.manualTakeover(machine.current.id)));
  resume.addEventListener("click", () => send(() => machine.resume(machine.current.id)));
  save.addEventListener("click", () => {
    recipeOrderId = machine.manualRecipeOrderId;
    saveForm.reset();
    saveFeedback.textContent = "";
    const ingredients = machine.manualMasses.filter(({ grams }) => Math.round(grams * 10) > 0);
    $("#manual-recipe-ingredients").replaceChildren(
      ...ingredients.map(({ liquid, grams }) => {
        const row = document.createElement("li");
        const label = document.createElement("label");
        const input = document.createElement("input");
        input.type = "number";
        input.min = "0";
        input.max = "500";
        input.step = "0.1";
        input.required = true;
        input.dataset.liquid = liquid;
        input.value = (Math.round(grams * 10) / 10).toString();
        label.append(`${configuration.liquids[liquid]?.name || liquid} (g)`, input);
        row.append(label);
        return row;
      }),
    );
    saveDialog.showModal();
    $("#manual-recipe-name").focus();
    onChange();
  });
  $("#manual-save-cancel").addEventListener("click", () => saveDialog.close());
  saveDialog.addEventListener("cancel", (event) => {
    if (busy) {
      event.preventDefault();
    }
  });
  saveForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!$("#manual-save-confirm").disabled) {
      send(async () => {
        const ingredients = [...saveForm.querySelectorAll("input[data-liquid]")]
          .map((input) => ({ liquid: input.dataset.liquid, grams: input.valueAsNumber }))
          .filter(({ grams }) => grams !== 0);
        await machine.saveManualRecipe(
          recipeOrderId,
          $("#manual-recipe-name").value.trim(),
          ingredients,
        );
        savedRecipeOrderId = recipeOrderId;
        saveDialog.close();
        onRecipeSaved();
      }, saveFeedback);
    }
  });
  return render;
}
