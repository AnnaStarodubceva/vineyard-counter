// Antialiased Keys bicubic resize with symmetric extension, as used for the MATLAB input.
function cubic(x) {
  const distance = Math.abs(x);
  if (distance < 1) return ((1.5 * distance - 2.5) * distance) * distance + 1;
  if (distance < 2) return ((-0.5 * distance + 2.5) * distance - 4) * distance + 2;
  return 0;
}

function symmetric(index, size) {
  const period = 2 * size;
  const wrapped = ((index % period) + period) % period;
  return wrapped < size ? wrapped : period - 1 - wrapped;
}

function contributions(source, target) {
  const scale = target / source;
  const antialias = Math.min(1, scale);
  const radius = 2 / antialias;
  return Array.from({ length: target }, (_, index) => {
    const center = (index + 0.5) / scale - 0.5;
    const first = Math.ceil(center - radius);
    const last = Math.floor(center + radius);
    const positions = [];
    const weights = [];
    let sum = 0;
    for (let input = first; input <= last; input += 1) {
      const weight = cubic((input - center) * antialias);
      positions.push(symmetric(input, source));
      weights.push(weight);
      sum += weight;
    }
    return { positions, weights: weights.map((weight) => weight / sum) };
  });
}

export function createImageInput(sourceWidth, sourceHeight, width, height) {
  const horizontal = contributions(sourceWidth, width);
  const vertical = contributions(sourceHeight, height);
  const scratch = new Float32Array(sourceHeight * width * 3);
  const plane = width * height;
  const clipByte = (value) => Math.max(0, Math.min(255, Math.round(value)));

  return (rgba) => {
    for (let y = 0; y < sourceHeight; y += 1) {
      const base = y * sourceWidth * 4;
      for (let x = 0; x < width; x += 1) {
        const { positions, weights } = horizontal[x];
        let red = 0;
        let green = 0;
        let blue = 0;
        for (let i = 0; i < weights.length; i += 1) {
          const offset = base + positions[i] * 4;
          const weight = weights[i];
          red += rgba[offset] * weight;
          green += rgba[offset + 1] * weight;
          blue += rgba[offset + 2] * weight;
        }
        const destination = (y * width + x) * 3;
        scratch[destination] = clipByte(red);
        scratch[destination + 1] = clipByte(green);
        scratch[destination + 2] = clipByte(blue);
      }
    }

    const data = new Float32Array(plane * 3);
    let low = 255;
    let high = 0;
    for (let y = 0; y < height; y += 1) {
      const { positions, weights } = vertical[y];
      for (let x = 0; x < width; x += 1) {
        let red = 0;
        let green = 0;
        let blue = 0;
        for (let i = 0; i < weights.length; i += 1) {
          const offset = (positions[i] * width + x) * 3;
          const weight = weights[i];
          red += scratch[offset] * weight;
          green += scratch[offset + 1] * weight;
          blue += scratch[offset + 2] * weight;
        }
        const destination = y * width + x;
        red = clipByte(red);
        green = clipByte(green);
        blue = clipByte(blue);
        low = Math.min(low, red, green, blue);
        high = Math.max(high, red, green, blue);
        data[destination] = red;
        data[destination + plane] = green;
        data[destination + 2 * plane] = blue;
      }
    }
    const span = high - low || 1;
    for (let i = 0; i < data.length; i += 1) data[i] = (data[i] - low) / span;
    return data;
  };
}
