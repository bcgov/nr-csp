# 5. Table maintenance <!-- roles: admin, approver, viewer -->

CSP keeps two reference tables. The **sort code** table lists the log sale
sort codes used on invoices. The **flat price conversion** table holds the
relative prices CSP uses to spread a single flat price across the species and
grades in a sort.

<!-- roles: approver, viewer -->
You can search, view and export both tables. Only an Admin changes them.
<!-- /roles -->

## Screens

| Menu item | Use it to |
|---|---|
| **Table maintenance › Flat price conversion** | Find, export and maintain relative prices by maturity, species, sort and grade. |
| **Table maintenance › Sort code** | See, export and maintain the sort codes. |

## How flat price conversion works

Sellers sometimes invoice several species and grades in one sort at a single
flat price. When such an invoice is saved, CSP gives each line a converted
price in proportion to its **Relative price** in this table, weighted by
volume, so that the lines still average back to the flat price. CSP uses the
row for the invoice's maturity, sort, species and grade that is in effect on
the invoice date. Mixed growth invoices use the old growth rows.

## Common tasks

### Find flat price conversions

1. **Table maintenance › Flat price conversion**.
2. Choose any of **Maturity**, **Species**, **Sort** and **Grade**, or leave
   them on **All**.
3. Select **Search**.

![Flat price conversion rows](images/05-flat-price-conversion.png)

The results include expired rows. **Expiry date** shows **—** for a row with
no end date.

<!-- roles: admin -->
### Add a flat price conversion

1. Select **Add flat price conversion**. A panel opens beside the table.
2. Choose **Species**, then **Sort**, **Grade** (it lists the chosen
   species' grades) and **Maturity**.
3. Enter **Relative price**, a whole number from 1 to 999, and **Effective
   date**. **Expiry date** is optional. Fields marked with a red asterisk are
   required.
4. Select **Save flat price conversion**. CSP shows **Row added
   successfully.**

![Adding a flat price conversion](images/05-add-flat-price-conversion.png)

CSP refuses a row whose sort code or maturity isn't active on the effective
date, a species and grade that don't go together, or a row that already
exists.

### Change or retire a flat price conversion

1. Search for the row and select **Edit** on it.
2. Change **Relative price**, **Effective date** or **Expiry date**, and
   select **Save flat price conversion**. **Maturity**, **Species**, **Sort**
   and **Grade** can't change; to use different ones, add a new row.

To change a price from a date, set **Expiry date** on the current row and add
a new row with the new **Effective date**.

### Delete a flat price conversion

Select **Delete** on the row. The dialog names the row; select **Delete** to
confirm. The row can't be recovered.
<!-- /roles -->

### See the sort codes

**Table maintenance › Sort code** lists every sort code with its
**Description**, **Effective date** and **Expiry date**. There is nothing to
search: the whole table shows, in code order.

![The sort code table](images/05-sort-code.png)

<!-- roles: admin -->
### Add a sort code

1. Select **Add sort code**. A panel opens beside the table.
2. Enter the **Sort code** (one letter), **Description** (up to 120
   characters), **Effective date** and **Expiry date**.
3. Select **Save sort code**. CSP shows **Sort code '…' created.**

### Change or delete a sort code

- Select **Edit** on a row to change the **Description** or dates. The code
  itself can't change.
- Select **Delete** on a row, then **Delete** in the dialog, to delete a sort
  code. It can't be recovered.

> **Tip:** While a panel is open, the table's **Edit** and **Delete** buttons
> are unavailable. **Cancel**, the close icon or Esc closes the panel. If you
> changed anything, CSP asks **Discard changes?** first, and also before you
> go to another page. While CSP is saving, the panel's fields can't be
> changed. If you go to another page then, CSP waits: it goes once the save
> succeeds, or keeps the panel open with the error if the save fails.

### If someone else changed the row

If another user changed the row after you loaded the table, CSP doesn't save
your change. A dialog, such as **This sort code was updated**, says when the
row was saved. For a flat price conversion it also says who saved it. Select
**Refresh** to load the latest version, then make your change again. Closing
the dialog also refreshes the page.
<!-- /roles -->

### Export a table

1. On **Flat price conversion**, search first; the export holds the rows the
   search found. **Sort code** exports the whole table.
2. Select **Export table**, then **Export as CSV**, **Export as PDF** or
   **Export as XLS**. A CSV file or an XLS workbook (.xlsx) downloads; the
   workbook has the same columns and rows as the CSV. A PDF opens in a new
   browser tab, where you can read, save or print it.
   If your browser blocks the new tab, CSP downloads the PDF instead and says
   so.
