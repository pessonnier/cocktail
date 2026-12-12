import { BarConfiguration, wiringForPump } from "./configuration.js";
import { motorOutputPins } from "./hardware.js";
import { canEditConfiguration } from "./station-state.js";

export function pumpTerminals(wiring) {
  if (wiring.driver === "drv8871") {
    return { inputs: ["IN1", "IN2"], outputs: ["OUT1", "OUT2"] };
  }
  return wiring.channel === "B"
    ? { inputs: ["IN3", "IN4", "ENB"], outputs: ["OUT3", "OUT4"] }
    : { inputs: ["IN1", "IN2", "ENA"], outputs: ["OUT1", "OUT2"] };
}

function renderDiagram(wiring, number) {
  const { inputs, outputs } = pumpTerminals(wiring);
  const pins = [wiring.in1 ?? null, wiring.in2 ?? null, wiring.enable ?? null];
  const l298n = wiring.driver === "l298n";
  const power = l298n
    ? `<path class="wiring-power-wire" d="M214 33V23 M295 33V23"/>
       <text class="wiring-power-label" x="214" y="17" text-anchor="middle">+12 V</text>
       <text class="wiring-power-label" x="295" y="17" text-anchor="middle">+5 V</text>`
    : `<path class="wiring-power-wire" d="M256 33V17H281"/>
       <text class="wiring-power-label" x="288" y="22">VM · +12 V</text>`;
  const lines = inputs.map((input, index) => {
    const y = 81 + index * 29;
    return `<text x="20" y="${y + 5}">${pins[index] === null ? "—" : `GPIO${pins[index]}`}</text>
      <path d="M111 ${y}H181"/><text x="192" y="${y + 5}">${input}</text>`;
  });
  return `<svg class="wiring-diagram" viewBox="0 0 472 216" role="img" aria-labelledby="wiring-diagram-title">
    <title id="wiring-diagram-title">Pompe P${number} · ${l298n ? `L298N, canal ${wiring.channel}` : "DRV8871"} · ${inputs.map((input, index) => `${input} ${pins[index] === null ? "sans GPIO" : `sur GPIO${pins[index]}`}`).join(" · ")}</title>
    <rect x="9" y="33" width="102" height="132" rx="8" class="wiring-controller"/>
    <rect x="181" y="33" width="150" height="132" rx="8" class="wiring-driver-box"/>
    <rect x="389" y="61" width="74" height="83" rx="8" class="wiring-motor-box"/>
    <text class="wiring-title" x="20" y="58">ESP32</text>
    <text class="wiring-title" x="192" y="58">${l298n ? `L298N · ${wiring.channel}` : "DRV8871"}</text>
    ${lines.join("")}
    <text x="321" y="89" text-anchor="end">${outputs[0]}</text>
    <text x="321" y="118" text-anchor="end">${outputs[1]}</text>
    <path class="wiring-motor-wire" d="M331 84H389 M331 113H389"/>
    <text class="wiring-title" x="426" y="108" text-anchor="middle">P${number}</text>
    ${power}
    <path class="wiring-ground-wire" d="M60 165V185H256V165 M256 185H282"/>
    <text class="wiring-power-label" x="288" y="190">GND commun</text>
  </svg>`;
}

export function setupMotorWiring({
  machine,
  configuration,
  saveConfiguration,
  escapeHtml,
  onChange,
}) {
  const $ = (selector) => document.querySelector(selector);
  const form = $("#wiring-form");
  const picker = $("#wiring-pump");
  const driver = $("#wiring-driver");
  const channel = $("#wiring-channel");
  const in1 = $("#wiring-in1");
  const in2 = $("#wiring-in2");
  const enable = $("#wiring-enable");
  const feedback = $("#wiring-feedback");
  const cancel = $("#wiring-cancel");
  const supportsWiring = !machine.remote || machine.api.pumpWiring;
  let draft = new Map();
  let baseRevision;
  let busy = false;
  let previousPumps;
  let previousDiagram;

  const options = motorOutputPins
    .map((pin) => `<option value="${pin}">GPIO${pin}</option>`)
    .join("");
  for (const select of [in1, in2, enable]) {
    select.innerHTML = `<option value="">Choisir un GPIO</option>${options}`;
  }

  function canSave() {
    return (
      supportsWiring &&
      (!machine.remote || (canEditConfiguration(machine) && !machine.queue.length))
    );
  }

  function render(pumps) {
    const key = JSON.stringify(pumps.map(({ number, name }) => [number, name]));
    if (key !== previousPumps) {
      const selected = picker.value;
      picker.innerHTML = pumps
        .map(
          ({ number, name }) =>
            `<option value="${number}">P${number} · ${escapeHtml(name)}</option>`,
        )
        .join("");
      if (pumps.some(({ number }) => String(number) === selected)) {
        picker.value = selected;
      }
      previousPumps = key;
    }
    const pump = configuration.pump(Number(picker.value));
    $("#wiring-empty").hidden = Boolean(pump);
    $("#wiring-layout").hidden = !pump;
    if (!pump) {
      return false;
    }
    const wiring = draft.get(pump.number) || wiringForPump(pump);
    const diagramKey = JSON.stringify([pump.number, wiring]);
    if (diagramKey !== previousDiagram) {
      const { inputs } = pumpTerminals(wiring);
      driver.value = wiring.driver;
      channel.value = wiring.channel || "A";
      in1.value = wiring.in1 ?? "";
      in2.value = wiring.in2 ?? "";
      enable.value = wiring.enable ?? "";
      $("#wiring-channel-field").hidden = $("#wiring-enable-field").hidden = !inputs[2];
      [$("#wiring-in1-label").textContent, $("#wiring-in2-label").textContent] = inputs;
      $("#wiring-enable-label").textContent = inputs[2] || "";
      $("#wiring-diagram").innerHTML = renderDiagram(wiring, pump.number);
      $("#wiring-caption").textContent = inputs[2]
        ? `Retirez le cavalier ${inputs[2]} et reliez cette entrée à GND par 10 kΩ. Pour alimenter la logique en +5 V externe, retirez le cavalier 5V-EN.`
        : "IN1 commande le dosage par PWM, IN2 le retour vers la bouteille.";
      previousDiagram = diagramKey;
    }
    const stale = draft.size > 0 && baseRevision !== configuration.revision;
    for (const field of [driver, channel, in1, in2, enable]) {
      field.disabled = busy || !supportsWiring || stale;
    }
    picker.disabled = busy;
    $("#wiring-save").disabled = busy || !draft.size || stale || !canSave();
    cancel.hidden = !draft.size;
    cancel.disabled = busy;
    let status = "";
    if (!supportsWiring) {
      status = "Mettez à jour le firmware de l’ESP32 pour modifier le câblage.";
    } else if (stale) {
      status =
        "Les réglages ont changé. Annulez vos modifications pour afficher le câblage actuel.";
    } else if (draft.size && !canSave()) {
      status = "Libérez la file et attendez que la station soit au repos pour enregistrer.";
    } else if (draft.size) {
      status = `${draft.size} pompe${draft.size === 1 ? " modifiée" : "s modifiées"} · aperçu avant enregistrement`;
    } else if (!machine.remote) {
      status = "Démo · les réglages sont enregistrés dans ce navigateur.";
    }
    if ($("#wiring-status").textContent !== status) {
      $("#wiring-status").textContent = status;
    }
    return Boolean(draft.size);
  }

  picker.addEventListener("change", onChange);
  for (const field of [driver, channel, in1, in2, enable]) {
    field.addEventListener("change", () => {
      const number = Number(picker.value);
      const active = wiringForPump(configuration.pump(number));
      const readPin = (select) => (select.value === "" ? null : Number(select.value));
      const wiring = { driver: driver.value, in1: readPin(in1), in2: readPin(in2) };
      if (wiring.driver === "l298n") {
        wiring.channel = channel.value;
        wiring.enable = readPin(enable);
      }
      if (!draft.size) {
        baseRevision = configuration.revision;
      }
      if (
        Object.keys(wiring).every((key) => wiring[key] === active[key]) &&
        wiring.driver === active.driver
      ) {
        draft.delete(number);
      } else {
        draft.set(number, wiring);
      }
      feedback.textContent = "";
      onChange();
    });
  }
  cancel.addEventListener("click", () => {
    draft.clear();
    feedback.textContent = "";
    onChange();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!canSave() || busy || !draft.size || baseRevision !== configuration.revision) {
      return;
    }
    busy = true;
    onChange();
    try {
      const next = configuration.snapshot();
      for (const pump of next.pumps) {
        if (draft.has(pump.number)) {
          pump.wiring = draft.get(pump.number);
        }
      }
      await saveConfiguration(new BarConfiguration(next).snapshot());
      draft = new Map();
      feedback.classList.remove("error");
      feedback.textContent = machine.remote
        ? "Câblage enregistré sur l’ESP32."
        : "Câblage enregistré dans la démo.";
    } catch (error) {
      feedback.classList.add("error");
      feedback.textContent = error.message;
    } finally {
      busy = false;
      onChange();
    }
  });
  return render;
}
