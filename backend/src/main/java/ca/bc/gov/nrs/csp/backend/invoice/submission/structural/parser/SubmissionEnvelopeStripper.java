package ca.bc.gov.nrs.csp.backend.invoice.submission.structural.parser;

import ca.bc.gov.nrs.csp.backend.invoice.submission.structural.SubmissionValidationProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.w3c.dom.Document;
import org.w3c.dom.NodeList;
import org.xml.sax.SAXException;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import javax.xml.stream.XMLInputFactory;
import javax.xml.stream.XMLStreamException;
import javax.xml.stream.XMLStreamReader;
import javax.xml.stream.XMLStreamConstants;
import java.io.ByteArrayInputStream;
import java.io.IOException;

/** Locate the first CSP body without rewriting it. JAXB keeps the original XML coordinates. */
@Component
@RequiredArgsConstructor
@Slf4j
public class SubmissionEnvelopeStripper {

  private final SubmissionValidationProperties props;

  /** The caller owns the returned reader, positioned on the submission start tag. */
  public SubmissionReader openBody(byte[] raw) throws SubmissionEnvelopeException {
    XMLStreamReader reader = null;
    boolean wrapped = false;
    try {
      XMLInputFactory factory = newSecureXmlInputFactory();
      factory.setProperty(XMLInputFactory.IS_COALESCING, true);
      reader = factory.createXMLStreamReader(new ByteArrayInputStream(raw));
      reader.nextTag();
      if (isBody(reader)) return new SubmissionReader(reader, null);
      if (!isEnvelopeElement(reader, props.getEnvelopeRoot())) {
        throw new SubmissionEnvelopeException("ENVELOPE_UNRECOGNIZED", reader.getLocation());
      }

      wrapped = true;
      // Match a direct child of the first submissionContent, as in the legacy ESF reader.
      int depth = 1;
      int contentDepth = -1;
      Integer phoneLine = null;
      while (reader.hasNext()) {
        int event = reader.next();
        if (event == XMLStreamConstants.START_ELEMENT) {
          depth++;
          if (phoneLine == null && isEnvelopeElement(reader, props.getEnvelopeTelephoneElement())) {
            phoneLine = reader.getLocation().getLineNumber();
          }
          if (contentDepth < 0 && isEnvelopeElement(reader, props.getEnvelopeContentElement())) {
            contentDepth = depth;
          } else if (depth == contentDepth + 1 && isBody(reader)) {
            return new SubmissionReader(reader, phoneLine);
          }
        } else if (event == XMLStreamConstants.END_ELEMENT) {
          if (depth == contentDepth) {
            throw new SubmissionEnvelopeException("ENVELOPE_NO_BODY", reader.getLocation());
          }
          if (--depth == 0) break;
        }
      }
      throw new SubmissionEnvelopeException("ENVELOPE_MISSING_CONTENT", reader.getLocation());
    } catch (XMLStreamException ex) {
      closeReader(reader);
      throw new SubmissionEnvelopeException(
          wrapped ? "ENVELOPE_EXTRACTION_FAILED" : "ENVELOPE_PARSE_ERROR", ex.getLocation());
    } catch (SubmissionEnvelopeException ex) {
      closeReader(reader);
      throw ex;
    }
  }

  private boolean isBody(XMLStreamReader reader) {
    return props.getBodyRoot().equals(reader.getLocalName())
        && props.getBodyNamespace().equals(reader.getNamespaceURI());
  }

  private boolean isEnvelopeElement(XMLStreamReader reader, String name) {
    return name.equals(reader.getLocalName()) && props.getEnvelopeNamespace().equals(reader.getNamespaceURI());
  }

  private static void closeReader(XMLStreamReader reader) {
    if (reader == null) return;
    try {
      reader.close();
    } catch (XMLStreamException ex) {
      log.debug("Could not close the submission reader", ex);
    }
  }

  /** Optional submitter contact metadata carried by the ESF envelope. */
  public record SubmissionMetadata(String email, String telephone) {
    public static final SubmissionMetadata EMPTY = new SubmissionMetadata(null, null);
  }

  /**
   * Extracts the optional submitter contact metadata (email, telephone) from the
   * ESF envelope. The bare CSP body carries no such fields, and any parse trouble
   * is non-fatal here (the caller already has a valid parsed body), so this
   * returns {@link SubmissionMetadata#EMPTY} rather than throwing.
   */
  public SubmissionMetadata extractMetadata(byte[] raw) {
    try {
      DocumentBuilder db = newSecureDocumentBuilderFactory().newDocumentBuilder();
      Document doc = db.parse(new ByteArrayInputStream(raw));
      String email = firstElementText(doc, props.getEnvelopeNamespace(), props.getEnvelopeEmailElement());
      String telephone = firstElementText(doc, props.getEnvelopeNamespace(), props.getEnvelopeTelephoneElement());
      return new SubmissionMetadata(stripMailto(email), telephone);
    } catch (ParserConfigurationException | SAXException | IOException e) {
      log.debug("Could not extract submission metadata: {}", e.getMessage());
      return SubmissionMetadata.EMPTY;
    }
  }

  private static String firstElementText(Document doc, String namespace, String localName) {
    NodeList nodes = doc.getElementsByTagNameNS(namespace, localName);
    if (nodes.getLength() == 0) return null;
    String text = nodes.item(0).getTextContent();
    return StringUtils.hasText(text) ? text.trim() : null;
  }

  /** Strips a leading "mailto:" so the email is a plain address. */
  private static String stripMailto(String email) {
    return email == null ? null : email.replaceFirst("(?i)^mailto:", "");
  }

  // ── XXE-hardened factory helpers ─────────────────────────────────────
  // Submissions are arbitrary user-uploaded XML, so every parser we
  // instantiate against them must explicitly disable DTDs, external
  // entities, XInclude, and external DTD/stylesheet resolution.

  private static XMLInputFactory newSecureXmlInputFactory() {
    XMLInputFactory factory = XMLInputFactory.newDefaultFactory();
    factory.setProperty(XMLInputFactory.SUPPORT_DTD, false);
    factory.setProperty(XMLInputFactory.IS_SUPPORTING_EXTERNAL_ENTITIES, false);
    return factory;
  }

  private static DocumentBuilderFactory newSecureDocumentBuilderFactory()
      throws ParserConfigurationException {
    DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
    factory.setNamespaceAware(true);
    factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
    factory.setFeature("http://xml.org/sax/features/external-general-entities", false);
    factory.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
    factory.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false);
    factory.setXIncludeAware(false);
    factory.setExpandEntityReferences(false);
    return factory;
  }
}
