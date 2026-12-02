import {db,hash,transaction} from './db.mjs'
import {save,code,schedule} from './business.mjs'
import {day} from './model.mjs'
const createUser=(tenant,role,email,password)=>Number(db.prepare('INSERT INTO users(tenant,role,email,password) VALUES (?,?,?,?)').run(tenant,role,email,hash(password)).lastInsertRowid)
const bootstrapIfNeeded=process.argv.includes('--bootstrap-if-needed')
if(bootstrapIfNeeded||process.argv.includes('--bootstrap')){
 const initialized=db.prepare("SELECT 1 FROM users WHERE role='super'").get()
 if(bootstrapIfNeeded&&initialized){
  db.close()
  process.exit(0)
 }
 const email=process.env.BOOTSTRAP_EMAIL?.trim().toLowerCase()
 const password=process.env.BOOTSTRAP_PASSWORD
 if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!password||password.length<12||password.length>256)throw Error('Set BOOTSTRAP_EMAIL and BOOTSTRAP_PASSWORD (at least 12 characters).')
 transaction(()=>{
  if(db.prepare("SELECT 1 FROM users WHERE role='super'").get())throw Error('The platform already has a super admin.')
  createUser(null,'super',email,password)
 })
 console.log('Platform administrator created.')
}else{
 if(process.env.NODE_ENV==='production')throw Error('Use --bootstrap to initialize production.')
 if(db.prepare('SELECT 1 FROM users LIMIT 1').get()){
  console.log('Accounts already exist. Existing data was preserved.')
 }else{
  const password='TailorDemo!2026'
  const owner=transaction(()=>{
   const tenant=Number(db.prepare('INSERT INTO shops(name) VALUES (?)').run('Threadline Studio').lastInsertRowid)
   createUser(null,'super','admin@tailor.test',password)
   return {tenant,id:createUser(tenant,'owner','owner@tailor.test',password),role:'owner'}
  })
  const add=(kind,body)=>save(owner,kind,body).id
  const template=add('templates',{name:'Shirt',fields:'Chest, Waist, Sleeve, Length',unit:'in'})
  add('templates',{name:'Kurta',fields:'Chest, Shoulder, Sleeve, Length',unit:'in'})
  const customers=[
   add('customers',{name:'Ananya Rao',email:'ananya@tailor.test',phone:'+910000000001',preferences:'Mandarin collar',followUp:day(7)}),
   add('customers',{name:'Kavya Nair',phone:'+910000000002',preferences:'Natural fabrics'}),
   add('customers',{name:'Rohan Desai',phone:'+910000000003',preferences:'Office wear, relaxed fit'}),
   add('customers',{name:'Diya Patel',phone:'+910000000004',preferences:'Hand finishing'})
  ]
  const team=[
   add('employees',{name:'Meera Joshi',email:'meera@tailor.test',skills:'Shirt, Kurta, Alteration',capacity:6}),
   add('employees',{name:'Farah Ali',skills:'Blouse, Dress',capacity:4}),
   add('employees',{name:'Vikram Sen',skills:'Trouser, Suit',capacity:5})
  ]
  transaction(()=>{
   createUser(owner.tenant,'tailor','meera@tailor.test',password)
   createUser(owner.tenant,'customer','ananya@tailor.test',password)
  })
  const measurement=add('measurements',{customer:customers[0],template,values:{Chest:36,Waist:29,Sleeve:23,Length:26}})
  const orders=[
   [0,'Shirt',2,3600,2,0,measurement,'Stitching'],
   [1,'Blouse',1,2200,1,1,null,'Trial'],
   [2,'Trouser',2,4400,-2,2,null,'Stitching'],
   [3,'Kurta',1,3200,5,0,null,'Assigned'],
   [0,'Shirt',1,1800,-1,0,measurement,'Delivered'],
   [1,'Dress',1,5200,4,1,null,'Ready'],
   [3,'Blouse',1,2500,2,1,null,'Booked']
  ]
  for(const [idx,garment,quantity,price,offset,person,version,status] of orders){
   const order=add('orders',{customer:customers[idx],garment,quantity,price,fabric:garment==='Trouser'?'Twill':'Cotton blend',due:day(offset),employee:team[person],measurement:version})
   add('payments',{order,kind:'Advance',amount:price/2,method:'UPI'})
   if(status==='Delivered')add('payments',{order,kind:'Balance',amount:price/2,method:'Cash'})
   const path=['Assigned','Stitching',status==='Trial'?'Trial':'Quality check','Ready','Delivered']
   if(status!=='Booked')for(const step of path){
    add('progress',{order,status:step,notes:step==='Ready'?'Quality check passed.':'Demo work update.'})
    if(step===status)break
   }
  }
  const supplier=add('suppliers',{name:'South Loom Supplies',phone:'+910000000005'})
  for(const [name,unit,quantity,threshold,cost] of [['Linen blend','m',24,8,4200],['Ivory thread','spools',5,5,200],['9-inch concealed zip','pcs',7,10,350]]){
   const material=add('inventory',{name,unit,threshold,supplier})
   add('movements',{material,direction:'In',quantity,supplier,cost})
  }
  add('appointments',{customer:customers[0],kind:'Trial',status:'Scheduled',start:day(1)+'T14:00'})
  add('expenses',{name:'Machine maintenance',category:'Equipment',amount:850,date:day()})
  schedule(owner.tenant)
  console.log('Seeded '+orders.length+' orders through '+code(db.prepare("SELECT max(id) AS id FROM records WHERE kind='orders'").get().id)+'.')
  console.log('Owner login: owner@tailor.test / '+password)
 }
}
