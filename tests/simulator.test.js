import test from "node:test";
import assert from "node:assert/strict";
import { Dispenser } from "../web/simulator.js";
import { BarConfiguration } from "../web/configuration.js";
import { recipes, liquids, totalMass } from "../web/recipes.js";
import { pumpDirectionPauseMs, pumpReturnDurationMs } from "../web/hardware.js";

function finish(machine) {
  for (let i = 0; i < 500 && machine.phase === "filling"; i++) {
    machine.tick();
  }
  assert.equal(machine.phase, "ready");
}

test("chaque recette respecte sa masse et attend le retrait avant de passer au suivant", () => {
  for (const recipe of recipes) {
    const events = [];
    const config = new BarConfiguration();
    const assignments = recipe.ingredients.map((item) => item.liquid);
    while (assignments.length < 4) {
      assignments.push("");
    }
    config.assignPumps(assignments);
    const machine = new Dispenser((type, order) => events.push([type, order.id]), config);
    const first = machine.add(recipe.id, "Alex", true);
    const second = machine.add(recipe.id, "Camille", true);
    for (let i = 0; i < 10; i++) {
      machine.tick();
    }
    assert.equal(machine.mass, 0, "aucune pompe ne tourne sans verre");
    assert.equal(machine.placeGlass(), true);
    assert.equal(machine.cancel(first.id), false, "impossible d'annuler pendant le dosage");
    const doses = recipe.ingredients.map(() => 0);
    while (machine.phase === "filling") {
      const index = machine.ingredientIndex;
      const before = machine.mass;
      machine.tick(7); // Pas ne divisant pas exactement toutes les doses.
      doses[index] += machine.mass - before;
    }
    assert.deepEqual(
      doses,
      recipe.ingredients.map((item) => item.grams),
    );
    assert.equal(machine.mass, totalMass(recipe));
    assert.equal(machine.current.id, first.id);
    assert.equal(machine.queue.length, 2);
    assert.equal(machine.served, 0);
    machine.tick(1000);
    assert.equal(machine.mass, totalMass(recipe), "pompes arrêtées une fois prêt");
    assert.equal(events.filter(([type]) => type === "ready").length, 1);
    assert.equal(machine.placeGlass(), false);
    machine.removeGlass();
    assert.equal(machine.current.id, second.id);
    assert.equal(machine.phase, "waiting");
    assert.equal(machine.served, 1);
    assert.deepEqual(events.at(-1), ["turn", second.id]);
    machine.tick();
    assert.equal(machine.mass, 0, "le suivant doit poser son propre verre");
  }
});

test("retirer le verre en cours arrête le dosage et avance la file sans compter la boisson", () => {
  const events = [];
  const machine = new Dispenser((type) => events.push(type));
  machine.add("java", "Moi", true);
  const next = machine.add("java", "Suivant", true);
  machine.placeGlass();
  machine.tick(17);
  machine.removeGlass();
  assert.ok(events.includes("interrupted"));
  assert.equal(machine.current.id, next.id);
  assert.equal(machine.served, 0);
  machine.tick(100);
  assert.equal(machine.mass, 0);
  machine.placeGlass();
  finish(machine);
  assert.equal(machine.mass, 180);
});

test("annulation, file vide, capacité et entrées invalides", () => {
  const machine = new Dispenser();
  assert.equal(machine.placeGlass(), false);
  assert.equal(machine.removeGlass(), false);
  assert.throws(() => machine.add("inconnu", "Alex"));
  assert.throws(() => machine.add("java", "  "));
  const first = machine.add("java", "Alex");
  const second = machine.add("python", "Camille");
  assert.equal(machine.cancel(second.id), true);
  assert.equal(machine.cancel(second.id), false);
  assert.equal(machine.returns.length, 0);
  machine.placeGlass();
  finish(machine);
  assert.equal(machine.cancel(first.id), false);
  machine.removeGlass();
  assert.equal(machine.queue.length, 0);
  assert.equal(machine.phase, "waiting");
  for (let i = 0; i < 12; i++) {
    machine.add("java", "Alex");
  }
  assert.throws(() => machine.add("java", "Alex"), /pleine/);
  machine.reset();
  assert.equal(machine.queue.length, 0);
  assert.equal(machine.glass, false);
  assert.equal(machine.served, 0);
});

test("annuler le cocktail attendu ramène le liquide de toutes les pompes configurées", () => {
  const config = new BarConfiguration();
  config.setPump(2, { ...config.pump(2), returnToBottle: false });
  const machine = new Dispenser(() => {}, config);
  const first = machine.add("java", "Alex");
  const next = machine.add("java", "Camille");
  assert.equal(machine.cancel(first.id), true);
  assert.equal(machine.current.id, next.id);
  assert.equal(machine.phase, "returning");
  assert.equal(machine.placeGlass(), false);
  machine.tick(0, pumpDirectionPauseMs - 1);
  assert.ok(machine.motorStates.every((motor) => motor.direction === "stopped"));
  machine.tick(0, 1);
  assert.ok(machine.motorStates.every((motor) => motor.direction === "reverse"));
  machine.tick(0, pumpReturnDurationMs);
  assert.equal(machine.phase, "waiting");
  assert.ok(machine.motorStates.every((motor) => motor.direction === "stopped"));
  assert.equal(machine.served, 0);
  assert.equal(machine.placeGlass(), true);
});

test("référentiel : identifiants uniques, pompes existantes et masses positives", () => {
  assert.equal(new Set(recipes.map((recipe) => recipe.id)).size, recipes.length);
  for (const recipe of recipes) {
    assert.ok(recipe.ingredients.length > 0);
    for (const item of recipe.ingredients) {
      assert.ok(liquids[item.liquid]);
      assert.ok(item.grams > 0);
    }
  }
});

test("retours parallèles : dose suivante immédiate et retrait sans attendre", () => {
  const events = [];
  const config = new BarConfiguration();
  for (const pump of config.pumps) {
    config.setPump(pump.number, { ...pump, returnToBottle: true });
  }
  const machine = new Dispenser((type) => events.push(type), config);
  machine.add("java", "Alex");
  machine.add("java", "Sam");
  machine.placeGlass();
  const first = machine.recipe.ingredients[0];
  machine.tick(first.grams);
  assert.equal(machine.phase, "filling");
  assert.equal(machine.ingredientIndex, 1);
  assert.equal(machine.returnRemainingMs, 10000);
  const before = machine.mass;
  machine.tick(1, 10);
  assert.equal(machine.mass, before + 1, "another pump pours without waiting for return");
  finish(machine);
  assert.equal(machine.phase, "ready");
  assert.ok(machine.returns.length);
  assert.equal(events.filter((type) => type === "ready").length, 1);
  machine.removeGlass();
  assert.equal(machine.served, 1);
  assert.equal(machine.queue.length, 1);
  assert.ok(machine.returns.length);
  assert.equal(machine.forwardPump, null);
  machine.placeGlass();
  assert.equal(machine.forwardPump, null, "same pump reverses direction safely");
  machine.tick(1, 49);
  assert.equal(machine.mass, 0);
  machine.tick(1, 1);
  assert.equal(machine.mass, 1);
});

test("retrait à chaque étape, arrêt, étalonnage et redémarrage", () => {
  for (let removal = 0; removal < 100; ++removal) {
    const config = new BarConfiguration();
    for (const pump of config.pumps) {
      config.setPump(pump.number, { ...pump, returnToBottle: true });
    }
    const machine = new Dispenser(() => {}, config);
    machine.add("java", "Alex");
    machine.placeGlass();
    for (let step = 0; step < removal; ++step) {
      machine.tick(3, 100);
    }
    const completed = machine.phase === "ready";
    machine.removeGlass();
    const served = machine.served;
    for (let step = 0; step < 120; ++step) {
      machine.tick(999, 100);
      assert.equal(machine.mass, 0);
      assert.equal(machine.forwardPump, null);
      assert.equal(machine.served, served);
    }
    assert.equal(served, completed ? 1 : 0);
    assert.equal(machine.returns.length, 0);
    const rebooted = new Dispenser(() => {}, new BarConfiguration(config.snapshot()));
    assert.equal(rebooted.queue.length, 0);
    assert.equal(rebooted.returns.length, 0);
  }
  const config = new BarConfiguration();
  config.setPump(1, { ...config.pump(1), returnToBottle: true });
  const machine = new Dispenser(() => {}, config);
  config.saveRecipe({
    ...config.recipes[0],
    id: "solo",
    name: "Dose seule",
    ingredients: [{ liquid: "orange", grams: 3 }],
  });
  machine.add("solo", "Alex");
  machine.placeGlass();
  machine.tick();
  machine.removeGlass();
  machine.startCalibration();
  assert.equal(machine.returns.length, 0);
  machine.cancelCalibration();
  machine.stop();
  machine.tick(999, 30000);
  assert.equal(machine.forwardPump, null);
  assert.equal(machine.returns.length, 0);
  assert.equal(machine.placeGlass(), false);
});

test("enchaînements de recettes : toutes les paires de pompes configurées", () => {
  const config = new BarConfiguration();
  const liquidsByPump = Object.entries(config.liquids).filter(([, liquid]) => liquid.pump);
  for (const pump of config.pumps) {
    config.setPump(pump.number, { ...pump, returnToBottle: true });
  }
  for (const [first] of liquidsByPump) {
    for (const [second] of liquidsByPump) {
      config.saveRecipe({
        ...config.recipes[0],
        id: "pair",
        name: "Paire test",
        ingredients:
          first === second
            ? [{ liquid: first, grams: 2 }]
            : [
                { liquid: first, grams: 1 },
                { liquid: second, grams: 1 },
              ],
      });
      const machine = new Dispenser(() => {}, config);
      machine.add("pair", "Alex");
      machine.add("pair", "Sam");
      machine.placeGlass();
      machine.tick(1, 10);
      assert.equal(machine.phase, "filling");
      machine.tick(1, 10);
      assert.equal(machine.phase, "ready");
      assert.equal(machine.mass, 2);
      machine.removeGlass();
      assert.ok(machine.returns.length);
      assert.equal(machine.cancel(machine.current.id), true);
      for (let i = 0; i < 110; ++i) {
        machine.tick(100, 100);
        assert.equal(machine.forwardPump, null);
      }
      assert.equal(machine.returns.length, 0);
    }
  }
});

test("arrêt pendant un dosage : le retrait ne réarme pas les moteurs", () => {
  const machine = new Dispenser();
  machine.add("java", "Alex");
  machine.placeGlass();
  machine.tick();
  machine.stop();
  machine.removeGlass();
  assert.equal(machine.phase, "fault");
  assert.equal(machine.placeGlass(), false);
  machine.tick(999, 30000);
  assert.equal(machine.mass, 0);
  assert.equal(machine.forwardPump, null);
});
