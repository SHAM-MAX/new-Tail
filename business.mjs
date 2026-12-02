import {randomBytes} from 'node:crypto'
import {schemas,workflow,day,rupees} from './model.mjs'
import {db,list,read,insert,update,audit,notify,transaction} from './db.mjs'
export function fail(message,status=400){throw Object.assign(new Error(message),{status})}
export const paid=(tenant,id)=>list(tenant,'payments').filter(p=>p.order===id).reduce((sum,p)=>sum+(p.kind==='Refund'?-p.amount:p.amount),0)
export const stock=(tenant,id)=>list(tenant,'movements').filter(m=>m.material===id).reduce((sum,m)=>sum+(m.direction==='Out'?-m.quantity:m.quantity),0)
export const active=o=>!['Delivered','Cancelled'].includes(o.status)
export const code=id=>'TD-'+String(id).padStart(5,'0')
const inactiveDays=90
export const customerFor=(u)=>list(u.tenant,'customers').find(c=>c.email===u.email)
export const employeeFor=(u)=>list(u.tenant,'employees').find(e=>e.email===u.email)
export function visible(u,kind){
 const rows=list(u.tenant,kind)
 if(u.role==='owner')return rows
 const orders=list(u.tenant,'orders')
 if(u.role==='tailor'){
   const employee=employeeFor(u)
   const assigned=employee ? orders.filter(o=>o.employee===employee.id) : []
   if(kind==='orders')return assigned.map(({price,token,...o})=>o)
   if(kind==='progress')return rows.filter(r=>assigned.some(o=>o.id===r.order))
   if(kind==='measurements')return rows.filter(r=>assigned.some(o=>o.measurement===r.id))
   if(kind==='customers')return rows.filter(r=>assigned.some(o=>o.customer===r.id)).map(({id,name})=>({id,name}))
   if(kind==='templates')return rows.filter(r=>list(u.tenant,'measurements').some(m=>m.template===r.id&&assigned.some(o=>o.measurement===m.id)))
 }
 if(u.role==='customer'){
   const customer=customerFor(u)
   if(!customer)return []
   const own=orders.filter(o=>o.customer===customer.id)
   if(kind==='orders')return own.map(({employee,notes,...o})=>o)
   if(kind==='customers')return [customer]
   if(['measurements','appointments'].includes(kind))return rows.filter(r=>r.customer===customer.id)
   if(['payments','feedback'].includes(kind))return rows.filter(r=>own.some(o=>o.id===r.order))
 }
 return []
}
function input(tenant,kind,body){
 const result={}
 for(const [key,field] of Object.entries(schemas[kind])){
  let value=body[key]
  if(typeof value==='string')value=value.trim()
  if(value===undefined||value===null||value===''){
   if(field.required)fail(field.label+' is required.')
   continue
  }
  if(field.type==='reference'){
   value=Number(value)
   if(!Number.isSafeInteger(value)||!read(tenant,field.options,value))fail('Invalid '+field.label.toLowerCase()+'.')
  } else if(['money','integer','amount','positive'].includes(field.type)){
   if(typeof value!=='number'&&typeof value!=='string')fail('Invalid '+field.label.toLowerCase()+'.')
   value=Number(value)
   if(!Number.isFinite(value)||value>1e9||value<0||(['integer','positive'].includes(field.type)&&value===0)|| (field.type==='integer'&&!Number.isInteger(value)))fail('Invalid '+field.label.toLowerCase()+'.')
   if(field.type==='money')value=Math.round(value*100)
  } else if(field.type==='object'){
   if(typeof value!=='object'||Array.isArray(value))fail('Enter measurements as name and value pairs.')
  } else {
   if(typeof value!=='string'||value.length>4000)fail('Invalid '+field.label.toLowerCase()+'.')
   if(field.type==='select'&&!field.options.includes(value))fail('Invalid '+field.label.toLowerCase()+'.')
   if(field.type==='email'){value=value.toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))fail('Enter a valid email.')}
   if(['date','datetime-local'].includes(field.type)){
    const date=new Date(value.slice(0,10)+'T00:00:00Z')
    if(!(field.type==='date'?/^\d{4}-\d{2}-\d{2}$/:/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/).test(value)||!Number.isFinite(+date)||date.toISOString().slice(0,10)!==value.slice(0,10))fail('Invalid date or time.')
   }
  }
  result[key]=value
 }
 return result
}
export function save(u,kind,body,id,source){
 const tenant=u.tenant
 if(!Object.hasOwn(schemas,kind))fail('Module unavailable.',404)
 if(u.role!=='owner'&&!(u.role==='tailor'&&kind==='progress'&&!id)&&!(u.role==='customer'&&kind==='feedback'&&!id))fail('Permission denied.',403)
 return transaction(()=>{
  const old=id&&read(tenant,kind,id)
  if(id&&!old)fail('Record unavailable.',404)
  if(id&&['measurements','payments','movements','progress','feedback'].includes(kind))fail('This record is append-only.',409)
  const data=input(tenant,kind,body)
  if(data.email&&['customers','employees'].includes(kind)&&list(tenant,kind).some(r=>r.id!==id&&r.email===data.email))fail('That email is already linked.',409)
  if(old?.email&&old.email!==data.email&&['customers','employees'].includes(kind)&&db.prepare('SELECT 1 FROM users WHERE tenant=? AND email=? AND role=?').get(tenant,old.email,kind==='customers'?'customer':'tailor'))fail('This email is linked to a login and cannot be edited.',409)
  if(kind==='customers'&&source)data.source=source
  if(kind==='customers'&&old?.source)data.source=old.source
  if(kind==='templates'){
   const names=data.fields.split(',').map(x=>x.trim()).filter(Boolean)
   if(!names.length||new Set(names).size!==names.length||names.some(n=>['__proto__','constructor','prototype'].includes(n)))fail('Enter unique measurement names.')
   data.fields=names.join(', ')
  }
  if(kind==='measurements'){
   const template=read(tenant,'templates',data.template)
   const names=template.fields.split(', ')
   if(Object.keys(data.values).some(key=>!names.includes(key))||names.some(key=>typeof data.values[key]!=='number'||data.values[key]<=0||data.values[key]>500))fail('Provide a positive measurement for each template field (up to 500).')
   data.version=1+list(tenant,kind).filter(m=>m.customer===data.customer&&m.template===data.template).length
   data.unit=template.unit
   data.warnings=names.filter(key=>data.values[key]<(template.unit==='in'?0.25:0.6)||data.values[key]>(template.unit==='in'?100:254))
   if(data.warnings.length&&body.confirmAnomalies!==true)fail('Review and confirm unusual values for '+data.warnings.join(', ')+'.',409)
  }
  if(kind==='orders'){
   if(data.measurement&&read(tenant,'measurements',data.measurement).customer!==data.customer)fail('Measurement belongs to another customer.')
   if(old&&old.customer!==data.customer)fail('The customer on an existing order cannot be changed.',409)
   if(old&&data.price<paid(tenant,id))fail('Price cannot be less than payments collected.',409)
   if(old&&!active(old))fail('This order is closed. Use an alteration to reopen a delivered order.',409)
   if(data.design&&!/^https:\/\//i.test(data.design)&&!new RegExp('^shops/'+tenant+'/[0-9a-f-]{36}$').test(data.design))fail('Use an HTTPS design URL or upload a reference image.')
   if(old&&process.env.SINGLE_TAILOR==='true'&&!data.employee&&old.employee)data.employee=old.employee
   data.token=old?.token||randomBytes(24).toString('base64url')
   data.status=old?.status||'Booked'
  }
  if(kind==='movements'&&data.direction==='Out'&&data.quantity>stock(tenant,data.material)+1e-9)fail('Insufficient stock.',409)
  if(kind==='appointments'&&data.order&&read(tenant,'orders',data.order).customer!==data.customer)fail('Appointment and order must belong to the same customer.')
  if(data.order){
   const order=read(tenant,'orders',data.order)
   if(u.role==='tailor'&&!visible(u,'orders').some(o=>o.id===order.id))fail('Permission denied.',403)
   if(u.role==='customer'&&customerFor(u)?.id!==order.customer)fail('Permission denied.',403)
   if(kind==='progress'){
    const soloStart=process.env.SINGLE_TAILOR==='true'&&order.status==='Booked'&&data.status==='Stitching'
    if(!soloStart&&!workflow[order.status].includes(data.status))fail('That status change is unavailable.',409)
    if(u.role==='tailor'&&['Delivered','Cancelled','Assigned'].includes(data.status))fail('Owner approval required.',403)
    if(data.status==='Assigned'&&!order.employee)fail('Assign a tailor first.',409)
    if(data.status==='Delivered'&&paid(tenant,order.id)<order.price)fail('Record final payment before delivery.',409)
    update(tenant,'orders',order.id,{...order,status:data.status})
   }
   if(kind==='payments'){
    const balance=paid(tenant,order.id)
    if(!data.amount||(data.kind==='Refund'?data.amount>balance:order.status==='Cancelled'||data.amount>order.price-balance))fail('Payment or refund exceeds the eligible amount.',409)
   }
   if(kind==='feedback'&&(order.status!=='Delivered'||list(tenant,'feedback').some(r=>r.order===order.id)))fail('Feedback is available once per delivered order.',409)
  }
  if(id)update(tenant,kind,id,data)
  else id=insert(tenant,kind,data)
  audit(tenant,u.id,old?'update':'create',kind+'/'+id)
  if(kind==='orders'&&!old){
   const customer=read(tenant,'customers',data.customer)
   notify(tenant,'booked:'+id,'Order '+code(id)+' confirmed. Track it at '+(process.env.PUBLIC_URL||process.env.RENDER_EXTERNAL_URL||'http://localhost:3000').replace(/\/+$/,'')+'/track/'+data.token,customer.phone)
  }
  return read(tenant,kind,id)
 })
}
export function overview(tenant){
 const orders=list(tenant,'orders'), customers=list(tenant,'customers'), payments=list(tenant,'payments')
 const open=orders.filter(active), today=day()
 const received=payments.reduce((s,p)=>s+(p.kind==='Refund'?-p.amount:p.amount),0)
 const expenses=list(tenant,'expenses').reduce((s,p)=>s+p.amount,0)
 const purchases=list(tenant,'movements').filter(m=>m.direction==='In').reduce((s,m)=>s+(m.cost||0),0)
 const outstanding=open.reduce((s,o)=>s+o.price-paid(tenant,o.id),0)
 const upcoming=open.filter(o=>o.due>=today&&o.due<=day(7)).sort((a,b)=>a.due.localeCompare(b.due))
 const overdue=open.filter(o=>o.due<today)
 const workload=list(tenant,'employees').map(e=>({...e,open:open.filter(o=>o.employee===e.id).length,delivered:orders.filter(o=>o.employee===e.id&&o.status==='Delivered').length})).sort((a,b)=>a.open/a.capacity-b.open/b.capacity)
 const materials=list(tenant,'inventory').map(m=>({...m,onHand:stock(tenant,m.id)}))
 const low=materials.filter(m=>m.onHand<=m.threshold)
 return {orders,customers,open,received,expenses,purchases,profit:received-expenses-purchases,outstanding,upcoming,overdue,workload,low,materials,
 summary:open.length+' active orders, '+overdue.length+' overdue, and ₹'+rupees(outstanding)+' outstanding. '+low.length+' materials at or below their stock threshold.'}
}
export function schedule(tenant){
 const snapshot=overview(tenant), today=day()
 const orders=new Map(snapshot.orders.map(o=>[o.id,o]))
 const customers=new Map(snapshot.customers.map(c=>[c.id,c]))
 for(const o of snapshot.open){
  const phone=customers.get(o.customer)?.phone
  if(o.due<today)notify(tenant,'overdue:'+o.id+':'+o.due,code(o.id)+' is overdue.')
  if(o.due>=today&&o.due<=day(1))notify(tenant,'delivery:'+o.id+':'+o.due,code(o.id)+' is scheduled for '+o.due+'.',phone)
  if(o.status==='Ready'&&paid(tenant,o.id)<o.price)notify(tenant,'balance:'+o.id,code(o.id)+' has a remaining balance of ₹'+rupees(o.price-paid(tenant,o.id))+'.',phone)
 }
 for(const m of snapshot.low)notify(tenant,'stock:'+m.id+':'+today,m.name+' is at '+m.onHand+' '+m.unit+'.')
 for(const a of list(tenant,'appointments')){
  if(a.status==='Scheduled'&&a.start.slice(0,10)>=today&&a.start.slice(0,10)<=day(1))notify(tenant,'appointment:'+a.id+':'+a.start,a.kind+' appointment on '+a.start.replace('T',' at ')+'.',customers.get(a.customer)?.phone)
 }
 for(const c of snapshot.customers){
  const latest=[...orders.values()].find(o=>o.customer===c.id)?.created||c.created
  if(c.followUp===today||latest.slice(0,10)<day(-inactiveDays))notify(tenant,'followup:'+c.id+':'+today.slice(0,7),'Follow up with '+c.name+'.')
 }
 const previous=new Date(today.slice(0,7)+'-01T00:00:00Z')
 previous.setUTCMonth(previous.getUTCMonth()-1)
 const month=previous.toISOString().slice(0,7)
 const received=list(tenant,'payments').filter(p=>p.created.startsWith(month)).reduce((sum,p)=>sum+(p.kind==='Refund'?-p.amount:p.amount),0)
 notify(tenant,'monthly:'+month,month+' closed with ₹'+rupees(received)+' in net receipts.')
}
