import express from 'express'
import jwt from 'jsonwebtoken'
import {randomBytes,randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {S3Client,PutObjectCommand,GetObjectCommand} from '@aws-sdk/client-s3'
import {getSignedUrl} from '@aws-sdk/s3-request-presigner'
import {db,hash,verify,read,list,track,audit,transaction} from './db.mjs'
import {roles,schemas,workflow,rupees} from './model.mjs'
import {save,visible,overview,code,paid,stock,fail,schedule} from './business.mjs'
import {assist,insights,llmReady} from './intelligence.mjs'
import {report,sendReport} from './reports.mjs'
import {soloAccount} from './solo.mjs'
import {importCsv,whatsappReady,razorpayReady,whatsappHook,razorpayHook,createPaymentLink} from './integrations.mjs'
const single=process.env.SINGLE_TAILOR==='true'
const secret=process.env.JWT_SECRET||randomBytes(48).toString('hex')
if(process.env.NODE_ENV==='production'&&(!process.env.JWT_SECRET||secret.length<32))throw new Error('Set JWT_SECRET to at least 32 characters.')
const s3=process.env.S3_BUCKET&&new S3Client({region:process.env.AWS_REGION||'us-east-1',endpoint:process.env.S3_ENDPOINT||undefined,forcePathStyle:!!process.env.S3_ENDPOINT})
const whatsapp=Boolean(process.env.WHATSAPP_API_VERSION&&process.env.WHATSAPP_PHONE_ID&&process.env.WHATSAPP_TOKEN&&process.env.WHATSAPP_TEMPLATE)
const http=express()
http.disable('x-powered-by')
http.use((req,res,next)=>{
 res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self' https:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"})
 if(req.path.startsWith('/api/'))res.set('Cache-Control','no-store')
 next()
})
http.get('/webhooks/whatsapp',(req,res)=>{
 if(!whatsappReady()||req.query['hub.mode']!=='subscribe'||req.query['hub.verify_token']!==process.env.WHATSAPP_VERIFY_TOKEN||!/^\d+$/.test(req.query['hub.challenge']))fail('Webhook verification failed.',403)
 res.type('text/plain').send(req.query['hub.challenge'])
})
const webhookBody=express.raw({type:'application/json',limit:'1mb',inflate:false})
http.post('/webhooks/whatsapp',webhookBody,(req,res)=>{
 if(!Buffer.isBuffer(req.body))fail('Expected JSON.')
 whatsappHook(req.body,req.get('X-Hub-Signature-256'))
 res.sendStatus(200)
})
http.post('/webhooks/razorpay',webhookBody,(req,res)=>{
 if(!Buffer.isBuffer(req.body))fail('Expected JSON.')
 razorpayHook(req.body,req.get('X-Razorpay-Signature'))
 res.sendStatus(200)
})
http.use(express.json({limit:'64kb'}))
http.get('/healthz',(req,res)=>{
 db.prepare('SELECT 1 FROM migrations LIMIT 1').get()
 res.set('Cache-Control','no-store').json({status:'ok'})
})
const auth=(req,res,next)=>{
 try{
  const token=req.get('Authorization')?.match(/^Bearer (\S+)$/)?.[1]
  req.user=soloAccount(db.prepare('SELECT id,tenant,role,email FROM users WHERE id=?').get(Number(jwt.verify(token,secret,{algorithms:['HS256'],issuer:'tailor-desk'}).sub)))
 }catch{}
 if(!req.user)fail('Sign in to continue.',401)
 next()
}
const role=(...allowed)=>(req,res,next)=>{
 if(!allowed.includes(req.user.role))fail('Permission denied.',403)
 next()
}
const failures=new Map()
http.post('/api/login',(req,res)=>{
 const {email,password}=req.body||{}
 if(typeof email!=='string'||typeof password!=='string'||email.length>254||password.length>256)fail('Invalid sign-in details.',401)
 const now=Date.now()
 for(const [key,value] of failures)if(value.until<=now)failures.delete(key)
 const key=req.ip
 const attempt=failures.get(key)||{count:0,until:now+15*60*1000}
 if(attempt.count>=15)fail('Too many attempts. Try again later.',429)
 const row=db.prepare('SELECT * FROM users WHERE email=?').get(email.trim().toLowerCase())
 if(!row||!verify(password,row.password)){
  if(failures.size<10000||failures.has(key)){attempt.count++;failures.set(key,attempt)}
  fail('Invalid sign-in details.',401)
 }
 failures.delete(key)
 const {password:ignored,...account}=row
 const user=soloAccount(account)
 if(!user)fail('Invalid sign-in details.',401)
 res.json({user,token:jwt.sign({},secret,{algorithm:'HS256',issuer:'tailor-desk',subject:String(user.id),expiresIn:'8h'})})
})
http.get('/api/track/:token',(req,res)=>{
 const order=/^[\w-]{32}$/.test(req.params.token)&&track(req.params.token)
 if(!order)fail('Tracking link unavailable.',404)
 res.json({order:code(order.id),garment:order.garment,status:order.status,due:order.due})
})
http.use('/api',auth)
http.get('/api/session',(req,res)=>{
 const tenant=req.user.tenant&&db.prepare('SELECT name FROM shops WHERE id=?').get(req.user.tenant)
 res.json({user:req.user,shop:tenant?.name,single,schemas,workflow:single?{...workflow,Booked:['Stitching','Cancelled']}:workflow,integrations:{llm:llmReady(),whatsapp,incomingWhatsApp:whatsappReady(),razorpay:razorpayReady(),s3:!!s3}})
})
http.get('/api/shops',role('super'),(req,res)=>res.json(db.prepare('SELECT * FROM shops ORDER BY id').all()))
http.post('/api/shops',role('super'),(req,res)=>{
 const {name}=req.body||{}
 if(typeof name!=='string'||!name.trim()||name.length>150)fail('Enter a shop name.')
 const id=transaction(()=>{
  const id=Number(db.prepare('INSERT INTO shops(name) VALUES (?)').run(name.trim()).lastInsertRowid)
  audit(id,req.user.id,'create','shops/'+id)
  return id
 })
 res.status(201).json({id})
})
http.get('/api/users',role('owner','super'),(req,res)=>res.json(
 req.user.role==='super'?db.prepare("SELECT id,tenant,role,email FROM users WHERE role<>'super'").all():
 db.prepare('SELECT id,tenant,role,email FROM users WHERE tenant=?').all(req.user.tenant)))
http.post('/api/users',role('owner','super'),(req,res)=>{
 const {email,password,role:targetRole,tenant:targetTenant}=req.body||{}
 const tenant=req.user.tenant||Number(targetTenant)
 if(single)fail('This workspace has one tailor account.',403)
 if(!roles.includes(targetRole)||(req.user.role==='owner'&&targetRole==='owner')||!db.prepare('SELECT 1 FROM shops WHERE id=?').get(tenant))fail('Invalid shop or role.')
 if(typeof email!=='string'||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof password!=='string'||password.length<12||password.length>256)fail('Enter a valid email and password of at least 12 characters.')
 const normalized=email.toLowerCase()
 if(targetRole!=='owner'&&!list(tenant,targetRole==='tailor'?'employees':'customers').some(r=>r.email===normalized))fail('Create the matching profile with this email first.')
 const digest=hash(password)
 const id=transaction(()=>{
  if(db.prepare('SELECT 1 FROM users WHERE email=?').get(normalized))fail('This login already exists.',409)
  const id=Number(db.prepare('INSERT INTO users (tenant,role,email,password) VALUES (?,?,?,?)').run(tenant,targetRole,normalized,digest).lastInsertRowid)
  audit(tenant,req.user.id,'create','users/'+id)
  return id
 })
 res.status(201).json({id})
})
http.post('/api/customers/import',role('owner'),express.text({type:'text/csv',limit:'256kb'}),(req,res)=>res.json(importCsv(req.user,req.body)))
http.post('/api/orders/:id/payment-link',role('owner'),async(req,res)=>res.status(201).json(await createPaymentLink(req.user,Number(req.params.id))))
http.get('/api/dashboard',role('owner'),(req,res)=>{
 const {tenant}=req.user
 const data=overview(tenant)
 const payments=list(tenant,'payments')
 const net=rows=>rows.reduce((sum,p)=>sum+(p.kind==='Refund'?-p.amount:p.amount),0)
 const links=list(tenant,'paymentLinks')
 res.json({...data,paymentSummary:{verifiedUpi:net(payments.filter(p=>p.source==='Razorpay')),manualGpay:net(payments.filter(p=>p.method==='Google Pay')),pending:links.filter(l=>l.status==='pending'&&l.expires>Date.now()/1000).length,review:links.filter(l=>l.status==='review').length}})
})
http.get('/api/insights',role('owner'),(req,res)=>res.json(insights(req.user.tenant,req.query.order)))
http.post('/api/assistant',role('owner'),async(req,res)=>res.json(await assist(req.user.tenant,req.body||{})))
http.get('/api/audit',role('owner','super'),(req,res)=>{
 res.json(req.user.role==='super'?db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 200').all():db.prepare('SELECT * FROM audit WHERE tenant=? ORDER BY id DESC LIMIT 200').all(req.user.tenant))
})
http.get('/api/notifications',role('owner'),(req,res)=>res.json(db.prepare('SELECT id,message,created,sent,phone IS NOT NULL AS external FROM notifications WHERE tenant=? ORDER BY id DESC LIMIT 100').all(req.user.tenant)))
http.post('/api/notifications/refresh',role('owner'),(req,res)=>{schedule(req.user.tenant);res.json({ok:true})})
http.get('/api/reports/:kind',role('owner'),async(req,res)=>{
 const {kind}=req.params
 const {from,to,format}=req.query
 await sendReport(res,'Tailor Desk - '+kind,format,report(req.user.tenant,kind,from,to))
})
http.get('/api/invoice/:id',role('owner','customer'),async(req,res)=>{
 const {tenant}=req.user
 const order=visible(req.user,'orders').find(o=>o.id===Number(req.params.id))
 if(!order)fail('Order unavailable.',404)
 const received=paid(tenant,order.id)
 const customer=read(tenant,'customers',order.customer)
 await sendReport(res,'Invoice '+code(order.id),'pdf',[{Customer:customer.name,Garment:order.garment,Quantity:order.quantity,Status:order.status,Due:order.due,'Total INR':rupees(order.price),'Net paid INR':rupees(received),'Balance INR':rupees(order.status==='Cancelled'?0:order.price-received)}])
})
http.post('/api/assets',role('owner'),express.raw({limit:'8mb',type:['image/jpeg','image/png','image/webp']}),async(req,res)=>{
 if(!s3)fail('Configure S3 storage to upload images.',503)
 const type=req.get('Content-Type')
 const image=Buffer.isBuffer(req.body)&&req.body
 const signature=type==='image/jpeg'?image?.subarray?.(0,3).toString('hex')==='ffd8ff':type==='image/png'?image?.subarray?.(0,8).toString('hex')==='89504e470d0a1a0a':type==='image/webp'&&image?.subarray?.(0,4).toString()==='RIFF'&&image.subarray(8,12).toString()==='WEBP'
 if(!signature)fail('Upload a JPEG, PNG, or WebP image.')
 const key='shops/'+req.user.tenant+'/'+randomUUID()
 await s3.send(new PutObjectCommand({Bucket:process.env.S3_BUCKET,Key:key,Body:image,ContentType:type}),{abortSignal:AbortSignal.timeout(20000)})
 res.status(201).json({key})
})
http.get('/api/design/:id',role('owner','tailor','customer'),async(req,res)=>{
 const order=visible(req.user,'orders').find(o=>o.id===Number(req.params.id))
 if(!order?.design)fail('Design unavailable.',404)
 if(/^https:\/\//i.test(order.design))return res.json({url:order.design})
 if(!s3)fail('Storage is unavailable.',503)
 res.json({url:await getSignedUrl(s3,new GetObjectCommand({Bucket:process.env.S3_BUCKET,Key:order.design}),{expiresIn:120})})
})
const modules=role('owner','tailor','customer')
http.get('/api/records/:kind',modules,(req,res)=>{
 const {kind}=req.params
 if(!Object.hasOwn(schemas,kind))fail('Module unavailable.',404)
 let rows=visible(req.user,kind)
 if(kind==='orders'&&req.user.role!=='tailor')rows=rows.map(o=>{
  const received=paid(req.user.tenant,o.id)
  return {...o,paid:received,paymentStatus:o.status==='Cancelled'?'Cancelled':received>=o.price?'Paid':received?'Part paid':'Unpaid'}
 })
 if(kind==='inventory')rows=rows.map(m=>({...m,onHand:stock(req.user.tenant,m.id)}))
 const q=String(req.query.q||'').toLowerCase()
 if(q)rows=rows.filter(r=>Object.values(r).some(v=>typeof v==='string'&&v.toLowerCase().includes(q))||(kind==='orders'&&code(r.id).toLowerCase().includes(q)))
 if(req.query.status)rows=rows.filter(r=>r.status===req.query.status)
 const page=Math.max(1,Math.min(1000000,parseInt(req.query.page)||1)),size=Math.min(100,Math.max(1,parseInt(req.query.size)||20))
 res.json({rows:rows.slice((page-1)*size,page*size),total:rows.length,page,size})
})
http.get('/api/lookup/:kind',modules,(req,res)=>{
 const {kind}=req.params
 if(!Object.hasOwn(schemas,kind))fail('Module unavailable.',404)
 res.json(visible(req.user,kind).map(r=>({id:r.id,label:r.name||(kind==='orders'?code(r.id)+' · '+r.garment:kind==='measurements'?'Version '+r.version+' · #'+r.id:'#'+r.id),...(kind==='templates'?{fields:r.fields,unit:r.unit}:{}),...(kind==='orders'?{status:r.status}:{}),...(kind==='measurements'?{customer:r.customer}:{})})))
})
http.post('/api/records/:kind',modules,(req,res)=>res.status(201).json(save(req.user,req.params.kind,req.body||{})))
http.put('/api/records/:kind/:id',modules,(req,res)=>res.json(save(req.user,req.params.kind,req.body||{},Number(req.params.id)||fail('Invalid record.'))))
http.use('/api',(req,res)=>res.status(404).json({error:'Endpoint unavailable.'}))
const publicDir=fileURLToPath(new URL('./public/',import.meta.url))
http.get('/track/:token',(req,res)=>res.sendFile('index.html',{root:publicDir}))
http.use(express.static(publicDir))
http.use((error,req,res,next)=>{
 if(res.headersSent)return next(error)
 const status=Number.isInteger(error.status)&&error.status>=400&&error.status<=599?error.status:500
 if(status===500)console.error(error)
 res.status(status).json({error:status===500?'Unexpected server error.':error.message})
})
let dispatching=false
async function tick(){
 if(dispatching)return
 dispatching=true
 try{
  for(const {id} of db.prepare('SELECT id FROM shops').all())schedule(id)
  if(!whatsapp)return
  for(const n of db.prepare('SELECT * FROM notifications WHERE phone IS NOT NULL AND sent IS NULL ORDER BY id LIMIT 10').all()){
   const to=n.phone.replace(/\D/g,'')
   if(to.length<8||to.length>15)continue
   try{
    const response=await fetch('https://graph.facebook.com/'+process.env.WHATSAPP_API_VERSION+'/'+process.env.WHATSAPP_PHONE_ID+'/messages',{
     method:'POST',headers:{Authorization:'Bearer '+process.env.WHATSAPP_TOKEN,'Content-Type':'application/json'},
     signal:AbortSignal.timeout(8000),
     body:JSON.stringify({messaging_product:'whatsapp',to,type:'template',template:{name:process.env.WHATSAPP_TEMPLATE,language:{code:process.env.WHATSAPP_LANGUAGE||'en'},components:[{type:'body',parameters:[{type:'text',text:n.message}]}]}})
    })
    if(response.ok)db.prepare('UPDATE notifications SET sent=CURRENT_TIMESTAMP WHERE id=?').run(n.id)
    else console.warn('WhatsApp delivery failed for notification '+n.id+' (HTTP '+response.status+').')
   }catch{console.warn('WhatsApp request failed for notification '+n.id+'.')}
  }
 }catch(error){console.error('Notification worker failed:',error.message)}
 finally{dispatching=false}
}
export {http}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
 const listener=http.listen(Number(process.env.PORT||3000),process.env.HOST||'127.0.0.1',()=>{
  console.log('Tailor Desk is running at http://'+listener.address().address+':'+listener.address().port)
  void tick()
  setInterval(tick,60000).unref()
 })
}
