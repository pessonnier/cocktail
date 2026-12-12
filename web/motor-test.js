const DIRECTIONS = {
  forward: "Avant",
  reverse: "Inverse",
  stopped: "Arrêt",
  unknown: "—",
};

export function setupMotorTest({ machine, configuration, escapeHtml, onChange }) {
  const $ = (selector) => document.querySelector(selector);
  const selector = $("#motor-test-pump");
  const pwm = $("#motor-test-pwm");
  const status = $("#motor-test-status");
  const feedback = $("#motor-test-feedback");
  const stop = $("#motor-test-stop");
  const starts = [...document.querySelectorAll("[data-motor-test]")];
  const outputs = $("#motor-test-outputs");
  let busy = false;
  let previousPumps;
  let previousOutputs;

  function selectPwm() {
    pwm.value = configuration.pump(Number(selector.value))?.pwm ?? "";
  }

  function description() {
    if (!machine.remote) {
      return "Connectez-vous à l’ESP32 pour tester les moteurs.";
    }
    if (!machine.connected) {
      return "Connexion à l’ESP32 interrompue.";
    }
    if (typeof machine.motorTestAvailable !== "boolean") {
      return "Mettez à jour le firmware de l’ESP32 pour tester les moteurs.";
    }
    if (machine.motorTest) {
      const { pump, direction, pwm } = machine.motorTest;
      return `Essai en cours · P${pump} · ${DIRECTIONS[direction]} · PWM ${pwm}/255`;
    }
    if (machine.phase === "fault") {
      return machine.fault || "Station arrêtée. Réarmez depuis le Live.";
    }
    if (machine.queue.length) {
      return "Libérez la file de commandes avant de tester une pompe.";
    }
    if (machine.returns?.length) {
      return "Attendez la fin du retour bouteille.";
    }
    if (!machine.motorTestAvailable) {
      return "Libérez le plateau et attendez que la station soit au repos.";
    }
    return configuration.pumps.length
      ? "Prêt pour un essai."
      : "Ajoutez une pompe dans les réglages.";
  }

  function render(pumps, wiringPending) {
    const pumpsKey = JSON.stringify(
      pumps.map(({ number, name }) => [number, name, configuration.pump(number).pwm]),
    );
    if (pumpsKey !== previousPumps) {
      const selected = Number(selector.value);
      selector.innerHTML = pumps
        .map(
          ({ number, name }) =>
            `<option value="${number}">P${number} · ${escapeHtml(name)}</option>`,
        )
        .join("");
      if (pumps.some(({ number }) => number === selected)) {
        selector.value = selected;
      }
      selectPwm();
      previousPumps = pumpsKey;
    }
    const selected = configuration.pump(Number(selector.value));
    const reachable = machine.remote && machine.connected;
    const active = Boolean(machine.motorTest);
    for (const button of starts) {
      button.disabled =
        busy || !reachable || active || wiringPending || !machine.motorTestAvailable || !selected;
    }
    stop.disabled = busy || !reachable || !active;
    pwm.disabled = selector.disabled = busy || active || !selected;
    const hint =
      wiringPending && !active
        ? "Enregistrez ou annulez le câblage avant un essai."
        : description();
    if (status.textContent !== hint) {
      status.textContent = hint;
    }

    $("#motor-test-empty").hidden = pumps.length > 0;
    $("#motor-outputs").hidden = !pumps.length;
    const rows = pumps.map(({ number, name, direction, pwm }) => {
      const wiring = wiringForPump(configuration.pump(number));
      const { inputs } = pumpTerminals(wiring);
      const l298n = wiring.driver === "l298n";
      const values = [
        direction === "forward" ? (l298n ? 1 : pwm) : 0,
        direction === "reverse" ? (l298n ? 1 : pwm) : 0,
        pwm,
      ];
      const pins = [wiring.in1, wiring.in2, wiring.enable];
      return {
        number,
        name,
        direction,
        driver: l298n ? `L298N ${wiring.channel}` : "DRV8871",
        signals: inputs.map(
          (input, index) =>
            `${input} · GPIO${pins[index]} = ${direction === "unknown" ? "—" : values[index]}`,
        ),
      };
    });
    const rowsKey = JSON.stringify(rows);
    if (rowsKey !== previousOutputs) {
      outputs.innerHTML = rows
        .map(
          ({ number, name, direction, driver, signals }) =>
            `<tr data-test-pump="${number}" data-direction="${direction}"><th scope="row">P${number}<small>${escapeHtml(name)} · ${driver}</small></th><td>${DIRECTIONS[direction]}</td><td>${signals.map((signal) => `<span>${signal}</span>`).join("")}</td></tr>`,
        )
        .join("");
      previousOutputs = rowsKey;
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

  selector.addEventListener("change", selectPwm);
  for (const button of starts) {
    button.addEventListener("click", () => {
      if (!button.disabled && pwm.reportValidity()) {
        send(() =>
          machine.startMotorTest(
            Number(selector.value),
            button.dataset.motorTest,
            pwm.valueAsNumber,
          ),
        );
      }
    });
  }
  stop.addEventListener("click", () => {
    if (!stop.disabled) {
      send(() => machine.stopMotorTest());
    }
  });
  return render;
}
import { wiringForPump } from "./configuration.js";
import { pumpTerminals } from "./motor-wiring.js";
