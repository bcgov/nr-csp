package ca.bc.gov.nrs.csp.backend.controller.dto.sortcode;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.LocalDate;
import java.time.LocalDateTime;

public record UpdateSortCodeRequest(
        @Schema(description = "Description", example = "Lumber - Cedar")
        @NotBlank(message = "Description is required.")
        @Size(max = 120, message = "Description must be at most 120 characters.")
        String description,

        @Schema(description = "Effective date", example = "1990-01-01")
        @NotNull(message = "Effective date is required.")
        LocalDate effectiveDate,

        @Schema(description = "Expiry date", example = "9999-12-31")
        @NotNull(message = "Expiry date is required.")
        LocalDate expiryDate,

        @Schema(description = "The updateTimestamp from the last read of this sort code. A different current one returns 409.", example = "2026-12-30T14:35:00")
        @NotNull(message = "The sort code's last update time is required. Reload the page, then save again.")
        LocalDateTime expectedUpdateTimestamp
) {}
