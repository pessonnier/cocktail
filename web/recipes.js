import { defaultIllustration } from "./illustrations.js";

/** Catalogue initial. Les doses sont en grammes ; les variantes restent modifiables. */
export const categories = [
  { id: "fruit", name: "Fruitées" },
  { id: "fizz", name: "Pétillantes" },
  { id: "bdd", name: "BdD" },
];

const ingredientCatalog = [
  ["orange", "Jus d’orange", "Jus"],
  ["citron", "Jus de citron", "Jus"],
  ["citron-vert", "Jus de citron vert", "Jus"],
  ["ananas", "Jus d’ananas", "Jus"],
  ["pomme", "Jus de pomme", "Jus"],
  ["pamplemousse", "Jus de pamplemousse", "Jus"],
  ["cranberry", "Jus de cranberry", "Jus"],
  ["tomate", "Jus de tomate", "Jus"],
  ["raisin", "Jus de raisin", "Jus"],
  ["poire", "Jus de poire", "Jus"],
  ["peche", "Nectar de pêche", "Jus"],
  ["abricot", "Nectar d’abricot", "Jus"],
  ["mangue", "Nectar de mangue", "Jus"],
  ["passion", "Jus de fruit de la passion", "Jus"],
  ["goyave", "Jus de goyave", "Jus"],
  ["cassis-jus", "Nectar de cassis", "Jus"],
  ["grenadine", "Grenadine", "Sirops"],
  ["sucre", "Sirop de sucre", "Sirops"],
  ["orgeat", "Sirop d’orgeat", "Sirops"],
  ["menthe", "Sirop de menthe", "Sirops"],
  ["fraise", "Sirop de fraise", "Sirops"],
  ["framboise", "Sirop de framboise", "Sirops"],
  ["peche-sirop", "Sirop de pêche", "Sirops"],
  ["passion-sirop", "Sirop de passion", "Sirops"],
  ["vanille", "Sirop de vanille", "Sirops"],
  ["caramel", "Sirop de caramel", "Sirops"],
  ["agave", "Sirop d’agave", "Sirops"],
  ["miel", "Sirop de miel", "Sirops"],
  ["coco", "Sirop de noix de coco", "Sirops"],
  ["gingembre", "Sirop de gingembre", "Sirops"],
  ["tonic", "Tonic", "Sodas & eaux"],
  ["soda", "Eau gazeuse", "Sodas & eaux"],
  ["eau", "Eau plate", "Sodas & eaux"],
  ["cola", "Cola", "Sodas & eaux"],
  ["limonade", "Limonade", "Sodas & eaux"],
  ["ginger-ale", "Ginger ale", "Sodas & eaux"],
  ["ginger-beer", "Ginger beer", "Sodas & eaux"],
  ["soda-pamplemousse", "Soda au pamplemousse", "Sodas & eaux"],
  ["rhum-blanc", "Rhum blanc", "Spiritueux"],
  ["rhum-ambre", "Rhum ambré", "Spiritueux"],
  ["rhum-brun", "Rhum brun", "Spiritueux"],
  ["gin", "Gin", "Spiritueux"],
  ["vodka", "Vodka", "Spiritueux"],
  ["tequila", "Tequila", "Spiritueux"],
  ["bourbon", "Bourbon", "Spiritueux"],
  ["whisky", "Whisky", "Spiritueux"],
  ["rye", "Rye whiskey", "Spiritueux"],
  ["cognac", "Cognac", "Spiritueux"],
  ["brandy", "Brandy", "Spiritueux"],
  ["pisco", "Pisco", "Spiritueux"],
  ["triple-sec", "Triple sec", "Liqueurs & apéritifs"],
  ["campari", "Campari", "Liqueurs & apéritifs"],
  ["aperol", "Aperol", "Liqueurs & apéritifs"],
  ["vermouth-rouge", "Vermouth rouge", "Liqueurs & apéritifs"],
  ["vermouth-sec", "Vermouth sec", "Liqueurs & apéritifs"],
  ["cassis", "Crème de cassis", "Liqueurs & apéritifs"],
  ["amaretto", "Amaretto", "Liqueurs & apéritifs"],
  ["cafe-liqueur", "Liqueur de café", "Liqueurs & apéritifs"],
  ["peche-liqueur", "Liqueur de pêche", "Liqueurs & apéritifs"],
  ["curacao", "Curaçao bleu", "Liqueurs & apéritifs"],
  ["angostura", "Angostura bitters", "Liqueurs & apéritifs"],
  ["prosecco", "Prosecco", "Vins"],
  ["vin-blanc", "Vin blanc", "Vins"],
  ["champagne", "Champagne", "Vins"],
  ["cafe", "Café refroidi", "Autres"],
  ["the", "Thé refroidi", "Autres"],
  ["lait", "Lait", "Autres"],
  ["creme", "Crème liquide", "Autres"],
  ["menthe-concentree", "Menthe concentrée", "Concentrés"],
  ["coca-cola", "Coca-Cola", "Sodas & eaux"],
  ["creme-coco", "Crème de coco", "Autres"],
  ["lait-coco", "Lait de coco", "Autres"],
];
export const liquids = Object.fromEntries(
  ingredientCatalog.map(([id, name, group]) => [
    id,
    {
      name,
      group,
      inCupboard: false,
      pump: { orange: 1, grenadine: 2, tonic: 3, citron: 4 }[id] || null,
    },
  ]),
);

export const LIBRARY_REVISION = 4;
export const PYTHON_COLADA_ID = "python-colada";
export const carlosRecipe = {
  id: "carlos",
  name: "Carlos",
  code: "mp3",
  family: "fruit",
  tag: "Fruité",
  color: "orange",
  description: "Jus de pomme et d’orange avec une touche de menthe.",
  illustration: "highball",
  ingredients: [
    { liquid: "pomme", grams: 105 },
    { liquid: "orange", grams: 65 },
    { liquid: "menthe", grams: 5 },
  ],
};
export const mixedStationRecipes = [
  {
    id: "jus-fusion",
    name: "Jus Fusion",
    code: "json",
    family: "fruit",
    tag: "Pomme & orange",
    color: "orange",
    description: "Fruité, avec une pointe d’acidité",
    illustration: "highball",
    ingredients: [
      { liquid: "pomme", grams: 100 },
      { liquid: "orange", grams: 80 },
    ],
  },
  {
    id: "pomme-script",
    name: "Pomme Script",
    code: "py",
    family: "fruit",
    tag: "Pomme & menthe",
    color: "green",
    description: "Doux et légèrement mentholé",
    illustration: "highball",
    ingredients: [
      { liquid: "pomme", grams: 160 },
      { liquid: "menthe", grams: 6 },
    ],
  },
  {
    id: "orange-cola",
    name: "Orange Cola",
    code: "java",
    family: "fizz",
    tag: "Orange & cola",
    color: "orange",
    description: "Pétillant, avec un goût d’orange bien présent",
    illustration: "collins",
    ingredients: [
      { liquid: "orange", grams: 65 },
      { liquid: "coca-cola", grams: 115 },
    ],
  },
  {
    id: "cola-mint",
    name: "Cola Mint",
    code: "css",
    family: "fizz",
    tag: "Menthe & cola",
    color: "green",
    description: "Cola avec une touche de menthe",
    illustration: "cola-mint",
    ingredients: [
      { liquid: "menthe", grams: 5 },
      { liquid: "coca-cola", grams: 170 },
    ],
  },
  {
    id: "cola-merge",
    name: "Cola Merge",
    code: "js",
    family: "fizz",
    tag: "Jus, menthe & cola",
    color: "red",
    description: "Agrumes, pomme et menthe légère",
    illustration: "collins",
    ingredients: [
      { liquid: "pomme", grams: 45 },
      { liquid: "orange", grams: 65 },
      { liquid: "menthe", grams: 6 },
      { liquid: "coca-cola", grams: 90 },
    ],
  },
];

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
    description: "Doux et pétillant. Un petit bijou.",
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
  {
    id: PYTHON_COLADA_ID,
    name: "Python Colada",
    code: "pycolada",
    family: "fizz",
    tag: "Menthe & cola",
    color: "green",
    description: "Coca-Cola pétillant et menthe concentrée, noir aux reflets verts.",
    ingredients: [
      { liquid: "menthe-concentree", grams: 10 },
      { liquid: "coca-cola", grams: 170 },
    ],
  },
];

// Bases liquides de classiques. Glace, garniture, mélange et shaker restent manuels.
const classics = [
  [
    "gin-tonic",
    "Gin tonic",
    "Gin et tonic, à servir sur glace.",
    [
      ["gin", 40],
      ["tonic", 120],
    ],
  ],
  [
    "vodka-orange",
    "Vodka orange",
    "Vodka et orange, tout simplement.",
    [
      ["vodka", 35],
      ["orange", 120],
    ],
  ],
  [
    "tequila-sunrise",
    "Tequila Sunrise",
    "Tequila, orange et grenadine.",
    [
      ["tequila", 40],
      ["orange", 100],
      ["grenadine", 15],
    ],
  ],
  [
    "cuba-libre",
    "Cuba Libre",
    "Rhum, cola et citron vert.",
    [
      ["rhum-blanc", 40],
      ["cola", 120],
      ["citron-vert", 10],
    ],
  ],
  [
    "whisky-cola",
    "Whisky cola",
    "Un long drink au whisky.",
    [
      ["whisky", 40],
      ["cola", 120],
    ],
  ],
  [
    "dark-stormy",
    "Dark ’n’ Stormy",
    "Rhum brun et ginger beer.",
    [
      ["rhum-brun", 40],
      ["ginger-beer", 120],
      ["citron-vert", 10],
    ],
  ],
  [
    "moscow-mule",
    "Moscow Mule",
    "Vodka, ginger beer et citron vert.",
    [
      ["vodka", 40],
      ["ginger-beer", 100],
      ["citron-vert", 15],
    ],
  ],
  [
    "paloma",
    "Paloma",
    "Tequila et pamplemousse.",
    [
      ["tequila", 40],
      ["soda-pamplemousse", 110],
      ["citron-vert", 15],
    ],
  ],
  [
    "negroni",
    "Negroni",
    "Gin, Campari et vermouth rouge. À mélanger sur glace.",
    [
      ["gin", 25],
      ["campari", 30],
      ["vermouth-rouge", 30],
    ],
  ],
  [
    "americano",
    "Americano",
    "Campari, vermouth rouge et eau gazeuse.",
    [
      ["campari", 30],
      ["vermouth-rouge", 30],
      ["soda", 60],
    ],
  ],
  [
    "dry-martini",
    "Dry Martini",
    "Gin et vermouth sec. À mélanger sur glace.",
    [
      ["gin", 50],
      ["vermouth-sec", 10],
    ],
  ],
  [
    "manhattan",
    "Manhattan",
    "Rye, vermouth et bitters. À mélanger sur glace.",
    [
      ["rye", 45],
      ["vermouth-rouge", 25],
      ["angostura", 1],
    ],
  ],
  [
    "daiquiri",
    "Daiquiri",
    "Rhum, citron vert et sucre. À shaker avec de la glace.",
    [
      ["rhum-blanc", 45],
      ["citron-vert", 25],
      ["sucre", 15],
    ],
  ],
  [
    "margarita",
    "Margarita",
    "Tequila, triple sec et citron vert. À shaker.",
    [
      ["tequila", 40],
      ["triple-sec", 20],
      ["citron-vert", 25],
    ],
  ],
  [
    "sidecar",
    "Sidecar",
    "Cognac, triple sec et citron. À shaker.",
    [
      ["cognac", 40],
      ["triple-sec", 20],
      ["citron", 20],
    ],
  ],
  [
    "cosmopolitan",
    "Cosmopolitan",
    "Vodka, cranberry et agrumes. À shaker.",
    [
      ["vodka", 35],
      ["triple-sec", 15],
      ["cranberry", 35],
      ["citron-vert", 15],
    ],
  ],
  [
    "white-lady",
    "White Lady",
    "Gin, triple sec et citron, sans blanc d’œuf. À shaker.",
    [
      ["gin", 35],
      ["triple-sec", 25],
      ["citron", 25],
    ],
  ],
  [
    "gimlet",
    "Gimlet",
    "Gin, citron vert et sucre. À mélanger sur glace.",
    [
      ["gin", 45],
      ["citron-vert", 25],
      ["sucre", 15],
    ],
  ],
  [
    "tom-collins",
    "Tom Collins",
    "Gin et citron, allongés d’eau gazeuse.",
    [
      ["gin", 40],
      ["citron", 25],
      ["sucre", 15],
      ["soda", 75],
    ],
  ],
  [
    "whisky-sour",
    "Whisky Sour",
    "Whisky, citron et sucre, sans blanc d’œuf. À shaker.",
    [
      ["whisky", 40],
      ["citron", 25],
      ["sucre", 15],
    ],
  ],
  [
    "pina-colada",
    "Piña Colada",
    "Rhum, ananas et coco. À shaker ; vérifier la fluidité de la crème.",
    [
      ["rhum-blanc", 40],
      ["ananas", 100],
      ["creme-coco", 30],
    ],
  ],
  [
    "aperol-spritz",
    "Aperol Spritz",
    "Prosecco, Aperol et eau gazeuse.",
    [
      ["prosecco", 90],
      ["aperol", 60],
      ["soda", 30],
    ],
  ],
  [
    "kir",
    "Kir",
    "Vin blanc et crème de cassis.",
    [
      ["vin-blanc", 100],
      ["cassis", 15],
    ],
  ],
  [
    "black-russian",
    "Black Russian",
    "Vodka et liqueur de café. À servir sur glace.",
    [
      ["vodka", 40],
      ["cafe-liqueur", 25],
    ],
  ],
  [
    "white-russian",
    "White Russian",
    "Vodka, liqueur de café et crème.",
    [
      ["vodka", 40],
      ["cafe-liqueur", 25],
      ["creme", 25],
    ],
  ],
  [
    "espresso-martini",
    "Espresso Martini",
    "Vodka, café et liqueur de café. À shaker.",
    [
      ["vodka", 35],
      ["cafe-liqueur", 25],
      ["cafe", 30],
      ["sucre", 10],
    ],
  ],
  [
    "virgin-sunrise",
    "Virgin Sunrise",
    "Orange et grenadine, sans alcool.",
    [
      ["orange", 150],
      ["grenadine", 20],
    ],
  ],
  [
    "shirley-temple",
    "Shirley Temple",
    "Ginger ale, grenadine et citron, sans alcool.",
    [
      ["ginger-ale", 140],
      ["grenadine", 20],
      ["citron", 10],
    ],
  ],
  [
    "roy-rogers",
    "Roy Rogers",
    "Cola et grenadine, sans alcool.",
    [
      ["cola", 150],
      ["grenadine", 20],
    ],
  ],
  [
    "virgin-colada",
    "Virgin Colada",
    "Ananas et coco, sans alcool. À shaker.",
    [
      ["ananas", 130],
      ["creme-coco", 30],
      ["lait-coco", 30],
    ],
  ],
  [
    "citronnade",
    "Citronnade",
    "Citron, eau et sirop de sucre.",
    [
      ["citron", 35],
      ["eau", 130],
      ["sucre", 20],
    ],
  ],
  [
    "diabolo-menthe",
    "Diabolo menthe",
    "Limonade et sirop de menthe.",
    [
      ["limonade", 150],
      ["menthe", 20],
    ],
  ],
];
recipes.push(
  ...classics.map(([id, name, description, doses], index) => ({
    id,
    name,
    description,
    code: "bar",
    family: "bdd",
    tag: "Classique",
    color: ["orange", "green", "red", "yellow"][index % 4],
    ingredients: doses.map(([liquid, grams]) => ({ liquid, grams })),
  })),
);
recipes.push(...mixedStationRecipes, carlosRecipe);

for (const recipe of recipes) {
  recipe.illustration ??= defaultIllustration(recipe.id);
}
export const totalMass = (recipe) => recipe.ingredients.reduce((sum, item) => sum + item.grams, 0);

export function searchRecipes(recipes, query) {
  const term = query.trim().toLocaleLowerCase("fr");
  if (!term) {
    return recipes;
  }
  const byName = [];
  const byDescription = [];
  for (const recipe of recipes) {
    if (recipe.name.toLocaleLowerCase("fr").includes(term)) {
      byName.push(recipe);
    } else if (recipe.description.toLocaleLowerCase("fr").includes(term)) {
      byDescription.push(recipe);
    }
  }
  return [...byName, ...byDescription];
}
