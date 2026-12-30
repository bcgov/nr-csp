package ca.bc.gov.nrs.csp.backend.controller.dto.sortcode;

import io.swagger.v3.oas.annotations.media.Schema;

import java.time.LocalDate;
import java.time.LocalDateTime;

@Schema(description = "A production sort code record")
public record SortCodeResponse(
        @Schema(description = "Sort code (single uppercase character)", example = "A")
        String sortCode,

        @Schema(description = "Description", example = "Lumber - Cedar")
        String description,

        @Schema(description = "Effective date", example = "1990-01-01")
        LocalDate effectiveDate,

        @Schema(description = "Expiry date", example = "9999-12-31")
        LocalDate expiryDate,

        @Schema(description = "When the sort code was last saved, in BC time. Send it back as expectedUpdateTimestamp on the next change.", example = "2026-12-30T14:35:00")
        LocalDateTime updateTimestamp
) {}
