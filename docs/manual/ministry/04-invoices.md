# 4. Invoices

An invoice records one log sale: who sold to whom, when, the maturity, the
source documents (boom numbers, timber marks or weigh slips) and a line for
each sort, species and grade with its pieces, volume and price. Invoices come
from industry XML files (electronic) or are keyed in by staff (manual).
Each one is reviewed and approved or rejected.

<!-- roles: data-entry -->
You enter manual invoices for industry invoices that arrive outside CSP, and
submit them for review. You can change a manual invoice while it is Draft or
Unapproved. You can print any invoice you open.
<!-- /roles -->
<!-- roles: viewer -->
You can open, read and print any invoice and export its group summary. You
can't change one.
<!-- /roles -->

## Screens

| Menu item | Use it to |
|---|---|
| **Invoice** | Enter a new manual invoice. | <!-- roles: admin, approver, data-entry -->
| **Search** | Find an invoice and open it. See [Search](02-search.md). |

## The invoice page

A new invoice is titled **Create invoice** until you save it. A saved
invoice's title shows its number, and the tag beside it the status code, for
example **PRO** for Processing. Under the title are the **Submission ID**
(**—** for a manual invoice), who entered or submitted the invoice, and when.
If you opened the invoice from Search, **Back to Invoice search** above the
title returns to your results.

<!-- roles: admin, approver, data-entry -->
The buttons for the whole invoice, such as **Save** and **Print this
invoice**, are at the top of the page. You see only the ones your role and
the invoice's status allow; see [Buttons](#buttons).
<!-- /roles -->
<!-- roles: viewer -->
**Print this invoice** is at the top of the page.
<!-- /roles -->

The page has five cards, one below the other.

- **Invoice**: **Invoice number**, **Invoice type**, **Invoice date**, and
  the invoice numbers it replaces or adjusts.
- **Parties**: **Submitted by** (**Buyer** or **Seller**), then the
  **Submitting client** and the **Other party**, each with its name, client
  number and location. City and province fill in from the client. An other
  party that an XML file names without a client number shows as text.
- **Log details**: **Maturity**, **FOB**, **Primary sort code**, the totals,
  **Boom numbers**, **Timber marks**, **Weigh slips** and **Client primary
  sort code** (up to 100 characters).
- **Line items**: the line items, grouped.
- **Review**: the **Submitted comment** and the **Reviewer comment**. The
  submitted comment comes from the XML file and cannot be changed.
  The buttons that decide the invoice, such as **Approve** and **Reject**, are under the comments. <!-- roles: admin, approver -->

  The submitting client sees the reviewer comment while an electronic
  invoice is **Rejected**, even if other invoices still need review. Keep
  internal information out of rejection reasons. Other comments, including
  those on cancelled and manual invoices, stay with ministry staff.

![An invoice under review](images/04-invoice.png)

When you can change the invoice, its fields are boxes to fill in, and each
card marks its required fields with \*. When you can't, because of the
invoice's status or your role, the cards show the values as text.
<!-- roles: admin, approver -->
**Reviewer comment** stays open in every status, so you can type the reason
for a decision.
<!-- /roles -->

<!-- roles: admin, approver, data-entry -->
If you leave the page with changes you haven't saved, CSP asks **Discard
changes?** Select **Keep editing** to stay, or **Discard changes** to leave
without saving. For an invoice you haven't saved yet, it asks **Discard this
invoice?** and the button is **Discard**. Your browser also asks before you
reload or close the tab.
Changing line items keeps your unsaved changes to the other cards.

While CSP is saving, the cards can't be changed. If you go to another page
then, CSP waits: it goes once the save succeeds, or keeps the invoice open
with the error if the save fails.
<!-- /roles -->

### Groups and line items

CSP groups the lines that share a secondary sort, species and price, and
numbers the groups. Each group row shows its totals and whether its prices
were converted (**Price conversion**). Select the arrow beside a group to see
its lines. **Invoice totals** at the bottom add up every line. A line's
amount is its volume times its price. On an adjustment where both are
negative, the amount stays negative: −10 m³ at −$10 is −$100.

![The invoice group summary](images/04-invoice-groups.png)

**Price conversion** is **Y** when CSP spread a single flat price over the
group's species and grades, using the flat price conversion table. CSP saves
the converted prices when the invoice is saved, submitted or approved. If the
table has no factor for a line, or a converted price comes out too large,
saving or submitting shows a warning and approving is refused.

For a manual invoice the header totals are always the sum of the lines. An
electronic invoice keeps the totals in its file.

## Common tasks

### Open an invoice

1. Find it with [Search](02-search.md) and select its number.
<!-- roles: admin, approver, viewer -->
2. Or open a submission from the [Inbox](03-inbox.md) and select an
   **Invoice #**.
<!-- /roles -->

Messages about the invoice show at the top: the result of your last action,
such as **Invoice 'EX-24107' saved.**, red **Validation error** boxes and
yellow warnings. Close one with its **X**. A result stays until your next
action; one from a line item shows in the **Line items** card instead.
What is wrong with a field shows under that field. <!-- roles: admin, approver, data-entry -->

<!-- roles: admin, approver, data-entry -->
### Enter a manual invoice

1. **Invoice**. The page is titled **Create invoice**. **Location** fields
   start at `00` and **Maturity** at Old Growth.
2. In the **Invoice** card, enter the **Invoice number** (uppercase
   letters, digits and hyphens, up to 15), **Invoice type** and **Invoice
   date**. To replace or adjust other invoices, type each number in
   **Replaces invoice number(s)** or **Adjusts invoice numbers(s)** and press
   Enter. Use one or the other, up to 5 numbers.
   You can replace only a manual invoice that is still Draft, because saving the replacement cancels the original. To replace an electronic invoice, or one that is under review, ask an Approver to save the replacement. <!-- roles: data-entry -->
3. In **Parties**, choose **Submitted by**, then the submitting client by
   name or number (choosing one fills the other). A name suggests the
   client's location `00`. A number lists the client's locations, up to 50,
   each with its location name and city. The location you choose fills
   **Location**, which you can change. Then choose the other party the same
   way.
4. In **Log details**, choose **Maturity** and enter the **FOB** location. Enter at least one **Boom numbers**, **Timber marks** or
   **Weigh slips** entry: type it and press Enter.
5. Select **Save**. The invoice is saved as Draft, the title changes to its
   number, and CSP reminds you to submit it.
6. Add the line items. See the next task.
7. Check the groups and totals, then select **Submit**. The invoice moves to
   Processing for review.

When you select **Save** or **Submit**, CSP checks the invoice first. If a
required field (\*) is empty, a value isn't valid, or there is no boom number,
timber mark or weigh slip, nothing is saved. CSP says what is wrong under each
field and moves to the first one. **Submit** stays greyed out until the
invoice has a line item.

CSP warns you, without stopping you, if the invoice number already exists or
the month is already completed. It refuses an invoice dated in the future, a
seller reporting a purchase or a buyer reporting a sale.

### Add, change and delete line items

1. Save the invoice first. Until then, **Line items** says there are none
   yet.
2. In **Group summary**, select **Add line item**. A panel opens beside the
   invoice.
3. Choose **Secondary sort code**, **Species** and **Grade**, and enter
   **Pieces**, **Volume (m³)** and **Price ($)**. **Client secondary sort
   code** is optional. Type part of a sort code or its name to find it. The
   species and grade lists only offer valid combinations, and **Amount ($)**
   is calculated.
4. Select **Save line item**. If a required field (\*) is empty or a value
   isn't valid, CSP says so under the field and moves to the first one.

![Adding a line item](images/04-add-line-item.png)

- To change one line, open its group, select **Edit** on the line, change it
  in the panel and select **Save line item**.
- To change the secondary sort code or species of a whole group, select
  **Edit** on the group's row and then **Save group**.
- To delete a line, or a whole group with all its lines, select its
  **Delete** and confirm. If CSP can't delete it, the dialog says why and
  stays open.

If CSP can't save a panel, it says why under the field concerned or at the
top of the panel, and the panel stays open with your changes. If you go to
another page while a panel saves, CSP waits for it in the same way, unless
the invoice's own fields also have unsaved changes: then it asks first.

If you close a panel with changes you haven't saved, CSP asks **Discard
changes?** Select **Keep editing** to go back to the panel. While a panel is
open, the invoice's own buttons, such as **Save** and **Print this invoice**,
are greyed out: save or close the panel first.

Any change to the lines puts the invoice back to Draft, so submit it again
afterwards.
<!-- /roles -->

<!-- roles: data-entry -->
You can change a manual invoice only while it is Draft or Unapproved. Once it
is submitted, its fields show as text and **Print this invoice** is the only
button you see, until a reviewer unapproves it.
<!-- /roles -->

<!-- roles: admin, approver -->
### Review and approve an invoice

1. Open the invoice.
2. Check the details, the groups and lines, and any warnings.
3. In the **Review** card at the bottom of the page, select **Approve**.

![The Review card](images/04-invoice-review.png)

You can't approve an invoice you entered yourself. **Approve** works on
Processing and Unapproved invoices.

If a line's sort code has flat price conversion factors but none fits the
line, or its converted price comes out too large, CSP refuses the approval
and names the maturity, sort code, species and grade. Correct the line, or
have the flat price conversion table updated, then approve again. A sort code
with no conversion factors at all gets a converted price of 0.00, and the
approval goes ahead.

### Reject or cancel an invoice

1. In the **Review** card, type the reason in **Reviewer comment**, up to
   4,000 characters. It must differ from the comment already saved.
2. Select **Reject**. To withdraw the invoice instead, select **Cancel
   invoice**, then **Cancel invoice** again in the dialog. **Keep invoice**
   closes the dialog and changes nothing.

Both need a reviewer comment and work on Processing and Unapproved invoices.
**Cancel invoice** withdraws the invoice; it isn't a way to undo your edits. You can
still add a line or change a group on a rejected or cancelled invoice, which
sends it back to Draft for review again.

> **Note:** **Approve**, **Reject**, **Cancel invoice** and **Unapprove** save
> only the decision and the reviewer comment. Any other change you haven't saved is
> lost. To change the invoice itself, save and submit it first; see [Change an
> invoice under review](#change-an-invoice-under-review).

### Unapprove an invoice

1. Open the approved invoice.
2. In the **Review** card, type the reason in **Reviewer comment**.
3. Select **Unapprove**. The invoice becomes Unapproved and can be changed
   and submitted again.

### Change an invoice under review

Change any field and select **Save**. A Processing or Unapproved invoice goes
back to Draft when saved, so select **Submit** again when you're done.

Changing the submitting client or its **Location** moves the whole submission
to that client, so every other invoice in the submission moves with it.
Anyone who has one of those invoices open must reload it before saving.

### Duplicate an invoice

Select **Duplicate** on a Draft, Processing or Unapproved invoice. A copy
opens in the same submission, with the same status, number, lines and
replaced or adjusted invoice numbers. Change the invoice number if needed,
then save. A copy of an Unapproved invoice records you as the person who
unapproved it.

### Delete an invoice

1. Open a manual invoice that is Draft or Processing.
2. Select **Delete**, then **Delete** in the dialog.

The invoice can't be recovered. CSP opens a blank invoice afterwards, with
**Invoice deleted.** at the top. If CSP can't delete it, the dialog says why
and stays open. An
invoice that came in an XML file can't be deleted: reject or cancel it
instead.
<!-- /roles -->

### Print an invoice

1. Open a saved invoice. It can have any status.
2. At the top of the page, select **Print this invoice**, then **PDF**,
   **CSV** or **XLS**.

The printout is the **R06 - Invoice print out** of this invoice only, with
its summary, its groups and its line items, as last saved. Another invoice
with the same number isn't included. A PDF opens in a new browser tab, where
you can read, save or print it. If your browser blocks the new tab, CSP
downloads the PDF instead and says so. A CSV file or an XLS workbook (.xlsx)
downloads; the workbook is laid out like the PDF. While CSP prepares it, the
button reads **Printing…**.

<!-- roles: admin, approver, viewer -->
### Export the group summary

1. In **Line items**, select **Export table**.
2. Choose **Export to CSV** or **Export to PDF**. A CSV file downloads. A PDF
   opens in a new browser tab, where you can read, save or print it.
   If your browser blocks the new tab, CSP downloads the PDF instead and says
   so.
<!-- /roles -->

<!-- roles: admin, approver, data-entry -->
### If someone else changed the invoice

If another user changed the invoice after you opened it, CSP doesn't save your
change. A dialog, **This invoice was updated**, says who saved the invoice and
when, if CSP knows. Select **Refresh** to load the latest version, then make
your change again. Closing the dialog also refreshes the page. Anything you
hadn't saved is lost.
<!-- /roles -->

## Buttons

You see only the buttons your role and the invoice's status allow.
<!-- roles: admin, approver, data-entry -->
A greyed-out button needs something from you first, or is waiting for CSP to
finish. If it needs something from you, point at it to see what. While CSP
works, the button you selected says so, for example **Saving…**.
<!-- /roles -->

| Button | You see it when the invoice is |
|---|---|
| **Save** | New, Draft, Processing or Unapproved | <!-- roles: admin, approver -->
| **Save** | New, or a manual invoice that is Draft or Unapproved | <!-- roles: data-entry -->
| **Submit** | Saved, and Draft or Unapproved. Needs at least one line item | <!-- roles: admin, approver -->
| **Submit** | A saved manual invoice that is Draft or Unapproved. Needs at least one line item | <!-- roles: data-entry -->
| **Approve** / **Unapprove** | Processing or Unapproved / Approved | <!-- roles: admin, approver -->
| **Duplicate** | Draft, Processing or Unapproved | <!-- roles: admin, approver -->
| **Cancel invoice**, **Reject** | Processing or Unapproved. Needs a reviewer comment | <!-- roles: admin, approver -->
| **Delete** | Manual, and Draft or Processing | <!-- roles: admin, approver -->
| **Add line item** | Saved and not Approved | <!-- roles: admin, approver -->
| **Add line item** | A saved manual invoice that is Draft or Unapproved | <!-- roles: data-entry -->
| **Edit**, **Delete** on a line | Draft, Processing or Unapproved | <!-- roles: admin, approver -->
| **Edit**, **Delete** on a group | Saved | <!-- roles: admin, approver -->
| **Edit**, **Delete** on a line or group | A manual invoice that is Draft or Unapproved | <!-- roles: data-entry -->
| **Export table** | Saved | <!-- roles: admin, approver, viewer -->
| **Print this invoice** | Saved, in any status |

## Invoice statuses

| Status | Means |
|---|---|
| **Draft** (DFT) | Being entered or changed. New manual invoices and uploaded invoices start here. |
| **Processing** (PRO) | Submitted and waiting for a decision. |
| **Approved** (APP) | Accepted. |
| **Rejected** (REJ) | Not accepted. Adding a line or changing a group sends it back to Draft. |
| **Cancelled** (CAN) | Withdrawn, or replaced by another invoice. Adding a line or changing a group sends it back to Draft. |
| **Unapproved** (UNA) | An approval was reversed. It can be changed and submitted again. |

Saving an invoice that replaces others cancels the originals.

## Submission statuses

Every invoice belongs to a submission: an uploaded XML file, or a manual
entry.

| Status | Means |
|---|---|
| **Lobby** | A manual invoice is being entered, or an invoice was saved or changed and not yet submitted. |
| **Inbox** | Waiting for review. Uploads arrive here, and submitting an invoice returns its submission here. |
| **Complete** | Review is finished and at least one invoice is approved. |
| **Rejected** | Review is finished and no invoice is approved. |

The submission status is a summary. Check each invoice's status, the
**Decision** column on the submission page, to see where it stands.
