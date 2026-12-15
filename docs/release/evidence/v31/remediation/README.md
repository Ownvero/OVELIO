# Preserved container evidence

**NO-GO.** This is an index of existing findings at the [reference freeze](../../../../../FINAL_REBUILD_HANDOVER.md#security-disposition). No new assessment was run for the handover.

| Scope | Preserved evidence | Interpretation |
|---|---|---|
| Earlier inventories | [12 December](../../completion/priority.tsv), [14 December baseline](../priority/README.md), [historical-only occurrences](legacy.tsv) | Read each inventory with its own database date. There were 933 priority occurrences per architecture on each date. The ratings changed from 26 critical and 907 high to 27 critical and 906 high. |
| Full comparison at 3189b70 | [Native run and hashes](native-builds.tsv), [report hashes](reports.tsv), [counts](summary.tsv), [supplier updates](UPDATES.md) | Use the CI critical and high columns for the deployed derivative. The intermediate upstream Mautic column precedes the [Apache replacement](APACHE.md). The [pruned build records](pruned-builds.tsv) refer to the same revision. |
| Later inventory at 7c153b0 | [Builds](clean-builds.tsv), [app comparisons](clean-reports.tsv), [AMD64](../../final-reference/7c153b0/findings-amd64.tsv), [ARM64](../../final-reference/7c153b0/findings-arm64.tsv) | The later app install used a fresh production dependency tree. Its native inventory still differed from the separately assembled archive. The complete disposition ledger remains tied to the earlier revision. |
| Frozen tip de90c0c | No corresponding scan | The earlier results do not clear the final source. |

## Reading a finding

Each `trace-<service>-<architecture>.tsv` follows an affected package and advisory through the earlier report, updated upstream or archive, optional trial and CI image. Trace line numbers refer to the dated source records. Use [advisories](advisories.tsv) for supplier references and [AMD64](components-amd64.tsv) or [ARM64](components-arm64.tsv) for package identity, paths and layer information. [Service routes](routes.tsv) and [exposure areas](exposure.tsv) describe possible paths and remaining evidence requirements. The [critical review](CRITICAL.md), [Debian package availability](debian-remaining.tsv) and [helper provenance](gosu.tsv) are engineering notes. No independent approvals were recorded.

The historical comparison identified 792 remaining priority occurrences across 245 advisory IDs. A supplier fix was listed for 322 and absent for 470. No finding is suppressed. Keep the original scanner reports and component inventories with the local archive even after Actions artifact links expire.
