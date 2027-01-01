package ca.bc.gov.nrs.csp.backend.exception;

import ca.bc.gov.nrs.csp.backend.service.model.LastSave;

/** A change made from an out-of-date copy: someone else saved the record after the caller read it. */
public class StaleRecordException extends ConflictException {

    private final transient LastSave lastSave;

    public StaleRecordException(String message, LastSave lastSave) {
        super(message);
        this.lastSave = lastSave;
    }

    public LastSave lastSave() {
        return lastSave;
    }
}
