import { recipes, liquids, categories, LIBRARY_REVISION, PYTHON_COLADA_ID } from "./recipes.js";
const normalized = (name) => String(name).trim().toLocaleLowerCase("fr");
const copy = (value) => JSON.parse(JSON.stringify(value));
const freeId = (id, used) => {
  let candidate = id,
    suffix = 2;
  while (used(candidate)) {
    candidate = `${id}-${suffix++}`;
  }
  return candidate;
};

/** Ajout de contenu une seule fois ; une suppression volontaire ne le réintroduit pas. */
export function updateLibrary(saved) {
  if ((saved.libraryRevision ?? 0) >= LIBRARY_REVISION) {
    return saved;
  }
  const next = copy(saved);
  next.categories ??= copy(categories);
  const template = copy(recipes.find((recipe) => recipe.id === PYTHON_COLADA_ID));
  for (const dose of template.ingredients) {
    const ingredient = liquids[dose.liquid];
    const existing = Object.entries(next.liquids).find(
      ([, item]) => normalized(item.name) === normalized(ingredient.name),
    );
    if (existing) {
      dose.liquid = existing[0];
    } else {
      const id = freeId(dose.liquid, (value) => Object.hasOwn(next.liquids, value));
      next.liquids[id] = copy(ingredient);
      dose.liquid = id;
    }
  }
  let category = next.categories.find(
    (item) => normalized(item.name) === normalized("Pétillantes"),
  );
  if (!category) {
    category = {
      id: freeId("fizz", (id) => next.categories.some((item) => item.id === id)),
      name: "Pétillantes",
    };
    next.categories.push(category);
  }
  template.family = category.id;
  const index = next.recipes.findIndex(
    (recipe) => normalized(recipe.name) === normalized(template.name),
  );
  template.id =
    index >= 0
      ? next.recipes[index].id
      : freeId(template.id, (id) => next.recipes.some((item) => item.id === id));
  if (index >= 0) {
    next.recipes[index] = { ...next.recipes[index], ...template };
  } else {
    next.recipes.splice(Math.min(4, next.recipes.length), 0, template);
  }
  next.libraryRevision = LIBRARY_REVISION;
  const bytes = [...JSON.stringify(next)].reduce((size, char) => {
    const code = char.codePointAt(0);
    return size + (code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4);
  }, 0);
  // Garder les données existantes si le catalogue est déjà à sa capacité maximale.
  if (
    Object.keys(next.liquids).length > 120 ||
    next.recipes.length > 100 ||
    next.categories.length > 32 ||
    bytes > 32768
  ) {
    return saved;
  }
  return next;
}
