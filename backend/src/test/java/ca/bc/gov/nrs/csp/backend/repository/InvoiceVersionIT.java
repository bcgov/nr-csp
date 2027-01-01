package ca.bc.gov.nrs.csp.backend.repository;

import ca.bc.gov.nrs.csp.backend.service.model.LastSave;
import ca.bc.gov.nrs.csp.backend.testsupport.OracleTestContainer;
import ca.bc.gov.nrs.csp.backend.testsupport.RequiresOracle;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import javax.sql.DataSource;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Optional;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

/** Runs the invoice version and lock SQL against real Oracle, including the legacy CSP write patterns. */
class InvoiceVersionIT {

    private static final long INVOICE_ID = 900L;

    private static NamedParameterJdbcTemplate jdbc;
    private static InvoiceRepository repo;
    private static TransactionTemplate transaction;

    @BeforeAll
    static void startOracle() {
        RequiresOracle.assumeDockerAvailable();
        OracleTestContainer.start();
        OracleTestContainer.bootstrap();
        DataSource dataSource = OracleTestContainer.dataSource();
        jdbc = new NamedParameterJdbcTemplate(dataSource);
        repo = new InvoiceRepository(jdbc);
        transaction = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
    }

    @BeforeEach
    void seedInvoiceWithOneLine() {
        execute("DELETE FROM THE.coastal_log_sale_detail WHERE coastal_log_sale_id = 900");
        execute("DELETE FROM THE.coastal_log_sale WHERE coastal_log_sale_id IN (900, 901)");
        execute("INSERT INTO THE.coastal_log_sale (coastal_log_sale_id, revision_count, update_timestamp, csp_submission_id) "
                + "VALUES (900, 3, TO_DATE('2026-11-17 14:00:00', 'YYYY-MM-DD HH24:MI:SS'), 77)");
        execute("INSERT INTO THE.coastal_log_sale_detail (coastal_log_sale_detail_id, coastal_log_sale_id, revision_count) "
                + "VALUES (9001, 900, 1)");
    }

    @Test
    void version_combinesHeaderRevisionTimestampAndLines() {
        assertThat(repo.findVersion(INVOICE_ID)).isEqualTo("3.20261117140000.1.1");
    }

    @Test
    void findEntryDate_returnsTheEntryDayNotTheInvoiceDate() {
        execute("UPDATE THE.coastal_log_sale SET entry_timestamp = TO_DATE('2026-11-27 23:30:00', 'YYYY-MM-DD HH24:MI:SS'), "
                + "client_invoice_date = DATE '2026-11-20' WHERE coastal_log_sale_id = 900");

        assertThat(repo.findEntryDate(INVOICE_ID)).isEqualTo(LocalDate.of(2026, 11, 27));
        assertThat(repo.findEntryDate(999L)).isNull();
    }

    @Test
    void lockVersion_returnsTheVersionInsideATransaction() {
        Optional<String> locked = transaction.execute(status -> repo.lockVersion(INVOICE_ID));

        Optional<String> missing = transaction.execute(status -> repo.lockVersion(404L));

        assertThat(locked).contains("3.20261117140000.1.1");
        assertThat(missing).isEmpty();
    }

    @Test
    void legacyLineAdd_withNoHeaderWrite_changesVersion() {
        String before = repo.findVersion(INVOICE_ID);

        execute("INSERT INTO THE.coastal_log_sale_detail (coastal_log_sale_detail_id, coastal_log_sale_id, revision_count) "
                + "VALUES (9002, 900, 0)");

        assertThat(repo.findVersion(INVOICE_ID)).isNotEqualTo(before);
    }

    @Test
    void legacyLineEdit_withHeaderTimestampOnly_changesVersion() {
        String before = repo.findVersion(INVOICE_ID);

        execute("UPDATE THE.coastal_log_sale_detail SET revision_count = revision_count + 1 WHERE coastal_log_sale_detail_id = 9001");
        execute("UPDATE THE.coastal_log_sale SET update_timestamp = SYSDATE WHERE coastal_log_sale_id = 900");

        assertThat(repo.findVersion(INVOICE_ID)).isNotEqualTo(before);
    }

    @Test
    void incrementRevisionCount_changesVersion() {
        String before = repo.findVersion(INVOICE_ID);

        repo.incrementRevisionCount(INVOICE_ID, "it-user");

        assertThat(repo.findVersion(INVOICE_ID)).isNotEqualTo(before);
    }

    @Test
    void findLastSave_isTheNewestOfTheHeaderAndItsLines() {
        execute("UPDATE THE.coastal_log_sale SET update_userid = 'IDIR\\HEADER' WHERE coastal_log_sale_id = 900");
        assertThat(repo.findLastSave(INVOICE_ID))
                .isEqualTo(new LastSave(LocalDateTime.of(2026, 11, 17, 14, 0), "IDIR\\HEADER"));

        // A legacy line add writes the line only.
        execute("INSERT INTO THE.coastal_log_sale_detail (coastal_log_sale_detail_id, coastal_log_sale_id, revision_count, "
                + "update_userid, update_timestamp) VALUES (9002, 900, 0, 'IDIR\\LINE', "
                + "TO_DATE('2026-11-17 14:35:00', 'YYYY-MM-DD HH24:MI:SS'))");
        assertThat(repo.findLastSave(INVOICE_ID))
                .isEqualTo(new LastSave(LocalDateTime.of(2026, 11, 17, 14, 35), "IDIR\\LINE"));

        assertThat(repo.findLastSave(404L)).isEqualTo(LastSave.UNKNOWN);
    }

    // A submitter move must make open copies of the other invoices stale, but not the invoice being saved.
    @Test
    void incrementRevisionCountOfOtherInvoicesInSubmission_changesOnlyTheSiblingsVersion() {
        execute("INSERT INTO THE.coastal_log_sale (coastal_log_sale_id, revision_count, update_timestamp, csp_submission_id) "
                + "VALUES (901, 1, TO_DATE('2026-11-17 14:00:00', 'YYYY-MM-DD HH24:MI:SS'), 77)");
        String savedBefore = repo.findVersion(INVOICE_ID);
        String siblingBefore = repo.findVersion(901L);

        repo.incrementRevisionCountOfOtherInvoicesInSubmission(77L, INVOICE_ID, "it-user");

        assertThat(repo.findVersion(INVOICE_ID)).isEqualTo(savedBefore);
        assertThat(repo.findVersion(901L)).isNotEqualTo(siblingBefore);
    }

    // Two corrections on one submission: the second waits on the submission-wide lock instead of deadlocking, then
    // sees the sibling version the first one bumped, so its stale save gets a 409.
    @Test
    void concurrentCorrections_onOneSubmission_queueInsteadOfDeadlocking() throws Exception {
        execute("INSERT INTO THE.coastal_log_sale (coastal_log_sale_id, revision_count, update_timestamp, csp_submission_id) "
                + "VALUES (901, 1, TO_DATE('2026-11-17 14:00:00', 'YYYY-MM-DD HH24:MI:SS'), 77)");
        String siblingBefore = repo.findVersion(901L);
        ExecutorService other = Executors.newSingleThreadExecutor();
        try {
            AtomicReference<Future<String>> second = new AtomicReference<>();
            transaction.executeWithoutResult(status -> {
                assertThat(repo.lockVersionWithSubmissionInvoices(INVOICE_ID)).isPresent();
                second.set(other.submit(() -> transaction.execute(s -> repo.lockVersionWithSubmissionInvoices(901L)
                        .orElseThrow())));
                sleepQuietly(500);
                assertThat(second.get()).isNotDone();
                repo.incrementRevisionCountOfOtherInvoicesInSubmission(77L, INVOICE_ID, "it-first");
            });

            String siblingSeenBySecond = second.get().get(30, TimeUnit.SECONDS);

            assertThat(siblingSeenBySecond).isNotEqualTo(siblingBefore);
        } finally {
            other.shutdownNow();
        }
    }

    private static void sleepQuietly(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private static void execute(String sql) {
        jdbc.update(sql, new MapSqlParameterSource());
    }
}
