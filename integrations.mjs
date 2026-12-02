import {createHmac,timingSafeEqual,randomUUID} from 'node:crypto'
import {parse} from 'csv-parse/sync'
import {db,list,read,insert,update,audit,transaction} from './db.mjs'
import {code,fail,paid,save} from './business.mjs'
import {integrationOwner} from './solo.mjs'

const phoneKey=value=>String(value??'').replace(/\D/g,'').replace(/^(?:91|0)(?=[6-9]\d{9}$)/,'')
export const whatsappReady=()=>Boolean(process.env.SINGLE_TAILOR==='true'&&process.env.WHATSAPP_APP_SECRET&&process.env.WHATSAPP_VERIFY_TOKEN&&process.env.WHATSAPP_PHONE_ID)
export const razorpayReady=()=>Boolean(process.env.SINGLE_TAILOR==='true'&&process.env.RAZORPAY_KEY_ID&&process.env.RAZORPAY_KEY_SECRET&&process.env.RAZORPAY_WEBHOOK_SECRET)
function contacts(user, rows, source){
 const known=new Set(list(user.tenant,'customers').map(c=>phoneKey(c.phone)))
 let added=0, skipped=0
 for(const row of rows){
  const key=phoneKey(row.phone)
  if(!/^\d{8,15}$/.test(key)||known.has(key)||typeof row.name!=='string'||!row.name.trim()||row.name.length>150){
   skipped++
   continue
  }
  try{
   save(user,'customers',{name:row.name,phone:String(row.phone),email:row.email,preferences:row.preferences},undefined,source)
   known.add(key)
   added++
  }catch(error){
   if(![400,409].includes(error.status))throw error
   skipped++
  }
 }
 return {added,skipped}
}
export function importCsv(user,csv){
 if(typeof csv!=='string'||csv.length>240000)fail('Choose a CSV file under 240 KB.')
 let rows, header
 try{
  rows=parse(csv,{bom:true,columns:columns=>{header=columns.map(s=>s.trim().toLowerCase());return header},skip_empty_lines:true,trim:true,max_record_size:8000})
 }catch{fail('Use a valid CSV file with name and phone headers.')}
 if(!header?.includes('name')||!header.includes('phone')||rows.length>1000)fail('Include name and phone headers and up to 1,000 contacts.')
 return contacts(user,rows,'CSV')
}
function verified(raw,signature,secret,prefix=''){
 const expected=Buffer.from(prefix+createHmac('sha256',secret).update(raw).digest('hex'))
 const actual=Buffer.from(signature||'')
 if(expected.length!==actual.length||!timingSafeEqual(expected,actual))fail('Invalid webhook signature.',403)
 try{return JSON.parse(raw)}catch{fail('Invalid webhook payload.')}
}
export function whatsappHook(raw,signature){
 if(!whatsappReady())fail('WhatsApp import is not configured.',503)
 const event=verified(raw,signature,process.env.WHATSAPP_APP_SECRET,'sha256=')
 const user=integrationOwner()
 if(!user)fail('Tailor account is unavailable.',503)
 for(const entry of event.entry||[])for(const change of entry.changes||[]){
  const value=change.value
  if(change.field!=='messages'||value?.metadata?.phone_number_id!==process.env.WHATSAPP_PHONE_ID)continue
  const senders=new Set((value.messages||[]).map(m=>m.from))
  contacts(user,(value.contacts||[]).filter(c=>senders.has(c.wa_id)).map(c=>({name:c.profile?.name||'WhatsApp '+c.wa_id,phone:'+'+c.wa_id})),'WhatsApp')
 }
}
const creating=new Set()
export async function createPaymentLink(user,id){
 if(!razorpayReady())fail('Set up a Razorpay merchant account to enable UPI links.',503)
 const order=read(user.tenant,'orders',id)
 if(!order||['Delivered','Cancelled'].includes(order.status))fail('Order unavailable for online payment.',404)
 const amount=order.price-paid(user.tenant,id)
 if(amount<=0)fail('This order is fully paid.',409)
 const key=user.tenant+':'+id
 const existing=list(user.tenant,'paymentLinks').find(p=>p.order===id&&p.status==='pending'&&p.expires>Date.now()/1000)
 if(existing){
  if(existing.amount!==amount)fail('An earlier UPI link is still active with a different amount. Cancel it in Razorpay or wait for it to expire.',409)
  return existing
 }
 if(creating.has(key))fail('A payment link is already being created.',409)
 creating.add(key)
 try{
  const reference=randomUUID(),expires=Math.floor(Date.now()/1000)+86400
  const response=await fetch('https://api.razorpay.com/v1/payment_links',{
   method:'POST',headers:{Authorization:'Basic '+Buffer.from(process.env.RAZORPAY_KEY_ID+':'+process.env.RAZORPAY_KEY_SECRET).toString('base64'),'Content-Type':'application/json'},
   body:JSON.stringify({amount,currency:'INR',upi_link:true,accept_partial:false,reference_id:reference,expire_by:expires,description:'Tailor Desk '+code(id),notify:{sms:false,email:false},reminder_enable:false}),signal:AbortSignal.timeout(12000)
  }).catch(()=>fail('Razorpay is unavailable.',502))
  if(!response.ok)fail('Razorpay could not create a UPI link. Check merchant credentials and UPI Payment Link access.',502)
  const link=await response.json()
  if(!/^plink_\w+$/.test(link.id)||!/^https:\/\/rzp\.io\//.test(link.short_url)||link.amount!==amount||link.reference_id!==reference)fail('Razorpay returned an invalid payment link.',502)
  const data={order:id,providerId:link.id,url:link.short_url,reference,amount,expires,status:'pending'}
  transaction(()=>{
   const record=insert(user.tenant,'paymentLinks',data)
   audit(user.tenant,user.id,'create','paymentLinks/'+record)
  })
  return data
 }finally{creating.delete(key)}
}
export function razorpayHook(raw,signature){
 if(!razorpayReady())fail('UPI payments are not configured.',503)
 const event=verified(raw,signature,process.env.RAZORPAY_WEBHOOK_SECRET)
 if(!['payment_link.paid','payment_link.cancelled','payment_link.expired'].includes(event.event))return
 const user=integrationOwner()
 if(!user)fail('Tailor account is unavailable.',503)
 const {tenant}=user
 const remote=event.payload?.payment_link?.entity
 const payment=event.payload?.payment?.entity
 if(!remote?.id||!remote.reference_id)return
 transaction(()=>{
  const link=list(tenant,'paymentLinks').find(l=>l.providerId===remote.id&&l.reference===remote.reference_id)
  if(!link||['verified','review'].includes(link.status))return
  if(event.event!=='payment_link.paid'){
   update(tenant,'paymentLinks',link.id,{...link,status:event.event.split('.')[1]})
   return
  }
  if(remote.status!=='paid'||remote.amount_paid!==link.amount||!/^pay_\w+$/.test(payment?.id)||payment.status!=='captured'||payment.method!=='upi'||payment.currency!=='INR'||payment.amount!==link.amount)fail('Payment details failed verification.',422)
  const order=read(tenant,'orders',link.order)
  const received=paid(tenant,link.order),reference='Razorpay '+payment.id
  if(list(tenant,'payments').some(p=>p.reference===reference))return
  const matched=order&&order.status!=='Cancelled'&&order.price-received>=link.amount
  if(matched){
   const id=insert(tenant,'payments',{order:link.order,kind:received?'Balance':'Advance',amount:link.amount,method:'UPI',reference,source:'Razorpay'})
   audit(tenant,user.id,'verify','payments/'+id)
  }
  update(tenant,'paymentLinks',link.id,{...link,status:matched?'verified':'review',paymentId:payment.id})
 })
}
