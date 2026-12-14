# Building a website with shared navigation

Apply migration 112 before starting the updated app. Existing sites keep their current design until a marketer or administrator enables navigation.

## Arrange a page

In the page builder, insert **Two columns** or **Three columns**. Select a heading or paragraph, then add a basic block from the Insert panel. It appears below that item in the same column. You can also drop the block in a different slot. Use the arrow buttons under **Style** to reorder a block or move it to the adjacent column. Whole sections retain their usual top-level insertion behaviour. Check phone and tablet layouts before publishing.

## Connect the pages

1. In the landing page library open **Site navigation** and select a publishing address. Each address has its own menu. Pages at the workspace address share one menu under `/s/`.
2. Add up to 60 pages from that address. Edit each label, set a parent for a second level, and reorder siblings. Removing a parent in the editor promotes its children. Unpublishing a parent hides its child links until the parent goes live again.
3. Add a heading, footer, accent colour and default typeface. The menu preview shows configured links, including drafts. Page styles can override inherited fonts. A page’s own navigation or footer blocks remain intact, so check for duplicate elements.
4. Turn on **Show navigation on selected pages** and choose **Publish navigation**. Confirming updates all selected live pages and their variants immediately. Unselected pages stay independent. Drafts appear in public menus when published. Links follow changes to slugs and domain home pages.
5. To undo an update, choose **Load previous version**, review it and publish. This restores the prior menu independently of a page’s publication history. To remove the shared elements, turn off navigation and publish. Conflicting edits are rejected, so reload after another editor publishes.

## Check public addresses

Use a verified domain with working DNS and TLS. Set the production workspace address in `APP_ORIGIN`. A moved home page stops serving at its previous domain root. Old slugs redirect to the current published address, preserving query strings. Redirects to unverified domains are withheld.

Check `/robots.txt`, `/sitemap.xml` and the canonical link in each page head. A verified domain uses its own root for the home page. The sitemap omits drafts, archived pages, pages marked noindex and pages with an alternate canonical URL. A crawler may cache the previous sitemap for up to ten minutes.

The local database cases in `test/unit/sit-growth.test.ts` exercise publication, ownership, access, rollback state and escaping. The nested builder scenario lives in `test/e2e/preview/o3d-drag.spec.ts`. Real DNS, certificate issuance and external search indexing still require deployment verification.
