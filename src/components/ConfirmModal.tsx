import { AlertTriangle, Trash2 } from 'lucide-react';
import { ModalShell } from './ModalShell';

interface ConfirmModalProps {
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmModal({
  title,
  description,
  confirmLabel = 'Подтвердить',
  cancelLabel = 'Отмена',
  danger = true,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  return (
    <ModalShell
      title={title}
      icon={danger ? <AlertTriangle size={19} /> : <Trash2 size={19} />}
      width={470}
      onClose={onClose}
      footer={
        <div className="footer-buttons end">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </button>
        </div>
      }
    >
      <div className="confirm-body">{description}</div>
    </ModalShell>
  );
}
