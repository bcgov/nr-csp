package ca.bc.gov.nrs.csp.backend.invoice.submission.structural.parser;

import javax.xml.stream.Location;
import javax.xml.stream.XMLStreamException;
import javax.xml.stream.XMLStreamReader;
import java.util.HashMap;
import java.util.Map;

/** Track original element positions as JAXB reads the trimmed values, without a second XML tree. */
public final class SubmissionReader extends WhitespaceTrimmingStreamReader implements AutoCloseable {
  private final Map<String, Integer> sourceLines = new HashMap<>();
  private boolean finished;
  private int invoice;
  private int item;
  private String field;
  private Location start;
  private String value;

  SubmissionReader(XMLStreamReader reader, Integer phoneLine) {
    super(reader);
    if (phoneLine != null) sourceLines.put("telephone", phoneLine);
    recordStart();
  }

  @Override
  public int next() throws XMLStreamException {
    int event = super.next();
    if (isEndElement() && "CSPSubmission".equals(getLocalName())) finished = true;
    if (!finished && isStartElement()) recordStart();
    if (isCharacters() && !isWhiteSpace()) value = getText();
    return event;
  }

  @Override
  public int nextTag() throws XMLStreamException {
    int event = super.nextTag();
    if (isEndElement() && "CSPSubmission".equals(getLocalName())) finished = true;
    if (!finished && isStartElement()) recordStart();
    return event;
  }

  private void recordStart() {
    field = getLocalName();
    start = getLocation();
    value = null;
    if ("CSPInvoice".equals(field)) {
      invoice++;
      item = 0;
    } else if ("CSPLineItem".equals(field)) {
      item++;
    }
    // The schema orders submission fields, then invoice fields, then each invoice's items.
    // Positions match the 1-based indices of the parsed rows, even for duplicate invoice numbers.
    String prefix = invoice == 0 ? "" : invoice + "/" + (item == 0 ? "" : item + "/");
    sourceLines.put(prefix + field, start.getLineNumber());
  }

  public Map<String, Integer> sourceLines() {
    return sourceLines;
  }

  String field() {
    return hasName() ? getLocalName() : field;
  }

  String flagValue() {
    if (!"monthComplete".equals(field) && !"sellerSubmission".equals(field)) return "";
    return value != null && value.matches("[a-zA-Z0-9_-]{1,32}") ? value : "";
  }

  String fieldPath() {
    // A missing child is detected at its parent's closing tag.
    return path(field.equals(field()) ? start : getLocation());
  }

  static String path(Location location) {
    if (location == null || location.getLineNumber() < 1) return null;
    return "line " + location.getLineNumber() + ", col " + location.getColumnNumber();
  }
}
