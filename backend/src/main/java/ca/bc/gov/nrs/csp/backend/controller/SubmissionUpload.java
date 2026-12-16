package ca.bc.gov.nrs.csp.backend.controller;

import ca.bc.gov.nrs.csp.backend.config.UploadSizeConfig;
import ca.bc.gov.nrs.csp.backend.exception.BadRequestException;
import ca.bc.gov.nrs.csp.backend.service.scan.ClamAvVirusScanService;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** Read the same XML for preview, metadata, validation and submission. Never extract files to disk. */
@Component
final class SubmissionUpload {

    // Same archive limits as LEXIS provincial intake.
    private static final int MAX_ENTRIES = 64;
    private static final int MAX_NAME_LENGTH = 255;
    private static final long MAX_RATIO = 100;
    private static final int RATIO_THRESHOLD = 1024 * 1024;
    private static final String ONE_XML = "The ZIP must contain exactly one XML file and no other documents.";
    private static final String DAMAGED = "The ZIP file cannot be read. Create it again without encryption.";

    private final ClamAvVirusScanService virusScanService;

    SubmissionUpload(ClamAvVirusScanService virusScanService) {
        this.virusScanService = virusScanService;
    }

    byte[] readXml(MultipartFile file) throws IOException {
        byte[] upload = file.getBytes();
        virusScanService.assertClean(upload);
        String name = file.getOriginalFilename();
        if (name == null || !name.toLowerCase(Locale.ROOT).endsWith(".zip")) {
            return upload;
        }

        // Direct API clients can send a ZIP. Do not rely on clamd's archive extraction settings.
        byte[] xml = extractXml(upload);
        virusScanService.assertClean(xml);
        return xml;
    }

    private static byte[] extractXml(byte[] upload) {
        // Bound the bytes actually inflated, including directories and ignored metadata.
        long ratioLimit = Math.max(RATIO_THRESHOLD, upload.length * MAX_RATIO);
        int remaining = Math.toIntExact(Math.min(UploadSizeConfig.MAX_UPLOAD_SIZE.toBytes(), ratioLimit));
        byte[] xml = null;
        try (ZipInputStream zip = new ZipInputStream(new ByteArrayInputStream(upload))) {
            int count = 0;
            ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (++count > MAX_ENTRIES) {
                    throw new BadRequestException("The ZIP contains too many entries. Upload the XML directly.");
                }
                String path = entry.getName().replace('\\', '/');
                if (path.isBlank() || path.length() > MAX_NAME_LENGTH || path.startsWith("/")
                        || path.contains(":") || ("/" + path + "/").contains("/../")) {
                    throw new BadRequestException("The ZIP contains an invalid file or folder name.");
                }
                boolean metadata = entry.isDirectory() || path.startsWith("__MACOSX/")
                        || path.substring(path.lastIndexOf('/') + 1).equals(".DS_Store");
                if (!metadata && (xml != null || !path.toLowerCase(Locale.ROOT).endsWith(".xml"))) {
                    throw new BadRequestException(ONE_XML);
                }
                byte[] content = zip.readNBytes(remaining + 1);
                if (content.length > remaining) {
                    throw new BadRequestException("The ZIP expands too far. Upload the XML directly (maximum "
                            + UploadSizeConfig.MAX_UPLOAD_SIZE.toMegabytes() + " MB).");
                }
                remaining -= content.length;
                if (!metadata) {
                    xml = content;
                }
            }
            if (count == 0) {
                throw new BadRequestException(DAMAGED);
            }
        } catch (IOException | IllegalArgumentException ex) {
            throw new BadRequestException(DAMAGED);
        }
        if (xml == null || xml.length == 0) {
            throw new BadRequestException(ONE_XML);
        }
        return xml;
    }
}
