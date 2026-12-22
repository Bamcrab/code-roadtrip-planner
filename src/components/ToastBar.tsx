import { useEffect } from 'react';
import { X } from 'lucide-react';
import { dist, dur, signed } from '../lib/format';
import type { Units } from '../lib/types';
import { undo, useUI } from '../store';

export function ToastBar({ total, units }: { total: { mi: number; sec: number } | null; units: Units }) {
  const toast = useUI((s) => s.toast);
  const close = () => useUI.setState({ toast: null });
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(close, 12000);
    return () => clearTimeout(t);
  }, [toast]);
  const b = toast?.before, dSec = b && total ? total.sec - b.sec : 0;
  return (
    <div className="toast-zone" role="status" aria-live="polite">
      {toast && (
        <div className="toast">
          <span>{toast.text}{b && total && Math.abs(dSec) >= 60 && <> <b>{signed(dSec, dur)}, {signed(total.mi - b.mi, (v) => dist(v, units))}</b></>}</span>
          {toast.undo && <button onClick={() => undo(toast)}>Undo</button>}
          <button className="icon" aria-label="Dismiss" onClick={close}><X size={16} /></button>
        </div>
      )}
    </div>
  );
}
