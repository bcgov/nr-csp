package ca.bc.gov.nrs.csp.backend.controller;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.context.support.ResourceBundleMessageSource;

import static org.assertj.core.api.Assertions.assertThat;

class SubmissionXmlMessageTest {
    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            monthComplete | cvc-pattern-valid: rejected                    | Month Complete must be Y or N. You entered “ZZ”.
            sellerSubmission | cvc-enumeration-valid: rejected             | Seller Submission must be Y or N
            grade | cvc-maxLength-valid: maxLength '1'                     | Enter a single character for Grade.
            invoiceNumber | cvc-maxLength-valid: maxLength '15'            | Shorten Invoice Number to 15
            totalAmount | cvc-fractionDigits-valid: fractionDigits '2'     | no more than 2 decimal places
            totalVolume | cvc-totalDigits-valid: totalDigits '18'          | no more than 18 digits
            price | not a number                                            | two decimal places
            invoiceDate | cvc-datatype-valid.1.2.1                         | YYYY-MM-DD
            buyerClientNumber | cvc-pattern-valid                          | 8-digit Buyer Client Number
            sellerClientLocnCode | cvc-pattern-valid                       | 2-digit Seller Client Location Code
            numberOfPieces | unexpected conversion error                   | whole number
            CSPInvoice | cvc-complex-type.2.4.b: One of '{"http://www.for.gov.bc.ca/schema/csp":CSPLineItem}' is expected. | expected Line Item
            extra | unexpected element                                     | spelling and order
            otherPartyName | cvc-complex-type.3.2.2                        | Check the attributes
            submitterNotes | cvc-something: implementation details         | Check the value and format of Submitter Notes
            """)
    void explainsActionInsteadOfTheParserDiagnostic(String field, String diagnostic, String hint) {
        var messages = new ResourceBundleMessageSource();
        messages.setBasename("messages");
        messages.setDefaultEncoding("UTF-8");
        String text = SubmissionXmlMessage.describe(new Object[]{diagnostic, field, "ZZ"}, messages);
        assertThat(text).contains(hint).doesNotContain("cvc-", "implementation details");
    }
}
