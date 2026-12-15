package ca.bc.gov.nrs.csp.backend.controller.dto.submission;

import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.ValidationMessageResponse;
import io.swagger.v3.oas.annotations.media.Schema;

import java.util.List;

/**
 * Response for the submission submit (persist) endpoint. On success it carries
 * the new submission's two ids; on a validation failure it mirrors the business
 * validation envelope (the submission is not saved unless every invoice is
 * accepted).
 *
 * <p>The two ids are not interchangeable: {@code submissionId} is the internal
 * primary key, while {@code submissionNumber} is the business number the UI shows
 * and the submission detail page is keyed on.</p>
 */
@Schema(description = "Result of submitting (persisting) an uploaded submission.")
public record SubmissionSubmitResponse(
        @Schema(description = "True when the submission was saved", example = "true")
        boolean valid,
        @Schema(description = "Outcome code: OK, VALIDATION_ERROR, INVOICES_REJECTED (nothing saved), or an upload code", example = "OK")
        String code,
        @Schema(description = "Human-readable summary")
        String message,
        @Schema(description = "New internal csp_submission id when saved; null when not saved", example = "12345")
        Long submissionId,
        @Schema(description = "Business submission number allocated to the saved submission — what the "
                + "submission detail page is keyed on; null when not saved", example = "9001")
        Long submissionNumber,
        @Schema(description = "Invoice numbers that passed business validation; saved only when none is rejected")
        List<String> acceptedInvoices,
        @Schema(description = "Invoice numbers rejected by business validation (blocks the save)")
        List<String> rejectedInvoices,
        @Schema(description = "The reasons when the submission was not saved, or the warnings from the final check when it was")
        List<ValidationMessageResponse> errors
) {}
