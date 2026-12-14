// H04. Run from the operator's application container with its existing Mautic credentials.
// Never send a probe to the configured destinations or disclose a target in output.
import { mautic } from '../src/server/mautic';

try {
  const result = await mautic.destinationAudit();
  console.log(JSON.stringify(result, null, 2));
  if (result.review.length) process.exitCode = 1;
} catch {
  console.error('Destination audit incomplete. Check the Mautic connection and API permissions, then retry on a stable inventory.');
  process.exitCode = 2;
}
