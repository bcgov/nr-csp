package ca.bc.gov.nrs.csp.backend;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.Test;
import org.mockito.Answers;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.resttestclient.TestRestTemplate;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureTestRestTemplate;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;

import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Uploads through embedded Tomcat, whose multipart parsing MockMvc skips. Needs a local port, so it runs
 * with the integration tests. The datasource is stubbed as in CspApplicationContextSmokeTest.
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "security.jwt.jwks-uri=https://localhost/protocol/openid-connect/certs",
                "security.jwt.issuer=https://localhost/auth/realms/standard",
                "security.jwt.client-id=csp-upload-limit",
                "auth.mock.enabled=true",
                "auth.mock.roles=ADMIN"
        })
@AutoConfigureTestRestTemplate
class UploadSizeLimitIT {

    private static final int ELEVEN_MEGABYTES = 11 * 1024 * 1024;

    @MockitoBean(answers = Answers.RETURNS_MOCKS)
    private HikariDataSource hikariDataSource;

    @Autowired
    private TestRestTemplate rest;

    @Test
    void aFileOverElevenMegabytesGetsA413NamingTheLimit() {
        ResponseEntity<String> response = upload(ELEVEN_MEGABYTES + 1, false);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CONTENT_TOO_LARGE);
        assertThat(response.getBody())
                .contains("\"code\":\"FILE_TOO_LARGE\"")
                .contains("File too large (max 11 MB).");
    }

    // The request cap leaves room for the boundaries and the six metadata fields submit adds.
    @Test
    void aFileOfExactlyElevenMegabytesWithTheMetadataFieldsIsRead() {
        ResponseEntity<String> response = upload(ELEVEN_MEGABYTES, true);

        // Not XML, so structural validation refuses it, but only after the whole file was read.
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNPROCESSABLE_ENTITY);
        assertThat(response.getBody()).doesNotContain("FILE_TOO_LARGE");
    }

    private ResponseEntity<String> upload(int fileBytes, boolean withMetadataFields) {
        byte[] content = new byte[fileBytes];
        Arrays.fill(content, (byte) 'x');
        MultiValueMap<String, Object> parts = new LinkedMultiValueMap<>();
        parts.add("file", new ByteArrayResource(content) {
            @Override
            public String getFilename() {
                return "submission.xml";
            }
        });
        if (withMetadataFields) {
            parts.add("submissionClientNumber", "00012345");
            parts.add("submissionClientLocnCode", "00");
            parts.add("monthComplete", "Y");
            parts.add("sellerSubmission", "Y");
            parts.add("email", "submitter@example.com");
            parts.add("telephone", "2505550100");
        }
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.MULTIPART_FORM_DATA);
        return rest.postForEntity("/api/submissions/parse", new HttpEntity<>(parts, headers), String.class);
    }
}
