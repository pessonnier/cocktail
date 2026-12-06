"""Prépare les mêmes sources web et broches avant chaque compilation."""
Import("env")
from pathlib import Path
import subprocess
import sys
root = Path(env.subst("$PROJECT_DIR")).parent
subprocess.run([sys.executable, str(root / "tools" / "prepare_firmware.py")], check=True, cwd=root)
