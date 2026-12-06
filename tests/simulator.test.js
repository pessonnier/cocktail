import test from "node:test";
import assert from "node:assert/strict";
import { Dispenser } from "../web/simulator.js";
import { recipes, liquids, totalMass } from "../web/recipes.js";

function finish(machine) {
  for (let i = 0; i < 500 && machine.phase === "filling"; i++) machine.tick();
  assert.equal(machine.phase, "ready");
}

test("chaque recette respecte sa masse et attend le retrait avant de passer au suivant", () => {
  for (const recipe of recipes) {
    const events = [];
    const machine = new Dispenser((type, order) =>
      events.push([type, order.id]),
    );
    const first = machine.add(recipe.id, "Alex", true);
    const second = machine.add("python", "Camille", true);
    for (let i = 0; i < 10; i++) machine.tick();
    assert.equal(machine.mass, 0, "aucune pompe ne tourne sans verre");
    assert.equal(machine.placeGlass(), true);
    assert.equal(
      machine.cancel(first.id),
      false,
      "impossible d'annuler pendant le dosage",
    );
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
    assert.equal(
      machine.mass,
      totalMass(recipe),
      "pompes arrêtées une fois prêt",
    );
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

test("retirer le verre en cours coupe le dosage sans valider la commande", () => {
  const events = [];
  const machine = new Dispenser((type) => events.push(type));
  const order = machine.add("java", "Moi", true);
  machine.placeGlass();
  machine.tick(17);
  machine.removeGlass();
  assert.ok(events.includes("interrupted"));
  assert.equal(machine.current.id, order.id);
  assert.equal(machine.served, 0);
  machine.tick(100);
  assert.equal(machine.mass, 0);
  machine.placeGlass();
  finish(machine);
  assert.equal(machine.mass, 180);
});

test("les événements matériels identifient chaque dosage et la masse à l’interruption", () => {
  const events = [];
  const machine = new Dispenser((type, order, details) => events.push([type, order.id, details]));
  const { id } = machine.add("java", "Alex");
  const [orange, grenadine] = recipes.find((recipe) => recipe.id === "java").ingredients;
  machine.placeGlass();
  machine.tick(160);
  machine.tick(7);
  machine.removeGlass();
  assert.deepEqual(events, [
    ["turn", id, undefined],
    ["glass-detected", id, undefined],
    ["tared", id, undefined],
    ["filling", id, undefined],
    ["pump-started", id, { item: orange }],
    ["pump-stopped", id, { item: orange, grams: 160 }],
    ["pump-started", id, { item: grenadine }],
    ["pump-stopped", id, { item: grenadine, grams: 7, reason: "glass-removed" }],
    ["interrupted", id, { mass: 167 }],
  ]);
  machine.placeGlass();
  machine.tick(3);
  machine.reset();
  assert.deepEqual(events.at(-1), ["pump-stopped", id, { item: orange, grams: 3, reason: "reset" }]);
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
  machine.placeGlass();
  finish(machine);
  assert.equal(machine.cancel(first.id), false);
  machine.removeGlass();
  assert.equal(machine.queue.length, 0);
  assert.equal(machine.phase, "waiting");
  for (let i = 0; i < 12; i++) machine.add("java", "Alex");
  assert.throws(() => machine.add("java", "Alex"), /pleine/);
  machine.reset();
  assert.equal(machine.queue.length, 0);
  assert.equal(machine.glass, false);
  assert.equal(machine.served, 0);
});

test("référentiel : identifiants uniques, pompes existantes et masses positives", () => {
  assert.equal(
    new Set(recipes.map((recipe) => recipe.id)).size,
    recipes.length,
  );
  for (const recipe of recipes) {
    assert.ok(recipe.ingredients.length > 0);
    for (const item of recipe.ingredients) {
      assert.ok(liquids[item.liquid]);
      assert.ok(item.grams > 0);
    }
  }
});
