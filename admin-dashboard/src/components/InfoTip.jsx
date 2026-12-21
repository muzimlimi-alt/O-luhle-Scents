import { useState, useRef, useEffect } from 'react';
import { Info } from 'lucide-react';

export function InfoTip({ children, label, maxWidth = 320 }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const tipRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const handleEsc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  // Reposition if off-screen
  useEffect(() => {
    if (!open || !tipRef.current) return;
    const rect = tipRef.current.getBoundingClientRect();
    if (rect.right > window.innerWidth - 12) {
      tipRef.current.style.left = 'auto';
      tipRef.current.style.right = '0';
    }
    if (rect.left < 12) {
      tipRef.current.style.left = '0';
      tipRef.current.style.right = 'auto';
    }
  }, [open]);

  return (
    <span className="info-tip" ref={ref} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        className="info-tip__btn"
        aria-label={label || 'More information'}
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        <Info size={14} />
      </button>
      {open && (
        <div
          ref={tipRef}
          className="info-tip__popover"
          role="tooltip"
          style={{ maxWidth }}
        >
          {children}
        </div>
      )}
      <style dangerouslySetInnerHTML={{ __html: `
        .info-tip__btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 20px; height: 20px;
          border: none;
          background: none;
          color: var(--text-muted, #888);
          cursor: pointer;
          border-radius: 50%;
          padding: 0;
          transition: color 0.15s, background 0.15s;
          flex-shrink: 0;
        }
        .info-tip__btn:hover,
        .info-tip__btn:focus-visible {
          color: var(--y-base, #c8a86e);
          background: var(--ws-surface-alt, rgba(200,168,110,0.08));
        }
        .info-tip__btn:focus-visible {
          outline: 2px solid var(--y-base, #c8a86e);
          outline-offset: 1px;
        }
        .info-tip__popover {
          position: absolute;
          top: calc(100% + 6px);
          left: 50%;
          transform: translateX(-50%);
          background: var(--surface-elevated, #1a1a1a);
          color: var(--text-primary, #f5f0e8);
          border: 1px solid var(--border-default, rgba(253,248,241,0.12));
          border-radius: 8px;
          padding: 12px 14px;
          font-size: 0.78rem;
          line-height: 1.5;
          z-index: 1000;
          box-shadow: 0 8px 24px rgba(0,0,0,0.3);
          pointer-events: auto;
        }
        .info-tip__popover p { margin: 0 0 6px; }
        .info-tip__popover p:last-child { margin-bottom: 0; }
        .info-tip__popover strong { color: var(--y-base, #c8a86e); }
        .info-tip__popover ul { margin: 4px 0 0; padding-left: 16px; }
        .info-tip__popover li { margin-bottom: 2px; }
      `}} />
    </span>
  );
}
