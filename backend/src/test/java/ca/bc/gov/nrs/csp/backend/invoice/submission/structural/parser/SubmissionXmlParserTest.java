package ca.bc.gov.nrs.csp.backend.invoice.submission.structural.parser;

import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPInvoiceType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPLineItemType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.generated.CSPSubmissionType;
import ca.bc.gov.nrs.csp.backend.invoice.submission.shared.SubmissionValidationError;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.SubmissionValidationProperties;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.schema.SchemaValidator;
import jakarta.xml.bind.JAXBContext;
import jakarta.xml.bind.JAXBElement;
import jakarta.xml.bind.JAXBException;
import jakarta.xml.bind.Unmarshaller;
import jakarta.xml.bind.ValidationEvent;
import jakarta.xml.bind.ValidationEventHandler;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import javax.xml.namespace.QName;
import javax.xml.stream.XMLStreamReader;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.BDDMockito.willAnswer;
import static org.mockito.Mockito.mock;

/**
 * Exercises the JAXB parser directly: a schema-bound parse of a valid body, the
 * error-collecting path on a schema-invalid body, and the {@code ParseOutcome.ok()}
 * truth table.
 */
class SubmissionXmlParserTest {

  private static SubmissionXmlParser parser;

  @BeforeAll
  static void wire() throws Exception {
    SubmissionValidationProperties props = new SubmissionValidationProperties();
    SchemaValidator sv = new SchemaValidator(props);
    invoke(sv, "compileSchema");
    parser = new SubmissionXmlParser(props, sv);
    invoke(parser, "initContext");
  }

  @Test
  void parses_valid_bare_body() throws Exception {
    SubmissionXmlParser.ParseOutcome out = parser.parse(read("valid-bare.xml"));
    assertThat(out.errors()).isEmpty();
    assertThat(out.submission()).isNotNull();
    assertThat(out.ok()).isTrue();
  }

  @Test
  void trims_padded_values_so_they_are_measured_without_their_padding() throws Exception {
    // Every value here is valid once trimmed, and several (grade, species,
    // secondary sort code, the line-wrapped invoice number) would breach their
    // maxLength facet if the padding counted. The facets are checked during the
    // parse, so this has to hold at this level.
    SubmissionXmlParser.ParseOutcome out = parser.parse(read("whitespace-padded.xml"));

    assertThat(out.errors()).isEmpty();
    assertThat(out.ok()).isTrue();

    CSPSubmissionType submission = (CSPSubmissionType) out.submission();
    CSPInvoiceType invoice = submission.getCSPInvoice().get(0);
    assertThat(invoice.getInvoiceNumber()).isEqualTo("INV-TEST-001");
    assertThat(invoice.getInvoiceType()).isEqualTo("SAL");
    assertThat(invoice.getCSPInvoiceDetails().getMaturity()).isEqualTo("O");
    assertThat(invoice.getCSPInvoiceDetails().getLocationFOB()).isEqualTo("TEST-FOB");

    CSPLineItemType line = invoice.getCSPLineItem().get(0);
    assertThat(line.getGrade()).isEqualTo("B");
    assertThat(line.getSpecies()).isEqualTo("XX");
    assertThat(line.getSecondarySortCode()).isEqualTo("S1");
  }

  @Test
  void keeps_whitespace_inside_a_value() throws Exception {
    // Only the ends are trimmed, so multi-line free text is not reflowed.
    SubmissionXmlParser.ParseOutcome out = parser.parse(read("whitespace-padded.xml"));

    CSPSubmissionType submission = (CSPSubmissionType) out.submission();
    assertThat(submission.getCSPInvoice().get(0).getCSPInvoiceDetails().getSubmitterNotes())
        .isEqualTo("first line\n        second line");
  }

  @Test
  void collects_errors_on_schema_invalid_body() throws Exception {
    SubmissionXmlParser.ParseOutcome out = parser.parse(read("schema-invalid.xml"));
    assertThat(out.errors()).isNotEmpty();
    assertThat(out.ok()).isFalse();
  }

  @Test
  void reports_each_structural_error_at_one_place_but_a_bad_value_once() throws Exception {
    // An empty invoice with a stray attribute has two separate problems on the same line.
    List<SubmissionValidationError> emptyInvoice =
        parser.parse(inline(SUBMISSION.formatted("<csp:CSPInvoice foo=\"1\"/>"))).errors();
    assertThat(emptyInvoice).extracting(error -> ((String) error.args()[0]).split(":")[0])
        .containsExactly("cvc-complex-type.3.2.2", "cvc-complex-type.2.4.b");
    assertThat(emptyInvoice).extracting(SubmissionValidationError::path).containsOnly("line 8, col 28");

    // The validator raises a binding, a datatype and a type error for one bad value.
    assertThat(parser.parse(inline(SUBMISSION.formatted(INVOICE.formatted("abc", "")))).errors())
        .extracting(error -> error.args()[1]).containsExactly("numberOfPieces");

    // The schema and JAXB both report an element that does not belong.
    assertThat(parser.parse(inline(SUBMISSION.formatted(INVOICE.formatted("5", "<csp:bogus>1</csp:bogus>")))).errors())
        .extracting(error -> error.args()[1]).containsExactly("bogus");
  }

  @Test
  void parseOutcome_ok_truth_table() {
    assertThat(new SubmissionXmlParser.ParseOutcome(null, List.of()).ok()).isFalse();
    assertThat(new SubmissionXmlParser.ParseOutcome(new Object(), List.of()).ok()).isTrue();
    assertThat(new SubmissionXmlParser.ParseOutcome(
        new Object(), List.of(SubmissionValidationError.of("X", new Object[0]))).ok()).isFalse();
  }

  @Test
  void initContext_with_bad_package_throws_illegal_state() throws Exception {
    SubmissionValidationProperties props = new SubmissionValidationProperties();
    props.setJaxbContextPath("ca.bc.gov.nrs.csp.backend.no.such.pkg");
    SubmissionXmlParser broken = new SubmissionXmlParser(props, new SchemaValidator(props));
    Method m = SubmissionXmlParser.class.getDeclaredMethod("initContext");
    m.setAccessible(true);

    InvocationTargetException ex =
        assertThrows(InvocationTargetException.class, () -> m.invoke(broken));

    assertThat(ex.getCause())
        .isInstanceOf(IllegalStateException.class)
        .hasMessageContaining("Failed to initialize JAXB context")
        .hasCauseInstanceOf(JAXBException.class);
  }

  // A missing JAXB locator can still be placed in the original XML using the reader.
  @Test
  void parse_event_without_locator_uses_reader_position() throws Exception {
    Unmarshaller unmarshaller = mock(Unmarshaller.class);
    JAXBContext ctx = mock(JAXBContext.class);
    given(ctx.createUnmarshaller()).willReturn(unmarshaller);

    AtomicReference<ValidationEventHandler> handler = new AtomicReference<>();
    willAnswer(inv -> {
      handler.set(inv.getArgument(0));
      return null;
    }).given(unmarshaller).setEventHandler(any());

    ValidationEvent event = mock(ValidationEvent.class);
    given(event.getLocator()).willReturn(null);
    given(event.getMessage()).willReturn("no locator available");
    given(unmarshaller.unmarshal(any(XMLStreamReader.class))).willAnswer(inv -> {
      handler.get().handleEvent(event);
      return new Object(); // not a JAXBElement → unwrap() passes it through
    });

    SubmissionXmlParser.ParseOutcome out = parserWith(ctx).parse(read("valid-bare.xml"));

    assertThat(out.errors()).hasSize(1);
    assertThat(out.errors().get(0).path()).startsWith("line ");
    assertThat(out.errors().get(0).code()).isEqualTo("JAXB");
    assertThat(out.errors().get(0).args()).containsExactly("no locator available", "CSPSubmission", "");
    assertThat(out.submission()).isNotNull();
  }

  @Test
  void parse_unwraps_jaxbElement_root_to_its_value() throws Exception {
    Unmarshaller unmarshaller = mock(Unmarshaller.class);
    JAXBContext ctx = mock(JAXBContext.class);
    given(ctx.createUnmarshaller()).willReturn(unmarshaller);
    given(unmarshaller.unmarshal(any(XMLStreamReader.class)))
        .willReturn(new JAXBElement<>(new QName("x"), String.class, "body"));

    SubmissionXmlParser.ParseOutcome out = parserWith(ctx).parse(read("valid-bare.xml"));

    assertThat(out.errors()).isEmpty();
    assertThat(out.submission()).isEqualTo("body");
    assertThat(out.ok()).isTrue();
  }

  private static final String SUBMISSION = """
      <csp:CSPSubmission xmlns:csp="http://www.for.gov.bc.ca/schema/csp">
        <csp:monthComplete>N</csp:monthComplete>
        <csp:CSPSubmitter>
          <csp:sellerSubmission>Y</csp:sellerSubmission>
          <csp:submissionClientNumber>00000001</csp:submissionClientNumber>
          <csp:submissionClientLocnCode>00</csp:submissionClientLocnCode>
        </csp:CSPSubmitter>
        %s
      </csp:CSPSubmission>
      """;

  private static final String INVOICE = """
      <csp:CSPInvoice>
          <csp:invoiceDate>2024-01-15</csp:invoiceDate>
          <csp:invoiceNumber>INV-1</csp:invoiceNumber>
          <csp:invoiceType>SAL</csp:invoiceType>
          <csp:CSPInvoiceDetails>
            <csp:maturity>O</csp:maturity>
            <csp:locationFOB>FOB</csp:locationFOB>
            <csp:totalAmount>100.00</csp:totalAmount>
            <csp:totalVolume>10.000</csp:totalVolume>
          </csp:CSPInvoiceDetails>
          <csp:CSPLineItem>
            <csp:secondarySortCode>S1</csp:secondarySortCode>
            <csp:numberOfPieces>%s</csp:numberOfPieces>
            <csp:species>XX</csp:species>
            <csp:grade>X</csp:grade>
            <csp:volume>10.000</csp:volume>
            <csp:price>25.00</csp:price>%s
          </csp:CSPLineItem>
        </csp:CSPInvoice>""";

  private static SubmissionReader inline(String xml) throws Exception {
    return new SubmissionEnvelopeStripper(new SubmissionValidationProperties())
        .openBody(xml.getBytes(java.nio.charset.StandardCharsets.UTF_8));
  }

  private static SubmissionReader read(String fixture) throws Exception {
    return new SubmissionEnvelopeStripper(new SubmissionValidationProperties()).openBody(
        new ClassPathResource("fixtures/submissions/" + fixture).getInputStream().readAllBytes());
  }

  private static void invoke(Object bean, String method) throws Exception {
    Method m = bean.getClass().getDeclaredMethod(method);
    m.setAccessible(true);
    m.invoke(bean);
  }

  /** Builds a parser whose JAXB context is replaced by the given stub. */
  private static SubmissionXmlParser parserWith(JAXBContext ctx) throws Exception {
    SubmissionValidationProperties props = new SubmissionValidationProperties();
    SubmissionXmlParser p = new SubmissionXmlParser(props, new SchemaValidator(props));
    Field f = SubmissionXmlParser.class.getDeclaredField("jaxbContext");
    f.setAccessible(true);
    f.set(p, ctx);
    return p;
  }
}
