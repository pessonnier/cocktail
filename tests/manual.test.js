import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JSDOM } from "jsdom";
import { setupManualDose } from "../web/manual.js";

test("dosage manuel : bascule, reprise et correction des masses avant enregistrement", async () => {
  const dom = new JSDOM(readFileSync(new URL("../web/index.html", import.meta.url), "utf8"));
  const { document, HTMLDialogElement } = dom.window;
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  globalThis.document = document;
  try {
    const calls = [];
    const machine = {
      remote: true,
      connected: true,
      current: { id: 7 },
      phase: "filling",
      manualMasses: [],
      manualTakeoverAvailable: true,
      manualTakeover(orderId) {
        calls.push(["takeover", orderId]);
        this.current.manual = true;
        this.manualTakeoverAvailable = false;
      },
      resume(orderId) {
        calls.push(["resume", orderId]);
        this.phase = "filling";
        this.canResume = false;
      },
      saveManualRecipe(...args) {
        calls.push(["save", ...args]);
      },
    };
    const configuration = { liquids: { pomme: { name: "Jus de pomme" } } };
    const render = setupManualDose({
      machine,
      configuration,
      formatMass: String,
      onChange: () => repaint(),
      onRecipeSaved: () => {},
    });
    const repaint = () => render({ phase: machine.phase }, { pumps: [], tare: 50 });
    const $ = (selector) => document.querySelector(selector);
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    repaint();
    assert.equal($("#manual-takeover").hidden, false);
    $("#manual-takeover").click();
    await settle();
    assert.equal($("#manual-takeover").hidden, true);

    machine.phase = "fault";
    machine.canResume = true;
    repaint();
    assert.equal($("#manual-resume").hidden, false);
    $("#manual-resume").click();
    await settle();
    assert.equal($("#manual-resume").hidden, true);

    machine.phase = "ready";
    machine.manualRecipeAvailable = true;
    machine.manualRecipeOrderId = 7;
    machine.manualMasses = [{ liquid: "pomme", grams: 7.54 }];
    repaint();
    $("#manual-save").click();
    assert.equal($("input[data-liquid]").value, "7.5");
    $("input[data-liquid]").value = "8.2";
    $("#manual-recipe-name").value = "Cocktail ajusté";
    $("#manual-save-form").requestSubmit();
    await settle();
    assert.deepEqual(calls, [
      ["takeover", 7],
      ["resume", 7],
      ["save", 7, "Cocktail ajusté", [{ liquid: "pomme", grams: 8.2 }]],
    ]);
  } finally {
    delete globalThis.document;
    dom.window.close();
  }
});
