"""Assemble les sources en une maquette HTML autonome, sans dépendance.

L'export n'est pas le firmware ESP32 : il embarque le simulateur navigateur.
"""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
web = root / "web"
scripts = ["const modules = {};"]
for name in ("hardware.js", "illustrations.js", "recipes.js", "catalog.js", "configuration.js", "scale.js", "simulator.js", "api.js", "admin.js", "app.js"):
    source = (web / name).read_text(encoding="utf-8")
    exports = re.findall(r"^export (?:const|class|(?:async )?function) (\w+)", source, flags=re.MULTILINE)
    def inline_import(match):
        names = re.sub(r"\s+as\s+", ": ", match.group(1))
        return f'const {{{names}}} = modules["{match.group(2)}"];\n'
    source = re.sub(r'^import \{(.+?)\} from "\./([\w-]+)\.js";\n', inline_import, source, flags=re.MULTILINE)
    source = re.sub(r"^export ", "", source, flags=re.MULTILINE)
    scripts.append(f'modules["{Path(name).stem}"] = (() => {{\n{source}\nreturn {{{", ".join(exports)}}};\n}})();')

html = (web / "index.html").read_text(encoding="utf-8")
html, mode_count = re.subn(r"<html\b([^>]*)>", r'<html\1 data-dispenser-mode="demo">', html, count=1)
if mode_count != 1:
    raise SystemExit("Impossible d’identifier la racine HTML de la démonstration.")
html, css_count = re.subn(
    r'<link\s+rel="stylesheet"\s+href="styles.css"\s*/?>',
    lambda _: "<style>\n" + (web / "styles.css").read_text(encoding="utf-8") + "\n</style>",
    html,
)
html, js_count = re.subn(
    r'<script\s+type="module"\s+src="app.js"></script>',
    lambda _: "<script>\n(() => {\n" + "\n".join(scripts) + "\n})();\n</script>",
    html,
)
if css_count != 1 or js_count != 1:
    raise ValueError("Export incomplet : vérifier les balises CSS et JavaScript.")
output = root / "dist" / "cocktail-demo.html"
output.parent.mkdir(exist_ok=True)
output.write_text(html, encoding="utf-8")
print(f"Export autonome : {output} ({output.stat().st_size:,} octets)")
