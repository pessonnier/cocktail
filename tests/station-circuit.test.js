import test from "node:test";
import assert from "node:assert/strict";
import { BarConfiguration } from "../web/configuration.js";
import { Dispenser } from "../web/simulator.js";
import { circuitState, setupStationCircuit } from "../web/station-circuit.js";
import { JSDOM } from "jsdom";

function simulation() {
  const configuration = new BarConfiguration();
  for (const pump of configuration.pumps) {
    configuration.setPump(pump.number, { ...pump, returnToBottle: true });
  }
  const machine = new Dispenser(() => {}, configuration);
  machine.add("java", "Alex");
  return { machine, configuration };
}

test("circuit : vers le verre, pause de sens, retour et dosage simultanés", () => {
  const { machine, configuration } = simulation();
  assert.equal(machine.glassTare, null);
  machine.placeGlass();
  assert.equal(machine.glassTare, 60);
  assert.equal(machine.grossMass, 60);
  assert.equal(circuitState(machine, configuration).pumps[0].direction, "forward");
  machine.tick(machine.recipe.ingredients[0].grams);
  let view = circuitState(machine, configuration);
  assert.equal(view.pumps[0].direction, "stopped");
  assert.equal(view.pumps[0].status, "Pause de sens");
  assert.equal(view.pumps[1].direction, "forward");
  machine.tick(0, 49);
  assert.equal(circuitState(machine, configuration).pumps[0].direction, "stopped");
  machine.tick(0, 1);
  view = circuitState(machine, configuration);
  assert.equal(view.pumps[0].direction, "reverse");
  assert.equal(view.pumps[1].direction, "forward");
  assert.equal(machine.grossMass, machine.mass + 60);
  while (machine.phase !== "ready") {
    machine.tick(999, 100);
  }
  machine.removeGlass();
  assert.equal(machine.glassTare, null);
  assert.equal(machine.grossMass, 0);
  assert.ok(
    circuitState(machine, configuration).pumps.some((pump) => pump.direction === "reverse"),
  );
  assert.ok(
    circuitState(machine, configuration).pumps.every((pump) => pump.direction !== "forward"),
  );
  machine.stop();
  assert.ok(
    circuitState(machine, configuration).pumps.every((pump) => pump.direction === "stopped"),
  );
});

test("station réelle : utilise les PWM transmis, ne déduit pas la rotation de la phase", () => {
  const { machine, configuration } = simulation();
  const state = {
    remote: true,
    connected: true,
    phase: "filling",
    glass: true,
    glassTare: 73.2,
    queue: machine.queue,
    recipe: machine.recipe,
    ingredientIndex: 0,
    motorStates: [
      { pump: 1, direction: "stopped", pwm: 0 },
      { pump: 2, direction: "reverse", pwm: 180 },
    ],
  };
  const view = circuitState(state, configuration);
  assert.equal(view.pumps[0].direction, "stopped");
  assert.equal(view.pumps[1].direction, "reverse");
  assert.equal(view.tare, 73.2);
  state.motorStates = null;
  assert.ok(circuitState(state, configuration).pumps.every((pump) => pump.direction === "unknown"));
  state.connected = false;
  assert.ok(
    circuitState(state, configuration).pumps.every((pump) => pump.status === "Connexion perdue"),
  );
  state.connected = true;
  state.calibrating = true;
  assert.ok(circuitState(state, configuration).pumps.every((pump) => pump.direction === "stopped"));
});

test("dessin : conserve les rotors entre les mesures et traite les noms comme du texte", () => {
  const { machine, configuration } = simulation();
  configuration.liquids.orange.name = "<script>intrusion</script>";
  const dom = new JSDOM('<div id="circuit"></div>');
  const root = dom.window.document.querySelector("#circuit");
  const safe = (value) =>
    String(value).replace(
      /[&<>"']/g,
      (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
    );
  const render = setupStationCircuit({
    root,
    escapeHtml: safe,
    formatMass: (value) => (Number.isFinite(value) ? value.toFixed(1) : "—"),
  });
  machine.placeGlass();
  render(machine, configuration);
  const rotor = root.querySelector(".motor-rotor");
  const diagram = root.querySelector("svg");
  machine.tick(1);
  render(machine, configuration);
  assert.equal(root.querySelector(".motor-rotor"), rotor);
  assert.equal(root.querySelector("svg"), diagram);
  assert.equal(root.querySelector("script"), null);
  assert.equal(root.querySelector("#live-tare").textContent, "60.0 g");
  assert.ok(Number(root.querySelector("#scale-liquid").getAttribute("height")) > 0);
  render(
    {
      recipe: machine.recipe,
      glass: false,
      calibrating: true,
      mass: 200,
      measuredMass: 200,
      phase: "calibrating",
      motorStates: [],
      glassTare: null,
    },
    configuration,
  );
  assert.equal(
    root.querySelector("#scale-liquid").getAttribute("height"),
    "0",
    "A calibration weight is not liquid in a glass",
  );
  configuration.pumps = [];
  render(machine, configuration);
  assert.equal(root.querySelectorAll(".circuit-channel").length, 0);
  assert.ok(root.querySelector("#scale-glass"));
  dom.window.close();
});
