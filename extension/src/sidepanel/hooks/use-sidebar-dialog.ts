import { useEffect, useRef } from 'react';

interface DialogOptions {
  onClose: (meta: { backdropOutsideSidebar: boolean }) => void;
  sidebarWidthPx?: number;
  fallbackDismiss?: boolean;
}

export function useSidebarDialog({
  onClose,
  sidebarWidthPx = 290,
  fallbackDismiss = false,
}: DialogOptions) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backdropCloseRef = useRef(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const fallback = fallbackDismiss && !('closedBy' in HTMLDialogElement.prototype);
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const handleClose = () => {
      dialog.returnValue = '';
      const backdropOutsideSidebar = backdropCloseRef.current;
      backdropCloseRef.current = false;
      onClose({ backdropOutsideSidebar });
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
      backdropCloseRef.current = pressedOutside && e.clientX > sidebarWidthPx + 14;
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('pointerdown', onDown);
    if (fallback) dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', onDown);
      if (fallback) dialog.removeEventListener('pointerup', onUp);
    };
  }, [onClose, sidebarWidthPx, fallbackDismiss]);

  return { dialogRef, backdropCloseRef, dialogProps: { ref: dialogRef, closedby: 'any' as const } };
}
