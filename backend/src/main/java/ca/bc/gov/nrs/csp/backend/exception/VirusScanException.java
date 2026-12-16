package ca.bc.gov.nrs.csp.backend.exception;

/** Only fixed, user-facing messages leave the scanner. */
public final class VirusScanException extends RuntimeException {

    private final boolean infected;

    private VirusScanException(boolean infected, String message) {
        super(message);
        this.infected = infected;
    }

    public static VirusScanException infected() {
        return new VirusScanException(true, "File did not pass the security scan. "
                + "Check it with your own antivirus software, or upload a different copy.");
    }

    public static VirusScanException unavailable() {
        return new VirusScanException(false, "Virus scanning is unavailable. Try uploading again later.");
    }

    public boolean isInfected() {
        return infected;
    }
}
