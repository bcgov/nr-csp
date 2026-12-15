package ca.bc.gov.nrs.csp.backend.controller;

import org.springframework.context.MessageSource;

import java.util.Locale;
import java.util.regex.Pattern;

/** Convert validator diagnostics to instructions. Never put a parser dump in an upload response. */
final class SubmissionXmlMessage {

    private static final Pattern EXPECTED = Pattern.compile("One of .*?[:}]([A-Za-z][A-Za-z0-9]+)");
    private static final Pattern LIMIT = Pattern.compile("(?:maxLength|length|fractionDigits|totalDigits) '?([0-9]+)'?");

    private SubmissionXmlMessage() {}

    static String describe(Object[] args, MessageSource messages) {
        String diagnostic = argument(args, 0);
        String field = argument(args, 1);
        String value = argument(args, 2);
        String label = label(field);
        var expected = EXPECTED.matcher(diagnostic);
        if (expected.find()) {
            return text(messages, "expected", label(expected.group(1)), label);
        }
        if (diagnostic.startsWith("cvc-complex-type.2.4") || diagnostic.startsWith("unexpected element")) {
            return text(messages, "unexpected", label);
        }
        if (diagnostic.startsWith("cvc-complex-type.3")) {
            return text(messages, "attribute", label);
        }
        if (field.equals("monthComplete") || field.equals("sellerSubmission")) {
            return text(messages, value.isBlank() ? "flag" : "flagValue", label, value);
        }
        if (field.equals("invoiceDate")) return text(messages, "date");
        if (field.endsWith("ClientNumber")) return text(messages, "client", label);
        if (field.endsWith("LocnCode")) return text(messages, "location", label);
        var limit = LIMIT.matcher(diagnostic);
        if (limit.find()) {
            if (diagnostic.startsWith("cvc-fractionDigits")) return text(messages, "decimals", label, limit.group(1));
            if (diagnostic.startsWith("cvc-totalDigits")) return text(messages, "digits", label, limit.group(1));
            if ("1".equals(limit.group(1))) return text(messages, "oneCharacter", label);
            return text(messages, "length", label, limit.group(1));
        }
        return switch (field) {
            case "invoiceNumber" -> text(messages, "length", label, "15");
            case "maturity", "grade" -> text(messages, "oneCharacter", label);
            case "totalPieces", "numberOfPieces" -> text(messages, "integer", label);
            case "price", "totalAmount" -> text(messages, "amount", label);
            case "volume" -> text(messages, "decimals", label, "6");
            case "totalVolume" -> text(messages, "decimals", label, "3");
            default -> text(messages, "invalid", label);
        };
    }

    private static String text(MessageSource messages, String key, Object... args) {
        return messages.getMessage("upload.xml." + key, args,
                "Check this element and its position in the XML file.", Locale.getDefault());
    }

    private static String argument(Object[] args, int index) {
        return args != null && args.length > index && args[index] instanceof String s ? s : "";
    }

    private static String label(String name) {
        if (name.isBlank() || name.length() > 60) return "XML field";
        return switch (name) {
            case "CSPSubmission" -> "Submission";
            case "CSPSubmitter" -> "Submitter";
            case "CSPInvoice" -> "Invoice";
            case "CSPInvoiceDetails" -> "Invoice Details";
            case "CSPLineItem" -> "Line Item";
            case "locationFOB" -> "FOB Location";
            case "otherPartyProvState" -> "Other Party Province or State";
            default -> {
                String words = name.replaceAll("([a-z])([A-Z])", "$1 $2").replace("Locn", "Location");
                yield Character.toUpperCase(words.charAt(0)) + words.substring(1);
            }
        };
    }
}
