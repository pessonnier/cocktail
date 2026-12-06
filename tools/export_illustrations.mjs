import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { recipes } from "../web/recipes.js";
import { illustrations, drinkIllustration } from "../web/illustrations.js";
const output = fileURLToPath(new URL("../docs/illustrations.svg", import.meta.url));
const palettes = [
  { background: "#f3e7d4", top: "#f4ae59", bottom: "#df633e" },
  { background: "#e9eddf", top: "#c8d77e", bottom: "#95b367" },
  { background: "#f2e3dd", top: "#eeac93", bottom: "#c96c6c" },
  { background: "#f2edd9", top: "#e6d57e", bottom: "#d1be69" },
];
const cards = illustrations
  .map((item, index) => {
    const x = 30 + (index % 4) * 232,
      y = 110 + Math.floor(index / 4) * 224;
    const palette = palettes[index % 4];
    const drink = drinkIllustration({ id: item.id, illustration: item.id }, `catalog-${item.id}`)
      .replace("<svg ", `<svg x="${x + 24}" y="${y + 10}" width="164" height="164" `)
      .replaceAll("var(--juice, #ecc279)", palette.top)
      .replaceAll("var(--juice-bottom, #d48256)", palette.bottom);
    return `<rect x="${x}" y="${y}" width="212" height="204" rx="14" fill="${palette.background}" stroke="#d5decb"/>${drink}<text x="${x + 106}" y="${y + 187}" text-anchor="middle" font-size="16">${item.name}</text>`;
  })
  .join("\n");
const height = 134 + Math.ceil(illustrations.length / 4) * 224;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="${height}" viewBox="0 0 960 ${height}"><rect width="960" height="${height}" fill="#f6f5f0"/><style>text{font-family:Arial,sans-serif;fill:#29352f}</style><text x="30" y="46" font-size="30" font-weight="bold">Les illustrations du bar</text><text x="30" y="78" font-size="17">${illustrations.length} silhouettes à choisir dans l’éditeur de recette.</text>${cards}</svg>\n`;
const python = recipes.find((item) => item.id === "python-colada");
const pythonPath = fileURLToPath(new URL("../docs/python-colada.svg", import.meta.url));
const pythonDrink = drinkIllustration(python, "python-preview").replace(
  "<svg ",
  '<svg x="65" y="72" width="290" height="290" ',
);
const pythonSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="440" viewBox="0 0 420 440"><rect x="1" y="1" width="418" height="438" rx="20" fill="#e9eddf" stroke="#c8d6bf"/><style>text{font-family:Arial,sans-serif;fill:#253d2b}</style><text x="24" y="48" font-size="30" font-weight="bold">Python Colada</text>${pythonDrink}<text x="24" y="382" font-size="18">Menthe concentrée · Coca-Cola</text><text x="24" y="414" font-size="16">10 g + 170 g · Pétillante</text></svg>\n`;
for (const [file, contents] of [
  [output, svg],
  [pythonPath, pythonSvg],
]) {
  if (process.argv.includes("--check")) {
    if (readFileSync(file, "utf8") !== contents) {
      throw new Error("Régénérez le catalogue d’illustrations.");
    }
  } else {
    writeFileSync(file, contents);
  }
}
console.log(`Catalogue de ${illustrations.length} illustrations vérifié.`);
