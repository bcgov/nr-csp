package ca.bc.gov.nrs.csp.backend.service.model;

import java.time.LocalDateTime;

/**
 * Who last saved a record and when, in BC time. Either is null when it isn't known.
 * Legacy CSP saves table maintenance rows with the date only, which reads as midnight.
 */
public record LastSave(LocalDateTime savedAt, String updatedBy) {

    public static final LastSave UNKNOWN = new LastSave(null, null);
}
