"""Génère les broches et le schéma depuis hardware/wiring.json ; prépare LittleFS."""
from pathlib import Path
import html
import json
import re
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
CHECK = "--check" in sys.argv
wiring = json.loads((ROOT / "hardware/wiring.json").read_text(encoding="utf-8"))
motor_pins = wiring["motorOutputPins"]
reserved_pins = {wiring["scale"]["data"], wiring["scale"]["clock"], wiring["emergencyStop"]["pin"]}
legacy_motor_pins = [pump[pin] for pump in wiring["pumps"] for pin in ("in1", "in2")]
default_motor_pins = [pump[pin] for pump in wiring["pumps"] if pump["defaultEnabled"]
                      for pin in ("in1", "in2", "enable") if pin in pump]
if (len(set(motor_pins)) != len(motor_pins) or reserved_pins.intersection(motor_pins)
        or len(set(legacy_motor_pins)) != len(legacy_motor_pins)
        or len(set(default_motor_pins)) != len(default_motor_pins)
        or not set(default_motor_pins + legacy_motor_pins).issubset(motor_pins)
        or any(("enable" in pump) != (pump.get("channel") in ("A", "B")) for pump in wiring["pumps"])):
    raise SystemExit("Broches des pompes invalides.")
if wiring["driverControl"].get("maxForwardPumps") != 1 or not wiring["driverControl"].get("parallelReturns") or not wiring["driverControl"].get("preemptReturnForDose"):
    raise SystemExit("Ordonnancement des moteurs incompatible avec le firmware.")
power = wiring["power"]
if power["connectorView24"] != "mating-face-latch-up" or power["switchType"] != "maintained-SPST":
    raise SystemExit("Vue du connecteur ou type d’interrupteur non pris en charge.")
rows24 = power["connectorRows24"]
if len(rows24) != 2 or any(len(row) != 12 for row in rows24) or sorted(pin for row in rows24 for pin in row) != list(range(1, 25)):
    raise SystemExit("Repérage ATX 24 broches invalide.")

def atx_connector(x, y, pitch, cell, font, roles=False):
    """Vue de face des alvéoles, rangée près du clip en premier."""
    parts, positions = [], {}
    width = 11 * pitch + cell
    parts.append(f'<rect x="{x-10}" y="{y-12}" width="{width+20}" height="{pitch+cell+24}" rx="12" fill="#eef2f5" stroke="#718b9b" stroke-width="2"/>')
    parts.append(f'<rect x="{x+width/2-36}" y="{y-30}" width="72" height="18" rx="4" fill="#d5dfe6" stroke="#718b9b" stroke-width="2"/>')
    for row_index, row in enumerate(rows24):
        for column, pin in enumerate(row):
            cx, cy = x + column * pitch, y + row_index * pitch
            signal = "PS_ON#" if pin == power["psOnPin24"] else "COM" if pin == power["comPin24"] else "other"
            fill = "#bfe4c8" if signal == "PS_ON#" else "#d2d7dd" if signal == "COM" else "#fff"
            stroke = "#286d3d" if signal == "PS_ON#" else "#354454" if signal == "COM" else "#b5c3cb"
            parts.append(f'<rect data-atx-pin="{pin}" data-signal="{signal}" x="{cx}" y="{cy}" width="{cell}" height="{cell}" rx="4" fill="{fill}" stroke="{stroke}" stroke-width="{3 if signal != "other" else 1.3}"/>')
            number_y = cy + (cell * .43 if roles and signal != "other" else cell / 2 + font * .34)
            parts.append(f'<text x="{cx+cell/2}" y="{number_y}" text-anchor="middle" style="font-size:{font}px;font-weight:{700 if signal != "other" else 400}">{pin}</text>')
            if roles and signal != "other":
                parts.append(f'<text x="{cx+cell/2}" y="{cy+cell*.8}" text-anchor="middle" style="font-size:{font*.53}px">{signal}</text>')
            positions[pin] = (cx + cell / 2, cy)
    return parts, positions

def output(path, content):
    path = ROOT / path
    expected = content.encode("utf-8")
    if path.exists() and path.read_bytes() == expected:
        return
    if CHECK:
        raise SystemExit(f"Fichier généré à actualiser : {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    # L'écriture binaire préserve les fins de ligne LF imposées par Git sous Windows.
    path.write_bytes(expected)

version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
if not re.fullmatch(r"\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?", version):
    raise SystemExit("Version de l’application invalide dans package.json.")
index_source = (ROOT / "web/index.html").read_text(encoding="utf-8")
index_versioned, markers = re.subn(
    r'(<span id="web-version">)[^<]*(</span>)',
    lambda match: f"{match[1]}v{version}{match[2]}",
    index_source,
)
if markers != 1:
    raise SystemExit("Indicateur de version introuvable ou dupliqué dans web/index.html.")
if index_versioned != index_source:
    output("web/index.html", index_versioned)
output("firmware/include/ReleaseVersion.hpp", f'''// Généré depuis package.json par tools/prepare_firmware.py.
#pragma once

namespace cocktail {{
inline constexpr char FIRMWARE_VERSION[] = "{version}";
}}  // namespace cocktail
''')

pins = "// Généré par tools/prepare_firmware.py depuis hardware/wiring.json.\n#pragma once\n#include <cstdint>\nnamespace hw {\n"
pins += f'constexpr const char* WIFI_SSID = "{wiring["wifiSsid"]}";\n'
pins += f'constexpr uint8_t PUMP_SLOTS = {len(wiring["pumps"])};\n'
pins += f'constexpr uint32_t PWM_HZ = {wiring["pwmHz"]};\n'
pins += f'constexpr uint32_t PUMP_RETURN_MS = {wiring["driverControl"]["returnDurationMs"]}, DIRECTION_PAUSE_MS = {wiring["driverControl"]["directionPauseMs"]};\n'
for label, key in [("PUMP_IN1", "in1"), ("PUMP_IN2", "in2")]:
    pins += f'constexpr uint8_t {label}[PUMP_SLOTS] = {{{", ".join(str(p[key]) for p in wiring["pumps"])}}};\n'
pins += f'constexpr int8_t DEFAULT_PUMP_ENABLE[PUMP_SLOTS] = {{{", ".join(str(p.get("enable", -1)) for p in wiring["pumps"])}}};\n'
pump_channels = ", ".join(f"'{p['channel']}'" if "channel" in p else "0" for p in wiring["pumps"])
pins += f'constexpr char DEFAULT_PUMP_CHANNEL[PUMP_SLOTS] = {{{pump_channels}}};\n'
pins += f'constexpr uint8_t MOTOR_OUTPUT_PINS[] = {{{", ".join(map(str, motor_pins))}}};\n'
pins += f'constexpr uint8_t SCALE_DATA = {wiring["scale"]["data"]}, SCALE_CLOCK = {wiring["scale"]["clock"]}, EMERGENCY_PIN = {wiring["emergencyStop"]["pin"]};\n}}\n'
output("firmware/include/HardwarePins.hpp", pins)
output("web/hardware.js", '// Généré depuis hardware/wiring.json par tools/prepare_firmware.py.\nexport const pumpSlots = ' + json.dumps(wiring["pumps"], ensure_ascii=False, separators=(",", ":")) + ';\n' + f'export const motorOutputPins = {motor_pins};\nexport const pumpReturnDurationMs = {wiring["driverControl"]["returnDurationMs"]};\nexport const pumpDirectionPauseMs = {wiring["driverControl"]["directionPauseMs"]};\n')
result = subprocess.run(["node", "--input-type=module", "-e", """
import { BarConfiguration } from "./web/configuration.js";
import { illustrations } from "./web/illustrations.js";
import { recipes, liquids, categories, PYTHON_COLADA_ID, mixedStationRecipes, carlosRecipe, LIBRARY_REVISION } from "./web/recipes.js";
const configuration = new BarConfiguration().snapshot();
const assignments = { pomme: 1, orange: 2, menthe: 3, "coca-cola": 4 };
const migration = Object.fromEntries(
  Object.entries(liquids)
    .filter(([id, ingredient]) => ingredient.pump !== null || Object.hasOwn(assignments, id))
    .map(([id, ingredient]) => [id, {
      name: ingredient.name, before: ingredient.pump, after: assignments[id] ?? null,
    }]),
);
for (const [id, ingredient] of Object.entries(configuration.liquids)) {
  ingredient.pump = assignments[id] ?? null;
}
const library = [
  [1, [recipes.find(item => item.id === PYTHON_COLADA_ID)]],
  [2, mixedStationRecipes],
  [LIBRARY_REVISION, [carlosRecipe]],
].map(([revision, recipes]) => ({
  revision, recipes, categories,
  ingredients: Object.fromEntries(recipes.flatMap(recipe =>
    recipe.ingredients.map(({ liquid }) => [liquid, { ...liquids[liquid], pump: null }]))),
}));
library.splice(2, 0, { revision: 3, pumpAssignments: migration });
configuration.libraryRevision = library.at(-1).revision;
console.log(JSON.stringify({ configuration, illustrations, library }));
"""], cwd=ROOT, check=True, capture_output=True, text=True, encoding="utf-8")
catalog = json.loads(result.stdout)
config_json = json.dumps(catalog["configuration"], ensure_ascii=False, separators=(",", ":"))
illustration_header = '#pragma once\n#include <cstring>\nnamespace cocktail {\n'
illustration_header += 'inline bool validIllustration(const char* value) { if (!value) return false;\n'
for item in catalog["illustrations"]:
    illustration_header += f'  if (std::strcmp(value, "{item["id"]}") == 0) return true;\n'
illustration_header += '  return false;\n}\ninline const char* defaultIllustrationFor(const char* recipeId) {\n'
for item in catalog["configuration"]["recipes"]:
    illustration_header += f'  if (recipeId && std::strcmp(recipeId, "{item["id"]}") == 0) return "{item["illustration"]}";\n'
illustration_header += '  return "highball";\n}\n}\n'
output("firmware/include/IllustrationCatalog.hpp", illustration_header)
library_json = json.dumps(catalog["library"], ensure_ascii=False, separators=(",", ":"))
output("firmware/include/CatalogAdditions.hpp", '#pragma once\nnamespace cocktail {\nconstexpr const char* LIBRARY_ADDITIONS_JSON = R"CATALOG(' + library_json + ')CATALOG";\n}\n')
output("firmware/include/DefaultConfig.hpp", '// Généré depuis le même catalogue que l’interface.\n#pragma once\nconst char DEFAULT_CONFIG[] PROGMEM = R"CONFIG(' + config_json + ')CONFIG";\n')

svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="1660" height="1480" viewBox="0 0 1660 1480"><rect width="1660" height="1480" fill="#f7fafb"/><style>text{font-family:Arial,sans-serif;fill:#203442;font-size:17px}.title{font-size:30px;font-weight:bold}.head{font-size:21px;font-weight:bold}.small{font-size:15px}.wire{fill:none;stroke-width:3;stroke-linejoin:round}.box{fill:white;stroke:#9aafb9;stroke-width:2}</style>']
def text(x, y, value, cls=""):
    svg.append(f'<text x="{x}" y="{y}" class="{cls}">{html.escape(str(value))}</text>')
def box(x, y, width, height, label):
    svg.append(f'<rect class="box" x="{x}" y="{y}" width="{width}" height="{height}" rx="12"/>'); text(x+18, y+32, label, "head")
def wire(points, color="#2478aa"):
    svg.append(f'<polyline class="wire" stroke="{color}" points="{points}"/>')
text(42, 48, f'Code & Cocktails — branchements, révision {wiring["revision"]}', "title")
text(42, 78, "ATX 12 V / 5 V · ESP32-DevKitC V4 · 2 × DRV8871 + L298N double · HX711 + cellule de charge")
box(40, 120, 350, 330, "Alimentation PC / ATX")
for y, value in [(185, "+12 V — jaune → fusibles moteurs"), (225, "+5 V — rouge → F-ESP (1 A)"), (265, "COM — noir → masse commune"), (305, f'PS_ON — vert, broche {power["psOnPin24"]} / 24'), (410, "S1 fermé : rails principaux actifs")]: text(60, y, value)
wire("390,300 455,300 455,350 390,350", "#427b4c")
svg.append('<circle cx="390" cy="350" r="5" fill="white" stroke="#427b4c" stroke-width="2"/><circle cx="390" cy="380" r="5" fill="white" stroke="#427b4c" stroke-width="2"/>')
wire("390,380 455,380 455,420 420,420 420,265 390,265", "#384853")
wire("390,350 408,371", "#427b4c"); text(440, 373, "S1", "head")
text(60, 438, "Interrupteur maintenu PS_ON ↔ COM", "small")
box(590, 120, 330, 660, "ESP32-DevKitC V4")
text(610, 182, "5V ← +5 V ATX (via F-ESP)"); text(610, 218, "GND ← COM ATX")
wire("390,220 545,220 545,177 590,177", "#c44840")
wire("390,260 560,260 560,213 590,213", "#384853")
text(610, 257, "Sorties logiques : 3,3 V", "small")
for index, pump in enumerate(p for p in wiring["pumps"] if p["defaultEnabled"]):
    y = 120 + index*132
    channel = pump.get("channel")
    name = f"L298N canal {channel}" if channel else "DRV8871"
    first, second = ("IN3", "IN4") if channel == "B" else ("IN1", "IN2")
    box(1100, y, 400, 112, f'{name} / pompe {pump["number"]}')
    text(1120, y+63, f'{first} ← GPIO{pump["in1"]}')
    text(1120, y+92, f'{second} ← GPIO{pump["in2"]}')
    if channel:
        text(1310, y+63, f'EN{channel} ← GPIO{pump["enable"]} (PWM)', "small")
        text(1310, y+92, "OUT3 / OUT4" if channel == "B" else "OUT1 / OUT2", "small")
    else:
        text(1380, y+61, "VM = +12 V", "small"); text(1380, y+89, "GND = COM", "small")
    ey = 285 + index*58
    enable = f' / GPIO{pump["enable"]}' if channel else ""
    text(610, ey, f'P{pump["number"]} : GPIO{pump["in1"]} / GPIO{pump["in2"]}{enable}')
    wire(f'920,{ey-6} {960+index*24},{ey-6} {960+index*24},{y+58} 1100,{y+58}', ["#2478aa", "#627fba", "#658868", "#ae8858", "#9b77a3", "#b67868"][index % 6])
    svg.append(f'<circle cx="1570" cy="{y+55}" r="32" fill="#e6edf2" stroke="#6e8c9b" stroke-width="2"/>')
    text(1548, y+61, f'M{pump["number"]}', "head")
    wire(f'1500,{y+41} 1539,{y+41}'); wire(f'1500,{y+69} 1539,{y+69}')
box(1100, 670, 490, 170, "Alimentation du L298N · P3 et P4")
text(1120, 731, "+12 V moteurs protégé · GND commun", "small")
text(1120, 760, "+5 V logique externe avec cavalier 5V-EN retiré", "small")
text(1120, 789, "Retirer les cavaliers ENA/ENB · rappels de 10 kΩ vers GND", "small")
text(1120, 818, "Un module L298N alimente les deux moteurs", "small")
text(1110, 910, "P5 et P6 optionnelles · choisir des GPIO libres dans Configuration", "small")
text(1110, 940, f'Retour bouteille {wiring["driverControl"]["returnDurationMs"] // 1000} s · pause de sens {wiring["driverControl"]["directionPauseMs"]} ms', "small")
text(1110, 967, "Un versement + retours parallèles", "small")
text(1110, 993, "DRV8871 · VM/GND : 100 nF + ≥100 µF · rappels 10 kΩ", "small")
text(1110, 1019, "DRV8871 · ILIM selon le moteur", "small")
text(610, 680, f'HX711 : DT GPIO{wiring["scale"]["data"]}, SCK GPIO{wiring["scale"]["clock"]}')
text(610, 720, f'Arrêt : GPIO{wiring["emergencyStop"]["pin"]} (NC)')
box(40, 490, 470, 240, "Distribution des alimentations")
text(60, 549, "+12 V → arrêt NC → fusibles → pilotes")
text(60, 585, "+5 V → fusible F-ESP 1 A → broche 5V ESP32")
text(60, 621, "COM → tous les GND, en étoile côté ATX")
text(60, 657, "F1…F6 : selon le courant de chaque pompe")
text(60, 698, "Ne jamais relier 12 V à l’ESP32 ou au HX711.", "small")
box(40, 755, 470, 260, "S1 · prise ATX 24 broches")
text(60, 811, "Face des alvéoles, côté carte mère · clip en haut", "small")
connector, _ = atx_connector(62, 854, 35, 29, 14)
svg.extend(connector)
text(60, 953, f'{power["psOnPin24"]} = PS_ON# (vert) · {power["comPin24"]} = COM (noir)', "small")
text(60, 979, "S1 maintenu entre ces deux alvéoles · ON/OFF", "small")
text(60, 1003, "Vue agrandie : interrupteur-atx.svg", "small")
box(40, 1050, 470, 250, "Arrêt pompes / contact auxiliaire NC")
text(60, 1108, "3V3 → 10 kΩ → GPIO34 → contact NC → GND")
text(60, 1149, "Fermé : 0 V, fonctionnement autorisé")
text(60, 1185, "Ouvert / fil coupé : arrêt logiciel verrouillé")
text(60, 1223, "Contact de puissance NC distinct en série sur +12 V", "small")
text(60, 1257, "Prendre un bouton à 2 contacts NC, calibré 12 V DC.", "small")
box(590, 1050, 340, 250, "HX711 · canal A, gain 128")
text(610, 1108, "VCC et VDD → 3V3 · GND → COM")
text(610, 1147, f'DT / DOUT → GPIO{wiring["scale"]["data"]}')
text(610, 1184, f'SCK / CLK → GPIO{wiring["scale"]["clock"]}')
text(610, 1222, "RATE → GND (10 mesures/s)", "small")
text(610, 1257, "Module compatible alimentation 3,3 V", "small")
box(1130, 1050, 470, 250, "Cellule de charge · pont complet")
for index, label in enumerate(["E+ → excitation +", "E− → excitation −", "A+ → signal +", "A− → signal −"]):
    y = 1108 + index*40; text(1150, y, label); text(944, y, label.split(" → ")[0]); wire(f'930,{y-5} 1130,{y-5}', ["#c44840", "#384853", "#427b4c", "#b08728"][index])
wire("756,780 756,1050"); text(775, 1024, "DT / SCK / 3V3 / GND", "small")
text(42, 1352, "USB : débrancher le +5 V ATX de la carte pendant la programmation. Garder la masse commune.", "head")
text(42, 1387, "Les couleurs ATX sont indicatives : vérifier le connecteur. Ne pas ouvrir l’alimentation ni intervenir sur le secteur.", "small")
text(42, 1413, "Source : hardware/wiring.json · Régénération : python3 tools/prepare_firmware.py · Ne pas modifier ce dessin à la main.", "small")
svg.append("</svg>")
output("hardware/branchements.svg", "\n".join(svg)+"\n")
pump_rows = []
for pump in wiring["pumps"]:
    channel = pump.get("channel")
    first, second = ("IN3", "IN4") if channel == "B" else ("IN1", "IN2")
    name = f"L298N canal {channel}" if channel else "DRV8871"
    optional = " (option, paire historique)" if not pump["defaultEnabled"] else ""
    enable = f'`EN{channel}` ← GPIO{pump["enable"]}' if channel else "—"
    pump_rows.append(f'| P{pump["number"]}{optional} | {name} | `{first}` ← GPIO{pump["in1"]} | `{second}` ← GPIO{pump["in2"]} | {enable} |')
rows = "\n".join(pump_rows)
output("hardware/broches.md", f'''<!-- Généré depuis wiring.json ; ne pas modifier à la main. -->
# Affectation des broches — révision {wiring["revision"]}

| Pompe | Pilote | Dosage | Retour | PWM séparé |
| --- | --- | --- | --- | --- |
{rows}

P5 et P6 sont désactivées en usine. GPIO21 est utilisé par P4 dans le montage
par défaut. Si tu ajoutes P5, vérifie les GPIO proposés dans Configuration.
GPIO16 et GPIO17 sont utilisables sur l’ESP32-WROOM-32.

- HX711 DOUT : GPIO{wiring["scale"]["data"]} ; SCK : GPIO{wiring["scale"]["clock"]}.
- HX711 VCC/VDD : 3,3 V ; GND : COM ; RATE bas : 10 mesures/s.
- Arrêt NC : GPIO{wiring["emergencyStop"]["pin"]}, rappel externe 10 kΩ vers 3V3, contact vers GND.
- PWM à {wiring["pwmHz"]} Hz sur 8 bits. Le DRV8871 reçoit le PWM sur l’entrée du sens choisi. Le L298N reçoit le PWM sur ENA ou ENB.
- Retour bouteille optionnel : {wiring["driverControl"]["returnDurationMs"] // 1000} s après chaque dose ; pause de {wiring["driverControl"]["directionPauseMs"]} ms avant inversion.
- ATX : +12 V moteurs, +5 V vers 5V ESP32 ; masse COM commune.
- S1 maintenu : PS_ON (broche {power["psOnPin24"]}, vert habituel) vers COM (broche {power["comPin24"]}, noir habituel).
- ATX : vue des alvéoles côté carte mère, clip en haut ; 4e et 5e positions de la rangée supérieure. Voir [le détail S1](interrupteur-atx.svg).
''')

detail = ['<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="850" viewBox="0 0 1100 850"><rect width="1100" height="850" fill="#f7fafb"/><style>text{font-family:Arial,sans-serif;fill:#203442;font-size:18px}.title{font-size:30px;font-weight:bold}.small{font-size:15px}</style>']
def note(x, y, value, cls=""):
    detail.append(f'<text x="{x}" y="{y}" class="{cls}">{html.escape(value)}</text>')
note(40, 52, "S1 — interrupteur sur prise ATX 24 broches", "title")
note(40, 91, "Extrémité du faisceau côté carte mère · vue des alvéoles · fils derrière")
note(40, 127, "Sur un connecteur 20+4, réunir les 4 broches détachables avant le repérage.", "small")
note(40, 169, "Câbler alimentation coupée et débranchée du secteur.")
connector, positions = atx_connector(95, 330, 76, 62, 24, roles=True)
detail.extend(connector)
ps_x, ps_y = positions[power["psOnPin24"]]
com_x, com_y = positions[power["comPin24"]]
detail.append(f'<path d="M{ps_x} {ps_y}V220" fill="none" stroke="#286d3d" stroke-width="4"/>')
detail.append(f'<path d="M{com_x} {com_y}V220" fill="none" stroke="#354454" stroke-width="4"/>')
for x in [ps_x, com_x]: detail.append(f'<circle cx="{x}" cy="220" r="6" fill="white" stroke="#354454" stroke-width="2"/>')
detail.append(f'<path d="M{ps_x} 220L{com_x-15} 193" fill="none" stroke="#354454" stroke-width="4" stroke-linecap="round"/>')
note(477, 209, "S1 : interrupteur maintenu à 2 bornes")
note(477, 238, "Contact fermé = ON · contact ouvert = OFF", "small")
note(652, 281, "Clip de verrouillage")
detail.append('<path d="M640 285L589 308" fill="none" stroke="#718b9b" stroke-width="2"/>')
note(40, 528, "Rangée côté clip : 4e alvéole = 16 (PS_ON#), 5e alvéole = 17 (COM).")
note(40, 582, "PS_ON# : vert habituel · COM : noir habituel. Compter les positions, même si tous les fils sont noirs.")
note(40, 632, "ON fermé : S1 relie PS_ON# à COM ; les rails +12 V et +5 V principaux sont activés.")
note(40, 666, "OFF ouvert : rails principaux coupés ; le +5VSB reste présent tant que le secteur est branché.")
note(40, 716, "Montage durable : rallonge/adaptateur ATX avec raccordements isolés. Le courant moteur ne traverse pas S1.", "small")
note(40, 750, "Ce repérage ne s’applique pas aux prises modulaires côté bloc, dont le brochage dépend du fabricant.", "small")
detail.append('<a href="https://www.corsair.com/us/en/explorer/diy-builder/power-supply-units/how-to-test-a-psu-power-supply-unit/">')
note(40, 808, "Repérage officiel : Corsair", "small")
detail.append('</a>')
note(400, 808, f'Généré depuis hardware/wiring.json · révision {wiring["revision"]}', "small")
detail.append('</svg>')
output("hardware/interrupteur-atx.svg", "\n".join(detail)+"\n")
subprocess.run(["node", str(ROOT / "tools/export_illustrations.mjs"), *(["--check"] if CHECK else [])], cwd=ROOT, check=True)
if not CHECK:
    data = ROOT / "firmware/data"
    data.mkdir(exist_ok=True)
    for path in (ROOT / "web").iterdir():
        if path.is_file(): shutil.copy2(path, data / path.name)
print(f'Broches et schéma cohérents ; catalogue initial : {len(config_json.encode())} octets.')
