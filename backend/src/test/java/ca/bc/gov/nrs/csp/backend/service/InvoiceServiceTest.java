package ca.bc.gov.nrs.csp.backend.service;

import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.ChangeStatusRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.CreateInvoiceRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.InvoiceDetails;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.InvoiceResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.InvoiceSummaryExportRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.InvoiceSummaryExportRequest.GroupSummaryExportRow;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.InvoiceSummaryExportRequest.LineItemExportRow;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.LineItem;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.LineItemGroupUpdateRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.LineItemRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.UpdateInvoiceRequest;
import ca.bc.gov.nrs.csp.backend.exception.BadRequestException;
import ca.bc.gov.nrs.csp.backend.exception.ConflictException;
import ca.bc.gov.nrs.csp.backend.exception.ResourceNotFoundException;
import ca.bc.gov.nrs.csp.backend.exception.ValidationException;
import ca.bc.gov.nrs.csp.backend.repository.CspSubmissionRepository;
import ca.bc.gov.nrs.csp.backend.repository.InvoiceRepository;
import ca.bc.gov.nrs.csp.backend.repository.InvoiceRepository.LoadedInvoice;
import ca.bc.gov.nrs.csp.backend.repository.InvoiceRepository.SubmissionDecisions;
import ca.bc.gov.nrs.csp.backend.repository.LineItemRepository;
import ca.bc.gov.nrs.csp.backend.repository.LogSaleParticipantRepository;
import ca.bc.gov.nrs.csp.backend.service.mapper.InvoiceMapper;
import ca.bc.gov.nrs.csp.backend.service.model.ReportResult;
import ca.bc.gov.nrs.csp.backend.util.constants.ActionType;
import ca.bc.gov.nrs.csp.backend.util.constants.Roles;
import ca.bc.gov.nrs.csp.backend.util.validation.CommonValidation;
import ca.bc.gov.nrs.csp.backend.util.validation.MessageType;
import ca.bc.gov.nrs.csp.backend.util.validation.ValidationMessage;
import ca.bc.gov.nrs.csp.backend.util.validation.ValidationResult;
import ca.bc.gov.nrs.csp.backend.invoice.manual.InvoiceValidator;
import ca.bc.gov.nrs.csp.backend.invoice.manual.ManualInvoiceTotals;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.authorization.AuthorizationDeniedException;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.core.context.SecurityContextHolder;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.LocalDate;
import java.time.Month;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

/**
 * Unit tests for {@link InvoiceService}. The service is wrapped in a Mockito spy
 * so its package-private {@code newValidator()} factory can be stubbed to return
 * a mocked {@link InvoiceValidator} — this lets every test drive validation
 * pass/fail deterministically and focus on the service's orchestration of the
 * repositories, the price-conversion service, and the mapper.
 */
@ExtendWith(MockitoExtension.class)
class InvoiceServiceTest {

    @Mock InvoiceRepository invoiceRepo;
    @Mock LineItemRepository lineItemRepo;
    @Mock CspSubmissionRepository submissionRepo;
    @Mock LogSaleParticipantRepository participantRepo;
    @Mock CommonValidation commonValidation;
    @Mock PriceConversionService priceConversionService;
    @Mock InvoiceMapper mapper;

    InvoiceService service;
    InvoiceValidator validator;

    private static final InvoiceResponse SENTINEL = new InvoiceResponse(
            1L, 10L, 67890L, "INV-001", LocalDate.of(2026, Month.JANUARY, 15), "DFT", "SAL", "M", null, null, null,
            null, null, null, "1234", "00", "Seller", null, null, null, null, null, null, null,
            List.of(), List.of(), List.of(), null, null, null, null, "system", null, "v4",
            List.of(), List.of(), List.of());

    private static final ValidationResult VALID = new ValidationResult(List.of());
    private static final ValidationResult WITH_ERROR =
            new ValidationResult(List.of(new ValidationMessage("some.error", null, MessageType.ERROR)));
    private static final ValidationMessage A_WARNING =
            new ValidationMessage("a.warning", null, MessageType.WARNING);

    private static final String USER = "system";
    private static final String CURRENT_VERSION = "3.20261117140000.1.1";

    @BeforeEach
    void setUp() {
        loginWithRoles();

        service = spy(new InvoiceService(invoiceRepo, lineItemRepo, submissionRepo,
                participantRepo, commonValidation, priceConversionService, mapper, Clock.systemUTC()));
        validator = mock(InvoiceValidator.class);
        lenient().doReturn(validator).when(service).newValidator();

        lenient().when(validator.validate(any(), any(), anyBoolean(), any())).thenReturn(VALID);
        lenient().when(validator.validateForChangeStatus(any(), any(), any())).thenReturn(VALID);
        lenient().when(priceConversionService.apply(any(), any(), any()))
                .thenReturn(new PriceConversionService.Result(List.of(), List.of()));
        lenient().when(mapper.toResponse(any(), any(), any(), any(), any(), any(), any())).thenReturn(SENTINEL);
        lenient().when(lineItemRepo.findByInvoiceId(anyLong())).thenReturn(List.of());
        lenient().when(invoiceRepo.lockVersion(anyLong())).thenReturn(Optional.of(CURRENT_VERSION));
        lenient().when(invoiceRepo.lockVersionWithSubmissionInvoices(anyLong())).thenReturn(Optional.of(CURRENT_VERSION));
        lenient().when(invoiceRepo.countDecisionsByCspSubmissionId(anyLong())).thenReturn(new SubmissionDecisions(0, 0));
        lenient().when(lineItemRepo.findIdsByInvoiceId(anyLong())).thenReturn(List.of());
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    // ---------------- helpers ----------------

    private void loginWithRoles(String... roles) {
        SecurityContextHolder.getContext().setAuthentication(
                new UsernamePasswordAuthenticationToken(USER, null, AuthorityUtils.createAuthorityList(roles)));
    }

    private InvoiceDetails details(Long id, String status, String otherClientNum,
                                   String otherClientName, String submittedBy) {
        return details(id, status, otherClientNum, otherClientName, submittedBy, id == null ? null : "comments");
    }

    private InvoiceDetails details(Long id, String status, String otherClientNum,
                                   String otherClientName, String submittedBy, String reviewerNotes) {
        return new InvoiceDetails(
                id, "INV-001", LocalDate.of(2026, Month.JANUARY, 15), status, "SAL", "M", "FOB01", "SORT01", "SORT01",
                new BigDecimal("100.00"), 10, new BigDecimal("5.0"),
                "1234", "00", submittedBy, "1234", "00",
                otherClientNum, "00", otherClientName, "Nanaimo", "BC",
                List.of("B1"), List.of("T1"), List.of("W1"),
                null, null, reviewerNotes, null, "entryUser");
    }

    private InvoiceDetails draftDetails(Long id) {
        return details(id, "DFT", "5678", null, "Seller");
    }

    /**
     * A draft whose stored totals are the zeros a brand-new invoice is created
     * with — it has no line items yet at the moment it's saved.
     */
    private InvoiceDetails zeroTotalsDraft(Long id) {
        return ManualInvoiceTotals.withCalculatedTotals(draftDetails(id), List.of());
    }

    private LoadedInvoice loaded(InvoiceDetails d, Long submissionId, Long buyerPid, Long sellerPid) {
        return new LoadedInvoice(d, submissionId, buyerPid, sellerPid, submissionId, CURRENT_VERSION,
                d.submitterClientNum(), d.submitterLocation());
    }

    /**
     * A manually-entered invoice: {@code submissionNumber} is null, which is how
     * the service tells manual entry from an ESF submission.
     */
    private LoadedInvoice loadedManual(InvoiceDetails d, Long submissionId) {
        return new LoadedInvoice(d, submissionId, null, null, null, CURRENT_VERSION,
                d.submitterClientNum(), d.submitterLocation());
    }

    // A deletable invoice: manual draft with buyer and seller participant rows 50 and 60.
    private LoadedInvoice loadedManualWithParticipants() {
        InvoiceDetails d = draftDetails(1L);
        return new LoadedInvoice(d, 10L, 50L, 60L, null, CURRENT_VERSION, d.submitterClientNum(), d.submitterLocation());
    }

    private LineItem line(Long id, BigDecimal converted) {
        return new LineItem(id, 100L, "SORT01", "CS01", "FIR", "Fir", "G1",
                10, new BigDecimal("10.00"), new BigDecimal("5.0"), converted, new BigDecimal("100.00"));
    }

    // Same sort and species as line(), so the price alone decides whether it shares that group.
    private LineItem lineAtPrice(Long id, String price) {
        return new LineItem(id, 100L, "SORT01", "CS01", "FIR", "Fir", "G1",
                10, new BigDecimal(price), new BigDecimal("5.0"), null, new BigDecimal("100.00"));
    }

    // ===============================================================
    // getById
    // ===============================================================

    @Test
    void getById_notFound_throws() {
        given(invoiceRepo.findById(99L)).willReturn(Optional.empty());

        assertThatThrownBy(() -> service.getById(99L))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void getInvoiceNumber_returnsTheSavedNumber_withoutLoadingLinesOrValidating() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));

        assertThat(service.getInvoiceNumber(1L)).isEqualTo("INV-001");
        verifyNoInteractions(lineItemRepo, validator, mapper);
    }

    @Test
    void getInvoiceNumber_notFound_throws() {
        given(invoiceRepo.findById(99L)).willReturn(Optional.empty());

        assertThatThrownBy(() -> service.getInvoiceNumber(99L))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void getById_processing_mergesValidatorAndConversionWarnings() {
        InvoiceDetails d = details(1L, "PRO", "5678", null, "Seller");
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(d, 10L, null, null)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null)));
        given(validator.validate(any(), any(), anyBoolean(), eq(ActionType.OTHER)))
                .willReturn(new ValidationResult(List.of(A_WARNING)));
        given(priceConversionService.apply(any(), any(), any()))
                .willReturn(new PriceConversionService.Result(List.of(),
                        List.of(new ValidationMessage("conv.warning", null, MessageType.WARNING))));

        service.getById(1L);

        ArgumentCaptor<ValidationResult> captor = ArgumentCaptor.forClass(ValidationResult.class);
        verify(mapper).toResponse(any(), eq(10L), any(), any(), captor.capture(), any(), any());
        // Both the validator warning and the conversion warning must appear.
        assertThat(captor.getValue().warnings()).hasSize(2);
    }

    @Test
    void getById_returnsTheStoredEntryDate_notTheInvoiceDate() {
        InvoiceDetails d = draftDetails(1L);
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(d, 10L, null, null)));
        given(invoiceRepo.findEntryDate(1L)).willReturn(LocalDate.of(2026, 11, 27));

        service.getById(1L);

        verify(mapper).toResponse(any(), any(), any(), any(), any(), any(), eq(LocalDate.of(2026, 11, 27)));
    }

    @Test
    void getById_nonProcessing_skipsConversionCompletely() {
        InvoiceDetails d = draftDetails(1L);
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(d, 10L, null, null)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null)));

        service.getById(1L);

        // Conversion service must not be called at all for non-PROCESSING invoices.
        verify(priceConversionService, never()).apply(any(), any(), any());
        verify(lineItemRepo, never()).updateConvertedPrice(any(), any(), any());
    }

    @Test
    void getById_nonProcessing_doesNotSurfaceConversionWarnings() {
        // Conversion warnings (factor-not-found etc.) must only appear when the
        // invoice is PROCESSING; other statuses return only validator warnings.
        InvoiceDetails d = draftDetails(1L);
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(d, 10L, null, null)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of());
        given(validator.validate(any(), any(), anyBoolean(), any()))
                .willReturn(new ValidationResult(List.of(A_WARNING)));

        service.getById(1L);

        ArgumentCaptor<ValidationResult> captor = ArgumentCaptor.forClass(ValidationResult.class);
        verify(mapper).toResponse(any(), any(), any(), any(), captor.capture(), any(), any());
        // Only the validator warning — no conversion warnings injected.
        assertThat(captor.getValue().warnings()).containsExactly(A_WARNING);
    }

    @Test
    void getById_processing_returnsConversionPreviewWithoutWriting() {
        InvoiceDetails d = details(1L, "PRO", "5678", null, "Seller");
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(d, 10L, null, null)));
        List<LineItem> stored = List.of(line(1L, null));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(stored);
        LineItem converted = line(1L, new BigDecimal("9.99"));
        ValidationMessage conversionWarning = new ValidationMessage(
                "invoice.conversion.factor.not.found.error", null, MessageType.WARNING);
        given(priceConversionService.apply(stored, d.maturity(), d.invoiceDate()))
                .willReturn(new PriceConversionService.Result(List.of(converted), List.of(conversionWarning)));

        service.getById(1L);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<LineItem>> lines = ArgumentCaptor.forClass(List.class);
        ArgumentCaptor<ValidationResult> validation = ArgumentCaptor.forClass(ValidationResult.class);
        verify(mapper).toResponse(any(), eq(10L), any(), lines.capture(), validation.capture(), any(), any());
        assertThat(lines.getValue()).containsExactly(converted);
        assertThat(validation.getValue().warnings()).containsExactly(conversionWarning);
        verify(lineItemRepo, never()).updateConvertedPrice(any(), any(), any());
    }

    @Test
    void dataEntryCanReadProcessingInvoiceWithoutWritingConvertedPrices() {
        loginWithRoles(Roles.ENTRY);
        InvoiceDetails processing = details(1L, "PRO", "5678", null, "Seller");
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(processing, 10L, null, null)));

        assertThat(service.getById(1L)).isEqualTo(SENTINEL);
        verify(lineItemRepo, never()).updateConvertedPrice(any(), any(), any());
    }

    // ===============================================================
    // create
    // ===============================================================

    private CreateInvoiceRequest createRequest(boolean manual) {
        CreateInvoiceRequest req = mock(CreateInvoiceRequest.class);
        lenient().when(req.manual()).thenReturn(manual);
        lenient().when(req.lineItems()).thenReturn(List.of());
        return req;
    }

    @Test
    void create_validationError_throwsAndPersistsNothing() {
        CreateInvoiceRequest req = createRequest(true);
        given(mapper.toDetails(eq(req), anyString())).willReturn(draftDetails(null));
        given(mapper.toLineItems(any(), isNull(), any())).willReturn(List.of());
        given(validator.validate(any(), any(), anyBoolean(), eq(ActionType.SAVE))).willReturn(WITH_ERROR);

        assertThatThrownBy(() -> service.create(req)).isInstanceOf(ValidationException.class);
        verify(invoiceRepo, never()).insertInvoice(any(), any(), any(), any(), any(), any());
        verify(submissionRepo, never()).insertSubmission(any(), any(), any(), any());
    }

    @ParameterizedTest
    @ValueSource(strings = {Roles.APPROVE, Roles.ENTRY})
    void create_manual_insertsLobbySubmissionAndPersistsEverything(String role) {
        loginWithRoles(role);
        CreateInvoiceRequest req = createRequest(true);
        // Registered other party (otherClientNum set) → no participant insert.
        String reviewerNotes = "Reviewer note";
        given(mapper.toDetails(eq(req), anyString()))
                .willReturn(details(null, "DFT", "5678", null, "Seller", reviewerNotes));
        given(mapper.toLineItems(any(), isNull(), any())).willReturn(List.of(line(null, null)));
        given(submissionRepo.insertSubmission(any(), any(), eq("LOB"), any())).willReturn(77L);
        given(invoiceRepo.insertInvoice(any(), eq(77L), eq("DFT"), isNull(), isNull(), any())).willReturn(500L);

        service.create(req);

        verify(submissionRepo).insertSubmission("1234", "00", "LOB", USER);
        ArgumentCaptor<InvoiceDetails> saved = ArgumentCaptor.forClass(InvoiceDetails.class);
        verify(invoiceRepo).insertInvoice(saved.capture(), eq(77L), eq("DFT"), isNull(), isNull(), eq(USER));
        assertThat(saved.getValue().reviewComments()).isEqualTo(Roles.ENTRY.equals(role) ? null : reviewerNotes);
        verify(lineItemRepo).insertLineItem(eq(500L), any(), eq(USER));
        verify(invoiceRepo, times(3)).replaceLogSources(eq(500L), any(), any(), eq(USER));
        verify(invoiceRepo, times(2)).replaceRelatedInvoices(eq(500L), any(), any(), any(), any(), eq(USER));
        verify(participantRepo, never()).findOrInsert(any(), any(), any(), any());
    }

    @Test
    void create_manual_savesTheTotalsCalculatedFromTheLineItems() {
        // On manual entry the request's totals are advisory — the invoice screen
        // shows them as read-only sums of the line items — so what gets stored
        // is calculated from the lines, not copied from the request.
        CreateInvoiceRequest req = createRequest(true);
        given(mapper.toDetails(eq(req), anyString())).willReturn(details(null, "DFT", "5678", null, "Seller"));
        given(mapper.toLineItems(any(), isNull(), any())).willReturn(List.of(line(null, null), line(null, null)));
        given(submissionRepo.insertSubmission(any(), any(), any(), any())).willReturn(77L);
        given(invoiceRepo.insertInvoice(any(), any(), any(), any(), any(), any())).willReturn(500L);

        service.create(req);

        ArgumentCaptor<InvoiceDetails> captor = ArgumentCaptor.forClass(InvoiceDetails.class);
        verify(invoiceRepo).insertInvoice(captor.capture(), any(), any(), any(), any(), any());
        // The details fixture claims $100.00 / 10 pieces / 5.0 m³; the two lines
        // (10 pieces, 5.0 m³ @ $10.00 each) calculate to $100.00 / 20 / 10.0.
        assertThat(captor.getValue().totalAmt()).isEqualByComparingTo("100.00");
        assertThat(captor.getValue().totalPieces()).isEqualTo(20);
        assertThat(captor.getValue().totalVol()).isEqualByComparingTo("10.0");
    }

    @Test
    void create_nonManual_keepsTheTotalsTheRequestSubmitted() {
        // request.manual() == false means an ESF payload: its totals are the
        // client's own and must reach the row untouched.
        CreateInvoiceRequest req = createRequest(false);
        given(mapper.toDetails(eq(req), anyString())).willReturn(details(null, "DFT", "5678", null, "Seller"));
        given(mapper.toLineItems(any(), isNull(), any())).willReturn(List.of(line(null, null), line(null, null)));
        given(submissionRepo.insertSubmission(any(), any(), any(), any())).willReturn(77L);
        given(invoiceRepo.insertInvoice(any(), any(), any(), any(), any(), any())).willReturn(500L);

        service.create(req);

        ArgumentCaptor<InvoiceDetails> captor = ArgumentCaptor.forClass(InvoiceDetails.class);
        verify(invoiceRepo).insertInvoice(captor.capture(), any(), any(), any(), any(), any());
        // The details fixture's own $100.00 / 10 pieces / 5.0 m³ survive, even
        // though the two lines calculate to $100.00 / 20 pieces / 10.0 m³.
        assertThat(captor.getValue().totalAmt()).isEqualByComparingTo("100.00");
        assertThat(captor.getValue().totalPieces()).isEqualTo(10);
        assertThat(captor.getValue().totalVol()).isEqualByComparingTo("5.0");
    }

    @Test
    void create_nonManual_insertsInboxSubmission() {
        CreateInvoiceRequest req = createRequest(false);
        given(mapper.toDetails(eq(req), anyString())).willReturn(details(null, "DFT", "5678", null, "Seller"));
        given(mapper.toLineItems(any(), isNull(), any())).willReturn(List.of());
        given(submissionRepo.insertSubmission(any(), any(), eq("INB"), any())).willReturn(77L);
        given(invoiceRepo.insertInvoice(any(), any(), any(), any(), any(), any())).willReturn(500L);

        service.create(req);

        verify(submissionRepo).insertSubmission("1234", "00", "INB", USER);
    }

    @Test
    void dataEntryCannotCreateElectronicInvoices() {
        loginWithRoles(Roles.ENTRY);
        assertThatThrownBy(() -> service.create(createRequest(false)))
                .isInstanceOf(AuthorizationDeniedException.class);
        verify(submissionRepo, never()).insertSubmission(any(), any(), any(), any());
    }

    @Test
    void create_manualOtherPartyAsBuyer_insertsParticipantIntoBuyerSlot() {
        CreateInvoiceRequest req = createRequest(true);
        // No client number + a name + submittedBy Seller → manual other party in the BUYER slot.
        given(mapper.toDetails(eq(req), anyString())).willReturn(details(null, "DFT", null, "ABC Logging", "Seller"));
        given(mapper.toLineItems(any(), isNull(), any())).willReturn(List.of());
        given(submissionRepo.insertSubmission(any(), any(), any(), any())).willReturn(77L);
        given(participantRepo.findOrInsert(eq("ABC Logging"), any(), any(), any())).willReturn(900L);
        given(invoiceRepo.insertInvoice(any(), any(), any(), any(), any(), any())).willReturn(500L);

        service.create(req);

        verify(participantRepo).findOrInsert("ABC Logging", "Nanaimo", "BC", USER);
        verify(invoiceRepo).insertInvoice(any(), eq(77L), eq("DFT"), eq(900L), isNull(), eq(USER));
    }

    @Test
    void create_manualOtherPartyAsSeller_insertsParticipantIntoSellerSlot() {
        CreateInvoiceRequest req = createRequest(true);
        // submittedBy Buyer → the other party is the seller (seller slot).
        given(mapper.toDetails(eq(req), anyString())).willReturn(details(null, "DFT", null, "ABC Logging", "Buyer"));
        given(mapper.toLineItems(any(), isNull(), any())).willReturn(List.of());
        given(submissionRepo.insertSubmission(any(), any(), any(), any())).willReturn(77L);
        given(participantRepo.findOrInsert(any(), any(), any(), any())).willReturn(900L);
        given(invoiceRepo.insertInvoice(any(), any(), any(), any(), any(), any())).willReturn(500L);

        service.create(req);

        verify(invoiceRepo).insertInvoice(any(), eq(77L), eq("DFT"), isNull(), eq(900L), eq(USER));
    }

    // ===============================================================
    // update
    // ===============================================================

    private UpdateInvoiceRequest updateRequest() {
        UpdateInvoiceRequest req = mock(UpdateInvoiceRequest.class);
        lenient().when(req.manual()).thenReturn(true);
        lenient().when(req.lineItems()).thenReturn(List.of());
        return req;
    }

    // A Submit form that carries the stored draft unchanged.
    private UpdateInvoiceRequest submitForm() {
        UpdateInvoiceRequest req = updateRequest();
        lenient().when(mapper.toDetails(eq(req), any(), any(), any())).thenReturn(draftDetails(1L));
        lenient().when(mapper.toLineItems(any(), any(), any())).thenReturn(List.of());
        return req;
    }

    @ParameterizedTest
    @CsvSource({"DFT, true", "PRO, false", "APP, false"})
    void dataEntryWritesRequireAnEditableManualInvoice(String status, boolean electronic) {
        loginWithRoles(Roles.ENTRY);
        InvoiceDetails invoice = details(1L, status, "5678", null, "Seller");
        LoadedInvoice loadedInvoice = electronic ? loaded(invoice, 10L, null, null) : loadedManual(invoice, 10L);
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedInvoice));
        Class<? extends RuntimeException> expectedError = electronic
                ? AuthorizationDeniedException.class : ConflictException.class;

        assertThatThrownBy(() -> service.update(1L, CURRENT_VERSION, updateRequest())).isInstanceOf(expectedError);
        assertThatThrownBy(() -> service.submit(1L, CURRENT_VERSION, submitForm())).isInstanceOf(expectedError);
        assertThatThrownBy(() -> service.addLineItem(1L, CURRENT_VERSION, lineItemRequest())).isInstanceOf(expectedError);
        assertThatThrownBy(() -> service.updateLineItem(1L, 2L, CURRENT_VERSION, lineItemRequest()))
                .isInstanceOf(expectedError);
        assertThatThrownBy(() -> service.deleteLineItem(1L, 2L, CURRENT_VERSION)).isInstanceOf(expectedError);
        assertThatThrownBy(() -> service.updateLineItemGroup(1L, CURRENT_VERSION,
                new LineItemGroupUpdateRequest(List.of(2L), "SORT02", "CED"))).isInstanceOf(expectedError);
        assertThatThrownBy(() -> service.deleteLineItemGroup(1L, CURRENT_VERSION, List.of(2L)))
                .isInstanceOf(expectedError);
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
        verify(invoiceRepo, never()).incrementRevisionCount(any(), any());
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "Original\r\nnotes", "Different notes"})
    void dataEntryPreservesStoredReviewerNotesWhenUpdatingAnUnapprovedInvoice(String requestedNotes) {
        loginWithRoles(Roles.ENTRY);
        UpdateInvoiceRequest request = updateRequest();
        InvoiceDetails existing = details(1L, "UNA", "5678", null, "Seller", "Original\nnotes");
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(existing, 10L)));
        given(mapper.toDetails(request, 1L, "DFT", existing.entryUserID()))
                .willReturn(details(1L, "DFT", "5678", null, "Seller", requestedNotes));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());

        service.update(1L, CURRENT_VERSION, request);

        ArgumentCaptor<InvoiceDetails> saved = ArgumentCaptor.forClass(InvoiceDetails.class);
        verify(invoiceRepo).updateInvoice(eq(1L), saved.capture(), eq("DFT"), any(), any(), eq(USER));
        assertThat(saved.getValue().reviewComments()).isEqualTo(existing.reviewComments());
    }

    @Test
    void update_notFound_throws() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(99L)).willReturn(Optional.empty());
        assertThatThrownBy(() -> service.update(99L, CURRENT_VERSION, req))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @ParameterizedTest
    @ValueSource(strings = {"APP", "REJ", "CAN"})
    void update_nonEditableStatus_throwsConflict(String status) {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, status, "5678", null, "Seller"), 10L, null, null)));
        assertThatThrownBy(() -> service.update(1L, CURRENT_VERSION, req))
                .isInstanceOf(ConflictException.class);
    }

    @Test
    void update_persistsConvertedPricesAndSurfacesConversionWarnings() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());
        LineItem converted = line(1L, new BigDecimal("12.34"));
        given(priceConversionService.apply(any(), any(), any()))
                .willReturn(new PriceConversionService.Result(List.of(converted), List.of(A_WARNING)));

        service.update(1L, CURRENT_VERSION, req);

        verify(lineItemRepo).updateConvertedPrice(1L, new BigDecimal("12.34"), USER);
        ArgumentCaptor<ValidationResult> captor = ArgumentCaptor.forClass(ValidationResult.class);
        verify(mapper).toResponse(any(), eq(10L), any(), any(), captor.capture(), any(), any());
        assertThat(captor.getValue().warnings()).contains(A_WARNING);
    }

    @Test
    void update_validationError_throws() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());
        given(validator.validate(any(), any(), anyBoolean(), eq(ActionType.SAVE))).willReturn(WITH_ERROR);

        assertThatThrownBy(() -> service.update(1L, CURRENT_VERSION, req)).isInstanceOf(ValidationException.class);
        verify(invoiceRepo, never()).updateInvoice(any(), any(), any(), any(), any(), any());
    }

    @Test
    void update_success_reconcilesLinesAndRevertsSubmissionToLobby() {
        UpdateInvoiceRequest req = updateRequest();
        // No manual other party, no existing participant rows.
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        // Incoming: one existing line (id 1, updated) + one new line (null id). Existing on db: 1 and 2.
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of(line(1L, null), line(null, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(1L, 2L));

        service.update(1L, CURRENT_VERSION, req);

        verify(invoiceRepo).updateInvoice(eq(1L), any(), eq("DFT"), isNull(), isNull(), eq(USER));
        verify(lineItemRepo).updateLineItem(eq(1L), any(), eq(USER)); // existing line updated
        verify(lineItemRepo).insertLineItem(eq(1L), any(), eq(USER)); // new line inserted
        verify(lineItemRepo).auditAndDeleteLineItem(2L, USER);         // dropped line audited, then deleted
        verify(submissionRepo).updateSubmissionStatus(10L, "LOB", USER);
    }

    @Test
    void update_auditsEveryDroppedLineAndKeepsTheRetainedOne() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of(line(2L, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(1L, 2L, 3L));

        service.update(1L, CURRENT_VERSION, req);

        verify(lineItemRepo).auditAndDeleteLineItem(1L, USER);
        verify(lineItemRepo).auditAndDeleteLineItem(3L, USER);
        verify(lineItemRepo, never()).auditAndDeleteLineItem(eq(2L), any());
    }

    @Test
    void update_keepsALineAddedAfterTheVersionCheck() {
        // Legacy CSP's line adds don't lock the header, so line 3 can commit after the check passes.
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of(line(1L, null)));
        AtomicBoolean versionChecked = new AtomicBoolean();
        given(invoiceRepo.lockVersionWithSubmissionInvoices(1L)).willAnswer(invocation -> {
            versionChecked.set(true);
            return Optional.of(CURRENT_VERSION);
        });
        given(lineItemRepo.findIdsByInvoiceId(1L))
                .willAnswer(invocation -> versionChecked.get() ? List.of(1L, 3L) : List.of(1L));

        service.update(1L, CURRENT_VERSION, req);

        verify(lineItemRepo).updateLineItem(eq(1L), any(), eq(USER));
        verify(lineItemRepo, never()).auditAndDeleteLineItem(anyLong(), any());
    }

    // An electronic invoice declaring $510 with $500 in lines keeps $510 through a note-only save.
    @Test
    void update_electronicInvoice_keepsTheDeclaredTotalsWhateverTheRequestSends() {
        UpdateInvoiceRequest req = updateRequest();
        InvoiceDetails declared = details(1L, "DFT", "5678", null, "Seller");
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(declared, 10L, null, null)));
        InvoiceDetails sent = ManualInvoiceTotals.withCalculatedTotals(draftDetails(1L), List.of());
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(sent);
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of(line(1L, null)));
        // Even a request claiming to be manual can't recalculate an electronic invoice's totals.
        given(req.manual()).willReturn(true);

        service.update(1L, CURRENT_VERSION, req);

        ArgumentCaptor<InvoiceDetails> saved = ArgumentCaptor.forClass(InvoiceDetails.class);
        verify(invoiceRepo).updateInvoice(eq(1L), saved.capture(), eq("DFT"), any(), any(), eq(USER));
        assertThat(saved.getValue().totalAmt()).isEqualByComparingTo("100.00");
        assertThat(saved.getValue().totalPieces()).isEqualTo(10);
        assertThat(saved.getValue().totalVol()).isEqualByComparingTo("5.0");
    }

    @Test
    void update_manualInvoice_savesTheTotalsCalculatedFromTheLines() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        LineItem fiftyDollars = new LineItem(1L, 1L, "SORT01", "CS01", "FIR", "Fir", "G1",
                3, new BigDecimal("10.00"), new BigDecimal("5.0"), null, new BigDecimal("50.00"));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of(fiftyDollars));

        service.update(1L, CURRENT_VERSION, req);

        ArgumentCaptor<InvoiceDetails> saved = ArgumentCaptor.forClass(InvoiceDetails.class);
        verify(invoiceRepo).updateInvoice(eq(1L), saved.capture(), eq("DFT"), any(), any(), eq(USER));
        assertThat(saved.getValue().totalAmt()).isEqualByComparingTo("50.00");
        assertThat(saved.getValue().totalPieces()).isEqualTo(3);
    }

    private InvoiceDetails withSubmitter(InvoiceDetails d, String clientNumber, String location) {
        return new InvoiceDetails(d.invID(), d.invNumber(), d.invoiceDate(), d.invStatus(), d.invType(), d.maturity(),
                d.fobCode(), d.primarySortCode(), d.clientPrimarySortCode(), d.totalAmt(), d.totalPieces(), d.totalVol(),
                clientNumber, location, d.submittedBy(), clientNumber, location,
                d.otherClientNum(), d.otherClientLocation(), d.otherClientName(), d.otherClientCity(),
                d.otherClientProvState(), d.boomNumbers(), d.timberMarks(), d.weightSlips(), d.replaceInvNum(),
                d.adjustInvNum(), d.reviewComments(), d.submitComments(), d.entryUserID());
    }

    // Search and History read the submitter from the parent submission. Like legacy submitOrSaveInv, a correction
    // moves the whole parent, whether it is manual or electronic, and whatever other invoices it holds.
    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void update_correctedSubmitter_movesTheWholeSubmission(boolean electronic) {
        UpdateInvoiceRequest req = updateRequest();
        LoadedInvoice existing = electronic ? loaded(draftDetails(1L), 10L, null, null) : loadedManual(draftDetails(1L), 10L);
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(existing));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(withSubmitter(draftDetails(1L), "4321", "01"));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());

        service.update(1L, CURRENT_VERSION, req);

        // Sibling rows lock before the submission row, as in Save and Submit, so a concurrent one can't deadlock.
        InOrder order = inOrder(submissionRepo, invoiceRepo);
        order.verify(invoiceRepo).incrementRevisionCountOfOtherInvoicesInSubmission(10L, 1L, USER);
        order.verify(submissionRepo).updateClient(10L, "4321", "01", USER);
        order.verify(invoiceRepo).updateInvoice(eq(1L), any(), eq("DFT"), any(), any(), eq(USER));
        verify(invoiceRepo, never()).countByCspSubmissionId(any());
    }

    // Legacy submitOrSaveInv compares the form's submitter with the submission's own client, not with what was
    // loaded. So after another invoice moved the submission, saving this one unchanged moves it back to this submitter.
    @Test
    void update_submissionClientDiffersFromTheUnchangedSubmitter_movesTheSubmissionToIt() {
        UpdateInvoiceRequest req = updateRequest();
        LoadedInvoice movedAway = new LoadedInvoice(draftDetails(1L), 10L, null, null, null, CURRENT_VERSION, "9999", "00");
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(movedAway));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());

        service.update(1L, CURRENT_VERSION, req);

        verify(submissionRepo).updateClient(10L, "1234", "00", USER);
        verify(invoiceRepo).incrementRevisionCountOfOtherInvoicesInSubmission(10L, 1L, USER);
    }

    @Test
    void update_unchangedSubmitter_leavesTheSubmissionClientAlone() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());

        service.update(1L, CURRENT_VERSION, req);

        verify(submissionRepo, never()).updateClient(any(), any(), any(), any());
        verify(invoiceRepo, never()).incrementRevisionCountOfOtherInvoicesInSubmission(any(), any(), any());
    }

    // Create always makes a submission; an invoice without one still saves, as nothing holds its submitter.
    @Test
    void update_correctedSubmitterWithNoSubmission_savesWithoutMovingAnything() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), null, null, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(withSubmitter(draftDetails(1L), "4321", "01"));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());

        service.update(1L, CURRENT_VERSION, req);

        verify(submissionRepo, never()).updateClient(any(), any(), any(), any());
        verify(invoiceRepo, never()).incrementRevisionCountOfOtherInvoicesInSubmission(any(), any(), any());
        verify(invoiceRepo).updateInvoice(eq(1L), any(), eq("DFT"), any(), any(), eq(USER));
    }

    // Legacy only moves a manual submission to the Lobby on save, so a saved upload stays in the Inbox.
    @Test
    void update_electronicInvoice_leavesItsSubmissionInTheInbox() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());

        service.update(1L, CURRENT_VERSION, req);

        verify(invoiceRepo).updateInvoice(eq(1L), any(), eq("DFT"), any(), any(), eq(USER));
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    @Test
    void update_noSubmission_doesNotTouchSubmissionStatus() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), null, null, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());

        service.update(1L, CURRENT_VERSION, req);

        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    @Test
    void update_registeredOtherParty_clearsBothParticipantSlots() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, 50L, 60L)));
        // Registered other party (otherClientNum set, no manual name).
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(details(1L, "DFT", "5678", null, "Seller"));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());

        service.update(1L, CURRENT_VERSION, req);

        verify(invoiceRepo).updateInvoice(eq(1L), any(), eq("DFT"), isNull(), isNull(), eq(USER));
        verify(participantRepo).deleteIfUnreferenced(50L);
        verify(participantRepo).deleteIfUnreferenced(60L);
    }

    // `create` inserts a csp_submission row for every manual invoice; deleting the invoice used to
    // leave it behind with nothing referencing it. Nothing surfaced the leak, because the Inbox
    // inner-joins invoices and so never shows an empty submission.
    @Test
    void delete_manualInvoice_removesTheNowEmptySubmission() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(invoiceRepo.countByCspSubmissionId(10L)).willReturn(0);

        service.delete(1L, CURRENT_VERSION);

        verify(submissionRepo).delete(10L);
    }

    // Duplicate can leave siblings on a manual submission. Removing the parent while any remain
    // would break the CLS_CSPS_FK foreign key and orphan those invoices instead.
    @Test
    void delete_manualInvoiceWithSiblingsLeft_keepsTheSubmission() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(invoiceRepo.countByCspSubmissionId(10L)).willReturn(1);

        service.delete(1L, CURRENT_VERSION);

        verify(submissionRepo, never()).delete(anyLong());
    }

    // Legacy refuses to delete an electronic (ESF) invoice. `loaded(...)` sets a non-null
    // submissionNumber, which is how the service tells them apart.
    @Test
    void delete_electronicInvoice_refusedBeforeAnyWrite() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, 50L, 60L)));

        assertThatThrownBy(() -> service.delete(1L, CURRENT_VERSION))
                .isInstanceOf(ConflictException.class)
                .hasMessage("Cannot delete an electronic invoice.");
        verify(invoiceRepo, never()).insertDeleteAudit(anyLong(), any());
        verify(lineItemRepo, never()).auditAndDeleteAllByInvoiceId(anyLong(), any());
        verify(invoiceRepo, never()).deleteInvoice(anyLong());
        verify(submissionRepo, never()).delete(anyLong());
    }

    @ParameterizedTest
    @ValueSource(strings = {"APP", "UNA", "REJ", "CAN"})
    void delete_statusTheUiDoesNotOfferDelete_refusedBeforeAnyWrite(String status) {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(
                loadedManual(details(1L, status, "5678", null, "Seller"), 10L)));

        assertThatThrownBy(() -> service.delete(1L, CURRENT_VERSION))
                .isInstanceOf(ConflictException.class)
                .hasMessage("Only draft or processing invoices can be deleted.");
        verify(invoiceRepo, never()).insertDeleteAudit(anyLong(), any());
        verify(lineItemRepo, never()).auditAndDeleteAllByInvoiceId(anyLong(), any());
        verify(invoiceRepo, never()).deleteInvoice(anyLong());
    }

    @ParameterizedTest
    @ValueSource(strings = {"DFT", "PRO"})
    void delete_draftOrProcessingManualInvoice_isDeleted(String status) {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(
                loadedManual(details(1L, status, "5678", null, "Seller"), 10L)));

        service.delete(1L, CURRENT_VERSION);

        verify(invoiceRepo).insertDeleteAudit(1L, USER);
        verify(invoiceRepo).deleteInvoice(1L);
    }

    // Legacy shares a participant across invoices, so an edit must relink this invoice, not change the row.
    @Test
    void update_editedOtherParty_relinksToAMatchingParticipantAndReleasesTheOldOne() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(
                loaded(details(1L, "DFT", null, "Old Name", "Seller"), 10L, 50L, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(details(1L, "DFT", null, "ABC Logging", "Seller"));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());
        given(participantRepo.findOrInsert("ABC Logging", "Nanaimo", "BC", USER)).willReturn(77L);

        service.update(1L, CURRENT_VERSION, req);

        InOrder order = inOrder(invoiceRepo, participantRepo);
        order.verify(invoiceRepo).updateInvoice(eq(1L), any(), eq("DFT"), eq(77L), isNull(), eq(USER));
        order.verify(participantRepo).deleteIfUnreferenced(50L);
    }

    @Test
    void update_unchangedOtherParty_keepsItsParticipant() {
        UpdateInvoiceRequest req = updateRequest();
        InvoiceDetails manualParty = details(1L, "DFT", null, "ABC Logging", "Seller");
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(manualParty, 10L, 50L, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(manualParty);
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());

        service.update(1L, CURRENT_VERSION, req);

        verify(invoiceRepo).updateInvoice(eq(1L), any(), eq("DFT"), eq(50L), isNull(), eq(USER));
        verify(participantRepo, never()).findOrInsert(any(), any(), any(), any());
        verify(participantRepo, never()).deleteIfUnreferenced(any());
    }

    @Test
    void update_manualOtherPartyMovedSlot_linksTheNewSlotAndReleasesTheOld() {
        UpdateInvoiceRequest req = updateRequest();
        // Existing seller participant 60; new state puts the manual party in the buyer slot.
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, 60L)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(details(1L, "DFT", null, "ABC Logging", "Seller"));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());
        given(participantRepo.findOrInsert(any(), any(), any(), any())).willReturn(99L);

        service.update(1L, CURRENT_VERSION, req);

        verify(participantRepo).findOrInsert(eq("ABC Logging"), any(), any(), eq(USER));
        verify(invoiceRepo).updateInvoice(eq(1L), any(), eq("DFT"), eq(99L), isNull(), eq(USER));
        verify(participantRepo).deleteIfUnreferenced(60L); // old seller row orphaned
    }

    // ===============================================================
    // replaces → cancel the replaced invoice
    // ===============================================================

    /** Stubs a create that resolves its "Replaces invoice number(s)" field to invoice 900. */
    private CreateInvoiceRequest createReplacing(String refType, Long... resolvedIds) {
        CreateInvoiceRequest req = createRequest(true);
        given(mapper.toDetails(eq(req), anyString())).willReturn(details(null, "DFT", "5678", null, "Seller"));
        given(mapper.toLineItems(any(), isNull(), any())).willReturn(List.of());
        given(submissionRepo.insertSubmission(any(), any(), any(), any())).willReturn(77L);
        given(invoiceRepo.insertInvoice(any(), any(), any(), any(), any(), any())).willReturn(500L);
        // Lenient: create resolves both relationship types, and only one of them is
        // stubbed here — the other legitimately falls through to the empty default.
        lenient().when(invoiceRepo.replaceRelatedInvoices(eq(500L), eq(refType), any(), any(), any(), any()))
                .thenReturn(List.of(resolvedIds));
        return req;
    }

    @Test
    void create_replacesProcessingInvoice_cancelsItAndClearsItsSubmission() {
        loginWithRoles(Roles.ENTRY, Roles.APPROVE);
        CreateInvoiceRequest req = createReplacing("REP", 900L);
        given(invoiceRepo.findById(900L))
                .willReturn(Optional.of(loaded(details(900L, "PRO", "5678", null, "Seller"), 20L, null, null)));

        service.create(req);

        verify(invoiceRepo).updateStatus(900L, "CAN", USER);
        // Submission 20 has no processing invoice left and none approved → it leaves the inbox.
        verify(submissionRepo).updateSubmissionStatus(20L, "REJ", USER);
    }

    @Test
    void create_replacesDraftInvoice_cancelsItButLeavesItsSubmissionInTheLobby() {
        loginWithRoles(Roles.ENTRY);
        CreateInvoiceRequest req = createReplacing("REP", 900L);
        given(invoiceRepo.findById(900L))
                .willReturn(Optional.of(loadedManual(draftDetails(900L), 20L)));

        service.create(req);

        verify(invoiceRepo).updateStatus(900L, "CAN", USER);
        verify(submissionRepo, never()).updateSubmissionStatus(eq(20L), any(), any());
    }

    @ParameterizedTest
    @CsvSource({"UNA, false", "PRO, false", "DFT, true", "APP, false"})
    void dataEntryCannotCreateAReplacementForAnOriginalOutsideItsWriteScope(String status, boolean electronic) {
        loginWithRoles(Roles.ENTRY, Roles.VIEW);
        CreateInvoiceRequest request = createReplacing("REP", 900L);
        InvoiceDetails original = details(900L, status, "5678", null, "Seller");
        LoadedInvoice loadedOriginal = electronic ? loaded(original, 20L, null, null) : loadedManual(original, 20L);
        given(invoiceRepo.findById(900L)).willReturn(Optional.of(loadedOriginal));

        assertThatThrownBy(() -> service.create(request)).isInstanceOf(ConflictException.class)
                .hasMessageContaining("Ask an approver to save the replacement");
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    @Test
    void create_replacesInvoice_locksItBeforeReadingItsStatus() {
        CreateInvoiceRequest req = createReplacing("REP", 900L);
        given(invoiceRepo.findById(900L))
                .willReturn(Optional.of(loaded(details(900L, "PRO", "5678", null, "Seller"), 20L, null, null)));

        service.create(req);

        InOrder order = inOrder(invoiceRepo);
        order.verify(invoiceRepo).lockVersion(900L);
        order.verify(invoiceRepo).findById(900L);
        order.verify(invoiceRepo).updateStatus(900L, "CAN", USER);
    }

    @Test
    void create_replacesMissingInvoice_skipsIt() {
        CreateInvoiceRequest req = createReplacing("REP", 900L);
        given(invoiceRepo.lockVersion(900L)).willReturn(Optional.empty());

        service.create(req);

        verify(invoiceRepo, never()).findById(900L);
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
    }

    @Test
    void create_replacesAlreadyCancelledInvoice_leavesItUntouched() {
        loginWithRoles(Roles.ENTRY);
        CreateInvoiceRequest req = createReplacing("REP", 900L);
        given(invoiceRepo.findById(900L))
                .willReturn(Optional.of(loaded(details(900L, "CAN", "5678", null, "Seller"), 20L, null, null)));

        service.create(req);

        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
    }

    @Test
    void create_replacesMultipleInvoices_cancelsEachOfThem() {
        CreateInvoiceRequest req = createReplacing("REP", 900L, 901L);
        given(invoiceRepo.findById(900L))
                .willReturn(Optional.of(loaded(details(900L, "PRO", "5678", null, "Seller"), 20L, null, null)));
        given(invoiceRepo.findById(901L))
                .willReturn(Optional.of(loaded(details(901L, "UNA", "5678", null, "Seller"), 21L, null, null)));

        service.create(req);

        verify(invoiceRepo).updateStatus(900L, "CAN", USER);
        verify(invoiceRepo).updateStatus(901L, "CAN", USER);
    }

    @Test
    void create_adjustsInvoice_doesNotCancelTheAdjustedInvoice() {
        // Only the REP relationship cancels; an adjusting invoice leaves its target alone.
        CreateInvoiceRequest req = createReplacing("ADJ", 900L);

        service.create(req);

        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
    }

    @Test
    void update_replacesUnapprovedInvoice_cancelsItAlongsideTheNormalSave() {
        loginWithRoles(Roles.APPROVE);
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());
        given(invoiceRepo.replaceRelatedInvoices(eq(1L), eq("REP"), any(), any(), any(), any()))
                .willReturn(List.of(900L));
        given(invoiceRepo.findById(900L))
                .willReturn(Optional.of(loadedManual(details(900L, "UNA", "5678", null, "Seller"), 20L)));

        service.update(1L, CURRENT_VERSION, req);

        verify(invoiceRepo).updateStatus(900L, "CAN", USER);
        verify(submissionRepo).updateSubmissionStatus(20L, "REJ", USER);
        // The saved invoice's own submission still reverts to the lobby.
        verify(submissionRepo).updateSubmissionStatus(10L, "LOB", USER);
    }

    @Test
    void dataEntryCannotSaveAReplacementForAnOriginalInProcessing() {
        loginWithRoles(Roles.ENTRY);
        UpdateInvoiceRequest request = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(mapper.toDetails(eq(request), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());
        given(invoiceRepo.replaceRelatedInvoices(eq(1L), eq("REP"), any(), any(), any(), any()))
                .willReturn(List.of(900L));
        given(invoiceRepo.findById(900L))
                .willReturn(Optional.of(loadedManual(details(900L, "PRO", "5678", null, "Seller"), 20L)));

        assertThatThrownBy(() -> service.update(1L, CURRENT_VERSION, request)).isInstanceOf(ConflictException.class);
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    @Test
    void update_replacesItself_doesNotCancelTheInvoiceBeingSaved() {
        // The validator rejects "replaces itself"; this guards the persistence path anyway.
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());
        given(invoiceRepo.replaceRelatedInvoices(eq(1L), eq("REP"), any(), any(), any(), any()))
                .willReturn(List.of(1L));

        service.update(1L, CURRENT_VERSION, req);

        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
    }

    // ===============================================================
    // delete
    // ===============================================================

    @Test
    void delete_notFound_throws() {
        given(invoiceRepo.findById(99L)).willReturn(Optional.empty());
        assertThatThrownBy(() -> service.delete(99L, CURRENT_VERSION)).isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void delete_writesDeleteAuditSnapshotsBeforeRemovingAnyRow() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManualWithParticipants()));

        service.delete(1L, CURRENT_VERSION);

        InOrder order = inOrder(invoiceRepo, lineItemRepo, participantRepo);
        order.verify(invoiceRepo).lockVersion(1L);
        order.verify(invoiceRepo).insertDeleteAudit(1L, USER);
        order.verify(lineItemRepo).auditAndDeleteAllByInvoiceId(1L, USER);
        order.verify(invoiceRepo).deleteAllLogSources(1L);
        order.verify(invoiceRepo).deleteInvoice(1L);
        order.verify(participantRepo).deleteIfUnreferenced(50L);
    }

    @Test
    void delete_success_removesChildrenInvoiceAndParticipants() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManualWithParticipants()));

        service.delete(1L, CURRENT_VERSION);

        verify(lineItemRepo).auditAndDeleteAllByInvoiceId(1L, USER);
        verify(invoiceRepo).deleteAllLogSources(1L);
        verify(invoiceRepo).deleteAllRelatedInvoiceRefs(1L);
        verify(invoiceRepo).deleteAllIncomingRelatedInvoiceRefs(1L);
        verify(invoiceRepo).deleteInvoice(1L);
        verify(participantRepo).deleteIfUnreferenced(50L);
        verify(participantRepo).deleteIfUnreferenced(60L);
    }

    // ===============================================================
    // submit
    // ===============================================================

    @Test
    void submit_notFound_throws() {
        given(invoiceRepo.findById(99L)).willReturn(Optional.empty());
        assertThatThrownBy(() -> service.submit(99L, CURRENT_VERSION, submitForm())).isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void submit_notDraftOrUnapproved_throwsConflict() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        assertThatThrownBy(() -> service.submit(1L, CURRENT_VERSION, submitForm())).isInstanceOf(ConflictException.class);
    }

    @Test
    void submit_validationError_throws() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(validator.validate(any(), any(), anyBoolean(), eq(ActionType.SUBMIT))).willReturn(WITH_ERROR);

        assertThatThrownBy(() -> service.submit(1L, CURRENT_VERSION, submitForm())).isInstanceOf(ValidationException.class);
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
    }

    @Test
    void submit_draft_persistsConvertedPricesStatusAndSurfacesWarnings() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null)));
        LineItem converted = line(1L, new BigDecimal("12.34"));
        given(priceConversionService.apply(any(), any(), any()))
                .willReturn(new PriceConversionService.Result(List.of(converted), List.of(A_WARNING)));

        service.submit(1L, CURRENT_VERSION, submitForm());

        verify(lineItemRepo).updateConvertedPrice(1L, new BigDecimal("12.34"), USER);
        verify(invoiceRepo).updateStatus(1L, "PRO", USER);
        verify(submissionRepo).updateSubmissionStatus(10L, "INB", USER);

        ArgumentCaptor<ValidationResult> captor = ArgumentCaptor.forClass(ValidationResult.class);
        verify(mapper).toResponse(any(), eq(10L), any(), any(), captor.capture(), any(), any());
        assertThat(captor.getValue().warnings()).contains(A_WARNING);
    }

    @Test
    void submit_unapprovedInvoice_isAllowed() {
        loginWithRoles(Roles.ENTRY);
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(details(1L, "UNA", "5678", null, "Seller"), 10L)));

        service.submit(1L, CURRENT_VERSION, submitForm());

        verify(invoiceRepo).updateStatus(1L, "PRO", USER);
    }

    // Legacy Submit saves the form on screen first, so an unsaved edit is what gets submitted.
    @Test
    void submit_withForm_validatesAndSavesTheFormBeforeSubmittingIt() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        InvoiceDetails edited = details(1L, "DFT", "9999", null, "Seller");
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(edited);
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of(line(1L, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(1L));

        service.submit(1L, CURRENT_VERSION, req);

        ArgumentCaptor<InvoiceDetails> validated = ArgumentCaptor.forClass(InvoiceDetails.class);
        verify(validator).validate(validated.capture(), any(), eq(true), eq(ActionType.SUBMIT));
        assertThat(validated.getValue().otherClientNum()).isEqualTo("9999");
        verify(validator, never()).validate(any(), any(), anyBoolean(), eq(ActionType.SAVE));
        InOrder order = inOrder(invoiceRepo, lineItemRepo);
        order.verify(invoiceRepo).updateInvoice(eq(1L), validated.capture(), eq("DFT"), any(), any(), eq(USER));
        order.verify(lineItemRepo).updateLineItem(eq(1L), any(), eq(USER));
        order.verify(invoiceRepo).updateStatus(1L, "PRO", USER);
        assertThat(validated.getValue().otherClientNum()).isEqualTo("9999");
        verify(submissionRepo).updateSubmissionStatus(10L, "INB", USER);
    }

    @Test
    void submit_withFormThatFailsValidation_writesNothing() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of());
        given(validator.validate(any(), any(), anyBoolean(), eq(ActionType.SUBMIT))).willReturn(WITH_ERROR);

        assertThatThrownBy(() -> service.submit(1L, CURRENT_VERSION, req)).isInstanceOf(ValidationException.class);
        verify(invoiceRepo, never()).updateInvoice(any(), any(), any(), any(), any(), any());
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
        verify(lineItemRepo, never()).auditAndDeleteLineItem(anyLong(), any());
    }

    // Save and Submit can move the submission, so they lock all its invoices; two corrections then queue, not deadlock.
    @Test
    void update_staleVersion_isCheckedUnderTheSubmissionWideLockAndWritesNothing() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.lockVersionWithSubmissionInvoices(1L)).willReturn(Optional.of("4.20261117150000.1.1"));

        assertThatThrownBy(() -> service.update(1L, CURRENT_VERSION, req)).isInstanceOf(ConflictException.class);
        verify(invoiceRepo, never()).lockVersion(any());
        verify(submissionRepo, never()).updateClient(any(), any(), any(), any());
        verify(invoiceRepo, never()).updateInvoice(any(), any(), any(), any(), any(), any());
    }

    @Test
    void submit_staleVersionWithForm_writesNothing() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.lockVersionWithSubmissionInvoices(1L)).willReturn(Optional.of("4.20261117150000.1.1"));

        assertThatThrownBy(() -> service.submit(1L, CURRENT_VERSION, req)).isInstanceOf(ConflictException.class);
        verify(invoiceRepo, never()).lockVersion(any());
        verify(invoiceRepo, never()).updateInvoice(any(), any(), any(), any(), any(), any());
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
    }

    // ===============================================================
    // line item groups — one version check, one transaction
    // ===============================================================

    private static final LineItemGroupUpdateRequest MOVE_GROUP =
            new LineItemGroupUpdateRequest(List.of(1L, 2L), "SORT02", "CED");

    @Test
    void updateLineItemGroup_validatesEveryMovedLineThenUpdatesThemAll() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null), line(2L, null), lineAtPrice(3L, "12.00")));

        service.updateLineItemGroup(1L, CURRENT_VERSION, MOVE_GROUP);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<LineItem>> validated = ArgumentCaptor.forClass(List.class);
        verify(validator).validate(any(), validated.capture(), eq(true), eq(ActionType.SAVE));
        assertThat(validated.getValue()).extracting(LineItem::secondSort).containsExactly("SORT02", "SORT02", "SORT01");
        assertThat(validated.getValue()).extracting(LineItem::species).containsExactly("CED", "CED", "FIR");
        ArgumentCaptor<LineItem> written = ArgumentCaptor.forClass(LineItem.class);
        verify(lineItemRepo).updateLineItem(eq(1L), written.capture(), eq(USER));
        verify(lineItemRepo).updateLineItem(eq(2L), any(), eq(USER));
        verify(lineItemRepo, never()).updateLineItem(eq(3L), any(), any());
        assertThat(written.getValue().amount()).isEqualByComparingTo("100.00");
        verify(invoiceRepo).incrementRevisionCount(1L, USER);
    }

    @Test
    void updateLineItemGroup_thatFailsValidation_writesNoLine() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null), line(2L, null)));
        given(validator.validate(any(), any(), anyBoolean(), eq(ActionType.SAVE))).willReturn(WITH_ERROR);

        assertThatThrownBy(() -> service.updateLineItemGroup(1L, CURRENT_VERSION, MOVE_GROUP))
                .isInstanceOf(ValidationException.class);
        verify(lineItemRepo, never()).updateLineItem(any(), any(), any());
        verify(invoiceRepo, never()).incrementRevisionCount(any(), any());
        verify(invoiceRepo, never()).updateTotals(any(), any(), any(), any(), any());
    }

    @Test
    void lineItemGroupChanges_fromAStaleVersion_writeNothing() {
        given(invoiceRepo.lockVersion(1L)).willReturn(Optional.of("4.20261117150000.2.2"));

        assertThatThrownBy(() -> service.updateLineItemGroup(1L, CURRENT_VERSION, MOVE_GROUP))
                .isInstanceOf(ConflictException.class);
        assertThatThrownBy(() -> service.deleteLineItemGroup(1L, CURRENT_VERSION, List.of(1L, 2L)))
                .isInstanceOf(ConflictException.class);
        verify(lineItemRepo, never()).updateLineItem(any(), any(), any());
        verify(lineItemRepo, never()).auditAndDeleteLineItem(any(), any());
        verify(invoiceRepo, never()).incrementRevisionCount(any(), any());
    }

    @Test
    void lineItemGroupChanges_withALineFromAnotherInvoice_writeNothing() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null)));

        assertThatThrownBy(() -> service.updateLineItemGroup(1L, CURRENT_VERSION, MOVE_GROUP))
                .isInstanceOf(ResourceNotFoundException.class);
        assertThatThrownBy(() -> service.deleteLineItemGroup(1L, CURRENT_VERSION, List.of(1L, 99L)))
                .isInstanceOf(ResourceNotFoundException.class);
        verify(lineItemRepo, never()).updateLineItem(any(), any(), any());
        verify(lineItemRepo, never()).auditAndDeleteLineItem(any(), any());
    }

    @Test
    void deleteLineItemGroup_auditsAndDeletesEveryLineThenRecalculatesTotals() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null), line(2L, null), lineAtPrice(3L, "12.00")));

        service.deleteLineItemGroup(1L, CURRENT_VERSION, List.of(1L, 2L));

        InOrder order = inOrder(lineItemRepo, invoiceRepo);
        order.verify(lineItemRepo).auditAndDeleteLineItem(1L, USER);
        order.verify(lineItemRepo).auditAndDeleteLineItem(2L, USER);
        order.verify(invoiceRepo).incrementRevisionCount(1L, USER);
        verify(lineItemRepo, never()).auditAndDeleteLineItem(eq(3L), any());
    }

    @Test
    void lineItemGroupChanges_forPartOfAGroup_areRefusedAndWriteNothing() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null), line(2L, null), line(3L, null)));

        assertThatThrownBy(() -> service.updateLineItemGroup(1L, CURRENT_VERSION, MOVE_GROUP))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> service.deleteLineItemGroup(1L, CURRENT_VERSION, List.of(1L, 2L)))
                .isInstanceOf(BadRequestException.class);
        verify(lineItemRepo, never()).updateLineItem(any(), any(), any());
        verify(lineItemRepo, never()).auditAndDeleteLineItem(any(), any());
        verify(invoiceRepo, never()).incrementRevisionCount(any(), any());
    }

    @Test
    void lineItemGroupChanges_spanningTwoGroups_areRefusedAndWriteNothing() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null), lineAtPrice(2L, "12.00")));

        assertThatThrownBy(() -> service.updateLineItemGroup(1L, CURRENT_VERSION, MOVE_GROUP))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> service.deleteLineItemGroup(1L, CURRENT_VERSION, List.of(1L, 2L)))
                .isInstanceOf(BadRequestException.class);
        verify(lineItemRepo, never()).updateLineItem(any(), any(), any());
        verify(lineItemRepo, never()).auditAndDeleteLineItem(any(), any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"APP", "REJ", "CAN"})
    void lineItemGroupChanges_forAWholeGroupOnADecidedInvoice_areAllowed(String status) {
        // The user kept legacy as coded: groups have no status guard, only the membership check.
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(details(1L, status, "5678", null, "Seller"), 10L)));
        // 10.0 and 10.00 are the same price, so lines 1 and 2 form one group.
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null), lineAtPrice(2L, "10.0"), lineAtPrice(3L, "12.00")));

        service.updateLineItemGroup(1L, CURRENT_VERSION, MOVE_GROUP);
        service.deleteLineItemGroup(1L, CURRENT_VERSION, List.of(2L, 1L));

        verify(lineItemRepo).updateLineItem(eq(1L), any(), eq(USER));
        verify(lineItemRepo).updateLineItem(eq(2L), any(), eq(USER));
        verify(lineItemRepo).auditAndDeleteLineItem(1L, USER);
        verify(lineItemRepo).auditAndDeleteLineItem(2L, USER);
        verify(lineItemRepo, never()).updateLineItem(eq(3L), any(), any());
        verify(lineItemRepo, never()).auditAndDeleteLineItem(eq(3L), any());
    }

    @Test
    void deleteLineItemGroup_withNoLines_isABadRequest() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));

        assertThatThrownBy(() -> service.deleteLineItemGroup(1L, CURRENT_VERSION, List.of()))
                .isInstanceOf(BadRequestException.class);
        verify(lineItemRepo, never()).auditAndDeleteLineItem(any(), any());
    }

    // ===============================================================
    // duplicate
    // ===============================================================

    @Test
    void duplicate_notFound_throws() {
        given(invoiceRepo.findById(99L)).willReturn(Optional.empty());
        assertThatThrownBy(() -> service.duplicate(99L)).isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void duplicate_locksTheSourceBeforeReadingItsStatus() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.insertInvoice(any(), eq(10L), eq("PRO"), any(), any(), any())).willReturn(600L);

        service.duplicate(1L);

        InOrder order = inOrder(invoiceRepo);
        order.verify(invoiceRepo).lockVersion(1L);
        order.verify(invoiceRepo).findById(1L);
        order.verify(invoiceRepo).insertInvoice(any(), eq(10L), eq("PRO"), any(), any(), any());
    }

    @Test
    void duplicate_sourceGoneBeforeTheLock_throwsNotFound() {
        given(invoiceRepo.lockVersion(99L)).willReturn(Optional.empty());

        assertThatThrownBy(() -> service.duplicate(99L)).isInstanceOf(ResourceNotFoundException.class);
        verify(invoiceRepo, never()).insertInvoice(any(), any(), any(), any(), any(), any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"APP", "REJ", "CAN"})
    void duplicate_ofADecidedInvoice_isRefusedBeforeAnyWrite(String status) {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, status, "5678", null, "Seller"), 10L, null, null)));

        assertThatThrownBy(() -> service.duplicate(1L)).isInstanceOf(ConflictException.class);
        verify(invoiceRepo, never()).insertInvoice(any(), any(), any(), any(), any(), any());
    }

    @Test
    void duplicate_ofProcessing_keepsTheCopyInProcessing() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.insertInvoice(any(), eq(10L), eq("PRO"), any(), any(), any())).willReturn(600L);

        service.duplicate(1L);

        verify(invoiceRepo).insertInvoice(any(), eq(10L), eq("PRO"), isNull(), isNull(), eq(USER));
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    @Test
    void duplicate_ofUnapproved_keepsUnapprovedAndStampsTheCopierAsUnapprover() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "UNA", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.insertInvoice(any(), eq(10L), eq("UNA"), any(), any(), any())).willReturn(600L);

        service.duplicate(1L);

        verify(invoiceRepo).insertInvoice(any(), eq(10L), eq("UNA"), isNull(), isNull(), eq(USER));
        verify(invoiceRepo).updateStatus(600L, "UNA", USER);
        verify(invoiceRepo, never()).updateStatus(eq(1L), any(), any());
    }

    @Test
    void duplicate_clonesUnderSameSubmissionAsNewDraft() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null), line(2L, null)));
        given(invoiceRepo.insertInvoice(any(), eq(10L), eq("DFT"), any(), any(), any())).willReturn(600L);

        service.duplicate(1L);

        // Re-uses the source submission id (10) and inserts as DRAFT.
        verify(invoiceRepo).insertInvoice(any(), eq(10L), eq("DFT"), isNull(), isNull(), eq(USER));
        // Both source lines re-inserted on the new invoice.
        verify(lineItemRepo, times(2)).insertLineItem(eq(600L), any(), eq(USER));
        // Response carries no validation result on a duplicate.
        verify(mapper).toResponse(any(), eq(10L), any(), any(), isNull(), any(), any());
        verify(submissionRepo, never()).insertSubmission(any(), any(), any(), any());
    }

    @Test
    void duplicate_copiesTheSourcesStoredLinksInsteadOfResolvingItsNumbersAgain() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.insertInvoice(any(), eq(10L), eq("PRO"), any(), any(), any())).willReturn(600L);

        service.duplicate(1L);

        verify(invoiceRepo).copyRelatedInvoices(1L, 600L, USER);
        verify(invoiceRepo, never()).replaceRelatedInvoices(any(), any(), any(), any(), any(), any());
    }

    @Test
    void changeStatus_approveACopy_cancelsOnlyItsStoredReplacedOriginalAndLeavesAdjustedOnesActive() {
        // Copy 600 holds the source's links: replaces 900, adjusts 950.
        given(invoiceRepo.findById(600L)).willReturn(Optional.of(loaded(details(600L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.findRelatedInvoiceIds(600L, "REP")).willReturn(List.of(900L));
        given(invoiceRepo.findById(900L)).willReturn(Optional.of(loaded(details(900L, "APP", "5678", null, "Seller"), 20L, null, null)));

        service.changeStatus(600L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        verify(invoiceRepo).updateStatus(600L, "APP", USER);
        verify(invoiceRepo).updateStatus(900L, "CAN", USER);
        verify(invoiceRepo, never()).updateStatus(eq(950L), any(), any());
        verify(invoiceRepo, never()).findRelatedInvoiceIds(600L, "ADJ");
        verify(invoiceRepo, never()).replaceRelatedInvoices(any(), any(), any(), any(), any(), any());
    }

    @Test
    void duplicate_withManualOtherParty_clonesParticipantRow() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "DFT", null, "ABC Logging", "Seller"), 10L, 50L, null)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of());
        given(participantRepo.insert(any(), any(), any(), any())).willReturn(900L);
        given(invoiceRepo.insertInvoice(any(), any(), any(), any(), any(), any())).willReturn(600L);

        service.duplicate(1L);

        verify(participantRepo).insert(eq("ABC Logging"), any(), any(), eq(USER));
        verify(invoiceRepo).insertInvoice(any(), eq(10L), eq("DFT"), eq(900L), isNull(), eq(USER));
    }

    // ===============================================================
    // changeStatus
    // ===============================================================

    @Test
    void changeStatus_nullRequest_throwsBadRequest() {
        assertThatThrownBy(() -> service.changeStatus(1L, CURRENT_VERSION, null)).isInstanceOf(BadRequestException.class);
    }

    @Test
    void changeStatus_nullStatus_throwsBadRequest() {
        ChangeStatusRequest req = new ChangeStatusRequest(null, "c");
        assertThatThrownBy(() -> service.changeStatus(1L, CURRENT_VERSION, req))
                .isInstanceOf(BadRequestException.class);
    }

    @Test
    void changeStatus_notFound_throws() {
        ChangeStatusRequest req = new ChangeStatusRequest("APP", null);
        given(invoiceRepo.findById(99L)).willReturn(Optional.empty());
        assertThatThrownBy(() -> service.changeStatus(99L, CURRENT_VERSION, req))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    // Omitting the comment must NOT bypass the must-have-changed rule. A null means "leave the
    // note alone", so the value handed to the validator has to be the STORED one -- validating
    // null would read as "" and differ from any non-blank note, letting the rule be side-stepped.
    @Test
    void changeStatus_nullComment_validatesAgainstTheStoredComment() {
        ChangeStatusRequest req = new ChangeStatusRequest("UNA", null);
        InvoiceDetails stored = details(1L, "APP", "5678", null, "Seller");
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(stored, 10L)));

        service.changeStatus(1L, CURRENT_VERSION, req);

        ArgumentCaptor<InvoiceDetails> captor = ArgumentCaptor.forClass(InvoiceDetails.class);
        verify(validator).validateForChangeStatus(captor.capture(), eq("UNA"), any());
        assertThat(captor.getValue().reviewComments()).isEqualTo(stored.reviewComments());
    }

    @Test
    void changeStatus_validationError_throws() {
        ChangeStatusRequest req = new ChangeStatusRequest("REJ", "bad");
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(validator.validateForChangeStatus(any(), any(), any())).willReturn(WITH_ERROR);

        assertThatThrownBy(() -> service.changeStatus(1L, CURRENT_VERSION, req))
                .isInstanceOf(ValidationException.class);
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
    }

    @Test
    void changeStatus_withComments_updatesReviewerNotesAndStatus() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(1, 0)); // a sibling is still undecided

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("REJ", "Rejecting this"));

        verify(invoiceRepo).updateReviewerNotes(1L, "Rejecting this", USER);
        verify(invoiceRepo).updateStatus(1L, "REJ", USER);
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    @Test
    void changeStatus_noComments_skipsReviewerNotesUpdate() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(1, 0));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        verify(invoiceRepo, never()).updateReviewerNotes(any(), any(), any());
        verify(invoiceRepo).updateStatus(1L, "APP", USER);
    }

    @Test
    void changeStatus_unapprove_neverChangesSubmission() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "APP", "5678", null, "Seller"), 10L, null, null)));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("UNA", "reopen"));

        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
        // UNA short-circuits before counting undecided invoices.
        verify(invoiceRepo, never()).countDecisionsByCspSubmissionId(any());
    }

    @Test
    void changeStatus_lastUndecidedWithApproved_movesSubmissionToComplete() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(0, 1));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        verify(submissionRepo).updateSubmissionStatus(10L, "COM", USER);
    }

    @ParameterizedTest
    @ValueSource(strings = {"APP", "REJ", "CAN"})
    void changeStatus_withAnUndecidedSibling_locksThenLeavesSubmissionOpen(String status) {
        // For example the second invoice of an upload still in Draft.
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(1, 0));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest(status, "reviewed"));

        InOrder order = inOrder(invoiceRepo, submissionRepo);
        order.verify(invoiceRepo).updateStatus(1L, status, USER);
        order.verify(submissionRepo).lockForUpdate(10L);
        order.verify(invoiceRepo).countDecisionsByCspSubmissionId(10L);
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    @Test
    void changeStatus_lastUndecidedNoneApproved_movesSubmissionToRejected() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(0, 0));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("REJ", "no good"));

        verify(submissionRepo).updateSubmissionStatus(10L, "REJ", USER);
    }

    @Test
    void changeStatus_nullSubmission_skipsCascade() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), null, null, null)));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        verify(invoiceRepo, never()).countDecisionsByCspSubmissionId(any());
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    // The same transitions the UI's Approve, Reject, Cancel and Unapprove buttons offer.
    @ParameterizedTest
    @CsvSource({"PRO,APP", "UNA,APP", "PRO,REJ", "UNA,REJ", "PRO,CAN", "UNA,CAN", "APP,UNA"})
    void changeStatus_allowedTransition_persistsTheNewStatus(String currentStatus, String targetStatus) {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, currentStatus, "5678", null, "Seller"), 10L, null, null)));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest(targetStatus, "reason"));

        verify(invoiceRepo).updateStatus(1L, targetStatus, USER);
    }

    @ParameterizedTest
    @CsvSource({
            "DFT,APP", "APP,APP", "REJ,APP", "CAN,APP",
            "DFT,REJ", "APP,REJ", "REJ,REJ", "CAN,REJ",
            "DFT,CAN", "APP,CAN", "REJ,CAN", "CAN,CAN",
            "DFT,UNA", "PRO,UNA", "UNA,UNA", "REJ,UNA", "CAN,UNA"})
    void changeStatus_disallowedTransition_throwsConflictBeforeAnyWrite(String currentStatus, String targetStatus) {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, currentStatus, "5678", null, "Seller"), 10L, null, null)));
        ChangeStatusRequest req = new ChangeStatusRequest(targetStatus, "reason");

        assertThatThrownBy(() -> service.changeStatus(1L, CURRENT_VERSION, req))
                .isInstanceOf(ConflictException.class)
                .hasMessageStartingWith("An invoice in status " + currentStatus + " cannot be changed to " + targetStatus + ".");
        verify(validator, never()).validateForChangeStatus(any(), any(), any());
        verify(invoiceRepo, never()).updateReviewerNotes(any(), any(), any());
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
    }

    @Test
    void changeStatus_approve_persistsConvertedPricesAfterTheLockAndBeforeTheStatusWrite() {
        InvoiceDetails d = details(1L, "PRO", "5678", null, "Seller");
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(d, 10L, null, null)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(1, 0));
        List<LineItem> stored = List.of(line(1L, null), line(2L, null));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(stored);
        given(priceConversionService.apply(stored, d.maturity(), d.invoiceDate()))
                .willReturn(new PriceConversionService.Result(
                        List.of(line(1L, new BigDecimal("12.34")), line(2L, BigDecimal.ZERO)), List.of()));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        InOrder order = inOrder(invoiceRepo, priceConversionService, lineItemRepo);
        order.verify(invoiceRepo).lockVersion(1L);
        order.verify(priceConversionService).apply(stored, d.maturity(), d.invoiceDate());
        order.verify(lineItemRepo).updateConvertedPrice(1L, new BigDecimal("12.34"), USER);
        order.verify(lineItemRepo).updateConvertedPrice(2L, BigDecimal.ZERO, USER);
        order.verify(invoiceRepo).updateStatus(1L, "APP", USER);
    }

    @Test
    void changeStatus_approveWithConversionError_isRefusedAndWritesNothing() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(1L, null)));
        Object[] args = { "O", "SORT01", "FIR", "G1", "2026-01-15" };
        given(priceConversionService.apply(any(), any(), any()))
                .willReturn(new PriceConversionService.Result(List.of(line(1L, null)), List.of(
                        new ValidationMessage("invoice.conversion.factor.not.found.error", args, MessageType.WARNING))));
        ChangeStatusRequest req = new ChangeStatusRequest("APP", "approving");

        assertThatThrownBy(() -> service.changeStatus(1L, CURRENT_VERSION, req))
                .isInstanceOfSatisfying(ValidationException.class, e -> assertThat(e.getResult().errors())
                        .containsExactly(new ValidationMessage(
                                "invoice.conversion.factor.not.found.error", args, MessageType.ERROR)));
        verify(lineItemRepo, never()).updateConvertedPrice(any(), any(), any());
        verify(invoiceRepo, never()).updateReviewerNotes(any(), any(), any());
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    @Test
    void changeStatus_approveValidationError_isRefusedBeforeConverting() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(validator.validateForChangeStatus(any(), any(), any())).willReturn(WITH_ERROR);
        ChangeStatusRequest req = new ChangeStatusRequest("APP", null);

        assertThatThrownBy(() -> service.changeStatus(1L, CURRENT_VERSION, req))
                .isInstanceOf(ValidationException.class);
        verify(priceConversionService, never()).apply(any(), any(), any());
        verify(lineItemRepo, never()).updateConvertedPrice(any(), any(), any());
    }

    @ParameterizedTest
    @CsvSource({"PRO,REJ", "PRO,CAN", "APP,UNA"})
    void changeStatus_nonApproval_doesNotConvert(String currentStatus, String status) {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, currentStatus, "5678", null, "Seller"), 10L, null, null)));
        lenient().when(invoiceRepo.countDecisionsByCspSubmissionId(10L)).thenReturn(new SubmissionDecisions(1, 0));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest(status, "reviewed"));

        verify(priceConversionService, never()).apply(any(), any(), any());
        verify(lineItemRepo, never()).updateConvertedPrice(any(), any(), any());
        verify(invoiceRepo).updateStatus(1L, status, USER);
        // Only Approve cancels what an invoice replaces.
        verify(invoiceRepo, never()).findRelatedInvoiceIds(any(), any());
    }

    @Test
    void changeStatus_approveUploadedReplacement_cancelsItsStoredOriginal() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.findRelatedInvoiceIds(1L, "REP")).willReturn(List.of(900L));
        given(invoiceRepo.findById(900L)).willReturn(Optional.of(loaded(details(900L, "PRO", "5678", null, "Seller"), 20L, null, null)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(1, 0));
        given(invoiceRepo.countDecisionsByCspSubmissionId(20L)).willReturn(new SubmissionDecisions(0, 0));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        InOrder order = inOrder(invoiceRepo);
        order.verify(invoiceRepo).updateStatus(1L, "APP", USER);
        order.verify(invoiceRepo).lockVersion(900L);
        order.verify(invoiceRepo).updateStatus(900L, "CAN", USER);
        // The original's upload had nothing else undecided, so it closes; the replacement's stays open.
        verify(submissionRepo).updateSubmissionStatus(20L, "REJ", USER);
        verify(submissionRepo, never()).updateSubmissionStatus(eq(10L), any(), any());
        verify(invoiceRepo, never()).findRelatedInvoiceIds(1L, "ADJ");
    }

    @Test
    void changeStatus_approveReplacementOfTwoOriginals_locksEveryInvoiceBeforeAnySubmission() {
        // Originals 900 and 901 share upload 20; the replacement sits in upload 30.
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 30L, null, null)));
        given(invoiceRepo.findRelatedInvoiceIds(1L, "REP")).willReturn(List.of(900L, 901L));
        given(invoiceRepo.findById(900L)).willReturn(Optional.of(loaded(details(900L, "PRO", "5678", null, "Seller"), 20L, null, null)));
        given(invoiceRepo.findById(901L)).willReturn(Optional.of(loaded(details(901L, "PRO", "5678", null, "Seller"), 20L, null, null)));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        InOrder order = inOrder(invoiceRepo, submissionRepo);
        order.verify(invoiceRepo).updateStatus(900L, "CAN", USER);
        order.verify(invoiceRepo).lockVersion(901L);
        order.verify(invoiceRepo).updateStatus(901L, "CAN", USER);
        order.verify(submissionRepo).lockForUpdate(20L);
        order.verify(submissionRepo).lockForUpdate(30L);
        verify(submissionRepo, times(1)).lockForUpdate(20L);
    }

    @Test
    void changeStatus_twoApprovalsWithOverlappingOriginals_lockTheOriginalsInTheSameOrder() {
        // Replacement 1 names 901 then 900; replacement 2 names 900 then 901.
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 30L, null, null)));
        given(invoiceRepo.findById(2L)).willReturn(Optional.of(loaded(details(2L, "PRO", "5678", null, "Seller"), 40L, null, null)));
        given(invoiceRepo.findRelatedInvoiceIds(1L, "REP")).willReturn(List.of(901L, 900L));
        given(invoiceRepo.findRelatedInvoiceIds(2L, "REP")).willReturn(List.of(900L, 901L));
        given(invoiceRepo.findById(900L)).willReturn(Optional.of(loaded(details(900L, "APP", "5678", null, "Seller"), 20L, null, null)));
        given(invoiceRepo.findById(901L)).willReturn(Optional.of(loaded(details(901L, "APP", "5678", null, "Seller"), 20L, null, null)));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));
        service.changeStatus(2L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        ArgumentCaptor<Long> locked = ArgumentCaptor.forClass(Long.class);
        verify(invoiceRepo, atLeastOnce()).lockVersion(locked.capture());
        // Each approval locks itself, then the originals in ascending id order.
        assertThat(locked.getAllValues()).containsExactly(1L, 900L, 901L, 2L, 900L, 901L);
    }

    @Test
    void changeStatus_approveReplacementOfAnUploadedDraft_rechecksThatUpload() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.findRelatedInvoiceIds(1L, "REP")).willReturn(List.of(900L));
        given(invoiceRepo.findById(900L)).willReturn(Optional.of(loaded(details(900L, "DFT", "5678", null, "Seller"), 20L, null, null)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(1, 0));
        given(invoiceRepo.countDecisionsByCspSubmissionId(20L)).willReturn(new SubmissionDecisions(0, 1));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        verify(invoiceRepo).updateStatus(900L, "CAN", USER);
        verify(submissionRepo).updateSubmissionStatus(20L, "COM", USER);
    }

    @Test
    void changeStatus_approveReplacementOfAManualDraft_leavesItsLobbySubmissionAlone() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(details(1L, "PRO", "5678", null, "Seller"), 10L)));
        given(invoiceRepo.findRelatedInvoiceIds(1L, "REP")).willReturn(List.of(900L));
        given(invoiceRepo.findById(900L)).willReturn(Optional.of(loadedManual(details(900L, "DFT", "5678", null, "Seller"), 20L)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(1, 0));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        verify(invoiceRepo).updateStatus(900L, "CAN", USER);
        verify(submissionRepo, never()).lockForUpdate(20L);
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    @Test
    void changeStatus_approveReplacementWhoseOriginalWasCancelledOnSave_changesNothingMore() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(details(1L, "PRO", "5678", null, "Seller"), 10L)));
        given(invoiceRepo.findRelatedInvoiceIds(1L, "REP")).willReturn(List.of(900L));
        given(invoiceRepo.findById(900L)).willReturn(Optional.of(loadedManual(details(900L, "CAN", "5678", null, "Seller"), 20L)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(1, 0));

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("APP", null));

        verify(invoiceRepo, never()).updateStatus(eq(900L), any(), any());
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    // ===============================================================
    // addLineItem
    // ===============================================================

    private LineItemRequest lineItemRequest() {
        return mock(LineItemRequest.class);
    }

    @Test
    void addLineItem_notFound_throws() {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(99L)).willReturn(Optional.empty());
        assertThatThrownBy(() -> service.addLineItem(99L, CURRENT_VERSION, req))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void addLineItem_approvedInvoice_throwsConflict() {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "APP", "5678", null, "Seller"), 10L, null, null)));
        assertThatThrownBy(() -> service.addLineItem(1L, CURRENT_VERSION, req))
                .isInstanceOf(ConflictException.class);
    }

    @Test
    void addLineItem_validationError_throws() {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(null, null));
        given(validator.validate(any(), any(), anyBoolean(), eq(ActionType.SAVE))).willReturn(WITH_ERROR);

        assertThatThrownBy(() -> service.addLineItem(1L, CURRENT_VERSION, req)).isInstanceOf(ValidationException.class);
        verify(lineItemRepo, never()).insertLineItem(any(), any(), any());
    }

    @Test
    void addLineItem_onDraft_insertsWithoutStatusChange() {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(null, null));

        service.addLineItem(1L, CURRENT_VERSION, req);

        verify(lineItemRepo).insertLineItem(eq(1L), any(), eq(USER));
        verify(invoiceRepo, never()).updateStatus(any(), any(), any()); // already DRAFT
    }

    @Test
    void addLineItem_onManualUnapproved_revertsToDraftAndLobby() {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(details(1L, "UNA", "5678", null, "Seller"), 10L)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(null, null));

        service.addLineItem(1L, CURRENT_VERSION, req);

        verify(lineItemRepo).insertLineItem(eq(1L), any(), eq(USER));
        verify(invoiceRepo).updateStatus(1L, "DFT", USER);
        verify(submissionRepo).updateSubmissionStatus(10L, "LOB", USER);
    }

    @Test
    void addLineItem_onUploadedProcessing_revertsToDraftButKeepsTheUploadInTheInbox() {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(null, null));

        service.addLineItem(1L, CURRENT_VERSION, req);

        verify(invoiceRepo).updateStatus(1L, "DFT", USER);
        verify(submissionRepo, never()).updateSubmissionStatus(any(), any(), any());
    }

    @Test
    void addLineItem_persistsTheTotalsCalculatedFromTheSavedLines() {
        // An invoice is created before its line items exist, so it's stored with
        // zero totals. Adding a line has to re-derive them, or the
        // saved record keeps totals of 0 — which Submission History and the
        // reports read, and which makes the totals-variance rules warn that
        // "The Total Amount of 0 does not match with the calculated total
        // amount" with no field on the screen to correct it.
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(zeroTotalsDraft(1L), 10L)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(null, null));
        // Empty before the insert, one line after it.
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(), List.of(line(5L, null)));

        service.addLineItem(1L, CURRENT_VERSION, req);

        verify(invoiceRepo).updateTotals(1L, 10, new BigDecimal("5.0"), new BigDecimal("50.00"), USER);
        // ...and the re-validation that produces the response's warnings sees
        // the new totals, not the stale zeros.
        ArgumentCaptor<InvoiceDetails> captor = ArgumentCaptor.forClass(InvoiceDetails.class);
        verify(validator).validate(captor.capture(), any(), anyBoolean(), eq(ActionType.OTHER));
        assertThat(captor.getValue().totalAmt()).isEqualByComparingTo("50.00");
        assertThat(captor.getValue().totalPieces()).isEqualTo(10);
        assertThat(captor.getValue().totalVol()).isEqualByComparingTo("5.0");
    }

    @Test
    void deleteLineItem_persistsTheTotalsCalculatedFromWhatIsLeft() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(draftDetails(1L), 10L)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(5L));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of()); // last line deleted

        service.deleteLineItem(1L, 5L, CURRENT_VERSION);

        verify(invoiceRepo).updateTotals(1L, 0, BigDecimal.ZERO, new BigDecimal("0.00"), USER);
    }

    @Test
    void lineItemChange_totalsAlreadyMatch_skipsTheTotalsWrite() {
        // No point bumping the row's revision count when the change didn't move
        // the totals (e.g. an edit to a line's sort code).
        LineItemRequest req = lineItemRequest();
        InvoiceDetails inSync = ManualInvoiceTotals.withCalculatedTotals(draftDetails(1L), List.of(line(5L, null)));
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loadedManual(inSync, 10L)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(5L));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(5L, null)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(5L, null));

        service.updateLineItem(1L, 5L, CURRENT_VERSION, req);

        verify(invoiceRepo, never()).updateTotals(any(), any(), any(), any(), any());
    }

    @Test
    void addLineItem_onEsfInvoice_leavesTheClientSubmittedTotalsAlone() {
        // An ESF invoice's totals are the client's own figures: a reviewer
        // correcting a line must not overwrite them, or the mismatch warning
        // that flagged the discrepancy disappears for good.
        LineItemRequest req = lineItemRequest();
        // submissionNumber non-null → the invoice came from an ESF submission.
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(zeroTotalsDraft(1L), 10L, null, null)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(null, null));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(), List.of(line(5L, null)));

        service.addLineItem(1L, CURRENT_VERSION, req);

        verify(lineItemRepo).insertLineItem(eq(1L), any(), eq(USER));   // the line is still added
        verify(invoiceRepo, never()).updateTotals(any(), any(), any(), any(), any());
        // The validator still sees the submitted totals, so it can still warn.
        ArgumentCaptor<InvoiceDetails> captor = ArgumentCaptor.forClass(InvoiceDetails.class);
        verify(validator).validate(captor.capture(), any(), anyBoolean(), eq(ActionType.OTHER));
        assertThat(captor.getValue().totalAmt()).isEqualByComparingTo("0.00");
    }

    // ===============================================================
    // updateLineItem
    // ===============================================================

    @Test
    void updateLineItem_invoiceNotFound_throws() {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(99L)).willReturn(Optional.empty());
        assertThatThrownBy(() -> service.updateLineItem(99L, 5L, CURRENT_VERSION, req))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void updateLineItem_onProcessing_succeedsAndRevertsToDraft() {
        loginWithRoles(Roles.ENTRY, Roles.APPROVE);
        // Line items are now editable in every status; a change reverts the
        // invoice to DRAFT (so a PROCESSING invoice no longer throws).
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(5L));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(5L, null)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(null, null));

        service.updateLineItem(1L, 5L, CURRENT_VERSION, req);

        verify(lineItemRepo).updateLineItem(eq(5L), any(), eq(USER));
        verify(invoiceRepo).updateStatus(1L, "DFT", USER);
    }

    @ParameterizedTest
    @ValueSource(strings = {"APP", "REJ", "CAN"})
    void deleteLineItem_onADecidedInvoice_isRefusedBeforeAnyWrite(String status) {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, status, "5678", null, "Seller"), 10L, null, null)));

        assertThatThrownBy(() -> service.deleteLineItem(1L, 5L, CURRENT_VERSION)).isInstanceOf(ConflictException.class);
        verify(lineItemRepo, never()).auditAndDeleteLineItem(any(), any());
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"APP", "REJ", "CAN"})
    void updateLineItem_onADecidedInvoice_isRefusedBeforeAnyWrite(String status) {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, status, "5678", null, "Seller"), 10L, null, null)));

        assertThatThrownBy(() -> service.updateLineItem(1L, 5L, CURRENT_VERSION, req)).isInstanceOf(ConflictException.class);
        verify(lineItemRepo, never()).updateLineItem(any(), any(), any());
        verify(invoiceRepo, never()).updateStatus(any(), any(), any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"REJ", "CAN"})
    void addLineItem_onRejectedOrCancelled_isAllowedAndRevertsToDraftLikeLegacy(String status) {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, status, "5678", null, "Seller"), 10L, null, null)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(null, null));

        service.addLineItem(1L, CURRENT_VERSION, req);

        verify(lineItemRepo).insertLineItem(eq(1L), any(), eq(USER));
        verify(invoiceRepo).updateStatus(1L, "DFT", USER);
    }

    @Test
    void updateLineItem_lineNotOnInvoice_throws() {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(7L)); // 5 not present
        assertThatThrownBy(() -> service.updateLineItem(1L, 5L, CURRENT_VERSION, req))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void updateLineItem_validationError_throws() {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(5L));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(5L, null)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(5L, null));
        given(validator.validate(any(), any(), anyBoolean(), eq(ActionType.SAVE))).willReturn(WITH_ERROR);

        assertThatThrownBy(() -> service.updateLineItem(1L, 5L, CURRENT_VERSION, req)).isInstanceOf(ValidationException.class);
        verify(lineItemRepo, never()).updateLineItem(anyLong(), any(), any());
    }

    @Test
    void updateLineItem_success_updatesLineKeyedByPathId() {
        LineItemRequest req = lineItemRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(5L));
        given(lineItemRepo.findByInvoiceId(1L)).willReturn(List.of(line(5L, null)));
        given(mapper.toLineItem(eq(req), eq(1L), any())).willReturn(line(null, null));

        service.updateLineItem(1L, 5L, CURRENT_VERSION, req);

        verify(lineItemRepo).updateLineItem(eq(5L), any(), eq(USER));
    }

    // ===============================================================
    // deleteLineItem
    // ===============================================================

    @Test
    void deleteLineItem_invoiceNotFound_throws() {
        given(invoiceRepo.findById(99L)).willReturn(Optional.empty());
        assertThatThrownBy(() -> service.deleteLineItem(99L, 5L, CURRENT_VERSION))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void deleteLineItem_lineNotOnInvoice_throws() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(7L));
        assertThatThrownBy(() -> service.deleteLineItem(1L, 5L, CURRENT_VERSION))
                .isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void deleteLineItem_success_deletesLine() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(5L));

        service.deleteLineItem(1L, 5L, CURRENT_VERSION);

        verify(lineItemRepo).auditAndDeleteLineItem(5L, USER);
    }

    // ===============================================================
    // export (CSV / PDF) — pure formatting, no collaborators
    // ===============================================================

    private InvoiceSummaryExportRequest exportRequest(String invoiceNumber, List<LineItemExportRow> items) {
        GroupSummaryExportRow group = new GroupSummaryExportRow(
                1, "S01", "Some description", "FIR", 10,
                new BigDecimal("5.0"), new BigDecimal("100.00"), "Y", items);
        return new InvoiceSummaryExportRequest(invoiceNumber, List.of(group));
    }

    @Test
    void exportCsv_buildsSectionedCsvAndSanitizedFilename() {
        LineItemExportRow li = new LineItemExportRow("S01", "FIR", "CS01", 10, "G1",
                new BigDecimal("5.0"), new BigDecimal("10.00"), new BigDecimal("100.00"));
        ReportResult result = service.exportCsv(exportRequest("INV/001", List.of(li)));

        String csv = new String(result.data(), StandardCharsets.UTF_8);
        assertThat(csv).contains("Invoice Group Summary").contains("FIR").contains("Some description");
        // The '/' in the invoice number is sanitized to '_' for the filename.
        assertThat(result.filename()).isEqualTo("InvoiceGroupSummary_INV_001.csv");
    }

    @Test
    void exportCsv_groupWithoutLineItems_emitsNoLineItemsMarker() {
        ReportResult result = service.exportCsv(exportRequest("INV-001", List.of()));
        String csv = new String(result.data(), StandardCharsets.UTF_8);
        assertThat(csv).contains("No line items.");
    }

    @Test
    void exportCsv_nullInvoiceNumber_usesBaseFilename() {
        ReportResult result = service.exportCsv(new InvoiceSummaryExportRequest(null, List.of()));
        assertThat(result.filename()).isEqualTo("InvoiceGroupSummary.csv");
    }

    @Test
    void exportPdf_returnsPdfBytesAndFilename() {
        LineItemExportRow li = new LineItemExportRow("S01", "FIR", "CS01", 10, "G1",
                new BigDecimal("5.0"), new BigDecimal("10.00"), new BigDecimal("100.00"));
        ReportResult result = service.exportPdf(exportRequest("INV-001", List.of(li)));

        assertThat(result.filename()).isEqualTo("InvoiceGroupSummary_INV-001.pdf");
        assertThat(result.data()).isNotEmpty();
        // PDF magic header.
        assertThat(new String(result.data(), 0, 4, StandardCharsets.ISO_8859_1)).isEqualTo("%PDF");
    }

    @Test
    void exportPdf_groupWithoutLineItems_stillRendersDocument() {
        ReportResult result = service.exportPdf(exportRequest("INV-001", List.of()));
        assertThat(result.data()).isNotEmpty();
    }

    // ===============================================================
    // Stale-save check (expectedVersion)
    // ===============================================================

    private static final String STALE_VERSION = "2.20261117130000.1.1";
    private static final String NEXT_VERSION = "4.20261117140500.0.0";

    @Test
    void update_staleVersion_refusedBeforeAnyWrite() {
        UpdateInvoiceRequest req = updateRequest();

        assertThatThrownBy(() -> service.update(1L, STALE_VERSION, req))
                .isInstanceOf(ConflictException.class)
                .hasMessage(InvoiceService.STALE_INVOICE_MESSAGE);
        verify(invoiceRepo, never()).updateInvoice(anyLong(), any(), any(), any(), any(), any());
        verify(lineItemRepo, never()).updateLineItem(anyLong(), any(), any());
    }

    @Test
    void delete_staleVersion_refusedBeforeAnyWrite() {
        assertThatThrownBy(() -> service.delete(1L, STALE_VERSION)).isInstanceOf(ConflictException.class);
        verify(invoiceRepo, never()).insertDeleteAudit(anyLong(), any());
        verify(invoiceRepo, never()).deleteInvoice(anyLong());
        verify(lineItemRepo, never()).auditAndDeleteAllByInvoiceId(anyLong(), any());
    }

    @Test
    void submit_staleVersion_refusedBeforeAnyWrite() {
        assertThatThrownBy(() -> service.submit(1L, STALE_VERSION, submitForm())).isInstanceOf(ConflictException.class);
        verify(invoiceRepo, never()).updateStatus(anyLong(), any(), any());
    }

    @Test
    void changeStatus_staleVersion_refusedBeforeAnyWrite() {
        ChangeStatusRequest req = new ChangeStatusRequest("APP", null);

        assertThatThrownBy(() -> service.changeStatus(1L, STALE_VERSION, req)).isInstanceOf(ConflictException.class);
        verify(invoiceRepo, never()).updateStatus(anyLong(), any(), any());
        verify(invoiceRepo, never()).updateReviewerNotes(anyLong(), any(), any());
        verify(lineItemRepo, never()).updateConvertedPrice(any(), any(), any());
    }

    @Test
    void lineItemChanges_staleVersion_refusedBeforeAnyWrite() {
        LineItemRequest req = lineItemRequest();

        assertThatThrownBy(() -> service.addLineItem(1L, STALE_VERSION, req)).isInstanceOf(ConflictException.class);
        assertThatThrownBy(() -> service.updateLineItem(1L, 5L, STALE_VERSION, req)).isInstanceOf(ConflictException.class);
        assertThatThrownBy(() -> service.deleteLineItem(1L, 5L, STALE_VERSION)).isInstanceOf(ConflictException.class);
        verify(lineItemRepo, never()).insertLineItem(anyLong(), any(), any());
        verify(lineItemRepo, never()).updateLineItem(anyLong(), any(), any());
        verify(lineItemRepo, never()).auditAndDeleteLineItem(anyLong(), any());
        verify(invoiceRepo, never()).incrementRevisionCount(anyLong(), any());
    }

    @Test
    void staleCheck_missingInvoice_isNotFound() {
        given(invoiceRepo.lockVersionWithSubmissionInvoices(99L)).willReturn(Optional.empty());

        assertThatThrownBy(() -> service.submit(99L, CURRENT_VERSION, submitForm())).isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void deleteLineItem_bumpsInvoiceRevisionAndReturnsNewVersion() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(5L));
        given(invoiceRepo.findVersion(1L)).willReturn(NEXT_VERSION);

        service.deleteLineItem(1L, 5L, CURRENT_VERSION);

        verify(invoiceRepo).incrementRevisionCount(1L, USER);
        verify(mapper).toResponse(any(), any(), any(), any(), any(), eq(NEXT_VERSION), any());
    }

    // Legacy line adds don't lock the header, so line 3 can commit between the response's reads.
    // It shows up only after the version is read: the response must then carry it, never a version
    // that counts a line the client didn't get.
    private void legacyLineCommitsAfterTheVersionRead() {
        AtomicBoolean versionRead = new AtomicBoolean();
        given(invoiceRepo.findVersion(1L)).willAnswer(invocation -> {
            versionRead.set(true);
            return NEXT_VERSION;
        });
        given(lineItemRepo.findByInvoiceId(1L)).willAnswer(invocation -> versionRead.get()
                ? List.of(line(1L, null), line(3L, null))
                : List.of(line(1L, null)));
        // Only Save and Submit convert prices.
        lenient().when(priceConversionService.apply(any(), any(), any()))
                .thenAnswer(invocation -> new PriceConversionService.Result(invocation.getArgument(0), List.of()));
    }

    private void assertResponseReadItsLinesAfterItsVersion() {
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<LineItem>> lines = ArgumentCaptor.forClass(List.class);
        verify(mapper).toResponse(any(), any(), any(), lines.capture(), any(), eq(NEXT_VERSION), any());
        assertThat(lines.getValue()).extracting(LineItem::lineItemID).containsExactly(1L, 3L);
    }

    @Test
    void update_readsResponseLinesAfterItsVersion() {
        UpdateInvoiceRequest req = updateRequest();
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(mapper.toDetails(eq(req), eq(1L), any(), any())).willReturn(draftDetails(1L));
        given(mapper.toLineItems(any(), eq(1L), any())).willReturn(List.of(line(1L, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(1L));
        legacyLineCommitsAfterTheVersionRead();

        service.update(1L, CURRENT_VERSION, req);

        assertResponseReadItsLinesAfterItsVersion();
    }

    @Test
    void submit_readsResponseLinesAfterItsVersion() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        legacyLineCommitsAfterTheVersionRead();

        service.submit(1L, CURRENT_VERSION, submitForm());

        assertResponseReadItsLinesAfterItsVersion();
    }

    @Test
    void changeStatus_readsResponseLinesAfterItsVersion() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(details(1L, "PRO", "5678", null, "Seller"), 10L, null, null)));
        given(invoiceRepo.countDecisionsByCspSubmissionId(10L)).willReturn(new SubmissionDecisions(1, 0));
        legacyLineCommitsAfterTheVersionRead();

        service.changeStatus(1L, CURRENT_VERSION, new ChangeStatusRequest("REJ", "Rejecting this"));

        assertResponseReadItsLinesAfterItsVersion();
    }

    @Test
    void lineItemChange_readsResponseLinesAfterItsVersion() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));
        given(lineItemRepo.findIdsByInvoiceId(1L)).willReturn(List.of(5L));
        legacyLineCommitsAfterTheVersionRead();

        service.deleteLineItem(1L, 5L, CURRENT_VERSION);

        assertResponseReadItsLinesAfterItsVersion();
    }

    @Test
    void getById_returnsVersionReadWithTheHeader() {
        given(invoiceRepo.findById(1L)).willReturn(Optional.of(loaded(draftDetails(1L), 10L, null, null)));

        service.getById(1L);

        // Not re-read afterwards: a later read could pair older data with a newer revision.
        verify(mapper).toResponse(any(), any(), any(), any(), any(), eq(CURRENT_VERSION), any());
        verify(invoiceRepo, never()).findVersion(anyLong());
        verify(invoiceRepo, never()).lockVersion(anyLong());
    }
}
