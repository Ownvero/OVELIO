import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { db } from '../../src/server/db';
import { acceptCompletion, ownveroRankPayload } from '../../src/server/ownvero';
import { serverEventsBody } from '../../src/server/analytics-events';
import { verifyHookRequest } from '../../src/server/journeys/hooks';

delete process.env.DATABASE_URL;
delete process.env.OWNVERO_CRM_DEV_PREVIEW;
delete process.env.VERCEL;
process.env.OWNVERO_CRM_EMBEDDED_DB='true';
after(() => db.close());

test('H04-31 Ownvero Sign receipt binds raw bytes, clock, owner, delivery and exact completed file reference',async () => {
  const key = Buffer.alloc(32,9), id='msg_'+randomUUID().replaceAll('-','');
  const envelope = 'env_abc123';
  const timestamp = new Date().toISOString();
  const now = Math.floor(Date.now()/1000);
  const raw = Buffer.from(JSON.stringify({type:'envelope.completed',timestamp,data:{
    owner:{id:'one',name:'One',email:'owner@example.test'},
    envelope:{object:'envelope',id:envelope,status:'completed',completedAt:timestamp,files:{signed:'/api/v1/envelopes/'+envelope+'/files/signed'}},
  }}));
  const headers = (t:number, data=raw) => new Headers({'webhook-id':id,'webhook-timestamp':String(t),
    'webhook-signature':'v1,old v1,'+createHmac('sha256',key).update(id+'.'+t+'.').update(data).digest('base64')});
  process.env.OWNVERO_SIGN_WEBHOOK_SECRET='whsec_'+key.toString('base64');
  process.env.OWNVERO_SIGN_OWNER_ID='one';
  await assert.rejects(acceptCompletion(headers(now-301),raw));
  await assert.rejects(acceptCompletion(headers(now),Buffer.concat([raw,Buffer.from(' ')])));
  process.env.OWNVERO_SIGN_OWNER_ID='two';
  await assert.rejects(acceptCompletion(headers(now),raw));
  process.env.OWNVERO_SIGN_OWNER_ID='one';
  const altered = Buffer.from(raw.toString().replace('/files/signed','/files/other'));
  await assert.rejects(acceptCompletion(headers(now,altered),altered));
  const results = await Promise.all([0,1].map(() => acceptCompletion(headers(now),raw)));
  assert.deepEqual(results.map(r=>r.duplicate).sort(),[false,true]);
  const conflict = Buffer.concat([raw,Buffer.from(' ')]);
  await assert.rejects(acceptCompletion(headers(now,conflict), conflict), /different/);
  const saved = await db.query('SELECT * FROM signing_receipts');
  assert.equal(saved.rows.length,1);
  assert.ok(!JSON.stringify(saved.rows).includes('owner@example'));
  delete process.env.OWNVERO_SIGN_WEBHOOK_SECRET;
  await assert.rejects(acceptCompletion(headers(now),raw));
});

test('G06-31 Ownvero Rank pence conversion keeps approved landing path and strips tracking and private identifiers', () => {
  const payment = { id:randomUUID(),amount:'12.34',currency:'GBP',email:'test@example.test' };
  const data=ownveroRankPayload(payment,'https://example.test/s/offer?email=secret#form');
  assert.deepEqual(data,{eventType:'conversion',externalRef:'payment:'+payment.id,landingUrl:'https://example.test/s/offer',valuePence:1234});
  assert.throws(()=>ownveroRankPayload({...payment,currency:'EUR'},data.landingUrl));
  assert.throws(()=>ownveroRankPayload({...payment,amount:'0.005'},data.landingUrl));
});

test('H04-32 CAP eventRequest envelopes fit the existing analytics and signed lead hook contracts',()=>{
  const id=randomUUID();
  const input=serverEventsBody.parse({events:[{websiteId:randomUUID(),name:'contact.converted',url:'/ownvero/contact',
    timestamp:new Date().toISOString(),idempotencyKey:id,distinctId:randomUUID(),data:{}}]});
  assert.equal(input[0].idempotencyKey,id);
  const raw=JSON.stringify({email:'fixture@example.test',firstName:'Test',lastName:'User',ownveroId:randomUUID()});
  const secret=randomUUID();
  const h = new Headers({'Idempotency-Key':id,'X-Ownvero-CRM-Signature':'sha256='+createHmac('sha256',secret).update(raw).digest('hex')});
  assert.ok(verifyHookRequest(raw,h,secret));
  assert.ok(!verifyHookRequest(raw+' ',h,secret));
});

test('H04-33 Ownvero Sign throttles the client before reading receipt bytes', async () => {
  const { POST } = await import('../../src/app/api/public/v1/ownvero-sign/route');
  const { hashIp } = await import('../../src/server/sites/public');
  const ip = '192.0.2.48';
  const request = new Request('https://example.test/api/public/v1/ownvero-sign', {
    method: 'POST', headers: { 'x-ownvero-crm-client-ip': ip }, body: 'unread',
  });
  // Cover both sides of a minute boundary without depending on the host clock.
  await db.query(`INSERT INTO rate_limits (bucket,window_start,count)
    SELECT $1,date_bin(interval '60 seconds',now(),'2000-01-01'::timestamptz)+n*interval '1 minute',120
    FROM generate_series(0,1) AS n`, ['public:ownvero-sign-ip:' + hashIp(ip)]);
  assert.equal((await POST(request)).status, 429);
  assert.equal(request.bodyUsed, false);
});
