const figure = document.querySelector(".hero-visual");
const photo = figure.querySelector(".trace-photo");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const flyover = createFlyover(figure.querySelector(".flyover"));

function createFlyover(layer) {
  const primary = makeFrame(layer);
  if (!primary.ctx) return null;

  // Both frames use the same photo. The second sits above the first only during a dissolve.
  const copy = layer.cloneNode(true);
  copy.querySelector("img").fetchPriority = "low";
  const secondary = makeFrame(copy);
  if (!secondary.ctx) return null;
  layer.after(copy);
  let outgoing = primary;
  let incoming = secondary;
  arrangeFrames();
  const photoSize = [1360, 1020];
  // These two centerlines follow the rows on either side of the photographed lane.
  const rows = [
    [[190, 725], [340, 649], [500, 560], [670, 459], [840, 357], [1010, 242], [1180, 151], [1280, 107]],
    [[340, 909], [500, 823], [670, 710], [840, 605], [1010, 491], [1180, 390], [1280, 335]],
  ].map((points) => {
    const distance = [0];
    for (let i = 1; i < points.length; i += 1) {
      distance.push(distance[i - 1] + Math.hypot(
        points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1],
      ));
    }
    return { points, distance, length: distance.at(-1) };
  });
  const markers = [0.09, 0.22, 0.35, 0.48, 0.61, 0.74, 0.87, 0.98];
  const glideTime = 11400;
  const repeatAt = 13200;
  const dissolveTime = 1700;
  const stagger = 270;
  const traceDuration = 8800;
  const traceEnd = traceDuration + stagger;
  const ease = (fraction) => fraction * fraction * (3 - 2 * fraction);
  let elapsed = 0;
  let raf = 0;
  let previousTime;
  let surface;

  function makeFrame(element) {
    const canvas = element.querySelector(".trace-ink");
    return { element, canvas, ctx: canvas.getContext("2d"), drawnAt: undefined };
  }

  function arrangeFrames() {
    outgoing.element.style.zIndex = "0";
    outgoing.element.style.opacity = "1";
    incoming.element.style.zIndex = "1";
    incoming.element.style.opacity = "0";
  }

  function position(row, fraction) {
    const amount = row.length * fraction;
    let next = 1;
    while (next < row.points.length - 1 && row.distance[next] < amount) next += 1;
    const previous = next - 1;
    const t = (amount - row.distance[previous]) / (row.distance[next] - row.distance[previous]);
    return [
      row.points[previous][0] + (row.points[next][0] - row.points[previous][0]) * t,
      row.points[previous][1] + (row.points[next][1] - row.points[previous][1]) * t,
    ];
  }

  function resize() {
    const width = layer.clientWidth;
    const height = layer.clientHeight;
    if (!width || !height) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(width * pixelRatio);
    const h = Math.round(height * pixelRatio);
    for (const frame of [primary, secondary]) {
      if (frame.canvas.width !== w) frame.canvas.width = w;
      if (frame.canvas.height !== h) frame.canvas.height = h;
      frame.drawnAt = undefined;
    }
    const scale = Math.max(width / photoSize[0], height / photoSize[1]);
    const x0 = (width - photoSize[0] * scale) / 2;
    const y0 = (height - photoSize[1] * scale) / 2;
    const project = ([x, y]) => [x0 + x * scale, y0 + y * scale];
    surface = { width, height, pixelRatio, project, dot: width < 400 ? 2.75 : 3.2 };
    paint();
  }

  function paintFrame(frame, time) {
    if (!surface) return;
    const { width, height, pixelRatio, project, dot } = surface;
    if (reducedMotion.matches) {
      frame.element.style.removeProperty("transform");
    } else {
      const progress = ease(Math.min(1, time / glideTime));
      const drift = (0.46 - progress) * Math.min(width, height) * 0.16;
      frame.element.style.transform = `translate3d(${drift}px, ${-drift * 0.58}px, 0) scale(${1.16 + progress * 0.10})`;
    }
    const traceTime = Math.min(time, traceEnd);
    if (traceTime === frame.drawnAt) return;
    frame.drawnAt = traceTime;
    const { ctx } = frame;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    rows.forEach((row, index) => {
      const progress = ease(Math.max(0, Math.min(1, (traceTime - index * stagger) / traceDuration)));
      if (!progress) return;
      const length = progress * row.length;
      ctx.beginPath();
      ctx.moveTo(...project(row.points[0]));
      for (let i = 1; i < row.points.length && row.distance[i] < length; i += 1) {
        ctx.lineTo(...project(row.points[i]));
      }
      const tip = project(position(row, progress));
      ctx.lineTo(...tip);
      ctx.strokeStyle = "#281326db";
      ctx.lineWidth = 3.1;
      ctx.stroke();
      ctx.strokeStyle = "#f6d39a";
      ctx.lineWidth = 1.55;
      ctx.stroke();

      for (const marker of markers) {
        const age = (progress - marker) * traceDuration;
        if (age < 0) break;
        const [x, y] = project(position(row, marker));
        ctx.globalAlpha = Math.min(1, age / 110);
        ctx.beginPath();
        ctx.arc(x, y, dot + 1, 0, Math.PI * 2);
        ctx.fillStyle = "#2d1628";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, dot, 0, Math.PI * 2);
        ctx.fillStyle = "#f9daa0";
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (progress < 1) {
        ctx.beginPath();
        ctx.arc(...tip, dot + 1, 0, Math.PI * 2);
        ctx.fillStyle = "#fff2c4";
        ctx.shadowColor = "#f8ca72";
        ctx.shadowBlur = 11;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    });
  }

  function paint() {
    if (reducedMotion.matches) {
      paintFrame(outgoing, traceEnd);
      return;
    }
    paintFrame(outgoing, elapsed);
    if (elapsed >= repeatAt) {
      const overlap = elapsed - repeatAt;
      paintFrame(incoming, overlap);
      incoming.element.style.opacity = ease(overlap / dissolveTime);
    }
  }

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    previousTime = undefined;
  }

  function reset() {
    stop();
    elapsed = 0;
    outgoing = primary;
    incoming = secondary;
    arrangeFrames();
    figure.dataset.trace = reducedMotion.matches ? "reduced" : "ready";
    paint();
  }

  function draw(time) {
    elapsed += Math.min(80, time - (previousTime ?? time));
    previousTime = time;
    if (elapsed >= repeatAt + dissolveTime) {
      elapsed -= repeatAt;
      [outgoing, incoming] = [incoming, outgoing];
      arrangeFrames();
    }
    paint();
    const phase = elapsed >= traceEnd ? "complete" : "running";
    if (figure.dataset.trace !== phase) figure.dataset.trace = phase;
    raf = requestAnimationFrame(draw);
  }

  function sync(active) {
    if (reducedMotion.matches) {
      if (figure.dataset.trace !== "reduced") reset();
      return;
    }
    if (figure.dataset.trace === "reduced") reset();
    if (!active || !photo.naturalWidth) {
      stop();
      if (figure.dataset.trace === "running") figure.dataset.trace = "paused";
    } else if (!raf) {
      raf = requestAnimationFrame(draw);
    }
  }

  new ResizeObserver(resize).observe(figure);
  resize();
  return { reset, sync };
}


const controls = figure.querySelector(".slideshow-controls");
const slides = [...figure.querySelectorAll(".hero-slide")];
const selectors = [...controls.querySelectorAll(".scene-select")];
const toggle = controls.querySelector(".scene-toggle");
const cameraButton = document.getElementById("camera");
const observesVisibility = "IntersectionObserver" in window;
let currentSlide = 0;
let paused = false;
let inView = !observesVisibility;
let timeout;

function showSlide(index) {
  currentSlide = index;
  slides.forEach((slide, order) => {
    slide.setAttribute("aria-hidden", String(index !== order));
    selectors[order].setAttribute("aria-pressed", String(index === order));
  });
}

function scheduleSlide() {
  clearTimeout(timeout);
  const browsingSlides = selectors.includes(document.activeElement);
  const playing = !paused && !reducedMotion.matches && inView && !document.hidden && !cameraButton.disabled;
  figure.toggleAttribute("data-paused", !playing);
  flyover?.sync(playing && currentSlide === 0);
  if (!playing || browsingSlides) return;
  timeout = setTimeout(() => {
    showSlide((currentSlide + 1) % slides.length);
    scheduleSlide();
  }, currentSlide === 0 ? 13000 : 9200);
}

slides[0].addEventListener("transitionend", (event) => {
  if (event.target === slides[0] && event.propertyName === "opacity" && currentSlide !== 0) {
    flyover?.reset();
  }
});

selectors.forEach((button, index) => {
  button.addEventListener("click", () => {
    showSlide(index);
    scheduleSlide();
  });
});
toggle.addEventListener("click", () => {
  paused = !paused;
  toggle.toggleAttribute("data-paused", paused);
  toggle.setAttribute("aria-label", paused ? "Возобновить слайд-шоу" : "Приостановить слайд-шоу");
  scheduleSlide();
});
figure.addEventListener("focusin", scheduleSlide);
figure.addEventListener("focusout", () => queueMicrotask(scheduleSlide));
document.addEventListener("visibilitychange", scheduleSlide);
photo.addEventListener("load", scheduleSlide);
reducedMotion.addEventListener("change", updateMotionControls);
new MutationObserver(scheduleSlide).observe(cameraButton, { attributes: true, attributeFilter: ["disabled"] });

function updateMotionControls() {
  toggle.hidden = reducedMotion.matches;
  scheduleSlide();
}

if (observesVisibility) {
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= 0.2;
    scheduleSlide();
  }, { threshold: 0.2 });
  visibility.observe(figure);
}
controls.hidden = false;
updateMotionControls();
