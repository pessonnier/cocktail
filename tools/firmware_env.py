"""Chemins et environnement partagés par l'installation et le lanceur PlatformIO."""

import os
import sys


def virtualenv_python(root, platform_name=None):
    """Ne pas chercher bin/python sous Windows : venv y utilise Scripts/python.exe."""
    platform_name = sys.platform if platform_name is None else platform_name
    executable = "Scripts/python.exe" if platform_name == "win32" else "bin/python"
    return root / ".venv" / executable


def firmware_environment(root, source=None):
    environment = dict(os.environ if source is None else source)
    environment.setdefault("PLATFORMIO_CORE_DIR", str(root / ".platformio"))
    environment.setdefault("PLATFORMIO_SETTING_ENABLE_TELEMETRY", "no")
    return environment
