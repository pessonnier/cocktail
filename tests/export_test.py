"""Le formatage du JavaScript ne doit pas casser l'export autonome sous Windows."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("demo_export", Path(__file__).parents[1] / "tools/export.py")
export = importlib.util.module_from_spec(spec)
spec.loader.exec_module(export)


class ExportTest(unittest.TestCase):
    def test_multiline_named_import_and_alias(self):
        source = 'import {\n  a,\n  b as alias,\n} from "./dependency.js";\nexport const message = "Étalonnage prêt";\n'
        result = export.bundle_module("sample", source, {"dependency"})
        self.assertIn('modules["dependency"]', result)
        self.assertIn("b: alias", result)
        self.assertIn('return {message}', result)
        self.assertIn("Étalonnage prêt", result)
        self.assertNotIn("import ", result)

    def test_missing_dependency_fails_explicitly(self):
        with self.assertRaisesRegex(ValueError, "dépendance"):
            export.bundle_module("sample", 'import { a } from "./missing.js";', set())

    def test_unsupported_import_fails_instead_of_silent_empty_demo(self):
        with self.assertRaisesRegex(ValueError, "non pris en charge"):
            export.bundle_module("sample", 'import dependency from "./dependency.js";', set())
