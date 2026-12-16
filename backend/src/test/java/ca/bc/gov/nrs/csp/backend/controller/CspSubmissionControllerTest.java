package ca.bc.gov.nrs.csp.backend.controller;

import ca.bc.gov.nrs.csp.backend.controller.dto.submission.SubmissionValidationResponse;
import ca.bc.gov.nrs.csp.backend.exception.GlobalApiExceptionHandler;
import ca.bc.gov.nrs.csp.backend.exception.VirusScanException;
import ca.bc.gov.nrs.csp.backend.invoice.submission.SubmissionValidationService;
import ca.bc.gov.nrs.csp.backend.invoice.submission.business.support.SubmitterResolver;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPInvoiceDetailsType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPInvoiceType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPLineItemType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPSubmissionType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPSubmitterType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.SellerSubmissionType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.shared.SubmissionAcceptance;
import ca.bc.gov.nrs.csp.backend.invoice.submission.shared.SubmissionValidationError;
import ca.bc.gov.nrs.csp.backend.invoice.submission.shared.SubmissionValidationResult;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.StructuralValidationService;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.SubmissionValidationProperties;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.parser.SubmissionEnvelopeStripper;
import ca.bc.gov.nrs.csp.backend.service.CspSubmissionPersistenceService;
import ca.bc.gov.nrs.csp.backend.service.scan.ClamAvVirusScanService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.support.StaticMessageSource;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.multipart.MultipartFile;

import javax.xml.datatype.DatatypeConstants;
import javax.xml.datatype.DatatypeFactory;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.Month;
import java.util.List;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(MockitoExtension.class)
class CspSubmissionControllerTest {

    private static final String MIXED_FILE_MESSAGE = "1 of 2 invoice(s) have errors. No invoices from this file"
            + " are saved. Correct the errors and upload the whole corrected file.";

    @Mock SubmissionValidationService validationService;

    // Real (in-memory) bundle so args-carrying messages resolve like production.
    StaticMessageSource messageSource = new StaticMessageSource();

    // Real stripper (default CSP/ESF config) so envelope metadata extraction runs as in production.
    SubmissionEnvelopeStripper envelopeStripper = new SubmissionEnvelopeStripper(new SubmissionValidationProperties());

    @Mock CspSubmissionPersistenceService persistenceService;
    @Mock ClamAvVirusScanService virusScanService;

    MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        signIn("ADMIN");
        mockMvc = MockMvcBuilders
                .standaloneSetup(controller())
                .setControllerAdvice(new GlobalApiExceptionHandler(new StaticMessageSource()))
                .build();
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    private static void signIn(String... authorities) {
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                "user", null, java.util.Arrays.stream(authorities).map(SimpleGrantedAuthority::new).toList()));
    }

    /** A Business BCeID submitter holding the given forest clients. */
    private static void signInSubmitter(String... clients) {
        List<String> authorities = new java.util.ArrayList<>(List.of("SUBMITTER"));
        for (String client : clients) authorities.add("FOREST_CLIENT-" + client);
        signIn(authorities.toArray(String[]::new));
    }

    private static MockMultipartFile file(String name, byte[] content) {
        return new MockMultipartFile("file", name, "text/xml", content);
    }

    /**
     * A saved submission. The business submission number is deliberately not the
     * internal id, so a test can't pass by confusing the two.
     */
    private static CspSubmissionPersistenceService.PersistedSubmission persisted(long cspSubmissionId) {
        return new CspSubmissionPersistenceService.PersistedSubmission(cspSubmissionId, cspSubmissionId + 900000L);
    }

    private static MockMultipartFile zipped(byte[] content, String... names) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (ZipOutputStream zip = new ZipOutputStream(bytes)) {
            for (String name : names) {
                zip.putNextEntry(new ZipEntry(name));
                if (!name.endsWith("/")) zip.write(content);
                zip.closeEntry();
            }
        }
        return new MockMultipartFile("file", "upload.ZIP", "application/zip", bytes.toByteArray());
    }

    @ParameterizedTest
    @ValueSource(strings = {"parse", "validate/structural", "validate/business", "submit"})
    void refusesInfectedOrUnscannedFilesBeforeParsing(String endpoint) throws Exception {
        byte[] xml = esfWithTelephone("2505550100");
        doThrow(VirusScanException.infected(), VirusScanException.unavailable())
                .when(virusScanService).assertClean(xml);

        mockMvc.perform(multipart("/api/submissions/" + endpoint).file(file("invoice.xml", xml)))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("VIRUS_DETECTED"))
                .andExpect(jsonPath("$.message").value(VirusScanException.infected().getMessage()));
        mockMvc.perform(multipart("/api/submissions/" + endpoint).file(file("invoice.xml", xml)))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("VIRUS_SCAN_UNAVAILABLE"))
                .andExpect(jsonPath("$.message").value(VirusScanException.unavailable().getMessage()));

        verifyNoInteractions(validationService, persistenceService);
    }

    @Test
    void refusesAnInfectedArchiveBeforeOpeningItAndChecksTheXmlInsideACleanArchive() throws Exception {
        byte[] damaged = "not a zip".getBytes();
        byte[] xml = esfWithTelephone("2505550100");
        MockMultipartFile archive = zipped(xml, "folder/invoice.xml");
        doThrow(VirusScanException.infected()).when(virusScanService).assertClean(damaged);
        doNothing().when(virusScanService).assertClean(archive.getBytes());
        doThrow(VirusScanException.infected()).when(virusScanService).assertClean(xml);

        mockMvc.perform(multipart("/api/submissions/parse").file(file("archive.zip", damaged)))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("VIRUS_DETECTED"));
        mockMvc.perform(multipart("/api/submissions/submit").file(archive))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("VIRUS_DETECTED"));

        verifyNoInteractions(validationService, persistenceService);
    }

    @Test
    void zipUsesTheSameXmlAndEnvelopeMetadataThroughoutIntake() throws Exception {
        byte[] xml = esfWithTelephone("2505550100");
        MockMultipartFile upload = zipped(xml, "folder/", "folder/.DS_Store", "__MACOSX/._test.xml", "folder/test.XML");
        given(validationService.validateStructural(xml)).willReturn(SubmissionValidationResult.ok());
        given(validationService.parse(xml)).willReturn(new StructuralValidationService.ValidationOutcome(
                SubmissionValidationResult.ok(), sampleSubmission()));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(11L));

        mockMvc.perform(multipart("/api/submissions/validate/structural").file(upload)).andExpect(status().isOk());
        mockMvc.perform(multipart("/api/submissions/parse").file(upload))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.submission.telephone").value("2505550100"));
        mockMvc.perform(multipart("/api/submissions/validate/business").file(upload)).andExpect(status().isOk());
        mockMvc.perform(multipart("/api/submissions/submit").file(upload)
                        .param("email", "edited@example.com").param("telephone", "2505550101"))
                .andExpect(status().isOk());
        verify(persistenceService).persist(any(), eq("edited@example.com"), eq("2505550101"));
        verify(virusScanService, times(4)).assertClean(upload.getBytes());
        verify(virusScanService, times(4)).assertClean(xml);
    }

    @Test
    void expandedZipAcceptsTwentyMegabytesAndRejectsOneExtraByte() throws Exception {
        // Keep the ratio below 100:1 so this exercises the absolute expanded size limit.
        byte[] prefix = new byte[512 * 1024];
        new java.util.Random(1234).nextBytes(prefix);
        int limit = 20 * 1024 * 1024;
        MockMultipartFile atLimit = zipped(java.util.Arrays.copyOf(prefix, limit), "invoice.xml");
        assertThat(new SubmissionUpload(virusScanService).readXml(atLimit)).hasSize(limit);

        MockMultipartFile overLimit = zipped(java.util.Arrays.copyOf(prefix, limit + 1), "invoice.xml");
        mockMvc.perform(multipart("/api/submissions/parse").file(overLimit))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("The ZIP expands too far. Upload the XML directly (maximum 20 MB)."));
        verify(validationService, never()).parse(any());
    }

    @Test
    void rejectsInvalidArchivesBeforeValidationOrPersistence() throws Exception {
        byte[] bytes = "<xml/>".getBytes();
        for (MockMultipartFile upload : List.of(
                file("damaged.zip", bytes), zipped(bytes, "empty/"), zipped(new byte[0], "empty.xml"),
                zipped(bytes, "one.xml", "two.xml"), zipped(bytes, "extra.txt", "one.xml"),
                zipped(bytes, "nested.zip"), zipped(bytes, "dir/../one.xml"), zipped(bytes, "/one.xml"),
                zipped(new byte[1024 * 1024 + 1], "compressed.xml"),
                zipped(new byte[600000], "__MACOSX/metadata", "one.xml"))) {
            mockMvc.perform(multipart("/api/submissions/submit").file(upload)).andExpect(status().isBadRequest());
        }
        verify(validationService, never()).parse(any());
        verify(persistenceService, never()).persist(any(), any(), any());
    }

    // ---------- structural endpoint ----------

    @Test
    void structural_valid_returns200() throws Exception {
        given(validationService.validateStructural(any())).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/structural")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true))
                .andExpect(jsonPath("$.code").value("OK"))
                .andExpect(jsonPath("$.errors").isEmpty());
    }

    @Test
    void structural_invalid_returns422WithErrors() throws Exception {
        // Structural errors follow the same (code, args) + bundle format as business
        // ones (refactor doc §3.5 Step B): the parser detail rides in args and the
        // resolved message is locator-prefixed.
        messageSource.addMessage("XSD", Locale.getDefault(), "{0}");
        messageSource.addMessage("upload.xml.flagValue", Locale.getDefault(), "{0} must be Y or N. You entered “{1}”.");
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.of("line 5, col 30", "XSD",
                        new Object[]{"cvc-enumeration-valid: Value 'MAYBE' is not facet-valid", "sellerSubmission", "MAYBE"})));
        given(validationService.validateStructural(any())).willReturn(failed);

        mockMvc.perform(multipart("/api/submissions/validate/structural")
                        .file(file("bad.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("XSD"))
                .andExpect(jsonPath("$.errors[0].type").value("ERROR"))
                .andExpect(jsonPath("$.errors[0].args[0]")
                        .value("Seller Submission must be Y or N. You entered “MAYBE”."))
                .andExpect(jsonPath("$.errors[0].message").value(
                        "line 5, col 30: Seller Submission must be Y or N. You entered “MAYBE”."));
    }

    @Test
    void structural_errorWithNullPath_mapsToMessageWithoutLocationArgs() throws Exception {
        messageSource.addMessage("FORMAT_UNRECOGNIZED", Locale.getDefault(),
                "could not detect format");
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.of("FORMAT_UNRECOGNIZED", new Object[0])));
        given(validationService.validateStructural(any())).willReturn(failed);

        mockMvc.perform(multipart("/api/submissions/validate/structural")
                        .file(file("x.txt", "{".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("FORMAT_UNRECOGNIZED"))
                .andExpect(jsonPath("$.errors[0].type").value("ERROR"))
                .andExpect(jsonPath("$.errors[0].message").value("could not detect format"));
    }

    @Test
    void structural_missingFile_returns400() throws Exception {
        mockMvc.perform(multipart("/api/submissions/validate/structural"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("UPLOAD_MISSING"));
    }

    @Test
    void structural_unreadableFile_returns400Unreadable() throws Exception {
        // A present-but-unreadable upload: getBytes() throws. Built directly so
        // we can force the IOException the controller's catch block handles.
        MultipartFile file = mock(MultipartFile.class);
        given(file.isEmpty()).willReturn(false);
        given(file.getBytes()).willThrow(new IOException("boom"));

        ResponseEntity<SubmissionValidationResponse> resp = controller().validateStructural(file);

        assertThat(resp.getStatusCode().value()).isEqualTo(400);
        assertThat(resp.getBody()).isNotNull();
        assertThat(resp.getBody().valid()).isFalse();
        assertThat(resp.getBody().code()).isEqualTo("UPLOAD_UNREADABLE");
    }

    // ---------- business endpoint ----------

    /**
     * Stubs a clean parse of a minimal submission tree. The business endpoint
     * parses before validating (the rules run on the tree, and the caller's
     * metadata edits are overlaid on it), so every business test needs one.
     */
    private void givenParsedSubmission() throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
    }

    @Test
    void business_valid_returns200() throws Exception {
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true))
                .andExpect(jsonPath("$.code").value("OK"));
    }

    @Test
    void business_invalid_returns422WithErrors() throws Exception {
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.error("invoice INV-1", "invoice.date.in.future.error",
                        new Object[]{"INV-1", LocalDate.of(2026, Month.JANUARY, 1)})));
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(failed);

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("invoice.date.in.future.error"))
                .andExpect(jsonPath("$.errors[0].type").value("ERROR"))
                .andExpect(jsonPath("$.errors[0].args[0]").value("INV-1"));
    }

    @Test
    void business_argsCarryingMessage_resolvesTextFromBundleAndKeepsTemplateArgs() throws Exception {
        // A rule on the messages.properties strategy (refactor doc §3.5) emits
        // code + template args; the controller resolves the text and prefixes the
        // invoice locator so multi-invoice submissions stay attributable.
        messageSource.addMessage("invoice.totalamount.dismatch.warning", Locale.getDefault(),
                "The Total Amount of {0} does not match with the calculated total amount.");
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.warning("invoice INV-1",
                        "invoice.totalamount.dismatch.warning", new Object[]{new BigDecimal("90.00")})));
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(failed);

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errors[0].messageKey").value("invoice.totalamount.dismatch.warning"))
                .andExpect(jsonPath("$.errors[0].type").value("WARNING"))
                .andExpect(jsonPath("$.errors[0].args[0]").value(90.00))
                .andExpect(jsonPath("$.errors[0].message").value(
                        "invoice INV-1: The Total Amount of 90 does not match with the calculated total amount."));
    }

    @Test
    void business_lineMessage_namesItsLineOnceAndEndsWithoutATrailingLabel() throws Exception {
        // The shared line templates end with a channel-label slot that the manual
        // page fills with its line-item id. This channel leaves it empty because its
        // locator already names the line, so the text must not end in that slot's
        // leftover space — the line is named once, in the prefix.
        messageSource.addMessage("invoice.species.grade.combination.error", Locale.getDefault(),
                "The combination of the Species {0} and Grade {1} cannot be found in CSP. {2}");
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.error("invoice #1 (INV-1), line 1",
                        "invoice.species.grade.combination.error", new Object[]{"FI", "B", ""})));
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(failed);

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errors[0].message").value(
                        "invoice #1 (INV-1), line 1: "
                                + "The combination of the Species FI and Grade B cannot be found in CSP."));
    }

    @Test
    void business_argsCarryingMessage_fallsBackToTheKeyWhenNoBundleEntry() throws Exception {
        // No template registered for the key → the resolved text falls back to the
        // bare key (locator-prefixed) instead of throwing.
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.error("invoice INV-1",
                        "invoice.totalamount.negative.error", new Object[0])));
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(failed);

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errors[0].messageKey").value("invoice.totalamount.negative.error"))
                .andExpect(jsonPath("$.errors[0].message").value(
                        "invoice INV-1: invoice.totalamount.negative.error"));
    }

    @Test
    void business_missingFile_returns400() throws Exception {
        mockMvc.perform(multipart("/api/submissions/validate/business"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("UPLOAD_MISSING"));
    }

    @Test
    void business_mixedFile_is200ButNotValidAndSaysNothingIsSaved() throws Exception {
        // One invoice passes, one is rejected for an ERROR. Submit refuses the whole file, so
        // the preview must say nothing from it is saved, never "partially accepted".
        SubmissionValidationResult partial = new SubmissionValidationResult(
                true,
                List.of(SubmissionValidationError.error("invoice INV-BAD",
                        "invoice.date.in.future.error",
                        new Object[]{"INV-BAD", LocalDate.of(2026, Month.JANUARY, 1)})),
                new SubmissionAcceptance(List.of("INV-GOOD"), List.of("INV-BAD")));
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(partial);

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("INVOICES_REJECTED"))
                .andExpect(jsonPath("$.message").value(MIXED_FILE_MESSAGE))
                .andExpect(jsonPath("$.acceptedInvoices[0]").value("INV-GOOD"))
                .andExpect(jsonPath("$.rejectedInvoices[0]").value("INV-BAD"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("invoice.date.in.future.error"));
    }

    @Test
    void business_appliesEditedMetadataBeforeValidating() throws Exception {
        // What the form now holds — not what the file said — is what gets validated,
        // so the page can re-check a corrected field without re-uploading.
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class)))
                .willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes()))
                        .param("submissionClientNumber", "00999999")
                        .param("submissionClientLocnCode", "07")
                        .param("monthComplete", "N")
                        .param("sellerSubmission", "N"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));

        ArgumentCaptor<CSPSubmissionType> captor = ArgumentCaptor.forClass(CSPSubmissionType.class);
        verify(validationService).validateBusiness(captor.capture());
        CSPSubmissionType validated = captor.getValue();
        assertThat(validated.getMonthComplete()).isEqualTo("N");
        assertThat(validated.getCSPSubmitter().getSubmissionClientNumber()).isEqualTo("00999999");
        assertThat(validated.getCSPSubmitter().getSubmissionClientLocnCode()).isEqualTo("07");
        assertThat(validated.getCSPSubmitter().getSellerSubmission()).isEqualTo(SellerSubmissionType.N);
    }

    @Test
    void business_omittedMetadata_leavesParsedValuesInPlace() throws Exception {
        // No edits supplied (the first run, straight after upload): validate the
        // file exactly as parsed.
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class)))
                .willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk());

        ArgumentCaptor<CSPSubmissionType> captor = ArgumentCaptor.forClass(CSPSubmissionType.class);
        verify(validationService).validateBusiness(captor.capture());
        assertThat(captor.getValue().getMonthComplete()).isEqualTo("Y");
        assertThat(captor.getValue().getCSPSubmitter().getSubmissionClientNumber()).isEqualTo("00012345");
    }

    @Test
    void business_structuralFailure_returns422AndSkipsTheRules() throws Exception {
        // Business rules cannot run on an unparseable document: report the
        // structural errors and never reach the rules.
        messageSource.addMessage("FORMAT_UNRECOGNIZED", Locale.getDefault(), "could not detect format");
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.of("FORMAT_UNRECOGNIZED", new Object[0])));
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(failed, null));

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("x.txt", "{".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("FORMAT_UNRECOGNIZED"))
                .andExpect(jsonPath("$.errors[0].message").value("could not detect format"));

        verify(validationService, never()).validateBusiness(any(CSPSubmissionType.class));
    }

    // ---------- parse endpoint ----------

    /** A minimal but complete parsed tree: one submitter, one invoice, one line item. */
    private static CSPSubmissionType sampleSubmission() throws Exception {
        CSPSubmissionType submission = new CSPSubmissionType();
        submission.setMonthComplete("Y");

        CSPSubmitterType submitter = new CSPSubmitterType();
        submitter.setSellerSubmission(SellerSubmissionType.Y);
        submitter.setSubmissionClientNumber("00012345");
        submitter.setSubmissionClientLocnCode("00");
        submission.setCSPSubmitter(submitter);

        CSPInvoiceType invoice = new CSPInvoiceType();
        invoice.setInvoiceNumber("INV-1");
        invoice.setInvoiceDate(DatatypeFactory.newInstance()
                .newXMLGregorianCalendarDate(2026, 1, 15, DatatypeConstants.FIELD_UNDEFINED));
        invoice.setInvoiceType("SA");
        invoice.setSellerClientNumber("00012345");
        invoice.setBuyerClientNumber("00067890");
        invoice.setReplacesInvoiceNumbers("INV-0");
        invoice.setAdjustsInvoiceNumbers("INV-A");
        invoice.setSellerClientLocnCode("01");
        invoice.setBuyerClientLocnCode("02");
        invoice.setOtherPartyName("Acme Logging");
        invoice.setOtherPartyCity("Victoria");
        invoice.setOtherPartyProvState("BC");

        CSPInvoiceDetailsType details = new CSPInvoiceDetailsType();
        details.setMaturity("M");
        details.setLocationFOB("FOB1");
        details.setTotalAmount(new BigDecimal("100.00"));
        details.setTotalVolume(new BigDecimal("12.345"));
        details.setTotalPieces(7);
        details.setPrimarySortCode("PSC");
        details.setClientPrimarySortCode("CPSC");
        details.setBoomNumbers("BOOM-1");
        details.setTimberMarks("TM-1");
        details.setWeighSlipNumbers("WS-1");
        details.setSubmitterNotes("Handle with care");
        invoice.setCSPInvoiceDetails(details);

        CSPLineItemType line = new CSPLineItemType();
        line.setSpecies("FIR");
        line.setGrade("1");
        line.setSecondarySortCode("SC1");
        line.setClientSecondarySortCode("CSC1");
        line.setNumberOfPieces(3);
        line.setVolume(new BigDecimal("4.560"));
        line.setPrice(new BigDecimal("50.00"));
        invoice.getCSPLineItem().add(line);

        submission.getCSPInvoice().add(invoice);
        return submission;
    }

    @Test
    void parse_valid_returns200WithFlattenedContent() throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));

        mockMvc.perform(multipart("/api/submissions/parse")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true))
                .andExpect(jsonPath("$.code").value("OK"))
                .andExpect(jsonPath("$.submission.monthComplete").value("Y"))
                .andExpect(jsonPath("$.submission.sellerSubmission").value("Y"))
                .andExpect(jsonPath("$.submission.submissionClientNumber").value("00012345"))
                .andExpect(jsonPath("$.submission.submissionClientLocnCode").value("00"))
                .andExpect(jsonPath("$.submission.invoices[0].index").value(1))
                .andExpect(jsonPath("$.submission.invoices[0].invoiceNumber").value("INV-1"))
                .andExpect(jsonPath("$.submission.invoices[0].invoiceDate").value("2026-01-15"))
                .andExpect(jsonPath("$.submission.invoices[0].invoiceType").value("SA"))
                .andExpect(jsonPath("$.submission.invoices[0].locationFOB").value("FOB1"))
                .andExpect(jsonPath("$.submission.invoices[0].totalPieces").value(7))
                // Supplementary detail fields shown in the expanded "Invoice details" card.
                .andExpect(jsonPath("$.submission.invoices[0].replacesInvoiceNumbers").value("INV-0"))
                .andExpect(jsonPath("$.submission.invoices[0].adjustsInvoiceNumbers").value("INV-A"))
                .andExpect(jsonPath("$.submission.invoices[0].sellerClientLocnCode").value("01"))
                .andExpect(jsonPath("$.submission.invoices[0].buyerClientLocnCode").value("02"))
                .andExpect(jsonPath("$.submission.invoices[0].otherPartyName").value("Acme Logging"))
                .andExpect(jsonPath("$.submission.invoices[0].otherPartyCity").value("Victoria"))
                .andExpect(jsonPath("$.submission.invoices[0].otherPartyProvState").value("BC"))
                .andExpect(jsonPath("$.submission.invoices[0].primarySortCode").value("PSC"))
                .andExpect(jsonPath("$.submission.invoices[0].clientPrimarySortCode").value("CPSC"))
                .andExpect(jsonPath("$.submission.invoices[0].boomNumbers").value("BOOM-1"))
                .andExpect(jsonPath("$.submission.invoices[0].timberMarks").value("TM-1"))
                .andExpect(jsonPath("$.submission.invoices[0].weighSlipNumbers").value("WS-1"))
                .andExpect(jsonPath("$.submission.invoices[0].submitterNotes").value("Handle with care"))
                .andExpect(jsonPath("$.submission.lineItems[0].invoiceIndex").value(1))
                .andExpect(jsonPath("$.submission.lineItems[0].lineIndex").value(1))
                .andExpect(jsonPath("$.submission.lineItems[0].invoiceNumber").value("INV-1"))
                .andExpect(jsonPath("$.submission.lineItems[0].species").value("FIR"))
                .andExpect(jsonPath("$.submission.lineItems[0].secondarySortCode").value("SC1"));
    }

    @Test
    void parse_esfEnvelope_extractsEmailAndTelephoneFromMetadata() throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));

        // Email/telephone are carried by the ESF envelope, not the CSP body; the leading
        // "mailto:" is stripped. extractMetadata runs on the real bytes provided here.
        String esf = """
                <esf:ESFSubmission xmlns:esf="http://www.for.gov.bc.ca/schema/esf">
                  <esf:submissionMetadata>
                    <esf:emailAddress>mailto:jane.doe@example.com</esf:emailAddress>
                    <esf:telephoneNumber>2503878363</esf:telephoneNumber>
                  </esf:submissionMetadata>
                </esf:ESFSubmission>""";

        mockMvc.perform(multipart("/api/submissions/parse")
                        .file(file("submission.xml", esf.getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.submission.email").value("jane.doe@example.com"))
                .andExpect(jsonPath("$.submission.telephone").value("2503878363"));
    }

    @Test
    void parse_structuralInvalid_returns422WithErrors() throws Exception {
        messageSource.addMessage("FORMAT_UNRECOGNIZED", Locale.getDefault(), "could not detect format");
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.of("FORMAT_UNRECOGNIZED", new Object[0])));
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(failed, null));

        mockMvc.perform(multipart("/api/submissions/parse")
                        .file(file("x.txt", "{".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("FORMAT_UNRECOGNIZED"))
                .andExpect(jsonPath("$.errors[0].message").value("could not detect format"));
    }

    @Test
    void parse_missingFile_returns400() throws Exception {
        mockMvc.perform(multipart("/api/submissions/parse"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("UPLOAD_MISSING"));
    }

    // ---------- forest-client scope (Business BCeID submitters) ----------
    // sampleSubmission() is for client 00012345.

    @Test
    void business_submitterForTheirOwnClient_validates() throws Exception {
        signInSubmitter("00000001", "00012345");
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));
    }

    @Test
    void business_submitterForAnotherClient_is403OnTheClientField_andSkipsTheRules() throws Exception {
        signInSubmitter("00000001");
        givenParsedSubmission();
        messageSource.addMessage("submission.client.not.authorized.error", java.util.Locale.getDefault(),
                "Submission client number {0} is not one of your forest clients.");

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("CLIENT_NOT_AUTHORIZED"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("submission.client.not.authorized.error"))
                .andExpect(jsonPath("$.errors[0].type").value("ERROR"))
                // The "submission" locator routes the message to the client field in the UI.
                .andExpect(jsonPath("$.errors[0].message")
                        .value("submission: Submission client number 00012345 is not one of your forest clients."));

        // No business rule (and so no reference-data lookup) runs for another client.
        verify(validationService, never()).validateBusiness(any(CSPSubmissionType.class));
    }

    @Test
    void business_submitterEditingTheClientToAnother_isRefused() throws Exception {
        signInSubmitter("00012345");
        givenParsedSubmission();

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes()))
                        .param("submissionClientNumber", "00999999"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CLIENT_NOT_AUTHORIZED"));
        verify(validationService, never()).validateBusiness(any(CSPSubmissionType.class));
    }

    @Test
    void business_submitterEditingTheClientToTheirOwn_isCheckedOnTheEditedValue() throws Exception {
        // The file names another client in its header; the form corrects it to theirs.
        signInSubmitter("00000001");
        CSPSubmissionType submission = sampleSubmission();
        submission.getCSPSubmitter().setSubmissionClientNumber("00099999");
        submission.getCSPInvoice().getFirst().setSellerClientNumber("00000001");
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(SubmissionValidationResult.ok(), submission));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes()))
                        .param("submissionClientNumber", "00000001"))
                .andExpect(status().isOk());
    }

    @Test
    void business_staffMayValidateForAnyClient() throws Exception {
        signIn("VIEW");
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk());
    }

    @Test
    void business_submitterWithoutAClient_isDenied() throws Exception {
        signIn("SUBMITTER");
        givenParsedSubmission();

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
        verify(validationService, never()).validateBusiness(any(CSPSubmissionType.class));
    }

    @Test
    void business_submitterNamingAnotherClientAsAnInvoicesSubmittingParty_is403OnThatInvoice() throws Exception {
        // The header client is theirs, but the invoice's seller (the submitting party of a
        // seller submission) is not. Business rules would look up that client's invoices
        // (replaces/adjusts), so nothing may run.
        signInSubmitter("00012345");
        CSPSubmissionType submission = sampleSubmission();
        submission.getCSPInvoice().getFirst().setSellerClientNumber("00099999");
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(SubmissionValidationResult.ok(), submission));
        messageSource.addMessage("invoice.submitter.client.not.authorized.error", java.util.Locale.getDefault(),
                "The submitting party''s client number {0} is not one of your forest clients.");

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CLIENT_NOT_AUTHORIZED"))
                .andExpect(jsonPath("$.errors.length()").value(1))
                .andExpect(jsonPath("$.errors[0].messageKey").value("invoice.submitter.client.not.authorized.error"))
                .andExpect(jsonPath("$.errors[0].message").value(
                        "invoice #1 (INV-1): The submitting party's client number 00099999 is not one of your forest clients."));
        verify(validationService, never()).validateBusiness(any(CSPSubmissionType.class));
    }

    @Test
    void business_buyerSubmissionChecksTheBuyerAsTheSubmittingParty() throws Exception {
        // In a buyer submission the buyer submits: the seller is just the other party.
        signInSubmitter("00012345");
        CSPSubmissionType submission = sampleSubmission();
        submission.getCSPSubmitter().setSellerSubmission(SellerSubmissionType.N);
        submission.getCSPInvoice().getFirst().setBuyerClientNumber("00012345");
        submission.getCSPInvoice().getFirst().setSellerClientNumber("00099999");
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(SubmissionValidationResult.ok(), submission));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk());
    }

    @Test
    void submit_submitterNamingAnotherClientOnAnInvoice_is403AndNeverPersists() throws Exception {
        signInSubmitter("00012345");
        CSPSubmissionType submission = sampleSubmission();
        submission.getCSPInvoice().getFirst().setSellerClientNumber("00099999");
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(SubmissionValidationResult.ok(), submission));

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CLIENT_NOT_AUTHORIZED"));
        verify(validationService, never()).validateBusiness(any(CSPSubmissionType.class));
        verify(persistenceService, never()).persist(any(), any(), any());
    }

    @Test
    void business_staffAreNotLimitedByTheInvoicesClients() throws Exception {
        signIn("APPROVE");
        CSPSubmissionType submission = sampleSubmission();
        submission.getCSPInvoice().getFirst().setSellerClientNumber("00099999");
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(SubmissionValidationResult.ok(), submission));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk());
    }

    @Test
    void submit_submitterForAnotherClient_is403AndNeverPersists() throws Exception {
        signInSubmitter("00000001");
        givenParsedSubmission();

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("CLIENT_NOT_AUTHORIZED"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("submission.client.not.authorized.error"));

        verify(validationService, never()).validateBusiness(any(CSPSubmissionType.class));
        verify(persistenceService, never()).persist(any(), any(), any());
    }

    @Test
    void submit_submitterForTheirOwnClient_persists() throws Exception {
        signInSubmitter("00012345");
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(7L));

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));
        verify(persistenceService).persist(any(), any(), any());
    }

    @Test
    void parse_submitterMayReadAnyFileTheyUpload() throws Exception {
        // Parsing reads only the uploaded file; scope is checked once a client is chosen.
        signInSubmitter("00000001");
        givenParsedSubmission();

        mockMvc.perform(multipart("/api/submissions/parse")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk());
    }

    // ---------- submit endpoint ----------

    @Test
    void submit_valid_persistsAndReturnsSubmissionId() throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        given(validationService.validateBusiness(any(CSPSubmissionType.class)))
                .willReturn(SubmissionValidationResult.ok());
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(98765L));

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true))
                .andExpect(jsonPath("$.code").value("OK"))
                .andExpect(jsonPath("$.submissionId").value(98765))
                // The UI navigates by the business number, not the internal id.
                .andExpect(jsonPath("$.submissionNumber").value(998765));

        verify(persistenceService).persist(any(), any(), any());
    }

    @Test
    void submit_valid_returnsTheWarningsOfTheFinalCheck() throws Exception {
        // A warning can first appear at save, after an earlier file in the same batch was saved.
        messageSource.addMessage("invoice.boomnumber.duplicate.warning", Locale.getDefault(),
                "These boom numbers have already been used. {0}");
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(
                new SubmissionValidationResult(true, List.of(SubmissionValidationError.warning("invoice #1 (INV-1)",
                        "invoice.boomnumber.duplicate.warning", new Object[]{"BM-1"})),
                        SubmissionValidationResult.ok().acceptance()));
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(55L));

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true))
                .andExpect(jsonPath("$.submissionId").value(55))
                .andExpect(jsonPath("$.errors.length()").value(1))
                .andExpect(jsonPath("$.errors[0].type").value("WARNING"))
                .andExpect(jsonPath("$.errors[0].message").value(
                        "invoice #1 (INV-1): These boom numbers have already been used. BM-1"));
    }

    @Test
    void submit_appliesEditedMetadataBeforeValidatingAndPersisting() throws Exception {
        // Parsed tree carries the original values; the form fields carry the user's edits.
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        given(validationService.validateBusiness(any(CSPSubmissionType.class)))
                .willReturn(SubmissionValidationResult.ok());
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(42L));

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes()))
                        .param("submissionClientNumber", "00999999")
                        .param("submissionClientLocnCode", "01")
                        .param("monthComplete", "N")
                        .param("sellerSubmission", "N"))
                .andExpect(status().isOk());

        // The exact tree that is persisted reflects the edits (validate == save).
        ArgumentCaptor<CSPSubmissionType> captor = ArgumentCaptor.forClass(CSPSubmissionType.class);
        verify(persistenceService).persist(captor.capture(), any(), any());
        CSPSubmissionType saved = captor.getValue();
        assertThat(saved.getMonthComplete()).isEqualTo("N");
        assertThat(saved.getCSPSubmitter().getSubmissionClientNumber()).isEqualTo("00999999");
        assertThat(saved.getCSPSubmitter().getSubmissionClientLocnCode()).isEqualTo("01");
        assertThat(saved.getCSPSubmitter().getSellerSubmission()).isEqualTo(SellerSubmissionType.N);
        // The same tree was the one business-validated.
        verify(validationService).validateBusiness(saved);
    }

    @Test
    void submit_editedEmailAndTelephone_overrideEnvelopeAndArePersisted() throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        given(validationService.validateBusiness(any(CSPSubmissionType.class)))
                .willReturn(SubmissionValidationResult.ok());
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(11L));

        // ESF envelope carries one set of contact details; the form fields carry edits.
        String esf = """
                <esf:ESFSubmission xmlns:esf="http://www.for.gov.bc.ca/schema/esf">
                  <esf:submissionMetadata>
                    <esf:emailAddress>mailto:parsed@example.com</esf:emailAddress>
                    <esf:telephoneNumber>2500000000</esf:telephoneNumber>
                  </esf:submissionMetadata>
                </esf:ESFSubmission>""";

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", esf.getBytes()))
                        .param("email", "edited@example.com")
                        .param("telephone", "2505551234"))
                .andExpect(status().isOk());

        // The edited values win over the envelope values.
        verify(persistenceService).persist(any(), eq("edited@example.com"), eq("2505551234"));
    }

    @Test
    void submit_clearedContact_persistsNullAndDoesNotResurrectEnvelope() throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        given(validationService.validateBusiness(any(CSPSubmissionType.class)))
                .willReturn(SubmissionValidationResult.ok());
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(12L));

        String esf = """
                <esf:ESFSubmission xmlns:esf="http://www.for.gov.bc.ca/schema/esf">
                  <esf:submissionMetadata>
                    <esf:emailAddress>mailto:parsed@example.com</esf:emailAddress>
                    <esf:telephoneNumber>2503878363</esf:telephoneNumber>
                  </esf:submissionMetadata>
                </esf:ESFSubmission>""";

        // The form fields are the source of truth: cleared (blank) email/telephone are
        // persisted as null — the envelope values are NOT resurrected.
        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", esf.getBytes()))
                        .param("email", "")
                        .param("telephone", ""))
                .andExpect(status().isOk());

        verify(persistenceService).persist(any(), isNull(), isNull());
    }

    @Test
    void submit_invalid_returns422AndDoesNotPersist() throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.error("invoice #1 (INV-1)", "invoice.fob.required.error", new Object[0])));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(failed);

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.submissionId").value(nullValue()))
                .andExpect(jsonPath("$.submissionNumber").value(nullValue()))
                .andExpect(jsonPath("$.errors[0].messageKey").value("invoice.fob.required.error"));

        verify(persistenceService, never()).persist(any(), any(), any());
    }

    @Test
    void submit_mixedFile_returns422NotSavedWithThePreviewMessage() throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        SubmissionValidationResult partial = new SubmissionValidationResult(
                true,
                List.of(SubmissionValidationError.error("invoice #2 (INV-BAD)",
                        "invoice.fob.required.error", new Object[0])),
                new SubmissionAcceptance(List.of("INV-GOOD"), List.of("INV-BAD")));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(partial);

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("INVOICES_REJECTED"))
                .andExpect(jsonPath("$.message").value(MIXED_FILE_MESSAGE))
                .andExpect(jsonPath("$.submissionNumber").value(nullValue()))
                .andExpect(jsonPath("$.rejectedInvoices[0]").value("INV-BAD"));

        verify(persistenceService, never()).persist(any(), any(), any());
    }

    @ParameterizedTest
    @ValueSource(strings = {"/api/submissions/validate/business", "/api/submissions/submit"})
    void everyInvoiceRejected_previewAndSubmitGiveTheSameVerdict(String endpoint) throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        SubmissionValidationResult allRejected = new SubmissionValidationResult(
                false,
                List.of(SubmissionValidationError.error("invoice #1 (INV-BAD)",
                        "invoice.fob.required.error", new Object[0])),
                new SubmissionAcceptance(List.of(), List.of("INV-BAD")));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(allRejected);

        mockMvc.perform(multipart(endpoint)
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.message").value(
                        "Submission failed validation. No invoices from this file are saved."))
                .andExpect(jsonPath("$.rejectedInvoices[0]").value("INV-BAD"));

        verify(persistenceService, never()).persist(any(), any(), any());
    }

    // ---------- submitter telephone (legacy TelephoneNumberType: exactly 10 digits) ----------

    private static byte[] esfWithTelephone(String telephone) {
        return ("""
                <esf:ESFSubmission xmlns:esf="http://www.for.gov.bc.ca/schema/esf">
                  <esf:submissionMetadata>
                    <esf:emailAddress>mailto:jane.doe@example.com</esf:emailAddress>
                    <esf:telephoneNumber>%s</esf:telephoneNumber>
                  </esf:submissionMetadata>
                </esf:ESFSubmission>""").formatted(telephone).getBytes();
    }

    @Test
    void business_envelopeTelephoneNotTenDigits_failsOnTheSubmission() throws Exception {
        // First preview: no telephone field is sent, so the envelope's value is checked.
        messageSource.addMessage("submission.telephone.pattern.error", Locale.getDefault(),
                "Telephone Number must be 10 digits.");
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", esfWithTelephone("250-555-1234"))))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("submission.telephone.pattern.error"))
                .andExpect(jsonPath("$.errors[0].type").value("ERROR"))
                .andExpect(jsonPath("$.errors[0].message").value("submission: Telephone Number must be 10 digits."));
    }

    @Test
    void business_envelopeTelephoneOfTenDigits_passes() throws Exception {
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", esfWithTelephone("2505551234"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));
    }

    @ParameterizedTest
    @ValueSource(strings = {"2505551234", " 2505551234 ", ""})
    void business_editedTelephone_isCheckedInsteadOfTheEnvelope(String telephone) throws Exception {
        // A corrected (or cleared) form value wins over the envelope's bad one.
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", esfWithTelephone("250-555-1234")))
                        .param("telephone", telephone))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.valid").value(true));
    }

    @ParameterizedTest
    @ValueSource(strings = {"250-555-1234", "250 555 1234", "(250)5551234", "250555123", "25055512345", "250555123x"})
    void business_editedTelephoneNotTenDigits_fails(String telephone) throws Exception {
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes()))
                        .param("telephone", telephone))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("submission.telephone.pattern.error"));
    }

    @Test
    void business_badTelephone_isReportedAlongsideTheRuleErrors() throws Exception {
        givenParsedSubmission();
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.error("invoice #1 (INV-1)", "invoice.fob.required.error", new Object[0])));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(failed);

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes()))
                        .param("telephone", "250-555-1234"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errors.length()").value(2))
                .andExpect(jsonPath("$.errors[0].messageKey").value("submission.telephone.pattern.error"))
                .andExpect(jsonPath("$.errors[1].messageKey").value("invoice.fob.required.error"));
    }

    @Test
    void submit_telephoneNotTenDigits_returns422AndDoesNotPersist() throws Exception {
        // Would otherwise fail the SUBMITTER_PHONE VARCHAR2(10) insert with ORA-12899.
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", esfWithTelephone("2505551234")))
                        .param("telephone", "250-555-1234"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.submissionId").value(nullValue()))
                .andExpect(jsonPath("$.errors[0].messageKey").value("submission.telephone.pattern.error"));

        verify(persistenceService, never()).persist(any(), any(), any());
    }

    @Test
    void submit_envelopeTelephoneCorrectedOnTheForm_persistsTheFormValue() throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(SubmissionValidationResult.ok());
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(13L));

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("submission.xml", esfWithTelephone("250-555-1234")))
                        .param("email", "jane.doe@example.com")
                        .param("telephone", " 2505551234 "))
                .andExpect(status().isOk());

        verify(persistenceService).persist(any(), eq("jane.doe@example.com"), eq("2505551234"));
    }

    @Test
    void submit_structuralInvalid_returns422AndDoesNotValidateOrPersist() throws Exception {
        messageSource.addMessage("FORMAT_UNRECOGNIZED", Locale.getDefault(), "could not detect format");
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                SubmissionValidationError.of("FORMAT_UNRECOGNIZED", new Object[0])));
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(failed, null));

        mockMvc.perform(multipart("/api/submissions/submit")
                        .file(file("x.txt", "{".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.valid").value(false))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.errors[0].messageKey").value("FORMAT_UNRECOGNIZED"));

        verify(validationService, never()).validateBusiness(any(CSPSubmissionType.class));
        verify(persistenceService, never()).persist(any(), any(), any());
    }

    @Test
    void submit_missingFile_returns400() throws Exception {
        mockMvc.perform(multipart("/api/submissions/submit"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("UPLOAD_MISSING"));

        verify(persistenceService, never()).persist(any(), any(), any());
    }

    // ---------- edge branches (direct invocation) ----------

    private CspSubmissionController controller() {
        return new CspSubmissionController(
                validationService, envelopeStripper, persistenceService, new SubmitterResolver(), messageSource,
                new SubmissionUpload(virusScanService));
    }

    @Test
    void parse_nullFile_returns400Missing() {
        var resp = controller().parse(null);
        assertThat(resp.getStatusCode().value()).isEqualTo(400);
        assertThat(resp.getBody()).isNotNull();
        assertThat(resp.getBody().code()).isEqualTo("UPLOAD_MISSING");
    }

    @Test
    void parse_unreadableFile_returns400Unreadable() throws Exception {
        MultipartFile file = mock(MultipartFile.class);
        given(file.isEmpty()).willReturn(false);
        given(file.getBytes()).willThrow(new IOException("boom"));

        var resp = controller().parse(file);
        assertThat(resp.getStatusCode().value()).isEqualTo(400);
        assertThat(resp.getBody().code()).isEqualTo("UPLOAD_UNREADABLE");
    }

    @Test
    void parse_emptyFile_returns400Missing() {
        var resp = controller().parse(file("empty.xml", new byte[0]));
        assertThat(resp.getStatusCode().value()).isEqualTo(400);
        assertThat(resp.getBody().code()).isEqualTo("UPLOAD_MISSING");
    }

    @Test
    void submit_emptyFile_returns400Missing() {
        var resp = controller().submit(file("empty.xml", new byte[0]), null, null, null, null, null, null);
        assertThat(resp.getStatusCode().value()).isEqualTo(400);
        assertThat(resp.getBody().code()).isEqualTo("UPLOAD_MISSING");
    }

    @Test
    void validateStructural_emptyFile_returns400Missing() {
        var resp = controller().validateStructural(file("empty.xml", new byte[0]));
        assertThat(resp.getStatusCode().value()).isEqualTo(400);
        assertThat(resp.getBody().code()).isEqualTo("UPLOAD_MISSING");
    }

    @Test
    void parse_validResultButNullSubmission_returns422() {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(SubmissionValidationResult.ok(), null));

        var resp = controller().parse(file("x.xml", "<csp:CSPSubmission/>".getBytes()));
        assertThat(resp.getStatusCode().value()).isEqualTo(422);
        assertThat(resp.getBody().code()).isEqualTo("VALIDATION_ERROR");
    }

    @Test
    void parse_invoiceWithNullDetailsAndDate_and_nullSellerSubmission_mapsNulls() throws Exception {
        // Submitter present but seller-submission flag null, one invoice with no
        // details and no date → every conditional-null mapping arm is exercised.
        CSPSubmissionType submission = new CSPSubmissionType();
        submission.setMonthComplete("N");
        CSPSubmitterType submitter = new CSPSubmitterType();
        submitter.setSubmissionClientNumber("00012345");
        submission.setCSPSubmitter(submitter); // sellerSubmission left null
        CSPInvoiceType invoice = new CSPInvoiceType();
        invoice.setInvoiceNumber("INV-1"); // no details, no date
        submission.getCSPInvoice().add(invoice);
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), submission));

        mockMvc.perform(multipart("/api/submissions/parse")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.submission.sellerSubmission").value(nullValue()))
                .andExpect(jsonPath("$.submission.invoices[0].invoiceDate").value(nullValue()))
                .andExpect(jsonPath("$.submission.invoices[0].maturity").value(nullValue()))
                .andExpect(jsonPath("$.submission.invoices[0].totalPieces").value(nullValue()));
    }

    @Test
    void parse_nullSubmitter_mapsSubmitterFieldsToNull() throws Exception {
        CSPSubmissionType submission = new CSPSubmissionType();
        submission.setMonthComplete("Y");
        submission.setCSPSubmitter(null);
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), submission));

        mockMvc.perform(multipart("/api/submissions/parse")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.submission.sellerSubmission").value(nullValue()))
                .andExpect(jsonPath("$.submission.submissionClientNumber").value(nullValue()))
                .andExpect(jsonPath("$.submission.submissionClientLocnCode").value(nullValue()));
    }

    @Test
    void submit_nullFile_returns400Missing() {
        var resp = controller().submit(null, null, null, null, null, null, null);
        assertThat(resp.getStatusCode().value()).isEqualTo(400);
        assertThat(resp.getBody().code()).isEqualTo("UPLOAD_MISSING");
        verify(persistenceService, never()).persist(any(), any(), any());
    }

    @Test
    void submit_unreadableFile_returns400Unreadable() throws Exception {
        MultipartFile file = mock(MultipartFile.class);
        given(file.isEmpty()).willReturn(false);
        given(file.getBytes()).willThrow(new IOException("boom"));

        var resp = controller().submit(file, null, null, null, null, null, null);
        assertThat(resp.getStatusCode().value()).isEqualTo(400);
        assertThat(resp.getBody().code()).isEqualTo("UPLOAD_UNREADABLE");
        verify(persistenceService, never()).persist(any(), any(), any());
    }

    @Test
    void submit_validResultButNullSubmission_returns422() {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(SubmissionValidationResult.ok(), null));

        var resp = controller().submit(
                file("x.xml", "<csp:CSPSubmission/>".getBytes()), null, null, null, null, null, null);
        assertThat(resp.getStatusCode().value()).isEqualTo(422);
        assertThat(resp.getBody().code()).isEqualTo("VALIDATION_ERROR");
        verify(persistenceService, never()).persist(any(), any(), any());
    }

    @Test
    void submit_nullSubmitter_skipsMetadataEditsAndPersists() {
        // A parsed tree with no submitter: applyMetadataEdits must short-circuit
        // rather than NPE, and the submission still flows through to persistence.
        CSPSubmissionType submission = new CSPSubmissionType();
        submission.setCSPSubmitter(null);
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), submission));
        given(validationService.validateBusiness(any(CSPSubmissionType.class)))
                .willReturn(SubmissionValidationResult.ok());
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(7L));

        var resp = controller().submit(
                file("x.xml", "<csp:CSPSubmission/>".getBytes()), "00999999", "01", "Y", "Y",
                "seller@example.com", "2505551234");
        assertThat(resp.getStatusCode().value()).isEqualTo(200);
        // monthComplete edit still applied (it does not depend on the submitter).
        assertThat(submission.getMonthComplete()).isEqualTo("Y");
        // The edited email/telephone are persisted alongside the tree.
        verify(persistenceService).persist(submission, "seller@example.com", "2505551234");
    }

    @ParameterizedTest
    @ValueSource(strings = {"Y", "MAYBE"})
    void submit_sellerSubmissionEdit_onlyAppliesValidYorN(String value) throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        given(validationService.validateBusiness(any(CSPSubmissionType.class)))
                .willReturn(SubmissionValidationResult.ok());
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(1L));

        ArgumentCaptor<CSPSubmissionType> captor = ArgumentCaptor.forClass(CSPSubmissionType.class);
        controller().submit(file("x.xml", "<csp:CSPSubmission/>".getBytes()), null, null, null, value, null, null);
        verify(persistenceService).persist(captor.capture(), any(), any());

        SellerSubmissionType seller = captor.getValue().getCSPSubmitter().getSellerSubmission();
        if ("Y".equals(value)) {
            assertThat(seller).isEqualTo(SellerSubmissionType.Y);
        } else {
            // Out-of-range value is ignored, leaving the parsed value (Y) untouched.
            assertThat(seller).isEqualTo(SellerSubmissionType.Y);
        }
    }

    @Test
    void submit_blankMetadataParams_areIgnored() throws Exception {
        given(validationService.parse(any())).willReturn(
                new StructuralValidationService.ValidationOutcome(
                        SubmissionValidationResult.ok(), sampleSubmission()));
        given(validationService.validateBusiness(any(CSPSubmissionType.class)))
                .willReturn(SubmissionValidationResult.ok());
        given(persistenceService.persist(any(), any(), any())).willReturn(persisted(1L));

        ArgumentCaptor<CSPSubmissionType> captor = ArgumentCaptor.forClass(CSPSubmissionType.class);
        controller().submit(file("x.xml", "<csp:CSPSubmission/>".getBytes()), "  ", "  ", "  ", "  ", "  ", "  ");
        verify(persistenceService).persist(captor.capture(), any(), any());

        // Blank edits do not overwrite the parsed values.
        CSPSubmissionType saved = captor.getValue();
        assertThat(saved.getMonthComplete()).isEqualTo("Y");
        assertThat(saved.getCSPSubmitter().getSubmissionClientNumber()).isEqualTo("00012345");
    }

    @Test
    void validateStructural_nullFile_returns400Missing() {
        var resp = controller().validateStructural(null);
        assertThat(resp.getStatusCode().value()).isEqualTo(400);
        assertThat(resp.getBody().code()).isEqualTo("UPLOAD_MISSING");
    }

    @Test
    void business_errorWithNullSeverity_defaultsToErrorType() throws Exception {
        // A message carrying no explicit severity is reported as an ERROR.
        SubmissionValidationResult failed = SubmissionValidationResult.failed(List.of(
                new SubmissionValidationError("invoice INV-1", "some.code", new Object[0], null)));
        givenParsedSubmission();
        given(validationService.validateBusiness(any(CSPSubmissionType.class))).willReturn(failed);

        mockMvc.perform(multipart("/api/submissions/validate/business")
                        .file(file("submission.xml", "<csp:CSPSubmission/>".getBytes())))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.errors[0].type").value("ERROR"));
    }
}
