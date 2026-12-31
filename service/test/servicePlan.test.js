const { test } = require('node:test');
const assert = require('node:assert/strict');
const { enrich } = require('../services/servicePlan');
const { mergeDraft, respond } = require('../services/bookingConversation');
const { getAvailableSlots } = require('../services/ai');
const User = require('../models/user'); const Appointment = require('../models/appointment');
const context = 'Cambio de aceite: 45 minutos. Revision pre-ITV: 30 minutos.';
const services = [{name:'Cambio de aceite', durationMinutes:45, durationSource:'Cambio de aceite: 45 minutos.'},{name:'Revision pre-ITV',durationMinutes:30,durationSource:'Revision pre-ITV: 30 minutos.'}];
test('Polo conserva marca y año; todos los servicios conservan selección y suman tiempos documentados',()=>{
 const decision=enrich({intent:'booking',updates:{services}}, {}, 'Hazme un completo a mi polo del 2016',context);
 const draft=mergeDraft({},decision); assert.equal(draft.vehicle,'Volkswagen Polo 2016'); assert.equal(draft.duration,75); assert.equal(draft.services.length,2);
 const next=mergeDraft(draft,enrich({intent:'booking',updates:{vehicle:'Volkswagen Polo'}},draft,'Volkswagen polo',context));
 assert.equal(next.vehicle,'Volkswagen Polo 2016');assert.equal(next.duration,75);
});
test('Duraciones inventadas y paquetes sin tiempos no reservan ni ofrecen un hueco de una hora',async()=>{
 const decision=enrich({intent:'booking',updates:{services:[{...services[0],durationMinutes:90}]}},{},'Todos los servicios','Cambio de aceite: 89 euros.');
 const result=await respond({decision,user:{businessType:'taller'},slots:{},text:'Todos los servicios'});
 assert.equal(result.bookingDraft.durationUnknown,true);assert.match(result.reply,/Falta confirmar la duración/);assert.doesNotMatch(result.reply,/Tengo un hueco/);
});
test('Huecos de 90 minutos respetan el cierre y el intervalo completo antes de otra cita',async t=>{
 t.mock.method(User,'findOne',()=>({select:async()=>({businessHours:[0,1,2,3,4,5,6].map(day=>({day,enabled:true,open:8,close:14})),calendar:{country:'ES',state:'VC',municipality:'Alicante',timeZone:'Europe/Madrid'}})}));
 t.mock.method(Appointment,'find',()=>({lean:async()=>[]}));
 const slots=await getAvailableSlots('x',[],90);
 const day=Object.keys(slots)[1]; assert.ok(day); assert.ok(slots[day].General.hours.includes(12)); assert.ok(!slots[day].General.hours.includes(13));
});
