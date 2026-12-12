import { totalMass } from "./recipes.js";

/** Le sens vient des sorties PWM transmises, jamais d'une estimation du temps de dosage. */
export function circuitState(machine, configuration) {
  const offline = machine.remote && !machine.connected;
  const stopped = machine.phase === "fault" || machine.calibrating;
  const currentIngredient = machine.recipe?.ingredients[machine.ingredientIndex];
  const currentPump = configuration.liquids[currentIngredient?.liquid]?.pump;
  const liquids = Object.entries(configuration.liquids);
  const pumps = configuration.pumps.map((pump) => {
    const [liquidId, liquid] = liquids.find(([, item]) => item.pump === pump.number) || [];
    const motor = machine.motorStates?.find((item) => item.pump === pump.number);
    let direction = "unknown";
    if (!offline && stopped) {
      direction = "stopped";
    } else if (!offline && motor && ["forward", "reverse", "stopped"].includes(motor.direction)) {
      direction = motor.pwm > 0 ? motor.direction : "stopped";
    }
    let status = "État indisponible";
    if (offline) {
      status = "Connexion perdue";
    } else if (
      machine.phase === "motor-test" &&
      direction !== "stopped" &&
      direction !== "unknown"
    ) {
      status = direction === "forward" ? "Essai avant" : "Essai inverse";
    } else if (direction === "forward") {
      status =
        machine.priming && currentPump === pump.number ? "Amorçage vers le verre" : "Vers le verre";
    } else if (direction === "reverse") {
      status = "Retour bouteille";
    } else if (direction === "stopped") {
      const returning = machine.returns?.some((job) => job.pump === pump.number);
      status = returning && !stopped ? "Pause de sens" : "À l’arrêt";
    }
    return {
      number: pump.number,
      liquidId,
      name: liquid?.name || "Non affectée",
      direction,
      status,
      pwm: motor?.pwm || 0,
    };
  });
  const tare = !offline && Number.isFinite(machine.glassTare) ? machine.glassTare : null;
  let tareStatus = "Posez un verre";
  if (offline) {
    tareStatus = "Connexion perdue";
  } else if (tare !== null) {
    tareStatus = "Verre soustrait de la mesure";
  } else if (machine.calibrating) {
    tareStatus = "Étalonnage de la balance";
  } else if (machine.glass) {
    tareStatus = "En attente de la tare";
  }
  return {
    pumps,
    tare,
    tareStatus,
    glass: !offline && machine.glass,
    measuredMass: !offline && machine.sensorReady !== false ? machine.measuredMass : null,
    target: machine.current?.manual ? 500 : machine.recipe ? totalMass(machine.recipe) : 0,
  };
}

/** Garde les mêmes éléments SVG entre les mesures pour ne pas relancer les animations. */
export function setupStationCircuit({
  root,
  escapeHtml,
  formatMass,
  idPrefix = "",
  selectable = false,
}) {
  let signature = "";
  let glassY = 0;
  const id = (name) => idPrefix + name;
  const element = (name) => root.querySelector("#" + id(name));
  function build(pumps) {
    glassY = Math.max(1, pumps.length) * 40 + 35;
    const height = glassY + 105;
    const channels = pumps
      .map((pump, index) => {
        const y = 24 + index * 40;
        const nozzle = 266 + index * 9;
        return `<g class="circuit-channel" data-pump="${pump.number}" data-direction="unknown"${selectable ? ' role="button" tabindex="-1" aria-disabled="true"' : ""}>
        <title>Pompe ${pump.number} · ${escapeHtml(pump.name)}</title>
        <path class="tube-track" d="M25 ${y} H${nozzle - 8} Q${nozzle} ${y} ${nozzle} ${y + 8} V${glassY - 12}"/>
        <path class="tube-flow" d="M25 ${y} H${nozzle - 8} Q${nozzle} ${y} ${nozzle} ${y + 8} V${glassY - 12}"/>
        <g class="circuit-bottle"><path d="M10 ${y - 19}h10v8l4 4v24q0 3-3 3H9q-3 0-3-3v-24l4-4z"/><path class="bottle-liquid" d="M9 ${y + 1}h12v15H9z"/><path d="M10 ${y - 14}h10"/></g>
        <text class="circuit-ingredient" x="34" y="${y - 8}" clip-path="url(#${id("circuit-label-clip")})">${escapeHtml(pump.name)}</text>
        <text class="circuit-status" x="34" y="${y + 16}"></text>
        <g transform="translate(158 ${y})" class="circuit-motor">
          <circle class="motor-housing" r="17"/>
          <g class="motor-rotor"><circle r="10"/><path d="M0-10V10M-8.7-5l17.4 10M-8.7 5L8.7-5"/><circle class="motor-hub" r="3"/></g>
          <text class="motor-number" x="29" y="-8">P${pump.number}</text>
        </g>
        <text class="circuit-arrow" x="213" y="${y + 5}" text-anchor="middle">·</text>
        ${selectable ? `<rect class="circuit-pick-area" x="1" y="${y - 20}" width="238" height="40" rx="4" aria-hidden="true"/>` : ""}
      </g>`;
      })
      .join("");
    root.innerHTML = `<svg class="station-circuit" viewBox="0 0 340 ${height}" role="${selectable ? "group" : "img"}" aria-labelledby="${id("circuit-title")} ${id("circuit-description")}">
      <title id="${id("circuit-title")}">Bouteilles, moteurs, tuyaux et verre sur la balance</title><desc id="${id("circuit-description")}"></desc>
      <defs><clipPath id="${id("circuit-label-clip")}"><rect x="34" width="105" height="${height}"/></clipPath><clipPath id="${id("circuit-glass-clip")}"><path d="M263 ${glassY + 4}h58l-7 58q-1 5-6 5h-32q-5 0-6-5z"/></clipPath></defs>
      ${channels}
      <g id="${id("scale-glass")}" class="circuit-glass"><rect id="${id("scale-liquid")}" class="circuit-liquid" x="260" width="65" y="${glassY + 67}" height="0" clip-path="url(#${id("circuit-glass-clip")})"/><path class="glass-outline" d="M260 ${glassY}h64l-7 62q-1 8-9 8h-32q-8 0-9-8z"/><path class="glass-shine" d="M272 ${glassY + 12}l3 32"/></g>
      <rect class="circuit-scale" x="250" y="${glassY + 73}" width="84" height="22" rx="5"/><text id="${id("scale-display")}" class="circuit-scale-mass" x="292" y="${glassY + 88}" text-anchor="middle">0,0 g</text>
      <g class="circuit-tare" data-tare="pending"><path class="tare-glass-icon" d="M10 ${glassY + 8}h20l-3 25H13zM7 ${glassY + 39}h26M20 ${glassY + 36}v6"/><text class="circuit-tare-label" x="43" y="${glassY + 18}">TARE DU VERRE</text><text id="${id("live-tare")}" class="circuit-tare-value" x="43" y="${glassY + 44}">— g</text><text id="${id("live-tare-status")}" class="circuit-tare-status" x="9" y="${glassY + 67}"></text></g>
    </svg>`;
  }
  return function renderCircuit(
    machine,
    configuration,
    view = circuitState(machine, configuration),
  ) {
    const nextSignature = JSON.stringify(view.pumps.map((pump) => [pump.number, pump.name]));
    if (signature !== nextSignature) {
      signature = nextSignature;
      build(view.pumps);
    }
    for (const pump of view.pumps) {
      const row = root.querySelector(`[data-pump="${pump.number}"]`);
      row.dataset.direction = pump.direction;
      row.querySelector(".circuit-status").textContent = pump.status;
      row.querySelector(".circuit-arrow").textContent =
        pump.direction === "forward" ? "→" : pump.direction === "reverse" ? "←" : "·";
    }
    element("scale-glass").classList.toggle("present", view.glass);
    const fill =
      view.glass && !machine.calibrating
        ? Math.max(0, Math.min(57, view.target ? (machine.mass / view.target) * 57 : 0))
        : 0;
    const liquid = element("scale-liquid");
    liquid.setAttribute("height", fill);
    liquid.setAttribute("y", glassY + 67 - fill);
    element("scale-display").textContent = `${formatMass(view.measuredMass)} g`;
    element("live-tare").textContent = `${formatMass(view.tare)} g`;
    element("live-tare-status").textContent = view.tareStatus;
    root.querySelector(".circuit-tare").dataset.tare = view.tare === null ? "pending" : "captured";
    element("circuit-description").textContent =
      view.pumps.map((pump) => `Pompe ${pump.number}, ${pump.name} : ${pump.status}`).join(". ") +
      `. Tare du verre : ${formatMass(view.tare)} grammes.`;
  };
}
