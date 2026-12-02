import Excel from 'exceljs'
import PDF from 'pdfkit'
import {list,read} from './db.mjs'
import {code,paid,overview,fail} from './business.mjs'
import {rupees} from './model.mjs'
const kinds=['customers','orders','payments','employees','inventory','delivery','revenue','profit']
export function report(tenant,kind,from='',to='9999'){
 if(!kinds.includes(kind)||[from,to].some(v=>typeof v!=='string'||!/^$|^9999$|^\d{4}-\d{2}-\d{2}$/.test(v))||from>to)fail('Invalid report or date range.')
 const within=(value)=>value.slice(0,10)>=from&&value.slice(0,10)<=to
 const orders=list(tenant,'orders').filter(o=>within(o.created))
 const payment=list(tenant,'payments').filter(p=>within(p.created))
 const s=overview(tenant)
 const orderRows=o=>({Order:code(o.id),Customer:read(tenant,'customers',o.customer)?.name,Garment:o.garment,Status:o.status,Due:o.due,Total:rupees(o.price),Paid:rupees(paid(tenant,o.id))})
 const receipt=p=>p.kind==='Refund'?-p.amount:p.amount
 if(kind==='orders')return orders.map(orderRows)
 if(kind==='delivery')return s.orders.filter(o=>within(o.due)).map(orderRows)
 if(kind==='customers')return s.customers.filter(c=>within(c.created)||orders.some(o=>o.customer===c.id)).map(c=>({Customer:c.name,Orders:orders.filter(o=>o.customer===c.id).length,Receipts:rupees(payment.filter(p=>s.orders.some(o=>o.id===p.order&&o.customer===c.id)).reduce((sum,p)=>sum+receipt(p),0)),FollowUp:c.followUp||''}))
 if(kind==='employees'){
  const delivered=new Set(list(tenant,'progress').filter(p=>p.status==='Delivered'&&within(p.created)).map(p=>p.order))
  return s.workload.map(e=>({Tailor:e.name,Active:e.open,Capacity:e.capacity,Delivered:s.orders.filter(o=>o.employee===e.id&&delivered.has(o.id)).length}))
 }
 if(kind==='inventory'){
  const movements=list(tenant,'movements').filter(m=>within(m.created))
  return s.materials.map(m=>({Material:m.name,Unit:m.unit,OnHand:m.onHand,Threshold:m.threshold,Received:movements.filter(x=>x.material===m.id&&x.direction==='In').reduce((sum,x)=>sum+x.quantity,0),Used:movements.filter(x=>x.material===m.id&&x.direction==='Out').reduce((sum,x)=>sum+x.quantity,0)}))
 }
 if(kind==='payments')return payment.map(p=>({Order:code(p.order),Type:p.kind,Method:p.method,Source:p.source==='Razorpay'?'Gateway verified':'Manual',Amount:rupees(receipt(p)),Date:p.created.slice(0,10)}))
 const received=payment.reduce((sum,p)=>sum+receipt(p),0)
 const expense=list(tenant,'expenses').filter(e=>within(e.date)).reduce((sum,e)=>sum+e.amount,0)
 const purchases=list(tenant,'movements').filter(m=>m.direction==='In'&&within(m.created)).reduce((sum,m)=>sum+(m.cost||0),0)
 return kind==='profit'?[{Receipts:rupees(received),Expenses:rupees(expense),Purchases:rupees(purchases),CashSurplus:rupees(received-expense-purchases)}]:[{Receipts:rupees(received),Payments:payment.length}]
}
export async function sendReport(res,name,format,rows){
 if(format==='xlsx'){
  const workbook=new Excel.Workbook()
  const sheet=workbook.addWorksheet('Report',{views:[{state:'frozen',ySplit:1}]})
  const headers=Object.keys(rows[0]||{Result:''})
  sheet.columns=headers.map(key=>({header:key,key,width:24}))
  sheet.getRow(1).font={bold:true}
  sheet.addRows(rows.length?rows:[{Result:'No matching records'}])
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(name+'.xlsx')
  res.end(Buffer.from(await workbook.xlsx.writeBuffer()))
  return
 }
 if(format==='pdf'){
  res.type('application/pdf').attachment(name+'.pdf')
  const doc=new PDF({margin:48})
  doc.pipe(res)
  doc.fontSize(21).text(name)
  doc.moveDown()
  doc.fontSize(11)
  for(const row of rows.length?rows:[{Result:'No matching records'}]){
   doc.text(Object.entries(row).map(([k,v])=>k+': '+String(v??'')).join('   |   '))
   doc.moveDown(0.6)
  }
  doc.end()
  return
 }
 res.json(rows)
}
