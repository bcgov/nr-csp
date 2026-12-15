package ca.bc.gov.nrs.csp.backend.service.scan;

import ca.bc.gov.nrs.csp.backend.exception.VirusScanException;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Random;
import java.util.concurrent.FutureTask;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A loopback clamd peer exercises real TCP framing without a scanner or Oracle. */
@Timeout(10)
class ClamAvVirusScanServiceTest {

    private ServerSocket server;
    private ClamAvVirusScanService scanner;

    @BeforeEach
    void setUp() throws IOException {
        server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
        server.setSoTimeout(3000);
        scanner = scannerWithTimeout(Duration.ofSeconds(3));
    }

    private ClamAvVirusScanService scannerWithTimeout(Duration timeout) {
        return new ClamAvVirusScanService(new VirusScanProperties(
                true, server.getInetAddress().getHostAddress(), server.getLocalPort(), timeout));
    }

    @AfterEach
    void tearDown() throws IOException {
        scanner.shutdown();
        server.close();
    }

    @Test
    void sendsOriginalBytesAcrossChunksAndAcceptsACompleteCleanReply() throws Exception {
        byte[] content = new byte[20 * 1024 + 1];
        new Random(1234).nextBytes(content);
        var received = replyWith("stream: OK\0");
        scanner.assertClean(content);
        assertThat(received.get()).isEqualTo(content);
    }

    @Test
    void hidesScannerDetailsOnDetection() throws Exception {
        var received = replyWith("stream: private-signature FOUND\0");
        byte[] content = "<xml/>".getBytes(StandardCharsets.UTF_8);
        assertThatThrownBy(() -> scanner.assertClean(content))
                .isInstanceOf(VirusScanException.class)
                .hasMessage(VirusScanException.infected().getMessage());
        assertThat(received.get()).isEqualTo(content);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "stream: OK", "other: OK\0", "stream: read error ERROR\0"})
    void rejectsIncompleteOrUnexpectedReplies(String reply) throws Exception {
        var received = replyWith(reply);
        assertUnavailable();
        assertThat(received.get()).hasSize(1);
    }

    @Test
    void rejectsOversizedReplies() throws Exception {
        var received = replyWith("stream: " + "x".repeat(4096) + " FOUND\0");
        assertUnavailable();
        assertThat(received.get()).hasSize(1);
    }

    @Test
    void rejectsConnectionFailure() throws IOException {
        server.close();
        assertUnavailable();
    }

    @Test
    void boundsTheWholeExchangeEvenWhenTheScannerStopsReading() {
        scanner.shutdown();
        scanner = scannerWithTimeout(Duration.ofMillis(200));
        // Leave the connection queued without consuming any of the bytes.
        byte[] content = new byte[20 * 1024 * 1024];
        assertThatThrownBy(() -> scanner.assertClean(content))
                .isInstanceOf(VirusScanException.class)
                .hasMessage(VirusScanException.unavailable().getMessage());
    }

    private void assertUnavailable() {
        assertThatThrownBy(() -> scanner.assertClean(new byte[] {1}))
                .isInstanceOf(VirusScanException.class)
                .hasMessage(VirusScanException.unavailable().getMessage());
    }

    private FutureTask<byte[]> replyWith(String reply) {
        FutureTask<byte[]> received = new FutureTask<>(() -> {
            try (Socket socket = server.accept()) {
                socket.setSoTimeout(3000);
                DataInputStream input = new DataInputStream(socket.getInputStream());
                assertThat(input.readNBytes(10)).isEqualTo("zINSTREAM\0".getBytes(StandardCharsets.US_ASCII));
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                int length;
                while ((length = input.readInt()) != 0) {
                    assertThat(length).isBetween(1, 8192);
                    bytes.write(input.readNBytes(length));
                }
                socket.getOutputStream().write(reply.getBytes(StandardCharsets.UTF_8));
                return bytes.toByteArray();
            }
        });
        Thread.startVirtualThread(received);
        return received;
    }
}
