/** Adaptateur HTTP de la station ; toutes les décisions de dosage restent dans l’ESP32. */
export async function connectStation() {
  if (document.documentElement.dataset.dispenserMode === "demo" || location.protocol === "file:") {
    return null;
  }
  const response = await fetch("/api/info", {
    signal: AbortSignal.timeout(2500),
    cache: "no-store",
  });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error("La station ne répond pas. Rechargez la page.");
  }
  const info = await response.json();
  if (info.device !== "code-cocktails-esp32") {
    throw new Error("Station inconnue.");
  }
  return new StationApi(info.firmwareVersion, info.pumpWiring === true);
}
export class StationApi {
  constructor(firmwareVersion, pumpWiring = false) {
    this.firmwareVersion = firmwareVersion;
    this.pumpWiring = pumpWiring;
  }
  async request(path, body, method = body === undefined ? "GET" : "POST") {
    const response = await fetch(`/api/${path}`, {
      method,
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const value = await response.json();
    if (!response.ok) {
      throw new Error(value.error || "La station n’a pas pu enregistrer cette action.");
    }
    return value;
  }
  loadConfiguration() {
    return this.request("config");
  }
  saveConfiguration(value) {
    return this.request("config", value, "PUT");
  }
}
export class RemoteDispenser {
  constructor(api, configuration, clientId, onEvent, onStationEvent = () => {}) {
    this.api = api;
    this.configuration = configuration;
    this.clientId = clientId;
    this.onEvent = onEvent;
    this.onStationEvent = onStationEvent;
    this.remote = true;
    this.queue = [];
    this.phase = "waiting";
    this.mass = this.measuredMass = this.grossMass = 0;
    this.ingredientIndex = this.served = 0;
    this.returnRemainingMs = 0;
    this.returns = [];
    this.motorStates = null;
    this.glassTare = null;
    this.priming = false;
    this.glass = this.calibrating = this.zeroCaptured = this.calibrationComplete = false;
    this.connected = true;
    this.sequence = 0;
    this.acceptedSequence = 0;
  }
  get current() {
    return this.queue[0];
  }
  get recipe() {
    return this.current?.recipe;
  }
  async command(path, body = {}) {
    const sequence = ++this.sequence;
    const result = await this.api.request(path, body);
    // Une réponse retardée ne doit pas restaurer un ancien étalonnage.
    if (sequence >= this.acceptedSequence && result.configuration) {
      this.configuration.replace(result.configuration);
    }
    this.accept(result.state || result, sequence);
    return result;
  }
  accept(state, sequence) {
    if (sequence < this.acceptedSequence) {
      return;
    }
    this.acceptedSequence = sequence;
    const previousId = this.current?.id;
    const previousPhase = this.phase;
    const previousCancellationReturn = this.returningAfterCancellation;
    const previousInterruption = this.lastInterruption?.orderId;
    const previous = this.initialized
      ? {
          connected: this.connected,
          phase: this.phase,
          glass: this.glass,
          ingredientIndex: this.ingredientIndex,
          order: this.current,
          fault: this.fault,
          sensorReady: this.sensorReady,
          calibrating: this.calibrating,
          glassTare: this.glassTare,
          motorStates: this.motorStates,
        }
      : null;
    Object.assign(this, state);
    this.motorTest = state.motorTest || null;
    this.motorTestAvailable = state.motorTestAvailable;
    this.returningAfterCancellation = state.returningAfterCancellation === true;
    this.motorStates = Array.isArray(state.motorStates) ? state.motorStates : null;
    this.glassTare = Number.isFinite(state.glassTare) ? state.glassTare : null;
    this.returns = Array.isArray(state.returns) ? state.returns : [];
    this.returnRemainingMs = Number.isFinite(state.returnRemainingMs) ? state.returnRemainingMs : 0;
    this.queue = state.queue.map((order) => ({ ...order, mine: order.clientId === this.clientId }));
    this.connected = true;
    this.onStationEvent("station-state", this.current, { previous, state });
    if (this.initialized) {
      if (
        this.current &&
        !this.calibrating &&
        !this.returningAfterCancellation &&
        (this.current.id !== previousId || (previousCancellationReturn && this.phase === "waiting"))
      ) {
        this.onEvent("turn", this.current);
      }
      if (
        this.phase === "ready" &&
        (previousPhase !== "ready" || this.current?.id !== previousId)
      ) {
        this.onEvent("ready", this.current);
      }
      if (this.phase === "fault" && previousPhase !== "fault") {
        this.onEvent("fault", this.current);
      }
      if (state.lastInterruption && state.lastInterruption.orderId !== previousInterruption) {
        this.onEvent("abandoned");
      }
    }
    this.initialized = true;
  }
  async refresh() {
    const sequence = ++this.sequence;
    try {
      this.accept(await this.api.request("state"), sequence);
    } catch (error) {
      if (this.connected && sequence >= this.acceptedSequence) {
        this.connected = false;
        this.onStationEvent("station-offline");
      }
      throw error;
    }
  }
  async add(recipeId, name) {
    return (await this.command("orders", { recipeId, name, clientId: this.clientId })).order;
  }
  async cancel(id) {
    return (await this.command(`orders/${id}/cancel`)).cancelled;
  }
  startCalibration(referenceGrams) {
    return this.command("calibration/start", { referenceGrams });
  }
  captureZero() {
    return this.command("calibration/zero");
  }
  captureReference() {
    return this.command("calibration/reference", { calibratedAt: new Date().toISOString() });
  }
  stopCalibration() {
    return this.command("calibration/finish");
  }
  saveMassTolerance(grams) {
    return this.command("scale/tolerance", { massToleranceGrams: grams });
  }
  cancelCalibration() {
    return this.command(
      Array.isArray(this.calibrationEvents) ? "calibration/cancel" : "calibration/finish",
    );
  }
  emergencyStop() {
    return this.command("stop");
  }
  startMotorTest(pump, direction, pwm) {
    return this.command("motor-test/start", { pump, direction, pwm });
  }
  stopMotorTest() {
    return this.command("motor-test/stop");
  }
  resetFault() {
    return this.command("reset-fault");
  }
  resume(orderId) {
    return this.command("resume", orderId === undefined ? {} : { orderId });
  }
  manualTakeover(orderId) {
    return this.command("manual/takeover", { orderId });
  }
  manualDose(liquid, grams) {
    return this.command("manual/dose", { liquid, grams });
  }
  manualFinish(orderId) {
    return this.command("manual/finish", { orderId });
  }
  saveManualRecipe(orderId, name, ingredients) {
    return this.command("manual/recipe", { orderId, name, ingredients });
  }
}
