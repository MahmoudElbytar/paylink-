const routeData=[
 ['get','/','Service info','public',''],['get','/health','Health and database status','public',''],
 ['post','/accounts','Register basic account','public','phone password'],
 ['post','/auth/login','Get session token','public','phone password'],
 ['get','/me','Read current account','',''],['get','/wallet','Read available and held amounts','',''],
 ['get','/wallet/history','Read wallet ledger','',''],['post','/wallet/topups','Simulate funding the wallet','','amount method ?accountId'],
 ['get','/billers','List active billers and services','public',''],['get','/billers/{code}','List services for one biller','public',''],
 ['post','/bills/inquiry','Get bill amount, fee and total','','serviceId input ?amount'],
 ['post','/payments','Pay from wallet (uses Idempotency-Key)','','serviceId input amount ?accountId'],
 ['get','/payments','List own payments','',''],['get','/payments/{ref}','Read payment and state history','',''],
 ['post','/callbacks/topupnet','Receive authorized TopUpNet callback','callback','reference status'],
 ['get','/notifications','List simulated deliveries and retry attempts','',''],
 ['post','/admin/billers','Create biller (admin)','','code name minAmount maxAmount'],
 ['patch','/admin/billers/{id}','Update or disable biller (admin)','','name minAmount maxAmount ?active'],
 ['post','/admin/billers/{id}/services','Create biller service (admin)','','name requiredFields feeKind'],
 ['patch','/admin/billers/{id}/services/{sid}','Update or disable biller service (admin)','','name requiredFields feeKind ?active'],
 ['get','/admin/config','Read fee and limit rules (admin)','',''],['patch','/admin/config/{key}','Edit configuration (admin)','','value'],
 ['post','/admin/accounts/{id}/verify','Verify customer (support/admin)','',''],
 ['post','/admin/accounts/{id}/block','Block account (support/admin)','',''],['post','/admin/accounts/{id}/unblock','Unblock account (support/admin)','',''],
 ['patch','/admin/accounts/{id}/role','Assign role (admin)','','role'],
 ['post','/settlements','Queue final CSV settlement (support/admin)','','billerCode businessDate csv complete'],
 ['get','/reconciliation','List reconciliation reports (support/admin)','',''],
 ['get','/reconciliation/{id}','Read one reconciliation report (support/admin)','',''],
 ['get','/admin/audit','Read audit records (support/admin)','',''],
];
const paths:Record<string,Record<string,unknown>>={};
for(const [method,path,summary,access,body] of routeData){
  const parameters:Array<Record<string,unknown>>=[...path.matchAll(/\{([^}]+)\}/g)].map(m=>({name:m[1],in:'path',required:true,schema:{type:'string'}}));
  if(path==='/payments' && method==='post')parameters.push({name:'Idempotency-Key',in:'header',required:true,schema:{type:'string',maxLength:120}});
  const fields=body?body.split(' '):[];
  const properties=Object.fromEntries(fields.map(f=>{
    const k=f.replace(/^\?/,'');
    const schema=k==='requiredFields'?{type:'array',items:{type:'string'}}:['active','complete'].includes(k)?{type:'boolean'}
      :['amount','minAmount','maxAmount'].includes(k)?{type:'string',pattern:'^\\d+(\\.\\d{1,2})?$',example:'350.00'}:{type:'string'};
    return [k,schema];
  }));
  paths[path]??={};
  paths[path][method]={summary,parameters,security:access==='public'?[]:access==='callback'?[{callbackToken:[]}]:[{bearer:[]}],
    ...(fields.length?{requestBody:{required:true,content:{'application/json':{schema:{type:'object',properties,required:fields.filter(f=>!f.startsWith('?'))}}}}}:{}),
    responses:{[method==='post'?'201':'200']:{description:'Successful response'},'400':{description:'Invalid request'},
      '401':{description:'Authentication required or invalid signature'},'403':{description:'Role lacks permission'},
      '404':{description:'Resource not found'},'409':{description:'Conflicting request'}}};
}
export const openapi={openapi:'3.0.3',info:{title:'PayLink API',version:'2.0.0'},paths,components:{securitySchemes:{
  bearer:{type:'http',scheme:'bearer'},callbackToken:{type:'apiKey',name:'X-Callback-Token',in:'header'}}}};
