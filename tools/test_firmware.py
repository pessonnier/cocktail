"""Tests natifs du contrôle moteur et du format de sauvegarde (sans carte)."""
from pathlib import Path
import subprocess
import os
import tempfile
root = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory(prefix="cocktail-control-") as temporary:
    binary = Path(temporary) / "test-control"
    subprocess.run(["g++", "-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", str(root / "firmware/include"), str(root / "tests/firmware-control.cpp"), "-o", str(binary)], check=True)
    subprocess.run([str(binary)], check=True)

# Facultatif : utiliser les sources ArduinoJson réelles, installées par PlatformIO ou fournies.
arduinojson = Path(os.environ.get("ARDUINOJSON_DIR", str(root / "firmware/.pio/libdeps/esp32dev/ArduinoJson")))
if (arduinojson / "src/ArduinoJson.h").exists():
    for name in ["config", "storage"]:
        with tempfile.TemporaryDirectory(prefix="cocktail-config-") as temporary:
            binary = Path(temporary) / f"test-{name}"
            subprocess.run(["g++", "-std=c++17", "-Wall", "-Wextra", "-Werror", "-DPROGMEM=", "-I", str(root / "tests/support"), "-I", str(root / "firmware/include"), "-I", str(arduinojson / "src"), str(root / f"tests/firmware-{name}.cpp"), "-o", str(binary)], check=True)
            subprocess.run([str(binary)], check=True)

else:
    print("Validation C++ JSON non exécutée : installer ArduinoJson 7.4.2 ou définir ARDUINOJSON_DIR.")
