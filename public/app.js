const app=document.querySelector('#app')
const dialog=document.querySelector('#dialog')
const all={
 dashboard:['Overview','◫'],orders:['Orders','▤'],customers:['Customers','◎'],measurements:['Measurements','↔'],employees:['Team','♙'],
 inventory:['Inventory','▣'],appointments:['Appointments','▦'],payments:['Finance','₹'],delivery:['Delivery','▰'],reports:['Reports','▥'],
 assistant:['Business assistant','✦'],integrations:['Connections','⚙'],notifications:['Notifications','◉'],users:['Accounts','⚿'],audit:['Audit log','≡'],shops:['Shops','⌂']
}
const configs={
 orders:{label:'Orders',one:'order',cols:['id','customer','garment','quantity','status','due','price','paid','paymentStatus','employee']},
 customers:{label:'Customers',one:'customer',cols:['name','phone','email','source','preferences','followUp']},
 measurements:{label:'Measurements',one:'measurement version',cols:['customer','template','version','unit','values','created']},
 templates:{label:'Garment templates',one:'garment template',cols:['name','fields','unit']},
 employees:{label:'Team',one:'tailor',cols:['name','email','skills','capacity']},
 progress:{label:'Work log',one:'work update',cols:['order','status','notes','created']},
 inventory:{label:'Stock',one:'material',cols:['name','onHand','unit','threshold','supplier']},
 movements:{label:'Stock movements',one:'stock movement',cols:['material','direction','quantity','supplier','order','cost','created']},
 suppliers:{label:'Suppliers',one:'supplier',cols:['name','phone','notes']},
 appointments:{label:'Appointments',one:'appointment',cols:['customer','order','kind','start','status','notes']},
 payments:{label:'Payments',one:'payment',cols:['order','kind','amount','method','source','reference','created']},
 expenses:{label:'Expenses',one:'expense',cols:['name','category','amount','date']},
 feedback:{label:'Feedback',one:'feedback entry',cols:['order','rating','notes','created']}
}
const tabs={employees:['employees','progress'],orders:['orders','progress'],measurements:['measurements','templates'],inventory:['inventory','movements','suppliers'],payments:['payments','expenses'],delivery:['delivery','feedback']}
const descriptors={paymentStatus:'Payment status',source:'Source',id:'Order',status:'Status',paid:'Net paid',onHand:'On hand',created:'Recorded',version:'Version',unit:'Unit'}
const entries={owner:Object.keys(all).filter(v=>v!=='shops'),super:['shops','users','audit'],tailor:['orders','measurements'],customer:['orders','measurements','appointments','payments','delivery']}
const editable=['orders','customers','templates','employees','inventory','suppliers','appointments','expenses']
const reports=['orders','customers','employees','inventory','payments','delivery','revenue','profit']
const text=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]))
const button=(label,action,cls='secondary',value='')=>'<button type="button" class="'+cls+'" data-do="'+action+'" data-value="'+text(value)+'">'+text(label)+'</button>'
const formatMoney=cents=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(cents/100)
const orderCode=id=>'TD-'+String(id).padStart(5,'0')
const pill=(v,late=false)=>'<span class="pill'+(late?' late':'')+'">'+text(v)+'</span>'
const empty=(message='No records match this view.')=>'<p class="muted">'+text(message)+'</p>'
let token=sessionStorage.getItem('tailor-token'), session, locationName, tab, current, navigation=0, toastTimer
async function api(path,options={}){
 const {body,method='GET',file=false,raw=false}=options
 const res=await fetch('/api'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':options.contentType||(raw?body.type:'application/json')}:{})},body:body?(raw?body:JSON.stringify(body)):undefined})
 if(!res.ok){
  if(res.status===401&&path!=='/login'&&!path.startsWith('/track/'))signOut()
  throw Error((await res.json().catch(()=>({}))).error||'Request failed.')
 }
 return file?res.blob():res.json()
}
function message(value){
 const toast=document.querySelector('#toast')
 toast.textContent=value
 clearTimeout(toastTimer)
 toastTimer=setTimeout(()=>toast.textContent='',3500)
}
function signOut(){
 token=null
 session=null
 navigation++
 sessionStorage.removeItem('tailor-token')
 if(dialog.open)dialog.close()
 login()
}
function login(){
 app.innerHTML='<main class="auth"><div class="mark">✂</div><h1>Tailor Desk</h1><p class="muted">Sign in to your tailoring workspace.</p><form id="login"><label>Email<input type="email" name="email" autocomplete="username" required></label><label>Password<input type="password" name="password" autocomplete="current-password" required></label><div class="error" role="alert"></div><button class="primary">Sign in</button></form></main>'
 document.querySelector('#login').onsubmit=async e=>{
  e.preventDefault()
  const form=e.currentTarget
  await submit(form,async()=>{
   const result=await api('/login',{method:'POST',body:Object.fromEntries(new FormData(form))})
   token=result.token
   sessionStorage.setItem('tailor-token',token)
   await enter()
  })
 }
}
async function submit(form,fn){
 const error=form.querySelector('.error')
 const control=form.querySelector('button[type=submit]')||form.querySelector('button:not([type])')
 control.disabled=true
 error.textContent=''
 try{await fn()}catch(e){error.textContent=e.message}
 finally{control.disabled=false}
}
async function enter(){
 session=await api('/session')
 await go(entries[session.user.role][0])
}
function shell(content,title){
 const sections=entries[session.user.role].filter(key=>session.single?!['employees','users'].includes(key):key!=='integrations')
 app.innerHTML='<div class="shell"><aside><div class="row spread"><div class="brand"><span class="mark">✂</span>Tailor Desk</div>'+button('Menu','menu','small mobile-menu')+'</div><nav aria-label="Workspace">'+sections.map(key=>'<button data-do="nav" data-value="'+key+'"'+(key===locationName?' class="active" aria-current="page"':'')+'><span aria-hidden="true">'+all[key][1]+'</span>'+all[key][0]+'</button>').join('')+'</nav><div class="account">'+text(session.user.email)+'<br>'+button('Sign out','logout','small')+'</div></aside><div><header><b>'+text(session.shop||'Platform administration')+'</b><span>'+text((session.single?'Tailor':({owner:'Shop owner',tailor:'Tailor',customer:'Customer',super:'Super admin'})[session.user.role]))+'</span></header><main><div class="pagehead"><div><h1>'+text(title)+'</h1></div></div>'+content+'</main></div></div>'
}
const table=(headers,rows)=>rows.length?'<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+text(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(cells=>'<tr>'+cells.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':empty()
const objectTable=rows=>table(Object.keys(rows[0]||{}),rows.map(row=>Object.values(row).map(text)))
const panel=(title,body)=>'<section class="panel"><h2>'+text(title)+'</h2>'+body+'</section>'
function dashboard(s){
 const orderRows=(orders,late)=>table(['Order','Customer','Delivery','Status'],orders.slice(0,7).map(o=>[text(orderCode(o.id)),text(s.customers.find(c=>c.id===o.customer)?.name),text(o.due),pill(o.status,late)]))
 const payment=s.paymentSummary
 const summary=session.single?panel('UPI and Google Pay',objectTable([{ 'Gateway-verified UPI':formatMoney(payment.verifiedUpi),'Google Pay recorded manually':formatMoney(payment.manualGpay),'Active payment links':payment.pending,'Needs review':payment.review}])):''
 const cards=[['Active orders',s.open.length,s.overdue.length+' overdue'],['Net receipts',formatMoney(s.received),'Payments collected'],['Outstanding',formatMoney(s.outstanding),'Across active orders'],['Cash surplus',formatMoney(s.profit),'After expenses and purchases']]
 return '<section class="brief"><div><h2>Daily business brief</h2><p id="brief-text">'+text(s.summary)+'</p></div>'+button('Ask assistant','nav','secondary','assistant')+'</section><div class="cards">'+cards.map(([name,value,note])=>'<section class="card"><h3>'+name+'</h3><strong>'+text(value)+'</strong><p>'+note+'</p></section>').join('')+'</div><div class="split">'+panel('Deliveries in the next 7 days',orderRows(s.upcoming,false))+(session.single?summary:panel('Tailor workload',s.workload.length?s.workload.map(w=>'<div class="workline"><div class="row spread"><strong>'+text(w.name)+'</strong><span class="meta">'+w.open+' / '+w.capacity+' active</span></div><progress aria-label="'+text(w.name)+' workload" value="'+w.open+'" max="'+w.capacity+'"></progress><p class="meta">'+w.delivered+' delivered</p></div>').join(''):empty('No tailors added.')))+'</div><div class="split">'+panel('Overdue deliveries',orderRows(s.overdue,true))+panel('Low stock',table(['Material','On hand'],s.low.map(r=>[text(r.name),text(r.onHand+' '+r.unit)])))+'</div>'
}
function tabNames(name){
 const options=tabs[name]||[name]
 const role=session.user.role
 if(role==='tailor')return options.filter(k=>['orders','progress','measurements','templates'].includes(k))
 if(role==='customer')return options.filter(k=>!['templates','expenses','progress'].includes(k))
 return options
}
async function go(name,{sub,page=1,q='',status='',calendar=''}={}){
 if(!session||!entries[session.user.role].includes(name))return
 const seq=++navigation
 locationName=name
 tab=sub||tabNames(name)[0]
 shell('<p class="loading">Loading…</p>',all[name][0])
 let content
 try{
  if(name==='dashboard')content=dashboard(await api('/dashboard'))
  else if(name==='reports')content=reportPage()
  else if(name==='integrations')content=connections()
  else if(name==='assistant')content=assistantPage(await api('/insights'))
  else if(name==='audit')content=panel('Recent activity',objectTable((await api('/audit')).map(({id,tenant,actor,action,target,at})=>({ID:id,Shop:tenant,Account:actor,Action:action,Record:target,Time:at}))))
  else if(name==='notifications')content=panel('Notification queue',button('Check reminders','refresh')+objectTable((await api('/notifications')).map(n=>({Message:n.message,Queued:n.created,Status:n.sent?'Sent':n.external?(session.integrations.whatsapp?'Pending':'WhatsApp unavailable'):'Internal'}))))
  else if(name==='users'||name==='shops'){
   const rows=await api('/'+name)
   content=panel(name==='users'?'User access':'Tenant directory',button(name==='users'?'New account':'New shop','create','primary',name)+objectTable(rows))
  }else{
   const result=await recordPage(name,tab,{page,q,status,calendar})
   if(seq!==navigation)return
   current=result.state
   content=result.html
  }
  if(seq===navigation){
   shell(content,all[name][0])
   if(name==='dashboard'&&session.integrations.llm)void api('/assistant',{method:'POST',body:{mode:'summary',prompt:'Write the daily shop brief.'}}).then(({answer})=>{if(seq===navigation)document.querySelector('#brief-text').textContent=answer}).catch(()=>{})
  }
 }catch(e){if(seq===navigation&&session)shell('<p class="error">'+text(e.message)+'</p>',all[name][0])}
}
async function lookup(kinds){
 return Object.fromEntries(await Promise.all([...new Set(kinds)].map(async kind=>[kind,await api('/lookup/'+kind)])))
}
function cell(field,row,kind,maps){
 const value=row[field], spec=session.schemas[kind][field]
 if(value===null||value===undefined||value==='')return '—'
 if(field==='id'&&kind==='orders')return '<strong>'+text(orderCode(value))+'</strong>'
 if(field==='status'||field==='paymentStatus')return pill(value,field==='paymentStatus'&&value==='Unpaid')
 if(spec?.type==='money'||field==='paid')return text(formatMoney(value))
 if(spec?.type==='reference')return text(maps[spec.options]?.find(r=>r.id===value)?.label||'#'+value)
 if(typeof value==='object')return text(Object.entries(value).map(([k,v])=>k+' '+v).join(' · '))
 return text(String(value).replace(field==='start'?'T':'\x00',' '))
}
function canCreate(kind){return session.user.role==='owner'||(session.user.role==='tailor'&&kind==='progress')||(session.user.role==='customer'&&kind==='feedback')}
async function recordPage(name,view,{page,q,status,calendar}){
 const kind=view==='delivery'?'orders':view
 const config=configs[kind]
 const schema=session.schemas[kind]
 const params=new URLSearchParams({page,q,status})
 const cols=config.cols.filter(key=>(!session.single||key!=='employee')&&(session.user.role!=='tailor'||!['paid','price','paymentStatus'].includes(key)))
 const [{rows,total,size},maps]=await Promise.all([api('/records/'+kind+'?'+params),lookup(cols.filter(key=>schema[key]?.type==='reference').map(key=>schema[key].options))])
 const subnames=tabNames(name)
 const tabsHtml=subnames.length>1?'<div class="tabs">'+subnames.map(key=>'<button class="secondary" data-do="tab" data-value="'+key+'"'+(key===view?' aria-current="true"':'')+'>'+text(configs[key]?.label||'Deliveries')+'</button>').join('')+'</div>':''
 const showCalendar=kind==='appointments'&&Boolean(calendar)
 const title=view==='delivery'?'Delivery register':config.label
 const tools='<div class="row">'+(kind==='customers'&&session.user.role==='owner'?button('Import CSV','import-customers'):'')+(kind==='appointments'?button(showCalendar?'List view':'Calendar view','calendar'):'')+(canCreate(kind)&&view!=='delivery'?button('New '+config.one,'create','primary',kind):'')+'</div>'
 const filters='<form data-form="search" class="row filters"><input name="q" type="search" aria-label="Search records" placeholder="Search '+text(title.toLowerCase())+'" value="'+text(q)+'">'+(kind==='orders'?'<select name="status" aria-label="Filter by status"><option value="">All statuses</option>'+Object.keys(session.workflow).map(s=>'<option'+(status===s?' selected':'')+'>'+text(s)+'</option>').join('')+'</select>':'')+'<button class="secondary">Search</button></form>'
 const actions=row=>{
  const id=row.id
  const controls=[]
  if(session.user.role==='owner'&&editable.includes(kind)&&(kind!=='orders'||!['Cancelled','Delivered'].includes(row.status)))controls.push(button('Edit','edit','small',id))
  if(kind==='orders'){
   if(session.user.role!=='tailor')controls.push(button('Invoice','invoice','small',id))
   if(row.design)controls.push(button('Design','design','small',id))
   if(row.token)controls.push('<a class="small" href="/track/'+encodeURIComponent(row.token)+'" target="_blank" rel="noopener">Tracking</a>')
   if(session.user.role!=='customer'&&session.workflow[row.status]?.length)controls.push(button('Update status','transition','small',id))
   if(session.user.role==='owner'&&row.status!=='Cancelled')controls.push(button('Record payment','pay','small',id))
   if(session.single&&session.integrations.razorpay&&row.price>row.paid&&!['Delivered','Cancelled'].includes(row.status))controls.push(button('UPI payment link','payment-link','small',id))
   if(session.user.role==='customer'&&row.status==='Delivered')controls.push(button('Give feedback','give-feedback','small',id))
  }
  if(kind==='customers'&&session.user.role==='owner')controls.push(button('History','history','small',id))
  return '<div class="row">'+controls.join('')+'</div>'
 }
 const state={kind,rows,maps,page,q,status,calendar}
 if(showCalendar){
  const items=(await api('/lookup/appointments'))
  const pages=Math.ceil(items.length/100)
  const batches=await Promise.all(Array.from({length:pages},(_,i)=>api('/records/appointments?size=100&page='+(i+1))))
  state.rows=batches.flatMap(result=>result.rows)
  return {state,html:tabsHtml+panel(title,'<div class="row spread filters"><label>Month<input type="month" id="month" value="'+text(calendar)+'"></label>'+tools+'</div>'+calendarView(calendar,state.rows,maps))}
 }
 const spreadsheet=table([...cols.map(key=>descriptors[key]||schema[key]?.label||key),'Actions'],rows.map(row=>[...cols.map(key=>cell(key,row,kind,maps)),actions(row)]))
 return {state,html:tabsHtml+panel(title,'<div class="row spread">'+filters+tools+'</div>'+spreadsheet+'<footer class="pagination"><span class="meta">'+total+' records · Page '+page+'</span><div class="row">'+(page>1?button('Previous','page','secondary',page-1):'')+(page*size<total?button('Next','page','secondary',page+1):'')+'</div></footer>')}
}
function calendarView(month,items,maps){
 const monthStart=new Date(month+'-01T00:00:00Z')
 const days=new Date(Date.UTC(monthStart.getUTCFullYear(),monthStart.getUTCMonth()+1,0)).getUTCDate()
 return '<div class="scroll"><div class="calendar">'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>'<div class="weekday">'+d+'</div>').join('')+'<div></div>'.repeat((monthStart.getUTCDay()+6)%7)+Array.from({length:days},(_,i)=>{
  const date=month+'-'+String(i+1).padStart(2,'0')
  return '<div><strong>'+ (i+1)+'</strong>'+items.filter(a=>a.start.startsWith(date)).map(a=>button(a.start.slice(11)+' '+a.kind+' · '+(maps.customers?.find(c=>c.id===a.customer)?.label||a.status),session.user.role==='owner'?'edit':'appointment','small',a.id)).join('')+'</div>'
 }).join('')+'</div></div>'
}
function modal(title,body){
 if(dialog.open)dialog.close()
 dialog.innerHTML='<div class="row spread"><h2 id="dialog-title">'+text(title)+'</h2>'+button('Close','close','small')+'</div>'+body
 dialog.showModal()
}
function input(key,spec,maps,value){
 const required=spec.required?' required':''
 if(spec.type==='reference'||spec.type==='select'){
  const options=spec.type==='select'?spec.options.map(val=>({id:val,label:val})):maps[spec.options]
  return '<select name="'+key+'"'+required+'><option value="">Choose '+text(spec.label.toLowerCase())+'</option>'+options.map(o=>'<option value="'+text(o.id)+'"'+(String(o.id)===String(value)?' selected':'')+'>'+text(o.label)+'</option>').join('')+'</select>'
 }
 if(spec.type==='object')return '<div id="measurement-fields"></div>'
 if(spec.type==='textarea')return '<textarea name="'+key+'"'+required+'>'+text(value)+'</textarea>'
 const numeric=['money','amount','positive','integer'].includes(spec.type)
 return '<input name="'+key+'" type="'+(numeric?'number':spec.type)+'" value="'+text(value)+'"'+required+(numeric?' min="'+(spec.type==='integer'?1:0)+'" step="'+(spec.type==='integer'?1:spec.type==='money'?0.01:'any')+'"':'')+'>'
}
async function recordForm(kind,row=null,prefill={}){
 const schema=Object.fromEntries(Object.entries(session.schemas[kind]).filter(([key])=>!(session.single&&kind==='orders'&&key==='employee')))
 const maps=await lookup(Object.values(schema).filter(s=>s.type==='reference').map(s=>s.options))
 const values={...row,...prefill}
 const drafting=!row&&['orders','measurements'].includes(kind)
 modal((row?'Edit ':'New ')+configs[kind].one,'<form id="entry">'+Object.entries(schema).map(([key,spec])=>spec.type==='object'?'<fieldset><legend>'+text(spec.label)+'</legend>'+input(key,spec,maps)+'</fieldset>':'<label>'+text(spec.label)+input(key,kind==='progress'&&key==='status'&&prefill.allowed?{...spec,options:prefill.allowed}:spec,maps,spec.type==='money'&&row?values[key]/100:values[key])+'</label>').join('')+
 ((kind==='orders'&&session.integrations.s3)?'<label>Upload design reference<input type="file" id="image-upload" accept="image/jpeg,image/png,image/webp"></label>':'')+
 (drafting?'<label>Voice transcript or notes<textarea id="transcript" placeholder="'+(kind==='measurements'?'Chest 38, waist 32':'Order details')+'"></textarea></label><div class="row">'+button('Dictate','voice','secondary','transcript')+button('Extract draft','extract','secondary',kind)+'</div>':'')+
 (kind==='measurements'?'<label class="row"><input type="checkbox" name="confirmAnomalies"> Confirm reviewed unusual measurements</label>':'')+
 '<div class="error" role="alert"></div><button class="primary" type="submit">Save '+text(configs[kind].one)+'</button></form>')
 const form=document.querySelector('#entry')
 const buildMeasurement=(draft={})=>{
  const selected=maps.templates?.find(t=>t.id===Number(form.elements.template.value))
  document.querySelector('#measurement-fields').innerHTML=selected?.fields.split(', ').map((name,i)=>'<label>'+text(name+' ('+selected.unit+')')+'<input type="number" required step="any" min="0.01" max="500" name="measurement-'+i+'" value="'+text(draft[name])+'"></label>').join('')||'<p class="meta">Select a template first.</p>'
 }
 if(kind==='measurements'){
  buildMeasurement(values.values)
  form.elements.template.onchange=()=>buildMeasurement()
 }
 const upload=document.querySelector('#image-upload')
 if(upload)upload.onchange=async()=>{
  if(!upload.files[0])return
  const saveButton=form.querySelector('[type=submit]')
  try{
   saveButton.disabled=true
   form.elements.design.value=(await api('/assets',{method:'POST',body:upload.files[0],raw:true})).key
   message('Design image uploaded.')
  }catch(e){form.querySelector('.error').textContent=e.message}
  finally{saveButton.disabled=false}
 }
 form.applyDraft=draft=>{
  for(const key of Object.keys(schema)){
   if(!Object.hasOwn(draft,key))continue
   if(key==='values')buildMeasurement(draft.values)
   else if(['string','number'].includes(typeof draft[key]))form.elements[key].value=draft[key]
  }
 }
 form.onsubmit=e=>{
  e.preventDefault()
  void submit(form,async()=>{
   const body=Object.fromEntries(new FormData(form))
   if(kind==='measurements'){
    const template=maps.templates.find(t=>t.id===Number(body.template))
    body.values=Object.fromEntries((template?.fields.split(', ')||[]).map((name,i)=>[name,Number(body['measurement-'+i])]))
    body.confirmAnomalies=Boolean(body.confirmAnomalies)
   }
   await api('/records/'+kind+(row?'/'+row.id:''),{method:row?'PUT':'POST',body})
   dialog.close()
   message('Saved '+configs[kind].one+'.')
   await go(locationName,{sub:tab,calendar:current?.calendar||''})
  })
 }
}
function accountForm(kind){
 modal(kind==='shops'?'New shop':'New account','<form id="account-form">'+(kind==='shops'?'<label>Shop name<input name="name" required maxlength="150"></label>':
 (session.user.role==='super'?'<label>Shop ID<input type="number" name="tenant" min="1" required></label>':'')+'<label>Role<select name="role">'+(session.user.role==='super'?'<option value="owner">Owner</option>':'')+'<option value="tailor">Tailor</option><option value="customer">Customer</option></select></label><label>Email<input type="email" name="email" required></label><label>Temporary password<input type="password" name="password" minlength="12" required autocomplete="new-password"></label><p class="meta">Tailors and customers need a profile with the same email.</p>')+'<div class="error" role="alert"></div><button class="primary">Save</button></form>')
 document.querySelector('#account-form').onsubmit=e=>{
  e.preventDefault()
  const form=e.currentTarget
  void submit(form,async()=>{
   await api('/'+kind,{method:'POST',body:Object.fromEntries(new FormData(form))})
   dialog.close()
   message('Saved.')
   await go(locationName)
  })
 }
}
function importCustomers(){
 modal('Import customers','<form id="import-contacts"><p>Choose a CSV with name and phone columns. Email and preferences are optional. Existing phone numbers are skipped.</p><label>Customer CSV<input required type="file" name="file" accept=".csv,text/csv"></label><div class="error" role="alert"></div><button class="primary">Import customers</button></form>')
 const form=document.querySelector('#import-contacts')
 form.onsubmit=e=>{
  e.preventDefault()
  void submit(form,async()=>{
   const file=form.elements.file.files[0]
   if(file.size>240000)throw Error('Choose a CSV file under 240 KB.')
   const result=await api('/customers/import',{method:'POST',raw:true,contentType:'text/csv',body:await file.text()})
   dialog.close()
   message(result.added+' imported · '+result.skipped+' skipped')
   await go('customers')
  })
 }
}
function connections(){
 const i=session.integrations
 return '<div class="stack">'+panel('WhatsApp Business',pill(i.incomingWhatsApp?'Webhook configured':'Setup required')+'<p>New people who message your connected WhatsApp Business number appear in Customers. Import older contacts from CSV.</p><label>Callback URL<input readonly value="'+text(location.origin+'/webhooks/whatsapp')+'"></label>')+
 panel('UPI payments',pill(i.razorpay?'Merchant credentials configured':'Setup required')+'<p>Create a payment link from an unpaid order. Customers can pay with Google Pay or another supported UPI app. Verified receipts appear in Finance and on your dashboard.</p><label>Razorpay webhook URL<input readonly value="'+text(location.origin+'/webhooks/razorpay')+'"></label><p>Payments sent directly to your personal Google Pay can be recorded in Finance.</p>')+'</div>'
}
function reportPage(){
 return panel('Export business records','<form data-form="report"><div class="row"><label>Report<select name="kind">'+reports.map(r=>'<option value="'+r+'">'+r[0].toUpperCase()+r.slice(1)+'</option>').join('')+'</select></label><label>From<input type="date" name="from"></label><label>Through<input type="date" name="to"></label></div><div class="row"><button class="primary">Run report</button>'+button('Export PDF','report-download','secondary','pdf')+button('Export Excel','report-download','secondary','xlsx')+'</div><div role="alert" class="error"></div></form><div id="report-results" class="filters"></div>')
}
function assistantPage(s){
 return panel('Ask about your shop','<form data-form="assistant"><label>Request<textarea name="prompt" id="request" placeholder="Show orders at risk of delay" required maxlength="4000"></textarea></label><div class="row"><label>Action<select name="mode"><option value="answer">Answer a business question</option><option value="summary">Draft a summary</option><option value="communication">Draft a customer message</option></select></label><label>Order for tailor recommendation<select name="order"><option value="">All orders</option>'+s.orders.map(o=>'<option value="'+o.id+'">'+text(o.label)+'</option>').join('')+'</select></label></div><div class="row"><button class="primary">Ask assistant</button>'+button('Dictate','voice','secondary','request')+button('Draft order','order-from-request')+'</div><div class="error" role="alert"></div><p id="answer" class="answer" aria-live="polite" hidden></p></form>')+
 '<div class="split">'+panel('Orders at risk',objectTable(s.risk))+panel('Tailor availability',objectTable(s.recommendation))+'</div><div class="split">'+panel('Next 30 days · projected material usage',objectTable(s.demand))+panel('Next 30 days · projected receipts',s.next30Receipts===null?empty('No receipts in the last 30 days.'):'<p>'+text(formatMoney(s.next30Receipts))+'</p><p class="meta">Projection based on the last 30 days of receipts.</p>')+'</div>'+panel('Customer activity',objectTable(s.customers.map(c=>({Customer:c.customer,Orders:c.orders,'Net paid':formatMoney(c.netPaid),'Last order':c.lastOrder}))))
}
async function download(path,name){
 const blob=await api(path,{file:true})
 const url=URL.createObjectURL(blob)
 const link=document.createElement('a')
 link.href=url
 link.download=name
 link.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}
function reportQuery(form){
 const value=Object.fromEntries(new FormData(form))
 const params=new URLSearchParams()
 if(value.from)params.set('from',value.from)
 if(value.to)params.set('to',value.to)
 return {path:'/reports/'+value.kind,params,kind:value.kind}
}
function voice(id){
 const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
 if(!Speech)throw Error('Speech recognition is unavailable in this browser. Type the transcript instead.')
 const field=document.getElementById(id)
 const speech=new Speech()
 speech.lang=navigator.language||'en-IN'
 speech.onresult=e=>field.value+=(field.value?' ':'')+e.results[0][0].transcript
 speech.onerror=()=>message('Speech recognition unavailable. Check microphone access or type the transcript.')
 speech.start()
 message('Listening…')
}
async function history(id){
 const customer=current.rows.find(r=>r.id===id)
 const kinds=['orders','measurements']
 const batches=await Promise.all(kinds.map(async kind=>{
  const first=await api('/records/'+kind+'?size=100')
  const rest=await Promise.all(Array.from({length:Math.max(0,Math.ceil(first.total/100)-1)},(_,i)=>api('/records/'+kind+'?size=100&page='+(i+2))))
  return [first,...rest].flatMap(p=>p.rows)
 }))
 const orders=batches[0].filter(r=>r.customer===id)
 const metrics=batches[1].filter(r=>r.customer===id)
 const spending=orders.reduce((sum,o)=>sum+o.paid,0)
 modal(customer.name,'<div class="stack"><p>Net receipts '+text(formatMoney(spending))+'</p>'+panel('Orders',objectTable(orders.map(o=>({Order:orderCode(o.id),Garment:o.garment,Status:o.status,Due:o.due}))))+panel('Previous measurements',objectTable(metrics.map(m=>({Version:m.version,Measurements:Object.entries(m.values).map(([k,v])=>k+' '+v+' '+m.unit).join(', '),Recorded:m.created}))))+'</div>')
}
document.addEventListener('click',async e=>{
 const target=e.target.closest('[data-do]')
 if(!target)return
 const action=target.dataset.do,value=target.dataset.value,id=Number(value)
 const row=current?.rows.find(r=>r.id===id)
 try{
  if(action==='nav')await go(value)
  if(action==='tab')await go(locationName,{sub:value})
  if(action==='menu')document.querySelector('aside').classList.toggle('expanded')
  if(action==='logout')signOut()
  if(action==='close')dialog.close()
  if(action==='page')await go(locationName,{...current,sub:tab,page:id})
  if(action==='calendar')await go(locationName,{sub:tab,calendar:current.calendar?'':new Date().toISOString().slice(0,7)})
  if(action==='create'){
   if(['shops','users'].includes(value))accountForm(value)
   else await recordForm(value)
  }
  if(action==='edit'&&row)await recordForm(current.kind,row)
  if(action==='transition'&&row){
   const allowed=session.workflow[row.status].filter(s=>session.user.role==='owner'||!['Delivered','Cancelled','Assigned'].includes(s))
   if(!allowed.length)throw Error('The next change requires the shop owner.')
   await recordForm('progress',null,{order:id,allowed})
  }
  if(action==='pay')await recordForm('payments',null,{order:id,kind:row.paid?'Balance':'Advance'})
  if(action==='give-feedback')await recordForm('feedback',null,{order:id})
  if(action==='history')await history(id)
  if(action==='import-customers')importCustomers()
  if(action==='payment-link'){
   const {url}=await api('/orders/'+id+'/payment-link',{method:'POST'})
   modal('UPI payment link','<p class="meta">Share this link with your customer. They can pay with Google Pay or another supported UPI app.</p><label>Payment link<input readonly value="'+text(url)+'"></label><p><a class="secondary" href="'+text(url)+'" target="_blank" rel="noopener">Open payment page</a></p>')
  }
  if(action==='appointment'&&row)modal(row.kind,'<p>'+text(row.start.replace('T',' '))+' · '+text(row.status)+'</p><p>'+text(row.notes)+'</p>')
  if(action==='invoice')await download('/invoice/'+id,'Invoice '+orderCode(id)+'.pdf')
  if(action==='design'){
   const {url}=await api('/design/'+id)
   modal('Design reference','<img class="reference-image" alt="Order design reference" src="'+text(url)+'"><p><a class="small" target="_blank" rel="noopener" href="'+text(url)+'">Open image</a></p>')
  }
  if(action==='refresh'){
   await api('/notifications/refresh',{method:'POST'})
   message('Reminders checked.')
   await go('notifications')
  }
  if(action==='voice')voice(value)
  if(action==='order-from-request'){
   const prompt=document.querySelector('#request').value
   const {draft}=await api('/assistant',{method:'POST',body:{mode:'orders',prompt}})
   await recordForm('orders',null,draft)
   message('Review the draft before saving.')
  }
  if(action==='extract'){
   const form=document.querySelector('#entry')
   const {draft}=await api('/assistant',{method:'POST',body:{mode:value,prompt:document.querySelector('#transcript').value,template:form.elements.template?.value}})
   form.applyDraft(draft)
   message('Review the draft before saving.')
  }
  if(action==='report-download'){
   const {path,params,kind}=reportQuery(target.form)
   params.set('format',value)
   await download(path+'?'+params,'Tailor Desk - '+kind+'.'+value)
  }
 }catch(error){message(error.message)}
})
document.addEventListener('input',e=>{
 if(e.target.id==='month'&&e.target.value)void go(locationName,{sub:tab,calendar:e.target.value})
})
document.addEventListener('submit',e=>{
 const form=e.target
 if(!form.dataset.form)return
 e.preventDefault()
 if(form.dataset.form==='search'){
  const {q,status}=Object.fromEntries(new FormData(form))
  void go(locationName,{sub:tab,q,status})
 }
 if(form.dataset.form==='report')void submit(form,async()=>{
  const {path,params}=reportQuery(form)
  document.querySelector('#report-results').innerHTML=objectTable(await api(path+'?'+params))
 })
 if(form.dataset.form==='assistant')void submit(form,async()=>{
  const answer=form.querySelector('#answer')
  answer.hidden=true
  answer.textContent=(await api('/assistant',{method:'POST',body:Object.fromEntries(new FormData(form))})).answer
  answer.hidden=false
 })
})
if(location.pathname.startsWith('/track/')){
 const key=location.pathname.split('/').at(-1)
 app.innerHTML='<main class="auth"><div class="mark">✂</div><h1>Track your order</h1><p id="tracking" aria-live="polite">Loading…</p></main>'
 const target=document.querySelector('#tracking')
 api('/track/'+encodeURIComponent(key)).then(r=>target.innerHTML='<strong>'+text(r.order)+' · '+text(r.garment)+'</strong><br>'+pill(r.status)+'<br>Delivery date '+text(r.due)).catch(e=>target.textContent=e.message)
}else if(token)enter().catch(()=>signOut())
else login()
