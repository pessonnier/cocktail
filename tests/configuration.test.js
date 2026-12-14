import test from "node:test";
import assert from "node:assert/strict";
import { BarConfiguration } from "../web/configuration.js";
import { illustrations, drinkIllustration } from "../web/illustrations.js";
import { Dispenser } from "../web/simulator.js";
import { TwoPointCalibration, readMass } from "../web/scale.js";

test("affectations atomiques : permutation, doublon refusé et ingrédient déconnecté", () => {
  const config = new BarConfiguration();
  config.assignPumps(["tonic", "grenadine", "orange", "citron"]);
  assert.equal(config.liquids.orange.pump, 3);
  const before = config.snapshot();
  assert.throws(() => config.assignPumps(["orange", "orange", "tonic", "citron"]), /seule pompe/);
  assert.deepEqual(config.snapshot(), before);
  config.assignPumps(["", "grenadine", "orange", "citron"]);
  const machine = new Dispenser(() => {}, config);
  assert.throws(() => machine.add("python", "Moi"), /Affectez/);
  machine.add("java", "Moi");
  config.assignPumps(["", "grenadine", "", "citron"]);
  assert.throws(() => machine.placeGlass(), /n’a plus de pompe/);
  assert.equal(machine.glass, false);
});

test("boissons et recettes : CRUD, dépendances et restauration des réglages", () => {
  const config = new BarConfiguration();
  config.saveLiquid({ id: "test-litchi", name: "Jus de litchi" });
  config.saveLiquid({ id: "test-litchi", name: "Litchi frais" });
  assert.equal(config.liquids["test-litchi"].name, "Litchi frais");
  assert.equal(config.liquids["test-litchi"].pump, null);
  assert.throws(() => config.saveLiquid({ id: "doublon", name: "Litchi frais" }), /déjà/);
  assert.throws(() => config.saveLiquid({ name: "Sans identifiant" }));
  const recipe = {
    ...config.recipes[0],
    id: "tropical",
    name: "Tropical",
    ingredients: [{ liquid: "test-litchi", grams: 175.5 }],
  };
  config.saveRecipe(recipe);
  assert.throws(() => config.saveRecipe({ ...recipe, id: undefined }));
  assert.throws(() => config.deleteLiquid("test-litchi"), /utilisé/);
  config.saveRecipe({ ...recipe, ingredients: [{ liquid: "test-litchi", grams: 125 }] });
  assert.equal(config.recipes.at(-1).ingredients[0].grams, 125);
  assert.deepEqual(new BarConfiguration(config.snapshot()).snapshot(), config.snapshot());
  const bad = config.snapshot();
  bad.recipes[0].ingredients[0].grams = -1;
  assert.throws(() => new BarConfiguration(bad), /masse/);
  config.deleteRecipe("tropical");
  config.deleteLiquid("test-litchi");
  assert.equal(config.liquids["test-litchi"], undefined);
});

test("modifier ou supprimer une recette préserve les commandes existantes", () => {
  const config = new BarConfiguration();
  const machine = new Dispenser(() => {}, config);
  machine.add("java", "Alex");
  const recipe = config.recipes.find((item) => item.id === "java");
  config.saveRecipe({
    ...recipe,
    name: "Nouveau Java",
    ingredients: [{ liquid: "orange", grams: 50 }],
  });
  assert.equal(machine.recipe.name, "Java Sunrise");
  assert.equal(machine.recipe.ingredients[0].grams, 160);
  config.deleteRecipe("java");
  machine.placeGlass();
  while (machine.phase === "filling") {
    machine.tick(7);
  }
  assert.equal(machine.mass, 180);
  assert.equal(machine.recipe.name, "Java Sunrise");
  assert.throws(() => machine.add("java", "Camille"), /inconnue/);
});

test("une boisson utilisée uniquement dans la file reste protégée de la suppression", () => {
  const config = new BarConfiguration();
  config.saveLiquid({ id: "test-litchi", name: "Litchi" });
  config.assignPumps(["test-litchi", "grenadine", "tonic", "citron"]);
  config.saveRecipe({
    ...config.recipes[0],
    id: "tropical",
    name: "Tropical",
    ingredients: [{ liquid: "test-litchi", grams: 100 }],
  });
  const machine = new Dispenser(() => {}, config);
  machine.add("tropical", "Alex");
  config.deleteRecipe("tropical");
  assert.throws(
    () =>
      config.deleteLiquid(
        "test-litchi",
        machine.queue.map((order) => order.recipe),
      ),
    /utilisé/,
  );
  machine.cancel(machine.current.id);
  config.deleteLiquid("test-litchi", []);
  assert.equal(config.liquids["test-litchi"], undefined);
});

test("étalonnage : ordre 0/200, calcul des deux points et conversion d’une autre masse", () => {
  const session = new TwoPointCalibration();
  assert.throws(() => session.capture200(1234), /d’abord/);
  assert.throws(() => session.captureZero(NaN), /invalide/);
  session.captureZero(1000);
  assert.throws(() => session.capture200(1000), /200 g/);
  const calibration = session.capture200(51000);
  assert.equal(calibration.zeroRaw, 1000);
  assert.equal(calibration.countsPerGram, 250);
  assert.equal(readMass(1000, calibration), 0);
  assert.equal(readMass(51000, calibration), 200);
  assert.equal(readMass(19750, calibration), 75);
  const config = new BarConfiguration();
  config.setCalibration(calibration);
  assert.deepEqual(new BarConfiguration(config.snapshot()).calibration, calibration);
});

test("la tolérance de la balance est migrée, validée et restaurée", () => {
  const saved = new BarConfiguration().snapshot();
  delete saved.massToleranceGrams;
  const config = new BarConfiguration(saved);
  assert.equal(config.massToleranceGrams, 0.2);
  assert.throws(() => config.setMassTolerance(0), /tolérance/);
  assert.throws(() => config.setMassTolerance(2.01), /tolérance/);
  config.setMassTolerance(0.65);
  assert.equal(new BarConfiguration(config.snapshot()).massToleranceGrams, 0.65);
});

test("étalonnage : le service est suspendu, la file et le réglage précédent sont conservés", () => {
  const config = new BarConfiguration();
  const machine = new Dispenser(() => {}, config);
  machine.add("java", "Alex");
  const calibration = { ...config.calibration };
  machine.startCalibration();
  assert.equal(machine.placeGlass(), false);
  machine.referenceMass = 200;
  assert.equal(machine.measuredMass, 200);
  machine.tick(100);
  assert.equal(machine.mass, 0);
  machine.stopCalibration();
  assert.deepEqual(config.calibration, calibration);
  assert.equal(machine.queue.length, 1);
  assert.equal(machine.placeGlass(), true);
  machine.startCalibration();
  assert.equal(machine.forwardPump, null);
  machine.cancelCalibration();
  assert.deepEqual(config.calibration, calibration);
});

test("ingrédient et pompe sont enregistrés ensemble, remplacement cohérent", () => {
  const config = new BarConfiguration();
  config.saveLiquid({ id: "litchi", name: "Jus de litchi", group: "Jus", pump: 1 });
  assert.equal(config.liquids.orange.pump, null);
  assert.equal(config.liquids.litchi.pump, 1);
  const before = config.snapshot();
  assert.throws(() => config.saveLiquid({ id: "autre", name: "Autre", pump: 9 }));
  assert.deepEqual(config.snapshot(), before);
  assert.deepEqual(new BarConfiguration(before).snapshot(), before);
});

test("catégories extensibles, renommage et suppression seulement si vide", () => {
  const config = new BarConfiguration();
  config.saveCategory({ id: "favoris", name: "Favoris" });
  config.saveCategory({ id: "favoris", name: "Les favoris" });
  config.saveRecipe({ ...config.recipes[0], family: "favoris" });
  assert.throws(() => config.deleteCategory("favoris"), /Déplacez/);
  config.saveRecipe({ ...config.recipes[0], family: "fruit" });
  config.deleteCategory("favoris");
  assert.ok(!config.categories.some((item) => item.id === "favoris"));
  assert.ok(config.recipes.filter((item) => item.family === "bdd").length >= 30);
  assert.ok(Object.keys(config.liquids).length >= 70);
});

test("étalonnage configurable et capteur de polarité inversée", () => {
  const session = new TwoPointCalibration(500);
  session.captureZero(1000);
  const calibration = session.captureReference(-99000);
  assert.equal(calibration.referenceGrams, 500);
  assert.equal(readMass(-49000, calibration), 250);
  assert.equal(readMass(-99000, calibration), 500);
  assert.throws(() => new TwoPointCalibration(0));
  const config = new BarConfiguration();
  config.setCalibration(calibration);
  assert.deepEqual(new BarConfiguration(config.snapshot()).calibration, calibration);
});

test("migration v1 conserve les doses et ajoute la bibliothèque BdD", () => {
  const old = {
    version: 1,
    liquids: { orange: { name: "Orange", pump: 1 }, grenadine: { name: "Grenadine", pump: 2 } },
    recipes: [
      {
        id: "java",
        name: "Java modifié",
        code: "java",
        family: "fruit",
        tag: "",
        color: "orange",
        description: "",
        ingredients: [{ liquid: "orange", grams: 125 }],
      },
    ],
    calibration: { zeroRaw: 8370, countsPerGram: 420, calibratedAt: null },
  };
  const config = new BarConfiguration(old);
  assert.equal(config.recipes[0].name, "Java modifié");
  assert.equal(config.recipes[0].ingredients[0].grams, 125);
  assert.equal(config.liquids.orange.pump, 1);
  assert.equal(config.liquids.tonic.pump, null);
  assert.equal(config.calibration.referenceGrams, 200);
  assert.ok(config.recipes.some((recipe) => recipe.family === "bdd"));
});

test("placard : état booléen conservé indépendamment du raccordement", () => {
  const config = new BarConfiguration();
  config.saveLiquid({ id: "ananas", name: config.liquids.ananas.name, inCupboard: true });
  assert.equal(config.liquids.ananas.inCupboard, true);
  assert.equal(config.liquids.ananas.pump, null);
  assert.equal(new BarConfiguration(config.snapshot()).liquids.ananas.inCupboard, true);
  assert.throws(() =>
    config.saveLiquid({ id: "ananas", name: config.liquids.ananas.name, inCupboard: "oui" }),
  );
  const machine = new Dispenser(() => {}, config);
  assert.throws(() => machine.add("virgin-colada", "Alex"), /Affectez/);
});

test("ajout et suppression de pompe préservent les numéros physiques et les doses en attente", () => {
  const config = new BarConfiguration();
  const machine = new Dispenser(() => {}, config);
  machine.add("java", "Alex");
  const fifth = config.addPump();
  assert.equal(fifth, 5);
  config.setPump(3, { pwm: 190, flowMlMin: 180 });
  config.removePump(2);
  assert.deepEqual(
    config.pumps.map((pump) => pump.number),
    [1, 3, 4, 5],
  );
  assert.equal(config.liquids.grenadine.pump, null);
  assert.equal(config.liquids.tonic.pump, 3);
  assert.equal(config.pump(3).pwm, 190);
  assert.equal(machine.recipe.ingredients[1].grams, 20);
  assert.throws(() => machine.placeGlass(), /n’a plus de pompe/);
  config.saveLiquid({ id: "grenadine", name: "Grenadine", pump: 5 });
  assert.equal(machine.placeGlass(), true);
  assert.deepEqual(new BarConfiguration(config.snapshot()).pumps, config.pumps);
  assert.equal(config.addPump(), 2);
  assert.throws(() => config.addPump(), /Deux GPIO libres/);
  const saved = config.snapshot();
  saved.pumps.find((pump) => pump.number === 3).wiring = { driver: "drv8871", in1: 18, in2: 19 };
  const withFreePins = new BarConfiguration(saved);
  assert.equal(withFreePins.addPump(), 6);
  assert.throws(() => withFreePins.addPump(), /6 pompes/);
});

test("zéro pompe est valide et une pompe supprimée ne peut être affectée", () => {
  const config = new BarConfiguration();
  for (const pump of [...config.pumps]) {
    config.removePump(pump.number);
  }
  assert.equal(config.pumps.length, 0);
  assert.ok(Object.values(config.liquids).every((liquid) => liquid.pump === null));
  assert.equal(new BarConfiguration(config.snapshot()).pumps.length, 0);
  assert.throws(() =>
    config.saveLiquid({ id: "orange", name: config.liquids.orange.name, pump: 1 }),
  );
});

test("illustrations : choix persistant, catalogue varié et migration v2", () => {
  const config = new BarConfiguration();
  const java = config.recipes[0];
  config.saveRecipe({ ...java, illustration: "tiki" });
  assert.equal(new BarConfiguration(config.snapshot()).recipes[0].illustration, "tiki");
  assert.throws(
    () => config.saveRecipe({ ...java, illustration: "fantome" }),
    /Illustration inconnue/,
  );
  const old = config.snapshot();
  old.version = 2;
  for (const pump of old.pumps) {
    delete pump.number;
  }
  for (const liquid of Object.values(old.liquids)) {
    delete liquid.inCupboard;
  }
  for (const recipe of old.recipes) {
    delete recipe.illustration;
  }
  const migrated = new BarConfiguration(old);
  assert.equal(migrated.snapshot().version, 3);
  assert.equal(migrated.recipes[0].illustration, "highball");
  assert.equal(migrated.liquids.orange.inCupboard, false);
  assert.deepEqual(
    migrated.pumps.map((pump) => pump.number),
    [1, 2, 3, 4],
  );
  assert.ok(new Set(migrated.recipes.map((recipe) => recipe.illustration)).size >= 8);
});

test("catalogue graphique : 28 dessins différents, sélection contrôlée", () => {
  assert.equal(illustrations.length, 28);
  assert.equal(new Set(illustrations.map((item) => item.id)).size, 28);
  const drawings = illustrations.map((item) =>
    drinkIllustration({ id: "sample", illustration: item.id }, "sample"),
  );
  assert.equal(new Set(drawings).size, 28);
  assert.ok(drawings.every((drawing) => drawing.includes("<svg") && !drawing.includes("https://")));
});

test("Python Colada : catégorie pétillante, composition menthe concentrée/Coca-Cola et image dédiée", () => {
  const config = new BarConfiguration();
  const recipe = config.recipes.find((item) => item.name === "Python Colada");
  assert.ok(recipe);
  assert.equal(config.categories.find((item) => item.id === recipe.family).name, "Pétillantes");
  assert.deepEqual(
    recipe.ingredients.map((item) => [config.liquids[item.liquid].name, item.grams]),
    [
      ["Menthe concentrée", 10],
      ["Coca-Cola", 170],
    ],
  );
  assert.equal(recipe.illustration, "cola-mint");
});

function previousLibrary() {
  const saved = new BarConfiguration().snapshot();
  delete saved.libraryRevision;
  const added = new Set([
    "python-colada",
    "jus-fusion",
    "pomme-script",
    "orange-cola",
    "cola-mint",
    "cola-merge",
  ]);
  saved.recipes = saved.recipes.filter(({ id }) => !added.has(id));
  delete saved.liquids["menthe-concentree"];
  delete saved.liquids["coca-cola"];
  return saved;
}

test("nouvelle recette ajoutée aux réglages v3 sans toucher aux doses, pompes et étalonnage", () => {
  const old = previousLibrary();
  old.recipes[0].ingredients[0].grams = 125;
  old.calibration.referenceGrams = 500;
  const config = new BarConfiguration(old);
  assert.equal(config.recipes[0].ingredients[0].grams, 125);
  assert.deepEqual(config.pumps, old.pumps);
  assert.equal(config.calibration.referenceGrams, 500);
  assert.equal(config.recipes.filter((item) => item.name === "Python Colada").length, 1);
  assert.equal(config.libraryRevision, 2);
  config.deleteRecipe("python-colada");
  assert.ok(
    !new BarConfiguration(config.snapshot()).recipes.some((item) => item.name === "Python Colada"),
  );
});

test("mise à jour de catalogue réutilise les ingrédients et la catégorie déjà créés", () => {
  const old = previousLibrary();
  old.liquids["ma-menthe"] = {
    name: "Menthe concentrée",
    group: "Mes concentrés",
    pump: null,
    inCupboard: true,
  };
  old.liquids["mon-cola"] = { name: "Coca-Cola", group: "Mes sodas", pump: null, inCupboard: true };
  old.categories.find((item) => item.id === "fizz").name = "Les bulles";
  old.categories.push({ id: "mes-petillantes", name: "Pétillantes" });
  const config = new BarConfiguration(old);
  const recipe = config.recipes.find((item) => item.name === "Python Colada");
  assert.deepEqual(
    recipe.ingredients.map((item) => item.liquid),
    ["ma-menthe", "mon-cola"],
  );
  assert.equal(recipe.family, "mes-petillantes");
  assert.equal(config.liquids["ma-menthe"].inCupboard, true);
  assert.equal(Object.keys(config.liquids).length, 72);
});

test("retour bouteille : actif par défaut, désactivation conservée au rechargement", () => {
  const saved = new BarConfiguration().snapshot();
  assert.ok(saved.pumps.every((pump) => pump.returnToBottle === true));
  delete saved.pumps[0].returnToBottle;
  saved.pumps[1].returnToBottle = false;
  const config = new BarConfiguration(saved);
  assert.equal(config.pump(1).returnToBottle, true);
  config.setPump(3, { pwm: 190, flowMlMin: 180, returnToBottle: false });
  const restored = new BarConfiguration(config.snapshot());
  assert.equal(restored.pump(3).returnToBottle, false);
  assert.equal(restored.pump(2).returnToBottle, false);
  restored.setPump(3, { pwm: 180, flowMlMin: 170 });
  assert.equal(restored.pump(3).returnToBottle, false);
  assert.throws(
    () => restored.setPump(3, { pwm: 180, flowMlMin: 170, returnToBottle: "oui" }),
    /retour bouteille/,
  );
  assert.equal(restored.pump(3).returnToBottle, false);
  restored.removePump(3);
  restored.addPump(3);
  assert.equal(restored.pump(3).returnToBottle, true);
});

test("un catalogue plein conserve toutes les données et signale l’ajout en attente", () => {
  const old = previousLibrary();
  for (let index = 0; Object.keys(old.liquids).length < 120; index++) {
    old.liquids[`custom-${index}`] = {
      name: `Ingrédient ${index}`,
      group: "Autres",
      pump: null,
      inCupboard: false,
    };
  }
  const config = new BarConfiguration(old);
  assert.equal(Object.keys(config.liquids).length, 120);
  assert.equal(config.recipes.length, old.recipes.length);
  assert.equal(config.catalogUpdatePending, true);
});
