import { Button, Loading, Modal } from '@carbon/react';
import { useEffect, useLayoutEffect, useRef, type FC, type ReactNode } from 'react';

import { AppNotification } from '@/components/core/AppNotification';

import './index.scss';

const PendingIcon = () => <Loading small withOverlay={false} description="" />;

interface ConfirmationModalProps {
  open: boolean;
  /** The question, e.g. "Are you sure you want to delete this sort code?". */
  title: string;
  description: ReactNode;
  confirmLabel: string;
  /** Shown on the confirm button while `pending`; defaults to the confirm label and an ellipsis. */
  pendingLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  pending?: boolean;
  /** A failed attempt shows in the dialog, which stays open, as in LEXIS. */
  errorMessage?: string | null;
  errorTitle?: string;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * A small confirmation dialog in the LEXIS style: Cancel takes focus, and it can't close mid-action.
 * Like LEXIS, it's mounted only while open and gives focus back to where it was when it closes.
 */
const ConfirmationModal: FC<ConfirmationModalProps> = (props) =>
  props.open ? <OpenConfirmationModal {...props} /> : null;

const OpenConfirmationModal: FC<ConfirmationModalProps> = ({
  title,
  description,
  confirmLabel,
  pendingLabel,
  cancelLabel = 'Cancel',
  danger = false,
  pending = false,
  errorMessage,
  errorTitle = 'Action failed',
  onConfirm,
  onClose,
}) => {
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      window.setTimeout(() => {
        if (opener?.isConnected && document.activeElement === document.body) opener.focus();
      });
    };
  }, []);

  // Carbon has no prop to disable its close icon.
  const modalRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const closeButton = modalRef.current?.querySelector<HTMLButtonElement>('.cds--modal-close');
    if (closeButton) closeButton.disabled = pending;
  }, [pending]);

  const requestClose = () => {
    if (!pending) onClose();
  };
  return (
    <Modal
      ref={modalRef}
      open
      passiveModal
      size="sm"
      modalHeading={title}
      preventCloseOnClickOutside
      className="confirmation-modal"
      onRequestClose={requestClose}
    >
      <p className="confirmation-modal__description">{description}</p>
      {errorMessage && (
        <AppNotification kind="error" role="alert" title={errorTitle} subtitle={errorMessage} focusOnReveal />
      )}
      <div className="confirmation-modal__actions">
        <Button kind="tertiary" size="md" disabled={pending} data-modal-primary-focus onClick={requestClose}>
          {cancelLabel}
        </Button>
        <Button
          kind={danger ? 'danger' : 'primary'}
          size="md"
          disabled={pending}
          renderIcon={pending ? PendingIcon : undefined}
          onClick={onConfirm}
        >
          {pending ? (pendingLabel ?? `${confirmLabel}…`) : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
};

export default ConfirmationModal;
