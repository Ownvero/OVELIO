import { atomic } from '../db';
import { assertCanRead } from '../crm/record-access';
import { withRecordViewer } from '../record-viewer';
import { route as endpoint } from '../routes/shared';

// All component queries, including subqueries, labels and CSV drill-downs, use
// the same restricted relations. Do not leave a pooled connection reconfigured.
export const route: typeof endpoint = (method, path, handler, role) =>
  endpoint(method, path, context => withRecordViewer(context.user, async () => {
    await assertCanRead(context.user);
    const result = await atomic(async client => {
      await client.query("SELECT set_config('ownvero_crm.report_viewer', $1, true)", [context.user.id]);
      await client.query('SET LOCAL search_path = pg_catalog, ownvero_crm_reports, public');
      return handler(context);
    });
    await assertCanRead(context.user);
    return result;
  }), role);
