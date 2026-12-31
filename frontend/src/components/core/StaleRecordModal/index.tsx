import { Button, Modal } from '@carbon/react';

import { formatShortDate, formatTimeOfDay, formatUsername } from '@/utils/format';

import type { StaleRecord } from '@/utils/staleRecord';

import '../ConfirmationModal/index.scss';

interface StaleRecordModalProps {
  /** The save that got in first; null keeps the dialog closed. */
  staleRecord: StaleRecord | null;
  /** What the user was changing, e.g. "invoice". */
  recordNoun: string;
  /** Loads the latest version. Every way out of the dialog does this, as in LEXIS. */
  onRefresh: () => void;
}

const savedMessage = ({ savedAt, updatedBy }: StaleRecord, recordNoun: string): string => {
  // Legacy CSP saves table maintenance rows with the date only, which arrives as midnight.
  const time = savedAt && savedAt.slice(11, 16) !== '00:00' ? ` at ${formatTimeOfDay(savedAt)}` : '';
  const when = savedAt ? ` on ${formatShortDate(savedAt.slice(0, 10))}${time},` : '';
  return updatedBy
    ? `${formatUsername(updatedBy)} saved changes${when} after you opened this ${recordNoun}.`
    : `Changes were saved${when} after you opened this ${recordNoun}.`;
};

/** Shown when someone else saved the record first. Ported from LEXIS's OptimisticConflictModal. */
export default function StaleRecordModal({ staleRecord, recordNoun, onRefresh }: StaleRecordModalProps) {
  if (!staleRecord) return null;
  return (
    <Modal
      open
      passiveModal
      size="sm"
      modalHeading={`This ${recordNoun} was updated`}
      preventCloseOnClickOutside
      className="confirmation-modal"
      onRequestClose={onRefresh}
    >
      <p className="confirmation-modal__description">
        {savedMessage(staleRecord, recordNoun)} Your changes were not saved.
      </p>
      <p className="confirmation-modal__description">Refresh to load the latest version, then try again.</p>
      <div className="confirmation-modal__actions">
        <Button size="md" data-modal-primary-focus onClick={onRefresh}>
          Refresh
        </Button>
      </div>
    </Modal>
  );
}
