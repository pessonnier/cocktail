export function setupManualDose({ machine, configuration, formatMass }) {
  const $ = (selector) => document.querySelector(selector);
  const form = $("#manual-form");
  const picker = $("#manual-liquid");
  const finish = $("#manual-finish");
  const status = $("#manual-status");
  const feedback = $("#manual-feedback");
  const masses = $("#manual-masses");
  let busy = false;
  let previousOptions;
  let previousMasses;

  function render() {
    form.hidden = !machine.remote || !Array.isArray(machine.manualMasses);
    if (form.hidden) {
      status.textContent = machine.remote
        ? "Mettez à jour le firmware de l’ESP32 pour utiliser le dosage manuel."
        : "Connectez-vous à l’ESP32 pour commander les pompes.";
      return;
    }
    const liquids = Object.entries(configuration.liquids)
      .filter(([, liquid]) => configuration.pump(liquid.pump))
      .sort(([, a], [, b]) => a.pump - b.pump);
    const options = liquids.map(([id, liquid]) => [id, `P${liquid.pump} · ${liquid.name}`]);
    const optionKey = JSON.stringify(options);
    if (optionKey !== previousOptions) {
      const selected = picker.value;
      picker.replaceChildren(
        ...options.map(([id, label]) => {
          const option = document.createElement("option");
          option.value = id;
          option.textContent = label;
          return option;
        }),
      );
      if (options.some(([id]) => id === selected)) {
        picker.value = selected;
      }
      previousOptions = optionKey;
    }
    $("#manual-start").disabled =
      busy || !machine.connected || !machine.manualAvailable || !options.length;
    finish.disabled =
      busy || !machine.connected || !machine.current?.manual || machine.phase !== "filling";
    let message = "File vide requise. Posez un verre et attendez la tare.";
    if (!machine.connected) {
      message = "Connexion à l’ESP32 interrompue.";
    } else if (machine.phase === "fault") {
      message = `${machine.fault} Ouvrez le Live pour reprendre ou recommencer.`;
    } else if (machine.manualAvailable) {
      message = "Station prête. Choisissez un ingrédient et une masse.";
    } else if (machine.current?.manual) {
      message = "Versement ou vérification en cours.";
    }
    if (status.textContent !== message) {
      status.textContent = message;
    }
    const activeLiquid =
      machine.phase !== "ready" &&
      machine.current?.manual &&
      machine.recipe?.ingredients[0]?.liquid;
    const totals = new Map(machine.manualMasses.map(({ liquid, grams }) => [liquid, grams]));
    const readings = liquids.map(([id, liquid]) => {
      const live =
        activeLiquid === id && Number.isFinite(machine.manualDoseMass) ? machine.manualDoseMass : 0;
      return [liquid.name, `${formatMass((totals.get(id) || 0) + live)} g`];
    });
    const massKey = JSON.stringify(readings);
    if (previousMasses !== massKey) {
      masses.replaceChildren(
        ...readings.map(([label, amount]) => {
          const row = document.createElement("li");
          const mass = document.createElement("strong");
          mass.textContent = amount;
          row.append(label, mass);
          return row;
        }),
      );
      previousMasses = massKey;
    }
  }

  async function send(action) {
    if (busy) {
      return;
    }
    busy = true;
    feedback.textContent = "";
    render();
    try {
      await action();
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      busy = false;
      render();
    }
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    send(() => machine.manualDose(picker.value, $("#manual-grams").valueAsNumber));
  });
  finish.addEventListener("click", () => send(() => machine.manualFinish()));
  return render;
}
