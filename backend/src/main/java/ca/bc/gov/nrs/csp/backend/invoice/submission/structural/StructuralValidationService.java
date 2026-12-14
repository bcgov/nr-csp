package ca.bc.gov.nrs.csp.backend.invoice.submission.structural;

import ca.bc.gov.nrs.csp.backend.invoice.submission.shared.SubmissionValidationError;
import ca.bc.gov.nrs.csp.backend.invoice.submission.shared.SubmissionValidationResult;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.parser.SubmissionEnvelopeException;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.parser.SubmissionEnvelopeStripper;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.parser.SubmissionXmlParser;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;

/**
 * Structural validation: format detection → ESF envelope stripping →
 * schema-bound JAXB parse. This is the reusable core extracted from
 * nr-fspts — no business rules, no DB access, no application-specific
 * logic. Business-rule validation runs separately, after this passes;
 * the {@code SubmissionValidationService} orchestrator wires the two.
 *
 * <p>Returns an empty error list on success and a populated, blocking
 * list on failure.
 */
@Service
@RequiredArgsConstructor
public class StructuralValidationService {

  private final SubmissionEnvelopeStripper envelopeStripper;
  private final SubmissionXmlParser parser;

  public SubmissionValidationResult validate(byte[] xml) {
    return validateAndParse(xml).result();
  }

  /**
   * Variant that also returns the parsed JAXB tree so callers (e.g. the
   * business-rule phase) don't have to re-parse on success. On failure,
   * {@code submission} may be null.
   */
  public ValidationOutcome validateAndParse(byte[] bytes) {
    if (detectFormat(bytes) != Format.XML) {
      return failed(SubmissionValidationError.of("FORMAT_UNRECOGNIZED", new Object[0]));
    }
    try {
      var reader = envelopeStripper.openBody(bytes);
      var parsed = parser.parse(reader);
      var result = parsed.errors().isEmpty()
          ? SubmissionValidationResult.ok()
          : SubmissionValidationResult.failed(parsed.errors());
      return new ValidationOutcome(result, parsed.submission(), reader.sourceLines());
    } catch (SubmissionEnvelopeException ex) {
      return failed(SubmissionValidationError.of(ex.getPath(), ex.getCode(), new Object[0]));
    }
  }

  private static ValidationOutcome failed(SubmissionValidationError error) {
    return new ValidationOutcome(SubmissionValidationResult.failed(List.of(error)), null);
  }

  /**
   * Let the XML reader decode UTF-16 from its byte order mark. Keep the original
   * bytes intact for envelope detection, metadata and schema validation.
   */
  static Format detectFormat(byte[] bytes) {
    if (bytes == null) return Format.UNKNOWN;
    if (bytes.length >= 2 && ((bytes[0] == (byte) 0xFE && bytes[1] == (byte) 0xFF)
        || (bytes[0] == (byte) 0xFF && bytes[1] == (byte) 0xFE))) {
      return Format.XML;
    }
    int i = 0;
    // Skip UTF-8 BOM.
    if (bytes.length >= 3
        && (bytes[0] & 0xFF) == 0xEF
        && (bytes[1] & 0xFF) == 0xBB
        && (bytes[2] & 0xFF) == 0xBF) {
      i = 3;
    }
    while (i < bytes.length) {
      byte b = bytes[i];
      if (b == ' ' || b == '\t' || b == '\n' || b == '\r') {
        i++;
        continue;
      }
      if (b == '<') return Format.XML;
      return Format.UNKNOWN;
    }
    return Format.UNKNOWN;
  }

  /** Submission upload format. */
  enum Format { XML, UNKNOWN }

  public record ValidationOutcome(SubmissionValidationResult result, Object submission, Map<String, Integer> sourceLines) {
    public ValidationOutcome(SubmissionValidationResult result, Object submission) {
      this(result, submission, Map.of());
    }
  }
}
