package ca.bc.gov.nrs.csp.backend.repository;

import ca.bc.gov.nrs.csp.backend.util.constants.ConstantsCode;

import java.util.Objects;

// Which party submitted an invoice, decided once for the invoice page and Submission Detail.
final class InvoiceSubmitterSide {

    private InvoiceSubmitterSide() {}

    // Legacy SubmissionTransferRules: the only registered party, else whichever one is the submission's client. When the
    // client is neither (another invoice moved the submission), a purchase stays the buyer's, as the type rule requires.
    static boolean submittedBySeller(String submissionClientNumber, String submissionClientLocnCode,
                                     String sellerClientNumber, String sellerClientLocnCode,
                                     String buyerClientNumber, String buyerClientLocnCode, String invoiceType) {
        if (buyerClientNumber == null) return true;
        if (sellerClientNumber == null) return false;
        if (sameClient(submissionClientNumber, submissionClientLocnCode, buyerClientNumber, buyerClientLocnCode)) {
            return false;
        }
        if (sameClient(submissionClientNumber, submissionClientLocnCode, sellerClientNumber, sellerClientLocnCode)) {
            return true;
        }
        return !ConstantsCode.INVTYPE_PURCHASE.equals(invoiceType);
    }

    private static boolean sameClient(String number, String locnCode, String otherNumber, String otherLocnCode) {
        return Objects.equals(number, otherNumber) && Objects.equals(locnCode, otherLocnCode);
    }
}
