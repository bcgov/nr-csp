# 2. Submissions

Upload your invoices directly to CSP. You see the validation result on the
page. Select **Submit** to save the invoice data and get a submission number.
Keep the original XML or ZIP file because CSP does not retain it. Check
**Submission History** for ministry decisions after submission.

## Screens

| Menu item | Use it to |
|---|---|
| **Submissions › Upload Submission** | Check one or more XML files and submit the ones that pass. |
| **Submissions › Submission History** | Follow your submissions and read staff comments. |

## Your XML file

CSP reads the CSP submission XML format: a `CSPSubmission` with one
`CSPSubmitter` and one or more `CSPInvoice` elements. A file wrapped in an
`ESFSubmission` envelope is also accepted; CSP then reads the contact email
and telephone number from the envelope. Elements must be in the order the
format sets out.

| Part | Must have | May have |
|---|---|---|
| Submitter | Seller submission (`Y` or `N`), submission client number and location code | |
| Each invoice | Invoice date, invoice number, invoice type, the invoice details and at least one line item | Invoice numbers it replaces or adjusts, seller and buyer client numbers and locations, the other party's name, city and province |
| Invoice details | Maturity, FOB location, total amount, total volume | Primary sort code, client primary sort code, total pieces, boom numbers, timber marks, weigh slip numbers, notes |
| Each line item | Secondary sort code, number of pieces, species, grade, volume, price | Client secondary sort code |

The rules that most often stop a file:

- The submission client number is 8 digits and the location code 2 digits,
  and the pair must be one of your forest clients.
- With **Seller submission** `Y` you are the seller: the submission client
  must be each invoice's seller, and an invoice can't be a purchase. With `N`
  you are the buyer, and an invoice can't be a sale.
- Identify the other party either by client number and location, or by name,
  city and province, not both.
- Each invoice needs at least one boom number, timber mark or weigh slip
  number, up to 10 of each.
- An invoice number can have up to 15 characters. Spaces, slashes, hyphens
  and underscores are allowed. An invoice can replace up to 5 others or
  adjust up to 5 others. Choose only one of these actions.
- An invoice date can't be in the future.
- Pieces must be more than zero, and volume and price can't be negative,
  except on an adjustment.
- A telephone number is optional. If there is one, it is 10 digits starting
  with the area code, with no spaces or dashes, for example `6045542233`.

Totals that don't match the line items are warnings, not errors.

## Common tasks

### Upload and submit a file

1. **Submissions › Upload Submission**.
2. Select **Browse files** or drag a file onto the box. Choose an
   `.xml` file or a `.zip` containing XML files. Use UTF-8 XML or UTF-16
   XML with a byte order mark. Each upload must fit within 20 MB. The
   contents of each ZIP must also fit within 20 MB after extraction.
   If CSP cannot read the ZIP, extract the XML files and upload them directly.
3. CSP checks the file's structure, then its content against CSP's rules.
   This takes a few seconds.
4. Read the result at the top of the page:

   | Result | What it means |
   |---|---|
   | **… passed validation.** | Review the invoices and select **Submit** to save them. |
   | **… warning(s) found.** | You can submit. Check the warnings first. |
   | **… error(s) found.** | **Submit** stays off. Correct the file and choose it again. |

5. Check the fields CSP read from the file. You can change **Email
   Address**, **Telephone Number**, **Month Complete**, **Seller Submission**,
   **Submission Client Number** and **Submission Client Location Code**. CSP
   re-checks your change and shows **Re-checking your changes…** while it
   does.
6. Under **Invoice Details**, each invoice shows **No issues** or the number of
   errors and warnings. Select the arrow beside an invoice to see its issues,
   its details and its line items.
7. Select **Submit**. CSP checks the invoices again. On success, it opens
   the saved submission. Record the number in the title, such as
   **Submission 1042**. This confirms receipt. Staff review the invoices later.

**Month Complete** must be `Y` or `N` before you submit; enter `Y` when this
file completes your reporting for the month. The invoices and line items
can't be changed on screen: correct them in your file.

![A file checked with one warning](images/02-upload-submission.png)

![An invoice's warning, details and line items](images/02-upload-invoices.png)

Select **Clear** to start again with another file.

> **Tip** If an invoice has an error, CSP saves no invoices from that XML.
> Correct the error and upload that XML again.

If CSP doesn't answer when you select **Submit**, for example because the
connection drops, you see **We could not confirm your submission.** Your
invoices may have been saved, so **Submit** stays off. Select **Open Submission
History**, wait for the list to load and check for your submission before
uploading again. If CSP refuses the submission, it shows the reason and
saves nothing. Correct the problem and select **Submit** again.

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

![Files ready for review and a file that needs correction](images/02-upload-files.png)


### Fix a file CSP can't read

If the file isn't valid XML in the CSP format, CSP shows **issue(s) found in
submission** and a **Validation issues** table instead of the form. Each row
gives the problem and where it is in the file (line and column).

1. Select **Download issues (.csv)** to keep the list.
2. Correct the file.
3. Select **Browse files** and choose the corrected file.

### Fix errors in a file

1. Look for invoices marked with errors under **Invoice Details**, and open
   them. The **Issues for** list names each problem, and a line item's problem
   starts with its line number. The fields involved are marked too; point at
   the mark to read the message.
2. If the error is on **Telephone Number**, **Submission Client Number** or
   **Submission Client Location Code**, correct the field on screen. You can
   also clear **Telephone Number**.
3. Otherwise, correct the invoice in your file and choose the file again.

If you see **Submission client number must be one of your forest clients**
or **is not one of your forest clients**, the file is for a client your
access doesn't cover. See [Your access](01-getting-started.md#your-access).

### Check on a submission

1. **Submissions › Submission History**. The newest submission is at the top.
2. **Status** shows where the submission is. A speech bubble beside the
   invoice count means a staff comment is available to you.
3. Select the arrow at the start of a row to see each invoice's status and
   comment.
4. Select the invoice count or **View submission** to open an electronic
   submission. For manual entries, expand the row to see invoice statuses.

CSP checks for the latest decisions each time you open a submission or
expand a History row. If you are offline, reconnect to load the results.

![Submission History with a submission's comments open](images/02-submission-history.png)

The list shows every submission for your forest clients, including ones made
by others in your organization. It also shows another organization's
submission when one of its invoices names your forest client as buyer or
seller. In that submission you see only those invoices, and not who
submitted it: **Submitted By**, **Email Address** and **Telephone Number**
show a dash (—).

If the list can't be loaded, CSP shows **Failed to load submissions.** and
the reason. Select **Retry** to load it again. **No submissions found**
appears only when you have no submissions.

### Read a submission and staff comments

The submission page shows the contact details, **Month Complete**, **Seller
Submission** and client from your file, and a table of its invoices. The
**Decision** column shows each invoice's status. Select the arrow beside an
invoice to see its details, line items and the **Staff Comment**.

![A submission and an invoice's staff comment](images/02-view-submission.png)

Select **Back to Submission History** to return to the list.

### Correct a rejected invoice

1. Read the staff comment on the rejected invoice.
2. Correct the invoice in your system.
3. Upload it in a new file. If it replaces an invoice CSP already holds, give
   the corrected invoice a new invoice number and list the original's number
   in its replaced invoice numbers. An invoice can't replace itself: CSP
   refuses the whole file if one lists its own number.

## Statuses

A submission has one of these statuses.

| Status | Means |
|---|---|
| **Inbox** | Received and waiting for review. Every new submission starts here. |
| **Lobby** | Staff are working on one of its invoices. |
| **Complete** | Review is finished and at least one invoice was approved. |
| **Rejected** | Review is finished and no invoice was approved. |

The submission status is a summary: check each invoice's **Decision** to see
where it stands.

Each invoice has its own status, shown as its **Decision**.

| Status | Means |
|---|---|
| **Draft** | Received; review hasn't started. |
| **Processing** | Ministry staff are reviewing it. |
| **Approved** | Accepted. |
| **Rejected** | Not accepted. The staff comment says why. |
| **Cancelled** | Withdrawn, or replaced by another invoice. |
| **Unapproved** | An approval was reversed; staff review it again. |

If your organization submitted the electronic file, you can read each
rejection reason as soon as staff reject the invoice. A reason appears
only while the invoice is **Rejected**. For example, if a correction
replaces it, the original becomes **Cancelled** and its reason disappears.
You will see no staff comments on manual entries or another organization's
submissions.
