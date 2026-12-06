#!/usr/bin/env python3
"""Installe les mêmes versions depuis les distributions officielles GitHub/PyPI.

Les archives Espressif et mklittlefs sont vérifiées avec les SHA-256 publiés dans
package_esp32_index.json (Arduino-ESP32 2.0.17). Les manifestes package.json locaux
adaptent leur présentation au gestionnaire PlatformIO, sans modifier les binaires.
"""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
if platform.system() != "Linux" or platform.machine() != "x86_64":
    sys.exit("L’installation upstream est prévue pour Linux x86_64 ; utilisez l’installation PlatformIO standard sur cette machine.")
os.environ.setdefault("PLATFORMIO_CORE_DIR", str(ROOT / ".platformio"))
os.environ.setdefault("PLATFORMIO_SETTING_ENABLE_TELEMETRY", "no")
SOURCES = ROOT / ".platformio/sources"
DOWNLOADS = ROOT / ".platformio/downloads"
SOURCES.mkdir(parents=True, exist_ok=True)
DOWNLOADS.mkdir(parents=True, exist_ok=True)
subprocess.run([sys.executable, "-m", "pip", "install", "--cache-dir", str(ROOT / ".platformio/pip-cache"), "-r", str(ROOT / "tools/requirements-firmware-upstream.txt")], check=True)

# Nom PlatformIO, propriétaire, version du paquet local, URL officielle, SHA-256.
ARCHIVES = [
    ("framework-arduinoespressif32", "platformio", "3.20017.0", "https://github.com/espressif/arduino-esp32/releases/download/2.0.17/esp32-2.0.17.zip", "1f8658d4b18a8001ce782142ad08164af2991d70b83a147c3437a6ee30a9b225"),
    ("toolchain-xtensa-esp32", "espressif", "8.4.0+2021r2-patch5", "https://github.com/espressif/crosstool-NG/releases/download/esp-2021r2-patch5/xtensa-esp32-elf-gcc8_4_0-esp-2021r2-patch5-linux-amd64.tar.gz", "8ef14e0409c2011b41e504a30f70d3e35287313a795d1f2462ad2cd0e2052d37"),
    ("toolchain-xtensa-esp32s3", "espressif", "8.4.0+2021r2-patch5", "https://github.com/espressif/crosstool-NG/releases/download/esp-2021r2-patch5/xtensa-esp32s3-elf-gcc8_4_0-esp-2021r2-patch5-linux-amd64.tar.gz", "8aa17a6adf01efa5b1628c8ac578063a44d26ae9581d39486b92223a41ef262f"),
    ("toolchain-riscv32-esp", "espressif", "8.4.0+2021r2-patch5", "https://github.com/espressif/crosstool-NG/releases/download/esp-2021r2-patch5/riscv32-esp-elf-gcc8_4_0-esp-2021r2-patch5-linux-amd64.tar.gz", "f7d73e5f9e2df3ea6ca8e2c95d6ca6d23d6b38fd101ea5d3012f3cb3cd59f39f"),
    ("tool-mklittlefs", "platformio", "1.203.0", "https://github.com/earlephilhower/esp-quick-toolchain/releases/download/3.0.0-gnu12/x86_64-linux-gnu.mklittlefs-c41e51a.200706.tar.gz", "66e84dda0aad747517da3785125e05738a540948aab2b7eaa02855167a1eea53"),
]

def sha256(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def archive_package(item):
    name, owner, version, url, expected = item
    archive = DOWNLOADS / url.rsplit("/", 1)[1]
    if not archive.exists() or sha256(archive) != expected:
        partial = archive.with_suffix(archive.suffix + ".part")
        subprocess.run(["curl", "--fail", "--location", "--silent", "--show-error", "--retry", "2", "--max-time", "600", "--output", str(partial), url], check=True)
        if sha256(partial) != expected:
            sys.exit(f"Empreinte SHA-256 incorrecte : {name}")
        partial.replace(archive)
    destination = SOURCES / name
    marker = destination / ".upstream-sha256"
    if not marker.exists() or marker.read_text(encoding="utf-8") != expected:
        with tempfile.TemporaryDirectory(dir=SOURCES) as temporary:
            unpacked = Path(temporary)
            if zipfile.is_zipfile(archive):
                with zipfile.ZipFile(archive) as bundle:
                    for entry in bundle.infolist():
                        if not (unpacked / entry.filename).resolve().is_relative_to(unpacked.resolve()):
                            raise ValueError("Chemin d’archive invalide")
                    bundle.extractall(unpacked)
            else:
                with tarfile.open(archive) as bundle:
                    bundle.extractall(unpacked, filter="data")
            entries = list(unpacked.iterdir())
            source = entries[0] if len(entries) == 1 and entries[0].is_dir() else unpacked
            if destination.exists():
                shutil.rmtree(destination)
            shutil.copytree(source, destination, symlinks=True)
        marker.write_text(expected, encoding="utf-8")
    (destination / "package.json").write_text(json.dumps({"name": name, "version": version, "system": "linux_x86_64", "description": "Distribution officielle adaptée en paquet local pour PlatformIO", "upstream_url": url, "sha256": expected}, indent=2) + "\n", encoding="utf-8")
    print(f"Archive officielle vérifiée : {name}", flush=True)
    return name, owner, destination

with concurrent.futures.ThreadPoolExecutor(max_workers=3) as executor:
    packages = list(executor.map(archive_package, ARCHIVES))

def repository(name, url, tag, commit):
    destination = SOURCES / name
    if not destination.exists():
        subprocess.run(["git", "clone", "--quiet", "--depth", "1", "--branch", tag, url, str(destination)], check=True)
    actual = subprocess.check_output(["git", "-C", str(destination), "rev-parse", "HEAD"], text=True, encoding="utf-8").strip()
    if actual != commit:
        sys.exit(f"Révision inattendue de {name} : {actual}")
    return destination

platform_source = repository("espressif32", "https://github.com/platformio/platform-espressif32.git", "v6.12.0", "3e09ed0c4922e21580615706cb8aa7db89ea72ad")
library_source = repository("ArduinoJson", "https://github.com/bblanchon/ArduinoJson.git", "v7.4.2", "733bc4ee82630c88c0a619a883cd3a206efae977")

# Adaptateurs des outils Python installés par PyPI dans le même environnement.
for name, version, script_name, script in [
    ("tool-scons", "4.40801.0", "scons.py", "from SCons.Script import main\nmain()\n"),
    ("tool-esptoolpy", "2.40900.0", "esptool.py", "import sys\nsys.path.pop(0)\nimport esptool\nesptool._main()\n"),
]:
    destination = SOURCES / name
    destination.mkdir(exist_ok=True)
    (destination / "package.json").write_text(json.dumps({"name": name, "version": version, "description": "Adaptateur local de la distribution PyPI épinglée"}) + "\n", encoding="utf-8")
    (destination / script_name).write_text(script, encoding="utf-8")
    packages.append((name, "platformio", destination))

from platformio.package.manager.library import LibraryPackageManager
from platformio.package.manager.platform import PlatformPackageManager
from platformio.package.manager.tool import ToolPackageManager
from platformio.package.meta import PackageSpec

PlatformPackageManager().install(PackageSpec(owner="platformio", name="espressif32", uri=platform_source.as_uri()), skip_dependencies=True)
for name, owner, source in packages:
    ToolPackageManager().install(PackageSpec(owner=owner, name=name, uri=source.as_uri()), skip_dependencies=True)
for target in ["esp32dev", "esp32s3"]:
    LibraryPackageManager(str(ROOT / "firmware/.pio/libdeps" / target)).install(PackageSpec(owner="bblanchon", name="ArduinoJson", uri=library_source.as_uri()), skip_dependencies=True)
print("Paquets officiels et adaptateurs locaux installés pour ESP32 et ESP32-S3.")
