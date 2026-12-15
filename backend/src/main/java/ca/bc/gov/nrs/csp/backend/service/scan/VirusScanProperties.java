package ca.bc.gov.nrs.csp.backend.service.scan;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.util.StringUtils;

import java.time.Duration;

@ConfigurationProperties(prefix = "csp.virus-scan")
public record VirusScanProperties(boolean required, String host, int port, Duration timeout) {

    public VirusScanProperties {
        if (required && !StringUtils.hasText(host)) {
            throw new IllegalArgumentException("CSP_VIRUS_SCAN_HOST is required for deployed uploads.");
        }
        if (port < 1 || port > 65535) {
            throw new IllegalArgumentException("Virus scan port must be between 1 and 65535.");
        }
        if (timeout == null || timeout.compareTo(Duration.ofMillis(1)) < 0
                || timeout.compareTo(Duration.ofMinutes(2)) > 0) {
            throw new IllegalArgumentException("Virus scan timeout must be between 1 ms and 2 minutes.");
        }
    }

    public boolean enabled() {
        return StringUtils.hasText(host);
    }
}
