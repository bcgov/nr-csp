package ca.bc.gov.nrs.csp.backend.service.reporting;

import ca.bc.gov.nrs.csp.backend.exception.ReportGenerationException;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellStyle;
import org.apache.poi.ss.usermodel.Font;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.LocalDate;
import java.util.List;

/** Writes a table export as a one-sheet .xlsx workbook, with numbers and dates as typed cells. */
public final class XlsxTableWriter {

    private static final String DATE_FORMAT = "yyyy-mm-dd";
    private static final int MAX_COLUMN_CHARS = 60;
    // Excel has no date before 1900, so an earlier date is written as the CSV's ISO text.
    private static final int FIRST_EXCEL_YEAR = 1900;

    private XlsxTableWriter() {
    }

    public static byte[] write(String sheetName, String[] headers, List<Object[]> rows) {
        try (XSSFWorkbook workbook = new XSSFWorkbook(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = workbook.createSheet(sheetName);
            Font bold = workbook.createFont();
            bold.setBold(true);
            CellStyle headerStyle = workbook.createCellStyle();
            headerStyle.setFont(bold);
            CellStyle dateStyle = workbook.createCellStyle();
            dateStyle.setDataFormat(workbook.createDataFormat().getFormat(DATE_FORMAT));

            int[] columnChars = new int[headers.length];
            Row headerRow = sheet.createRow(0);
            for (int c = 0; c < headers.length; c++) {
                Cell cell = headerRow.createCell(c);
                cell.setCellValue(headers[c]);
                cell.setCellStyle(headerStyle);
                columnChars[c] = headers[c].length();
            }

            for (int r = 0; r < rows.size(); r++) {
                Row row = sheet.createRow(r + 1);
                Object[] values = rows.get(r);
                for (int c = 0; c < values.length; c++) {
                    Object value = values[c];
                    if (value == null) continue;
                    Cell cell = row.createCell(c);
                    if (value instanceof Number number) {
                        cell.setCellValue(number.doubleValue());
                    } else if (value instanceof LocalDate date && date.getYear() >= FIRST_EXCEL_YEAR) {
                        cell.setCellValue(date);
                        cell.setCellStyle(dateStyle);
                    } else {
                        cell.setCellValue(value.toString());
                    }
                    columnChars[c] = Math.max(columnChars[c], value.toString().length());
                }
            }

            // Sized from the text, since autoSizeColumn needs AWT fonts the container may not have.
            for (int c = 0; c < headers.length; c++) {
                sheet.setColumnWidth(c, (Math.min(columnChars[c], MAX_COLUMN_CHARS) + 2) * 256);
            }

            workbook.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new ReportGenerationException("Failed to write the " + sheetName + " workbook", e);
        }
    }
}
