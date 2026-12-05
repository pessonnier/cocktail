#!/usr/bin/env python3
"""Installe PlatformIO et les paquets des deux cibles, sans téléversement."""
import argparse
import os
from pathlib import Path
import subprocess
import venv

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--core-only", action="store_true", help="Installer PlatformIO sans télécharger les paquets ESP32.")
parser.add_argument("--upstream", action="store_true", help="Installer les archives officielles depuis GitHub et PyPI (Linux x86_64).")
args = parser.parse_args()
root = Path(__file__).resolve().parents[1]
environment = os.environ.copy()
environment.setdefault("PLATFORMIO_CORE_DIR", str(root / ".platformio"))
environment.setdefault("PLATFORMIO_SETTING_ENABLE_TELEMETRY", "no")
cache = root / ".platformio" / "pip-cache"
python = root / ".venv" / "bin" / "python"
if not python.exists():
    venv.EnvBuilder(with_pip=True).create(root / ".venv")
subprocess.run([str(python), "-m", "pip", "install", "--cache-dir", str(cache), "-r", str(root / "tools/requirements-firmware.txt")], env=environment, check=True)
if args.upstream and not args.core_only:
    subprocess.run([str(python), str(root / "tools/setup_firmware_upstream.py")], env=environment, check=True)
if not args.core_only:
    subprocess.run([str(python), "-m", "platformio", "pkg", "install", "--project-dir", str(root / "firmware"), "--environment", "esp32dev", "--environment", "esp32s3"], env=environment, check=True)
print("PlatformIO installé." if args.core_only else "Outils et dépendances ESP32 / ESP32-S3 installés.")
