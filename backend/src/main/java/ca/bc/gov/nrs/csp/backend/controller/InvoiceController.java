package ca.bc.gov.nrs.csp.backend.controller;

import ca.bc.gov.nrs.csp.backend.controller.api.InvoiceApi;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.ChangeStatusRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.CreateInvoiceRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.InvoiceSummaryExportRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.InvoiceResponse;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.LineItemGroupUpdateRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.LineItemRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.invoiceDetails.UpdateInvoiceRequest;
import ca.bc.gov.nrs.csp.backend.controller.dto.report.ReportFormat;
import ca.bc.gov.nrs.csp.backend.service.InvoiceService;
import ca.bc.gov.nrs.csp.backend.service.R06Service;
import ca.bc.gov.nrs.csp.backend.service.model.ReportResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
public class InvoiceController implements InvoiceApi {

    private static final Logger log = LoggerFactory.getLogger(InvoiceController.class);

    private final InvoiceService invoiceService;
    private final R06Service r06Service;

    public InvoiceController(InvoiceService invoiceService, R06Service r06Service) {
        this.invoiceService = invoiceService;
        this.r06Service = r06Service;
    }

    @Override
    public ResponseEntity<InvoiceResponse> getById(Long id) {
        log.info("GET /api/invoices/{}", id);
        return ResponseEntity.ok(invoiceService.getById(id));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Prints')")
    public ResponseEntity<Resource> print(Long id, ReportFormat reportFormat) {
        log.info("GET /api/invoices/{}/print reportFormat={}", id, reportFormat);
        ReportResult result = r06Service.printInvoice(id, invoiceService.getInvoiceNumber(id), reportFormat);
        return fileResponse(result, printMediaType(reportFormat));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Save')")
    public ResponseEntity<InvoiceResponse> create(CreateInvoiceRequest request) {
        log.info("POST /api/invoices invNumber={} invoiceDate={} invType={}", request.invNumber(), request.invoiceDate(), request.invType());
        return ResponseEntity.ok(invoiceService.create(request));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Save')")
    public ResponseEntity<InvoiceResponse> update(Long id, String expectedVersion, UpdateInvoiceRequest request) {
        log.info("PUT /api/invoices/{} invNumber={} invType={}", id, request.invNumber(), request.invType());
        return ResponseEntity.ok(invoiceService.update(id, expectedVersion, request));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Delete')")
    public ResponseEntity<Void> delete(Long id, String expectedVersion) {
        log.info("DELETE /api/invoices/{}", id);
        invoiceService.delete(id, expectedVersion);
        return ResponseEntity.noContent().build();
    }

    @Override
    // Submit saves the form first, like legacy, so it needs Save as well.
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Submit') and @permissionService.hasPermission(authentication, 'invoiceDetails/Save')")
    public ResponseEntity<InvoiceResponse> submit(Long id, String expectedVersion, UpdateInvoiceRequest request) {
        log.info("POST /api/invoices/{}/submit invNumber={}", id, request.invNumber());
        return ResponseEntity.ok(invoiceService.submit(id, expectedVersion, request));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Duplicate')")
    public ResponseEntity<InvoiceResponse> duplicate(Long id) {
        log.info("POST /api/invoices/{}/duplicate", id);
        return ResponseEntity.ok(invoiceService.duplicate(id));
    }

    @Override
    @PreAuthorize("@permissionService.canChangeInvoiceStatusTo(authentication, #request.status())")
    public ResponseEntity<InvoiceResponse> changeStatus(Long id, String expectedVersion, ChangeStatusRequest request) {
        log.info("PATCH /api/invoices/{}/status status={}", id, request.status());
        return ResponseEntity.ok(invoiceService.changeStatus(id, expectedVersion, request));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/New Line Item')")
    public ResponseEntity<InvoiceResponse> addLineItem(Long id, String expectedVersion, LineItemRequest request) {
        log.info("POST /api/invoices/{}/line-items secondSort={} species={} grade={}", id, request.secondSort(), request.species(), request.grade());
        return ResponseEntity.ok(invoiceService.addLineItem(id, expectedVersion, request));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Update Group')")
    public ResponseEntity<InvoiceResponse> updateLineItem(Long id, Long lineId, String expectedVersion, LineItemRequest request) {
        log.info("PATCH /api/invoices/{}/line-items/{} secondSort={} species={} grade={}", id, lineId, request.secondSort(), request.species(), request.grade());
        return ResponseEntity.ok(invoiceService.updateLineItem(id, lineId, expectedVersion, request));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Delete Line Item')")
    public ResponseEntity<InvoiceResponse> deleteLineItem(Long id, Long lineId, String expectedVersion) {
        log.info("DELETE /api/invoices/{}/line-items/{}", id, lineId);
        return ResponseEntity.ok(invoiceService.deleteLineItem(id, lineId, expectedVersion));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Update Group')")
    public ResponseEntity<InvoiceResponse> updateLineItemGroup(Long id, String expectedVersion,
                                                               LineItemGroupUpdateRequest request) {
        log.info("PATCH /api/invoices/{}/line-items lines={} secondSort={} species={}", id,
                request.lineItemIds().size(), request.secondSort(), request.species());
        return ResponseEntity.ok(invoiceService.updateLineItemGroup(id, expectedVersion, request));
    }

    @Override
    @PreAuthorize("@permissionService.hasPermission(authentication, 'invoiceDetails/Delete Line Item')")
    public ResponseEntity<InvoiceResponse> deleteLineItemGroup(Long id, String expectedVersion, List<Long> lineItemIds) {
        log.info("DELETE /api/invoices/{}/line-items lines={}", id, lineItemIds.size());
        return ResponseEntity.ok(invoiceService.deleteLineItemGroup(id, expectedVersion, lineItemIds));
    }

    @Override
    public ResponseEntity<Resource> exportGroupSummaryCsv(InvoiceSummaryExportRequest request) {
        log.info("POST /api/invoices/group-summary/export/csv rows={}", request != null && request.rows() != null ? request.rows().size() : 0);
        return fileResponse(invoiceService.exportCsv(request), MediaType.parseMediaType("text/csv"));
    }

    @Override
    public ResponseEntity<Resource> exportGroupSummaryPdf(InvoiceSummaryExportRequest request) {
        log.info("POST /api/invoices/group-summary/export/pdf rows={}", request != null && request.rows() != null ? request.rows().size() : 0);
        return fileResponse(invoiceService.exportPdf(request), MediaType.APPLICATION_PDF);
    }

    private static MediaType printMediaType(ReportFormat format) {
        return switch (format) {
            case PDF -> MediaType.APPLICATION_PDF;
            case CSV -> MediaType.parseMediaType("text/csv");
        };
    }

    private ResponseEntity<Resource> fileResponse(ReportResult result, MediaType contentType) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + result.filename() + "\"")
                .contentType(contentType)
                .contentLength(result.data().length)
                .body(new ByteArrayResource(result.data()));
    }
}
