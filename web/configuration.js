import {
  recipes as defaultRecipes,
  liquids as defaultLiquids,
  categories as defaultCategories,
  LIBRARY_REVISION,
} from "./recipes.js";

import { updateLibrary } from "./catalog.js";
import { motorOutputPins, pumpSlots } from "./hardware.js";
import { illustrations, defaultIllustration } from "./illustrations.js";

export const PUMP_COUNT = pumpSlots.filter((slot) => slot.defaultEnabled).length;
export const MAX_PUMPS = pumpSlots.length;
export const STORAGE_KEY = "code-cocktails.config.v3";
export const DEFAULT_MASS_TOLERANCE = 0.2;
export const factoryCalibration = {
  zeroRaw: 8370,
  countsPerGram: 420,
  referenceGrams: 200,
  calibratedAt: null,
};
const copy = (value) => JSON.parse(JSON.stringify(value));
const validId = (id) => typeof id === "string" && /^[a-z0-9-]{1,64}$/.test(id);
const colors = ["orange", "green", "red", "yellow"];
const normalize = (value) => value.trim().toLocaleLowerCase("fr");

export function wiringForPump(pump) {
  if (pump.wiring) {
    return pump.wiring;
  }
  const { in1, in2 } = pumpSlots.find((slot) => slot.number === pump.number);
  return { driver: "drv8871", in1, in2 };
}

function factoryPumpSettings({ in1, in2, enable, channel }) {
  const settings = { pwm: 255, flowMlMin: 200 };
  if (enable !== undefined) {
    settings.wiring = { driver: "l298n", in1, in2, enable, channel };
  }
  return settings;
}

function wiringPins({ in1, in2, enable }) {
  return enable === undefined ? [in1, in2] : [in1, in2, enable];
}

function validateWiring(wiring, usedPins) {
  if (
    !wiring ||
    (wiring.driver === "l298n"
      ? !["A", "B"].includes(wiring.channel) || !motorOutputPins.includes(wiring.enable)
      : wiring.driver !== "drv8871" || "channel" in wiring || "enable" in wiring) ||
    !wiringPins(wiring).every((pin) => motorOutputPins.includes(pin))
  ) {
    throw new Error("Choisissez un pilote et des GPIO disponibles pour chaque borne.");
  }
  for (const pin of wiringPins(wiring)) {
    if (usedPins.has(pin)) {
      throw new Error(`GPIO${pin} est utilisé plusieurs fois.`);
    }
    usedPins.add(pin);
  }
}

/** Modèle partagé avec le contrat API du firmware. Aucun accès au stockage ici. */
export class BarConfiguration {
  constructor(saved) {
    this.liquids = {};
    this.recipes = [];
    this.categories = [];
    this.pumps = [];
    this.revision = 0;
    this.calibration = { ...factoryCalibration };
    if (!saved) {
      saved = {
        version: 3,
        libraryRevision: LIBRARY_REVISION,
        liquids: defaultLiquids,
        recipes: defaultRecipes,
        categories: defaultCategories,
        pumps: pumpSlots
          .filter((slot) => slot.defaultEnabled)
          .map((slot) => ({ number: slot.number, ...factoryPumpSettings(slot) })),
        calibration: this.calibration,
      };
    }
    if (
      ![1, 2, 3].includes(saved.version) ||
      !saved.liquids ||
      Array.isArray(saved.liquids) ||
      !Array.isArray(saved.recipes)
    ) {
      throw new Error("Configuration invalide.");
    }
    if (saved.version === 1) {
      const additions = Object.fromEntries(
        Object.entries(defaultLiquids)
          .filter(([id]) => !Object.hasOwn(saved.liquids, id))
          .map(([id, liquid]) => [id, { ...liquid, pump: null }]),
      );
      saved = {
        ...saved,
        liquids: { ...additions, ...saved.liquids },
        recipes: [
          ...saved.recipes,
          ...defaultRecipes.filter(
            (recipe) =>
              recipe.family === "bdd" && !saved.recipes.some((item) => item.id === recipe.id),
          ),
        ],
      };
    }
    saved = updateLibrary(saved);
    this.libraryRevision = saved.libraryRevision ?? 0;
    if (!Number.isInteger(this.libraryRevision) || this.libraryRevision < 0) {
      throw new Error("Révision de catalogue invalide.");
    }
    this.catalogUpdatePending = this.libraryRevision < LIBRARY_REVISION;
    const pumps =
      saved.pumps ??
      pumpSlots
        .filter((slot) => slot.defaultEnabled)
        .map((slot) => ({ number: slot.number, ...factoryPumpSettings(slot) }));
    if (!Array.isArray(pumps) || pumps.length > MAX_PUMPS) {
      throw new Error("Liste de pompes invalide.");
    }
    for (const [index, pump] of pumps.entries()) {
      if (saved.version === 3 && !Number.isInteger(pump.number)) {
        throw new Error("Numéro de pompe invalide.");
      }
      this.addPump(saved.version < 3 ? index + 1 : pump.number, pump);
    }
    this.revision = Number.isInteger(saved.revision) && saved.revision >= 0 ? saved.revision : 0;
    for (const category of saved.categories || defaultCategories) {
      this.saveCategory(category);
    }
    if (Object.keys(saved.liquids).length > 120 || saved.recipes.length > 100) {
      throw new Error("Le catalogue dépasse la capacité de la station.");
    }
    for (const [id, liquid] of Object.entries(saved.liquids)) {
      if (saved.version === 3 && typeof liquid.inCupboard !== "boolean") {
        throw new Error("Disponibilité dans le placard invalide.");
      }
      this.saveLiquid({
        id,
        name: liquid.name,
        group: liquid.group || "Autres",
        inCupboard: liquid.inCupboard ?? false,
      });
    }
    const assignments = this.pumps.map((pump) => {
      const entries = Object.entries(saved.liquids).filter(
        ([, liquid]) => liquid.pump === pump.number,
      );
      if (entries.length > 1) {
        throw new Error("Une pompe ne peut servir qu’un ingrédient.");
      }
      return entries[0]?.[0] || "";
    });
    for (const liquid of Object.values(saved.liquids)) {
      if (
        liquid.pump !== null &&
        (!Number.isInteger(liquid.pump) || liquid.pump < 1 || !this.pump(liquid.pump))
      ) {
        throw new Error("Pompe invalide.");
      }
    }
    this.assignPumps(assignments);
    const ids = new Set();
    for (const recipe of saved.recipes) {
      if (ids.has(recipe.id)) {
        throw new Error("Identifiant de recette en double.");
      }
      ids.add(recipe.id);
      this.saveRecipe(recipe);
    }
    this.setCalibration({
      ...saved.calibration,
      referenceGrams: saved.calibration?.referenceGrams ?? 200,
    });
    this.setMassTolerance(
      Object.hasOwn(saved, "massToleranceGrams")
        ? saved.massToleranceGrams
        : DEFAULT_MASS_TOLERANCE,
    );
  }
  snapshot() {
    return copy({
      version: 3,
      libraryRevision: this.libraryRevision,
      revision: this.revision,
      liquids: this.liquids,
      recipes: this.recipes,
      categories: this.categories,
      pumps: this.pumps,
      calibration: this.calibration,
      massToleranceGrams: this.massToleranceGrams,
    });
  }
  replace(saved) {
    const next = new BarConfiguration(saved);
    for (const id of Object.keys(this.liquids)) {
      delete this.liquids[id];
    }
    Object.assign(this.liquids, next.liquids);
    this.recipes.splice(0, this.recipes.length, ...next.recipes);
    this.categories.splice(0, this.categories.length, ...next.categories);
    this.pumps = next.pumps;
    this.libraryRevision = next.libraryRevision;
    this.catalogUpdatePending = next.catalogUpdatePending;
    this.calibration = next.calibration;
    this.massToleranceGrams = next.massToleranceGrams;
    this.revision = next.revision;
  }
  saveCategory({ id, name }) {
    name = typeof name === "string" ? name.trim() : "";
    if (!validId(id) || !name || name.length > 32) {
      throw new Error("La catégorie doit avoir un nom de 1 à 32 caractères.");
    }
    if (
      this.categories.some((item) => item.id !== id && normalize(item.name) === normalize(name))
    ) {
      throw new Error("Cette catégorie existe déjà.");
    }
    const index = this.categories.findIndex((item) => item.id === id);
    if (index >= 0) {
      this.categories[index] = { id, name };
    } else {
      if (this.categories.length >= 32) {
        throw new Error("La station accepte 32 catégories.");
      }
      this.categories.push({ id, name });
    }
  }
  deleteCategory(id) {
    if (this.recipes.some((recipe) => recipe.family === id)) {
      throw new Error("Déplacez les recettes de cette catégorie avant de la supprimer.");
    }
    const index = this.categories.findIndex((item) => item.id === id);
    if (index < 0) {
      throw new Error("Catégorie inconnue.");
    }
    this.categories.splice(index, 1);
  }
  saveLiquid({ id, name, group, pump, inCupboard }) {
    name = typeof name === "string" ? name.trim() : "";
    group = typeof group === "string" ? group.trim() : this.liquids[id]?.group || "Autres";
    if (!validId(id) || !name || name.length > 48 || !group || group.length > 32) {
      throw new Error("Nom d’ingrédient ou famille invalide.");
    }
    if (
      Object.entries(this.liquids).some(
        ([key, item]) => key !== id && normalize(item.name) === normalize(name),
      )
    ) {
      throw new Error("Cet ingrédient existe déjà.");
    }
    if (!Object.hasOwn(this.liquids, id) && Object.keys(this.liquids).length >= 120) {
      throw new Error("La station accepte 120 ingrédients.");
    }
    inCupboard = inCupboard === undefined ? (this.liquids[id]?.inCupboard ?? false) : inCupboard;
    if (typeof inCupboard !== "boolean") {
      throw new Error("La disponibilité dans le placard doit être cochée ou décochée.");
    }
    pump = pump === undefined ? (this.liquids[id]?.pump ?? null) : pump;
    if (pump !== null && (!Number.isInteger(pump) || pump < 1 || !this.pump(pump))) {
      throw new Error("Pompe invalide.");
    }
    // Une seule mutation : l’ingrédient et sa pompe sont enregistrés ensemble.
    if (pump !== null) {
      for (const [key, liquid] of Object.entries(this.liquids)) {
        if (key !== id && liquid.pump === pump) {
          liquid.pump = null;
        }
      }
    }
    this.liquids[id] = { name, group, pump, inCupboard };
  }
  deleteLiquid(id, pendingRecipes = []) {
    if (!Object.hasOwn(this.liquids, id)) {
      throw new Error("Ingrédient inconnu.");
    }
    const dependency = [...this.recipes, ...pendingRecipes].find((recipe) =>
      recipe.ingredients.some((item) => item.liquid === id),
    );
    if (dependency) {
      throw new Error(`Cet ingrédient est utilisé dans « ${dependency.name} ».`);
    }
    delete this.liquids[id];
  }
  assignPumps(assignments) {
    if (
      !Array.isArray(assignments) ||
      assignments.length !== this.pumps.length ||
      assignments.some((id) => typeof id !== "string" || (id && !Object.hasOwn(this.liquids, id)))
    ) {
      throw new Error("Affectations invalides.");
    }
    if (new Set(assignments.filter(Boolean)).size !== assignments.filter(Boolean).length) {
      throw new Error("Un ingrédient ne peut être affecté qu’à une seule pompe.");
    }
    for (const [id, liquid] of Object.entries(this.liquids)) {
      liquid.pump = assignments.includes(id) ? this.pumps[assignments.indexOf(id)].number : null;
    }
  }
  pump(number) {
    return this.pumps.find((pump) => pump.number === number);
  }
  validatePump(number, { pwm, flowMlMin, returnToBottle = true }) {
    if (typeof returnToBottle !== "boolean") {
      throw new Error("Le retour bouteille doit être activé ou désactivé.");
    }
    if (
      !Number.isInteger(number) ||
      !pumpSlots.some((slot) => slot.number === number) ||
      !Number.isInteger(pwm) ||
      pwm < 80 ||
      pwm > 255 ||
      !Number.isFinite(flowMlMin) ||
      flowMlMin < 10 ||
      flowMlMin > 1000
    ) {
      throw new Error("Réglage de pompe invalide (PWM 80–255, débit 10–1 000 ml/min).");
    }
  }
  addPump(number, settings) {
    if (number === undefined) {
      number = pumpSlots.find((slot) => !this.pump(slot.number))?.number;
    }
    if (number === undefined || this.pumps.length >= MAX_PUMPS) {
      throw new Error(`La station accepte ${MAX_PUMPS} pompes.`);
    }
    if (this.pump(number)) {
      throw new Error("Cette pompe existe déjà.");
    }
    const usedPins = new Set(this.pumps.flatMap((pump) => wiringPins(wiringForPump(pump))));
    if (settings === undefined) {
      const slot = pumpSlots.find((slot) => slot.number === number);
      if (!slot) {
        throw new Error("Pompe inconnue.");
      }
      settings = factoryPumpSettings(slot);
      const preferred = wiringForPump({ number, ...settings });
      if (wiringPins(preferred).some((pin) => usedPins.has(pin))) {
        const [in1, in2, enable] = motorOutputPins.filter((pin) => !usedPins.has(pin));
        if (in2 === undefined) {
          throw new Error("Deux GPIO libres sont nécessaires pour ajouter une pompe.");
        }
        settings.wiring =
          preferred.driver === "l298n" && enable !== undefined
            ? { ...preferred, in1, in2, enable }
            : { driver: "drv8871", in1, in2 };
      }
    }
    this.validatePump(number, settings);
    const pump = {
      number,
      pwm: settings.pwm,
      flowMlMin: settings.flowMlMin,
      returnToBottle: settings.returnToBottle ?? true,
    };
    if (Object.hasOwn(settings, "wiring")) {
      validateWiring(settings.wiring, usedPins);
      pump.wiring = copy(settings.wiring);
    } else {
      validateWiring(wiringForPump(pump), usedPins);
    }
    this.pumps.push(pump);
    this.pumps.sort((a, b) => a.number - b.number);
    return number;
  }
  removePump(number) {
    const index = this.pumps.findIndex((pump) => pump.number === number);
    if (index < 0) {
      throw new Error("Pompe inconnue.");
    }
    this.pumps.splice(index, 1);
    for (const liquid of Object.values(this.liquids)) {
      if (liquid.pump === number) {
        liquid.pump = null;
      }
    }
  }
  setPump(number, settings) {
    const pump = this.pump(number);
    if (!pump) {
      throw new Error("Pompe inconnue.");
    }
    const next = {
      ...settings,
      returnToBottle:
        settings.returnToBottle === undefined ? pump.returnToBottle : settings.returnToBottle,
    };
    this.validatePump(number, next);
    Object.assign(pump, {
      pwm: next.pwm,
      flowMlMin: next.flowMlMin,
      returnToBottle: next.returnToBottle,
    });
  }
  validateRecipe(recipe) {
    const next = copy(recipe);
    next.illustration ??= defaultIllustration(next.id);
    if (!illustrations.some((item) => item.id === next.illustration)) {
      throw new Error("Illustration inconnue.");
    }
    next.name = typeof next.name === "string" ? next.name.trim() : "";
    if (!validId(next.id) || !next.name || next.name.length > 48) {
      throw new Error("Nom de recette invalide.");
    }
    if (
      this.recipes.some(
        (item) => item.id !== next.id && normalize(item.name) === normalize(next.name),
      )
    ) {
      throw new Error("Cette recette existe déjà.");
    }
    if (!this.categories.some((item) => item.id === next.family) || !colors.includes(next.color)) {
      throw new Error("Catégorie ou couleur inconnue.");
    }
    if (typeof next.code !== "string" || !/^[a-z0-9+#.-]{1,12}$/i.test(next.code)) {
      throw new Error("Extension invalide. Saisissez une extension comme .java.");
    }
    if (typeof next.description !== "string" || next.description.length > 160) {
      throw new Error("La description est limitée à 160 caractères.");
    }
    if (typeof next.tag !== "string" || next.tag.length > 32) {
      throw new Error("Données de recette invalides.");
    }
    if (
      !Array.isArray(next.ingredients) ||
      !next.ingredients.length ||
      next.ingredients.length > 16
    ) {
      throw new Error("Choisissez de 1 à 16 ingrédients.");
    }
    const ids = new Set();
    for (const item of next.ingredients) {
      if (!Object.hasOwn(this.liquids, item.liquid) || ids.has(item.liquid)) {
        throw new Error("Chaque ingrédient doit être existant et distinct.");
      }
      if (!Number.isFinite(item.grams) || item.grams < 0.1 || item.grams > 500) {
        throw new Error("La masse de chaque ingrédient doit être comprise entre 0,1 et 500 g.");
      }
      ids.add(item.liquid);
    }
    if (next.ingredients.reduce((sum, item) => sum + item.grams, 0) > 500) {
      throw new Error("Une recette ne peut pas dépasser 500 g.");
    }
    if (this.recipes.length >= 100 && !this.recipes.some((item) => item.id === next.id)) {
      throw new Error("La station accepte 100 recettes.");
    }
    return next;
  }
  saveRecipe(recipe) {
    const next = this.validateRecipe(recipe);
    const index = this.recipes.findIndex((item) => item.id === next.id);
    if (index < 0) {
      this.recipes.push(next);
    } else {
      this.recipes[index] = next;
    }
  }
  deleteRecipe(id) {
    const index = this.recipes.findIndex((recipe) => recipe.id === id);
    if (index < 0) {
      throw new Error("Recette inconnue.");
    }
    this.recipes.splice(index, 1);
  }
  unavailable(recipe) {
    return recipe.ingredients.filter((item) => !this.pump(this.liquids[item.liquid]?.pump));
  }
  setMassTolerance(grams) {
    if (!Number.isFinite(grams) || grams < 0.05 || grams > 2) {
      throw new Error("Choisissez une tolérance de masse entre 0,05 et 2 g.");
    }
    this.massToleranceGrams = grams;
  }
  setCalibration(value) {
    if (
      !value ||
      !Number.isFinite(value.zeroRaw) ||
      !Number.isFinite(value.countsPerGram) ||
      Math.abs(value.countsPerGram) < 0.001 ||
      !Number.isFinite(value.referenceGrams) ||
      value.referenceGrams < 10 ||
      value.referenceGrams > 2000 ||
      (value.calibratedAt !== null &&
        (typeof value.calibratedAt !== "string" ||
          !Number.isFinite(Date.parse(value.calibratedAt))))
    ) {
      throw new Error("Étalonnage invalide.");
    }
    this.calibration = {
      zeroRaw: value.zeroRaw,
      countsPerGram: value.countsPerGram,
      referenceGrams: value.referenceGrams,
      calibratedAt: value.calibratedAt,
    };
  }
}
