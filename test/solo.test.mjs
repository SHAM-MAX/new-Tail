import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createHmac} from 'node:crypto'
Object.assign(process.env,{DB_PATH:':memory:',SINGLE_TAILOR:'true',BOOTSTRAP_EMAIL:'owner@local.test',
 WHATSAPP_APP_SECRET:'meta-test',WHATSAPP_VERIFY_TOKEN:'verify-test',WHATSAPP_PHONE_ID:'123',
 RAZORPAY_KEY_ID:'rzp_test_x',RAZORPAY_KEY_SECRET:'api-test',RAZORPAY_WEBHOOK_SECRET:'payment-test'})
const {http}=await import('../server.mjs')
const {db,hash}=await import('../db.mjs')
const {day}=await import('../model.mjs')
const password='Integration!123'
const digest=hash(password)
db.prepare("INSERT INTO users (role,email,password) VALUES ('super',?,?),('super',?,?)").run('owner@local.test',digest,'other@local.test',digest)

test('single tailor sign-in, imports, and verified UPI receipts',async()=>{
 const listener=http.listen(0,'127.0.0.1')
 await once(listener,'listening')
 const base='http://127.0.0.1:'+listener.address().port
 const originalFetch=globalThis.fetch
 let providerRef, auth
 globalThis.fetch=async(url,options)=>{
  if(url!=='https://api.razorpay.com/v1/payment_links')return originalFetch(url,options)
  const req=JSON.parse(options.body)
  assert.equal(req.upi_link,true)
  assert.deepEqual(req.notify,{sms:false,email:false})
  providerRef=req.reference_id
  return Response.json({id:'plink_demo',short_url:'https://rzp.io/test',amount:req.amount,reference_id:providerRef})
 }
 try{
  async function call(path,{body,expected=200,headers={},type='application/json'}={}){
   const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...auth,...headers,'Content-Type':type},body:typeof body==='string'?body:JSON.stringify(body)})
   const result=await response.text()
   assert.equal(response.status,expected,path+' '+result)
   return response.headers.get('content-type')?.includes('application/json')?JSON.parse(result):result
  }
  const login=email=>({body:{email,password}})
  await call('/api/login',{...login('other@local.test'),expected:401})
  const {token,user}=await call('/api/login',login('owner@local.test'))
  auth={Authorization:'Bearer '+token}
  assert.equal(user.role,'owner')
  assert.equal((await call('/api/session')).single,true)
  await call('/api/users',{body:{role:'tailor'},expected:403})
  const csv=await call('/api/customers/import',{type:'text/csv',body:'name,phone\n"Nair, Asha",9876543210\nDuplicate,+919876543210\n'})
  assert.deepEqual(csv,{added:1,skipped:1})
  assert.equal(await call('/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-test&hub.challenge=1234'),'1234')
  function signed(path,value,key,header,prefix='',expected=200){
   const body=JSON.stringify(value)
   const signature=prefix+createHmac('sha256',key).update(body).digest('hex')
   return call('/webhooks/'+path,{body,headers:{[header]:signature},expected})
  }
  const event={entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'123'},messages:[{from:'919123456789'}],contacts:[{wa_id:'919123456789',profile:{name:'Maya'}}]}}]}]}
  await signed('whatsapp',event,'wrong','X-Hub-Signature-256','sha256=',403)
  for(let i=0;i<2;i++)await signed('whatsapp',event,'meta-test','X-Hub-Signature-256','sha256=')
  const customers=(await call('/api/records/customers')).rows
  assert.equal(customers.length,2)
  assert.equal(customers[0].source,'WhatsApp')
  const order=await call('/api/records/orders',{body:{customer:customers[0].id,garment:'Shirt',fabric:'Cotton',quantity:1,price:900,due:day(2)},expected:201})
  await call('/api/records/progress',{body:{order:order.id,status:'Stitching',notes:'Started'},expected:201})
  const url='/api/orders/'+order.id+'/payment-link'
  const link=await call(url,{body:{},expected:201})
  assert.equal((await call(url,{body:{},expected:201})).url,link.url)
  const receipt={event:'payment_link.paid',payload:{payment_link:{entity:{id:'plink_demo',reference_id:providerRef,status:'paid',amount_paid:90000}},payment:{entity:{id:'pay_demo',status:'captured',method:'upi',currency:'INR',amount:90000}}}}
  await signed('razorpay',receipt,'wrong','X-Razorpay-Signature','',403)
  for(let i=0;i<2;i++)await signed('razorpay',receipt,'payment-test','X-Razorpay-Signature')
  const payments=(await call('/api/records/payments')).rows
  assert.equal(payments.length,1)
  assert.equal(payments[0].amount,90000)
  const dashboard=await call('/api/dashboard')
  assert.equal(dashboard.paymentSummary.verifiedUpi,90000)
  assert.equal(dashboard.outstanding,0)
 }finally{
  globalThis.fetch=originalFetch
  listener.close()
  await once(listener,'close')
  db.close()
 }
})
