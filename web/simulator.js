import { BarConfiguration } from "./configuration.js";
import { readMass, simulateRaw, TwoPointCalibration } from "./scale.js";
import { PumpReturns } from "./pump-returns.js";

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
    this.glassTare = null;
    this.phase = "waiting";
    this.mass = 0;
    this.ingredientIndex = 0;
    this.ingredientMass = 0;
    this.clockMs = 0;
    this.pumpReturns = new PumpReturns();
    this.served = 0;
    this.calibrating = false;
    this.referenceMass = 0;
    this.zeroCaptured = false;
    this.calibrationComplete = false;
    if (interruptedOrder) {
      this.onEvent("reset-during-dose", interruptedOrder, { grams });
    }
  }

  get current() {
    return this.queue[0];
  }
  get recipe() {
    return this.current?.recipe;
  }
  get returns() {
    return this.pumpReturns.snapshot(this.clockMs);
  }
  get returnRemainingMs() {
    return Math.max(0, ...this.returns.map((job) => job.remainingMs));
  }
  get returningAfterCancellation() {
    return this.phase === "returning";
  }
  get forwardPump() {
    if (!this.glass || this.phase !== "filling") {
      return null;
    }
    const item = this.recipe.ingredients[this.ingredientIndex];
    const pump = this.configuration.liquids[item.liquid].pump;
    return this.pumpReturns.forwardReady(pump, this.clockMs) ? pump : null;
  }
  get motorStates() {
    return this.configuration.pumps.map((pump) => {
      let direction = "stopped";
      if (this.forwardPump === pump.number) {
        direction = "forward";
      } else if (this.pumpReturns.isReversing(pump.number, this.clockMs)) {
        direction = "reverse";
      }
      return { pump: pump.number, direction, pwm: direction === "stopped" ? 0 : pump.pwm };
    });
  }
  get grossMass() {
    if (this.calibrating) {
      return this.referenceMass;
    }
    return this.mass + (this.glassTare || 0);
  }
  prepareIngredient() {
    const pump =
      this.configuration.liquids[this.recipe.ingredients[this.ingredientIndex].liquid].pump;
    this.pumpReturns.prepareForward(pump, this.clockMs);
  }
  stop() {
    this.pumpReturns.cancel();
    this.phase = "fault";
  }
  get rawMeasurement() {
    return simulateRaw(this.calibrating ? this.referenceMass : this.mass);
  }
  get measuredMass() {
    return readMass(this.rawMeasurement, this.configuration.calibration);
  }
  startCalibration(referenceGrams = this.configuration.calibration.referenceGrams) {
    if (this.calibrating) {
      throw new Error("Un étalonnage est déjà en cours.");
    }
    this.calibrationSession = new TwoPointCalibration(referenceGrams);
    this.phaseBeforeCalibration = this.phase;
    this.pumpReturns.cancel();
    this.glass = false;
    this.glassTare = null;
    this.mass = 0;
    this.phase = "calibrating";
    this.calibrating = true;
    this.referenceMass = 0;
    this.pendingCalibration = null;
    this.calibrationComplete = false;
    this.zeroCaptured = false;
  }
  captureZero() {
    if (!this.calibrating || this.referenceMass !== 0) {
      throw new Error("Videz d’abord le plateau.");
    }
    this.calibrationSession.captureZero(this.rawMeasurement);
    this.zeroCaptured = true;
  }
  captureReference() {
    if (!this.calibrating || this.referenceMass !== this.calibrationSession.referenceGrams) {
      throw new Error("Posez la masse de référence.");
    }
    this.pendingCalibration = this.calibrationSession.captureReference(this.rawMeasurement);
    this.calibrationComplete = true;
  }
  stopCalibration() {
    if (this.pendingCalibration) {
      this.configuration.setCalibration(this.pendingCalibration);
    }
    this.cancelCalibration();
  }
  cancelCalibration() {
    this.phase = this.phaseBeforeCalibration === "fault" ? "fault" : "waiting";
    this.calibrating = false;
    this.referenceMass = 0;
    this.zeroCaptured = false;
    this.calibrationComplete = false;
    this.pendingCalibration = null;
  }

  add(recipeId, name, mine = false) {
    const recipe = this.configuration.recipes.find((recipe) => recipe.id === recipeId);
    if (!recipe) {
      throw new Error("Recette inconnue");
    }
    if (this.configuration.unavailable(recipe).length) {
      throw new Error(
        "Affectez tous les ingrédients de cette recette à une pompe avant de commander.",
      );
    }
    if (!name.trim()) {
      throw new Error("Un prénom est nécessaire");
    }
    if (this.queue.length >= 12) {
      throw new Error("La file est pleine. Réessayez après un retrait.");
    }
    const order = {
      id: this.nextId++,
      recipeId,
      name: name.trim().slice(0, 24),
      mine,
      // Une modification ou suppression de recette ne change pas les commandes passées.
      recipe: JSON.parse(JSON.stringify(recipe)),
    };
    this.queue.push(order);
    if (this.queue.length === 1 && !this.returningAfterCancellation) {
      this.onEvent("turn", order);
    }
    return order;
  }

  cancel(id) {
    const index = this.queue.findIndex((order) => order.id === id);
    if (index < 0 || (index === 0 && this.phase !== "waiting")) {
      return false;
    }
    const [order] = this.queue.splice(index, 1);
    if (index === 0) {
      for (const { number } of this.configuration.pumps) {
        this.pumpReturns.begin(number, this.clockMs);
      }
      if (this.returns.length) {
        this.phase = "returning";
      } else if (this.current) {
        this.onEvent("turn", this.current);
      }
    }
    this.onEvent("cancelled", order);
    return true;
  }

  placeGlass() {
    if (this.glass || !this.current || this.calibrating || this.phase !== "waiting") {
      return false;
    }
    if (this.configuration.unavailable(this.recipe).length) {
      throw new Error(
        "Un ingrédient de cette commande n’a plus de pompe. Vérifiez Ingrédients & pompes.",
      );
    }
    this.glass = true;
    this.glassTare = 60; // Masse du verre vide de la démonstration.
    this.mass = 0;
    this.ingredientIndex = 0;
    this.ingredientMass = 0;
    this.phase = "filling";
    this.prepareIngredient();
    this.onEvent("filling", this.current);
    if (this.forwardPump) {
      this.onEvent("pump-started", this.current, { item: this.recipe.ingredients[0] });
    }
    return true;
  }

  /** Une mesure simulée toutes les 100 ms. Le surplus d'un pas n'est jamais
   * transféré au liquide suivant : chaque pompe respecte sa propre cible.
   */
  finishIngredient() {
    this.ingredientIndex++;
    this.ingredientMass = 0;
    if (this.ingredientIndex === this.recipe.ingredients.length) {
      this.phase = "ready";
      this.onEvent("ready", this.current, { grams: this.mass });
    } else {
      this.phase = "filling";
      this.prepareIngredient();
      if (this.forwardPump) {
        this.onEvent("pump-started", this.current, {
          item: this.recipe.ingredients[this.ingredientIndex],
        });
      }
    }
  }
  tick(grams = 3, elapsedMs = 100) {
    const previousPump = this.forwardPump;
    this.clockMs += Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
    this.pumpReturns.advance(this.clockMs);
    if (this.returningAfterCancellation && !this.returns.length) {
      this.phase = "waiting";
      if (this.current) {
        this.onEvent("turn", this.current);
      }
    }
    if (!this.forwardPump) {
      return;
    }
    const item = this.recipe.ingredients[this.ingredientIndex];
    if (!previousPump) {
      this.onEvent("pump-started", this.current, { item });
    }
    const dose = Math.max(
      0,
      Math.min(Number.isFinite(grams) ? grams : 0, item.grams - this.ingredientMass),
    );
    this.ingredientMass += dose;
    this.mass += dose;
    if (this.ingredientMass >= item.grams) {
      this.onEvent("pump-stopped", this.current, { item, grams: this.ingredientMass });
      const pump = this.configuration.liquids[item.liquid].pump;
      if (this.configuration.pump(pump)?.returnToBottle) {
        this.pumpReturns.begin(pump, this.clockMs);
      }
      this.finishIngredient();
    }
  }

  removeGlass() {
    if (!this.glass) {
      return false;
    }
    const stopped = this.phase === "fault";
    const completed = this.phase === "ready";
    const activePump = this.forwardPump;
    this.glass = false;
    this.glassTare = null;
    if (completed) {
      const order = this.queue.shift();
      this.served++;
      this.onEvent("collected", order);
    } else {
      this.pumpReturns.cancel();
      if (activePump) {
        this.onEvent("pump-stopped", this.current, {
          item: this.recipe.ingredients[this.ingredientIndex],
          grams: this.ingredientMass,
        });
      }
      if (!stopped) {
        const order = this.queue.shift();
        this.onEvent("interrupted", order, { grams: this.mass });
      }
    }
    this.phase = stopped ? "fault" : "waiting";
    this.mass = 0;
    this.ingredientIndex = 0;
    this.ingredientMass = 0;
    if (!stopped && this.current) {
      this.onEvent("turn", this.current);
    }
    return true;
  }
}
