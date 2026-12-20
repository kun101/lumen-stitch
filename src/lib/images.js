export const HERO_WIDTHS = [800, 1200, 1600, 2400];
export const PRODUCT_WIDTHS = [400, 640, 800, 1200];
export const ROOM_WIDTHS = [800, 1600];
export const AVATAR_WIDTHS = [112];
export const LOGO_WIDTHS = [72];

const PNG_RE = /\.png$/i;

export function webpVariant(pngPath, width) {
  if (!pngPath || !PNG_RE.test(pngPath)) return pngPath;
  return pngPath.replace(PNG_RE, `-${width}w.webp`);
}

export function webpSrcSet(pngPath, widths) {
  if (!pngPath || !PNG_RE.test(pngPath) || !Array.isArray(widths) || !widths.length) {
    return undefined;
  }
  return widths.map((w) => `${webpVariant(pngPath, w)} ${w}w`).join(', ');
}
