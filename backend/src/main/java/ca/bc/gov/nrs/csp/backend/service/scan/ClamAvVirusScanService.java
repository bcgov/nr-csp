package ca.bc.gov.nrs.csp.backend.service.scan;

import ca.bc.gov.nrs.csp.backend.exception.VirusScanException;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** The same shared clamd INSTREAM service as LEXIS. Only a complete, clean reply permits parsing. */
@Service
public class ClamAvVirusScanService {

    private static final Logger log = LoggerFactory.getLogger(ClamAvVirusScanService.class);
    private static final int CHUNK_SIZE = 8192;
    private static final int MAX_RESPONSE_BYTES = 4096;

    private final VirusScanProperties properties;
    private final ScheduledThreadPoolExecutor deadlines = new ScheduledThreadPoolExecutor(
            1, Thread.ofPlatform().daemon().name("clamav-scan-deadline").factory());

    public ClamAvVirusScanService(VirusScanProperties properties) {
        this.properties = properties;
        deadlines.setRemoveOnCancelPolicy(true);
    }

    @PreDestroy
    void shutdown() {
        deadlines.shutdown();
    }

    public void assertClean(byte[] content) {
        if (!properties.enabled()) {
            return;
        }
        try {
            String response = scan(content);
            if ("stream: OK".equals(response)) {
                return;
            }
            if (response.startsWith("stream: ") && response.endsWith(" FOUND")) {
                log.warn("event=csp_upload_scan outcome=infected");
                throw VirusScanException.infected();
            }
            log.warn("event=csp_upload_scan outcome=unexpected_response");
        } catch (IOException ex) {
            log.warn("event=csp_upload_scan outcome=unavailable failureType={}", ex.getClass().getSimpleName());
        }
        throw VirusScanException.unavailable();
    }

    private String scan(byte[] content) throws IOException {
        int timeoutMillis = Math.toIntExact(properties.timeout().toMillis());
        try (Socket socket = new Socket()) {
            // A read timeout alone leaves a writer blocked if clamd stops consuming the upload.
            var deadline = deadlines.schedule(() -> closeQuietly(socket), timeoutMillis, TimeUnit.MILLISECONDS);
            try {
                socket.connect(new InetSocketAddress(properties.host(), properties.port()), timeoutMillis);
                socket.setSoTimeout(timeoutMillis);
                DataOutputStream output = new DataOutputStream(new BufferedOutputStream(socket.getOutputStream()));
                output.writeBytes("zINSTREAM\0");
                for (int offset = 0; offset < content.length; offset += CHUNK_SIZE) {
                    int length = Math.min(CHUNK_SIZE, content.length - offset);
                    output.writeInt(length);
                    output.write(content, offset, length);
                }
                output.writeInt(0);
                output.flush();
                return readResponse(new DataInputStream(new BufferedInputStream(socket.getInputStream())));
            } finally {
                deadline.cancel(false);
            }
        }
    }

    private static String readResponse(DataInputStream input) throws IOException {
        byte[] response = new byte[MAX_RESPONSE_BYTES];
        for (int length = 0; length < response.length; length++) {
            // readByte throws on EOF. A missing NUL terminator is never a clean result.
            byte value = input.readByte();
            if (value == 0) {
                return new String(response, 0, length, StandardCharsets.UTF_8);
            }
            response[length] = value;
        }
        throw new IOException("ClamAV response too long.");
    }

    private static void closeQuietly(Socket socket) {
        try {
            socket.close();
        } catch (IOException ignored) {
            // The scan reports the socket failure.
        }
    }
}
