package ca.bc.gov.nrs.csp.backend.invoice.submission.structural;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.support.ResourceBundleMessageSource;

import java.util.Locale;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Guards the structural templates in the REAL {@code messages.properties}
 * (refactor doc §3.5 Step B) — every structural code must resolve, the user-facing guidance must be readable. Uses the same basename + UTF-8 encoding
 * as Spring Boot's autoconfigured MessageSource.
 */
class StructuralMessageTemplatesTest {

  private final ResourceBundleMessageSource messageSource = realBundle();

  private static ResourceBundleMessageSource realBundle() {
    ResourceBundleMessageSource source = new ResourceBundleMessageSource();
    source.setBasename("messages");
    source.setDefaultEncoding("UTF-8"); // mirrors spring.messages.encoding default
    return source;
  }

  @ParameterizedTest(name = "{0} resolves from the bundle")
  @ValueSource(strings = {
      "FORMAT_UNRECOGNIZED", "XSD", "JAXB", "XML_PARSE", "XML_READ",
      "ENVELOPE_PARSE_ERROR", "ENVELOPE_UNRECOGNIZED", "ENVELOPE_MISSING_CONTENT",
      "ENVELOPE_NO_BODY", "ENVELOPE_EXTRACTION_FAILED"
  })
  void every_structural_code_has_a_bundle_entry(String code) {
    String resolved = messageSource.getMessage(code, new Object[] {"d1", "d2"}, code, Locale.getDefault());
    assertThat(resolved).isNotEqualTo(code);
  }

  @Test
  void envelopeMessagesExplainTheRequiredStructure() {
    assertThat(messageSource.getMessage("ENVELOPE_MISSING_CONTENT", new Object[0], Locale.getDefault()))
        .contains("submissionContent", "ESFSubmission");
    assertThat(messageSource.getMessage("ENVELOPE_NO_BODY", new Object[0], Locale.getDefault()))
        .contains("CSPSubmission", "submissionContent");
    assertThat(messageSource.getMessage("upload.xml.flagValue", new Object[]{"Month Complete", "ZZ"}, Locale.getDefault()))
        .isEqualTo("Month Complete must be Y or N. You entered “ZZ”.");
  }
}
