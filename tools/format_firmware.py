"""Formate ou vérifie le C++ manuscrit ; exclut les sorties des générateurs."""

from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
GENERATED = {
    "HardwarePins.hpp", "DefaultConfig.hpp", "CatalogAdditions.hpp", "IllustrationCatalog.hpp"
}
SOURCES = (
    ("firmware/include", "*.hpp"),
    ("firmware/src", "*.cpp"),
    ("tests", "*.cpp"),
    ("tests/support", "*.h"),
)


def main():
    executable = "Scripts/clang-format.exe" if sys.platform == "win32" else "bin/clang-format"
    local = ROOT / ".venv" / executable
    formatter = str(local) if local.is_file() else shutil.which("clang-format")
    if not formatter:
        raise SystemExit(
            "Installer le formateur : python -m pip install -r tools/requirements-quality.txt"
        )
    files = sorted(
        path for folder, pattern in SOURCES
        for path in (ROOT / folder).glob(pattern) if path.name not in GENERATED
    )
    options = ["--dry-run", "--Werror"] if "--check" in sys.argv else ["-i"]
    subprocess.run([formatter, *options, *map(str, files)], cwd=ROOT, check=True)


if __name__ == "__main__":
    main()
