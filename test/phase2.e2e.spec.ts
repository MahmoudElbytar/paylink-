import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { Database } from '../src/db/database';
import { Payments } from '../src/payments/payments';
import { Worker } from '../src/events/worker';
import { BillerAdapter } from '../src/biller-integration';

const pgTest=process.env.TEST_DATABASE_URL?describe:describe.skip;
pgTest('PayLink API with PostgreSQL migrations',()=>{
  let app:INestApplication,db:Database,payments:Payments,worker:Worker;
  let token:string,admin:string,uid:string;
  let electricity:string,water:string,mobile:string;
  const auth=()=>({Authorization:'Bearer '+token});
  const adminAuth=()=>({Authorization:'Bearer '+admin});
  const http=()=>request(app.getHttpServer());
  const statusAdapter=(status:'paid'|'failed'|'unknown'):BillerAdapter=>({
    inquiry:async()=>35000n,pay:async()=>status,query:async()=>status,
  });
  const key=(suffix:string)=>'unique-'+suffix;
  const send=(serviceId:string,amount:string,suffix:string)=>http().post('/payments').set(auth())
    .set('Idempotency-Key',key(suffix)).send({serviceId,amount,input:'synthetic-123'});
  async function setup(phone:string,password='demo-password') {
    const account=await http().post('/accounts').send({phone,password}).expect(201);
    const login=await http().post('/auth/login').send({phone,password}).expect(201);
    return {id:String(account.body.id),token:String(login.body.token)};
  }
  async function eventDrain(){
    for(let i=0;i<12;i++)await worker.processEvent();
  }
  beforeAll(async()=>{
    process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
    process.env.DEMO_MODE='1';
    const mod=await Test.createTestingModule({imports:[AppModule]}).compile();
    app=mod.createNestApplication();await app.init();
    db=app.get(Database); await db.migrate();
    payments=app.get(Payments);worker=app.get(Worker);
    admin=String((await http().post('/auth/login').send({phone:'demo-admin',password:'paylink-demo-password'}).expect(201)).body.token);
    const billers=await http().get('/billers').expect(200);
    electricity=String(billers.body.find((b:{code:string})=>b.code==='ELECTROCO').service_id);
    water=String(billers.body.find((b:{code:string})=>b.code==='AQUACO').service_id);
    mobile=String(billers.body.find((b:{code:string})=>b.code==='TOPUPNET').service_id);
  });
  beforeEach(async()=>{
    await db.pool.query('TRUNCATE event_queue,payment,settlement_file,notification,audit_log,ledger_entry RESTART IDENTITY CASCADE');
    await db.pool.query("UPDATE config_rule SET value='' WHERE key LIKE 'promotion_%'");
    delete process.env.DEMO_SMS_OUTAGE;
    const a=await setup('test-'+Math.random().toString(16).slice(2));
    token=a.token;uid=a.id;
    await http().post('/wallet/topups').set(auth()).send({amount:'400.00',method:'card'}).expect(201);
    payments.factory.register('ELECTROCO',statusAdapter('paid'));
    payments.factory.register('AQUACO',statusAdapter('failed'));
    payments.factory.register('TOPUPNET',statusAdapter('unknown'));
  });
  afterAll(async()=>{await app?.close();delete process.env.DEMO_MODE;delete process.env.DEMO_SMS_OUTAGE;});
  test('hard case 1: repeated request returns same reference and charges once',async()=>{
    let calls=0;
    payments.factory.register('ELECTROCO',{...statusAdapter('paid'),pay:async()=>{calls++;return 'paid';}});
    const first=await send(electricity,'100.00','retry').expect(201);
    const second=await send(electricity,'100.00','retry').expect(201);
    const conflict=await send(electricity,'20.00','retry').expect(409);
    expect(conflict.body.message).toMatch(/different payment/);
    expect(second.body).toEqual(first.body);
    expect(calls).toBe(1);
    expect((await http().get('/wallet').set(auth())).body).toEqual({available:'297.50',held:'0.00',currency:'EGP'});
    expect((await http().get('/wallet/history').set(auth())).body.filter((l:{entry_type:string})=>l.entry_type==='CHARGE')).toHaveLength(1);
    const missing=await http().get('/payments/nonexistent').set(auth()).expect(404);
    expect(missing.body.message).toContain('not found');
  });
  test('hard case 2: unknown keeps funds held and retries inquiry rather than paying again',async()=>{
    let queries=0;
    payments.factory.register('ELECTROCO',{...statusAdapter('unknown'),query:async()=>{queries++;return 'paid';}});
    const res=await send(electricity,'350.00','slow').expect(201);
    expect(res.body.state).toBe('UNKNOWN');
    expect((await http().get('/wallet').set(auth())).body.held).toBe('352.50');
    expect((await db.pool.query('SELECT attempt FROM retry_job WHERE attempt>0')).rowCount).toBe(3);
    await eventDrain();
    expect((await http().get('/notifications').set(auth())).body[0].reason).toMatch(/funds remain held/);
    await db.pool.query("UPDATE retry_job SET run_at=now() WHERE attempt=1");
    await worker.retry();
    expect(queries).toBe(1);
    expect((await http().get('/payments/'+res.body.reference).set(auth())).body.state).toBe('COMPLETED');
  });
  test('hard case 3: Aqua refusal releases hold and sends reason',async()=>{
    const res=await send(water,'126.00','refusal').expect(201);
    expect(res.body.state).toBe('REFUNDED');
    const lookup=await http().get('/payments/'+res.body.reference).set(auth()).expect(200);
    expect(lookup.body.history.map((x:{to_state:string})=>x.to_state)).toEqual(['INITIATED','FUNDS_HELD','SENT_TO_BILLER','FAILED','REFUNDED']);
    expect((await http().get('/wallet').set(auth())).body.available).toBe('400.00');
    await eventDrain();
    expect((await http().get('/notifications').set(auth())).body).toEqual(expect.arrayContaining([
      expect.objectContaining({channel:'SMS',status:'SENT',reason:expect.stringMatching(/refused/i)}),
      expect.objectContaining({channel:'PUSH',status:'SENT'}),
    ]));
  });
  test('hard case 4: two simultaneous payments never overdraw',async()=>{
    const both=await Promise.all([send(electricity,'350.00','a'),send(electricity,'350.00','b')]);
    expect(both.map(x=>x.body.state).sort()).toEqual(['COMPLETED','REJECTED']);
    expect((await http().get('/wallet').set(auth())).body.available).toBe('47.50');
  });
  test('NFR-1: one hundred concurrent requests cannot overdraw a wallet',async()=>{
    const customer=await setup('parallel-'+Math.random().toString(16).slice(2));
    token=customer.token;
    await http().post('/wallet/topups').set(auth()).send({amount:'102.50',method:'card'}).expect(201);
    const results=await Promise.all(Array.from({length:100},(_,i)=>send(electricity,'100.00','parallel-'+i)));
    expect(results.every(x=>x.status===201)).toBe(true);
    expect(results.filter(x=>x.body.state==='COMPLETED')).toHaveLength(1);
    expect(results.filter(x=>x.body.state==='REJECTED')).toHaveLength(99);
    expect((await http().get('/wallet').set(auth()).expect(200)).body)
      .toEqual({available:'0.00',held:'0.00',currency:'EGP'});
  });
  test('daily limit includes service fees',async()=>{
    await http().post('/wallet/topups').set(auth()).send({amount:'6000.00',method:'card'}).expect(201);
    const first=await send(electricity,'4995.00','daily-first').expect(201);
    expect(first.body.state).toBe('COMPLETED');
    const over=await send(electricity,'5.00','daily-fee').expect(201);
    expect(over.body.state).toBe('REJECTED');
    expect(over.body.reason).toMatch(/daily limit/i);
  });
  test('hard case 5: outage retries SMS 3 times without rolling payment back',async()=>{
    process.env.DEMO_SMS_OUTAGE='1';
    const res=await send(electricity,'100.00','sms').expect(201);
    for(let i=0;i<4;i++){
      await db.pool.query('UPDATE event_queue SET available_at=now() WHERE finished_at IS NULL');
      await worker.processEvent();
    }
    const n=(await http().get('/notifications').set(auth())).body;
    expect(n).toEqual(expect.arrayContaining([expect.objectContaining({channel:'SMS',attempts:4,status:'UNDELIVERED'})]));
    expect((await http().get('/payments/'+res.body.reference).set(auth())).body.state).toBe('COMPLETED');
  });
  test('hard case 6: approved duplicate TopUpNet callback is ignored and logged',async()=>{
    const res=await send(mobile,'100.00','async').expect(201);
    const p={reference:res.body.reference,status:'success'};
    await http().post('/callbacks/topupnet').send(p).expect(401);
    const cb=()=>http().post('/callbacks/topupnet').set('X-Callback-Token','local-demo-callback').send(p).expect(201);
    expect((await cb()).body.state).toBe('COMPLETED');
    expect((await cb()).body.state).toBe('COMPLETED');
    expect((await db.pool.query("SELECT 1 FROM ledger_entry WHERE entry_type='CHARGE'")).rowCount).toBe(1);
    const logs=await http().get('/admin/audit').set(adminAuth()).expect(200);
    expect(logs.body.some((l:{action:string})=>l.action==='CALLBACK_IGNORED')).toBe(true);
  });
  test('hard case 7: settlement flags a locally refunded payment without charging again',async()=>{
    const pay=await send(water,'126.00','settled').expect(201);
    const date=(await db.pool.query("SELECT (now() AT TIME ZONE 'Africa/Cairo')::date::text AS date")).rows[0].date;
    const queued=await http().post('/settlements').set(adminAuth()).send({
      billerCode:'AQUACO',businessDate:date,complete:true,csv:'reference,amount\n'+pay.body.reference+',126.00',
    }).expect(201);
    await eventDrain();
    const report=await http().get('/reconciliation/'+queued.body.fileId).set(adminAuth()).expect(200);
    expect(report.body.diffs).toEqual([expect.objectContaining({kind:'SETTLED_FAILED',biller_reference:pay.body.reference})]);
    expect((await http().get('/wallet').set(auth())).body.available).toBe('400.00');
  });
  test('hard case 8: a newly registered adapter works via catalog configuration',async()=>{
    payments.factory.register('NEWSVC',statusAdapter('paid'));
    const b=await http().post('/admin/billers').set(adminAuth()).send({code:'NEWSVC',name:'New',minAmount:'5',maxAmount:'10000'}).expect(201);
    const s=await http().post('/admin/billers/'+b.body.id+'/services').set(adminAuth()).send({name:'Internet',requiredFields:['account'],feeKind:'TIERED'}).expect(201);
    const inquiry=await http().post('/bills/inquiry').set(auth()).send({serviceId:s.body.id,input:'123'}).expect(201);
    expect(inquiry.body.fee).toBe('4.00');
    expect((await send(String(s.body.id),'100.00','new').expect(201)).body.state).toBe('COMPLETED');
    await http().patch('/admin/billers/'+b.body.id+'/services/'+s.body.id).set(adminAuth())
      .send({name:'Internet',requiredFields:['acct'],feeKind:'TIERED',active:false}).expect(200);
    await send(String(s.body.id),'100.00','disabled').expect(404);
    await http().patch('/admin/billers/'+b.body.id).set(adminAuth())
      .send({name:'New',minAmount:'5',maxAmount:'10000',active:false}).expect(200);
  });
  test('admin config, account controls, promotion, openapi and audit',async()=>{
    await http().get('/me').set(auth()).expect(200);
    await http().get('/').expect(200);
    const schema=(await http().get('/openapi.json').expect(200)).body;
    expect(Object.keys(schema.paths).length).toBeGreaterThanOrEqual(20);
    await http().get('/billers/ELECTROCO').expect(200);
    await http().get('/payments').set(auth()).expect(200);
    await http().get('/admin/config').set(auth()).expect(403);
    await http().get('/admin/config').set(adminAuth()).expect(200);
    await http().patch('/admin/config/promotion_biller').set(adminAuth()).send({value:'ELECTROCO'}).expect(200);
    await http().patch('/admin/config/promotion_start').set(adminAuth()).send({value:'2000-01-01'}).expect(200);
    await http().patch('/admin/config/promotion_end').set(adminAuth()).send({value:'2099-01-01'}).expect(200);
    expect((await send(electricity,'5.00','promotion').expect(201)).body.fee).toBe('0.00');
    await http().post('/admin/accounts/'+uid+'/verify').set(adminAuth()).expect(201);
    await http().post('/admin/accounts/'+uid+'/block').set(adminAuth()).expect(201);
    expect((await send(electricity,'50.00','block').expect(201)).body.state).toBe('REJECTED');
    await http().post('/admin/accounts/'+uid+'/unblock').set(adminAuth()).expect(201);
    expect((await send(electricity,'1.00','minimum').expect(201)).body.reason).toMatch(/allowed/);
    await http().get('/reconciliation').set(adminAuth()).expect(200);
  });
  test('credits agent commission, enforces wallet scope and logs every ledger write',async()=>{
    const agent=await setup('agent-'+Math.random().toString(16).slice(2));
    await http().patch('/admin/accounts/'+agent.id+'/role').set(adminAuth()).send({role:'AGENT'}).expect(200);
    const agentAuth={Authorization:'Bearer '+agent.token};
    await http().post('/wallet/topups').set(agentAuth).send({method:'cash',amount:'10',accountId:uid}).expect(201);
    await http().post('/payments').set(agentAuth).set('Idempotency-Key','agent-p')
      .send({accountId:uid,serviceId:electricity,amount:'100.00',input:'meter'}).expect(201);
    expect((await http().get('/wallet').set(agentAuth).expect(200)).body.available).toBe('1.00');
    const {rows:[counts]}=await db.pool.query("SELECT (SELECT count(*) FROM ledger_entry) l,(SELECT count(*) FROM audit_log WHERE action LIKE 'LEDGER_%') a");
    expect(counts.l).toBe(counts.a);
  });
  test('TDD future settlement date is rejected before queueing',async()=>{
    const r=await http().post('/settlements').set(adminAuth()).send({
      billerCode:'ELECTROCO',businessDate:'2099-12-18',complete:true,csv:'reference,amount',
    });
    expect(r.status).toBe(400);
    expect(r.body.message).toContain('cannot be in the future');
  });
  test('TDD refusal response includes the human-readable reason',async()=>{
    payments.factory.register('AQUACO',{...statusAdapter('failed'),refusalReason:'AquaCo explicitly refused the bill'});
    const res=await send(water,'126.00','reason').expect(201);
    expect(res.body).toMatchObject({state:'REFUNDED',reason:'AquaCo explicitly refused the bill'});
  });
  test('TDD exhausted retries with confirmed absent settlement explain the released hold',async()=>{
    payments.factory.register('ELECTROCO',statusAdapter('unknown'));
    const pay=await send(electricity,'35.00','absent').expect(201);
    await db.pool.query("UPDATE retry_job SET status='DONE' WHERE attempt>0");
    const date=(await db.pool.query("SELECT (now() AT TIME ZONE 'Africa/Cairo')::date::text AS date")).rows[0].date;
    await http().post('/settlements').set(adminAuth()).send({
      billerCode:'ELECTROCO',businessDate:date,complete:true,csv:'reference,amount',
    }).expect(201);
    await eventDrain();
    const lookup=(await http().get('/payments/'+pay.body.reference).set(auth()).expect(200)).body;
    expect(lookup.state).toBe('REFUNDED');
    expect(lookup.history.find((x:{to_state:string})=>x.to_state==='FAILED').reason)
      .toBe('Absent from complete settlement after all biller re-queries');
    expect((await http().get('/wallet').set(auth())).body.held).toBe('0.00');
  });
});
