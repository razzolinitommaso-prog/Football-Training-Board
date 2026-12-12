export function drawClubPortraitBackdrop(context: CanvasRenderingContext2D, size: number, logo: HTMLImageElement, name: string, color: string) {
  const scale = size / 512;
  context.save();
  context.scale(scale, scale);
  context.fillStyle = "#f4f3ee";
  context.fillRect(0, 0, 512, 512);
  const drawCrest = (x: number, y: number, limit: number) => {
    const ratio = limit / Math.max(logo.naturalWidth, logo.naturalHeight);
    const width = logo.naturalWidth * ratio;
    const height = logo.naturalHeight * ratio;
    context.drawImage(logo, x - width / 2, y - height / 2, width, height);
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
