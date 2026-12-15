package ca.bc.gov.nrs.csp.backend.repository;

import ca.bc.gov.nrs.csp.backend.controller.dto.submissionhistory.SubmissionDetailResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.submissionhistory.SubmissionHistoryRowResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.submissionhistory.SubmissionInvoiceCommentResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.submissionhistory.SubmissionInvoiceResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.submissionhistory.SubmissionLineItemResponse;
import ca.bc.gov.nrs.csp.backend.security.ClientScope;
import ca.bc.gov.nrs.csp.backend.service.model.SearchCriteria;
import ca.bc.gov.nrs.csp.backend.testsupport.OracleTestContainer;
import ca.bc.gov.nrs.csp.backend.testsupport.RequiresOracle;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.data.domain.PageRequest;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;

import javax.sql.DataSource;
import java.sql.Types;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;

// Business BCeID History and Detail after a submitter move, run against real Oracle. The submission now belongs to
// NEW_CLIENT: invoice 7711 is NEW_CLIENT's sale to BUYER, and sibling 7712 is OLD_CLIENT's sale to BUYER.
class SubmissionHistoryScopeIT {

    private static final String OLD_CLIENT = "00001001";
    private static final String NEW_CLIENT = "00002002";
    private static final String BUYER = "00003003";
    private static final String UNRELATED = "00009009";
    private static final long CSP_SUBMISSION_ID = 7701L;
    private static final long SUBMISSION_NUMBER = 88001L;
    private static final long MOVED_INVOICE = 7711L;
    private static final long SIBLING = 7712L;

    private static NamedParameterJdbcTemplate jdbc;
    private static SubmissionHistoryRepository repo;

    @BeforeAll
    static void startOracle() {
        RequiresOracle.assumeDockerAvailable();
        OracleTestContainer.start();
        OracleTestContainer.bootstrap();
        DataSource dataSource = OracleTestContainer.dataSource();
        jdbc = new NamedParameterJdbcTemplate(dataSource);
        repo = new SubmissionHistoryRepository(jdbc);
    }

    @BeforeEach
    void seedAMovedSubmission() {
        execute("DELETE FROM THE.coastal_log_sale_detail WHERE coastal_log_sale_id IN (7711, 7712)");
        execute("DELETE FROM THE.coastal_log_sale WHERE coastal_log_sale_id IN (7711, 7712)");
        execute("DELETE FROM THE.csp_submission WHERE csp_submission_id = 7701");
        execute("INSERT INTO THE.csp_submission (csp_submission_id, submission_id, csp_submission_status_code, "
                + "client_number, client_locn_code, month_complete_ind, entry_userid, entry_timestamp, "
                + "submitter_email, submitter_phone) "
                + "VALUES (7701, 88001, 'INB', '" + NEW_CLIENT + "', '00', 'N', 'it-user', SYSDATE, "
                + "'it@example.com', '2505550100')");
        insertInvoice(MOVED_INVOICE, "IT-MOVED", NEW_CLIENT, null);
        insertInvoice(SIBLING, "IT-SIBLING", OLD_CLIENT, "sibling reviewer note");
    }

    @ParameterizedTest
    @CsvSource({"00002002, 01, 1", "00003003, 00, 1", "00002002, 00, 0", "00003003, 01, 0"})
    void invoiceSearchKeepsClientAndLocationTogether(String client, String location, int matches) {
        execute("UPDATE THE.coastal_log_sale SET seller_client_locn_code = '01' WHERE coastal_log_sale_id = 7711");
        SearchCriteria criteria = new SearchCriteria(null, null, null, null, client, location,
                null, "IT-MOVED", null, null, null, null);
        var results = new SearchRepository(jdbc).search(criteria, PageRequest.of(0, 10));
        assertThat(results.getContent()).hasSize(matches);
        assertThat(results.getTotalElements()).isEqualTo(matches);
    }

    @Test
    void newClient_seesTheInvoiceItSold_butNotTheSiblingItIsNoPartyTo() {
        ClientScope scope = ClientScope.of(List.of(NEW_CLIENT));

        assertThat(listedRow(scope)).hasValueSatisfying(row -> {
            assertThat(row.invoiceCount()).isEqualTo(1);
            assertThat(row.commentedInvoiceCount()).isZero();
            assertThat(row.submittedBy()).isEqualTo("it-user");
        });
        SubmissionDetailResponse detail = repo.findDetail(SUBMISSION_NUMBER, scope).orElseThrow();
        assertSubmitterShown(detail);
        assertThat(detail.invoices()).extracting(SubmissionInvoiceResponse::coastalLogSaleId).containsExactly(MOVED_INVOICE);
        assertThat(detail.lineItems()).extracting(SubmissionLineItemResponse::coastalLogSaleId).containsExactly(MOVED_INVOICE);
        assertThat(detail.adminComment()).isNull();
        assertThat(repo.findInvoiceComments(CSP_SUBMISSION_ID, scope))
                .extracting(SubmissionInvoiceCommentResponse::invoiceNumber).containsExactly("IT-MOVED");
    }

    @Test
    void oldClient_stillSeesTheSiblingItSold_butNotTheMovedInvoice() {
        execute("UPDATE THE.coastal_log_sale SET log_sale_entry_status_code = 'REJ' WHERE coastal_log_sale_id = 7712");
        ClientScope scope = ClientScope.of(List.of(OLD_CLIENT));

        assertThat(listedRow(scope)).hasValueSatisfying(row -> {
            assertThat(row.invoiceCount()).isEqualTo(1);
            assertThat(row.commentedInvoiceCount()).isZero();
            assertThat(row.submittedBy()).isNull();
        });
        SubmissionDetailResponse detail = repo.findDetail(SUBMISSION_NUMBER, scope).orElseThrow();
        assertSubmitterHidden(detail);
        assertThat(detail.invoices()).extracting(SubmissionInvoiceResponse::coastalLogSaleId).containsExactly(SIBLING);
        assertThat(detail.lineItems()).extracting(SubmissionLineItemResponse::coastalLogSaleId).containsExactly(SIBLING);
        assertThat(detail.adminComment()).isNull();
        assertThat(detail.invoices().getFirst().staffComment()).isNull();
        assertThat(repo.findInvoiceComments(CSP_SUBMISSION_ID, scope))
                .extracting(SubmissionInvoiceCommentResponse::invoiceNumber).containsExactly("IT-SIBLING");
    }

    @ParameterizedTest
    @CsvSource({
            "INB, DFT, false", "INB, PRO, false", "COM, APP, false", "COM, UNA, false",
            "INB, REJ, true", "COM, REJ, true", "REJ, REJ, true",
            "INB, CAN, false", "COM, CAN, false", "REJ, CAN, false"
    })
    void onlySubmittingClientSeesEsfReasons(String parent, String status, boolean shared) {
        jdbc.update("UPDATE THE.csp_submission SET csp_submission_status_code = :parent WHERE csp_submission_id = 7701",
                new MapSqlParameterSource("parent", parent));
        jdbc.update("UPDATE THE.coastal_log_sale SET log_sale_entry_status_code = :status, "
                + "reviewer_notes = 'review note' WHERE coastal_log_sale_id = 7711",
                new MapSqlParameterSource("status", status));

        assertCommentVisibility(ClientScope.of(List.of(NEW_CLIENT)), shared ? "review note" : null);
        assertCommentVisibility(ClientScope.of(List.of(BUYER)), null);
    }

    private void assertCommentVisibility(ClientScope scope, String expected) {
        assertThat(listedRow(scope).orElseThrow().commentedInvoiceCount()).isEqualTo(expected == null ? 0 : 1);
        SubmissionDetailResponse detail = repo.findDetail(SUBMISSION_NUMBER, scope).orElseThrow();
        assertThat(detail.adminComment()).isEqualTo(expected);
        assertThat(detail.invoices().getFirst().staffComment()).isEqualTo(expected);
        assertThat(repo.findInvoiceComments(CSP_SUBMISSION_ID, scope).getFirst().comment()).isEqualTo(expected);
    }

    @Test
    void rejectedSubmissionSharesOnlyTheRejectedInvoiceReason() {
        execute("UPDATE THE.csp_submission SET csp_submission_status_code = 'REJ' WHERE csp_submission_id = 7701");
        execute("UPDATE THE.coastal_log_sale SET log_sale_entry_status_code = 'CAN', reviewer_notes = 'internal' "
                + "WHERE coastal_log_sale_id = 7711");
        execute("UPDATE THE.coastal_log_sale SET seller_client_number = '00002002', log_sale_entry_status_code = 'REJ' "
                + "WHERE coastal_log_sale_id = 7712");

        ClientScope client = ClientScope.of(List.of(NEW_CLIENT));
        assertThat(listedRow(client).orElseThrow().commentedInvoiceCount()).isEqualTo(1);
        SubmissionDetailResponse detail = repo.findDetail(SUBMISSION_NUMBER, client).orElseThrow();
        assertThat(detail.adminComment()).isEqualTo("sibling reviewer note");
        assertThat(detail.invoices()).extracting(SubmissionInvoiceResponse::staffComment)
                .containsExactly(null, "sibling reviewer note");
        assertThat(repo.findInvoiceComments(CSP_SUBMISSION_ID, client))
                .extracting(SubmissionInvoiceCommentResponse::comment).containsExactly(null, "sibling reviewer note");
        assertThat(repo.findInvoiceComments(CSP_SUBMISSION_ID, ClientScope.allClients()))
                .extracting(SubmissionInvoiceCommentResponse::comment).containsExactly("internal", "sibling reviewer note");
    }

    @Test
    void manualReviewerNotesRemainStaffOnlyEvenAfterRejection() {
        execute("UPDATE THE.csp_submission SET submission_id = NULL WHERE csp_submission_id = 7701");
        execute("UPDATE THE.coastal_log_sale SET log_sale_entry_status_code = 'REJ', reviewer_notes = 'internal' "
                + "WHERE coastal_log_sale_id = 7711");
        ClientScope submitter = ClientScope.of(List.of(NEW_CLIENT));
        assertThat(listedRow(submitter).orElseThrow().commentedInvoiceCount()).isZero();
        assertThat(repo.findInvoiceComments(CSP_SUBMISSION_ID, submitter).getFirst().comment()).isNull();
        assertThat(repo.findInvoiceComments(CSP_SUBMISSION_ID, ClientScope.allClients()).getFirst().comment())
                .isEqualTo("internal");
    }

    @Test
    void unrelatedClient_seesNothing() {
        ClientScope scope = ClientScope.of(List.of(UNRELATED));

        assertThat(listedRow(scope)).isEmpty();
        assertThat(repo.findDetail(SUBMISSION_NUMBER, scope)).isEmpty();
        assertThat(repo.findInvoiceComments(CSP_SUBMISSION_ID, scope)).isEmpty();
    }

    @Test
    void buyerOfBothInvoices_seesBoth() {
        ClientScope scope = ClientScope.of(List.of(BUYER));

        assertThat(listedRow(scope)).hasValueSatisfying(row -> {
            assertThat(row.invoiceCount()).isEqualTo(2);
            assertThat(row.submittedBy()).isNull();
        });
        SubmissionDetailResponse detail = repo.findDetail(SUBMISSION_NUMBER, scope).orElseThrow();
        assertThat(detail.invoices()).hasSize(2);
        assertSubmitterHidden(detail);
    }

    @Test
    void staff_seeEveryInvoice() {
        ClientScope scope = ClientScope.allClients();

        assertThat(listedRow(scope)).hasValueSatisfying(row -> {
            assertThat(row.invoiceCount()).isEqualTo(2);
            assertThat(row.submittedBy()).isEqualTo("it-user");
        });
        SubmissionDetailResponse detail = repo.findDetail(SUBMISSION_NUMBER, scope).orElseThrow();
        assertThat(detail.invoices()).hasSize(2);
        assertThat(detail.lineItems()).hasSize(2);
        assertThat(detail.adminComment()).isEqualTo("sibling reviewer note");
        assertThat(detail.invoices().getLast().staffComment()).isEqualTo("sibling reviewer note");
        // Submitted By is the entry user; ESF's electronic_submission is not read.
        assertSubmitterShown(detail);
    }

    private static void assertSubmitterShown(SubmissionDetailResponse detail) {
        assertThat(detail.submittedBy()).isEqualTo("it-user");
        assertThat(detail.email()).isEqualTo("it@example.com");
        assertThat(detail.telephone()).isEqualTo("2505550100");
    }

    // Legacy showed an organization only its own submissions, so a buyer or seller on another's sees no submitter.
    private static void assertSubmitterHidden(SubmissionDetailResponse detail) {
        assertThat(detail.submittedBy()).isNull();
        assertThat(detail.email()).isNull();
        assertThat(detail.telephone()).isNull();
    }

    private static Optional<SubmissionHistoryRowResponse> listedRow(ClientScope scope) {
        return repo.search(PageRequest.of(0, 100), scope).getContent().stream()
                .filter(row -> Long.valueOf(CSP_SUBMISSION_ID).equals(row.cspSubmissionId()))
                .findFirst();
    }

    private static void insertInvoice(long id, String invoiceNumber, String seller, String reviewerNotes) {
        jdbc.update("INSERT INTO THE.coastal_log_sale (coastal_log_sale_id, revision_count, update_timestamp, "
                        + "csp_submission_id, client_invoice_no, csp_invoice_type_code, log_sale_entry_status_code, "
                        + "seller_client_number, seller_client_locn_code, buyer_client_number, buyer_client_locn_code, "
                        + "reviewer_notes) VALUES (:id, 0, SYSDATE, 7701, :num, 'SAL', 'PRO', :seller, '00', :buyer, '00', "
                        + ":notes)",
                new MapSqlParameterSource("id", id).addValue("num", invoiceNumber).addValue("seller", seller)
                        .addValue("buyer", BUYER).addValue("notes", reviewerNotes, Types.VARCHAR));
        jdbc.update("INSERT INTO THE.coastal_log_sale_detail (coastal_log_sale_detail_id, coastal_log_sale_id, "
                        + "revision_count, csp_species_grade_xref_id, pieces, volume, price) "
                        + "VALUES (:detailId, :id, 0, 1, 1, 1, 10)",
                new MapSqlParameterSource("detailId", id * 10 + 1).addValue("id", id));
    }

    private static void execute(String sql) {
        jdbc.update(sql, new MapSqlParameterSource());
    }
}
