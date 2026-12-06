/** Référentiel de démonstration. Les cibles sont des MASSES, en grammes.
 * Une ligne correspond à un liquide et à une pompe ; aucun calcul en ml.
 * Ces recettes sans alcool sont des exemples à valider avec le matériel.
 */
export const liquids = {
  orange: { name: "Jus d’orange", pump: 1 },
  grenadine: { name: "Grenadine", pump: 2 },
  tonic: { name: "Tonic", pump: 3 },
  citron: { name: "Jus de citron", pump: 4 },
};

export const recipes = [
  {
    id: "java",
    name: "Java Sunrise",
    code: "java",
    family: "fruit",
    tag: "Le classique",
    color: "orange",
    description: "Un lever de soleil dans votre verre.",
    ingredients: [
      { liquid: "orange", grams: 160 },
      { liquid: "grenadine", grams: 20 },
    ],
  },
  {
    id: "python",
    name: "Python Fizz",
    code: "py",
    family: "fizz",
    tag: "Tout en fraîcheur",
    color: "green",
    description: "Des bulles, du peps et zéro exception.",
    ingredients: [
      { liquid: "tonic", grams: 140 },
      { liquid: "citron", grams: 25 },
      { liquid: "grenadine", grams: 15 },
    ],
  },
  {
    id: "ruby",
    name: "Ruby Sunset",
    code: "rb",
    family: "fruit",
    tag: "Le fruité",
    color: "red",
    description: "Doux, pétillant. Un petit bijou.",
    ingredients: [
      { liquid: "orange", grams: 110 },
      { liquid: "tonic", grams: 50 },
      { liquid: "grenadine", grams: 20 },
    ],
  },
  {
    id: "cpp",
    name: "C++ Citrus",
    code: "c++",
    family: "fizz",
    tag: "Le vif",
    color: "yellow",
    description: "Un concentré d’agrumes bien compilé.",
    ingredients: [
      { liquid: "tonic", grams: 130 },
      { liquid: "citron", grams: 50 },
    ],
  },
];

export const totalMass = (recipe) =>
  recipe.ingredients.reduce((sum, item) => sum + item.grams, 0);
