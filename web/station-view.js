import { canPlaceGlass } from "./station-state.js";

const LABELS = {
  waiting: "En attente",
  stabilizing: "Stabilisation",
  filling: "Dosage en cours",
  settling: "Vérification",
  returning: "Retour bouteille",
  ready: "Boisson prête",
  "motor-test": "Essai moteur",
  fault: "Station arrêtée",
  calibrating: "Étalonnage",
};
const TITLES = {
  waiting: "Un verre, puis la magie.",
  stabilizing: "Le verre se stabilise…",
  filling: "Ça se compile…",
  settling: "La dernière vérification.",
  returning: "Retour vers la bouteille…",
  ready: "Compilé. À savourer !",
  "motor-test": "Essai moteur en cours",
  fault: "Préparation arrêtée.",
  calibrating: "Balance en étalonnage",
};

function description(machine, phase) {
  if (machine.remote && !machine.connected) {
    return "Connexion interrompue. Reconnexion en cours…";
  }
  if (phase === "fault") {
    return machine.fault || "Préparation arrêtée. Vérifiez la station.";
  }
  if (phase === "calibrating") {
    return "Terminez l’étalonnage pour reprendre le service.";
  }
  if (phase === "motor-test") {
    return "Les commandes reprennent à la fin de l’essai.";
  }
  if (machine.returningAfterCancellation) {
    return "Les pompes ramènent le liquide vers les bouteilles avant le prochain service.";
  }
  if (machine.remote && machine.calibrationRequired) {
    return "Étalonnez la balance avant la première préparation.";
  }
  if (!machine.current) {
    return "Choisissez une recette pour lancer la première commande.";
  }
  if (phase === "waiting") {
    return `${machine.current.name}, posez un verre vide sur le plateau.`;
  }
  if (phase === "ready") {
    if (machine.current.manual) {
      return "Versement terminé. Ajoutez un autre ingrédient en mode manuel ou retirez le verre.";
    }
    return `${machine.current.name}, retirez votre ${machine.recipe.name}.`;
  }
  return `${machine.recipe.name} pour ${machine.current.name}. Gardez le verre sur le plateau.`;
}

function pumpStatus(machine, configuration, phase) {
  if (machine.remote && !machine.connected) {
    return "État des pompes indisponible";
  }
  if (phase === "fault") {
    return "Toutes les pompes sont arrêtées";
  }
  if (phase === "calibrating") {
    return "Service suspendu · étalonnage";
  }
  if (phase === "motor-test" && machine.motorTest) {
    const { pump, direction, pwm } = machine.motorTest;
    return `Pompe ${pump} · sens ${direction === "forward" ? "avant" : "inverse"} · PWM ${pwm}/255`;
  }
  const ingredient = machine.recipe?.ingredients[machine.ingredientIndex];
  const liquid = configuration.liquids[ingredient?.liquid];
  let status = "Pompes arrêtées";
  // Compatibilité d'affichage avec un ancien firmware à retour séquentiel.
  if (phase === "returning" && ingredient && !machine.returningAfterCancellation) {
    status = `Pompe ${liquid?.pump} · retour bouteille · ${Math.ceil((machine.returnRemainingMs || 0) / 1000)} s`;
  } else if (phase === "filling" && ingredient) {
    status = `Pompe ${liquid?.pump} · ${machine.priming ? "amorçage du tuyau" : liquid?.name}`;
  } else if (phase === "ready") {
    status = "Boisson prête · vous pouvez retirer le verre";
  } else if (machine.recipe && configuration.unavailable(machine.recipe).length) {
    status = "Vérifiez les affectations des ingrédients";
  } else if (machine.returns?.length) {
    status = "Aucun versement en cours";
  }
  if (machine.returns?.length) {
    const jobs = machine.returns.map(
      (job) => `P${job.pump} (${Math.ceil(job.remainingMs / 1000)} s)`,
    );
    status += ` · Retours bouteille : ${jobs.join(", ")}`;
  }
  return status;
}

function measurementSource(machine) {
  if (!machine.remote) {
    return "Balance simulée · mesure en direct";
  }
  if (machine.calibrationRequired) {
    return "Balance à étalonner";
  }
  return machine.sensorReady ? "HX711 · mesure en direct" : "En attente de la balance";
}

/** Présentation sans effet de bord : un arrêt reste prioritaire sur l'étalonnage. */
export function stationPresentation(machine, configuration) {
  const phase =
    machine.phase === "fault" ? "fault" : machine.calibrating ? "calibrating" : machine.phase;
  const offline = machine.remote && !machine.connected;
  let summary = LABELS[phase];
  if (offline) {
    summary = "Connexion perdue";
  } else if (phase === "returning") {
    summary = `Retour bouteille · ${Math.ceil((machine.returnRemainingMs || 0) / 1000)} s`;
  }
  return {
    phase,
    title: !machine.current && phase === "waiting" ? "À qui le prochain verre ?" : TITLES[phase],
    description: description(machine, phase),
    label: offline ? "Déconnectée" : LABELS[phase],
    summary,
    pumpStatus: pumpStatus(machine, configuration, phase),
    measurementSource: measurementSource(machine),
    placeDisabled: !canPlaceGlass(machine, configuration),
    removeLabel: ["filling", "settling", "returning", "stabilizing"].includes(phase)
      ? "Retirer / interrompre"
      : "Retirer le verre",
    heroLabel: phase === "calibrating" ? "Service suspendu" : LABELS[phase],
    deviceLabel: offline ? "Reconnexion…" : "ESP32 connecté",
  };
}
