package ca.bc.gov.nrs.csp.backend.controller.dto.report;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

public enum ReportFormat {
    PDF("PDF", "pdf", "application/pdf"),
    CSV("CSV", "csv", "text/csv"),
    // Labelled XLS as in legacy, delivered as an .xlsx workbook as in LEXIS.
    XLS("XLS", "xlsx", ReportFormat.XLSX_MEDIA_TYPE);

    public static final String XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    private final String value;
    private final String extension;
    private final String mediaType;

    ReportFormat(String value, String extension, String mediaType) {
        this.value = value;
        this.extension = extension;
        this.mediaType = mediaType;
    }

    @JsonValue
    public String getValue() {
        return value;
    }

    public String getExtension() {
        return extension;
    }

    public String getMediaType() {
        return mediaType;
    }

    @JsonCreator
    public static ReportFormat fromValue(String value) {
        for (ReportFormat f : ReportFormat.values()) {
            if (f.value.equalsIgnoreCase(value)) {
                return f;
            }
        }
        throw new IllegalArgumentException("Unknown report format: " + value);
    }
}
