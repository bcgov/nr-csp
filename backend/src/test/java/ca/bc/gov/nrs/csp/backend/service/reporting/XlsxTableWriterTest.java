package ca.bc.gov.nrs.csp.backend.service.reporting;

import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class XlsxTableWriterTest {

    private static final String[] HEADERS = {"Code", "Rate", "Effective Date"};

    private Row writeOneRow(Object... values) throws IOException {
        byte[] data = XlsxTableWriter.write("Test", HEADERS, List.<Object[]>of(values));
        try (XSSFWorkbook workbook = new XSSFWorkbook(new ByteArrayInputStream(data))) {
            return workbook.getSheetAt(0).getRow(1);
        }
    }

    @Test
    void writesText_numbersAsNumbers_andDatesAsDates() throws IOException {
        Row row = writeOneRow("A", new BigDecimal("12.5"), LocalDate.of(2020, 1, 1));

        assertThat(row.getCell(0).getStringCellValue()).isEqualTo("A");
        assertThat(row.getCell(1).getCellType()).isEqualTo(CellType.NUMERIC);
        assertThat(row.getCell(1).getNumericCellValue()).isEqualTo(12.5);
        assertThat(DateUtil.isCellDateFormatted(row.getCell(2))).isTrue();
        assertThat(row.getCell(2).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.of(2020, 1, 1));
    }

    @Test
    void keepsExcelsFirstAndLastDates_asDates() throws IOException {
        Row first = writeOneRow("A", null, LocalDate.of(1900, 1, 1));
        Row last = writeOneRow("A", null, LocalDate.of(9999, 12, 31));

        assertThat(first.getCell(2).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.of(1900, 1, 1));
        assertThat(last.getCell(2).getLocalDateTimeCellValue().toLocalDate()).isEqualTo(LocalDate.of(9999, 12, 31));
    }

    // Excel has no date before 1900; POI would store -1, so the date goes in as the CSV's text.
    @Test
    void writesADateExcelCannotHold_asIsoText() throws IOException {
        Row row = writeOneRow("A", null, LocalDate.of(1899, 12, 31));

        Cell cell = row.getCell(2);
        assertThat(cell.getCellType()).isEqualTo(CellType.STRING);
        assertThat(cell.getStringCellValue()).isEqualTo("1899-12-31");
    }
}
