import json
from pathlib import Path
import unittest
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]

class AtxConnectorTests(unittest.TestCase):
    def test_selected_contacts_match_the_mating_face_reference(self):
        power = json.loads((ROOT / "hardware/wiring.json").read_text(encoding="utf-8"))["power"]
        self.assertEqual(power["connectorView24"], "mating-face-latch-up")
        self.assertEqual(power["psOnPin24"], 16)
        self.assertEqual(power["comPin24"], 17)
        self.assertEqual(power["connectorRows24"][0][3:5], [16, 17])
        self.assertEqual(sorted(pin for row in power["connectorRows24"] for pin in row), list(range(1,25)))
        for filename in ["interrupteur-atx.svg", "branchements.svg"]:
            tree = ET.parse(ROOT / "hardware" / filename)
            contacts = {int(element.attrib["data-atx-pin"]): element.attrib["data-signal"] for element in tree.iter() if "data-atx-pin" in element.attrib}
            self.assertEqual(len(contacts), 24)
            self.assertEqual(contacts[16], "PS_ON#")
            self.assertEqual(contacts[17], "COM")
            self.assertEqual([pin for pin, signal in contacts.items() if signal != "other"], [16, 17])
            rectangles = [element for element in tree.iter() if "data-atx-pin" in element.attrib]
            top = min(float(element.attrib["y"]) for element in rectangles)
            top_row = sorted((element for element in rectangles if float(element.attrib["y"]) == top), key=lambda element: float(element.attrib["x"]))
            self.assertEqual([int(element.attrib["data-atx-pin"]) for element in top_row[3:5]], [16,17])

if __name__ == "__main__":
    unittest.main()
