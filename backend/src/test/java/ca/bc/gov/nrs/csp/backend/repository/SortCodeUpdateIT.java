package ca.bc.gov.nrs.csp.backend.repository;

import ca.bc.gov.nrs.csp.backend.service.model.SortCode;
import ca.bc.gov.nrs.csp.backend.testsupport.OracleTestContainer;
import ca.bc.gov.nrs.csp.backend.testsupport.RequiresOracle;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.time.LocalDate;
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

/** Runs the sort code's stale-save check against a real Oracle DATE column. */
class SortCodeUpdateIT {

    private static final LocalDateTime OPENED_AT = LocalDateTime.of(2026, 12, 30, 14, 35, 10);

    private static SortCodeRepository repo;

    @BeforeAll
    static void startOracle() {
        RequiresOracle.assumeDockerAvailable();
        OracleTestContainer.start();
        OracleTestContainer.bootstrap();
        repo = new SortCodeRepository(JdbcClient.create(OracleTestContainer.dataSource()));
    }

    @Test
    void update_isRefusedOnceAnotherSaveMovedTheTimestamp() {
        repo.delete("Z");
        repo.insert(sortCode("First", OPENED_AT));
        assertThat(repo.findByCode("Z")).contains(sortCode("First", OPENED_AT));

        assertThat(repo.update("Z", sortCode("Theirs", OPENED_AT.plusSeconds(1)), OPENED_AT)).isTrue();
        assertThat(repo.update("Z", sortCode("Mine", OPENED_AT.plusSeconds(2)), OPENED_AT)).isFalse();

        assertThat(repo.findByCode("Z")).contains(sortCode("Theirs", OPENED_AT.plusSeconds(1)));
        repo.delete("Z");
    }

    private static SortCode sortCode(String description, LocalDateTime updateTimestamp) {
        return new SortCode("Z", description, LocalDate.of(2000, 1, 1), LocalDate.of(9999, 12, 31), updateTimestamp);
    }
}
