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
2. Under **Submission files**, select the upload box or drop a file onto it. Choose an
   `.xml` file or a `.zip` containing XML files. Use UTF-8 XML or UTF-16
   XML with a byte order mark. Each upload must fit within 20 MB. The
   contents of each ZIP must also fit within 20 MB after extraction.
   If CSP cannot read the ZIP, extract the XML files and upload them directly.
3. CSP immediately checks the file and displays the result. Review warnings
   before submitting. Errors keep the file out of **Review**. Uploading alone saves
   no invoices.
4. Check the fields CSP read from the file. You can correct **Email
   Address**, **Telephone Number**, **Month Complete**, **Seller Submission**,
   **Submission Client Number** and **Submission Client Location Code**.
   **Telephone Number** is optional, but if it has a value it must be 10
   digits starting with the area code, with no spaces or dashes, for example
   `6045542233`.
5. Under **Invoice Details**, select the arrow beside an invoice to see its
   issues, details and line items.
6. Select **Review** and expand the file under **Submissions to create**.
   Select **Back** to make changes.
7. Select **Submit**. CSP checks the invoices again and opens the saved
   submission. Its number confirms receipt. The status is **Inbox** and
   the invoices are Draft. Follow decisions in **Submission History**.

![A file checked with one warning](images/07-upload-submission.png)

Keep the original file. CSP saves the submitted data and does not retain
the XML or ZIP. If an invoice has an error, CSP saves no invoices from that XML.
Ask the client for a corrected file if invoice details need to change.

CSP scans each XML for viruses before checking it and again when you
select **Submit**. If you see **File did not pass the security scan**,
check that file with your antivirus software or get a clean copy.
If **Virus scanning is unavailable** appears, upload the file again later.
CSP saves nothing from that file. Other files that pass can still be submitted.

If CSP doesn't answer when you select **Submit**, you see **We could not
confirm your submission.** The invoices may have been saved, so the file is
blocked. Select **Open Submission History**, wait for the list and check it before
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
2. Read **Validation issues**. The table lists errors and warnings from
   all the files. **Download issues (.csv)** saves the same list. For an XML
   in a ZIP, look for the archive name and the path inside it. If an
   invoice appears in several files, each extra copy has a warning that
   names the first file. **Review** counts each repeated invoice once.
   Remove any files you added twice.
3. Use **XML location** to find the field in the original XML. For example,
   **Invoice EX-24108, item 2** means the second line item of that invoice.
   **line 45** means line 45 in the XML. If a field is missing, CSP may
   point to its section or the next field. **Edited field** means you
   changed the value on screen.
4. Select a filename to check its details. Your changes apply only to that
   XML. Select **Back to files** to return. The × beside a filename removes
   it. Adding a file with the same name replaces it, including all the XMLs
   from a replacement ZIP.
5. Select **Review**. Only valid files appear under **Submissions to
   create**. Check the number excluded, expand a filename to check its
   invoices and review any warnings. Select **Back** to make changes.
6. Select **Submit** to save the listed XMLs. Under **Submission results**,
   open each receipt in **Saved**. Each saved XML gets its own number.
   A failure in one file does not undo other saves. From a receipt, use
   your browser's Back button to return to the results. A saved file
   shows the number of warnings from CSP's final check. **Download issues
   (.csv)** lists them.
7. Read the reasons for **Not saved** and **Excluded** files. Check
   **Submission History** for **Unconfirmed** files before trying again.
   Select **Start new upload** and include only XMLs you still need to save.

![Validation issues across multiple files](images/07-upload-files.png)

![Review the files that passed validation](images/07-upload-review.png)

<!-- /roles -->

### Follow a submission

1. **Submissions › Submission History**. The newest submission is at the top.
2. Select the arrow at the start of a row to see each invoice's status and
   reviewer comment. Staff can see all reviewer comments. Industry users
   can see only the reasons on rejected electronic invoices submitted for
   their own clients, even when the entire submission is rejected.
3. Select the invoice count, or the eye icon (**View submission**), to open
   the submission and its invoices.

Expanding a row refreshes submission statuses, comment counts and the
invoices in all open rows. To refresh an open row, collapse and expand it.
If you see **Could not refresh submissions.**, the list may be out of date.
Select **Retry** to check again. If you are offline, reconnect first.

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
