package ca.bc.gov.nrs.csp.backend.invoice.submission.structural.parser;

import javax.xml.stream.Location;

/** The wrapper could not be read or does not contain a CSP submission. */
public class SubmissionEnvelopeException extends Exception {
  private final String code;
  private final String path;

  SubmissionEnvelopeException(String code, Location location) {
    super(code);
    this.code = code;
    this.path = SubmissionReader.path(location);
  }

  public String getCode() {
    return code;
  }

  public String getPath() {
    return path;
  }
}
