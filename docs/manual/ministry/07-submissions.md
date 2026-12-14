# 7. Submissions <!-- roles: admin, approver, viewer -->

<!-- roles: admin, approver -->
Industry users send their invoices as XML files from **Submissions › Upload
Submission**. Staff can upload a file the same way, for any client, for
example one that arrived by email. **Submission History** lists every
submission.
<!-- /roles -->
<!-- roles: viewer -->
Industry users send their invoices as XML files. **Submission History** lists
every submission. Your role can follow submissions but can't upload a file.
<!-- /roles -->

## Screens

| Menu item | Use it to |
|---|---|
| **Submissions › Upload Submission** | Upload an XML file of invoices for a client, check it and submit it. | <!-- roles: admin, approver -->
| **Submissions › Submission History** | See every submission, its status and the staff comments on its invoices. |

## Common tasks

<!-- roles: admin, approver -->
### Upload a file for a client

1. **Submissions › Upload Submission**.
2. Select **Browse files** or drag a file onto the box. Choose a single
   `.xml` file or a `.zip` containing just that XML file. Use UTF-8 XML, or
   UTF-16 XML with a byte order mark. The upload and its expanded
   contents must each fit within 20 MB. If CSP cannot read the ZIP, extract
   the XML and upload it directly.
3. CSP immediately checks the file and displays the result. Review warnings
   before submitting. Errors keep **Submit** disabled. Uploading alone saves
   no invoices.
4. Check the fields CSP read from the file. You can correct **Email
   Address**, **Telephone Number**, **Month Complete**, **Seller Submission**,
   **Submission Client Number** and **Submission Client Location Code**.
   **Telephone Number** is optional, but if it has a value it must be 10
   digits starting with the area code, with no spaces or dashes, for example
   `6045542233`.
5. Under **Invoice Details**, select the arrow beside an invoice to see its
   issues, details and line items.
6. Select **Submit**. CSP checks the invoices again and opens the saved
   submission. Its number confirms receipt. The status is **Inbox** and
   the invoices are Draft. Follow decisions in **Submission History**.

![A file checked with one warning](images/07-upload-submission.png)

Keep the original file. CSP saves the submitted data and does not retain
the XML or ZIP. If one invoice has an error, CSP saves none of the invoices.
For invalid XML, use **Download issues (.csv)** to save the list of problems.
Ask the client for a corrected file if invoice details need to change.

If CSP doesn't answer when you select **Submit**, you see **We could not
confirm your submission.** The invoices may have been saved, so **Submit** stays
off. Select **Open Submission History**, wait for the list and check it before
you upload the file again. If CSP refuses the submission instead, it shows
the reason and nothing is saved.

While a file is chosen, leaving **Upload Submission** asks **Discard
changes?** Select **Keep editing** to stay with the file and your changes,
or **Discard changes** to leave without submitting. Refreshing or closing the
tab asks too. If you open another page while CSP shows **Submitting…**, CSP
opens the other page once the invoices are saved. If saving fails, you stay
on the upload page to see why.
<!-- /roles -->

### Follow a submission

1. **Submissions › Submission History**. The newest submission is at the top.
2. Select the arrow at the start of a row to see each invoice's status and
   reviewer comment. Staff can see all reviewer comments. Industry users
   can see only the reasons on rejected electronic invoices submitted for
   their own clients, even when the entire submission is rejected.
3. Select the invoice count, or the eye icon (**View submission**), to open
   the submission and its invoices.

CSP loads the latest decisions and comments each time you open a submission
or expand a History row. If you are offline, reconnect to load the results.

For manual submissions, find the invoice with [Search](02-search.md).

If the list can't be loaded, CSP shows **Failed to load submissions.** and
the reason. Select **Retry** to load it again. **No submissions found**
appears only when there are no submissions.

<!-- roles: admin, approver -->
### Review the invoices of a new upload

An uploaded file's invoices are Draft. To start the review, open each
invoice and select **Submit**, which moves it to Processing. See
[Invoices](04-invoices.md).
<!-- /roles -->
