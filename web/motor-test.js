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

  function render(pumps) {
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
      button.disabled = busy || !reachable || active || !machine.motorTestAvailable || !selected;
    }
    stop.disabled = busy || !reachable || !active;
    pwm.disabled = selector.disabled = busy || active || !selected;
    const hint = description();
    if (status.textContent !== hint) {
      status.textContent = hint;
    }

    $("#motor-test-empty").hidden = pumps.length > 0;
    $("#motor-outputs").hidden = !pumps.length;
    const rows = pumps.map(({ number, name, direction, pwm }) => ({
      number,
      name,
      direction,
      in1: direction === "unknown" ? "—" : direction === "forward" ? pwm : 0,
      in2: direction === "unknown" ? "—" : direction === "reverse" ? pwm : 0,
    }));
    const rowsKey = JSON.stringify(rows);
    if (rowsKey !== previousOutputs) {
      outputs.innerHTML = rows
        .map(
          ({ number, name, direction, in1, in2 }) =>
            `<tr data-test-pump="${number}" data-direction="${direction}"><th scope="row">P${number}<small>${escapeHtml(name)}</small></th><td>${DIRECTIONS[direction]}</td><td>${in1}</td><td>${in2}</td></tr>`,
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
