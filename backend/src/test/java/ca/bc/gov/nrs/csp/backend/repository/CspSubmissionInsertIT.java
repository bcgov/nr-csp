package ca.bc.gov.nrs.csp.backend.repository;

import ca.bc.gov.nrs.csp.backend.testsupport.OracleTestContainer;
import ca.bc.gov.nrs.csp.backend.testsupport.RequiresOracle;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/** Runs the shared csp_submission INSERT against real Oracle: legacy hi/lo ids, upload numbers and contact details. */
class CspSubmissionInsertIT {

    private static NamedParameterJdbcTemplate jdbc;
    private static CspSubmissionRepository repo;

    private final List<Long> rowsToDelete = new ArrayList<>();

    @BeforeAll
    static void startOracle() {
        RequiresOracle.assumeDockerAvailable();
        OracleTestContainer.start();
        OracleTestContainer.bootstrap();
        DriverManagerDataSource dataSource = new DriverManagerDataSource(
                OracleTestContainer.getJdbcUrl(), OracleTestContainer.getUsername(), OracleTestContainer.getPassword());
        jdbc = new NamedParameterJdbcTemplate(dataSource);
        repo = new CspSubmissionRepository(jdbc);
    }

    @AfterEach
    void deleteRows() {
        for (Long id : rowsToDelete) {
            jdbc.update("DELETE FROM THE.csp_submission WHERE csp_submission_id = :id", new MapSqlParameterSource("id", id));
        }
        rowsToDelete.clear();
    }

    @Test
    void insert_takesAnIdLegacyHiloCannotHold() {
        long drawn = jdbc.queryForObject("SELECT THE.CSP_SUBMISSION_SEQ.NEXTVAL FROM dual", Map.of(), Long.class);
        // Legacy holds block drawn*50 to drawn*50+49, and an older block holds the raw next value,
        // which is where an insert of the bare NEXTVAL used to fail with ORA-00001.
        seedLegacySubmission(drawn * 50 + 1);
        seedLegacySubmission(drawn + 1);

        Long id = repo.insertSubmission("00012345", "00", "INB", "IDIR\\ENTRY");
        rowsToDelete.add(id);

        assertThat(id).isEqualTo((drawn + 1) * 50);
    }

    @Test
    void uploadGetsANumberFromCspSequence_manualGetsNone_contactDetailsPersist() {
        Long upload = repo.insertSubmission(new CspSubmissionRepository.NewSubmission(
                "00012345", "00", "INB", "Y", 2, "submitter@example.com", "2505550100"), "BCEID\\SUBMITTER");
        rowsToDelete.add(upload);
        Long manual = repo.insertSubmission("00012345", "00", "INB", "IDIR\\ENTRY");
        rowsToDelete.add(manual);

        assertThat(repo.findSubmissionNumber(upload)).hasValueSatisfying(number ->
                assertThat(number).isGreaterThanOrEqualTo(3_000_000L));
        assertThat(repo.findSubmissionNumber(manual)).isEmpty();
        assertThat(upload % 50).isZero();
        assertThat(manual % 50).isZero();

        assertThat(contactAndCount(upload))
                .containsEntry("SUBMITTER_EMAIL", "submitter@example.com")
                .containsEntry("SUBMITTER_PHONE", "2505550100")
                .containsEntry("NUMBER_INVOICES_SUBMITTED", 2);
        assertThat(contactAndCount(manual))
                .containsEntry("SUBMITTER_EMAIL", null)
                .containsEntry("SUBMITTER_PHONE", null)
                .containsEntry("NUMBER_INVOICES_SUBMITTED", 1);
    }

    private void seedLegacySubmission(long id) {
        jdbc.update("INSERT INTO THE.csp_submission (csp_submission_id, csp_submission_status_code, client_number,"
                        + " client_locn_code, revision_count) VALUES (:id, 'COM', '00012345', '00', 0)",
                new MapSqlParameterSource("id", id));
        rowsToDelete.add(id);
    }

    private Map<String, Object> contactAndCount(Long id) {
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT submitter_email, submitter_phone, number_invoices_submitted FROM THE.csp_submission"
                        + " WHERE csp_submission_id = :id",
                new MapSqlParameterSource("id", id));
        Object count = row.get("NUMBER_INVOICES_SUBMITTED");
        row.put("NUMBER_INVOICES_SUBMITTED", count == null ? null : ((Number) count).intValue());
        return row;
    }
}
