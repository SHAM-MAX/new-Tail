export const roles = ['owner', 'tailor', 'customer']
export const workflow = {
  Booked: ['Assigned', 'Cancelled'], Assigned: ['Stitching', 'Cancelled'],
  Stitching: ['Trial', 'Quality check', 'Cancelled'], Trial: ['Alteration', 'Quality check', 'Cancelled'],
  Alteration: ['Stitching', 'Quality check', 'Cancelled'], 'Quality check': ['Ready', 'Rework', 'Cancelled'],
  Rework: ['Stitching', 'Quality check', 'Cancelled'], Ready: ['Delivered', 'Alteration', 'Cancelled'],
  Delivered: ['Alteration'], Cancelled: []
}
const f = (label, type = 'text', required = true, options) => ({label, type, required, options})
const choice = (label, options) => f(label, 'select', true, options)
const ref = (label, kind, required = true) => f(label, 'reference', required, kind)
export const schemas = {
 customers: {name:f('Name'),phone:f('Phone','tel'),email:f('Email','email',false),preferences:f('Preferences','textarea',false),followUp:f('Follow-up date','date',false)},
 templates: {name:f('Garment'),fields:f('Measurement names, comma separated'),unit:choice('Unit',['in','cm'])},
 measurements: {customer:ref('Customer','customers'),template:ref('Garment template','templates'),values:f('Measurements','object'),notes:f('Notes','textarea',false)},
 orders: {customer:ref('Customer','customers'),garment:f('Garment'),quantity:f('Quantity','integer'),measurement:ref('Measurement version','measurements',false),fabric:f('Fabric'),design:f('Design reference URL or storage key','text',false),price:f('Total price (₹)','money'),due:f('Delivery date','date'),employee:ref('Assigned tailor','employees',false),notes:f('Notes','textarea',false)},
 employees: {name:f('Name'),email:f('Login email','email',false),skills:f('Skills, comma separated'),capacity:f('Maximum active orders','integer')},
 progress: {order:ref('Order','orders'),status:choice('Status',Object.keys(workflow)),notes:f('Work notes','textarea')},
 suppliers: {name:f('Name'),phone:f('Phone','tel'),notes:f('Notes','textarea',false)},
 inventory: {name:f('Material'),unit:f('Unit'),threshold:f('Low-stock threshold','amount'),supplier:ref('Supplier','suppliers',false)},
 movements: {material:ref('Material','inventory'),direction:choice('Direction',['In','Out']),quantity:f('Quantity','positive'),supplier:ref('Supplier','suppliers',false),order:ref('Order','orders',false),cost:f('Purchase total (₹)','money',false),notes:f('Notes','textarea',false)},
 appointments: {customer:ref('Customer','customers'),order:ref('Order','orders',false),kind:choice('Type',['Measurement','Trial','Alteration']),start:f('Date and time','datetime-local'),status:choice('Status',['Scheduled','Completed','Cancelled']),notes:f('Notes','textarea',false)},
 payments: {order:ref('Order','orders'),kind:choice('Payment type',['Advance','Balance','Refund']),amount:f('Amount (₹)','money'),method:choice('Method',['Cash','Card','UPI','Google Pay','Bank transfer']),reference:f('Reference','text',false)},
 expenses: {name:f('Description'),category:f('Category'),amount:f('Amount (₹)','money'),date:f('Expense date','date')},
 feedback: {order:ref('Order','orders'),rating:choice('Rating',['5','4','3','2','1']),notes:f('Feedback','textarea',false)}
}
export const day = (offset=0) => {
  const now = new Date(Date.now() + offset * 86400000)
  return new Intl.DateTimeFormat('en-CA',{timeZone:process.env.BUSINESS_TIMEZONE || 'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now)
}
export const rupees = cents => (cents / 100).toFixed(2)
