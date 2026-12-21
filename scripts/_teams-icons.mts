// Generates teams-app/color.png (192x192) and outline.png (32x32).
import sharp from "sharp";

const color = await sharp({
  create: { width: 192, height: 192, channels: 4, background: { r: 30, g: 64, b: 175, alpha: 1 } },
})
  .composite([{ input: Buffer.from(`<svg width="192" height="192"><text x="96" y="140" font-size="120" font-family="Arial" font-weight="bold" fill="#ffffff" text-anchor="middle">J</text></svg>`), top: 0, left: 0 }])
  .png().toBuffer();

const outline = await sharp({
  create: { width: 32, height: 32, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
})
  .composite([{ input: Buffer.from(`<svg width="32" height="32"><text x="16" y="26" font-size="28" font-family="Arial" font-weight="bold" fill="#ffffff" text-anchor="middle">J</text></svg>`), top: 0, left: 0 }])
  .png().toBuffer();

await sharp(color).toFile("teams-app/color.png");
await sharp(outline).toFile("teams-app/outline.png");
console.log("wrote teams-app/color.png + outline.png");
