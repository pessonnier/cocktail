import { factoryCalibration } from "./configuration.js";

/** Capteur de démonstration ; un adaptateur matériel fournira la vraie lecture brute. */
export const simulateRaw = (grams) =>
  factoryCalibration.zeroRaw + grams * factoryCalibration.countsPerGram;
export const readMass = (raw, calibration) =>
  (raw - calibration.zeroRaw) / calibration.countsPerGram;

/** L'ancien étalonnage reste actif tant que les DEUX points ne sont pas validés. */
export class TwoPointCalibration {
  constructor(referenceGrams = 200) {
    if (!Number.isFinite(referenceGrams) || referenceGrams < 10 || referenceGrams > 2000) {
      throw new Error("Choisissez une masse de référence de 10 à 2 000 g.");
    }
    this.referenceGrams = referenceGrams;
    this.zeroRaw = null;
  }

  captureZero(raw) {
    if (!Number.isFinite(raw)) {
      throw new Error("Lecture de balance invalide.");
    }
    this.zeroRaw = raw;
  }

  captureReference(raw) {
    if (this.zeroRaw === null) {
      throw new Error("Validez d’abord le plateau vide à 0 g.");
    }
    if (!Number.isFinite(raw) || Math.abs(raw - this.zeroRaw) < 10) {
      throw new Error(`Posez la masse de référence de ${this.referenceGrams} g avant de valider.`);
    }
    return {
      zeroRaw: this.zeroRaw,
      countsPerGram: (raw - this.zeroRaw) / this.referenceGrams,
      referenceGrams: this.referenceGrams,
      calibratedAt: new Date().toISOString(),
    };
  }
  capture200(raw) {
    return this.captureReference(raw);
  }
}
