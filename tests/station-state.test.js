import test from "node:test";
import assert from "node:assert/strict";
import { BarConfiguration } from "../web/configuration.js";
import { Dispenser } from "../web/simulator.js";
import { RemoteDispenser } from "../web/api.js";
import { canEditConfiguration, canPlaceGlass } from "../web/station-state.js";
import { stationPresentation } from "../web/station-view.js";

function state(phase = "waiting", extra = {}) {
  return { phase, queue: [], returns: [], glass: false, calibrating: false, ...extra };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

test("préconditions : un retour ne bloque pas le verre, mais bloque les réglages", () => {
  const configuration = new BarConfiguration();
  const machine = new Dispenser(() => {}, configuration);
  machine.add("java", "Alex");
  assert.equal(canEditConfiguration(machine), true);
  for (const phase of ["stabilizing", "filling", "settling", "ready", "fault", "calibrating"]) {
    assert.equal(canEditConfiguration(state(phase)), false);
    machine.phase = phase;
    assert.equal(canPlaceGlass(machine, configuration), false);
  }
  machine.phase = "waiting";
  machine.pumpReturns.begin(1, machine.clockMs);
  assert.equal(canEditConfiguration(machine), false);
  assert.equal(canPlaceGlass(machine, configuration), true);
  assert.equal(canEditConfiguration(state("waiting", { configurationAllowed: false })), false);
  assert.equal(canEditConfiguration(state("waiting", { remote: true, connected: false })), false);
});

test("live : prêt à retirer pendant le retour, puis défaut prioritaire sur l’étalonnage", () => {
  const configuration = new BarConfiguration();
  const machine = new Dispenser(() => {}, configuration);
  machine.add("java", "Alex");
  machine.phase = "ready";
  machine.pumpReturns.begin(1, machine.clockMs);
  let view = stationPresentation(machine, configuration);
  assert.equal(view.summary, "Boisson prête");
  assert.match(view.pumpStatus, /pouvez retirer le verre/);
  assert.match(view.pumpStatus, /P1 \(10 s\)/);
  assert.equal(view.removeLabel, "Retirer le verre");
  machine.phase = "fault";
  machine.calibrating = true;
  view = stationPresentation(machine, configuration);
  assert.equal(view.summary, "Station arrêtée");
  assert.equal(view.pumpStatus, "Toutes les pompes sont arrêtées");
  assert.equal(view.placeDisabled, true);
  machine.remote = true;
  machine.connected = false;
  assert.equal(
    stationPresentation(machine, configuration).pumpStatus,
    "État des pompes indisponible",
  );
});

test("HTTP : une ancienne réponse ne remplace ni l’état ni l’étalonnage récent", async () => {
  const configuration = new BarConfiguration();
  const old = deferred();
  const recent = deferred();
  const requests = [old, recent];
  const machine = new RemoteDispenser(
    { request: () => requests.shift().promise },
    configuration,
    "client",
    () => {},
  );
  const first = machine.command("calibration/reference");
  const second = machine.command("calibration/finish");
  const latestConfig = configuration.snapshot();
  latestConfig.revision += 2;
  latestConfig.calibration.referenceGrams = 500;
  recent.resolve({ state: state(), configuration: latestConfig });
  await second;
  old.resolve({
    state: state("calibrating", { calibrating: true }),
    configuration: new BarConfiguration().snapshot(),
  });
  await first;
  assert.equal(machine.phase, "waiting");
  assert.equal(configuration.revision, latestConfig.revision);
  assert.equal(configuration.calibration.referenceGrams, 500);
});

test("HTTP : l’échec tardif d’une lecture ne masque pas une connexion rétablie", async () => {
  const old = deferred();
  const recent = deferred();
  const requests = [old, recent];
  const machine = new RemoteDispenser(
    { request: () => requests.shift().promise },
    new BarConfiguration(),
    "client",
    () => {},
  );
  const first = machine.refresh();
  const rejection = assert.rejects(first, /ancienne lecture/);
  const second = machine.refresh();
  recent.resolve(state());
  await second;
  old.reject(new Error("ancienne lecture"));
  await rejection;
  assert.equal(machine.connected, true);
});

test("notifications : une nouvelle boisson prête est signalée même après une coupure", () => {
  const events = [];
  const configuration = new BarConfiguration();
  const machine = new RemoteDispenser({}, configuration, "client", (type) => events.push(type));
  const order = (id) => ({ id, recipe: configuration.recipes[0], clientId: "client" });
  machine.accept(state("ready", { queue: [order(1)] }), 1);
  machine.accept(state("ready", { queue: [order(2)] }), 2);
  machine.accept(state("ready", { queue: [order(2)] }), 3);
  assert.deepEqual(events, ["turn", "ready"]);
});
