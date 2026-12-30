package ca.bc.gov.nrs.csp.backend.service;

import ca.bc.gov.nrs.csp.backend.controller.dto.sortcode.CreateSortCodeRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.sortcode.UpdateSortCodeRequest;
import ca.bc.gov.nrs.csp.backend.exception.BadRequestException;
import ca.bc.gov.nrs.csp.backend.exception.ConflictException;
import ca.bc.gov.nrs.csp.backend.exception.ResourceNotFoundException;
import ca.bc.gov.nrs.csp.backend.exception.StaleRecordException;
import ca.bc.gov.nrs.csp.backend.repository.SortCodeRepository;
import ca.bc.gov.nrs.csp.backend.repository.ValidationLookupRepository;
import ca.bc.gov.nrs.csp.backend.service.model.LastSave;
import ca.bc.gov.nrs.csp.backend.service.model.SortCode;
import ca.bc.gov.nrs.csp.backend.util.validation.CommonValidation;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.Month;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;

@ExtendWith(MockitoExtension.class)
class SortCodeServiceTest {

    @Mock SortCodeRepository sortCodeRepository;
    @Mock ValidationLookupRepository validationLookupRepository;

    SortCodeService sortCodeService;

    private static final ZoneId BUSINESS_ZONE = ZoneId.of("America/Vancouver");
    private static final LocalDate FIXED_DATE = LocalDate.of(2024, Month.JULY, 22);
    private static final LocalDateTime SAVED_AT = LocalDateTime.of(2024, Month.JULY, 1, 14, 35);
    private final Clock clock =
            Clock.fixed(FIXED_DATE.atTime(9, 15, 30, 987_000_000).atZone(BUSINESS_ZONE).toInstant(), BUSINESS_ZONE);

    @BeforeEach
    void setUp() {
        sortCodeService = new SortCodeService(sortCodeRepository, new CommonValidation(validationLookupRepository), clock);
    }

    // helper returns a canonical sample sort code used by tests
    private SortCode sampleSortCode() {
        return new SortCode("A", "Lumber - Cedar", LocalDate.of(1990, Month.JANUARY, 1), LocalDate.of(9999, Month.DECEMBER, 31), SAVED_AT);
    }

    // ---------------------------------------------------------------
    // listAll()
    // ---------------------------------------------------------------

    @Test
    void listAll_delegatesToRepository() {
        given(sortCodeRepository.findAll()).willReturn(List.of(sampleSortCode()));

        List<SortCode> results = sortCodeService.listAll();

        assertThat(results).hasSize(1);
        assertThat(results.getFirst().sortCode()).isEqualTo("A");
    }

    @Test
    void listAll_paged_delegatesToRepository() {
        PageRequest pageable = PageRequest.of(0, 10);
        Page<SortCode> page = new PageImpl<>(List.of(sampleSortCode()), pageable, 1);
        given(sortCodeRepository.findAll(pageable)).willReturn(page);

        Page<SortCode> result = sortCodeService.listAll(pageable);

        assertThat(result.getTotalElements()).isEqualTo(1);
        assertThat(result.getContent().getFirst().sortCode()).isEqualTo("A");
    }

    // ---------------------------------------------------------------
    // create()
    // ---------------------------------------------------------------

    @Test
    void create_uppercasesSortCode() {
        CreateSortCodeRequest request = new CreateSortCodeRequest(
                "a", "Lumber", LocalDate.of(1990, Month.JANUARY, 1), LocalDate.of(9999, Month.DECEMBER, 31));
        given(sortCodeRepository.existsByCode("A")).willReturn(false);
        given(sortCodeRepository.findByCode("A")).willReturn(Optional.of(sampleSortCode()));

        sortCodeService.create(request);

        verify(sortCodeRepository).insert(any(SortCode.class));
        verify(sortCodeRepository).findByCode("A");
    }

    @Test
    void create_duplicateSortCode_throwsConflict() {
        CreateSortCodeRequest request = new CreateSortCodeRequest(
                "A", "Lumber", LocalDate.of(1990, Month.JANUARY, 1), LocalDate.of(9999, Month.DECEMBER, 31));
        given(sortCodeRepository.existsByCode("A")).willReturn(true);

        assertThatThrownBy(() -> sortCodeService.create(request))
                .isInstanceOf(ConflictException.class)
                .hasMessageContaining("'A' already exists");
    }

    @Test
    void create_effectiveDateAfterExpiryDate_throwsBadRequest() {
        CreateSortCodeRequest request = new CreateSortCodeRequest(
                "A", "Lumber", LocalDate.of(2025, Month.JANUARY, 1), LocalDate.of(2024, Month.JANUARY, 1));
        given(sortCodeRepository.existsByCode("A")).willReturn(false);

        assertThatThrownBy(() -> sortCodeService.create(request))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("Effective date must not be after expiry date");
    }

    @Test
    void create_sameEffectiveAndExpiryDate_succeeds() {
        LocalDate same = LocalDate.of(2024, Month.JUNE, 1);
        CreateSortCodeRequest request = new CreateSortCodeRequest("A", "Lumber", same, same);
        given(sortCodeRepository.existsByCode("A")).willReturn(false);
        given(sortCodeRepository.findByCode("A")).willReturn(Optional.of(sampleSortCode()));

        sortCodeService.create(request);

        verify(sortCodeRepository).insert(any(SortCode.class));
    }

    // ---------------------------------------------------------------
    // update()
    // ---------------------------------------------------------------

    @Test
    void update_notFound_throwsResourceNotFound() {
        given(sortCodeRepository.existsByCode("Z")).willReturn(false);
        UpdateSortCodeRequest request = new UpdateSortCodeRequest("desc", LocalDate.of(2020, Month.JANUARY, 1), LocalDate.of(2030, Month.JANUARY, 1), SAVED_AT);

        assertThatThrownBy(() -> sortCodeService.update("Z", request))
                .isInstanceOf(ResourceNotFoundException.class)
                .hasMessageContaining("'Z' not found");
    }

    @Test
    void update_effectiveDateAfterExpiryDate_throwsBadRequest() {
        given(sortCodeRepository.existsByCode("A")).willReturn(true);
        UpdateSortCodeRequest request = new UpdateSortCodeRequest("desc", LocalDate.of(2030, Month.JANUARY, 1), LocalDate.of(2020, Month.JANUARY, 1), SAVED_AT);

        assertThatThrownBy(() -> sortCodeService.update("A", request))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("Effective date must not be after expiry date");
    }

    @Test
    void update_uppercasesPathCode() {
        given(sortCodeRepository.existsByCode("A")).willReturn(true);
        given(sortCodeRepository.update(eq("A"), any(SortCode.class), eq(SAVED_AT))).willReturn(true);
        given(sortCodeRepository.findByCode("A")).willReturn(Optional.of(sampleSortCode()));

        sortCodeService.update("a", new UpdateSortCodeRequest("New desc", LocalDate.of(1990, Month.JANUARY, 1), LocalDate.of(9999, Month.DECEMBER, 31), SAVED_AT));

        verify(sortCodeRepository).update(eq("A"), any(SortCode.class), eq(SAVED_AT));
    }

    // The column holds whole seconds, and the next save compares against it.
    @Test
    void update_stampsTheTimeToTheSecond() {
        given(sortCodeRepository.existsByCode("A")).willReturn(true);
        given(sortCodeRepository.update(eq("A"), any(SortCode.class), eq(SAVED_AT))).willReturn(true);
        given(sortCodeRepository.findByCode("A")).willReturn(Optional.of(sampleSortCode()));

        sortCodeService.update("A", new UpdateSortCodeRequest("New desc", LocalDate.of(1990, Month.JANUARY, 1), LocalDate.of(9999, Month.DECEMBER, 31), SAVED_AT));

        ArgumentCaptor<SortCode> saved = ArgumentCaptor.forClass(SortCode.class);
        verify(sortCodeRepository).update(eq("A"), saved.capture(), eq(SAVED_AT));
        assertThat(saved.getValue().updateTimestamp()).isEqualTo(FIXED_DATE.atTime(9, 15, 30));
    }

    @Test
    void update_savedByAnotherUserSinceItWasRead_isRefusedWithTheTimeOfThatSave() {
        LocalDateTime openedAt = SAVED_AT.minusDays(3);
        UpdateSortCodeRequest request = new UpdateSortCodeRequest("New desc", LocalDate.of(1990, Month.JANUARY, 1), LocalDate.of(9999, Month.DECEMBER, 31), openedAt);
        given(sortCodeRepository.existsByCode("A")).willReturn(true);
        given(sortCodeRepository.update(eq("A"), any(SortCode.class), eq(openedAt))).willReturn(false);
        given(sortCodeRepository.findByCode("A")).willReturn(Optional.of(sampleSortCode()));

        assertThatThrownBy(() -> sortCodeService.update("A", request))
                .isInstanceOfSatisfying(StaleRecordException.class,
                        ex -> assertThat(ex.lastSave()).isEqualTo(new LastSave(SAVED_AT, null)))
                .hasMessageContaining("changed by another user");
    }

    @Test
    void update_deletedByAnotherUserMeanwhile_throwsResourceNotFound() {
        given(sortCodeRepository.existsByCode("A")).willReturn(true);
        given(sortCodeRepository.findByCode("A")).willReturn(Optional.empty());
        UpdateSortCodeRequest request = new UpdateSortCodeRequest("New desc", LocalDate.of(1990, Month.JANUARY, 1), LocalDate.of(9999, Month.DECEMBER, 31), SAVED_AT);

        assertThatThrownBy(() -> sortCodeService.update("A", request)).isInstanceOf(ResourceNotFoundException.class);
    }

    @Test
    void update_validRequest_returnsUpdatedRecord() {
        SortCode updated = new SortCode("A", "Updated", LocalDate.of(2000, Month.JANUARY, 1), LocalDate.of(9999, Month.DECEMBER, 31), SAVED_AT);
        given(sortCodeRepository.existsByCode("A")).willReturn(true);
        given(sortCodeRepository.update(eq("A"), any(SortCode.class), eq(SAVED_AT))).willReturn(true);
        given(sortCodeRepository.findByCode("A")).willReturn(Optional.of(updated));

        SortCode result = sortCodeService.update("A",
                new UpdateSortCodeRequest("Updated", LocalDate.of(2000, Month.JANUARY, 1), LocalDate.of(9999, Month.DECEMBER, 31), SAVED_AT));

        assertThat(result.description()).isEqualTo("Updated");
    }

    // ---------------------------------------------------------------
    // delete()
    // ---------------------------------------------------------------

    @Test
    void delete_notFound_throwsResourceNotFound() {
        given(sortCodeRepository.existsByCode("Z")).willReturn(false);

        assertThatThrownBy(() -> sortCodeService.delete("Z"))
                .isInstanceOf(ResourceNotFoundException.class)
                .hasMessageContaining("'Z' not found");
    }

    @Test
    void delete_found_delegatesToRepository() {
        given(sortCodeRepository.existsByCode("A")).willReturn(true);

        sortCodeService.delete("A");

        verify(sortCodeRepository).delete("A");
    }

    @Test
    void delete_uppercasesPathCode() {
        given(sortCodeRepository.existsByCode("A")).willReturn(true);

        sortCodeService.delete("a");

        verify(sortCodeRepository).delete("A");
    }
}
