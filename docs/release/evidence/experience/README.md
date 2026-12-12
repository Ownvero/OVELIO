# OVELIO workspace verification · 12 December 2026

**Engineering decision** — GO for isolated evaluation with synthetic data. **Commercial and stable release** — NO-GO. Keep the [open defect register](../../DEFECTS.md#open-and-release-relevant) and [earlier infrastructure gates](../continuation/README.md) in force. [Release notes](../../RELEASE-NOTES.md) · [Operator guide](../../RECOVERY.md) · [Commit history](../../../rebuild/OVELIO-3-TRACKER.md#8-workspace-experience--12-december-2026)

The [tested application](https://github.com/Ownvero/OVELIO/tree/6fad3d655071f038b8c2d311ef261fce7f7da7d1) keeps the seven workspaces, existing URLs, service contracts, 53 migrations and dependency pins. The [product register](../../CAPABILITIES.md) still records 61 verified, 32 partial, 17 missing and six blocked out of 116 applicable product outcomes. Two more are excluded. This measures the specified local acceptance criteria. A market ranking or a percentage for the whole of HighLevel cannot be inferred from it.

## Try one complete path

1. In an isolated developer preview, choose **Sign in as test developer**. Open a populated stage in **My work → My pipeline**.
2. Check the deals against the selected stage, owner and currency. Plan a follow-up, choose tomorrow and save it.
3. Reload and open **Next 7 days**. Check the linked contact and deal. Complete the task and verify the status after another reload.
4. Compare **Tasks due** with **My day**. Check that the inbox only includes conversations you can read. An account with no readable mailboxes gets a connection prompt or a read-only indication.
5. In **Reports**, set a filter, reload and open the underlying records. In **Automation**, open one workflow’s history. Return to the filtered list with Back.

See [all workspace instructions and limits](../../../../README.md#working-across-pages). Browser-local favourites and per-tab contact filters have different lifetimes from shared records.

## Local results

| Revision | Check | Result |
|---|---|---|
| `6fad3d655071f038b8c2d311ef261fce7f7da7d1` | Node 22.23.4, ESLint with zero warnings, TypeScript and Next production build | Passed |
| `6fad3d6` | [Unit assertions](unit.tsv), two concurrent test files | 518 passed, 0 failed, 0 skipped |
| `cc2959f8eeccc10fbe92772841f067ec84f4ced1` | Full Chromium preview run before the final accessibility and tab fixes | 208 passed, 0 skipped |
| `25235d1f64ecb9658aca2f9a7bf188a1c123fa2b` | Forms, report tables, associated navigation and funnel checks | 19 passed, including a new keyboard check |
| `6fad3d6` | Keyboard, navigation, CRM, quick creation, newsletter and Sites workflows | 23 passed |
| `6fad3d6` | [Authenticated console captures](captures.tsv) and [axe findings](axe.json) | 224 of 224 clean |
| `6fad3d6` | Sign-in page at 1440 and 390 px, axe, developer button, populated pipeline stage | Both passed separately |

[Browser results](browser.tsv) list every pass by commit, test project, file and title. Matching the distinct project, file and title triples against Playwright’s final discovery list gives **209 of 209** across all runs. The targeted reruns overlap the full suite. The previous mobile skip for keyboard access to Create now runs the same assertions as desktop.

### What the captures establish

The scanner signed into an isolated embedded preview and checked the exact pathname, theme, HTTP response, heading, browser errors, page and main overflow, and whether the active tab or another visible tab was cut off. All 56 navigation routes were captured at 1440 × 900 light and dark, 390 × 844 light and 768 × 1024 light. The ledger gives the PNG SHA-256 and control count for each view. Its 12,224 visible control appearances include duplicates across pages and views.

The first pass found a form result link whose spoken name omitted visible text in all four views and a sales report table that could not be scrolled by keyboard on a phone. The fixes passed a focused 32-capture sweep. A subsequent tab alignment change triggered the final 224-capture sweep with a new clipping check. Each scan ran the console document through axe with WCAG 2.0 and 2.1 A/AA and 2.2 AA tags. Author-created iframe content is outside this scan. The [prior catalogue pass](../continuation/README.md) covers rendering separately. Human assistive technology review, text zoom, destructive actions, all permission and failure states, other browser engines and user acceptance remain incomplete.

### PostgreSQL restart

An isolated ARM64 Linux instance ran PostgreSQL 17.9 Alpine, pinned to `postgres@sha256:c7526c0f6c3f30260a563d7bcf8ad778effac59a44f8ffa86678c35418338609`. All 53 migrations applied to a fresh database with three sample users and 20 deals. An initial connection attempt ended early. A new readiness query confirmed the server version, schema and seed counts before acceptance.

* The host production build at `25235d1` reported `developer_preview` with `postgresql` storage before and after restart. A 390 px Chromium session opened a stage, checked ownership and currency, created a task and checked the saved deal, contact and assignee. After stopping the app, restarting the database and starting the app again, a fresh session found the same open task under **Next 7 days**, completed it and verified the new status after reload. The final database check returned version 17.9, 53 migrations and one matching completed task.
* Three targeted database assertions passed. O3B-06 checks ownership and assignments. O3A-11 covers a pipeline of more than 500 deals with mixed currencies. O3A-15 exercises over 100 threads, explicit membership, independent receipts and revocation. Temporary copies of the two unit test files replaced their embedded-database reset with a loopback guard to connect to the disposable database. On the first run, O3A-15 incorrectly expected zero following revocation even when there were no other mailboxes. `1a3ef2b12a3e7bd2262c9de49b2530182ac737bf` checks the exact pre-grant value, including null. All three checks passed on rerun.
* The database and temporary credentials were retired. Preview engines used sample adapters. The [native ARM64 Compose rehearsal](../continuation/compose/README.md) with actual engines, upgrade and encrypted recovery was on the prior runtime `ccda337`. New images, native AMD64, load, external delivery and independent client isolation need separate acceptance.

## Reproduce the browser checks

Use a clean checkout with the locked dependencies and Chromium installed. Keep all production and provider credentials out of the preview. The Playwright suite starts its own server. For the scan, use the following commands in the project directory.

```sh
npm ci
npm run lint
npm run typecheck
node --import tsx --test --test-concurrency=2 test/unit/*.test.ts
npm run build
npm run test:e2e:preview
OVELIO_DEV_PREVIEW=true OVELIO_PREVIEW_DB=embedded OVELIO_COMMIT="$(git rev-parse HEAD)" \
  node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3218
```

In a second terminal, confirm `developer_preview`, `embedded` and the expected hash. Stop the server when finished.

```sh
curl -fsS http://127.0.0.1:3218/api/health
node --import tsx scripts/capture-ui.ts --base http://127.0.0.1:3218 \
  --viewports desktop,mobile,dark,tablet --axe true --out test-results/workspace-review
```

## Design references

We applied the review method from [Unslop by Damir Sokolovsky](https://github.com/heydamir/unslop/tree/896748a3220f50b16070b065941d9abba9e9b4f3) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) to spacing, language, interactive states and the visual hierarchy of daily work. The layouts, colours and sign-in artwork are specific to OVELIO. The skill is not shipped with the product.

We reviewed [Meta’s Astryx](https://github.com/meta/astryx/tree/4ea2254a2b8b7eebb14939e5b96a48fc86c49b7a) and reused the existing MIT-licensed `@astryxdesign/core` and `@astryxdesign/theme-neutral` packages at 0.7.17. This update adds no third-party runtime code or service. The owner’s licence decision and the [distribution review](../../security_best_practices_report.md) remain separate release gates.
