export {
  CARD_W,
  CARD_H,
  COUPLE_GAP,
  ROW_PITCH,
  childConnectorPath,
  horizontalConnectorPath,
  roundedPolyline,
  type TreeLayout,
} from '../utils/layout';

export function heartPathSvg(cx: number, cy: number, size = 5.2): string {
  const s = size;
  return `M ${cx} ${cy + s * 0.75} C ${cx - s * 1.35} ${cy - s * 0.15} ${cx - s * 0.85} ${cy - s * 1.15} ${cx} ${cy - s * 0.45} C ${cx + s * 0.85} ${cy - s * 1.15} ${cx + s * 1.35} ${cy - s * 1.15} ${cx} ${cy + s * 0.75} Z`;
}
