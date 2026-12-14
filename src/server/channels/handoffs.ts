import { createHash } from 'node:crypto';
import { z } from 'zod';
import { AppError } from '../config';
import { transaction } from '../db';
import { audit } from '../events';
import { readBody } from '../http';
import { route } from '../routes/shared';
import { requireChannelAdmin } from './providers';

const review = z.strictObject({
  id:z.uuid(), outcome:z.enum(['sent','failed']), reference:z.string().trim().min(3).max(128),
});

export const channelHandoffs = [
  route('GET', /^channels\/handoffs$/, ({user}) => transaction(async sql => {
    await requireChannelAdmin(sql,user.id);
    return (await sql.query(
      `SELECT id,channel,address,created_at AS "createdAt",created_at<now()-interval '5 minutes' AS ready
       FROM channel_messages WHERE status='unconfirmed' ORDER BY created_at,id LIMIT 100`)).rows;
  }), 'admin'),
  route('POST', /^channels\/handoffs$/, async ({user,request}) => {
    const {id,outcome,reference} = await readBody(request,review,1024);
    return transaction(async sql => {
      await requireChannelAdmin(sql,user.id);
      const row = await sql.query(
        `UPDATE channel_messages SET status=$2,status_reason='Reviewed against provider records by an administrator.',
          sent_at=CASE WHEN $2='sent' THEN created_at END
         WHERE id=$1 AND status='unconfirmed' AND created_at<now()-interval '5 minutes' RETURNING id`,[id,outcome]);
      if (!row.rowCount) throw new AppError(409,'Wait five minutes after submission or refresh to see the latest decision.');
      await audit(user.id,'channel.confirmed_'+outcome,'channel_message',id,
        'Evidence SHA-256 '+createHash('sha256').update(reference).digest('hex'),sql);
      return {reviewed:true};
    });
  },'admin'),
];
