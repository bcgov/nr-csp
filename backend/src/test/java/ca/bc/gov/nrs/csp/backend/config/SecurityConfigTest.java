package ca.bc.gov.nrs.csp.backend.config;

import ca.bc.gov.nrs.csp.backend.controller.InvoiceController;
import ca.bc.gov.nrs.csp.backend.controller.LookupController;
import ca.bc.gov.nrs.csp.backend.service.InvoiceService;
import ca.bc.gov.nrs.csp.backend.service.JwtService;
import ca.bc.gov.nrs.csp.backend.service.LookupService;
import ca.bc.gov.nrs.csp.backend.service.PermissionService;
import ca.bc.gov.nrs.csp.backend.service.R06Service;
import ca.bc.gov.nrs.csp.backend.service.mapper.LookupMapper;
import ca.bc.gov.nrs.csp.backend.service.model.ReportResult;
import ca.bc.gov.nrs.csp.backend.util.constants.Roles;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.autoconfigure.aop.AopAutoConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.junit.jupiter.SpringExtension;
import org.springframework.test.context.web.WebAppConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.BDDMockito.given;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@ExtendWith(SpringExtension.class)
@ContextConfiguration(classes = { SecurityConfig.class, SecurityConfigTest.TestWebConfig.class })
@WebAppConfiguration
@TestPropertySource(properties = {
        "security.jwt.jwks-uri=https://test.example.com/.well-known/jwks.json",
        "security.jwt.issuer=test-issuer",
        "security.jwt.client-id=test-audience"
})
class SecurityConfigTest {

    // Spring auto-registers the nested @RestController when it processes this @Configuration.
    // No @Bean factory method needed — adding one would register it twice.
    @Configuration
    @EnableWebMvc
    @Import({InvoiceController.class, LookupController.class})
    @ImportAutoConfiguration(AopAutoConfiguration.class)
    static class TestWebConfig {

        @Bean
        PermissionService permissionService() {
            return new PermissionService();
        }

        @RestController
        static class TestController {
            @GetMapping("/api/health") String health() { return "ok"; }
            @GetMapping("/api/some-endpoint") String endpoint() { return "ok"; }
            @GetMapping({"/api/search", "/api/clients"}) String search() { return "ok"; }
            @GetMapping("/api/swagger-ui/index.html") String swagger() { return "swagger"; }
            @GetMapping("/api/v3/api-docs") String apiDocs() { return "{}"; }
            @PostMapping({"/api/submissions/validate/structural", "/api/submissions/parse",
                    "/api/submissions/validate/business", "/api/submissions/submit"}) String upload() { return "ok"; }
            @GetMapping({"/api/submission-history", "/api/submission-history/{id}",
                    "/api/submission-history/{id}/invoices", "/api/submission-history/{id}/other"}) String history() {
                return "ok";
            }
            @PostMapping("/api/submission-history") String historyPost() { return "ok"; }
        }
    }

    @Autowired
    private WebApplicationContext context;

    @MockitoBean
    private JwtService jwtService;

    @MockitoBean
    private InvoiceService invoiceService;

    @MockitoBean
    private R06Service r06Service;

    @MockitoBean
    private LookupService lookupService;

    @MockitoBean
    private LookupMapper lookupMapper;

    private MockMvc mockMvc;

    @BeforeEach
    void setup() {
        mockMvc = MockMvcBuilders
                .webAppContextSetup(context)
                .apply(springSecurity())
                .build();
    }

    @Test
    void unauthenticatedRequestToHealthEndpoint_isOk() throws Exception {
        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk());
    }

    @Test
    void unauthenticatedRequestToApiEndpoint_isUnauthorized() throws Exception {
        mockMvc.perform(get("/api/some-endpoint"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @WithMockUser(authorities = "VIEW")
    void authenticatedRequestToApiEndpoint_isOk() throws Exception {
        mockMvc.perform(get("/api/some-endpoint"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/lookup/modelling-code")).andExpect(status().isOk());
    }

    @Test
    @WithMockUser(authorities = "OTHER_APP_ADMIN")
    void authenticatedWithoutCspRole_isForbidden() throws Exception {
        mockMvc.perform(get("/api/some-endpoint")).andExpect(status().isForbidden());
    }

    private static final String[] SUBMITTER_POSTS = {"/api/submissions/validate/structural",
            "/api/submissions/parse", "/api/submissions/validate/business", "/api/submissions/submit"};
    private static final String[] SUBMITTER_GETS = {"/api/submission-history", "/api/submission-history/9001",
            "/api/submission-history/200456/invoices"};

    @Test
    @WithMockUser(authorities = Roles.ENTRY)
    void dataEntryCanSearchAndUseInvoiceEntryEndpoints() throws Exception {
        String invoiceBody = """
                {"invNumber":"MANUAL-1","invoiceDate":"2026-01-15","invType":"SAL",
                 "submitterClientNum":"00001234","submitterLocation":"00","submittedBy":"Seller","manual":true}
                """;
        String lineBody = """
                {"secondSort":"SORT01","species":"SP1","grade":"G1","numOfPieces":1,"price":25.00,"volume":6.25}
                """;
        for (String path : new String[]{"/api/search", "/api/clients", "/api/invoices/1",
                "/api/lookup/status", "/api/lookup/type", "/api/lookup/maturity", "/api/lookup/sort-code",
                "/api/lookup/species", "/api/lookup/grade", "/api/lookup/fob", "/api/lookup/species-grade-combinations"}) {
            mockMvc.perform(get(path)).andExpect(status().isOk());
        }
        mockMvc.perform(post("/api/invoices").contentType(MediaType.APPLICATION_JSON).content(invoiceBody))
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/invoices/1?expectedVersion=v1")
                        .contentType(MediaType.APPLICATION_JSON).content(invoiceBody))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/invoices/1/line-items?expectedVersion=v2")
                        .contentType(MediaType.APPLICATION_JSON).content(lineBody))
                .andExpect(status().isOk());
        mockMvc.perform(patch("/api/invoices/1/line-items/2?expectedVersion=v3")
                        .contentType(MediaType.APPLICATION_JSON).content(lineBody))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/invoices/1/line-items/2?expectedVersion=v4")).andExpect(status().isOk());
        mockMvc.perform(patch("/api/invoices/1/line-items?expectedVersion=v6")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"lineItemIds\":[2],\"secondSort\":\"SORT01\",\"species\":\"SP1\"}"))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/invoices/1/line-items?expectedVersion=v7&lineItemIds=2")).andExpect(status().isOk());
        mockMvc.perform(post("/api/invoices/1/submit?expectedVersion=v5")
                        .contentType(MediaType.APPLICATION_JSON).content(invoiceBody))
                .andExpect(status().isOk());
    }

    @Test
    @WithMockUser(authorities = Roles.ENTRY)
    void dataEntryCannotReviewInvoicesOrUseUnrelatedStaffEndpoints() throws Exception {
        mockMvc.perform(patch("/api/invoices/1/status?expectedVersion=v1")).andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/invoices/1?expectedVersion=v1")).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/invoices/1/duplicate")).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/invoices/export/pdf")).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/submissions/submit")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/submission-history")).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/R06")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/inbox")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/flat-price-conversions")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/lookup/modelling-code")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/lookup/submission-status")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/lookup/grade-by-species/FIR")).andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(authorities = {Roles.ENTRY, Roles.VIEW})
    void combiningEntryAndViewStillDoesNotGrantReviewActions() throws Exception {
        mockMvc.perform(patch("/api/invoices/1/status?expectedVersion=v1")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"APP\"}"))
                .andExpect(status().isForbidden());
    }

    // Legacy printed the open invoice for every role that could open it, Data Entry included.
    @ParameterizedTest
    @ValueSource(strings = {Roles.ADMIN, Roles.APPROVE, Roles.ENTRY, Roles.VIEW})
    void everyStaffRoleCanPrintAnInvoiceItCanOpen(String role) throws Exception {
        given(r06Service.printInvoice(anyLong(), any())).willReturn(new ReportResult(new byte[]{1}, "R06.pdf"));

        mockMvc.perform(get("/api/invoices/1/print?reportFormat=PDF")
                        .with(user("staff").authorities(new SimpleGrantedAuthority(role))))
                .andExpect(status().isOk());
    }

    // The print is gated on invoiceDetails/Prints, not a format action, so Data Entry gets every format.
    @Test
    @WithMockUser(authorities = Roles.ENTRY)
    void dataEntryCanPrintAnInvoiceAsXls() throws Exception {
        given(r06Service.printInvoice(anyLong(), any())).willReturn(new ReportResult(new byte[]{1}, "R06.xlsx"));

        mockMvc.perform(get("/api/invoices/1/print?reportFormat=XLS")).andExpect(status().isOk());
    }

    @Test
    @WithMockUser(authorities = {"SUBMITTER", "FOREST_CLIENT-00000001"})
    void submitterCannotPrintAnInvoice() throws Exception {
        mockMvc.perform(get("/api/invoices/1/print?reportFormat=PDF")).andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(authorities = {"SUBMITTER", "FOREST_CLIENT-00000001"})
    void submitter_reachesOnlyUploadAndHistory() throws Exception {
        for (String path : SUBMITTER_POSTS) mockMvc.perform(post(path)).andExpect(status().isOk());
        for (String path : SUBMITTER_GETS) mockMvc.perform(get(path)).andExpect(status().isOk());
        mockMvc.perform(get("/api/some-endpoint")).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/invoices")).andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(authorities = {"SUBMITTER", "FOREST_CLIENT-00000001"})
    void submitter_otherMethodsAndPathsUnderTheSamePrefixesStayStaffOnly() throws Exception {
        mockMvc.perform(post("/api/submission-history")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/submission-history/9001/other")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/submissions/submit")).andExpect(status().isForbidden());
    }

    @Test
    void adminAndApprover_stillReachUploadAndHistory() throws Exception {
        for (String role : new String[] {Roles.ADMIN, Roles.APPROVE}) {
            var staff = user("u").authorities(new SimpleGrantedAuthority(role));
            for (String path : SUBMITTER_POSTS) mockMvc.perform(post(path).with(staff)).andExpect(status().isOk());
            for (String path : SUBMITTER_GETS) mockMvc.perform(get(path).with(staff)).andExpect(status().isOk());
        }
    }

    @Test
    @WithMockUser(authorities = "VIEW")
    void viewer_readsHistoryButCannotUpload() throws Exception {
        for (String path : SUBMITTER_POSTS) mockMvc.perform(post(path)).andExpect(status().isForbidden());
        for (String path : SUBMITTER_GETS) mockMvc.perform(get(path)).andExpect(status().isOk());
    }

    @Test
    @WithMockUser(authorities = "FOREST_CLIENT-00000001")
    void forestClientWithoutTheSubmitterRole_isForbidden() throws Exception {
        mockMvc.perform(get("/api/submission-history")).andExpect(status().isForbidden());
        mockMvc.perform(post("/api/submissions/submit")).andExpect(status().isForbidden());
    }

    @Test
    void unauthenticatedRequestToUploadOrHistory_isUnauthorized() throws Exception {
        mockMvc.perform(post("/api/submissions/submit")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/submission-history")).andExpect(status().isUnauthorized());
    }

    // Only /api/health is public. The API docs, where API_DOCS_ENABLED serves them at all
    // (local development), need a staff role like the rest of /api.
    private static final String[] API_DOC_PATHS = {"/api/swagger-ui/index.html", "/api/v3/api-docs"};

    @Test
    void unauthenticatedRequestToApiDocs_isUnauthorized() throws Exception {
        for (String path : API_DOC_PATHS) mockMvc.perform(get(path)).andExpect(status().isUnauthorized());
    }

    @Test
    @WithMockUser(authorities = {"SUBMITTER", "FOREST_CLIENT-00000001"})
    void submitterRequestToApiDocs_isForbidden() throws Exception {
        for (String path : API_DOC_PATHS) mockMvc.perform(get(path)).andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(authorities = "VIEW")
    void staffRequestToApiDocs_isOk() throws Exception {
        for (String path : API_DOC_PATHS) mockMvc.perform(get(path)).andExpect(status().isOk());
    }

    @Test
    void response_hasContentSecurityPolicyHeader() throws Exception {
        mockMvc.perform(get("/api/health"))
                .andExpect(header().string("Content-Security-Policy",
                        containsString("default-src 'self'")));
    }

    // This service must NOT set HSTS, even on a request it considers secure. HSTS is a transport
    // policy owned by the edge-facing layer (frontend/Caddyfile); this service terminates no TLS and
    // has no Route, so a second copy here only ever reached the browser as the duplicate
    // Strict-Transport-Security header a ZAP scan flagged. The proxy cannot strip it without also
    // removing its own value, so the fix has to hold here. See the note in SecurityConfig.
    //
    // `.secure(true)` is the condition that used to produce it: in the cluster,
    // `forward-headers-strategy: framework` makes a request carrying X-Forwarded-Proto: https look
    // secure to Spring. Asserting under that condition is what makes this a real regression guard —
    // a plain request would pass even if HSTS came back.
    @Test
    void response_doesNotSetStrictTransportSecurity_evenWhenRequestIsSecure() throws Exception {
        mockMvc.perform(get("/api/health").secure(true))
                .andExpect(header().doesNotExist("Strict-Transport-Security"));
    }

    @Test
    void response_hasXFrameOptionsDeny() throws Exception {
        mockMvc.perform(get("/api/health"))
                .andExpect(header().string("X-Frame-Options", "DENY"));
    }
}
