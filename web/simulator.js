import { recipes, totalMass } from "./recipes.js";

/** Simulation isolée de l'interface : elle ne commande aucun GPIO.
 * Cycle : waiting → filling → ready → retrait → commande suivante.
 * Le verre vide est taré : mass représente uniquement le liquide ajouté.
 */
export class Dispenser {
  constructor(onEvent = () => {}) {
    this.onEvent = onEvent;
    this.reset();
  }

  reset() {
    const activeOrder = this.phase === "filling" && this.current;
    const item = activeOrder && this.activeIngredient;
    const grams = this.ingredientMass;
    this.queue = [];
    this.nextId = 1;
    this.glass = false;
    this.phase = "waiting";
    this.mass = 0;
    this.ingredientIndex = 0;
    this.ingredientMass = 0;
    this.served = 0;
    if (activeOrder)
      this.onEvent("pump-stopped", activeOrder, { item, grams, reason: "reset" });
  }

  get current() {
    return this.queue[0];
  }
  get recipe() {
    return recipes.find((recipe) => recipe.id === this.current?.recipeId);
  }
  get activeIngredient() {
    return this.recipe?.ingredients[this.ingredientIndex];
  }

  add(recipeId, name, mine = false) {
    if (!recipes.some((recipe) => recipe.id === recipeId))
      throw new Error("Recette inconnue");
    if (!name.trim()) throw new Error("Un prénom est nécessaire");
    if (this.queue.length >= 12)
      throw new Error("La file est pleine. Réessayez après un retrait.");
    const order = {
      id: this.nextId++,
      recipeId,
      name: name.trim().slice(0, 24),
      mine,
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
    if (this.glass || !this.current) return false;
    this.glass = true;
    this.mass = 0;
    this.ingredientIndex = 0;
    this.ingredientMass = 0;
    this.phase = "filling";
    this.onEvent("glass-detected", this.current);
    this.onEvent("tared", this.current);
    this.onEvent("filling", this.current);
    this.onEvent("pump-started", this.current, { item: this.activeIngredient });
    return true;
  }

  /** Une mesure simulée toutes les 100 ms. Le surplus d'un pas n'est jamais
   * transféré au liquide suivant : chaque pompe respecte sa propre cible.
   */
  tick(grams = 3) {
    if (this.phase !== "filling" || !this.glass) return;
    const item = this.activeIngredient;
    const dose = Math.max(0, Math.min(grams, item.grams - this.ingredientMass));
    this.ingredientMass += dose;
    this.mass += dose;
    if (this.ingredientMass >= item.grams) {
      this.onEvent("pump-stopped", this.current, {
        item,
        grams: this.ingredientMass,
      });
      this.ingredientIndex++;
      this.ingredientMass = 0;
      if (this.ingredientIndex === this.recipe.ingredients.length) {
        this.mass = totalMass(this.recipe);
        this.phase = "ready";
        this.onEvent("ready", this.current, { mass: this.mass });
      } else {
        this.onEvent("pump-started", this.current, { item: this.activeIngredient });
      }
    }
  }

  removeGlass() {
    if (!this.glass) return false;
    const completed = this.phase === "ready";
    this.glass = false;
    if (completed) {
      const order = this.queue.shift();
      this.served++;
      this.onEvent("collected", order);
    } else {
      // L'interruption ne valide pas la boisson. Un verre VIDE est requis
      // pour recommencer la même commande depuis zéro.
      this.onEvent("pump-stopped", this.current, {
        item: this.activeIngredient,
        grams: this.ingredientMass,
        reason: "glass-removed",
      });
      this.onEvent("interrupted", this.current, { mass: this.mass });
    }
    this.phase = "waiting";
    this.mass = 0;
    this.ingredientIndex = 0;
    this.ingredientMass = 0;
    if (completed && this.current) this.onEvent("turn", this.current);
    return true;
  }
}
