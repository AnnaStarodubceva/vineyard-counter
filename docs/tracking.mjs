import { overlap } from "./yolo.mjs";

const deadband = 0.012;
const maxGap = 0.65;
const centerX = (box) => box.x + box.w / 2;
const baseY = (box) => box.y + box.h;

export function withinZone(box, zone) {
  return baseY(box) >= zone.top && baseY(box) <= zone.bottom;
}

function sideOf(box, line) {
  const distance = centerX(box) - line;
  return Math.abs(distance) < deadband ? 0 : Math.sign(distance);
}

function matchCost(track, box, time) {
  const elapsed = time - track.time;
  const predicted = { ...track.box, x: track.box.x + track.velocity * elapsed };
  const dx = Math.abs(centerX(predicted) - centerX(box));
  const dy = Math.abs(baseY(predicted) - baseY(box));
  const xLimit = Math.max(0.055 + 0.17 * elapsed, (predicted.w + box.w) / 2);
  const yLimit = Math.max(0.055, Math.min(predicted.h, box.h) * 0.4);
  if (dx > xLimit || dy > yLimit) return Infinity;
  return dx / xLimit + dy / yLimit + 1 - overlap(predicted, box);
}

export class CrossingCounter {
  tracks = [];
  nextId = 1;

  // Time is measured in seconds of video. Paused frames never advance a track.
  update(detections, time, zone) {
    const boxes = detections.filter((box) => withinZone(box, zone));
    this.tracks = this.tracks.filter((track) => time >= track.time && time - track.time <= maxGap);
    const pairs = [];
    for (const [trackIndex, track] of this.tracks.entries()) {
      boxes.forEach((box, boxIndex) => {
        const cost = matchCost(track, box, time);
        if (Number.isFinite(cost)) pairs.push({ trackIndex, boxIndex, cost });
      });
    }
    pairs.sort((a, b) => a.cost - b.cost);

    const matchedTracks = new Set();
    const matchedBoxes = new Map();
    let crossings = 0;
    for (const { trackIndex, boxIndex } of pairs) {
      if (matchedTracks.has(trackIndex) || matchedBoxes.has(boxIndex)) continue;
      const track = this.tracks[trackIndex];
      const box = boxes[boxIndex];
      const side = sideOf(box, zone.line);
      if (side && track.side && side !== track.side && !track.counted
          && (zone.direction === "both" || zone.direction === (side > 0 ? "right" : "left"))) {
        track.counted = true;
        crossings += 1;
      }
      if (side) track.side = side;
      const elapsed = time - track.time;
      if (elapsed > 0) {
        const speed = (centerX(box) - centerX(track.box)) / elapsed;
        track.velocity = 0.55 * track.velocity + 0.45 * Math.max(-1.5, Math.min(1.5, speed));
      }
      track.time = time;
      track.box = box;
      matchedTracks.add(trackIndex);
      matchedBoxes.set(boxIndex, track);
    }

    const visible = [];
    for (const [index, box] of boxes.entries()) {
      let track = matchedBoxes.get(index);
      if (!track) {
        if (box.score < (zone.startScore ?? 0)) continue;
        track = { id: this.nextId++, box, time, side: sideOf(box, zone.line), velocity: 0, counted: false };
        this.tracks.push(track);
      }
      visible.push({ ...box, id: track.id, counted: track.counted });
    }
    return { crossings, tracks: visible };
  }
}
