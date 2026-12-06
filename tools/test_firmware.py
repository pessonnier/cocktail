"""Compile et exécute les contrôleurs de production, puis le JSON et la NVS simulée."""

from pathlib import Path
import os
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
CPP_FLAGS = ["-std=c++17", "-Wall", "-Wextra", "-Werror"]


def run_native_test(name, extra_includes=(), definitions=()):
    with tempfile.TemporaryDirectory(prefix="cocktail-native-") as temporary:
        suffix = ".exe" if sys.platform == "win32" else ""
        binary = Path(temporary) / f"test-{name}{suffix}"
        includes = [ROOT / "firmware/include", *extra_includes]
        command = ["g++", *CPP_FLAGS, *definitions]
        for include in includes:
            command.extend(["-I", str(include)])
        command.extend([str(ROOT / f"tests/firmware-{name}.cpp"), "-o", str(binary)])
        subprocess.run(command, cwd=ROOT, check=True)
        subprocess.run([str(binary)], cwd=ROOT, check=True)


def main():
    for name in ("control", "station"):
        run_native_test(name)

    arduinojson = Path(os.environ.get(
        "ARDUINOJSON_DIR", str(ROOT / "firmware/.pio/libdeps/esp32dev/ArduinoJson")
    ))
    if not (arduinojson / "src/ArduinoJson.h").exists():
        print("Validation JSON C++ non exécutée : installer ArduinoJson 7.4.2 "
              "ou définir ARDUINOJSON_DIR.")
        return
    for name in ("config", "storage"):
        run_native_test(
            name,
            extra_includes=(ROOT / "tests/support", arduinojson / "src"),
            definitions=("-DPROGMEM=",),
        )


if __name__ == "__main__":
    main()
