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
| **Submissions › Upload Submission** | Check one or more XML files and submit the ones that pass. | <!-- roles: admin, approver -->
| **Submissions › Submission History** | See every submission, its status and the staff comments on its invoices. |

## Common tasks

<!-- roles: admin, approver -->
### Upload a file for a client

1. **Submissions › Upload Submission**.
2. Select **Browse files** or drag a file onto the box. Choose an
   `.xml` file or a `.zip` containing XML files. Use UTF-8 XML or UTF-16
   XML with a byte order mark. Each upload must fit within 20 MB. The
   contents of each ZIP must also fit within 20 MB after extraction.
   If CSP cannot read the ZIP, extract the XML files and upload them directly.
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
the XML or ZIP. If an invoice has an error, CSP saves no invoices from that XML.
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

### Submit several XML files together

1. Select or drop several XML files, ZIP files or both. A ZIP can contain
   multiple XML files. CSP checks each XML separately. Nothing is saved yet.
2. Select a filename to see its invoices, warnings and errors. Changes to the
   fields apply only to that XML. **Remove** leaves a file out. Choosing a
   file with the same name again replaces it, including all XML files in a
   replacement ZIP.
3. Select **Review** when the checks finish. The number on the button
   counts only the files ready to submit. Check the list and the number
   excluded. Select **Back** to make changes.
4. Select **Submit** to save the listed files. Under **Submission results**,
   select a submission number to open that XML's receipt. Each saved XML
   has its own number. A failure in one file does not undo other saves.
5. Check **Submission History** for any **Unconfirmed** files before trying
   again. Select **Start new upload** to send only the files that still
   need to be saved. Leave previously saved XML files out of any new ZIP.

![Files ready for review and a file that needs correction](images/07-upload-files.png)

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
