import { useEffect, useRef } from 'react';

interface DialogOptions {
  onClose: (meta: { backdropOutsideSidebar: boolean }) => void;
  sidebarWidthPx?: number;
}

export function useSidebarDialog({ onClose, sidebarWidthPx = 290 }: DialogOptions) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const backdropCloseRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const fallback = !('closedBy' in HTMLDialogElement.prototype);
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const handleClose = () => {
      pressedOutside.current = false;
      dialog.returnValue = '';
      const backdropOutsideSidebar = backdropCloseRef.current;
      backdropCloseRef.current = false;
      onClose({ backdropOutsideSidebar });
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside.current = isOutside(e);
      backdropCloseRef.current = pressedOutside.current && e.clientX > sidebarWidthPx + 14;
    };
    const onUp = (e: PointerEvent) => {
      const dismiss = pressedOutside.current && isOutside(e);
      pressedOutside.current = false;
      if (dismiss) dialog.close();
    };
    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('pointerdown', onDown);
    if (fallback) dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', onDown);
      if (fallback) dialog.removeEventListener('pointerup', onUp);
    };
  }, [onClose, sidebarWidthPx]);

  return { dialogRef, backdropCloseRef, dialogProps: { ref: dialogRef, closedby: 'any' as const } };
}
