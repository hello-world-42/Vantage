import type { MapSelection } from '../../types';
import { DESKTOP_MIN_WIDTH, PANEL_MARGIN, PANEL_WIDTH, SHEET_HEIGHT_RATIO } from '../LocationPanel/layout';

export function cameraPadding(open: boolean, width: number, height: number) {
  const padding = { top: 0, right: 0, bottom: 0, left: 0 };
  if (!open) return padding;
  if (width >= DESKTOP_MIN_WIDTH) padding.right = Math.min(PANEL_WIDTH + PANEL_MARGIN, Math.max(0, width - 1));
  else padding.bottom = Math.min(Math.round(height * SHEET_HEIGHT_RATIO), Math.max(0, height - 1));
  return padding;
}

/** Naming a dropped pin changes its label, not its camera destination. */
export function sameCameraSelection(a: MapSelection | null, b: MapSelection | null): boolean {
  return a === b || Boolean(a && b && a.lat === b.lat && a.lng === b.lng && a.source === b.source);
}
