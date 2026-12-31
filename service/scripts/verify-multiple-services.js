require('dotenv').config();
const assert = require('node:assert/strict'); const mongoose = require('mongoose');
const User = require('../models/user'); const Record = require('../models/record'); const Appointment = require('../models/appointment');
const { generateReply } = require('../services/ai'); const OpenAI = require('openai');
const database = 'atomic_multi_service_' + Date.now();
(async()=>{
 await mongoose.connect(process.env.MONGO_URI,{dbName:database});
 try {
  const user=await User.create({id:'test',businessType:'taller',ia:true,workers:[{id:'m',name:'Ana'}],calendar:{country:'ES',state:'VC',municipality:'Alicante',timeZone:'Europe/Madrid'},businessHours:[0,1,2,3,4,5,6].map(day=>({day,enabled:true,open:8,close:14}))});
  await Record.create({clientId:'test',userId:'contact',messages:[]});
  const context='Cambio de aceite: 45 minutos, 89 euros. Revision pre-ITV: 30 minutos, 35 euros. Diagnosis electronica: 30 minutos, 45 euros.';
  const client=new OpenAI({timeout:30000,maxRetries:1});const history=[];let draft={};let turn=0;
  async function send(text,source=context){ const r=await generateReply(user.id,'contact',text,'Cliente',user,client,source,history,0,'turn-'+(++turn),draft);draft=r.bookingDraft;history.push({role:'user',content:text},{role:'assistant',content:r.reply});console.log(JSON.stringify({text,reply:r.reply,duration:draft?.duration,vehicle:draft?.vehicle}));return r; }
  await send('Hola, que servicios teneis y a que precio?');
  await send('Me podeis hacer todo a mi coche? Es un polo del 2016');
  assert.match(draft.vehicle,/Volkswagen Polo.*2016/i);assert.equal(draft.services.length,3);assert.equal(draft.duration,105);
  await send('Todos los servicios y es para un Volkswagen polo');assert.equal(draft.duration,105);assert.match(draft.vehicle,/2016/);
  await send('Vale, reserva el hueco que has propuesto');
  const booked=await Appointment.findOne({userId:'test'});assert.ok(booked);assert.equal(booked.duration,105);assert.match(booked.vehicle,/2016/);
  assert.equal(await Appointment.countDocuments({userId:'test'}),1);
  console.log('PASS real OpenAI: Polo, year, all services, 105-minute persisted appointment');
 } finally {await mongoose.connection.dropDatabase();await mongoose.disconnect();}
})().catch(e=>{console.error(e);process.exitCode=1});
