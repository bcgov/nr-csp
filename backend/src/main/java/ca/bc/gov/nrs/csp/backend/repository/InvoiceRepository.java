package ca.bc.gov.nrs.csp.backend.repository;

import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.InvoiceDetails;
import ca.bc.gov.nrs.csp.backend.exception.ConflictException;
import ca.bc.gov.nrs.csp.backend.service.model.LastSave;
import ca.bc.gov.nrs.csp.backend.util.constants.ConstantsCode;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Types;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

@Repository
public class InvoiceRepository {

    private final NamedParameterJdbcTemplate jdbc;

    public InvoiceRepository(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    // ---------------------------------------------------------------
    // Duplicate-check / read-only lookups used by validation
    // ---------------------------------------------------------------

    public record InvoiceMatch(
            Long coastalLogSaleId,
            String invoiceStatusCode,
            String invoiceTypeCode,
            String submitterClientNumber,
            String submitterClientLocnCode,
            String buyerClientNumber,
            String buyerClientLocnCode,
            String sellerClientNumber,
            String sellerClientLocnCode,
            String buyerParticipantName,
            String buyerParticipantCity,
            String buyerParticipantProvince,
            String sellerParticipantName,
            String sellerParticipantCity,
            String sellerParticipantProvince
    ) {}

    public List<InvoiceMatch> findByClientInvoiceNo(String clientInvoiceNo) {
        String sql = """
                SELECT
                       cls.coastal_log_sale_id,
                       cls.log_sale_entry_status_code AS invoice_status_code,
                       cls.csp_invoice_type_code AS invoice_type_code,
                       sub_cl.client_number AS submitter_client_number,
                       sub_cl.client_locn_code AS submitter_client_locn_code,
                       buyer_cl.client_number AS buyer_client_number,
                       buyer_cl.client_locn_code AS buyer_client_locn_code,
                       seller_cl.client_number AS seller_client_number,
                       seller_cl.client_locn_code AS seller_client_locn_code,
                       buyer_part.name AS buyer_participant_name,
                       buyer_part.city AS buyer_participant_city,
                       buyer_part.province AS buyer_participant_province,
                       seller_part.name AS seller_participant_name,
                       seller_part.city AS seller_participant_city,
                       seller_part.province AS seller_participant_province
                FROM THE.coastal_log_sale cls
                JOIN THE.csp_submission sub ON cls.csp_submission_id = sub.csp_submission_id
                JOIN THE.client_location sub_cl
                    ON sub.client_number = sub_cl.client_number
                   AND sub.client_locn_code = sub_cl.client_locn_code
                LEFT JOIN THE.client_location buyer_cl
                    ON cls.buyer_client_number = buyer_cl.client_number
                   AND cls.buyer_client_locn_code = buyer_cl.client_locn_code
                LEFT JOIN THE.client_location seller_cl
                    ON cls.seller_client_number = seller_cl.client_number
                   AND cls.seller_client_locn_code = seller_cl.client_locn_code
                LEFT JOIN THE.log_sale_participant buyer_part ON cls.buyer_log_sale_participant_id = buyer_part.log_sale_participant_id
                LEFT JOIN THE.log_sale_participant seller_part ON cls.seller_log_sale_participant_id = seller_part.log_sale_participant_id
                WHERE cls.client_invoice_no = :clientInvoiceNo
                """;
        MapSqlParameterSource params = new MapSqlParameterSource("clientInvoiceNo", clientInvoiceNo);
        return jdbc.query(sql, params, (rs, rowNum) -> new InvoiceMatch(
                rs.getLong("coastal_log_sale_id"),
                rs.getString("invoice_status_code"),
                rs.getString("invoice_type_code"),
                rs.getString("submitter_client_number"),
                rs.getString("submitter_client_locn_code"),
                rs.getString("buyer_client_number"),
                rs.getString("buyer_client_locn_code"),
                rs.getString("seller_client_number"),
                rs.getString("seller_client_locn_code"),
                rs.getString("buyer_participant_name"),
                rs.getString("buyer_participant_city"),
                rs.getString("buyer_participant_province"),
                rs.getString("seller_participant_name"),
                rs.getString("seller_participant_city"),
                rs.getString("seller_participant_province")
        ));
    }

    public record RelatedInvoice(Long coastalLogSaleId, String invoiceStatusCode) {}

    // Invoices with this number where the client and location is the buyer or the seller,
    // whoever submitted them (legacy InvSubmissionDAO.getRecordByInvoiceNumAndClientNum).
    // Legacy left the order open; the client's own invoices come first, then live ones, then oldest.
    public List<RelatedInvoice> findByInvoiceNoAndClient(String clientInvoiceNo, String clientNumber, String clientLocnCode) {
        String sql = """
                SELECT
                       cls.coastal_log_sale_id,
                       cls.log_sale_entry_status_code AS invoice_status_code
                FROM THE.coastal_log_sale cls
                LEFT JOIN THE.csp_submission sub ON cls.csp_submission_id = sub.csp_submission_id
                WHERE cls.client_invoice_no = :clientInvoiceNo
                  AND ((cls.buyer_client_number = :clientNumber AND cls.buyer_client_locn_code = :clientLocnCode)
                    OR (cls.seller_client_number = :clientNumber AND cls.seller_client_locn_code = :clientLocnCode))
                ORDER BY CASE WHEN sub.client_number = :clientNumber AND sub.client_locn_code = :clientLocnCode
                              THEN 0 ELSE 1 END,
                         CASE WHEN cls.log_sale_entry_status_code = 'CAN' THEN 1 ELSE 0 END,
                         cls.coastal_log_sale_id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("clientInvoiceNo", clientInvoiceNo)
                .addValue("clientNumber", clientNumber)
                .addValue("clientLocnCode", clientLocnCode);
        return jdbc.query(sql, params, (rs, rowNum) -> new RelatedInvoice(
                rs.getLong("coastal_log_sale_id"),
                rs.getString("invoice_status_code")
        ));
    }

    /**
     * Mirrors the legacy InvSubmissionDAO#isMonthCompleted logic:
     * counts invoices whose parent submission has MONTH_COMPLETE_IND='Y'
     * for the given client + location, where the invoice's client_invoice_date
     * falls in the same YYYY-MM as the invoice we're validating. The current
     * invoice (if any) is excluded from the count so the warning doesn't
     * fire against itself.
     */
    public boolean isMonthCompleted(LocalDate invoiceDate, String clientNumber, String clientLocnCode, Long excludeInvoiceId) {
        if (invoiceDate == null || clientNumber == null || clientLocnCode == null) return false;
        String sql = """
                SELECT COUNT(*)
                FROM THE.coastal_log_sale cls
                JOIN THE.csp_submission sub ON cls.csp_submission_id = sub.csp_submission_id
                WHERE sub.month_complete_ind = 'Y'
                  AND sub.client_number = :clientNumber
                  AND sub.client_locn_code = :clientLocnCode
                  AND TO_CHAR(cls.client_invoice_date, 'YYYY-MM') = TO_CHAR(:invoiceDate, 'YYYY-MM')
                  AND (:excludeInvoiceId IS NULL OR cls.coastal_log_sale_id <> :excludeInvoiceId)
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("clientNumber", clientNumber)
                .addValue("clientLocnCode", clientLocnCode)
                .addValue("invoiceDate", Date.valueOf(invoiceDate))
                .addValue("excludeInvoiceId", excludeInvoiceId, Types.BIGINT);
        Integer count = jdbc.queryForObject(sql, params, Integer.class);
        return count != null && count > 0;
    }

    public int countBoomNumberDuplicates(Long excludeInvoiceId, String logSourceCode, String boomNumber) {
        if (boomNumber == null || boomNumber.isBlank()) return 0;
        String sql = """
                SELECT COUNT(*) FROM THE.coastal_log_sale_log_source clls
                WHERE clls.log_source_code = :logSourceCode
                  AND clls.source_document_reference = :boomNumber
                  AND (:excludeInvoiceId IS NULL OR clls.coastal_log_sale_id <> :excludeInvoiceId)
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("logSourceCode", logSourceCode)
                .addValue("boomNumber", boomNumber)
                .addValue("excludeInvoiceId", excludeInvoiceId, Types.BIGINT);
        Integer count = jdbc.queryForObject(sql, params, Integer.class);
        return count == null ? 0 : count;
    }

    // ---------------------------------------------------------------
    // Version: detects concurrent edits, including legacy CSP's
    // ---------------------------------------------------------------

    // Legacy header saves bump revision_count, its line edits and deletes only touch the header's
    // update_timestamp, and its line adds touch no header column, so the version covers all four.
    static final String INVOICE_VERSION_SQL =
            "cls.revision_count || '.' || TO_CHAR(cls.update_timestamp, 'YYYYMMDDHH24MISS') || '.' || "
            + "(SELECT COUNT(*) || '.' || NVL(SUM(d.revision_count), 0) FROM THE.coastal_log_sale_detail d "
            + "WHERE d.coastal_log_sale_id = cls.coastal_log_sale_id)";

    /** Locks the invoice row until the transaction ends, then returns its version; empty if missing. */
    public Optional<String> lockVersion(Long id) {
        String lockSql = "SELECT coastal_log_sale_id FROM THE.coastal_log_sale WHERE coastal_log_sale_id = :id FOR UPDATE";
        if (jdbc.queryForList(lockSql, new MapSqlParameterSource("id", id), Long.class).isEmpty()) {
            return Optional.empty();
        }
        return Optional.ofNullable(findVersion(id));
    }

    // Locks every invoice in this invoice's submission in one statement, so concurrent callers lock in the same scan
    // order; falls back to the invoice alone when it has no submission. Returns its version, or empty if missing.
    public Optional<String> lockVersionWithSubmissionInvoices(Long id) {
        String lockSql = """
                SELECT coastal_log_sale_id FROM THE.coastal_log_sale
                WHERE csp_submission_id = (SELECT csp_submission_id FROM THE.coastal_log_sale
                                            WHERE coastal_log_sale_id = :id)
                FOR UPDATE
                """;
        List<Long> locked = jdbc.queryForList(lockSql, new MapSqlParameterSource("id", id), Long.class);
        if (!locked.contains(id)) {
            return lockVersion(id);
        }
        return Optional.ofNullable(findVersion(id));
    }

    public String findVersion(Long id) {
        String sql = "SELECT " + INVOICE_VERSION_SQL + " FROM THE.coastal_log_sale cls WHERE cls.coastal_log_sale_id = :id";
        List<String> results = jdbc.queryForList(sql, new MapSqlParameterSource("id", id), String.class);
        return results.isEmpty() ? null : results.get(0);
    }

    // The newest save of the header or any line: a legacy line add writes the line only.
    public LastSave findLastSave(Long id) {
        String sql = """
                SELECT update_userid, update_timestamp FROM (
                    SELECT cls.update_userid, cls.update_timestamp FROM THE.coastal_log_sale cls
                    WHERE cls.coastal_log_sale_id = :id
                    UNION ALL
                    SELECT d.update_userid, d.update_timestamp FROM THE.coastal_log_sale_detail d
                    WHERE d.coastal_log_sale_id = :id
                )
                WHERE update_timestamp IS NOT NULL
                ORDER BY update_timestamp DESC
                FETCH FIRST 1 ROW ONLY
                """;
        List<LastSave> results = jdbc.query(sql, new MapSqlParameterSource("id", id), RepositoryUtils::mapLastSave);
        return results.isEmpty() ? LastSave.UNKNOWN : results.get(0);
    }

    // Legacy shows this as "Date Entered/Received".
    public LocalDate findEntryDate(Long id) {
        String sql = "SELECT TRUNC(cls.entry_timestamp) AS entry_date FROM THE.coastal_log_sale cls WHERE cls.coastal_log_sale_id = :id";
        List<LocalDate> results = jdbc.query(sql, new MapSqlParameterSource("id", id),
                (rs, rowNum) -> RepositoryUtils.getLocalDateNullable(rs, "entry_date"));
        return results.isEmpty() ? null : results.get(0);
    }

    /** Marks the invoice as changed when only its line items were written. */
    public void incrementRevisionCount(Long id, String userId) {
        String sql = """
                UPDATE THE.coastal_log_sale SET
                    revision_count = revision_count + 1,
                    update_userid = :userId,
                    update_timestamp = SYSDATE
                WHERE coastal_log_sale_id = :id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("userId", userId);
        jdbc.update(sql, params);
    }

    // Changes the version of every other invoice in the submission, so their open copies must refresh before saving.
    public void incrementRevisionCountOfOtherInvoicesInSubmission(Long submissionId, Long exceptInvoiceId, String userId) {
        String sql = """
                UPDATE THE.coastal_log_sale SET
                    revision_count = revision_count + 1,
                    update_userid = :userId,
                    update_timestamp = SYSDATE
                WHERE csp_submission_id = :submissionId
                  AND coastal_log_sale_id <> :exceptInvoiceId
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("submissionId", submissionId)
                .addValue("exceptInvoiceId", exceptInvoiceId)
                .addValue("userId", userId);
        jdbc.update(sql, params);
    }

    public String findReviewCommentsById(Long coastalLogSaleId) {
        if (coastalLogSaleId == null) return null;
        String sql = "SELECT reviewer_notes FROM THE.coastal_log_sale WHERE coastal_log_sale_id = :id";
        MapSqlParameterSource params = new MapSqlParameterSource("id", coastalLogSaleId);
        List<String> results = jdbc.queryForList(sql, params, String.class);
        return results.isEmpty() ? null : results.get(0);
    }

    // ---------------------------------------------------------------
    // Full load (header + log-source lists) by id
    // ---------------------------------------------------------------

    /**
     * Wraps a loaded invoice with its parent submission id, which lives on csp_submission
     * but is needed by the response shape.
     */
    public record LoadedInvoice(
            InvoiceDetails details,
            Long submissionId,
            Long buyerParticipantId,
            Long sellerParticipantId,
            // The business submission number (csp_submission.submission_id), shown
            // to the user as "Submission ID". Distinct from `submissionId`, which is
            // the surrogate PK (csp_submission_id) used as the join/update key.
            // Null for manually-entered submissions (insertSubmission doesn't set it).
            Long submissionNumber,
            // Read in the header query, before the log sources and lines, so a later commit can
            // only make it stale (a 409), never newer than the data it travels with.
            String version,
            // The parent submission's own client, which Search and History show. It can differ from the
            // derived submitter in details, as in legacy, after another invoice moved the submission.
            String submissionClientNumber,
            String submissionClientLocnCode
    ) {}

    public Optional<LoadedInvoice> findById(Long id) {
        if (id == null) return Optional.empty();
        String sql = """
                SELECT
                       cls.coastal_log_sale_id AS inv_id,
                       cls.client_invoice_no AS inv_number,
                       cls.client_invoice_date AS invoice_date,
                       cls.log_sale_entry_status_code AS inv_status,
                       cls.csp_invoice_type_code AS inv_type,
                       cls.log_sale_type_code AS maturity,
                       cls.log_sale_fob_location AS fob_code,
                       cls.log_sale_sort_code AS primary_sort_code,
                       cls.client_primary_sort_code AS client_primary_sort_code,
                       cls.client_total_invoice_amt AS total_amt,
                       cls.client_total_invoice_pieces AS total_pieces,
                       cls.client_total_invoice_volume AS total_vol,
                       cls.reviewer_notes AS review_comments,
                       cls.submitter_notes AS submit_comments,
                       cls.entry_userid AS entry_userid,
                       %s AS invoice_version,
                       cls.csp_submission_id AS submission_id,
                       sub.submission_id AS submission_number,
                       cls.buyer_log_sale_participant_id AS buyer_participant_id,
                       cls.seller_log_sale_participant_id AS seller_participant_id,
                       sub.client_number AS submitter_client_num,
                       sub.client_locn_code AS submitter_location,
                       cls.seller_client_number AS seller_client_number,
                       cls.seller_client_locn_code AS seller_client_locn_code,
                       cls.buyer_client_number AS buyer_client_number,
                       cls.buyer_client_locn_code AS buyer_client_locn_code,
                       buyer_part.name AS buyer_participant_name,
                       buyer_part.city AS buyer_participant_city,
                       buyer_part.province AS buyer_participant_province,
                       seller_part.name AS seller_participant_name,
                       seller_part.city AS seller_participant_city,
                       seller_part.province AS seller_participant_province
                FROM THE.coastal_log_sale cls
                JOIN THE.csp_submission sub ON cls.csp_submission_id = sub.csp_submission_id
                LEFT JOIN THE.log_sale_participant buyer_part ON cls.buyer_log_sale_participant_id = buyer_part.log_sale_participant_id
                LEFT JOIN THE.log_sale_participant seller_part ON cls.seller_log_sale_participant_id = seller_part.log_sale_participant_id
                WHERE cls.coastal_log_sale_id = :id
                """.formatted(INVOICE_VERSION_SQL);
        MapSqlParameterSource params = new MapSqlParameterSource("id", id);
        List<LoadedInvoice> rows = jdbc.query(sql, params, (rs, rowNum) -> mapLoadedInvoice(rs, id));
        if (rows.isEmpty()) return Optional.empty();
        return Optional.of(rows.get(0));
    }

    private LoadedInvoice mapLoadedInvoice(ResultSet rs, Long id) throws SQLException {
        Long submissionId = rs.getObject("submission_id", Long.class);
        Long submissionNumber = rs.getObject("submission_number", Long.class);
        Long buyerParticipantId = rs.getObject("buyer_participant_id", Long.class);
        Long sellerParticipantId = rs.getObject("seller_participant_id", Long.class);
        String submissionClientNum = rs.getString("submitter_client_num");
        String submissionClientLoc = rs.getString("submitter_location");
        String sellerClientNum = rs.getString("seller_client_number");
        String sellerClientLoc = rs.getString("seller_client_locn_code");
        String buyerClientNum = rs.getString("buyer_client_number");
        String buyerClientLoc = rs.getString("buyer_client_locn_code");
        // The submitter is one of the invoice's own parties, so it stays coherent after another invoice moved the
        // submission. Submission Detail uses the same rule.
        boolean submittedBySeller = InvoiceSubmitterSide.submittedBySeller(submissionClientNum, submissionClientLoc,
                sellerClientNum, sellerClientLoc, buyerClientNum, buyerClientLoc, rs.getString("inv_type"));
        String submittedBy = submittedBySeller ? "Seller" : "Buyer";
        String submitterClientNum = submittedBySeller ? sellerClientNum : buyerClientNum;
        String submitterLocation = submittedBySeller ? sellerClientLoc : buyerClientLoc;
        // Legacy assumed a registered submitter; with neither side registered, show the submission's client.
        if (submitterClientNum == null) {
            submitterClientNum = submissionClientNum;
            submitterLocation = submissionClientLoc;
        }

        // The "other party" is whichever side isn't the submitter. When the submitter is the seller,
        // read buyer columns; when the submitter is the buyer, read seller columns. Without this
        // branch, GET responses for buyer-submitted invoices would echo back the submitter's own
        // buyer info as the "other party".
        String otherClientNum = submittedBySeller ? buyerClientNum : sellerClientNum;
        String otherClientLoc = submittedBySeller ? buyerClientLoc : sellerClientLoc;
        String otherClientName = submittedBySeller
                ? rs.getString("buyer_participant_name")
                : rs.getString("seller_participant_name");
        String otherClientCity = submittedBySeller
                ? rs.getString("buyer_participant_city")
                : rs.getString("seller_participant_city");
        String otherClientProvince = submittedBySeller
                ? rs.getString("buyer_participant_province")
                : rs.getString("seller_participant_province");

        InvoiceDetails details = new InvoiceDetails(
                rs.getObject("inv_id", Long.class),
                rs.getString("inv_number"),
                rs.getDate("invoice_date") == null ? null : rs.getDate("invoice_date").toLocalDate(),
                rs.getString("inv_status"),
                rs.getString("inv_type"),
                rs.getString("maturity"),
                rs.getString("fob_code"),
                rs.getString("primary_sort_code"),
                rs.getString("client_primary_sort_code"),
                rs.getBigDecimal("total_amt"),
                rs.getObject("total_pieces", Integer.class),
                rs.getBigDecimal("total_vol"),
                submitterClientNum,
                submitterLocation,
                submittedBy,
                sellerClientNum,
                sellerClientLoc,
                otherClientNum,
                otherClientLoc,
                otherClientName,
                otherClientCity,
                otherClientProvince,
                findLogSources(id, "BOOM"),
                findLogSources(id, "MARK"),
                findLogSources(id, "WEIGH"),
                findRelatedInvoiceNumbers(id, ConstantsCode.INVRELATETYPE_REPLACE),
                findRelatedInvoiceNumbers(id, ConstantsCode.INVRELATETYPE_ADJUST),
                rs.getString("review_comments"),
                rs.getString("submit_comments"),
                rs.getString("entry_userid")
        );
        return new LoadedInvoice(details, submissionId, buyerParticipantId, sellerParticipantId, submissionNumber,
                rs.getString("invoice_version"), submissionClientNum, submissionClientLoc);
    }

    /**
     * Loads the client invoice numbers of every invoice related to the given parent invoice
     * via {@code refTypeCode} (REP for "replaces" / ADJ for "adjusts") and returns them as
     * a comma-separated string — matching the shape the validator and request bodies use.
     * Returns {@code null} when there are no related invoices.
     */
    public String findRelatedInvoiceNumbers(Long parentId, String refTypeCode) {
        if (parentId == null || refTypeCode == null) return null;
        String sql = """
                SELECT cls.client_invoice_no
                FROM THE.coastal_log_sale_rltd_invc r
                JOIN THE.coastal_log_sale cls ON r.related_coastal_log_sale_id = cls.coastal_log_sale_id
                WHERE r.coastal_log_sale_id = :parentId
                  AND r.csp_invoice_ref_type_code = :refTypeCode
                ORDER BY r.coastal_log_sale_rltd_invc_id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("parentId", parentId)
                .addValue("refTypeCode", refTypeCode);
        List<String> numbers = jdbc.queryForList(sql, params, String.class);
        return numbers.isEmpty() ? null : String.join(",", numbers);
    }

    // The stored links, not a fresh lookup by invoice number, so an upload's originals are the ones intake resolved.
    public List<Long> findRelatedInvoiceIds(Long parentId, String refTypeCode) {
        return jdbc.queryForList("""
                        SELECT related_coastal_log_sale_id
                        FROM THE.coastal_log_sale_rltd_invc
                        WHERE coastal_log_sale_id = :parentId
                          AND csp_invoice_ref_type_code = :refTypeCode
                        ORDER BY coastal_log_sale_rltd_invc_id
                        """,
                new MapSqlParameterSource().addValue("parentId", parentId).addValue("refTypeCode", refTypeCode),
                Long.class);
    }

    // A copy links to the same originals as its source, not to whatever its invoice numbers resolve to now.
    public void copyRelatedInvoices(Long sourceId, Long copyId, String userId) {
        jdbc.update("""
                        INSERT INTO THE.coastal_log_sale_rltd_invc (
                            coastal_log_sale_rltd_invc_id, coastal_log_sale_id,
                            related_coastal_log_sale_id, csp_invoice_ref_type_code,
                            revision_count,
                            entry_userid, entry_timestamp, update_userid, update_timestamp
                        )
                        SELECT THE.COASTAL_LOG_SALE_RTLD_INVC_SEQ.NEXTVAL, :copyId,
                               related_coastal_log_sale_id, csp_invoice_ref_type_code,
                               0, :userId, SYSDATE, :userId, SYSDATE
                        FROM THE.coastal_log_sale_rltd_invc
                        WHERE coastal_log_sale_id = :sourceId
                        """,
                new MapSqlParameterSource()
                        .addValue("sourceId", sourceId)
                        .addValue("copyId", copyId)
                        .addValue("userId", userId));
    }

    public List<String> findLogSources(Long coastalLogSaleId, String logSourceCode) {
        String sql = """
                SELECT source_document_reference
                FROM THE.coastal_log_sale_log_source
                WHERE coastal_log_sale_id = :id AND log_source_code = :code
                ORDER BY coastal_log_sale_log_source_id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("id", coastalLogSaleId)
                .addValue("code", logSourceCode);
        return jdbc.queryForList(sql, params, String.class);
    }

    // ---------------------------------------------------------------
    // CUD on coastal_log_sale + coastal_log_sale_log_source
    // ---------------------------------------------------------------

    public Long insertInvoice(InvoiceDetails details, Long submissionId, String status,
                              Long buyerParticipantId, Long sellerParticipantId, String userId) {
        String sql = """
                INSERT INTO THE.coastal_log_sale (
                    coastal_log_sale_id,
                    csp_submission_id,
                    log_sale_entry_status_code,
                    csp_invoice_type_code,
                    log_sale_type_code,
                    log_sale_fob_location,
                    log_sale_sort_code,
                    client_primary_sort_code,
                    seller_client_number,
                    seller_client_locn_code,
                    buyer_client_number,
                    buyer_client_locn_code,
                    buyer_log_sale_participant_id,
                    seller_log_sale_participant_id,
                    client_invoice_no,
                    client_invoice_date,
                    cancelled_ind,
                    late_invoice_ind,
                    amv_calculate_date,
                    client_total_boomstick_pieces,
                    client_total_log_pieces,
                    client_total_invoice_pieces,
                    client_total_invoice_volume,
                    client_total_invoice_amt,
                    reviewer_notes,
                    submitter_notes,
                    revision_count,
                    entry_userid, entry_timestamp,
                    update_userid, update_timestamp
                ) VALUES (
                    THE.COASTAL_LOG_SALE_SEQ.NEXTVAL,
                    :submissionId,
                    :status,
                    :invType,
                    :maturity,
                    :fobCode,
                    :primarySortCode,
                    :clientPrimarySortCode,
                    :sellerClientNumber,
                    :sellerClientLocnCode,
                    :buyerClientNumber,
                    :buyerClientLocnCode,
                    :buyerParticipantId,
                    :sellerParticipantId,
                    :invNumber,
                    :invoiceDate,
                    'N',
                    'N',
                    :amvCalcDate,
                    0,
                    :totalPieces,
                    :totalPieces,
                    :totalVol,
                    :totalAmt,
                    :reviewerNotes,
                    :submitterNotes,
                    0,
                    :userId, SYSDATE,
                    :userId, SYSDATE
                )
                """;
        // Derive buyer/seller columns from submittedBy.
        boolean submittedBySeller = "Seller".equals(details.submittedBy());
        String sellerClientNumber = submittedBySeller ? details.submitterClientNum() : details.otherClientNum();
        String sellerClientLocnCode = submittedBySeller ? details.submitterLocation() : details.otherClientLocation();
        String buyerClientNumber = submittedBySeller ? details.otherClientNum() : details.submitterClientNum();
        String buyerClientLocnCode = submittedBySeller ? details.otherClientLocation() : details.submitterLocation();

        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("submissionId", submissionId)
                .addValue("status", status)
                .addValue("invType", details.invType())
                .addValue("maturity", details.maturity())
                .addValue("fobCode", details.fobCode())
                .addValue("primarySortCode", details.primarySortCode())
                .addValue("clientPrimarySortCode", details.clientPrimarySortCode())
                .addValue("sellerClientNumber", sellerClientNumber)
                .addValue("sellerClientLocnCode", sellerClientLocnCode)
                .addValue("buyerClientNumber", buyerClientNumber)
                .addValue("buyerClientLocnCode", buyerClientLocnCode)
                .addValue("buyerParticipantId", buyerParticipantId, Types.BIGINT)
                .addValue("sellerParticipantId", sellerParticipantId, Types.BIGINT)
                .addValue("invNumber", details.invNumber())
                .addValue("invoiceDate", details.invoiceDate() == null ? null : Date.valueOf(details.invoiceDate()))
                .addValue("amvCalcDate", details.invoiceDate() == null ? null : Date.valueOf(details.invoiceDate()))
                .addValue("reviewerNotes", details.reviewComments())
                .addValue("submitterNotes", details.submitComments())
                .addValue("userId", userId);
        addTotalsParams(params, details.totalPieces(), details.totalVol(), details.totalAmt());

        KeyHolder keyHolder = new GeneratedKeyHolder();
        jdbc.update(sql, params, keyHolder, new String[]{"COASTAL_LOG_SALE_ID"});
        return ((Number) keyHolder.getKeys().get("COASTAL_LOG_SALE_ID")).longValue();
    }

    public void updateInvoice(Long id, InvoiceDetails details, String status,
                              Long buyerParticipantId, Long sellerParticipantId, String userId) {
        String sql = """
                UPDATE THE.coastal_log_sale SET
                    log_sale_entry_status_code = :status,
                    csp_invoice_type_code = :invType,
                    log_sale_type_code = :maturity,
                    log_sale_fob_location = :fobCode,
                    log_sale_sort_code = :primarySortCode,
                    client_primary_sort_code = :clientPrimarySortCode,
                    seller_client_number = :sellerClientNumber,
                    seller_client_locn_code = :sellerClientLocnCode,
                    buyer_client_number = :buyerClientNumber,
                    buyer_client_locn_code = :buyerClientLocnCode,
                    buyer_log_sale_participant_id = :buyerParticipantId,
                    seller_log_sale_participant_id = :sellerParticipantId,
                    client_invoice_no = :invNumber,
                    client_invoice_date = :invoiceDate,
                    client_total_invoice_pieces = :totalPieces,
                    client_total_log_pieces = :totalPieces,
                    client_total_invoice_volume = :totalVol,
                    client_total_invoice_amt = :totalAmt,
                    reviewer_notes = :reviewerNotes,
                    submitter_notes = :submitterNotes,
                    revision_count = revision_count + 1,
                    update_userid = :userId,
                    update_timestamp = SYSDATE
                WHERE coastal_log_sale_id = :id
                """;
        boolean submittedBySeller = "Seller".equals(details.submittedBy());
        String sellerClientNumber = submittedBySeller ? details.submitterClientNum() : details.otherClientNum();
        String sellerClientLocnCode = submittedBySeller ? details.submitterLocation() : details.otherClientLocation();
        String buyerClientNumber = submittedBySeller ? details.otherClientNum() : details.submitterClientNum();
        String buyerClientLocnCode = submittedBySeller ? details.otherClientLocation() : details.submitterLocation();

        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("status", status)
                .addValue("invType", details.invType())
                .addValue("maturity", details.maturity())
                .addValue("fobCode", details.fobCode())
                .addValue("primarySortCode", details.primarySortCode())
                .addValue("clientPrimarySortCode", details.clientPrimarySortCode())
                .addValue("sellerClientNumber", sellerClientNumber)
                .addValue("sellerClientLocnCode", sellerClientLocnCode)
                .addValue("buyerClientNumber", buyerClientNumber)
                .addValue("buyerClientLocnCode", buyerClientLocnCode)
                .addValue("buyerParticipantId", buyerParticipantId, Types.BIGINT)
                .addValue("sellerParticipantId", sellerParticipantId, Types.BIGINT)
                .addValue("invNumber", details.invNumber())
                .addValue("invoiceDate", details.invoiceDate() == null ? null : Date.valueOf(details.invoiceDate()))
                .addValue("reviewerNotes", details.reviewComments())
                .addValue("submitterNotes", details.submitComments())
                .addValue("userId", userId);
        addTotalsParams(params, details.totalPieces(), details.totalVol(), details.totalAmt());
        jdbc.update(sql, params);
    }

    /**
     * Binds the three invoice-total params shared by {@link #insertInvoice},
     * {@link #updateInvoice} and {@link #updateTotals} — they always travel
     * together, and the pieces default belongs in one place. Total pieces
     * defaults to 0: the column is NOT NULL and pieces is the one optional
     * total.
     *
     * <p>Note the param names still have to match the {@code :name} spellings in
     * each statement's SQL by hand; this only keeps the binding side in step.
     */
    private static void addTotalsParams(MapSqlParameterSource params, Integer totalPieces,
                                        BigDecimal totalVol, BigDecimal totalAmt) {
        params.addValue("totalPieces", totalPieces == null ? 0 : totalPieces)
                .addValue("totalVol", totalVol)
                .addValue("totalAmt", totalAmt);
    }

    /**
     * Narrow update for the derived header totals — used after a line-item change
     * so the stored totals keep agreeing with the invoice's line items. Unlike
     * {@link #updateInvoice}, which rewrites the whole header, this touches only
     * the three total columns (plus the audit columns).
     */
    public void updateTotals(Long id, Integer totalPieces, BigDecimal totalVol, BigDecimal totalAmt, String userId) {
        String sql = """
                UPDATE THE.coastal_log_sale SET
                    client_total_invoice_pieces = :totalPieces,
                    client_total_log_pieces = :totalPieces,
                    client_total_invoice_volume = :totalVol,
                    client_total_invoice_amt = :totalAmt,
                    revision_count = revision_count + 1,
                    update_userid = :userId,
                    update_timestamp = SYSDATE
                WHERE coastal_log_sale_id = :id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("userId", userId);
        addTotalsParams(params, totalPieces, totalVol, totalAmt);
        jdbc.update(sql, params);
    }

    public void updateStatus(Long id, String status, String userId) {
        // Like legacy InvSubmissionDAO.updateStatus: Approve and Unapprove record who decided and when.
        // Each stamps only its own pair, so a re-approve keeps the earlier unapproval.
        String decisionColumns = switch (status) {
            case ConstantsCode.INVENTRYSTATUS_APPROVED -> "approved_userid = :userId, approved_date = SYSDATE,";
            case ConstantsCode.INVENTRYSTATUS_UNAPPROVED -> "unapproved_userid = :userId, unapproved_date = SYSDATE,";
            default -> "";
        };
        String sql = """
                UPDATE THE.coastal_log_sale SET
                    log_sale_entry_status_code = :status,
                    %s
                    revision_count = revision_count + 1,
                    update_userid = :userId,
                    update_timestamp = SYSDATE
                WHERE coastal_log_sale_id = :id
                """.formatted(decisionColumns);
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("status", status)
                .addValue("userId", userId);
        jdbc.update(sql, params);
    }

    public void updateReviewerNotes(Long id, String reviewerNotes, String userId) {
        String sql = """
                UPDATE THE.coastal_log_sale SET
                    reviewer_notes = :notes,
                    revision_count = revision_count + 1,
                    update_userid = :userId,
                    update_timestamp = SYSDATE
                WHERE coastal_log_sale_id = :id
                """;
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("notes", reviewerNotes)
                .addValue("userId", userId);
        jdbc.update(sql, params);
    }

    // Same columns as legacy InvSubmissionDAO.getAuditQueries. The DB triggers audit inserts and
    // updates only, so an invoice delete must write this 'D' snapshot first, in the same transaction.
    private static final String SQL_INSERT_HEADER_DELETE_AUDIT = """
            INSERT INTO THE.coastal_log_sale_audit (
                csp_audit_action_type_code, coastal_log_sale_id, csp_submission_id,
                client_invoice_no, client_invoice_date,
                log_sale_entry_status_code, csp_invoice_type_code,
                seller_client_number, seller_client_locn_code,
                buyer_client_number, buyer_client_locn_code,
                log_sale_type_code, log_sale_sort_code,
                client_primary_sort_code, cancelled_ind,
                late_invoice_ind, amv_calculate_date,
                approved_userid, approved_date,
                unapproved_userid, unapproved_date,
                client_total_boomstick_pieces, client_total_log_pieces,
                client_total_invoice_pieces, client_total_invoice_volume,
                client_total_invoice_amt,
                revision_count, entry_userid,
                entry_timestamp, update_userid,
                update_timestamp, seller_log_sale_participant_id,
                buyer_log_sale_participant_id, log_sale_fob_location,
                submitter_notes, reviewer_notes
            )
            SELECT 'D', t.coastal_log_sale_id, t.csp_submission_id,
                t.client_invoice_no, t.client_invoice_date,
                t.log_sale_entry_status_code, t.csp_invoice_type_code,
                t.seller_client_number, t.seller_client_locn_code,
                t.buyer_client_number, t.buyer_client_locn_code,
                t.log_sale_type_code, t.log_sale_sort_code,
                t.client_primary_sort_code, t.cancelled_ind,
                t.late_invoice_ind, t.amv_calculate_date,
                t.approved_userid, t.approved_date,
                t.unapproved_userid, t.unapproved_date,
                t.client_total_boomstick_pieces, t.client_total_log_pieces,
                t.client_total_invoice_pieces, t.client_total_invoice_volume,
                t.client_total_invoice_amt,
                t.revision_count, t.entry_userid,
                t.entry_timestamp, :deletedByUserId,
                SYSDATE, t.seller_log_sale_participant_id,
                t.buyer_log_sale_participant_id, t.log_sale_fob_location,
                t.submitter_notes, t.reviewer_notes
            FROM THE.coastal_log_sale t
            WHERE t.coastal_log_sale_id = :invoiceId
            """;

    public void insertDeleteAudit(Long invoiceId, String deletedByUserId) {
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("invoiceId", invoiceId)
                .addValue("deletedByUserId", deletedByUserId);
        jdbc.update(SQL_INSERT_HEADER_DELETE_AUDIT, params);
    }

    public void deleteInvoice(Long id) {
        jdbc.update("DELETE FROM THE.coastal_log_sale WHERE coastal_log_sale_id = :id",
                new MapSqlParameterSource("id", id));
    }

    public void deleteAllLogSources(Long invoiceId) {
        jdbc.update("DELETE FROM THE.coastal_log_sale_log_source WHERE coastal_log_sale_id = :id",
                new MapSqlParameterSource("id", invoiceId));
    }

    public void deleteAllRelatedInvoiceRefs(Long invoiceId) {
        jdbc.update("DELETE FROM THE.coastal_log_sale_rltd_invc WHERE coastal_log_sale_id = :id",
                new MapSqlParameterSource("id", invoiceId));
    }

    /**
     * Deletes any rows in {@code coastal_log_sale_rltd_invc} that reference {@code invoiceId}
     * as the *related* invoice (i.e. some other invoice claimed to replace or adjust this one).
     * Without this, deleting an invoice that's been referenced by another would fail the
     * RELATED_COASTAL_LOG_SALE_ID FK constraint.
     */
    public void deleteAllIncomingRelatedInvoiceRefs(Long invoiceId) {
        jdbc.update("DELETE FROM THE.coastal_log_sale_rltd_invc WHERE related_coastal_log_sale_id = :id",
                new MapSqlParameterSource("id", invoiceId));
    }

    /** Returns the number of {@code coastal_log_sale} rows attached to the given submission. */
    public int countByCspSubmissionId(Long submissionId) {
        if (submissionId == null) return 0;
        Integer count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM THE.coastal_log_sale WHERE csp_submission_id = :id",
                new MapSqlParameterSource("id", submissionId),
                Integer.class);
        return count == null ? 0 : count;
    }

    public record SubmissionDecisions(int undecided, int approved) {}

    // Legacy isTheInvoiceLastProcessingInSubmission: anything not Approved, Cancelled or Rejected keeps the submission open.
    // One statement, so both counts come from the same moment even if a sibling is unapproved meanwhile.
    public SubmissionDecisions countDecisionsByCspSubmissionId(Long submissionId) {
        return jdbc.queryForObject("""
                        SELECT COUNT(CASE WHEN log_sale_entry_status_code NOT IN ('APP', 'CAN', 'REJ') THEN 1 END) AS undecided,
                               COUNT(CASE WHEN log_sale_entry_status_code = 'APP' THEN 1 END) AS approved
                        FROM THE.coastal_log_sale
                        WHERE csp_submission_id = :id
                        """,
                new MapSqlParameterSource("id", submissionId),
                (rs, rowNum) -> new SubmissionDecisions(rs.getInt("undecided"), rs.getInt("approved")));
    }

    /**
     * Replaces this invoice's related-invoice references of the given type (REP or ADJ).
     * Deletes existing rows for the parent+type, then inserts one row per invoice number
     * in {@code csvInvoiceNumbers}. A number keeps its current link while that invoice still
     * matches, so re-saving never moves it; otherwise it takes the first match of
     * findByInvoiceNoAndClient, as legacy SubmissionTransferRules did. The validator runs
     * the same lookup, so a number that no longer resolves means the original changed in
     * between; that throws so the caller's transaction saves nothing.
     *
     * @return the coastal_log_sale_ids the numbers resolved to, so callers can act on the
     *         related invoices — e.g. cancelling the invoices a replacement supersedes.
     */
    public List<Long> replaceRelatedInvoices(Long parentId, String refTypeCode, String csvInvoiceNumbers,
                                        String submitterClientNum, String submitterLocnCode, String userId) {
        boolean hasNumbers = csvInvoiceNumbers != null && !csvInvoiceNumbers.isBlank();
        List<Long> linkedBefore = !hasNumbers ? List.of() : jdbc.queryForList("SELECT related_coastal_log_sale_id"
                        + " FROM THE.coastal_log_sale_rltd_invc"
                        + " WHERE coastal_log_sale_id = :id AND csp_invoice_ref_type_code = :type",
                new MapSqlParameterSource().addValue("id", parentId).addValue("type", refTypeCode), Long.class);
        jdbc.update("DELETE FROM THE.coastal_log_sale_rltd_invc"
                        + " WHERE coastal_log_sale_id = :id AND csp_invoice_ref_type_code = :type",
                new MapSqlParameterSource().addValue("id", parentId).addValue("type", refTypeCode));

        if (!hasNumbers) return List.of();

        String insertSql = """
                INSERT INTO THE.coastal_log_sale_rltd_invc (
                    coastal_log_sale_rltd_invc_id, coastal_log_sale_id,
                    related_coastal_log_sale_id, csp_invoice_ref_type_code,
                    revision_count,
                    entry_userid, entry_timestamp, update_userid, update_timestamp
                ) VALUES (
                    THE.COASTAL_LOG_SALE_RTLD_INVC_SEQ.NEXTVAL, :parentId,
                    :relatedId, :refTypeCode,
                    0, :userId, SYSDATE, :userId, SYSDATE
                )
                """;

        List<Long> relatedIds = new ArrayList<>();
        for (String invNo : csvInvoiceNumbers.split(",")) {
            String trimmed = invNo.trim();
            if (trimmed.isEmpty()) continue;
            List<RelatedInvoice> originals = findByInvoiceNoAndClient(trimmed, submitterClientNum, submitterLocnCode);
            if (originals.isEmpty()) {
                // Legacy skipped it silently, which left a replacement without the original it cancels.
                throw new ConflictException("Original invoice " + trimmed + " no longer has this client as buyer"
                        + " or seller. Nothing was saved. Check the replace and adjust invoice numbers and try again.");
            }
            Long relatedId = originals.stream()
                    .map(RelatedInvoice::coastalLogSaleId)
                    .filter(linkedBefore::contains)
                    .findFirst()
                    .orElse(originals.get(0).coastalLogSaleId());
            jdbc.update(insertSql,
                    new MapSqlParameterSource()
                            .addValue("parentId", parentId)
                            .addValue("relatedId", relatedId)
                            .addValue("refTypeCode", refTypeCode)
                            .addValue("userId", userId));
            relatedIds.add(relatedId);
        }
        return relatedIds;
    }

    public void replaceLogSources(Long invoiceId, String logSourceCode, List<String> values, String userId) {
        jdbc.update("DELETE FROM THE.coastal_log_sale_log_source"
                        + " WHERE coastal_log_sale_id = :id AND log_source_code = :code",
                new MapSqlParameterSource().addValue("id", invoiceId).addValue("code", logSourceCode));
        if (values == null || values.isEmpty()) return;
        String insertSql = """
                INSERT INTO THE.coastal_log_sale_log_source (
                    coastal_log_sale_log_source_id, coastal_log_sale_id, log_source_code,
                    source_document_reference, revision_count,
                    entry_userid, entry_timestamp, update_userid, update_timestamp
                ) VALUES (
                    THE.COASTAL_LOG_SALE_SOURCE_SEQ.NEXTVAL, :id, :code,
                    :ref, 0, :userId, SYSDATE, :userId, SYSDATE
                )
                """;
        for (String value : values) {
            if (value == null || value.isBlank()) continue;
            MapSqlParameterSource params = new MapSqlParameterSource()
                    .addValue("id", invoiceId)
                    .addValue("code", logSourceCode)
                    .addValue("ref", value.trim())
                    .addValue("userId", userId);
            jdbc.update(insertSql, params);
        }
    }
}
