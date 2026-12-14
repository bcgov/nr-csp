package ca.bc.gov.nrs.csp.backend.config;

import jakarta.servlet.MultipartConfigElement;
import org.springframework.boot.servlet.MultipartConfigFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.util.unit.DataSize;

/** Match LEXIS provincial intake. Bound both the uploaded file and the XML expanded in memory. */
@Configuration
public class UploadSizeConfig {

    /** The frontend checks the same limit before uploading (UploadSubmission page). */
    public static final DataSize MAX_UPLOAD_SIZE = DataSize.ofMegabytes(20);

    // Room above the file for the multipart boundaries and the metadata fields submit sends with it.
    static final DataSize MAX_REQUEST_SIZE = DataSize.ofMegabytes(MAX_UPLOAD_SIZE.toMegabytes() + 1);

    // Replaces the spring.servlet.multipart.* auto-configuration so the 413 message can name the limit.
    @Bean
    public MultipartConfigElement multipartConfigElement() {
        MultipartConfigFactory factory = new MultipartConfigFactory();
        factory.setMaxFileSize(MAX_UPLOAD_SIZE);
        factory.setMaxRequestSize(MAX_REQUEST_SIZE);
        return factory.createMultipartConfig();
    }
}
