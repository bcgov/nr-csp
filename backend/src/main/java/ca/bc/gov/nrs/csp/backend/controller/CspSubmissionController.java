package ca.bc.gov.nrs.csp.backend.controller;

import ca.bc.gov.nrs.csp.backend.controller.api.CspSubmissionApi;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.ValidationMessageResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.submission.SubmissionParseResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.submission.SubmissionSubmitResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.submission.SubmissionValidationResponse;
import ca.bc.gov.nrs.csp.backend.invoice.submission.SubmissionValidationService;
import ca.bc.gov.nrs.csp.backend.invoice.submission.business.rule.Locators;
import ca.bc.gov.nrs.csp.backend.invoice.submission.business.support.SubmitterResolver;
import ca.bc.gov.nrs.csp.backend.service.CspSubmissionPersistenceService;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPInvoiceDetailsType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPInvoiceType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPLineItemType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPSubmissionType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPSubmitterType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.SellerSubmissionType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.shared.Severity;
import ca.bc.gov.nrs.csp.backend.invoice.submission.shared.SubmissionValidationError;
import ca.bc.gov.nrs.csp.backend.invoice.submission.shared.SubmissionValidationResult;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.StructuralValidationService;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.parser.SubmissionEnvelopeStripper;
import ca.bc.gov.nrs.csp.backend.security.ClientScope;
import ca.bc.gov.nrs.csp.backend.security.SecurityContextUtils;
import ca.bc.gov.nrs.csp.backend.util.validation.MessageType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.MessageSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import javax.xml.datatype.XMLGregorianCalendar;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.regex.Pattern;

/**
 * Each intake request checks the uploaded bytes before parsing. Only submit
 * can persist a submission, after a new scan and validation.
 *
 * <ul>
 *   <li>{@code POST /api/submissions/validate/structural} — format / ESF
 *       envelope / XSD schema.</li>
 *   <li>{@code POST /api/submissions/validate/business} — CSP business rules,
 *       applied after the caller's editable submission metadata is overlaid on
 *       the parsed document (so the form can re-validate an edited field).</li>
 *   <li>{@code POST /api/submissions/parse} — structural validation plus the
 *       parsed submission content used to populate the upload form.</li>
 *   <li>{@code POST /api/submissions/submit} — final validation and save.</li>
 * </ul>
 *
 * <p>Each returns 200 with {@code valid: true} on success, 422 with the
 * collected messages on failure, and 400 when the file part is missing or
 * unreadable. Business validation and submit return 403 for a client the caller
 * may not act for. The scanner returns a file-level refusal for a detection
 * (422) or an unavailable scan (503).
 */
@RestController
public class CspSubmissionController implements CspSubmissionApi {

    private static final Logger log = LoggerFactory.getLogger(CspSubmissionController.class);

    private static final String CODE_UPLOAD_MISSING = "UPLOAD_MISSING";
    private static final String CODE_UPLOAD_UNREADABLE = "UPLOAD_UNREADABLE";
    private static final String CODE_VALIDATION_ERROR = "VALIDATION_ERROR";
    private static final String CODE_INVOICES_REJECTED = "INVOICES_REJECTED";
    private static final String MSG_VALIDATION_ERROR =
            "Submission failed validation. No invoices from this file are saved.";
    private static final String CODE_CLIENT_NOT_AUTHORIZED = "CLIENT_NOT_AUTHORIZED";
    private static final String MSG_CLIENT_NOT_AUTHORIZED = "Submission client is not one of your forest clients";
    private static final String MSG_UPLOAD_MISSING = "Choose an XML file that is not empty.";
    private static final String MSG_UPLOAD_UNREADABLE = "uploaded file could not be read";
    private static final String LOG_UPLOAD_UNREADABLE = "Could not read uploaded submission file: failureType={}";
    private static final Pattern TELEPHONE_PATTERN = Pattern.compile("[0-9]{10}");

    private final SubmissionUpload submissionUpload;
    private final SubmissionValidationService validationService;
    private final SubmissionEnvelopeStripper envelopeStripper;
    private final CspSubmissionPersistenceService persistenceService;
    private final SubmitterResolver submitterResolver;
    private final MessageSource messageSource;

    public CspSubmissionController(SubmissionValidationService validationService,
            SubmissionEnvelopeStripper envelopeStripper,
            CspSubmissionPersistenceService persistenceService, SubmitterResolver submitterResolver,
            MessageSource messageSource, SubmissionUpload submissionUpload) {
        this.submissionUpload = submissionUpload;
        this.validationService = validationService;
        this.envelopeStripper = envelopeStripper;
        this.persistenceService = persistenceService;
        this.submitterResolver = submitterResolver;
        this.messageSource = messageSource;
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'submissionUpload')")
    public ResponseEntity<SubmissionValidationResponse> validateStructural(MultipartFile file) {
        return handle("structural", file, validationService::validateStructural);
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'submissionUpload')")
    public ResponseEntity<SubmissionValidationResponse> validateBusiness(MultipartFile file,
            String submissionClientNumber, String submissionClientLocnCode,
            String monthComplete, String sellerSubmission, String telephone) {
        // Do not log user-controlled values (e.g. the original filename) — they
        // can carry forged/injected log content. Log only safe, derived facts.
        log.info("POST /api/submissions/validate/business received file part: present={} size={}",
                file != null && !file.isEmpty(),
                file == null ? 0 : file.getSize());

        if (file == null || file.isEmpty()) {
            return ResponseEntity.badRequest().body(error(CODE_UPLOAD_MISSING, MSG_UPLOAD_MISSING));
        }

        byte[] xml;
        try {
            xml = submissionUpload.readXml(file);
        } catch (IOException e) {
            log.warn(LOG_UPLOAD_UNREADABLE, e.getClass().getSimpleName());
            return ResponseEntity.badRequest().body(error(CODE_UPLOAD_UNREADABLE, MSG_UPLOAD_UNREADABLE));
        }

        // Parse first (the rules operate on the tree), then overlay the user's
        // metadata edits so re-validation after a correction reflects what the
        // form now holds — the same tree the submit path validates and persists.
        StructuralValidationService.ValidationOutcome outcome = validationService.parse(xml);
        if (!outcome.result().valid() || outcome.submission() == null) {
            // Business rules cannot run on an unparseable document: report the
            // structural errors instead.
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(toResponse(outcome.result()));
        }

        CSPSubmissionType submission = (CSPSubmissionType) outcome.submission();
        applyMetadataEdits(submission, submissionClientNumber, submissionClientLocnCode,
                monthComplete, sellerSubmission);
        List<ValidationMessageResponse> scopeErrors = clientScopeErrors(submission);
        if (!scopeErrors.isEmpty()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(new SubmissionValidationResponse(
                    false, CODE_CLIENT_NOT_AUTHORIZED, MSG_CLIENT_NOT_AUTHORIZED, List.of(), List.of(), scopeErrors));
        }

        // The first preview sends no telephone, so check the one the file carries.
        String effectiveTelephone = telephone != null ? telephone : envelopeStripper.extractMetadata(xml).telephone();
        SubmissionValidationResult result =
                withTelephoneCheck(validationService.validateBusiness(submission), effectiveTelephone);
        HttpStatus status = result.valid() ? HttpStatus.OK : HttpStatus.UNPROCESSABLE_ENTITY;
        return ResponseEntity.status(status).body(toResponse(result));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'submissionUpload')")
    public ResponseEntity<SubmissionParseResponse> parse(MultipartFile file) {
        log.info("POST /api/submissions/parse received file part: present={} size={}",
                file != null && !file.isEmpty(),
                file == null ? 0 : file.getSize());

        if (file == null || file.isEmpty()) {
            return ResponseEntity.badRequest().body(
                    parseError(CODE_UPLOAD_MISSING, MSG_UPLOAD_MISSING));
        }

        byte[] xml;
        try {
            xml = submissionUpload.readXml(file);
        } catch (IOException e) {
            log.warn(LOG_UPLOAD_UNREADABLE, e.getClass().getSimpleName());
            return ResponseEntity.badRequest().body(
                    parseError(CODE_UPLOAD_UNREADABLE, MSG_UPLOAD_UNREADABLE));
        }

        StructuralValidationService.ValidationOutcome outcome = validationService.parse(xml);
        SubmissionValidationResult result = outcome.result();

        // Structural failure (or nothing parsed): return the structural errors and no content.
        if (!result.valid() || outcome.submission() == null) {
            List<ValidationMessageResponse> messages = result.errors().stream()
                    .map(this::toMessageResponse)
                    .toList();
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(
                    new SubmissionParseResponse(false, CODE_VALIDATION_ERROR,
                            "Submission failed structural validation", messages, null));
        }

        // Email/telephone live only in the ESF envelope (absent for a bare CSP body).
        SubmissionEnvelopeStripper.SubmissionMetadata metadata = envelopeStripper.extractMetadata(xml);
        SubmissionParseResponse.ParsedSubmission content =
                toParsedSubmission((CSPSubmissionType) outcome.submission(), metadata, outcome.sourceLines());
        return ResponseEntity.ok(new SubmissionParseResponse(
                true, "OK", "Submission parsed", List.of(), content));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'submissionUpload')")
    public ResponseEntity<SubmissionSubmitResponse> submit(MultipartFile file,
            String submissionClientNumber, String submissionClientLocnCode,
            String monthComplete, String sellerSubmission, String email, String telephone) {
        log.info("POST /api/submissions/submit received file part: present={} size={}",
                file != null && !file.isEmpty(),
                file == null ? 0 : file.getSize());

        if (file == null || file.isEmpty()) {
            return ResponseEntity.badRequest().body(
                    submitError(CODE_UPLOAD_MISSING, MSG_UPLOAD_MISSING));
        }

        byte[] xml;
        try {
            xml = submissionUpload.readXml(file);
        } catch (IOException e) {
            log.warn(LOG_UPLOAD_UNREADABLE, e.getClass().getSimpleName());
            return ResponseEntity.badRequest().body(
                    submitError(CODE_UPLOAD_UNREADABLE, MSG_UPLOAD_UNREADABLE));
        }

        // Parse once: the submission tree is what the user's edits are applied to, what
        // business validation checks, and what gets persisted — so validated == saved.
        StructuralValidationService.ValidationOutcome outcome = validationService.parse(xml);
        if (!outcome.result().valid() || outcome.submission() == null) {
            List<ValidationMessageResponse> messages = outcome.result().errors().stream()
                    .map(this::toMessageResponse)
                    .toList();
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(
                    new SubmissionSubmitResponse(false, CODE_VALIDATION_ERROR,
                            "Submission failed structural validation", null, null,
                            List.of(), List.of(), messages));
        }

        CSPSubmissionType submission = (CSPSubmissionType) outcome.submission();
        applyMetadataEdits(submission, submissionClientNumber, submissionClientLocnCode,
                monthComplete, sellerSubmission);
        List<ValidationMessageResponse> scopeErrors = clientScopeErrors(submission);
        if (!scopeErrors.isEmpty()) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(new SubmissionSubmitResponse(
                    false, CODE_CLIENT_NOT_AUTHORIZED, MSG_CLIENT_NOT_AUTHORIZED, null, null,
                    List.of(), List.of(), scopeErrors));
        }

        // Gate on business validation: only a fully accepted submission (no rejected
        // invoices) is persisted. Legacy saved the valid invoices of a mixed file; modern
        // refuses the whole file, so the verdict says nothing was saved, as the preview does.
        SubmissionValidationResult result = withTelephoneCheck(validationService.validateBusiness(submission), telephone);
        List<String> rejected = result.acceptance().rejected();
        if (!result.valid() || !rejected.isEmpty()) {
            List<ValidationMessageResponse> messages = result.errors().stream()
                    .map(this::toMessageResponse)
                    .toList();
            // Same precedence as the preview (toResponse): a failed result is VALIDATION_ERROR.
            boolean onlyInvoicesRejected = result.valid();
            String code = onlyInvoicesRejected ? CODE_INVOICES_REJECTED : CODE_VALIDATION_ERROR;
            String message = onlyInvoicesRejected ? invoicesRejectedMessage(result) : MSG_VALIDATION_ERROR;
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY).body(
                    new SubmissionSubmitResponse(false, code, message,
                            null, null, result.acceptance().accepted(), rejected, messages));
        }

        String submitterEmail = hasText(email) ? email.trim() : null;
        String submitterPhone = hasText(telephone) ? telephone.trim() : null;

        CspSubmissionPersistenceService.PersistedSubmission saved =
                persistenceService.persist(submission, submitterEmail, submitterPhone);
        // A warning can first appear here, for example after an earlier file in the same batch was saved.
        List<ValidationMessageResponse> warnings = result.errors().stream().map(this::toMessageResponse).toList();
        return ResponseEntity.ok(new SubmissionSubmitResponse(
                true, "OK", "Submission saved.", saved.cspSubmissionId(), saved.submissionNumber(),
                result.acceptance().accepted(), List.of(), warnings));
    }

    /**
     * Overlays the user's editable submission metadata onto the parsed tree. Only
     * non-blank fields override the parsed value; Email/Telephone live in the ESF
     * envelope (not this tree), so they are not applied here — {@code submit}
     * resolves and persists them separately. An out-of-range sellerSubmission
     * (schema allows only Y/N) is ignored, leaving the already-valid parsed value
     * in place.
     */
    private void applyMetadataEdits(CSPSubmissionType submission, String submissionClientNumber,
            String submissionClientLocnCode, String monthComplete, String sellerSubmission) {
        if (hasText(monthComplete)) {
            submission.setMonthComplete(monthComplete.trim());
        }
        CSPSubmitterType submitter = submission.getCSPSubmitter();
        if (submitter == null) {
            return;
        }
        if (hasText(submissionClientNumber)) {
            submitter.setSubmissionClientNumber(submissionClientNumber.trim());
        }
        if (hasText(submissionClientLocnCode)) {
            submitter.setSubmissionClientLocnCode(submissionClientLocnCode.trim());
        }
        if (hasText(sellerSubmission)) {
            String normalized = sellerSubmission.trim().toUpperCase(Locale.ROOT);
            if ("Y".equals(normalized) || "N".equals(normalized)) {
                submitter.setSellerSubmission(SellerSubmissionType.fromValue(normalized));
            }
        }
    }

    /**
     * The submission client and every invoice's submitting party must be in the caller's scope.
     * Checked before the business rules, which look up the submitting party's invoices.
     */
    private List<ValidationMessageResponse> clientScopeErrors(CSPSubmissionType submission) {
        ClientScope scope = SecurityContextUtils.currentClientScope();
        if (scope.isUnrestricted()) {
            return List.of();
        }
        CSPSubmitterType submitter = submission.getCSPSubmitter();
        String clientNumber = submitter == null ? null : submitter.getSubmissionClientNumber();
        List<SubmissionValidationError> refused = new ArrayList<>();
        if (!scope.permits(clientNumber)) {
            refused.add(new SubmissionValidationError("submission",
                    "submission.client.not.authorized.error", new Object[] {clientNumber}, Severity.ERROR));
        }
        if (submitter != null) {
            List<CSPInvoiceType> invoices = submission.getCSPInvoice();
            for (int i = 0; i < invoices.size(); i++) {
                CSPInvoiceType invoice = invoices.get(i);
                String partyClient = submitterResolver.resolve(submission, invoice).submitterClientNumber();
                if (!scope.permits(partyClient)) {
                    refused.add(new SubmissionValidationError(Locators.invoice(i, invoice.getInvoiceNumber()),
                            "invoice.submitter.client.not.authorized.error", new Object[] {partyClient},
                            Severity.ERROR));
                }
            }
        }
        if (refused.isEmpty()) {
            return List.of();
        }
        log.warn("Submission refused: {} client(s) on it are not the caller's forest clients", refused.size());
        return refused.stream().map(this::toMessageResponse).toList();
    }

    /**
     * Fails the verdict when the telephone is not blank and not 10 digits. Legacy ESF enforced
     * this schema rule (mof-simpleTypes.xsd TelephoneNumberType), and SUBMITTER_PHONE is VARCHAR2(10).
     */
    private static SubmissionValidationResult withTelephoneCheck(SubmissionValidationResult result, String telephone) {
        if (!hasText(telephone) || TELEPHONE_PATTERN.matcher(telephone.trim()).matches()) {
            return result;
        }
        List<SubmissionValidationError> errors = new ArrayList<>();
        errors.add(SubmissionValidationError.error(
                "submission", "submission.telephone.pattern.error", new Object[0]));
        errors.addAll(result.errors());
        return new SubmissionValidationResult(false, List.copyOf(errors), result.acceptance());
    }

    private static boolean hasText(String s) {
        return s != null && !s.isBlank();
    }

    /**
     * Maps the parsed JAXB tree onto the flat, form-friendly DTO. Invoices and
     * line items are flattened into parallel lists; each row carries its 1-based
     * positional index so the frontend can attach business-validation errors to
     * the exact invoice/line the locators reference.
     */
    private SubmissionParseResponse.ParsedSubmission toParsedSubmission(
            CSPSubmissionType submission, SubmissionEnvelopeStripper.SubmissionMetadata metadata,
            Map<String, Integer> sourceLines) {
        CSPSubmitterType submitter = submission.getCSPSubmitter();

        List<SubmissionParseResponse.ParsedInvoice> invoices = new ArrayList<>();
        List<SubmissionParseResponse.ParsedLineItem> lineItems = new ArrayList<>();

        List<CSPInvoiceType> parsedInvoices = submission.getCSPInvoice();
        for (int i = 0; i < parsedInvoices.size(); i++) {
            CSPInvoiceType invoice = parsedInvoices.get(i);
            int invoiceIndex = i + 1;

            invoices.add(toParsedInvoice(invoice, invoiceIndex));

            List<CSPLineItemType> lines = invoice.getCSPLineItem();
            for (int j = 0; j < lines.size(); j++) {
                lineItems.add(toParsedLineItem(invoice, lines.get(j), invoiceIndex, j + 1));
            }
        }

        return new SubmissionParseResponse.ParsedSubmission(
                metadata.email(),
                metadata.telephone(),
                submission.getMonthComplete(),
                submitter == null || submitter.getSellerSubmission() == null
                        ? null : submitter.getSellerSubmission().value(),
                submitter == null ? null : submitter.getSubmissionClientNumber(),
                submitter == null ? null : submitter.getSubmissionClientLocnCode(),
                invoices,
                lineItems, sourceLines);
    }

    /** Maps a single parsed invoice onto its form-friendly row. */
    private SubmissionParseResponse.ParsedInvoice toParsedInvoice(CSPInvoiceType invoice, int invoiceIndex) {
        CSPInvoiceDetailsType details = invoice.getCSPInvoiceDetails();
        return new SubmissionParseResponse.ParsedInvoice(
                invoiceIndex,
                invoice.getInvoiceNumber(),
                formatDate(invoice.getInvoiceDate()),
                invoice.getInvoiceType(),
                invoice.getSellerClientNumber(),
                invoice.getBuyerClientNumber(),
                details == null ? null : details.getMaturity(),
                details == null ? null : details.getLocationFOB(),
                details == null ? null : details.getTotalAmount(),
                details == null ? null : details.getTotalVolume(),
                details == null ? null : details.getTotalPieces(),
                // Supplementary detail fields — the party/reference fields live on the
                // invoice, the sort-code/source-document fields on its details block.
                invoice.getReplacesInvoiceNumbers(),
                invoice.getAdjustsInvoiceNumbers(),
                invoice.getSellerClientLocnCode(),
                invoice.getBuyerClientLocnCode(),
                invoice.getOtherPartyName(),
                invoice.getOtherPartyCity(),
                invoice.getOtherPartyProvState(),
                details == null ? null : details.getPrimarySortCode(),
                details == null ? null : details.getClientPrimarySortCode(),
                details == null ? null : details.getBoomNumbers(),
                details == null ? null : details.getTimberMarks(),
                details == null ? null : details.getWeighSlipNumbers(),
                details == null ? null : details.getSubmitterNotes());
    }

    /** Maps a single parsed line item onto its form-friendly row. */
    private SubmissionParseResponse.ParsedLineItem toParsedLineItem(
            CSPInvoiceType invoice, CSPLineItemType line, int invoiceIndex, int lineIndex) {
        return new SubmissionParseResponse.ParsedLineItem(
                invoiceIndex,
                lineIndex,
                invoice.getInvoiceNumber(),
                line.getSpecies(),
                line.getGrade(),
                line.getSecondarySortCode(),
                line.getClientSecondarySortCode(),
                line.getNumberOfPieces(),
                line.getVolume(),
                line.getPrice());
    }

    /** Renders an XSD date as ISO {@code yyyy-MM-dd}, or null when absent. */
    private static String formatDate(XMLGregorianCalendar date) {
        if (date == null) return null;
        return String.format("%04d-%02d-%02d", date.getYear(), date.getMonth(), date.getDay());
    }

    private SubmissionParseResponse parseError(String code, String message) {
        return new SubmissionParseResponse(false, code, message,
                List.of(new ValidationMessageResponse(code, null, MessageType.ERROR.name(), message)),
                null);
    }

    private SubmissionSubmitResponse submitError(String code, String message) {
        return new SubmissionSubmitResponse(false, code, message, null, null, List.of(), List.of(),
                List.of(new ValidationMessageResponse(code, null, MessageType.ERROR.name(), message)));
    }

    /**
     * Structural intake: validate the file part, read its bytes, run the
     * structural phase, and map the result onto the response envelope. The
     * business endpoint does not share this because it parses the document and
     * applies the user's metadata edits before validating.
     */
    private ResponseEntity<SubmissionValidationResponse> handle(
            String phase, MultipartFile file, Function<byte[], SubmissionValidationResult> validator) {
        // Do not log user-controlled values (e.g. the original filename) — they
        // can carry forged/injected log content. Log only safe, derived facts.
        log.info("POST /api/submissions/validate/{} received file part: present={} size={}",
                phase,
                file != null && !file.isEmpty(),
                file == null ? 0 : file.getSize());

        if (file == null || file.isEmpty()) {
            return ResponseEntity.badRequest().body(
                    error(CODE_UPLOAD_MISSING, MSG_UPLOAD_MISSING));
        }

        byte[] xml;
        try {
            xml = submissionUpload.readXml(file);
        } catch (IOException e) {
            log.warn(LOG_UPLOAD_UNREADABLE, e.getClass().getSimpleName());
            return ResponseEntity.badRequest().body(
                    error(CODE_UPLOAD_UNREADABLE, MSG_UPLOAD_UNREADABLE));
        }

        SubmissionValidationResult result = validator.apply(xml);
        HttpStatus status = result.valid() ? HttpStatus.OK : HttpStatus.UNPROCESSABLE_ENTITY;
        return ResponseEntity.status(status).body(toResponse(result));
    }

    /**
     * Maps a {@link SubmissionValidationResult} onto the app-consistent response
     * envelope. Each message's machine code lands in {@code messageKey}, its
     * locator (when present) in {@code args}, its severity in {@code type}, and
     * its text in {@code message}.
     */
    private SubmissionValidationResponse toResponse(SubmissionValidationResult result) {
        // Include all messages either way: a valid/partial result still carries the
        // rejected invoices' ERRORs (and any WARNINGs).
        List<ValidationMessageResponse> messages = result.errors().stream()
                .map(this::toMessageResponse)
                .toList();
        List<String> accepted = result.acceptance().accepted();
        List<String> rejected = result.acceptance().rejected();

        if (!result.valid()) {
            // Rejected outright: a submission-level error, or no invoice was accepted.
            return new SubmissionValidationResponse(
                    false, CODE_VALIDATION_ERROR, MSG_VALIDATION_ERROR,
                    accepted, rejected, messages);
        }
        if (!rejected.isEmpty()) {
            // Submit refuses the whole file when any invoice is rejected, so this must not read
            // as a partial save. HTTP stays 200 because the preview itself succeeded.
            return new SubmissionValidationResponse(
                    false, CODE_INVOICES_REJECTED, invoicesRejectedMessage(result),
                    accepted, rejected, messages);
        }
        // Fully accepted.
        return new SubmissionValidationResponse(
                true, "OK", "Submission is valid", accepted, rejected, messages);
    }

    // Shared by the preview and Submit so a mixed file gets the same verdict from both.
    private static String invoicesRejectedMessage(SubmissionValidationResult result) {
        int rejected = result.acceptance().rejected().size();
        int total = rejected + result.acceptance().accepted().size();
        return rejected + " of " + total + " invoice(s) have errors. No invoices from this file are saved."
                + " Correct the errors and upload the whole corrected file.";
    }

    private ValidationMessageResponse toMessageResponse(SubmissionValidationError err) {
        // Uniform format (refactor doc §3.5 Step C): every message is a key + its
        // template args. Resolve against messages.properties, prefixed with the
        // locator so multi-invoice submissions stay attributable; fall back to the
        // bare key when the bundle has no entry.
        String type = err.severity() == null ? MessageType.ERROR.name() : err.severity().name();
        // Trimmed because the shared line templates end with a channel-label slot
        // this channel deliberately leaves empty (its locator names the line
        // instead), which would otherwise leave the text ending in a space.
        Object[] args = err.args();
        if ("JAXB".equals(err.code()) || "XSD".equals(err.code())) {
            args = new Object[] {SubmissionXmlMessage.describe(args, messageSource)};
        }
        String key = "XML_PARSE".equals(err.code()) && args != null && args.length == 1
                ? "upload.xml.closingTag" : "upload." + err.code();
        String text = messageSource.getMessage(key, args, null, Locale.getDefault());
        if (text == null) {
            text = messageSource.getMessage(err.code(), args, err.code(), Locale.getDefault());
        }
        String message = err.path() == null ? text.trim() : err.path() + ": " + text.trim();
        return new ValidationMessageResponse(err.code(), args, type, message);
    }

    private SubmissionValidationResponse error(String code, String message) {
        return new SubmissionValidationResponse(false, code, message,
                List.of(), List.of(),
                List.of(new ValidationMessageResponse(code, null, MessageType.ERROR.name(), message)));
    }
}
