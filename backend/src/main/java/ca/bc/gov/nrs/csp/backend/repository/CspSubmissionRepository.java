package ca.bc.gov.nrs.csp.backend.repository;

import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public class CspSubmissionRepository {

    private final NamedParameterJdbcTemplate jdbc;

    public CspSubmissionRepository(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record CspSubmission(
            Long submissionId,
            String clientNumber,
            String clientLocnCode,
            String statusCode,
            String monthCompleteInd
    ) {}

    public Optional<CspSubmission> findById(Long submissionId) {
        if (submissionId == null) return Optional.empty();
        String sql = """
                SELECT csp_submission_id, client_number, client_locn_code,
                       csp_submission_status_code, month_complete_ind
                FROM THE.csp_submission
                WHERE csp_submission_id = :id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource("id", submissionId);
        List<CspSubmission> rows = jdbc.query(sql, params, (rs, rowNum) -> new CspSubmission(
                rs.getLong("csp_submission_id"),
                rs.getString("client_number"),
                rs.getString("client_locn_code"),
                rs.getString("csp_submission_status_code"),
                rs.getString("month_complete_ind")
        ));
        return rows.isEmpty() ? Optional.empty() : Optional.of(rows.get(0));
    }

    /**
     * The business submission number allocated to a submission, or empty when it has
     * none (manual entry never allocates one). This is the id the Inbox and Submission
     * History screens show and the detail page is keyed on.
     */
    public Optional<Long> findSubmissionNumber(Long cspSubmissionId) {
        if (cspSubmissionId == null) return Optional.empty();
        String sql = "SELECT submission_id FROM THE.csp_submission WHERE csp_submission_id = :id";
        MapSqlParameterSource params = new MapSqlParameterSource("id", cspSubmissionId);
        List<Long> rows = jdbc.query(sql, params,
                (rs, rowNum) -> RepositoryUtils.getLongNullable(rs, "submission_id"));
        return rows.isEmpty() ? Optional.empty() : Optional.ofNullable(rows.get(0));
    }

    public boolean existsBySubmissionNumber(Long submissionNumber) {
        if (submissionNumber == null) return false;
        String sql = "SELECT COUNT(*) FROM THE.csp_submission WHERE submission_id = :num";
        MapSqlParameterSource params = new MapSqlParameterSource("num", submissionNumber);
        Integer count = jdbc.queryForObject(sql, params, Integer.class);
        return count != null && count > 0;
    }

    /**
     * Fields for a new {@code csp_submission} row.
     *
     * <p>{@code submitterEmail} / {@code submitterPhone} are the submitter's contact
     * details (from the upload form, seeded from the ESF envelope); either may be
     * {@code null}, in which case the corresponding column is left null.
     */
    public record NewSubmission(
            String clientNumber,
            String clientLocnCode,
            String statusCode,
            String monthCompleteInd,
            int numberInvoicesSubmitted,
            String submitterEmail,
            String submitterPhone
    ) {}

    public Long insertSubmission(String clientNumber, String clientLocnCode, String statusCode, String userId) {
        // Single manually-entered invoice: month not complete, one invoice. The manual
        // entry path carries no submitter contact details (email/phone left null) and is
        // NOT assigned a business submission number — that belongs to the upload path.
        return insertSubmission(
                new NewSubmission(clientNumber, clientLocnCode, statusCode, "N", 1, null, null), false, userId);
    }

    /**
     * Inserts a submission from the CSP XML upload path, where a submission carries many
     * invoices and the month-complete indicator comes from the uploaded document. Assigns
     * a business submission number ({@code submission_id}) from
     * {@code CSP_ELECTRONIC_SUBMISSION_SEQ}.
     */
    public Long insertSubmission(NewSubmission submission, String userId) {
        return insertSubmission(submission, true, userId);
    }

    /**
     * Shared INSERT. Only the upload path ({@code allocateSubmissionNumber == true}) is
     * assigned a business submission number ({@code submission_id}) from
     * {@code CSP_ELECTRONIC_SUBMISSION_SEQ}; manual entry leaves that column null.
     */
    private Long insertSubmission(NewSubmission submission, boolean allocateSubmissionNumber, String userId) {
        String submissionIdColumn = allocateSubmissionNumber ? "submission_id, " : "";
        String submissionIdValue = allocateSubmissionNumber ? "THE.CSP_ELECTRONIC_SUBMISSION_SEQ.NEXTVAL, " : "";
        String sql = """
                INSERT INTO THE.csp_submission (
                    csp_submission_id, csp_submission_status_code,
                    client_number, client_locn_code,
                    month_complete_ind, number_invoices_submitted,
                    submitter_email, submitter_phone,
                    %1$srevision_count,
                    entry_userid, entry_timestamp, update_userid, update_timestamp
                ) VALUES (
                    THE.CSP_SUBMISSION_SEQ.NEXTVAL * %3$s, :status,
                    :clientNumber, :clientLocnCode,
                    :monthComplete, :invoiceCount,
                    :submitterEmail, :submitterPhone,
                    %2$s0,
                    :userId, SYSDATE, :userId, SYSDATE
                )
                """.formatted(submissionIdColumn, submissionIdValue, RepositoryUtils.LEGACY_HILO_ALLOCATION_SIZE);
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("status", submission.statusCode())
                .addValue("clientNumber", submission.clientNumber())
                .addValue("clientLocnCode", submission.clientLocnCode())
                .addValue("monthComplete", submission.monthCompleteInd())
                .addValue("invoiceCount", submission.numberInvoicesSubmitted())
                .addValue("submitterEmail", submission.submitterEmail())
                .addValue("submitterPhone", submission.submitterPhone())
                .addValue("userId", userId);

        KeyHolder keyHolder = new GeneratedKeyHolder();
        jdbc.update(sql, params, keyHolder, new String[]{"CSP_SUBMISSION_ID"});
        return ((Number) keyHolder.getKeys().get("CSP_SUBMISSION_ID")).longValue();
    }

    public void delete(Long submissionId) {
        if (submissionId == null) return;
        jdbc.update("DELETE FROM THE.csp_submission WHERE csp_submission_id = :id",
                new MapSqlParameterSource("id", submissionId));
    }

    // Held until commit, so decisions on sibling invoices take turns deciding the submission's status.
    public void lockForUpdate(Long submissionId) {
        jdbc.queryForList("SELECT csp_submission_id FROM THE.csp_submission WHERE csp_submission_id = :id FOR UPDATE",
                new MapSqlParameterSource("id", submissionId), Long.class);
    }

    public void updateSubmissionStatus(Long submissionId, String statusCode, String userId) {
        String sql = """
                UPDATE THE.csp_submission SET
                    csp_submission_status_code = :status,
                    revision_count = revision_count + 1,
                    update_userid = :userId,
                    update_timestamp = SYSDATE
                WHERE csp_submission_id = :id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("id", submissionId)
                .addValue("status", statusCode)
                .addValue("userId", userId);
        jdbc.update(sql, params);
    }

    /** Moves the submission to another submitting client and location; Search and History read them from here. */
    public void updateClient(Long submissionId, String clientNumber, String clientLocnCode, String userId) {
        String sql = """
                UPDATE THE.csp_submission SET
                    client_number = :clientNumber,
                    client_locn_code = :clientLocnCode,
                    revision_count = revision_count + 1,
                    update_userid = :userId,
                    update_timestamp = SYSDATE
                WHERE csp_submission_id = :id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("id", submissionId)
                .addValue("clientNumber", clientNumber)
                .addValue("clientLocnCode", clientLocnCode)
                .addValue("userId", userId);
        jdbc.update(sql, params);
    }
}
