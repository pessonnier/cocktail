#!/usr/bin/env python3
"""Installe PlatformIO et les paquets des deux cibles, sans téléversement."""

import argparse
from pathlib import Path
import platform
import subprocess
import venv

from firmware_env import firmware_environment, virtualenv_python

ROOT = Path(__file__).resolve().parents[1]


def main(argv=None, *, root=ROOT):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--core-only", action="store_true",
        help="Installer PlatformIO sans télécharger les paquets ESP32.",
    )
    parser.add_argument(
        "--upstream", action="store_true",
        help="Installer les archives officielles depuis GitHub et PyPI (Linux x86_64).",
    )
    args = parser.parse_args(argv)
    if args.upstream and not args.core_only:
        if platform.system() != "Linux" or platform.machine() != "x86_64":
            parser.error("--upstream est réservé à Linux x86_64 ; utilisez l’installation standard.")

    environment = firmware_environment(root)
    python = virtualenv_python(root)
    if not python.is_file():
        # create() complète aussi un environnement partiellement créé, sans le supprimer.
        venv.EnvBuilder(with_pip=True).create(root / ".venv")
    if not python.is_file():
        raise SystemExit(f"Python de l’environnement virtuel introuvable : {python}")

    print(f"Python de compilation : {python}", flush=True)
    subprocess.run(
        [str(python), "-m", "pip", "install", "--cache-dir",
         str(root / ".platformio/pip-cache"), "-r",
         str(root / "tools/requirements-firmware.txt")],
        env=environment, check=True,
    )
    if args.upstream and not args.core_only:
        subprocess.run(
            [str(python), str(root / "tools/setup_firmware_upstream.py")],
            env=environment, check=True,
        )
    if not args.core_only:
        subprocess.run(
            [str(python), "-m", "platformio", "pkg", "install", "--project-dir",
             str(root / "firmware"), "--environment", "esp32dev", "--environment", "esp32s3"],
            env=environment, check=True,
        )
    print("PlatformIO installé." if args.core_only
          else "Outils et dépendances ESP32 / ESP32-S3 installés.")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        raise SystemExit(
            f"Installation interrompue (code {error.returncode}). "
            "Consultez l’erreur ci-dessus puis relancez la commande."
        ) from error
