package ca.bc.gov.nrs.csp.backend.repository;

import ca.bc.gov.nrs.csp.backend.controller.dto.submissionhistory.SubmissionDetailResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.submissionhistory.SubmissionHistoryRowResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.submissionhistory.SubmissionInvoiceCommentResponse;
import ca.bc.gov.nrs.csp.backend.exception.BadRequestException;
import ca.bc.gov.nrs.csp.backend.security.ClientScope;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.namedparam.SqlParameterSource;

import java.sql.ResultSet;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SubmissionHistoryRepositoryTest {

    @Mock NamedParameterJdbcTemplate jdbc;

    SubmissionHistoryRepository repository;

    @BeforeEach
    void setUp() {
        repository = new SubmissionHistoryRepository(jdbc);
    }

    // ---------------------------------------------------------------
    // buildOrderBy
    // ---------------------------------------------------------------

    @Test
    void buildOrderBy_nullSort_usesDefaultWithTiebreaker() {
        assertThat(SubmissionHistoryRepository.buildOrderBy(null))
                .isEqualTo("entry_timestamp DESC, csp_submission_id DESC");
    }

    @Test
    void buildOrderBy_unsortedPageable_usesDefaultWithTiebreaker() {
        assertThat(SubmissionHistoryRepository.buildOrderBy(Sort.unsorted()))
                .isEqualTo("entry_timestamp DESC, csp_submission_id DESC");
    }

    @Test
    void buildOrderBy_ascendingKnownField_mapsToColumn() {
        assertThat(SubmissionHistoryRepository.buildOrderBy(Sort.by("clientName").ascending()))
                .isEqualTo("client_name ASC, csp_submission_id DESC");
    }

    @Test
    void buildOrderBy_multipleFields_joinsWithComma() {
        Sort sort = Sort.by(Sort.Order.desc("submittedBy"), Sort.Order.asc("submissionStatus"));
        assertThat(SubmissionHistoryRepository.buildOrderBy(sort))
                .isEqualTo("submitted_by DESC, submission_status ASC, csp_submission_id DESC");
    }

    @Test
    void buildOrderBy_unknownField_throwsBadRequest() {
        Sort unknownSort = Sort.by("bogus");
        assertThatThrownBy(() -> SubmissionHistoryRepository.buildOrderBy(unknownSort))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("Unsupported sort field: bogus");
    }

    // ---------------------------------------------------------------
    // formatClient
    // ---------------------------------------------------------------

    @Test
    void formatClient_nullNumber_returnsNull() {
        assertThat(SubmissionHistoryRepository.formatClient(null, "00")).isNull();
    }

    @Test
    void formatClient_blankNumber_returnsNull() {
        assertThat(SubmissionHistoryRepository.formatClient("   ", "00")).isNull();
    }

    @Test
    void formatClient_nullLocn_returnsNumberOnly() {
        assertThat(SubmissionHistoryRepository.formatClient("126920", null)).isEqualTo("126920");
    }

    @Test
    void formatClient_blankLocn_returnsNumberOnly() {
        assertThat(SubmissionHistoryRepository.formatClient("126920", "  ")).isEqualTo("126920");
    }

    @Test
    void formatClient_numberAndLocn_joinsWithSlash() {
        assertThat(SubmissionHistoryRepository.formatClient("126920", "00")).isEqualTo("126920/00");
    }

    // ---------------------------------------------------------------
    // search
    // ---------------------------------------------------------------

    @Test
    void search_mapsRowsAndReturnsPagedResults() throws Exception {
        ResultSet rs = mock(ResultSet.class);
        // The row carries the submission number the UI links the detail page by.
        when(rs.getString("submission_id")).thenReturn("9001");
        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<SubmissionHistoryRowResponse>rowMapper()))
                .thenAnswer(inv -> List.of(rowMapperOf(inv).mapRow(rs, 0)));
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), eq(Long.class))).thenReturn(25L);

        Page<SubmissionHistoryRowResponse> page = repository.search(PageRequest.of(0, 10), ClientScope.allClients());

        assertThat(page.getContent()).hasSize(1);
        assertThat(page.getContent().get(0).submissionId()).isEqualTo("9001");
        assertThat(page.getTotalElements()).isEqualTo(25);

        // The mapper reads a column the SELECT has to actually ask for.
        ArgumentCaptor<String> sqlCaptor = ArgumentCaptor.forClass(String.class);
        verify(jdbc).query(sqlCaptor.capture(), any(SqlParameterSource.class),
                this.<SubmissionHistoryRowResponse>rowMapper());
        assertThat(sqlCaptor.getValue()).contains("sub.submission_id");
        // Submitted By is the entry user, as legacy ESF intake stored it; ESF's own table is not read.
        assertThat(sqlCaptor.getValue())
                .contains("sub.entry_userid")
                .doesNotContainIgnoringCase("electronic_submission");
    }

    @Test
    void search_nullCount_treatedAsZero() {
        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<SubmissionHistoryRowResponse>rowMapper()))
                .thenReturn(List.of());
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), eq(Long.class))).thenReturn(null);

        assertThat(repository.search(PageRequest.of(0, 10), ClientScope.allClients()).getTotalElements()).isZero();
    }

    // ---------------------------------------------------------------
    // findDetail
    // ---------------------------------------------------------------

    @Test
    void findDetail_present_mapsHeaderInvoicesAndLineItems() throws Exception {
        ResultSet rs = mock(ResultSet.class);
        // Exercise both formatClient branches through the invoice mapper. Lenient
        // because the header/line-item mappers read other (unstubbed) columns.
        lenient().when(rs.getString("seller_client_number")).thenReturn("126920");
        lenient().when(rs.getString("seller_client_locn_code")).thenReturn("00");

        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenAnswer(inv -> rowMapperOf(inv).mapRow(rs, 0));
        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenAnswer(inv -> List.of(rowMapperOf(inv).mapRow(rs, 0)));

        Optional<SubmissionDetailResponse> result = repository.findDetail(200456L, ClientScope.allClients());

        assertThat(result).isPresent();
        assertThat(result.get().invoices()).hasSize(1);
        assertThat(result.get().lineItems()).hasSize(1);
        assertThat(result.get().invoices().get(0).sellerClient()).isEqualTo("126920/00");
    }

    // Submission Detail picks the other party with the invoice page's rule, so both agree after a submission moved.
    @ParameterizedTest(name = "{0} -> other party {1}")
    @CsvSource({"SAL, Buyer Co", "PUR, Seller Co"})
    void findDetail_otherPartyFollowsTheInvoicePageRule_whenTheSubmissionMovedToAThirdClient(
            String invoiceType, String expectedOtherParty) throws Exception {
        ResultSet rs = mock(ResultSet.class);
        lenient().when(rs.getString("submission_client_number")).thenReturn("00009999");
        lenient().when(rs.getString("submission_client_locn_code")).thenReturn("00");
        lenient().when(rs.getString("seller_client_number")).thenReturn("00001111");
        lenient().when(rs.getString("seller_client_locn_code")).thenReturn("00");
        lenient().when(rs.getString("buyer_client_number")).thenReturn("00002222");
        lenient().when(rs.getString("buyer_client_locn_code")).thenReturn("00");
        lenient().when(rs.getString("invoice_type")).thenReturn(invoiceType);
        lenient().when(rs.getString("buyer_party_name")).thenReturn("Buyer Co");
        lenient().when(rs.getString("seller_party_name")).thenReturn("Seller Co");
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenAnswer(inv -> rowMapperOf(inv).mapRow(rs, 0));
        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenAnswer(inv -> List.of(rowMapperOf(inv).mapRow(rs, 0)));

        SubmissionDetailResponse detail = repository.findDetail(9001L, ClientScope.allClients()).orElseThrow();

        assertThat(detail.invoices().get(0).otherPartyName()).isEqualTo(expectedOtherParty);
    }

    @Test
    void findDetail_keysHeaderOnSubmissionNumber_andChildrenOnResolvedCspId() throws Exception {
        ResultSet rs = mock(ResultSet.class);
        // The header row is what resolves the internal id the child queries hang off.
        lenient().when(rs.getLong("csp_submission_id")).thenReturn(200456L);

        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenAnswer(inv -> rowMapperOf(inv).mapRow(rs, 0));
        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenAnswer(inv -> List.of(rowMapperOf(inv).mapRow(rs, 0)));

        repository.findDetail(9001L, ClientScope.allClients());

        // Header: looked up by the business submission number, not the internal id.
        ArgumentCaptor<String> headerSql = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<SqlParameterSource> headerParams = ArgumentCaptor.forClass(SqlParameterSource.class);
        verify(jdbc).queryForObject(headerSql.capture(), headerParams.capture(), this.<Object>rowMapper());
        assertThat(headerSql.getValue())
                .contains("sub.submission_id = :submissionId")
                // submission_id is not a primary key; a duplicate must not blow up as a
                // 500, and must resolve to the same row every time rather than whichever
                // one Oracle happens to return.
                .contains("FETCH FIRST 1 ROW ONLY")
                .containsSubsequence("ORDER BY sub.csp_submission_id DESC", "FETCH FIRST 1 ROW ONLY")
                // ESF's IDs come from a shared sequence and can match a modern submission number.
                .contains("sub.entry_userid")
                .doesNotContainIgnoringCase("electronic_submission");
        assertThat(headerParams.getValue().getValue("submissionId")).isEqualTo(9001L);

        // Invoices + line items: bound to the csp_submission_id the header resolved.
        ArgumentCaptor<SqlParameterSource> childParams = ArgumentCaptor.forClass(SqlParameterSource.class);
        verify(jdbc, times(2)).query(anyString(), childParams.capture(), this.<Object>rowMapper());
        assertThat(childParams.getAllValues())
                .allSatisfy(params -> assertThat(params.getValue("id")).isEqualTo(200456L));
    }

    @Test
    void findDetail_notFound_returnsEmpty() {
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenThrow(new EmptyResultDataAccessException(1));

        assertThat(repository.findDetail(999L, ClientScope.allClients())).isEmpty();
    }

    // ---------------------------------------------------------------
    // findInvoiceComments
    // ---------------------------------------------------------------

    @Test
    void findInvoiceComments_mapsRows() throws Exception {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getString("invoice_number")).thenReturn("WFP521046");
        when(rs.getString("status")).thenReturn("Approved");
        when(rs.getString("comment_text")).thenReturn("Looks good");

        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<SubmissionInvoiceCommentResponse>rowMapper()))
                .thenAnswer(inv -> List.of(rowMapperOf(inv).mapRow(rs, 0)));

        List<SubmissionInvoiceCommentResponse> comments = repository.findInvoiceComments(200456L, ClientScope.allClients());

        assertThat(comments).hasSize(1);
        assertThat(comments.get(0).invoiceNumber()).isEqualTo("WFP521046");
        assertThat(comments.get(0).comment()).isEqualTo("Looks good");
    }

    // ---------------------------------------------------------------
    // Client scope
    // ---------------------------------------------------------------

    private static final ClientScope TWO_CLIENTS = ClientScope.of(List.of("00000002", "00000001"));

    @Test
    void search_unrestricted_hasNoClientFilter() {
        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<SubmissionHistoryRowResponse>rowMapper()))
                .thenReturn(List.of());
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), eq(Long.class))).thenReturn(0L);

        repository.search(PageRequest.of(0, 10), ClientScope.allClients());

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<SqlParameterSource> params = ArgumentCaptor.forClass(SqlParameterSource.class);
        verify(jdbc).query(sql.capture(), params.capture(), this.<SubmissionHistoryRowResponse>rowMapper());
        assertThat(sql.getValue()).doesNotContain("client_number IN");
        assertThat(params.getValue().hasValue("clientNumbers")).isFalse();
    }

    @Test
    void search_restricted_filtersRowsAndCountToTheScopesClients() {
        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<SubmissionHistoryRowResponse>rowMapper()))
                .thenReturn(List.of());
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), eq(Long.class))).thenReturn(0L);

        repository.search(PageRequest.of(0, 10), TWO_CLIENTS);

        ArgumentCaptor<String> dataSql = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<SqlParameterSource> params = ArgumentCaptor.forClass(SqlParameterSource.class);
        verify(jdbc).query(dataSql.capture(), params.capture(), this.<SubmissionHistoryRowResponse>rowMapper());
        ArgumentCaptor<String> countSql = ArgumentCaptor.forClass(String.class);
        verify(jdbc).queryForObject(countSql.capture(), any(SqlParameterSource.class), eq(Long.class));
        // A submission is listed only when it holds an invoice the client may see, before ORDER BY / paging; the
        // total counts only those rows, and each row's invoice counts only the visible invoices.
        assertThat(dataSql.getValue())
                .containsSubsequence("ic.seller_client_number IN (:clientNumbers)", "AND EXISTS (SELECT 1 FROM THE.coastal_log_sale vis WHERE vis.csp_submission_id = sub.csp_submission_id",
                        "vis.buyer_client_number IN (:clientNumbers)", "ORDER BY");
        assertThat(countSql.getValue()).contains("AND EXISTS (SELECT 1 FROM THE.coastal_log_sale vis WHERE vis.csp_submission_id = sub.csp_submission_id");
        assertThat(params.getValue().getValue("clientNumbers")).isEqualTo(List.of("00000001", "00000002"));
    }

    // Legacy showed an organization only its own submissions, so a buyer or seller on another's sees no submitter.
    @Test
    void search_restricted_hidesSubmittedByOnOtherOrganizationsSubmissions() {
        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<SubmissionHistoryRowResponse>rowMapper()))
                .thenReturn(List.of());
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), eq(Long.class))).thenReturn(0L);

        repository.search(PageRequest.of(0, 10, Sort.by("submittedBy")), TWO_CLIENTS);

        ArgumentCaptor<String> dataSql = ArgumentCaptor.forClass(String.class);
        verify(jdbc).query(dataSql.capture(), any(SqlParameterSource.class),
                this.<SubmissionHistoryRowResponse>rowMapper());
        // Sorting uses the alias, so hidden submitters can't be inferred from the row order either.
        assertThat(dataSql.getValue()).containsSubsequence(
                "CASE WHEN sub.client_number IN (:clientNumbers) THEN sub.entry_userid END", "AS submitted_by",
                "ORDER BY submitted_by ASC");
    }

    @Test
    void findDetail_restricted_hidesTheSubmitterAndContactDetailsOnOtherOrganizationsSubmissions() {
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenThrow(new EmptyResultDataAccessException(1));

        repository.findDetail(9001L, TWO_CLIENTS);

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(jdbc).queryForObject(sql.capture(), any(SqlParameterSource.class), this.<Object>rowMapper());
        assertThat(sql.getValue()).containsSubsequence(
                "CASE WHEN sub.client_number IN (:clientNumbers) THEN sub.entry_userid END", "AS submitted_by",
                "CASE WHEN sub.client_number IN (:clientNumbers) THEN sub.submitter_email END", "AS email",
                "CASE WHEN sub.client_number IN (:clientNumbers) THEN sub.submitter_phone END", "AS telephone");
    }

    @Test
    void findDetail_unrestricted_showsTheSubmitterAndContactDetails() {
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenThrow(new EmptyResultDataAccessException(1));

        repository.findDetail(9001L, ClientScope.allClients());

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(jdbc).queryForObject(sql.capture(), any(SqlParameterSource.class), this.<Object>rowMapper());
        assertThat(sql.getValue())
                .doesNotContain("CASE WHEN sub.client_number")
                .containsSubsequence("sub.entry_userid", "AS submitted_by",
                        "sub.submitter_email", "AS email", "sub.submitter_phone", "AS telephone");
    }

    @Test
    void findDetail_restricted_filtersTheHeaderLookup() {
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenThrow(new EmptyResultDataAccessException(1));

        // Another client's submission is simply not found.
        assertThat(repository.findDetail(9001L, TWO_CLIENTS)).isEmpty();

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<SqlParameterSource> params = ArgumentCaptor.forClass(SqlParameterSource.class);
        verify(jdbc).queryForObject(sql.capture(), params.capture(), this.<Object>rowMapper());
        // The admin comment comes only from a visible invoice, and the submission must hold one.
        assertThat(sql.getValue()).containsSubsequence(
                "cmt.seller_client_number IN (:clientNumbers)",
                "sub.submission_id = :submissionId", "AND EXISTS (SELECT 1 FROM THE.coastal_log_sale vis WHERE vis.csp_submission_id = sub.csp_submission_id",
                "ORDER BY sub.csp_submission_id DESC");
        assertThat(params.getValue().getValue("clientNumbers")).isEqualTo(List.of("00000001", "00000002"));
    }

    // Detail lists only the client's own invoices and their lines, never a sibling's prices or comments.
    @Test
    void findDetail_restricted_filtersTheInvoicesAndLineItemsToTheClientsOwn() throws Exception {
        ResultSet rs = mock(ResultSet.class);
        lenient().when(rs.getLong("csp_submission_id")).thenReturn(200456L);
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenAnswer(inv -> rowMapperOf(inv).mapRow(rs, 0));
        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper())).thenReturn(List.of());

        repository.findDetail(9001L, TWO_CLIENTS);

        ArgumentCaptor<String> childSql = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<SqlParameterSource> childParams = ArgumentCaptor.forClass(SqlParameterSource.class);
        verify(jdbc, times(2)).query(childSql.capture(), childParams.capture(), this.<Object>rowMapper());
        assertThat(childSql.getAllValues()).allSatisfy(sql -> assertThat(sql).containsSubsequence(
                "inv.csp_submission_id = :id", "AND (inv.seller_client_number IN (:clientNumbers)",
                "OR inv.buyer_client_number IN (:clientNumbers)", "AND sub.client_number IN (:clientNumbers)))"));
        assertThat(childParams.getAllValues())
                .allSatisfy(params -> assertThat(params.getValue("clientNumbers")).isEqualTo(List.of("00000001", "00000002")));
    }

    @Test
    void findDetail_unrestricted_hasNoClientFilter() {
        when(jdbc.queryForObject(anyString(), any(SqlParameterSource.class), this.<Object>rowMapper()))
                .thenThrow(new EmptyResultDataAccessException(1));

        repository.findDetail(9001L, ClientScope.allClients());

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        verify(jdbc).queryForObject(sql.capture(), any(SqlParameterSource.class), this.<Object>rowMapper());
        assertThat(sql.getValue()).doesNotContain("client_number IN");
    }

    @Test
    void findInvoiceComments_restricted_joinsTheSubmissionAndFiltersItsClient() {
        when(jdbc.query(anyString(), any(SqlParameterSource.class), this.<SubmissionInvoiceCommentResponse>rowMapper()))
                .thenReturn(List.of());

        assertThat(repository.findInvoiceComments(200456L, TWO_CLIENTS)).isEmpty();

        ArgumentCaptor<String> sql = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<SqlParameterSource> params = ArgumentCaptor.forClass(SqlParameterSource.class);
        verify(jdbc).query(sql.capture(), params.capture(), this.<SubmissionInvoiceCommentResponse>rowMapper());
        assertThat(sql.getValue()).containsSubsequence(
                "INNER JOIN THE.csp_submission sub", "inv.csp_submission_id = :id",
                "AND (inv.seller_client_number IN (:clientNumbers)", "OR inv.buyer_client_number IN (:clientNumbers)",
                "ORDER BY inv.coastal_log_sale_id");
        assertThat(params.getValue().getValue("clientNumbers")).isEqualTo(List.of("00000001", "00000002"));
    }

    // ---------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------

    /** Typed {@code any()} matcher for the RowMapper argument. */
    private <T> RowMapper<T> rowMapper() {
        return any();
    }

    /** Pulls the RowMapper the repository passed to the mocked jdbc call. */
    @SuppressWarnings("unchecked")
    private <T> RowMapper<T> rowMapperOf(org.mockito.invocation.InvocationOnMock inv) {
        return (RowMapper<T>) inv.getArgument(2);
    }
}
