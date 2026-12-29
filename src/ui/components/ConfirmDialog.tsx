import { useId } from 'react';
import { Dialog } from './Dialog';

export interface ConfirmRequest {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
}

export function ConfirmDialog(props: ConfirmRequest & { onCancel: () => void }) {
  const { title, body, confirmLabel, onConfirm, onCancel } = props;
  const id = useId();
  return (
    <Dialog labelledBy={`${id}t`} describedBy={`${id}b`} onClose={onCancel}>
      <h2 id={`${id}t`}>{title}</h2>
      <p id={`${id}b`}>{body}</p>
      <div className="dialog-actions">
        <button type="button" className="btn" data-autofocus onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            onConfirm();
            onCancel();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
