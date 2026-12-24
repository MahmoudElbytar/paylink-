// Run only against a disposable classroom stack (creates synthetic records).
const {strict: assert} = require('node:assert');
const root=process.env.PAYLINK_SMOKE_URL ?? 'http://127.0.0.1:3000';
let token;
async function send(method,path,body,headers={}){
  const res=await fetch(root+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...headers},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const raw=await res.text();
  assert(res.ok,method+' '+path+' returned '+res.status+' '+raw);
  return JSON.parse(raw);
}
const get=(path)=>send('GET',path);
const post=(path,body,headers)=>send('POST',path,body,headers);
function cairoDate(daysAgo=0){
  const date=new Date(new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit',
  }).format(new Date())+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()-daysAgo);
  return date.toISOString().slice(0,10);
}
async function uploadSettlement(reference){
  for(let daysAgo=0;daysAgo<3650;daysAgo++){
    const businessDate=cairoDate(daysAgo);
    const res=await fetch(root+'/settlements',{method:'POST',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({billerCode:'AQUACO',businessDate,complete:true,
        csv:'reference,amount\n'+reference+',125.01'}),
      signal:AbortSignal.timeout(12000)});
    const raw=await res.text();
    if(res.status===409) continue;
    assert(res.ok,'POST /settlements returned '+res.status+' '+raw);
    return JSON.parse(raw);
  }
  throw new Error('No unused settlement date found in the last ten years');
}
async function run(){
  const health=await get('/health'); assert.equal(health.db,'up');
  const spec=await get('/openapi.json'); assert(Object.keys(spec.paths).length>=20);
  const auth={phone:'ci-smoke-'+Date.now(),password:'synthetic-smoke-only'};
  await post('/accounts',auth);
  token=(await post('/auth/login',auth)).token; assert(token);
  await post('/wallet/topups',{method:'card',amount:'500.00'});
  const catalog=await get('/billers');
  const service=(code)=>catalog.find(x=>x.code===code).service_id;
  const id=service('ELECTROCO');
  const bill=await post('/bills/inquiry',{serviceId:id,input:'1234'});
  assert.equal(bill.amount,'350.00'); assert.equal(bill.fee,'2.50'); assert.equal(bill.total,'352.50');
  const first=await post('/payments',{serviceId:id,input:'1234',amount:'350.00'},{'Idempotency-Key':'once-001'});
  assert.equal(first.state,'COMPLETED'); assert(first.reference);
  const again=await post('/payments',{serviceId:id,input:'1234',amount:'350.00'},{'Idempotency-Key':'once-001'});
  assert.equal(again.reference,first.reference);
  if(process.env.PAYLINK_ELECTRO_ONLY==='1'){
    console.log('Resilience smoke passed: ElectroCo inquiry/payment/idempotency succeeded while other billers were unavailable.');
    return;
  }
  const refusal=await post('/payments',{serviceId:service('AQUACO'),input:'1234',amount:'125.01'},{'Idempotency-Key':'refuse-001'});
  assert.equal(refusal.state,'REFUNDED');
  const refunded=await get('/payments/'+refusal.reference);
  assert.deepEqual(refunded.history.map(x=>x.to_state),['INITIATED','FUNDS_HELD','SENT_TO_BILLER','FAILED','REFUNDED']);
  const pending=await post('/payments',{serviceId:service('TOPUPNET'),input:'01022223333',amount:'10.00'},{'Idempotency-Key':'topup-001'});
  assert.equal(pending.state,'UNKNOWN');
  let done;
  for(let i=0;i<30;i++){
    done=await get('/payments/'+pending.reference);
    if(done.state==='COMPLETED') break;
    await new Promise(r=>setTimeout(r,150));
  }
  assert.equal(done.state,'COMPLETED');
  let notified;
  for(let i=0;i<30;i++){
    notified=(await get('/notifications')).filter(n=>n.reference===first.reference && n.status==='SENT');
    if(notified.length===2) break;
    await new Promise(r=>setTimeout(r,150));
  }
  assert.deepEqual(notified.map(n=>n.channel).sort(),['PUSH','SMS']);
  token=(await post('/auth/login',{phone:'demo-admin',password:'paylink-demo-password'})).token;
  const {fileId}=await uploadSettlement(refusal.reference);
  let report;
  for(let i=0;i<30;i++){
    report=await get('/reconciliation/'+fileId);
    if(report.report_id) break;
    await new Promise(r=>setTimeout(r,150));
  }
  assert(report.report_id);
  assert(report.diffs.some(d=>d.kind==='SETTLED_FAILED' && d.biller_reference===refusal.reference));
  console.log('HTTP smoke passed: health/OpenAPI, payment/idempotency, refund, async callback, notifications and reconciliation worker.');
}
run().catch(e=>{console.error(e);process.exit(1)});
