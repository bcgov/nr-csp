package ca.bc.gov.nrs.csp.backend.controller.dto.error;

import io.swagger.v3.oas.annotations.media.Schema;

import java.time.LocalDateTime;

/** The 409 body when a record changed after the caller read it: an ApiError plus who saved it and when. */
@Schema(description = "Conflict caused by another user's save")
public record StaleRecordError(
        @Schema(description = "Always STALE_RECORD", example = "STALE_RECORD")
        String code,
        @Schema(description = "Human-readable description of the error")
        String message,
        @Schema(description = "When the record was last saved, in BC time. Midnight when only the date is known, null when neither is.", example = "2026-12-30T14:35:00")
        LocalDateTime savedAt,
        @Schema(description = "Audit id of the user who last saved the record. Null when not known.", example = "IDIR\\JSMITH")
        String updatedBy
) {}
