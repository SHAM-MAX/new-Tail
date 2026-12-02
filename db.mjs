import {DatabaseSync} from 'node:sqlite'
import {randomBytes,scryptSync,timingSafeEqual} from 'node:crypto'
export const db = new DatabaseSync(process.env.DB_PATH || 'tailor.sqlite')
db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY);
`)
if (!db.prepare('SELECT 1 FROM migrations WHERE version=1').get()) {
 db.exec(`BEGIN IMMEDIATE;
 CREATE TABLE IF NOT EXISTS shops (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, tenant INTEGER REFERENCES shops(id), role TEXT NOT NULL CHECK(role IN ('super','owner','tailor','customer')), email TEXT NOT NULL UNIQUE, password TEXT NOT NULL, CHECK((tenant IS NULL) = (role='super')));
 CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY, tenant INTEGER NOT NULL REFERENCES shops(id), kind TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)), created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE INDEX IF NOT EXISTS records_tenant_kind ON records(tenant,kind,id);
 CREATE UNIQUE INDEX IF NOT EXISTS tracking_token ON records(json_extract(data,'$.token')) WHERE kind='orders';
 CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, tenant INTEGER REFERENCES shops(id), actor INTEGER REFERENCES users(id), action TEXT NOT NULL, target TEXT, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY, tenant INTEGER NOT NULL REFERENCES shops(id), key TEXT NOT NULL, message TEXT NOT NULL, phone TEXT, sent TEXT, created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(tenant,key));
 INSERT OR IGNORE INTO migrations VALUES (1); COMMIT;`)
}
export function transaction(fn){
 db.exec('BEGIN IMMEDIATE')
 try {const result=fn();db.exec('COMMIT');return result}
 catch(error){db.exec('ROLLBACK');throw error}
}
export function hash(password, salt=randomBytes(16).toString('hex')){
 return salt + ':' + scryptSync(password,salt,64).toString('hex')
}
export function verify(password, saved){
 const [salt, digest]=saved.split(':')
 return timingSafeEqual(Buffer.from(hash(password,salt).split(':')[1],'hex'),Buffer.from(digest,'hex'))
}
const parse = row => row && ({...JSON.parse(row.data),id:row.id,created:row.created,updated:row.updated})
export const list=(tenant,kind)=>db.prepare('SELECT * FROM records WHERE tenant=? AND kind=? ORDER BY id DESC').all(tenant,kind).map(parse)
export const read=(tenant,kind,id)=>parse(db.prepare('SELECT * FROM records WHERE tenant=? AND kind=? AND id=?').get(tenant,kind,id))
export const insert=(tenant,kind,data)=>Number(db.prepare('INSERT INTO records(tenant,kind,data) VALUES (?,?,?)').run(tenant,kind,JSON.stringify(data)).lastInsertRowid)
export function update(tenant,kind,id,data){
 const {id: ignored,created,updated,...body}=data
 db.prepare('UPDATE records SET data=?, updated=CURRENT_TIMESTAMP WHERE tenant=? AND kind=? AND id=?').run(JSON.stringify(body),tenant,kind,id)
}
export const audit=(tenant,actor,action,target)=>db.prepare('INSERT INTO audit(tenant,actor,action,target) VALUES (?,?,?,?)').run(tenant,actor,action,target)
export const notify=(tenant,key,message,phone=null)=>db.prepare('INSERT OR IGNORE INTO notifications(tenant,key,message,phone) VALUES (?,?,?,?)').run(tenant,key,message,phone)
export const track=token=>parse(db.prepare("SELECT * FROM records WHERE kind='orders' AND json_extract(data,'$.token')=?").get(token))
