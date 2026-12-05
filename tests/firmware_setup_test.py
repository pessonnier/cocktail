"""Régression du lanceur Windows, sans téléchargement ni installation sur carte."""

import contextlib
import io
from pathlib import Path, PurePosixPath, PureWindowsPath
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

TOOLS = Path(__file__).resolve().parents[1] / "tools"
sys.path.insert(0, str(TOOLS))
import firmware_env
import pio
import setup_firmware


class FirmwareSetupTest(unittest.TestCase):
    def test_windows_and_posix_interpreters(self):
        windows = PureWindowsPath("D:/minidev/cocktail")
        self.assertEqual(
            firmware_env.virtualenv_python(windows, "win32"),
            windows / ".venv/Scripts/python.exe",
        )
        linux = PurePosixPath("/workspace/cocktail")
        self.assertEqual(
            firmware_env.virtualenv_python(linux, "linux"), linux / ".venv/bin/python"
        )

    def test_environment_preserves_explicit_cache(self):
        root = Path("project")
        source = {"PLATFORMIO_CORE_DIR": "custom cache", "PATH": "keep"}
        environment = firmware_env.firmware_environment(root, source)
        self.assertEqual(environment["PLATFORMIO_CORE_DIR"], "custom cache")
        self.assertEqual(environment["PATH"], "keep")
        self.assertNotIn("PLATFORMIO_SETTING_ENABLE_TELEMETRY", source)
        self.assertEqual(environment["PLATFORMIO_SETTING_ENABLE_TELEMETRY"], "no")

    def test_reuses_windows_environment_already_created(self):
        with tempfile.TemporaryDirectory(prefix="cocktail setup ") as temporary:
            root = Path(temporary)
            python = root / ".venv/Scripts/python.exe"
            python.parent.mkdir(parents=True)
            python.touch()
            with patch.object(setup_firmware, "virtualenv_python", return_value=python), \
                    patch.object(setup_firmware.venv, "EnvBuilder") as builder, \
                    patch.object(setup_firmware.subprocess, "run") as run, \
                    contextlib.redirect_stdout(io.StringIO()):
                setup_firmware.main([], root=root)
            builder.assert_not_called()
            self.assertEqual(run.call_count, 2)
            for call in run.call_args_list:
                self.assertEqual(call.args[0][0], str(python))
                self.assertTrue(call.kwargs["check"])
            self.assertIn("esp32dev", run.call_args_list[1].args[0])
            self.assertIn("esp32s3", run.call_args_list[1].args[0])

    def test_creates_then_checks_correct_interpreter(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            python = root / ".venv/Scripts/python.exe"
            def create(_):
                python.parent.mkdir(parents=True)
                python.touch()
            with patch.object(setup_firmware, "virtualenv_python", return_value=python), \
                    patch.object(setup_firmware.venv, "EnvBuilder") as builder, \
                    patch.object(setup_firmware.subprocess, "run") as run, \
                    contextlib.redirect_stdout(io.StringIO()):
                builder.return_value.create.side_effect = create
                setup_firmware.main(["--core-only"], root=root)
            builder.return_value.create.assert_called_once_with(root / ".venv")
            self.assertEqual(run.call_count, 1)

    def test_missing_interpreter_after_creation_is_explicit(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            with patch.object(setup_firmware.venv, "EnvBuilder"), \
                    patch.object(setup_firmware.subprocess, "run") as run:
                with self.assertRaisesRegex(SystemExit, "introuvable"):
                    setup_firmware.main([], root=root)
            run.assert_not_called()

    def test_portable_launcher_preserves_arguments_and_exit_code(self):
        with tempfile.TemporaryDirectory(prefix="cocktail setup ") as temporary:
            root = Path(temporary)
            python = root / ".venv/Scripts/python.exe"
            python.parent.mkdir(parents=True)
            python.touch()
            arguments = ["run", "--project-dir", "firmware", "--environment", "esp32dev"]
            with patch.object(pio, "virtualenv_python", return_value=python), \
                    patch.object(pio.subprocess, "run", return_value=subprocess.CompletedProcess([], 7)) as run:
                self.assertEqual(pio.main(arguments, root=root), 7)
            self.assertEqual(run.call_args.args[0], [str(python), "-m", "platformio", *arguments])

    def test_upstream_rejected_before_installation_on_windows(self):
        with patch.object(setup_firmware.platform, "system", return_value="Windows"), \
                patch.object(setup_firmware.subprocess, "run") as run, \
                contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                setup_firmware.main(["--upstream"])
        run.assert_not_called()


if __name__ == "__main__":
    unittest.main()
