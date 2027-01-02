package ca.bc.gov.nrs.csp.backend.service;

import ca.bc.gov.nrs.csp.backend.controller.dto.report.R06ReportRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.report.R07ReportRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.report.R08ReportRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.report.R10ReportRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.report.R11ReportRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.report.R12ReportRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.report.R13ReportRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.report.R13ShowOptions;
import ca.bc.gov.nrs.csp.backend.controller.dto.report.ReportFormat;
import ca.bc.gov.nrs.csp.backend.repository.CspSubmissionRepository;
import ca.bc.gov.nrs.csp.backend.service.model.ReportResult;
import ca.bc.gov.nrs.csp.backend.service.reporting.FixtureReportDatabase;
import ca.bc.gov.nrs.csp.backend.service.reporting.JasperReportRenderer;
import ca.bc.gov.nrs.csp.backend.service.reporting.ReportOutputCells;
import net.sf.jasperreports.engine.JasperPrint;
import org.apache.poi.ss.usermodel.Cell;
import org.apache.poi.ss.usermodel.CellType;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.ArgumentCaptor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;

import javax.sql.DataSource;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;

/**
 * Fills each report's real layout with fixture rows and opens the XLS workbook. Excel keeps only one
 * of two overlapping cells, so every text the report prints must reach the workbook.
 */
class ReportWorkbookTest {

    private static final String WIDEST_STAFF_USER_ID = "IDIR\\" + "W".repeat(8);
    private static final String WIDEST_REPORT_NAME = "W".repeat(100);

    private final DataSource db = new FixtureReportDatabase(2).dataSource();

    @BeforeEach
    void signIn() {
        SecurityContextHolder.getContext().setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(WIDEST_STAFF_USER_ID, null, List.of()));
    }

    @AfterEach
    void signOut() {
        SecurityContextHolder.clearContext();
    }

    record Generated(JasperPrint print, byte[] data) {
    }

    static Stream<Arguments> reports() {
        return Stream.of(
                Arguments.of("R06", (Function<ReportWorkbookTest, Generated>) t -> t.r06()),
                Arguments.of("R07", (Function<ReportWorkbookTest, Generated>) t -> t.r07()),
                Arguments.of("R08", (Function<ReportWorkbookTest, Generated>) t -> t.r08()),
                Arguments.of("R10", (Function<ReportWorkbookTest, Generated>) t -> t.r10()),
                Arguments.of("R11", (Function<ReportWorkbookTest, Generated>) t -> t.r11()),
                Arguments.of("R12", (Function<ReportWorkbookTest, Generated>) t -> t.r12()),
                Arguments.of("R13, every column", (Function<ReportWorkbookTest, Generated>) t -> t.r13(ReportFormat.XLS, everyColumn())),
                Arguments.of("R13, a few columns", (Function<ReportWorkbookTest, Generated>) t -> t.r13(ReportFormat.XLS, aFewColumns())));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("reports")
    void workbookHoldsEveryPrintedCell_withNumbersAsNumbers(String report, Function<ReportWorkbookTest, Generated> generate) {
        Generated generated = generate.apply(this);

        var printed = ReportOutputCells.printedForWorkbook(generated.print());
        var workbook = ReportOutputCells.workbookCells(generated.data());

        assertThat(ReportOutputCells.missing(printed, workbook)).as("cells %s lost in its workbook", report).isEmpty();
        assertThat(workbook.keySet()).as("%s numbers stored as numbers", report).anyMatch(cell -> cell.startsWith("number "));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("reports")
    void everyLabelPrintsInFull(String report, Function<ReportWorkbookTest, Generated> generate) {
        var labels = ReportOutputCells.labels(generate.apply(this).print(), report.substring(0, 3));

        assertThat(labels).isNotEmpty();
        assertThat(labels).as("labels cut short on %s", report).filteredOn(label -> !label.inLayout().contains(label.printed())).isEmpty();
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("reports")
    void headerPrintsTheWidestStaffUserIdInFull(String report, Function<ReportWorkbookTest, Generated> generate) {
        assertThat(ReportOutputCells.printedTexts(generate.apply(this).print())).as("user ID on %s", report)
                .filteredOn(text -> text.startsWith("IDIR")).isNotEmpty().containsOnly(WIDEST_STAFF_USER_ID);
    }

    @ParameterizedTest
    @EnumSource(value = ReportFormat.class, names = {"XLS", "CSV"})
    void r13PrintsTheWidestReportNameInFull_inHeaderAndFooter(ReportFormat format) {
        assertThat(ReportOutputCells.printedTexts(r13(format, everyColumn()).print()))
                .filteredOn(text -> text.startsWith("WW")).hasSizeGreaterThan(1).containsOnly(WIDEST_REPORT_NAME);
    }

    @Test
    void r06PrintsTheWidestBceidUserIdInFull() {
        assertThat(ReportOutputCells.printedTexts(r06().print())).contains(FixtureReportDatabase.WIDEST_USER_ID + "1");
    }

    @Test
    void r13Workbook_headerRowHoldsExactlyTheSelectedColumns_eachWithData_whenEveryColumnIsShown() {
        assertHeaderAndData(r13(ReportFormat.XLS, everyColumn()), r13HeaderLabels());
    }

    @Test
    void r13Workbook_headerRowHoldsExactlyTheSelectedColumns_eachWithData_whenAFewAreShown() {
        // The conversion factor has no show option, so the layout always prints it.
        assertHeaderAndData(r13(ReportFormat.XLS, aFewColumns()), Set.of("Invoice #", "Seller Name", "Volume",
                "Total Invoice Volume", "Amount", "Total Invoice Amount", "Comments Submitted", "Relative Price Conversion Factor"));
    }

    @Test
    void r13Csv_keepsEveryPrintedCell_whenEveryColumnIsShown() {
        Generated generated = r13(ReportFormat.CSV, everyColumn());

        assertThat(ReportOutputCells.missing(ReportOutputCells.printedForCsv(generated.print()),
                ReportOutputCells.csvCells(generated.data()))).isEmpty();
    }

    private void assertHeaderAndData(Generated generated, Set<String> expectedHeaders) {
        List<List<Cell>> rows = ReportOutputCells.workbookRows(generated.data());
        int headerRow = indexOfRowWith(rows, "Invoice #");
        List<Cell> header = rows.get(headerRow);
        assertThat(texts(header)).containsExactlyInAnyOrderElementsOf(expectedHeaders);

        List<List<Cell>> dataRows = rows.subList(headerRow + 1, rows.size()).stream()
                .filter(row -> texts(row).stream().anyMatch(text -> text.startsWith("client_invoice_no-")))
                .toList();
        assertThat(dataRows).hasSize(2);
        for (Cell column : header) {
            if (column.getCellType() != CellType.STRING || column.getStringCellValue().isBlank()) continue;
            for (List<Cell> row : dataRows) {
                assertThat(row).as("data under %s", column.getStringCellValue())
                        .anyMatch(cell -> cell.getColumnIndex() == column.getColumnIndex() && cell.getCellType() != CellType.BLANK
                                && !(cell.getCellType() == CellType.STRING && cell.getStringCellValue().isBlank()));
            }
        }
    }

    private static int indexOfRowWith(List<List<Cell>> rows, String text) {
        for (int i = 0; i < rows.size(); i++) {
            if (texts(rows.get(i)).contains(text)) return i;
        }
        throw new AssertionError("No row holds " + text);
    }

    private static List<String> texts(List<Cell> row) {
        return row.stream().filter(cell -> cell.getCellType() == CellType.STRING)
                .map(cell -> cell.getStringCellValue().trim()).filter(text -> !text.isEmpty()).toList();
    }

    // Every column header in the R13 layout, read from the layout itself.
    private static Set<String> r13HeaderLabels() {
        try (InputStream in = ReportWorkbookTest.class.getResourceAsStream("/reports/R13.jrxml")) {
            String jrxml = new String(in.readAllBytes(), StandardCharsets.UTF_8);
            String header = jrxml.substring(jrxml.indexOf("<columnHeader"), jrxml.indexOf("</columnHeader>"));
            Matcher label = Pattern.compile("<text><!\\[CDATA\\[(.*?)]]></text>").matcher(header);
            Set<String> labels = new LinkedHashSet<>();
            while (label.find()) labels.add(label.group(1).trim());
            return labels;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    // ── Generating each report through its service ───────────────────────────

    private Generated generate(Function<JasperReportRenderer, ReportResult> service) {
        JasperReportRenderer renderer = spy(new JasperReportRenderer(db));
        ReportResult result = service.apply(renderer);
        ArgumentCaptor<JasperPrint> print = ArgumentCaptor.forClass(JasperPrint.class);
        verify(renderer).exportReport(print.capture(), anyString(), anyString());
        return new Generated(print.getValue(), result.data());
    }

    private Generated r06() {
        return generate(renderer -> {
            R06Service service = new R06Service(renderer, mock(SearchService.class), Clock.systemUTC());
            paths(service, "r06TemplatePath", "/reports/R06.jrxml", "r06CsvTemplatePath", "/reports/R06_CSV.jrxml",
                    "r06Subreport1Path", "/reports/r06_subreport1.jrxml", "r06Subreport1CsvPath", "/reports/r06_subreport1_CSV.jrxml",
                    "r06Subreport2Path", "/reports/r06_subreport2.jrxml", "r06Subreport2CsvPath", "/reports/r06_subreport2_CSV.jrxml");
            R06ReportRequest request = new R06ReportRequest();
            request.setReportFormat(ReportFormat.XLS);
            request.setDateFrom("20200101");
            request.setDateTo("20200131");
            return service.generateReport(request);
        });
    }

    private Generated r07() {
        return generate(renderer -> {
            R07Service service = new R07Service(renderer, mock(SearchService.class), mock(CspSubmissionRepository.class), Clock.systemUTC());
            paths(service, "r07TemplatePath", "/reports/R07.jrxml", "r07CsvTemplatePath", "/reports/R07_CSV.jrxml");
            R07ReportRequest request = new R07ReportRequest();
            request.setReportFormat(ReportFormat.XLS);
            request.setYear(2020);
            request.setMonth(1);
            return service.generateReport(request);
        });
    }

    private Generated r08() {
        return generate(renderer -> {
            R08Service service = new R08Service(renderer, mock(SearchService.class), Clock.systemUTC());
            paths(service, "r08TemplatePath", "/reports/R08.jrxml", "r08CsvTemplatePath", "/reports/R08_CSV.jrxml");
            R08ReportRequest request = new R08ReportRequest();
            request.setReportFormat(ReportFormat.XLS);
            request.setDateFrom("20200101");
            return service.generateReport(request);
        });
    }

    private Generated r10() {
        return generate(renderer -> {
            R10Service service = new R10Service(renderer, mock(SearchService.class), Clock.systemUTC());
            paths(service, "r10TemplatePath", "/reports/R10.jrxml", "r10CsvTemplatePath", "/reports/R10_CSV.jrxml");
            R10ReportRequest request = new R10ReportRequest();
            request.setReportFormat(ReportFormat.XLS);
            request.setDateFrom("20200101");
            request.setDateTo("20200131");
            return service.generateReport(request);
        });
    }

    private Generated r11() {
        return generate(renderer -> {
            R11Service service = new R11Service(renderer, Clock.systemUTC());
            paths(service, "r11TemplatePath", "/reports/R11.jrxml", "r11CsvTemplatePath", "/reports/R11_CSV.jrxml",
                    "r11SubreportPath", "/reports/r11_subreport.jrxml", "r11SubreportCsvPath", "/reports/r11_subreport_CSV.jrxml",
                    "r11XtabSubreportPath", "/reports/r11_xtab_subreport.jrxml", "r11XtabSubreportCsvPath", "/reports/r11_xtab_subreport_CSV.jrxml");
            R11ReportRequest request = new R11ReportRequest();
            request.setReportFormat(ReportFormat.XLS);
            request.setDateFrom("20200101");
            request.setModelingCode("1");
            return service.generateReport(request);
        });
    }

    private Generated r12() {
        return generate(renderer -> {
            R12Service service = new R12Service(renderer, Clock.systemUTC());
            paths(service, "r12TemplatePath", "/reports/R12.jrxml", "r12CsvTemplatePath", "/reports/R12_CSV.jrxml");
            R12ReportRequest request = new R12ReportRequest();
            request.setReportFormat(ReportFormat.XLS);
            request.setYear(2020);
            return service.generateReport(request);
        });
    }

    private Generated r13(ReportFormat format, R13ShowOptions columns) {
        return generate(renderer -> {
            R13Service service = new R13Service(db, renderer, mock(LookupService.class), mock(SearchService.class), Clock.systemUTC());
            paths(service, "r13TemplatePath", "/reports/R13.jrxml", "r13CsvTemplatePath", "/reports/R13_CSV.jrxml");
            R13ReportRequest request = new R13ReportRequest();
            request.setReportFormat(format);
            request.setReportName(WIDEST_REPORT_NAME);
            request.setInvoiceDateFrom("20200101");
            request.setShowOptions(columns);
            return service.generateReport(request);
        });
    }

    private static void paths(Object service, String... fieldsAndPaths) {
        for (int i = 0; i < fieldsAndPaths.length; i += 2) {
            ReflectionTestUtils.setField(service, fieldsAndPaths[i], fieldsAndPaths[i + 1]);
        }
    }

    private static R13ShowOptions everyColumn() {
        R13ShowOptions options = new R13ShowOptions();
        for (var field : R13ShowOptions.class.getDeclaredFields()) {
            if (field.getType() == Boolean.class) ReflectionTestUtils.setField(options, field.getName(), true);
        }
        return options;
    }

    private static R13ShowOptions aFewColumns() {
        R13ShowOptions options = new R13ShowOptions();
        options.setShowInvoiceNumber(true);
        options.setShowSellerName(true);
        options.setShowVolume(true);
        options.setShowAmount(true);
        options.setShowComments(true);
        return options;
    }
}
