package ca.bc.gov.nrs.csp.backend.service.model;

import java.time.LocalDate;
import java.time.LocalDateTime;

public record SortCode(
        String sortCode,
        String description,
        LocalDate effectiveDate,
        LocalDate expiryDate,
        LocalDateTime updateTimestamp
) {}
