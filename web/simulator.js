import { totalMass } from "./recipes.js";
import { BarConfiguration } from "./configuration.js";
import { readMass, simulateRaw, TwoPointCalibration } from "./scale.js";

/** Simulation isolée de l'interface : elle ne commande aucun GPIO.
 * Cycle : waiting → filling → ready → retrait → commande suivante.
 * Le verre vide est taré : mass représente uniquement le liquide ajouté.
 */
export class Dispenser {
  constructor(onEvent = () => {}, configuration = new BarConfiguration()) {
    this.onEvent = onEvent;
    this.configuration = configuration;
    this.reset();
  }

  reset() {
    const interruptedOrder = this.phase === "filling" ? this.current : null;
    const grams = this.mass;
    this.queue = [];
    this.nextId = 1;
    this.glass = false;
    this.phase = "waiting";
    this.mass = 0;
    this.ingredientIndex = 0;
    this.ingredientMass = 0;
    this.served = 0;
    this.calibrating = false;
    this.referenceMass = 0;
    this.zeroCaptured = false;
    this.calibrationComplete = false;
    if (interruptedOrder) this.onEvent("reset-during-dose", interruptedOrder, { grams });
  }

  get current() {
    return this.queue[0];
  }
  get recipe() {
    return this.current?.recipe;
  }
  get rawMeasurement() {
    return simulateRaw(this.calibrating ? this.referenceMass : this.mass);
  }
  get measuredMass() {
    return readMass(this.rawMeasurement, this.configuration.calibration);
  }
  startCalibration(referenceGrams = this.configuration.calibration.referenceGrams) {
    if (this.glass || this.phase !== "waiting") throw new Error("Retirez d’abord le verre de la station.");
    this.calibrating = true;
    this.referenceMass = 0;
    this.calibrationSession = new TwoPointCalibration(referenceGrams);
    this.calibrationComplete = false;
    this.zeroCaptured = false;
  }
  captureZero() {
    if (!this.calibrating || this.referenceMass !== 0) throw new Error("Videz d’abord le plateau.");
    this.calibrationSession.captureZero(this.rawMeasurement);
    this.zeroCaptured = true;
  }
  captureReference() {
    if (!this.calibrating || this.referenceMass !== this.calibrationSession.referenceGrams) throw new Error("Posez la masse de référence.");
    this.configuration.setCalibration(this.calibrationSession.captureReference(this.rawMeasurement));
    this.calibrationComplete = true;
  }
  stopCalibration() {
    this.calibrating = false;
    this.referenceMass = 0;
    this.zeroCaptured = false;
    this.calibrationComplete = false;
  }

  add(recipeId, name, mine = false) {
    const recipe = this.configuration.recipes.find((recipe) => recipe.id === recipeId);
    if (!recipe)
      throw new Error("Recette inconnue");
    if (this.configuration.unavailable(recipe).length)
      throw new Error("Affectez tous les ingrédients de cette recette à une pompe avant de commander.");
    if (!name.trim()) throw new Error("Un prénom est nécessaire");
    if (this.queue.length >= 12)
      throw new Error("La file est pleine. Réessayez après un retrait.");
    const order = {
      id: this.nextId++,
      recipeId,
      name: name.trim().slice(0, 24),
      mine,
      // Une modification ou suppression de recette ne change pas les commandes passées.
      recipe: JSON.parse(JSON.stringify(recipe)),
    };
    this.queue.push(order);
    if (this.queue.length === 1) this.onEvent("turn", order);
    return order;
  }

  cancel(id) {
    const index = this.queue.findIndex((order) => order.id === id);
    if (index < 0 || (index === 0 && this.phase !== "waiting")) return false;
    const [order] = this.queue.splice(index, 1);
    if (index === 0 && this.current) this.onEvent("turn", this.current);
    this.onEvent("cancelled", order);
    return true;
  }

  placeGlass() {
    if (this.glass || !this.current || this.calibrating) return false;
    if (this.configuration.unavailable(this.recipe).length)
      throw new Error("Un ingrédient de cette commande n’a plus de pompe. Vérifiez Ingrédients & pompes.");
    this.glass = true;
    this.mass = 0;
    this.ingredientIndex = 0;
    this.ingredientMass = 0;
    this.phase = "filling";
    this.onEvent("filling", this.current);
    this.onEvent("pump-started", this.current, { item: this.recipe.ingredients[0] });
    return true;
  }

  /** Une mesure simulée toutes les 100 ms. Le surplus d'un pas n'est jamais
   * transféré au liquide suivant : chaque pompe respecte sa propre cible.
   */
  tick(grams = 3) {
    if (this.phase !== "filling" || !this.glass) return;
    const item = this.recipe.ingredients[this.ingredientIndex];
    const dose = Math.max(0, Math.min(grams, item.grams - this.ingredientMass));
    this.ingredientMass += dose;
    this.mass += dose;
    if (this.ingredientMass >= item.grams) {
      this.onEvent("pump-stopped", this.current, { item, grams: this.ingredientMass });
      this.ingredientIndex++;
      this.ingredientMass = 0;
      if (this.ingredientIndex === this.recipe.ingredients.length) {
        this.mass = totalMass(this.recipe);
        this.phase = "ready";
        this.onEvent("ready", this.current, { grams: this.mass });
      } else {
        this.onEvent("pump-started", this.current, { item: this.recipe.ingredients[this.ingredientIndex] });
      }
    }
  }

  removeGlass() {
    if (!this.glass) return false;
    const completed = this.phase === "ready";
    this.glass = false;
    if (this.phase === "ready") {
      const order = this.queue.shift();
      this.served++;
      this.onEvent("collected", order);
    } else {
      // L'interruption ne valide pas la boisson. Un verre VIDE est requis
      // pour recommencer la même commande depuis zéro.
      this.onEvent("pump-stopped", this.current, {
        item: this.recipe.ingredients[this.ingredientIndex], grams: this.ingredientMass,
      });
      this.onEvent("interrupted", this.current, { grams: this.mass });
    }
    this.phase = "waiting";
    this.mass = 0;
    this.ingredientIndex = 0;
    this.ingredientMass = 0;
    if (completed && this.current) this.onEvent("turn", this.current);
    return true;
  }
}
