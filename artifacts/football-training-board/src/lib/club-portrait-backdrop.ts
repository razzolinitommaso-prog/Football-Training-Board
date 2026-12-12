function crestWithoutFrame(logo: HTMLImageElement): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 180 / Math.max(logo.naturalWidth, logo.naturalHeight));
  const width = canvas.width = Math.max(1, Math.round(logo.naturalWidth * scale));
  const height = canvas.height = Math.max(1, Math.round(logo.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Impossibile elaborare lo stemma.");
  context.drawImage(logo, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);
  const queue: number[] = [];
  const visited = new Uint8Array(width * height);
  const add = (point: number) => {
    if (visited[point]) return;
    visited[point] = 1;
    const i = point * 4;
    const [r, g, b, a] = pixels.data.subarray(i, i + 4);
    if (a === 0 || (Math.min(r, g, b) >= 235 && Math.max(r, g, b) - Math.min(r, g, b) <= 17)) {
      pixels.data[i + 3] = 0;
      queue.push(point);
    }
  };
  for (let x = 0; x < width; x++) {
    add(x);
    add((height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) {
    add(y * width);
    add(y * width + width - 1);
  }
  for (let i = 0; i < queue.length; i++) {
    const point = queue[i], x = point % width, y = Math.floor(point / width);
    if (x > 0) add(point - 1);
    if (x + 1 < width) add(point + 1);
    if (y > 0) add(point - width);
    if (y + 1 < height) add(point + width);
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}

export function drawClubPortraitBackdrop(context: CanvasRenderingContext2D, size: number, logo: HTMLImageElement, name: string, color: string) {
  const scale = size / 512;
  context.save();
  context.scale(scale, scale);
  context.fillStyle = "#f4f3ee";
  context.fillRect(0, 0, 512, 512);
  const crest = crestWithoutFrame(logo);
  const drawCrest = (x: number, y: number, limit: number) => {
    const ratio = limit / Math.max(crest.width, crest.height);
    const width = crest.width * ratio;
    const height = crest.height * ratio;
    context.drawImage(crest, x - width / 2, y - height / 2, width, height);
  };
  context.fillStyle = "#18251f";
  context.fillRect(0, 0, 512, 80);
  context.fillStyle = "#ffffff";
  context.font = "bold 28px sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(name.toLocaleUpperCase("it"), 256, 39, 370);
  for (const x of [38, 474]) {
    context.beginPath();
    context.arc(x, 39, 25, 0, Math.PI * 2);
    context.fill();
    drawCrest(x, 39, 37);
  }
  context.fillStyle = color;
  context.fillRect(0, 76, 512, 4);
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 4; column++) {
      const x = column * 128;
      const y = 80 + row * 108;
      context.fillStyle = (row + column) % 2 ? color : "#f4f3ee";
      context.fillRect(x, y, 128, 108);
      context.strokeStyle = "rgba(90, 90, 90, .25)";
      context.strokeRect(x + 1, y + 1, 126, 106);
      drawCrest(x + 64, y + 54, 68);
    }
  }
  context.restore();
}
