import {db,transaction} from './db.mjs'
export function soloAccount(user){
 if(!user||process.env.SINGLE_TAILOR!=='true')return user
 const configured=process.env.BOOTSTRAP_EMAIL?.trim().toLowerCase()
 const primary=configured?db.prepare('SELECT id FROM users WHERE email=? AND role IN (\'super\',\'owner\')').get(configured):
  db.prepare("SELECT id FROM users WHERE role IN ('super','owner') ORDER BY role='owner' DESC,id LIMIT 1").get()
 if(user.id!==primary?.id)return null
 if(user.tenant)return {...user,role:'owner'}
 const tenant=transaction(()=>{
  const shops=db.prepare('SELECT id FROM shops ORDER BY id LIMIT 2').all()
  if(shops.length>1)throw Error('Single-tailor mode needs a database with at most one shop.')
  return shops[0]?.id||Number(db.prepare('INSERT INTO shops(name) VALUES (?)').run(process.env.SHOP_NAME||'My Tailor Shop').lastInsertRowid)
 })
 return {...user,tenant,role:'owner'}
}
export function integrationOwner(){
 if(process.env.SINGLE_TAILOR!=='true')return null
 const email=process.env.BOOTSTRAP_EMAIL?.trim().toLowerCase()
 const user=email?db.prepare('SELECT id,tenant,role,email FROM users WHERE email=?').get(email):
  db.prepare("SELECT id,tenant,role,email FROM users WHERE role IN ('super','owner') ORDER BY role='owner' DESC,id LIMIT 1").get()
 return soloAccount(user)
}
