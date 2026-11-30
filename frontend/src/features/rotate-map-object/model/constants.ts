export const ROTATE_ICON_PATH = 'M20 7v5h-5m5 0a8 8 0 1 0-2.3 5.7';

const rotateCursorSvg =
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">` +
  `<g fill="none" stroke-linecap="round" stroke-linejoin="round">` +
  `<path d="${ROTATE_ICON_PATH}" stroke="white" stroke-width="4"/>` +
  `<path d="${ROTATE_ICON_PATH}" stroke="#075985" stroke-width="2"/>` +
  `</g></svg>`;
export const ROTATE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(rotateCursorSvg)}") 12 12, pointer`;
