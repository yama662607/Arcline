const DRAG_MIME = 'application/x-arcline-drag';

export type DragPayload =
  | { kind: 'favorite'; id: string }
  | { kind: 'pin'; id: string }
  | { kind: 'folder'; id: string }
  | { kind: 'tab'; tabId: number };

export function readDragPayload(dt: DataTransfer): DragPayload | null {
  try {
    const raw = dt.getData(DRAG_MIME);
    if (!raw) return null;
    return JSON.parse(raw) as DragPayload;
  } catch {
    return null;
  }
}

export function isSidebarDrag(dt: Pick<DataTransfer, 'types'>): boolean {
  return dt.types.includes(DRAG_MIME);
}

export function writeDragPayload(dt: DataTransfer, payload: DragPayload) {
  dt.setData(DRAG_MIME, JSON.stringify(payload));
  dt.effectAllowed = 'move';
}

export type DropZone = 'before' | 'inside' | 'after';
type RowBounds = Pick<DOMRect, 'top' | 'height'>;
export function dropZoneAt(
  y: number,
  bounds: RowBounds,
  kind: 'tab' | 'pin',
): Exclude<DropZone, 'inside'>;
export function dropZoneAt(y: number, bounds: RowBounds, kind: 'folder' | 'tab' | 'pin'): DropZone;
export function dropZoneAt(
  y: number,
  { top, height }: RowBounds,
  kind: 'folder' | 'tab' | 'pin',
): DropZone {
  const offset = y - top;
  if (kind === 'tab') return offset < height / 2 ? 'before' : 'after';
  const ratio = offset / Math.max(1, height);
  if (kind === 'folder' && ratio > 0.24 && ratio < 0.76) return 'inside';
  return ratio < 0.5 ? 'before' : 'after';
}
