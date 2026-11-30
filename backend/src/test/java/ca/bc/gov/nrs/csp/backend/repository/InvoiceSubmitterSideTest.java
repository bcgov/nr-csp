package ca.bc.gov.nrs.csp.backend.repository;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

class InvoiceSubmitterSideTest {

    // Legacy SubmissionTransferRules, plus the type rule when another invoice moved the submission to a third client.
    @ParameterizedTest(name = "submission {0}, seller {1}, buyer {2}, {3} -> seller {4}")
    @CsvSource({
            "00009999,         , 00002222, SAL, false",
            "00009999, 00001111,         , PUR, true",
            "00002222, 00001111, 00002222, SAL, false",
            "00001111, 00001111, 00002222, PUR, true",
            "00009999, 00001111, 00002222, SAL, true",
            "00009999, 00001111, 00002222, PUR, false",
            "00009999, 00001111, 00002222, ADJ, true",
    })
    void submittedBySeller_followsLegacyAndKeepsAMovedPurchaseWithItsBuyer(
            String submissionClient, String seller, String buyer, String invoiceType, boolean expected) {
        assertThat(InvoiceSubmitterSide.submittedBySeller(submissionClient, "00", seller, seller == null ? null : "00",
                buyer, buyer == null ? null : "00", invoiceType)).isEqualTo(expected);
    }
}
