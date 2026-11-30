package ca.bc.gov.nrs.csp.backend.repository;

import ca.bc.gov.nrs.csp.backend.exception.ConflictException;
import ca.bc.gov.nrs.csp.backend.repository.InvoiceRepository.RelatedInvoice;
import ca.bc.gov.nrs.csp.backend.testsupport.OracleTestContainer;
import ca.bc.gov.nrs.csp.backend.testsupport.RequiresOracle;
import ca.bc.gov.nrs.csp.backend.util.constants.ConstantsCode;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** Runs the replace/adjust original lookup and link insert against real Oracle. */
class RelatedInvoiceLookupIT {

    private static final String INVOICE_NUMBER = "TEST-ORIG";
    private static final String SELLER = "00009001";
    private static final String BUYER = "00009002";
    private static final String UNRELATED = "00009003";
    private static final String LOCATION = "00";
    private static final long BUYER_SUBMISSION = 9201L;
    private static final long SELLER_SUBMISSION = 9202L;
    private static final long CANCELLED_ID = 919L;
    private static final long ORIGINAL_ID = 920L;
    private static final long SELLER_COPY_ID = 921L;
    private static final long REPLACEMENT_ID = 930L;
    private static final long ADJUSTMENT_ID = 931L;
    private static final long UPLOAD_SUBMISSION = 9203L;
    private static final long UPLOADED_ID = 932L;

    private static DriverManagerDataSource dataSource;
    private static NamedParameterJdbcTemplate jdbc;
    private static InvoiceRepository invoiceRepo;

    @BeforeAll
    static void startOracle() {
        RequiresOracle.assumeDockerAvailable();
        OracleTestContainer.start();
        OracleTestContainer.bootstrap();
        dataSource = new DriverManagerDataSource(
                OracleTestContainer.getJdbcUrl(), OracleTestContainer.getUsername(), OracleTestContainer.getPassword());
        jdbc = new NamedParameterJdbcTemplate(dataSource);
        invoiceRepo = new InvoiceRepository(jdbc);
    }

    @BeforeEach
    void seedOriginalSubmittedByTheBuyer() {
        execute("DELETE FROM THE.coastal_log_sale_rltd_invc WHERE coastal_log_sale_id IN (930, 931, 932)");
        execute("DELETE FROM THE.coastal_log_sale WHERE coastal_log_sale_id BETWEEN 919 AND 932");
        execute("DELETE FROM THE.csp_submission WHERE csp_submission_id IN (9201, 9202, 9203)");
        execute("INSERT INTO THE.csp_submission (csp_submission_id, client_number, client_locn_code, revision_count)"
                + " VALUES (9201, '" + BUYER + "', '00', 0)");
        execute("INSERT INTO THE.csp_submission (csp_submission_id, client_number, client_locn_code, revision_count)"
                + " VALUES (9202, '" + SELLER + "', '00', 0)");
        // The buyer submitted it, so its submission client is the buyer; the seller only appears as seller.
        insertInvoice(ORIGINAL_ID, BUYER_SUBMISSION, INVOICE_NUMBER, ConstantsCode.INVENTRYSTATUS_APPROVED);
        insertInvoice(REPLACEMENT_ID, SELLER_SUBMISSION, "TEST-REPL", ConstantsCode.INVENTRYSTATUS_DRAFT);
        insertInvoice(ADJUSTMENT_ID, BUYER_SUBMISSION, "TEST-ADJ", ConstantsCode.INVENTRYSTATUS_DRAFT);
    }

    @Test
    void lookup_findsTheOriginalForEitherParty() {
        assertThat(ids(invoiceRepo.findByInvoiceNoAndClient(INVOICE_NUMBER, SELLER, LOCATION)))
                .containsExactly(ORIGINAL_ID);
        assertThat(ids(invoiceRepo.findByInvoiceNoAndClient(INVOICE_NUMBER, BUYER, LOCATION)))
                .containsExactly(ORIGINAL_ID);
    }

    @Test
    void lookup_refusesAClientThatIsNotAParty() {
        assertThat(invoiceRepo.findByInvoiceNoAndClient(INVOICE_NUMBER, UNRELATED, LOCATION)).isEmpty();
        assertThat(invoiceRepo.findByInvoiceNoAndClient(INVOICE_NUMBER, SELLER, "01")).isEmpty();
    }

    @Test
    void lookup_whenBothPartiesFiledTheNumber_ranksTheClientsOwnCopyFirst() {
        insertInvoice(SELLER_COPY_ID, SELLER_SUBMISSION, INVOICE_NUMBER, ConstantsCode.INVENTRYSTATUS_APPROVED);

        assertThat(ids(invoiceRepo.findByInvoiceNoAndClient(INVOICE_NUMBER, SELLER, LOCATION)))
                .containsExactly(SELLER_COPY_ID, ORIGINAL_ID);
        assertThat(ids(invoiceRepo.findByInvoiceNoAndClient(INVOICE_NUMBER, BUYER, LOCATION)))
                .containsExactly(ORIGINAL_ID, SELLER_COPY_ID);
    }

    @Test
    void lookup_ranksALiveCopyBeforeAnOlderCancelledOne() {
        insertInvoice(CANCELLED_ID, BUYER_SUBMISSION, INVOICE_NUMBER, ConstantsCode.INVENTRYSTATUS_CANCELLED);

        List<RelatedInvoice> matches = invoiceRepo.findByInvoiceNoAndClient(INVOICE_NUMBER, SELLER, LOCATION);

        assertThat(ids(matches)).containsExactly(ORIGINAL_ID, CANCELLED_ID);
        assertThat(matches.get(1).invoiceStatusCode()).isEqualTo(ConstantsCode.INVENTRYSTATUS_CANCELLED);
    }

    @Test
    void resave_keepsTheExistingLinkWhenABetterRankedCopyAppears() {
        invoiceRepo.replaceRelatedInvoices(REPLACEMENT_ID, ConstantsCode.INVRELATETYPE_REPLACE,
                INVOICE_NUMBER, SELLER, LOCATION, "TEST-USER");
        insertInvoice(SELLER_COPY_ID, SELLER_SUBMISSION, INVOICE_NUMBER, ConstantsCode.INVENTRYSTATUS_APPROVED);

        assertThat(invoiceRepo.replaceRelatedInvoices(REPLACEMENT_ID, ConstantsCode.INVRELATETYPE_REPLACE,
                INVOICE_NUMBER, SELLER, LOCATION, "TEST-USER")).containsExactly(ORIGINAL_ID);
        assertThat(linkedOriginal(REPLACEMENT_ID, ConstantsCode.INVRELATETYPE_REPLACE)).containsExactly(ORIGINAL_ID);
    }

    @Test
    void sellerReplacementAndBuyerAdjustment_linkToTheExactOriginal() {
        assertThat(invoiceRepo.replaceRelatedInvoices(REPLACEMENT_ID, ConstantsCode.INVRELATETYPE_REPLACE,
                INVOICE_NUMBER, SELLER, LOCATION, "TEST-USER")).containsExactly(ORIGINAL_ID);
        assertThat(invoiceRepo.replaceRelatedInvoices(ADJUSTMENT_ID, ConstantsCode.INVRELATETYPE_ADJUST,
                INVOICE_NUMBER, BUYER, LOCATION, "TEST-USER")).containsExactly(ORIGINAL_ID);

        assertThat(linkedOriginal(REPLACEMENT_ID, ConstantsCode.INVRELATETYPE_REPLACE)).containsExactly(ORIGINAL_ID);
        assertThat(linkedOriginal(ADJUSTMENT_ID, ConstantsCode.INVRELATETYPE_ADJUST)).containsExactly(ORIGINAL_ID);
    }

    @Test
    void unrelatedClient_isRefusedAndLinksNothing() {
        assertThatThrownBy(() -> invoiceRepo.replaceRelatedInvoices(REPLACEMENT_ID,
                ConstantsCode.INVRELATETYPE_REPLACE, INVOICE_NUMBER, UNRELATED, LOCATION, "TEST-USER"))
                .isInstanceOf(ConflictException.class);

        assertThat(linkedOriginal(REPLACEMENT_ID, ConstantsCode.INVRELATETYPE_REPLACE)).isEmpty();
    }

    @Test
    void originalThatStopsMatchingBeforeTheLinkIsWritten_rollsBackTheWholeSubmission() {
        NamedParameterJdbcTemplate otherSession = new NamedParameterJdbcTemplate(new DriverManagerDataSource(
                OracleTestContainer.getJdbcUrl(), OracleTestContainer.getUsername(),
                OracleTestContainer.getPassword()));
        TransactionTemplate upload = new TransactionTemplate(new DataSourceTransactionManager(dataSource));

        // Same order as the upload save: submission, invoice, then its replace links.
        assertThatThrownBy(() -> upload.executeWithoutResult(status -> {
            execute("INSERT INTO THE.csp_submission"
                    + " (csp_submission_id, client_number, client_locn_code, revision_count)"
                    + " VALUES (9203, '" + SELLER + "', '00', 0)");
            insertInvoice(UPLOADED_ID, UPLOAD_SUBMISSION, "TEST-UPLD", ConstantsCode.INVENTRYSTATUS_DRAFT);
            assertThat(invoiceRepo.findByInvoiceNoAndClient(INVOICE_NUMBER, SELLER, LOCATION)).isNotEmpty();
            // Validation matched; another user then moves the original to a different seller.
            otherSession.update("UPDATE THE.coastal_log_sale SET seller_client_number = :other"
                            + " WHERE coastal_log_sale_id = :id",
                    new MapSqlParameterSource().addValue("other", UNRELATED).addValue("id", ORIGINAL_ID));
            // TEST-ADJ still resolves and is linked first, so the rollback has a link to undo too.
            invoiceRepo.replaceRelatedInvoices(UPLOADED_ID, ConstantsCode.INVRELATETYPE_REPLACE,
                    "TEST-ADJ," + INVOICE_NUMBER, SELLER, LOCATION, "TEST-USER");
        })).isInstanceOf(ConflictException.class).hasMessageContaining(INVOICE_NUMBER);

        assertThat(count("SELECT COUNT(*) FROM THE.csp_submission WHERE csp_submission_id = 9203")).isZero();
        assertThat(count("SELECT COUNT(*) FROM THE.coastal_log_sale WHERE coastal_log_sale_id = 932")).isZero();
        assertThat(count("SELECT COUNT(*) FROM THE.coastal_log_sale_rltd_invc WHERE coastal_log_sale_id = 932"))
                .isZero();
    }

    private static List<Long> ids(List<RelatedInvoice> invoices) {
        return invoices.stream().map(RelatedInvoice::coastalLogSaleId).toList();
    }

    private static List<Long> linkedOriginal(long invoiceId, String refTypeCode) {
        return jdbc.queryForList("SELECT related_coastal_log_sale_id FROM THE.coastal_log_sale_rltd_invc "
                        + "WHERE coastal_log_sale_id = :id AND csp_invoice_ref_type_code = :type",
                new MapSqlParameterSource().addValue("id", invoiceId).addValue("type", refTypeCode), Long.class);
    }

    // Every seeded invoice is between the same seller and buyer; only its submission differs.
    private static void insertInvoice(long id, long submissionId, String invoiceNumber, String status) {
        jdbc.update("""
                INSERT INTO THE.coastal_log_sale (
                    coastal_log_sale_id, csp_submission_id, client_invoice_no, client_invoice_date,
                    log_sale_entry_status_code, csp_invoice_type_code, revision_count,
                    seller_client_number, seller_client_locn_code, buyer_client_number, buyer_client_locn_code,
                    entry_userid, entry_timestamp, update_userid, update_timestamp
                ) VALUES (
                    :id, :submissionId, :invoiceNumber, DATE '2026-11-01', :status, 'PUR', 0,
                    :seller, '00', :buyer, '00',
                    'TEST-USER', SYSDATE, 'TEST-USER', SYSDATE
                )
                """, new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("submissionId", submissionId)
                .addValue("invoiceNumber", invoiceNumber)
                .addValue("status", status)
                .addValue("seller", SELLER)
                .addValue("buyer", BUYER));
    }

    private static int count(String sql) {
        Integer count = jdbc.queryForObject(sql, new MapSqlParameterSource(), Integer.class);
        return count == null ? 0 : count;
    }

    private static void execute(String sql) {
        jdbc.update(sql, new MapSqlParameterSource());
    }
}
