/** Illustrations vectorielles locales : mêmes dessins dans la carte et l’éditeur. */
export const illustrations = [
  { id: "cola-mint", name: "Cola noir à la menthe" },
  { id: "highball", name: "Highball aux agrumes" },
  { id: "collins", name: "Collins pétillant" },
  { id: "lowball", name: "Verre à whisky" },
  { id: "martini", name: "Verre à martini" },
  { id: "coupe", name: "Coupe fruitée" },
  { id: "margarita", name: "Coupe à margarita" },
  { id: "hurricane", name: "Cocktail tropical" },
  { id: "wine", name: "Ballon spritz" },
  { id: "flute", name: "Flûte de fête" },
  { id: "mule", name: "Mug cuivré" },
  { id: "tiki", name: "Tiki exotique" },
  { id: "smoothie", name: "Smoothie crémeux" },
  { id: "shot", name: "Petit shooter" },
  { id: "carafe", name: "Carafe de limonade" },
  { id: "pint", name: "Pinte fraîche" },
  { id: "coffee", name: "Café glacé" },
  { id: "bubble-tea", name: "Bubble tea" },
  { id: "coconut", name: "Noix de coco" },
  { id: "mason-jar", name: "Bocal fruité" },
  { id: "frozen", name: "Granité givré" },
  { id: "tea", name: "Thé à la menthe" },
  { id: "berry", name: "Coupe aux fruits rouges" },
  { id: "layered", name: "Cocktail à étages" },
  { id: "punch", name: "Bol de punch" },
  { id: "bottle", name: "Bouteille de limonade" },
  { id: "lemon-soda", name: "Citron vert pétillant" },
  { id: "chocolate", name: "Chocolat gourmand" },
];
const recipeIllustrations = {
  "python-colada": "cola-mint",
  java: "highball",
  python: "coupe",
  ruby: "wine",
  cpp: "collins",
  "gin-tonic": "wine",
  "vodka-orange": "highball",
  "tequila-sunrise": "hurricane",
  "cuba-libre": "lowball",
  "whisky-cola": "lowball",
  "dark-stormy": "mule",
  "moscow-mule": "mule",
  paloma: "highball",
  negroni: "lowball",
  americano: "lowball",
  "dry-martini": "martini",
  manhattan: "coupe",
  daiquiri: "coupe",
  margarita: "margarita",
  sidecar: "coupe",
  cosmopolitan: "martini",
  "white-lady": "martini",
  gimlet: "coupe",
  "tom-collins": "collins",
  "whisky-sour": "lowball",
  "pina-colada": "hurricane",
  "aperol-spritz": "wine",
  kir: "flute",
  "black-russian": "lowball",
  "white-russian": "lowball",
  "espresso-martini": "martini",
  "virgin-sunrise": "hurricane",
  "shirley-temple": "collins",
  "roy-rogers": "pint",
  "virgin-colada": "smoothie",
  citronnade: "carafe",
  "diabolo-menthe": "highball",
};
export const defaultIllustration = (recipeId) => recipeIllustrations[recipeId] || "highball";

export function drinkIllustration(recipe, prefix = `drink-${recipe.id}`) {
  const kind = illustrations.some((item) => item.id === recipe.illustration)
    ? recipe.illustration
    : defaultIllustration(recipe.id);
  const key = String(prefix).replace(/[^a-zA-Z0-9-]/g, "");
  const juice = `url(#juice-${key})`;
  const glass = 'fill="#ffffff55" stroke="#798e857d" stroke-width="1.7"';
  const line = 'fill="none" stroke="#8a9b8c" stroke-width="2.3" stroke-linecap="round"';
  const ice =
    '<rect x="55" y="64" width="19" height="18" rx="4" fill="#fffbe5" fill-opacity=".5" transform="rotate(12 65 73)"/><rect x="79" y="79" width="16" height="17" rx="3" fill="#fffce5" fill-opacity=".4" transform="rotate(-15 87 87)"/>';
  const citrus = (x, y, radius = 16) =>
    `<circle cx="${x}" cy="${y}" r="${radius}" fill="#e2ac50"/><circle cx="${x}" cy="${y}" r="${radius - 3}" fill="#fbe9a6"/><path d="M${x} ${y - radius + 5}v${radius * 2 - 10}m${-radius + 5} ${-radius + 5}h${radius * 2 - 10}m${-radius * 2 + 10} ${-radius + 5}l${radius * 2 - 10} ${radius * 2 - 10}" stroke="#e9c56b" stroke-width="1.5" fill="none"/>`;
  const mint =
    '<path d="M90 42q-21-26-26-9 5 17 26 9Zm0 0q1-30 20-21 2 17-20 21Z" fill="#718d58"/><path d="m75 29 15 13 13-16" stroke="#9db47c" fill="none"/>';
  const straw =
    '<path d="m83 107 9-101h18" fill="none" stroke="#66896a" stroke-width="3.5" stroke-linejoin="round"/>';
  let body;
  switch (kind) {
    case "cola-mint":
      body = `<defs><linearGradient id="cola-${key}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0a100e"/><stop offset=".6" stop-color="#18261e"/><stop offset="1" stop-color="#315d3a"/></linearGradient></defs><path d="M37 24h67l-7 99q-27 8-53 0Z" ${glass}/><path d="M41 43h59l-6 77q-25 6-47 0Z" fill="url(#cola-${key})"/><path d="m84 113 8-107h18" stroke="#4b9461" stroke-width="4" fill="none" stroke-linejoin="round"/><path d="m48 48 3 63" stroke="#9abf8d" stroke-opacity=".6" stroke-width="3" stroke-linecap="round"/><g fill="#a7d891" fill-opacity=".8"><circle cx="59" cy="107" r="2.4"/><circle cx="78" cy="94" r="1.7"/><circle cx="66" cy="79" r="3"/><circle cx="87" cy="65" r="2.3"/><circle cx="58" cy="56" r="1.6"/><circle cx="76" cy="48" r="2"/><circle cx="67" cy="32" r="2.5"/><circle cx="82" cy="20" r="1.7"/></g><path d="M42 43q12-6 29 0t29-1" fill="none" stroke="#85b878" stroke-width="3" opacity=".8"/><rect x="55" y="60" width="19" height="18" rx="4" fill="#d5efd5" fill-opacity=".2" transform="rotate(12 65 69)"/><path d="M46 35Q20 9 23 30q4 17 23 5Zm0 0q1-30 20-23 4 19-20 23Z" fill="#4e985b"/><path d="m27 28 19 7 12-16" stroke="#a0ca7d" fill="none" stroke-width="1.5"/>`;
      break;
    case "collins":
      body = `${straw}<path d="M49 16h43l-4 108q-17 6-35 0Z" ${glass}/><path d="M52 45h37l-3 75q-15 5-30 0Z" fill="${juice}"/>${ice}<g fill="#f9f8d1"><circle cx="65" cy="55" r="2"/><circle cx="78" cy="100" r="2.5"/><circle cx="73" cy="42" r="2"/></g>${citrus(96, 27, 16)}`;
      break;
    case "lowball":
      body = `<path d="M28 52h84l-7 67q-35 9-70 0Z" ${glass}/><path d="M33 76h74l-5 39q-32 8-64 0Z" fill="${juice}"/>${ice}<path d="M36 58v45" stroke="#fff" stroke-opacity=".65" stroke-width="4" stroke-linecap="round"/><path d="M83 64q14-34 25-16" fill="none" stroke="#dc9a49" stroke-width="7" stroke-linecap="round"/>`;
      break;
    case "martini":
      body = `<path d="M70 85v40m-23 1h46" ${line}/><path d="M22 30h96L70 87Z" ${glass}/><path d="M34 42h72L70 82Z" fill="${juice}"/><path d="m88 12-29 64" stroke="#8c6b46" stroke-width="2"/><ellipse cx="69" cy="53" rx="8" ry="6" fill="#87945a" transform="rotate(-35 69 53)"/><circle cx="67" cy="54" r="2" fill="#b96249"/><path d="m32 35 19 24" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`;
      break;
    case "coupe":
      body = `<path d="M70 84v39m-23 2h46" ${line}/><path d="M27 37h86q-3 49-43 49T27 37Z" ${glass}/><path d="M31 49h78q-7 33-39 33T31 49Z" fill="${juice}"/><path d="M37 45q1 14 10 24" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="96" cy="34" r="8" fill="#b85956"/><path d="M96 27q-4-10 5-15" stroke="#6e8a55" fill="none" stroke-width="2"/>`;
      break;
    case "margarita":
      body = `<path d="M70 88v36m-23 1h46" ${line}/><path d="M20 33h100q-2 22-27 28-2 29-23 29T47 61Q22 55 20 33Z" ${glass}/><path d="M27 44h86q-8 12-26 13-2 27-17 27T53 57q-19-1-26-13Z" fill="${juice}"/><path d="M20 33h100" stroke="#f9f8e9" stroke-width="5" stroke-linecap="round"/>${citrus(106, 34, 17)}`;
      break;
    case "hurricane":
      body = `${straw}<path d="M70 116v10m-21 1h42" ${line}/><path d="M45 20h50q-10 24-4 40t8 30q-1 27-29 27T41 90q2-14 8-30t-4-40Z" ${glass}/><path d="M49 45h42q-7 12-3 24t7 23q-2 20-25 20T45 92q3-15 7-25t-3-22Z" fill="${juice}"/>${ice}${citrus(99, 31, 19)}<path d="m37 7 28 26H18Z" fill="#cf765c"/><path d="m37 7 14 25" stroke="#f9d1a7" stroke-width="2"/>`;
      break;
    case "wine":
      body = `<path d="M70 94v31m-24 1h48" ${line}/><path d="M43 20h54q15 24 11 44-5 33-38 33T32 64q-4-20 11-44Z" ${glass}/><path d="M35 52h70q6 38-35 41T35 52Z" fill="${juice}"/>${ice}${citrus(100, 35, 18)}<path d="M43 32q-10 25-1 41" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`;
      break;
    case "flute":
      body = `<path d="M70 99v27m-20 0h40" ${line}/><path d="M54 12h32l-1 64q-1 24-15 25T55 76Z" ${glass}/><path d="M57 35h26l-1 42q-1 20-12 20T58 77Z" fill="${juice}"/><g fill="#fff7d2"><circle cx="65" cy="77" r="2"/><circle cx="75" cy="59" r="2.5"/><circle cx="67" cy="44" r="1.8"/><circle cx="73" cy="30" r="1.6"/></g><path d="M59 18v48" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`;
      break;
    case "mule":
      body = `<path d="M101 51q39-8 28 32-6 15-24 11" fill="none" stroke="#bd7b50" stroke-width="9"/><path d="M35 37h72l-3 66q-1 17-33 17t-33-17Z" fill="#c58456" stroke="#9b6445" stroke-width="1.5"/><path d="M42 43h58v15H42Z" fill="${juice}"/>${ice}<path d="M46 64v35" stroke="#f7c89b" stroke-width="5" stroke-linecap="round"/>${mint}${citrus(45, 37, 17)}`;
      break;
    case "tiki":
      body = `<path d="M39 32h66l-4 91q-31 7-58 0Z" fill="#b57b4e" stroke="#8f5e3a" stroke-width="2"/><path d="M45 42h54v18H45Z" fill="${juice}"/><path d="m43 63 17-6-4 17Zm58 0-17-6 4 17Z" fill="#6e4836"/><path d="m70 66-9 25h18Z" fill="#d5a26b"/><path d="M53 99q18 17 36 0v15H53Z" fill="#654b36"/><path d="M60 100v13m10-11v13m10-14v13" stroke="#e5c595" stroke-width="3"/><path d="m79 34-4-27 13 18 12-20-2 30 18-11-11 20" fill="#6c8c50"/>${citrus(37, 34, 17)}`;
      break;
    case "smoothie":
      body = `<path d="m83 93 9-87h18" fill="none" stroke="#bd7764" stroke-width="4"/><path d="M38 43h67l-9 79q-24 7-49 0Z" ${glass}/><path d="M42 51h59l-8 68q-23 6-43 0Z" fill="${juice}"/><path d="M37 44q1-19 18-17-2-16 14-14 7-12 16 4 17-1 15 15 10-1 8 12Z" fill="#fff5dc" stroke="#dfcfb3"/><path d="M51 36h41M61 24h24" stroke="#e7dac0" stroke-width="3" stroke-linecap="round"/><circle cx="97" cy="43" r="7" fill="#bf6762"/><g fill="#faf1d3"><circle cx="59" cy="74" r="2"/><circle cx="78" cy="93" r="2"/><circle cx="66" cy="110" r="1.5"/></g>`;
      break;
    case "shot":
      body = `<path d="M45 47h51l-6 77H51Z" ${glass}/><path d="M49 71h43l-4 46H53Z" fill="${juice}"/><path d="M51 122h38" stroke="#b6c5b7" stroke-width="5"/><path d="M53 54v37" stroke="#fff" stroke-width="3" stroke-linecap="round"/>${citrus(103, 106, 19)}`;
      break;
    case "carafe":
      body = `<path d="M91 46q43-4 33 35-5 20-21 21" fill="none" stroke="#97ad9a" stroke-width="5"/><path d="m43 21 51 3-7 24 15 62q4 17-31 18t-34-18l13-62Z" ${glass}/><path d="m48 64 42-1 9 47q3 13-28 14t-31-14Z" fill="${juice}"/>${citrus(66, 84, 16)}${citrus(81, 110, 11)}<path d="M47 24 37 18" ${line}/><path d="m57 109 10-13 9 9 10-14" stroke="#789556" stroke-width="4" fill="none"/>`;
      break;
    case "pint":
      body = `<path d="M31 24h80l-12 96q-29 9-58 0Z" ${glass}/><path d="M36 45h70l-10 72q-25 7-52 0Z" fill="${juice}"/><path d="M33 38q3-15 17-10 5-12 17-2 12-11 21 0 17-4 20 12v13H34Z" fill="#fff6dd"/><path d="M40 56 48 104" stroke="#fff" stroke-opacity=".65" stroke-width="3" stroke-linecap="round"/><g fill="#f7edd2"><circle cx="63" cy="91" r="2"/><circle cx="85" cy="69" r="2.5"/><circle cx="73" cy="112" r="2"/></g>`;
      break;
    case "coffee":
      body = `<path d="M102 57q32-3 24 25-3 15-23 14" fill="none" stroke="#97ad9a" stroke-width="6"/><path d="M35 40h70l-3 72q-32 14-64 0Z" ${glass}/><path d="M39 62h62l-2 47q-30 13-58 0Z" fill="#826044"/><path d="M39 65h62v19H39Z" fill="#e6d2af"/><path d="M39 54h62v12H39Z" fill="#bb9b71"/>${ice}<path d="m83 105 10-94h13" fill="none" stroke="#627d68" stroke-width="3"/>`;
      break;
    case "bubble-tea":
      body = `<path d="m77 114 8-105" stroke="#aa7b83" stroke-width="8"/><path d="M34 33h73l-9 90q-27 8-55 0Z" ${glass}/><path d="M39 45h63l-8 76q-23 6-47 0Z" fill="#d9b8a1"/><g fill="#5a4048"><circle cx="54" cy="112" r="5"/><circle cx="68" cy="116" r="5"/><circle cx="83" cy="111" r="5"/><circle cx="60" cy="99" r="5"/><circle cx="78" cy="98" r="5"/><circle cx="87" cy="87" r="4"/></g><path d="M31 33h79" stroke="#b6c4ac" stroke-width="6" stroke-linecap="round"/><path d="m81 92 5-81" stroke="#aa7b83" stroke-width="8"/>`;
      break;
    case "coconut":
      body = `<path d="m80 92 9-82h18" fill="none" stroke="#7c9a66" stroke-width="4"/><path d="M25 57q45-28 91 0l-7 34q-6 35-40 36T32 91Z" fill="#9f704d" stroke="#805a40" stroke-width="2"/><ellipse cx="70" cy="57" rx="44" ry="14" fill="#f5edd9"/><ellipse cx="70" cy="56" rx="35" ry="9" fill="${juice}"/><path d="m42 78 7 35m10-43 5 49m16-48-2 48m18-42-5 34" stroke="#c7986c" stroke-width="2" stroke-linecap="round"/>${citrus(112, 52, 18)}${mint}`;
      break;
    case "mason-jar":
      body = `<path d="M101 52q34-4 28 27-4 18-25 17" fill="none" stroke="#8eaa94" stroke-width="6"/><path d="M42 27h54v17q9 5 10 18v53q0 12-35 12t-35-12V62q1-13 6-18Z" ${glass}/><path d="M40 66h62v46q0 10-31 10t-31-10Z" fill="${juice}"/><path d="M42 29h54m-54 8h54" ${line}/>${ice}${citrus(65, 92, 15)}<path d="m82 107 7-100h17" fill="none" stroke="#79905a" stroke-width="4"/>`;
      break;
    case "frozen":
      body = `<path d="M70 95v29m-23 2h46" ${line}/><path d="M29 52h82L82 93q-12 8-24 0Z" ${glass}/><path d="M32 54h76L80 90q-10 7-20 0Z" fill="#7bc1cb"/><path d="m30 52 12-16 9 4 12-22 12 16 11-7 12 15 13 10Z" fill="#a5d7d4" stroke="#d5eeee" stroke-width="1.5"/><path d="m48 42 17-11-3 15 15-6 13 10-23 7Z" fill="#dbefdf"/><path d="m80 80 13-75h17" fill="none" stroke="#7e9fbb" stroke-width="4"/>`;
      break;
    case "tea":
      body = `<ellipse cx="70" cy="119" rx="48" ry="7" fill="#c6d1bc"/><path d="M104 60q30-3 23 19-5 14-24 9" fill="none" stroke="#8ca391" stroke-width="5"/><path d="M29 46h80l-9 60q-30 15-62 0Z" ${glass}/><path d="M34 58h70l-7 45q-27 12-56 0Z" fill="${juice}"/>${mint}<path d="M47 25q-8-10 0-19m17 18q-7-10 1-19" fill="none" stroke="#a3b19c" stroke-width="2" stroke-linecap="round"/><path d="m50 68 20 24 11-23" fill="none" stroke="#729259" stroke-width="3"/>`;
      break;
    case "berry":
      body = `<path d="M70 94v31m-24 1h48" ${line}/><path d="M29 43h82q0 53-41 53T29 43Z" ${glass}/><path d="M34 56h72q-5 36-36 36T34 56Z" fill="#ad5672"/><g fill="#c56d85"><circle cx="51" cy="69" r="7"/><circle cx="75" cy="79" r="8"/><circle cx="92" cy="62" r="6"/></g><g fill="#6c6d9e"><circle cx="81" cy="35" r="8"/><circle cx="96" cy="39" r="7"/></g><path d="M61 35q2-19 17-9 9 18-6 27Z" fill="#ce6c6c"/><path d="m68 24 5-10 6 13" fill="#75955f"/>`;
      break;
    case "layered":
      body = `<path d="M45 31h52l-6 93H51Z" ${glass}/><path d="M48 44h46l-1 20H49Z" fill="#ddc579"/><path d="M49 64h44l-1 21H50Z" fill="#9bc497"/><path d="M50 85h42l-1 21H51Z" fill="#dc9079"/><path d="M51 106h40l-1 14H52Z" fill="#a47786"/><path d="m53 39 2 65" fill="none" stroke="#fff" stroke-opacity=".65" stroke-width="3" stroke-linecap="round"/><path d="M50 124h42" stroke="#b2c2b4" stroke-width="4"/>`;
      break;
    case "punch":
      body = `<path d="M17 55h107q0 62-53 65T17 55Z" ${glass}/><path d="M22 69h97q-9 45-48 47T22 69Z" fill="${juice}"/><ellipse cx="70" cy="56" rx="53" ry="8" fill="none" stroke="#91a68f" stroke-width="2"/><path d="m96 79 13-66q2-10 10-4" fill="none" stroke="#8b9b84" stroke-width="5"/><ellipse cx="94" cy="83" rx="11" ry="7" fill="#bbc7b0"/>${citrus(48, 77, 13)}<circle cx="76" cy="93" r="7" fill="#b66d76"/><path d="M44 120h53" ${line}/>`;
      break;
    case "bottle":
      body = `<path d="M58 14h25v28l15 19v55q0 12-28 12t-27-12V61l15-19Z" ${glass}/><path d="M47 70h47v44q0 10-24 10t-23-10Z" fill="${juice}"/><path d="M56 13h29v11H56Z" fill="#719579"/><path d="M48 83h45v25H48Z" fill="#f3efd9" fill-opacity=".8"/>${citrus(71, 95, 10)}<path d="M62 31v21l-10 16" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`;
      break;
    case "lemon-soda":
      body = `<path d="M33 35h77l-9 85q-31 8-59 0Z" ${glass}/><path d="M38 52h67l-8 65q-26 7-51 0Z" fill="${juice}"/>${citrus(61, 83, 16)}${citrus(93, 37, 18)}<g fill="#f7ffdf"><circle cx="84" cy="101" r="3"/><circle cx="55" cy="112" r="2"/><circle cx="81" cy="70" r="2.4"/><circle cx="55" cy="59" r="2"/><circle cx="71" cy="28" r="2.5"/></g><path d="M92 121h-9" stroke="#a3b99e" stroke-width="3"/>`;
      break;
    case "chocolate":
      body = `<path d="M34 53h73l-10 69q-26 9-53 0Z" ${glass}/><path d="M39 61h63l-8 58q-23 7-47 0Z" fill="#76503d"/><path d="M33 54q2-14 16-14-2-15 13-15 10-18 20 0 17 0 17 15 12 1 11 14Z" fill="#eee0c2" stroke="#d0b894"/><path d="M45 50q11-20 22-4t28-2" stroke="#7d5540" stroke-width="3" fill="none"/><path d="m77 37 9-26 12 5-9 28" fill="#78513d" stroke="#5d402f" stroke-width="1.5"/><path d="M51 73v34" stroke="#d1b294" stroke-width="3" stroke-linecap="round"/>`;
      break;
    default:
      body = `${straw}<path d="M40 23h61l-7 100q-24 7-47 0Z" ${glass}/><path d="M44 48h53l-6 71q-22 6-41 0Z" fill="${juice}"/>${ice}<path d="m47 30 4 70" stroke="#fff" stroke-opacity=".65" stroke-width="3" stroke-linecap="round"/>${citrus(99, 37, 18)}`;
  }
  return `<svg viewBox="0 0 140 140" data-illustration="${kind}" aria-hidden="true"><defs><linearGradient id="juice-${key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--juice, #ecc279)"/><stop offset="100%" stop-color="var(--juice-bottom, #d48256)"/></linearGradient></defs><ellipse cx="72" cy="130" rx="37" ry="4" fill="#5b5c3912"/>${body}</svg>`;
}
