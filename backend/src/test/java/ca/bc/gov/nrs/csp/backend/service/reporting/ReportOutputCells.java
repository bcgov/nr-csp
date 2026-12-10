package ca.bc.gov.nrs.csp.backend.service.reporting;

import net.sf.jasperreports.engine.JRPrintElement;
import net.sf.jasperreports.engine.JRPrintFrame;
import net.sf.jasperreports.engine.JRPrintPage;
import net.sf.jasperreports.engine.JRPrintText;
import net.sf.jasperreports.engine.JasperPrint;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.apache.poi.ss.usermodel.DateUtil;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

/** Counts the texts a filled report prints and the cells an export holds, to find cells an export lost. */
public final class ReportOutputCells {

    private ReportOutputCells() {
    }

    /** What a workbook should hold: numbers as numbers, dates as dates, the rest as text. */
    public static Map<String, Integer> printedForWorkbook(JasperPrint print) {
        Map<String, Integer> cells = new TreeMap<>();
        for (JRPrintText text : texts(print)) {
            Object value = text.getValue();
            if (value instanceof Number number) add(cells, "number " + number(number.doubleValue()));
            else if (value instanceof Date) add(cells, "date");
            else if (!plain(text).isBlank()) add(cells, "text " + plain(text));
        }
        return cells;
    }

    /** What a CSV should hold: every printed text as it reads on the page. */
    public static Map<String, Integer> printedForCsv(JasperPrint print) {
        Map<String, Integer> cells = new TreeMap<>();
        for (JRPrintText text : texts(print)) {
            if (!plain(text).isBlank()) add(cells, "text " + plain(text));
        }
        return cells;
    }

    public static Map<String, Integer> workbookCells(byte[] xlsx) {
        Map<String, Integer> cells = new TreeMap<>();
        for (List<Cell> row : workbookRows(xlsx)) {
            for (Cell cell : row) {
                if (cell.getCellType() == CellType.STRING && !cell.getStringCellValue().isBlank()) {
                    add(cells, "text " + cell.getStringCellValue().trim());
                } else if (cell.getCellType() == CellType.NUMERIC) {
                    add(cells, DateUtil.isCellDateFormatted(cell) ? "date" : "number " + number(cell.getNumericCellValue()));
                }
            }
        }
        return cells;
    }

    public static List<List<Cell>> workbookRows(byte[] xlsx) {
        try (XSSFWorkbook workbook = new XSSFWorkbook(new ByteArrayInputStream(xlsx))) {
            List<List<Cell>> rows = new ArrayList<>();
            for (int s = 0; s < workbook.getNumberOfSheets(); s++) {
                Sheet sheet = workbook.getSheetAt(s);
                for (Row row : sheet) {
                    List<Cell> cells = new ArrayList<>();
                    row.forEach(cells::add);
                    rows.add(cells);
                }
            }
            return rows;
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    public static Map<String, Integer> csvCells(byte[] csv) {
        Map<String, Integer> cells = new TreeMap<>();
        for (List<String> row : csvRows(csv)) {
            for (String cell : row) {
                if (!cell.isBlank()) add(cells, "text " + cell.trim());
            }
        }
        return cells;
    }

    public static List<List<String>> csvRows(byte[] csv) {
        String text = new String(csv, StandardCharsets.UTF_8);
        List<List<String>> rows = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder cell = new StringBuilder();
        boolean quoted = false;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (quoted) {
                if (c == '"' && i + 1 < text.length() && text.charAt(i + 1) == '"') { cell.append('"'); i++; }
                else if (c == '"') quoted = false;
                else cell.append(c);
            } else if (c == '"') {
                quoted = true;
            } else if (c == ',') {
                row.add(cell.toString()); cell.setLength(0);
            } else if (c == '\n') {
                row.add(cell.toString()); cell.setLength(0); rows.add(row); row = new ArrayList<>();
            } else if (c != '\r') {
                cell.append(c);
            }
        }
        if (cell.length() > 0 || !row.isEmpty()) { row.add(cell.toString()); rows.add(row); }
        return rows;
    }

    /** The cells in expected that actual lacks, with how many of each are missing. */
    public static Map<String, Integer> missing(Map<String, Integer> expected, Map<String, Integer> actual) {
        Map<String, Integer> missing = new TreeMap<>();
        expected.forEach((cell, count) -> {
            int shortfall = count - actual.getOrDefault(cell, 0);
            if (shortfall > 0) missing.put(cell, shortfall);
        });
        return missing;
    }

    private static List<JRPrintText> texts(JasperPrint print) {
        List<JRPrintText> texts = new ArrayList<>();
        for (JRPrintPage page : print.getPages()) collect(page.getElements(), texts);
        return texts;
    }

    private static void collect(List<JRPrintElement> elements, List<JRPrintText> texts) {
        for (JRPrintElement element : elements) {
            if (element instanceof JRPrintText text) texts.add(text);
            else if (element instanceof JRPrintFrame frame) collect(frame.getElements(), texts);
        }
    }

    // Styled or HTML text (such as m<sup>3</sup>) reaches a cell as its plain characters.
    private static String plain(JRPrintText text) {
        String full = text.getFullText() == null ? "" : text.getFullText();
        if (text.getMarkup() != null && !"none".equals(text.getMarkup())) {
            full = full.replaceAll("<[^>]+>", "").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&");
        }
        return full.trim();
    }

    private static String number(double value) {
        return new BigDecimal(String.valueOf(value)).setScale(6, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();
    }

    private static void add(Map<String, Integer> cells, String cell) {
        cells.merge(cell, 1, Integer::sum);
    }
}
