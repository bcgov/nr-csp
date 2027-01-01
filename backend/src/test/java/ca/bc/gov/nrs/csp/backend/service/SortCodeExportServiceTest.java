package ca.bc.gov.nrs.csp.backend.service;

import ca.bc.gov.nrs.csp.backend.service.model.ReportResult;
import ca.bc.gov.nrs.csp.backend.service.model.SortCode;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.Month;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;

@ExtendWith(MockitoExtension.class)
class SortCodeExportServiceTest {

    @Mock SortCodeService sortCodeService;

    @InjectMocks SortCodeExportService service;

    private static final SortCode SAMPLE = new SortCode(
        "SC1",
        "Douglas Fir",
        LocalDate.of(2020, Month.JANUARY, 1),
        LocalDate.of(2099, Month.DECEMBER, 31),
        LocalDateTime.of(2024, Month.JUNE, 1, 14, 35)
    );

    private static final SortCode NULL_DATES = new SortCode(
        "SC2",
        "Value with, comma",
        LocalDate.of(2020, Month.JANUARY, 1),
        null,
        null
    );

    @Test
    void exportPdf_returnsFilenameWithPdfExtension() {
        given(sortCodeService.listAll()).willReturn(List.of(SAMPLE));

        ReportResult result = service.exportPdf();

        assertThat(result.filename()).isEqualTo("Sortcodes.pdf");
    }

    @Test
    void exportPdf_returnsPdfMagicBytes() {
        given(sortCodeService.listAll()).willReturn(List.of(SAMPLE));

        ReportResult result = service.exportPdf();

        assertThat(result.data()).isNotEmpty();
        assertThat(result.data()[0]).isEqualTo((byte) '%');
        assertThat(result.data()[1]).isEqualTo((byte) 'P');
        assertThat(result.data()[2]).isEqualTo((byte) 'D');
        assertThat(result.data()[3]).isEqualTo((byte) 'F');
    }

    @Test
    void exportPdf_emptyList_returnsValidPdf() {
        given(sortCodeService.listAll()).willReturn(List.of());

        ReportResult result = service.exportPdf();

        assertThat(result.data()).isNotEmpty();
        assertThat(result.data()[0]).isEqualTo((byte) '%');
    }

    @Test
    void exportCsv_returnsFilenameWithCsvExtension() {
        given(sortCodeService.listAll()).willReturn(List.of(SAMPLE));

        ReportResult result = service.exportCsv();

        assertThat(result.filename()).isEqualTo("Sortcodes.csv");
    }

    @Test
    void exportCsv_containsHeaderRow() {
        given(sortCodeService.listAll()).willReturn(List.of(SAMPLE));

        ReportResult result = service.exportCsv();

        String csv = new String(result.data(), StandardCharsets.UTF_8);
        assertThat(csv).startsWith("Sort Code,Description,Effective Date,Expiry Date\n");
    }

    @Test
    void exportCsv_containsSortCodeData() {
        given(sortCodeService.listAll()).willReturn(List.of(SAMPLE));

        ReportResult result = service.exportCsv();

        String csv = new String(result.data(), StandardCharsets.UTF_8);
        assertThat(csv).contains("SC1,Douglas Fir,2020-01-01,2099-12-31");
    }

    @Test
    void exportCsv_emptyList_returnsHeaderOnly() {
        given(sortCodeService.listAll()).willReturn(List.of());

        ReportResult result = service.exportCsv();

        String csv = new String(result.data(), StandardCharsets.UTF_8);
        assertThat(csv.lines().count()).isEqualTo(1L);
    }

    @Test
    void exportCsv_nullDates_rendersEmptyStrings() {
        given(sortCodeService.listAll()).willReturn(List.of(NULL_DATES));

        ReportResult result = service.exportCsv();

        String csv = new String(result.data(), StandardCharsets.UTF_8);
        assertThat(csv)
                .contains("SC2")
                .contains("2020-01-01,");
    }

    @Test
    void exportCsv_descriptionWithComma_isQuoted() {
        given(sortCodeService.listAll()).willReturn(List.of(NULL_DATES));

        ReportResult result = service.exportCsv();

        String csv = new String(result.data(), StandardCharsets.UTF_8);
        assertThat(csv).contains("\"Value with, comma\"");
    }

    // Same columns and rows as the CSV, with dates as date cells.
    @Test
    void exportXls_returnsWorkbookWithCsvColumnsAndRows() throws IOException {
        given(sortCodeService.listAll()).willReturn(List.of(SAMPLE, NULL_DATES));

        ReportResult result = service.exportXls();

        assertThat(result.filename()).isEqualTo("Sortcodes.xlsx");
        try (XSSFWorkbook workbook = new XSSFWorkbook(new ByteArrayInputStream(result.data()))) {
            Sheet sheet = workbook.getSheetAt(0);
            assertThat(sheet.getLastRowNum()).isEqualTo(2);
            assertThat(sheet.getRow(0)).extracting(Cell::getStringCellValue)
                    .containsExactly("Sort Code", "Description", "Effective Date", "Expiry Date");
            Row first = sheet.getRow(1);
            assertThat(first.getCell(0).getStringCellValue()).isEqualTo("SC1");
            assertThat(first.getCell(1).getStringCellValue()).isEqualTo("Douglas Fir");
            assertThat(first.getCell(2).getCellType()).isEqualTo(CellType.NUMERIC);
            assertThat(first.getCell(2).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.of(2020, Month.JANUARY, 1));
            assertThat(first.getCell(3).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.of(2099, Month.DECEMBER, 31));
            Row second = sheet.getRow(2);
            assertThat(second.getCell(1).getStringCellValue()).isEqualTo("Value with, comma");
            assertThat(second.getCell(3)).isNull();
        }
    }

    @Test
    void exportXls_emptyList_returnsHeaderOnly() throws IOException {
        given(sortCodeService.listAll()).willReturn(List.of());

        ReportResult result = service.exportXls();

        try (XSSFWorkbook workbook = new XSSFWorkbook(new ByteArrayInputStream(result.data()))) {
            assertThat(workbook.getSheetAt(0).getLastRowNum()).isZero();
        }
    }
}
