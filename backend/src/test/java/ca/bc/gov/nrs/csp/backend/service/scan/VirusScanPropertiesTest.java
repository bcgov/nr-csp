package ca.bc.gov.nrs.csp.backend.service.scan;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.ConfigDataApplicationContextInitializer;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import java.time.Duration;

import static org.assertj.core.api.Assertions.assertThat;

class VirusScanPropertiesTest {

    @EnableConfigurationProperties(VirusScanProperties.class)
    static class ScanConfiguration {}

    private final ApplicationContextRunner context = new ApplicationContextRunner()
            .withInitializer(new ConfigDataApplicationContextInitializer())
            .withUserConfiguration(ScanConfiguration.class);

    @Test
    void localDevelopmentCanRunWithoutClamAv() {
        context.run(application -> assertThat(application.getBean(VirusScanProperties.class).enabled()).isFalse());
    }

    @Test
    void bindsSharedServiceSettings() {
        context.withPropertyValues("CSP_VIRUS_SCAN_REQUIRED=true", "CSP_VIRUS_SCAN_HOST=clamav.shared-test.svc")
                .run(application -> {
                    var properties = application.getBean(VirusScanProperties.class);
                    assertThat(properties.enabled()).isTrue();
                    assertThat(properties.host()).isEqualTo("clamav.shared-test.svc");
                    assertThat(properties.port()).isEqualTo(3310);
                    assertThat(properties.timeout()).isEqualTo(Duration.ofSeconds(10));
                });
    }

    @ParameterizedTest
    @ValueSource(strings = {"CSP_VIRUS_SCAN_REQUIRED=true", "CSP_VIRUS_SCAN_PORT=0", "CSP_VIRUS_SCAN_PORT=65536",
            "CSP_VIRUS_SCAN_TIMEOUT=0ms", "CSP_VIRUS_SCAN_TIMEOUT=3m"})
    void rejectsMissingRequiredHostAndInvalidSettings(String setting) {
        context.withPropertyValues(setting).run(application -> assertThat(application).hasFailed());
    }
}
