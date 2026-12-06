#!/usr/bin/env python3
"""Lance PlatformIO avec le Python et le cache du projet, sous Windows ou Linux."""

from pathlib import Path
import subprocess
import sys

from firmware_env import firmware_environment, virtualenv_python

ROOT = Path(__file__).resolve().parents[1]


def main(argv=None, *, root=ROOT):
    python = virtualenv_python(root)
    if not python.is_file():
        raise SystemExit("Initialisez les outils avec : python3 tools/setup_firmware.py")
    result = subprocess.run(
        [str(python), "-m", "platformio", *(sys.argv[1:] if argv is None else argv)],
        env=firmware_environment(root), check=False,
    )
    return result.returncode


if __name__ == "__main__":
    raise SystemExit(main())
