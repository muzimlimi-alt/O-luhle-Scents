import { Modal } from './Modal';
import { AlertTriangle, Loader2 } from 'lucide-react';

/**
 * Styled destructive-action confirmation. Replaces `window.confirm(...)` so
 * the admin gets the project's own chrome, a busy state while the delete
 * is in flight, and a focus-locked modal that stacks with other overlays.
 *
 * Reuses the existing Modal primitive — this is a thin layout on top.
 *
 * Props
 * - isOpen: controlled visibility.
 * - onCancel: close handler (also fired on Escape / backdrop).
 * - onConfirm: called when the admin confirms. Caller handles the async
 *              call and flips `busy` for the duration.
 * - title: short heading (e.g. `Delete "Wax Type"?`).
 * - body: optional ReactNode. If omitted, a sensible default is rendered.
 * - confirmLabel: button text, defaults to "Delete".
 * - busy: when true, both buttons disable and the confirm button shows a
 *         spinner. Caller owns this flag.
 * - destructive: when true (default) the confirm button is red. Set false
 *                for non-destructive confirmations ("Archive", "Revoke").
 */
export function ConfirmDelete({
  isOpen,
  onCancel,
  onConfirm,
  title = 'Confirm',
  body,
  confirmLabel = 'Delete',
  busy = false,
  destructive = true,
}) {
  return (
    <Modal isOpen={isOpen} onClose={busy ? () => {} : onCancel} title={title} maxWidth={420}>
      <div className="confirm-delete">
        <div className="confirm-delete__body">
          {destructive && (
            <AlertTriangle
              size={18}
              className="confirm-delete__warn"
              aria-hidden="true"
            />
          )}
          <div>
            {body || (
              <p>This cannot be undone. Related records may also be affected.</p>
            )}
          </div>
        </div>
        <div className="confirm-delete__actions">
          <button
            type="button"
            className="btn"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${destructive ? 'btn--danger' : 'btn--primary'}`}
            onClick={onConfirm}
            disabled={busy}
            autoFocus
          >
            {busy ? <Loader2 size={14} className="spin" /> : null}
            <span>{busy ? 'Working…' : confirmLabel}</span>
          </button>
        </div>
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        .confirm-delete {
          display: flex;
          flex-direction: column;
          gap: var(--sp-4, 16px);
        }
        .confirm-delete__body {
          display: flex;
          gap: var(--sp-3, 12px);
          align-items: flex-start;
          font-size: 0.86rem;
          color: var(--text-secondary, #d7cfc1);
          line-height: 1.5;
        }
        .confirm-delete__body p { margin: 0; }
        .confirm-delete__warn {
          color: #d49a1f;
          flex-shrink: 0;
          margin-top: 2px;
        }
        .confirm-delete__actions {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2, 8px);
        }
        .confirm-delete__actions .btn {
          width: 100%;
          min-height: 44px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
        }
        .btn--danger {
          background: #c0392b;
          color: #fff;
          border: 1px solid #c0392b;
        }
        .btn--danger:hover:not(:disabled) {
          background: #a63224;
          border-color: #a63224;
        }
        .btn--danger:disabled { opacity: 0.6; cursor: not-allowed; }

        @media (min-width: 640px) {
          .confirm-delete__actions {
            flex-direction: row;
            justify-content: flex-end;
          }
          .confirm-delete__actions .btn { width: auto; min-height: 40px; }
        }
      `}} />
    </Modal>
  );
}

export default ConfirmDelete;
