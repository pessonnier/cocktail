"""Assemble une démonstration HTML autonome, distincte du firmware ESP32."""

from base64 import b64encode
from pathlib import Path
import re
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
# Les dépendances précèdent leurs utilisateurs dans ce petit assemblage sans bundler.
MODULES = (
    "hardware", "illustrations", "recipes", "catalog", "configuration", "scale",
    "pump-returns", "station-state", "station-view", "station-circuit", "simulator", "api", "admin", "logs", "manual", "motor-wiring", "motor-test", "app",
)
NAMED_IMPORT = re.compile(
    r'^import\s+\{([^}]+)\}\s+from\s+"\./([\w-]+)\.js";\s*', re.MULTILINE
)
DECLARED_EXPORT = re.compile(
    r"^export (?:const|class|(?:async )?function) (\w+)", re.MULTILINE
)


def bundle_module(name, source, available):
    """Accepte les imports nommés sur plusieurs lignes, y compris les alias."""
    def inline_import(match):
        names, dependency = match.groups()
        if dependency not in available:
            raise ValueError(f"{name} : dépendance absente ou mal ordonnée : {dependency}")
        bindings = re.sub(r"\s+as\s+", ": ", names)
        return f'const {{{bindings}}} = modules["{dependency}"];\n'

    source = NAMED_IMPORT.sub(inline_import, source)
    if re.search(r"^import\b|^export\s+(?!const\b|class\b|(?:async )?function\b)", source, re.MULTILINE):
        raise ValueError(f"{name} : import ou export non pris en charge")
    exports = DECLARED_EXPORT.findall(source)
    source = re.sub(r"^export ", "", source, flags=re.MULTILINE)
    return (
        f'modules["{name}"] = (() => {{\n{source}\n'
        f'return {{{", ".join(exports)}}};\n}})();'
    )


def export_demo(root=ROOT):
    web = root / "web"
    scripts = ["const modules = {};"]
    available = set()
    for name in MODULES:
        source = (web / f"{name}.js").read_text(encoding="utf-8")
        scripts.append(bundle_module(name, source, available))
        available.add(name)

    html = (web / "index.html").read_text(encoding="utf-8")
    icon = quote((web / "favicon.svg").read_text(encoding="utf-8"))
    html = html.replace('"favicon.svg"', f'"data:image/svg+xml,{icon}"')
    audio = b64encode((web / "carlos.mp3").read_bytes()).decode("ascii")
    html = html.replace('src="carlos.mp3"', f'src="data:audio/mpeg;base64,{audio}"')
    html, mode_count = re.subn(
        r"<html\b([^>]*)>", r'<html\1 data-dispenser-mode="demo">', html, count=1
    )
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
    if (mode_count, css_count, js_count) != (1, 1, 1):
        raise ValueError("Export incomplet : vérifier les balises HTML, CSS et JavaScript.")
    output = root / "dist" / "cocktail-demo.html"
    output.parent.mkdir(exist_ok=True)
    output.write_text(html, encoding="utf-8", newline="\n")
    return output


if __name__ == "__main__":
    result = export_demo()
    print(f"Export autonome : {result} ({result.stat().st_size:,} octets)")
