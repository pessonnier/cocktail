"""Génère les broches et le schéma depuis hardware/wiring.json ; prépare LittleFS."""
from pathlib import Path
import html
import json
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
CHECK = "--check" in sys.argv
wiring = json.loads((ROOT / "hardware/wiring.json").read_text())

def output(path, content):
    path = ROOT / path
    if CHECK:
        if not path.exists() or path.read_text() != content:
            raise SystemExit(f"Fichier généré à actualiser : {path}")
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)

pins = "// Généré par tools/prepare_firmware.py depuis hardware/wiring.json.\n#pragma once\n#include <cstdint>\nnamespace hw {\n"
pins += f'constexpr const char* WIFI_SSID = "{wiring["wifiSsid"]}";\n'
pins += f'constexpr uint8_t PUMP_SLOTS = {len(wiring["pumps"])};\n'
pins += f'constexpr uint32_t PWM_HZ = {wiring["pwmHz"]};\n'
pins += f'constexpr uint32_t PUMP_RETURN_MS = {wiring["driverControl"]["returnDurationMs"]}, DIRECTION_PAUSE_MS = {wiring["driverControl"]["directionPauseMs"]};\n'
for label, key in [("PUMP_IN1", "in1"), ("PUMP_IN2", "in2")]:
    pins += f'constexpr uint8_t {label}[PUMP_SLOTS] = {{{", ".join(str(p[key]) for p in wiring["pumps"])}}};\n'
pins += f'constexpr uint8_t SCALE_DATA = {wiring["scale"]["data"]}, SCALE_CLOCK = {wiring["scale"]["clock"]}, EMERGENCY_PIN = {wiring["emergencyStop"]["pin"]};\n}}\n'
output("firmware/include/HardwarePins.hpp", pins)
output("web/hardware.js", '// Généré depuis hardware/wiring.json par tools/prepare_firmware.py.\nexport const pumpSlots = ' + json.dumps(wiring["pumps"], ensure_ascii=False, separators=(",", ":")) + ';\n' + f'export const pumpReturnDurationMs = {wiring["driverControl"]["returnDurationMs"]};\nexport const pumpDirectionPauseMs = {wiring["driverControl"]["directionPauseMs"]};\n')
result = subprocess.run(["node", "--input-type=module", "-e", 'import {BarConfiguration} from "./web/configuration.js"; import {illustrations} from "./web/illustrations.js"; import {recipes,liquids,LIBRARY_REVISION,PYTHON_COLADA_ID} from "./web/recipes.js"; const recipe=recipes.find(item=>item.id===PYTHON_COLADA_ID); console.log(JSON.stringify({configuration:new BarConfiguration().snapshot(),illustrations,library:{revision:LIBRARY_REVISION,recipe,ingredients:Object.fromEntries(recipe.ingredients.map(dose=>[dose.liquid,liquids[dose.liquid]]))}}));'], cwd=ROOT, check=True, capture_output=True, text=True)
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
text(42, 78, "ATX 12 V / 5 V · ESP32-DevKitC V4 · 4 à 6 × DRV8871 (emplacements 5 et 6 optionnels) · HX711 + cellule de charge")
box(40, 120, 350, 330, "Alimentation PC / ATX")
for y, value in [(185, "+12 V — jaune → fusibles moteurs"), (225, "+5 V — rouge → F-ESP (1 A)"), (265, "COM — noir → masse commune"), (305, "PS_ON — vert, broche 16 / 24"), (410, "S1 fermé : alimentation allumée")]: text(60, y, value)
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
for index, pump in enumerate(wiring["pumps"]):
    y = 120 + index*132
    box(1100, y, 400, 112, f'DRV8871 / pompe {pump["number"]}{" (option)" if not pump["defaultEnabled"] else ""}')
    text(1120, y+63, f'IN1 ← GPIO{pump["in1"]} · dosage')
    text(1120, y+92, f'IN2 ← GPIO{pump["in2"]} · retour')
    text(1380, y+61, "VM = +12 V", "small"); text(1380, y+89, "GND = COM", "small")
    ey = 285 + index*58
    text(610, ey, f'P{pump["number"]} : GPIO{pump["in1"]} / GPIO{pump["in2"]}')
    wire(f'920,{ey-6} {960+index*24},{ey-6} {960+index*24},{y+58} 1100,{y+58}', ["#2478aa", "#627fba", "#658868", "#ae8858", "#9b77a3", "#b67868"][index % 6])
    svg.append(f'<circle cx="1570" cy="{y+55}" r="32" fill="#e6edf2" stroke="#6e8c9b" stroke-width="2"/>')
    text(1548, y+61, f'M{pump["number"]}', "head")
    wire(f'1500,{y+41} 1539,{y+41}'); wire(f'1500,{y+69} 1539,{y+69}')
text(1110, 940, f'OUT1 / OUT2 → moteur réversible · retour {wiring["driverControl"]["returnDurationMs"] // 1000} s')
text(1110, 967, "Dosage : PWM IN1 / IN2=0 · Retour : IN1=0 / PWM IN2", "small")
text(1110, 993, "VM/GND : 100 nF + ≥100 µF · IN1/IN2 : rappels 10 kΩ", "small")
text(1110, 1019, f'Pause {wiring["driverControl"]["directionPauseMs"]} ms entre les sens · ILIM selon le moteur', "small")
text(610, 680, f'HX711 : DT GPIO{wiring["scale"]["data"]}, SCK GPIO{wiring["scale"]["clock"]}')
text(610, 720, f'Arrêt : GPIO{wiring["emergencyStop"]["pin"]} (NC)')
box(40, 490, 470, 240, "Distribution des alimentations")
text(60, 549, "+12 V → contact NC d’arrêt → F1…F6 → VM")
text(60, 585, "+5 V → fusible F-ESP 1 A → broche 5V ESP32")
text(60, 621, "COM → tous les GND, en étoile côté ATX")
text(60, 657, "F1…F6 : selon le courant de chaque pompe")
text(60, 698, "Ne jamais relier 12 V à l’ESP32 ou au HX711.", "small")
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
rows = "\n".join(f'| Pompe {p["number"]} | GPIO{p["in1"]} | GPIO{p["in2"]} |' for p in wiring["pumps"])
output("hardware/broches.md", f'''<!-- Généré depuis wiring.json ; ne pas modifier à la main. -->
# Affectation des broches — révision {wiring["revision"]}

| Driver | IN1 (PWM dosage, bas au retour) | IN2 (bas au dosage, PWM retour) |
| --- | --- | --- |
{rows}

Les emplacements 5 et 6 sont optionnels. Les GPIO16/17 de la pompe 6 sont
réservés à cette cible ESP32-WROOM-32 ; ne pas utiliser cette extension sur WROVER.
Supprimer une pompe dans l’interface ne renumérote aucune autre sortie.

- HX711 DOUT : GPIO{wiring["scale"]["data"]} ; SCK : GPIO{wiring["scale"]["clock"]}.
- HX711 VCC/VDD : 3,3 V ; GND : COM ; RATE bas : 10 mesures/s.
- Arrêt NC : GPIO{wiring["emergencyStop"]["pin"]}, rappel externe 10 kΩ vers 3V3, contact vers GND.
- PWM : {wiring["pwmHz"]} Hz, 8 bits, deux canaux par pompe, une seule pompe active.
- Retour bouteille optionnel : {wiring["driverControl"]["returnDurationMs"] // 1000} s après chaque dose ; pause de {wiring["driverControl"]["directionPauseMs"]} ms avant inversion.
- ATX : +12 V moteurs, +5 V vers 5V ESP32 ; masse COM commune.
- S1 : PS_ON (vert, broche 16 du connecteur ATX 24 broches) vers COM (noir).
''')
subprocess.run(["node", str(ROOT / "tools/export_illustrations.mjs"), *(["--check"] if CHECK else [])], cwd=ROOT, check=True)
if not CHECK:
    data = ROOT / "firmware/data"
    data.mkdir(exist_ok=True)
    for path in (ROOT / "web").iterdir():
        if path.is_file(): shutil.copy2(path, data / path.name)
print(f'Broches et schéma cohérents ; catalogue initial : {len(config_json.encode())} octets.')
