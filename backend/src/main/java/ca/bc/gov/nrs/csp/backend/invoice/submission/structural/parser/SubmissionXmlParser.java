package ca.bc.gov.nrs.csp.backend.invoice.submission.structural.parser;

import ca.bc.gov.nrs.csp.backend.invoice.submission.shared.SubmissionValidationError;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.SubmissionValidationProperties;
import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.schema.SchemaValidator;
import jakarta.annotation.PostConstruct;
import jakarta.xml.bind.JAXBContext;
import jakarta.xml.bind.JAXBElement;
import jakarta.xml.bind.JAXBException;
import jakarta.xml.bind.Unmarshaller;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import javax.xml.stream.XMLStreamException;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.regex.Pattern;

/**
 * Wraps the application's JAXB unmarshaller. Returns either the parsed
 * submission tree or a list of validation errors collected by the
 * schema-aware event handler. The JAXB context package comes from
 * {@link SubmissionValidationProperties}, so the parser carries no
 * compile-time dependency on the generated types.
 *
 * <p>Element text is trimmed as it is read (see
 * {@link WhitespaceTrimmingStreamReader}), so a value is measured against the
 * schema's facets without the padding or indentation the file was laid out with.
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class SubmissionXmlParser {

  private static final Pattern MISSING_END_TAG = Pattern.compile(
      "matching end-tag \"</([A-Za-z_][\\w:.-]{0,80})>\"");

  private final SubmissionValidationProperties props;
  private final SchemaValidator schemaValidator;

  private JAXBContext jaxbContext;

  @PostConstruct
  void initContext() {
    try {
      this.jaxbContext = JAXBContext.newInstance(props.getJaxbContextPath());
      log.info("JAXB context initialized for {}", props.getJaxbContextPath());
    } catch (JAXBException e) {
      throw new IllegalStateException(
          "Failed to initialize JAXB context for " + props.getJaxbContextPath(), e);
    }
  }

  public ParseOutcome parse(SubmissionReader reader) {
    List<SubmissionValidationError> errors = new ArrayList<>();
    try (reader) {
      Unmarshaller unmarshaller = jaxbContext.createUnmarshaller();
      unmarshaller.setSchema(schemaValidator.getSchema());
      unmarshaller.setEventHandler(event -> {
        // One bad value raises a facet error, a type error and often a binding error at one place.
        // A second structural error there, such as a missing child after a stray attribute, is separate.
        String path = reader.fieldPath();
        String message = Objects.toString(event.getMessage(), "");
        boolean repeat = !errors.isEmpty() && Objects.equals(errors.getLast().path(), path)
            && !message.startsWith("cvc-complex-type.");
        if (!repeat) {
          errors.add(SubmissionValidationError.of(path, "JAXB",
              new Object[] {message, reader.field(), reader.flagValue()}));
        }
        return true;
      });
      Object root = unmarshaller.unmarshal(reader);
      // JAXB stops at the end of the body. An invalid envelope tail must still fail.
      while (reader.hasNext()) reader.next();
      return new ParseOutcome(unwrap(root), errors);
    } catch (Exception ex) {
      Throwable cause = ex instanceof JAXBException jaxb ? jaxb.getLinkedException() : ex;
      var location = cause instanceof XMLStreamException xml ? xml.getLocation() : reader.getLocation();
      String detail = cause == null ? "" : Objects.toString(cause.getMessage(), "");
      var missingTag = MISSING_END_TAG.matcher(detail);
      Object[] args = missingTag.find() ? new Object[] {missingTag.group(1)} : new Object[0];
      errors.add(SubmissionValidationError.of(SubmissionReader.path(location), "XML_PARSE", args));
      return new ParseOutcome(null, errors);
    }
  }

  /** Unwraps a JAXBElement to its value so callers see the body type directly. */
  private Object unwrap(Object root) {
    return root instanceof JAXBElement<?> el ? el.getValue() : root;
  }

  /**
   * Result of an unmarshal attempt. {@code submission} is the parsed body
   * object (the JAXB body type, e.g. {@code CSPSubmissionType}) or null on
   * failure; {@code errors} collects schema/JAXB problems.
   */
  public record ParseOutcome(Object submission, List<SubmissionValidationError> errors) {
    public boolean ok() {
      return submission != null && errors.isEmpty();
    }
  }
}
