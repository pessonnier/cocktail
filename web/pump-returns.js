import { pumpReturnDurationMs, pumpDirectionPauseMs } from "./hardware.js";

/** Retours indépendants du verre et du service, pour la démonstration uniquement. */
export class PumpReturns {
  constructor() {
    this.jobs = new Map();
    this.forwardAfter = new Map();
  }

  begin(pump, now) {
    this.jobs.set(pump, now);
  }

  prepareForward(pump, now) {
    if (!this.jobs.has(pump)) {
      return;
    }
    this.jobs.delete(pump);
    this.forwardAfter.set(pump, now + pumpDirectionPauseMs);
  }

  advance(now) {
    for (const [pump, start] of this.jobs) {
      if (now - start < pumpReturnDurationMs + pumpDirectionPauseMs) {
        continue;
      }
      this.jobs.delete(pump);
      // Le dernier cycle pouvait encore commander le sens inverse.
      this.forwardAfter.set(pump, now + pumpDirectionPauseMs);
    }
    for (const [pump, deadline] of this.forwardAfter) {
      if (now >= deadline) {
        this.forwardAfter.delete(pump);
      }
    }
  }

  forwardReady(pump, now) {
    return !this.jobs.has(pump) && now >= (this.forwardAfter.get(pump) || 0);
  }

  isReversing(pump, now) {
    const start = this.jobs.get(pump);
    if (start === undefined) {
      return false;
    }
    const elapsed = now - start;
    return elapsed >= pumpDirectionPauseMs && elapsed < pumpDirectionPauseMs + pumpReturnDurationMs;
  }

  snapshot(now) {
    return [...this.jobs]
      .map(([pump, start]) => ({
        pump,
        remainingMs: Math.max(
          0,
          pumpReturnDurationMs - Math.max(0, now - start - pumpDirectionPauseMs),
        ),
      }))
      .filter((job) => job.remainingMs > 0);
  }

  cancel() {
    this.jobs.clear();
    this.forwardAfter.clear();
  }
}
