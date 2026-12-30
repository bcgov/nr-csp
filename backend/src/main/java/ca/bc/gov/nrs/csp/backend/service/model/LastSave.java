package ca.bc.gov.nrs.csp.backend.service.model;

import java.time.LocalDateTime;
import java.time.LocalTime;

/** Who last saved a record and when, in BC time. Either is null when it isn't known. */
public record LastSave(LocalDateTime savedAt, String updatedBy) {

    public static final LastSave UNKNOWN = new LastSave(null, null);

    // Legacy CSP saves table maintenance rows with the date only, so midnight means the time isn't known.
    public LastSave {
        if (savedAt != null && savedAt.toLocalTime().equals(LocalTime.MIDNIGHT)) {
            savedAt = null;
        }
    }
}
