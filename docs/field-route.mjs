import { rowForPass } from "./measurements.mjs";

const DEG = Math.PI / 180;

export function cameraHeading({ alpha, beta, gamma }) {
  if (![alpha, beta, gamma].every(Number.isFinite)) return null;
  const z = alpha * DEG;
  const x = beta * DEG;
  const y = gamma * DEG;
  // Horizontal projection of the rear camera axis in the W3C Z-X'-Y'' frame.
  const east = -Math.cos(z) * Math.sin(y) - Math.sin(z) * Math.sin(x) * Math.cos(y);
  const north = -Math.sin(z) * Math.sin(y) + Math.cos(z) * Math.sin(x) * Math.cos(y);
  return Math.hypot(east, north) < 0.3 ? null : (Math.atan2(east, north) / DEG + 360) % 360;
}

function distance(a, b) {
  return Math.abs((a - b + 540) % 360 - 180);
}

export function lowerSideForPass(pass) {
  return pass % 2 === 1 ? "left" : "right";
}

export function nextFieldPass(rows, side, measurements, first = 1) {
  const limit = rows === null ? first + measurements.size : Math.ceil(rows / 2);
  for (let pass = first; pass <= limit; pass += 1) {
    const row = rowForPass(rows, pass, side, lowerSideForPass(pass));
    if (row !== null && measurements.get(row)?.status !== "complete") return pass;
  }
  return null;
}

export function defaultFieldCode(rows = null, date = new Date()) {
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((value) => String(value).padStart(2, "0")).join("");
  return rows === null ? `FIELD-${day}` : `FIELD-${day}-${rows}`;
}

export class PassTurns {
  baseline = null;
  turning = false;
  stable = null;
  startedAt = 0;
  arrival = -Infinity;

  update({ heading, time, seen, finalPass = false }) {
    if (!Number.isFinite(heading)) {
      this.stable = null;
      return this.turning ? "turn" : "count";
    }
    if (this.baseline === null) {
      if (seen) this.baseline = heading;
      return "count";
    }
    const angle = distance(heading, this.baseline);
    if (!this.turning) {
      if (angle < 40) return "count";
      this.turning = true;
      this.startedAt = time;
      this.arrival = -Infinity;
    }
    if (angle >= 150 && seen) this.arrival = time;
    const reversed = angle >= 150 && (time - this.arrival <= 0.8 || finalPass);
    const backOnCourse = angle <= 24;
    const phase = reversed ? "advance" : backOnCourse ? "resume" : null;
    if (!phase) {
      this.stable = null;
      return "turn";
    }
    if (!this.stable || this.stable.phase !== phase || distance(heading, this.stable.heading) > 12
        || time - this.stable.last > 0.7) {
      this.stable = { phase, heading, since: time, last: time };
      return "turn";
    }
    this.stable.last = time;
    if (time - this.stable.since < 0.55 || time - this.startedAt < 0.9) return "turn";
    this.turning = false;
    this.stable = null;
    if (phase === "advance") this.baseline = heading;
    return phase;
  }
}
