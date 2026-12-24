import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {appointmentText,clashes,defaults,israelNow,weekSlots,plusDays} from '../scheduling/shared.js';
const server=readFileSync('scheduling/Server.gs','utf8');
const random=()=>randomBytes(32).toString('hex');
const owner=random(),token=random();
const date=plusDays(israelNow(),3),a=date+'T10:00',b=date+'T11:00';
function fixture(){
  let now=Date.now(),locked=false;
  const values={},store={getProperties:()=>({...values}),setProperty:(k,v)=>values[k]=v,deleteProperty:k=>delete values[k]};
  const env={Date:class extends Date{static now(){return now;}},
    PropertiesService:{getScriptProperties:()=>store},LockService:{getScriptLock:()=>({tryLock(){locked=true;return true;},releaseLock(){locked=false;}})},
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(_,s)=>Array.from(createHash('sha256').update(s).digest()),formatDate:israelNow,
      parseDate:s=>{const base=Date.parse(s+'Z');return new Date(base-(Date.parse(israelNow(new Date(base))+'Z')-base));}}};
  vm.runInNewContext(server,env);
  function call(op,data={}){
    const result=env.schedule_({op,...data});
    assert.ok(!locked);return JSON.parse(JSON.stringify(result));
  }
  return {call,values,advance:n=>now+=n,create:(extra={})=>call('create',{owner,patient:'PAT-DEMO-1',duration:50,reason:0,token,slots:[a,b],...extra})};
}
test('single use, no private clinic fields, separate owner capabilities',()=>{
 const {call,create,values}=fixture();
 const id=create().offers[0].id;
 assert.equal(create().offers.length,1);
 assert.deepEqual(call('list',{owner:random()}).offers,[]);
 assert.ok(call('list',{owner:token}).offers.length===0);
 assert.ok(call('open',{token:owner}).error);
 assert.ok(!JSON.stringify(values).includes(token));
 const data=call('open',{token});
 assert.deepEqual(Object.keys(data).sort(),['duration','slots','until']);
 assert.ok(call('reply',{token,answer:date+'T12:00'}).error);
 assert.ok(call('reply',{token,answer:a}).accepted);
 assert.deepEqual(call('reply',{token,answer:b}),{received:true});
 assert.equal(call('list',{owner}).offers[0].answer,a);
 assert.ok(call('log',{id,owner:random()}).error);
 assert.ok(call('cancel',{owner,id,expected:'waiting'}).error);
 assert.ok(call('confirm',{owner,id}).error);
 assert.equal(call('log',{owner,id}).offers[0].status,'logged');
 assert.equal(call('confirm',{owner,id}).offers[0].status,'confirmed');
});
test('decline, cancel and timeout release all slots and invalidate links',()=>{
 for(const mode of ['none','cancel','expire']){
  const {create,call,advance}=fixture(),id=create().offers[0].id;
  if(mode==='none')call('reply',{token,answer:'none'});
  if(mode==='cancel')call('cancel',{owner,id,expected:'waiting'});
  if(mode==='expire')advance(86400001);
  assert.ok(!call('reply',{token,answer:b}).accepted);
  assert.ok(create({token:random()}).offers);
 }
});
test('release alternatives after selection, keep overlaps reserved',()=>{
 const {create,call}=fixture();create();
 assert.ok(create({token:random(),slots:[b]}).error);
 call('reply',{token,answer:a});
 assert.ok(create({token:random(),slots:[b]}).offers);
 assert.ok(create({token:random(),slots:[date+'T10:45']}).error);
 assert.ok(create({token:random(),owner:random()}).offers);
});
test('reject malformed requests and limit sandbox retention',()=>{
 const {create,call,advance,values}=fixture();
 for(const bad of [{slots:[]},{slots:[a,a]},{patient:'PAT-1'},{slots:['2020-01-01T12:00']},{slots:['2027-02-31T11:00']},{duration:-1},{token:''},{reason:3}])assert.ok(create(bad).error);
 create();advance(8*86400000);call('list',{owner});assert.deepEqual(values,{});
});
test('office hours, extra slots, WhatsApp messages, client collision indicator',()=>{
 const rows=weekSlots('2026-11-08',defaults,'2026-11-08T09:30',['2026-11-09T14:30']);
 assert.equal(rows.length,4);assert.equal(rows[0][1][0],'2026-11-08T10:00');
 assert.equal(rows[1][1][0],'2026-11-09T14:30');
 assert.equal(rows[2][1].length,5);
 assert.equal(new Set([0,1,2].map(n=>appointmentText(n,'https://test.invalid'))).size,3);
 assert.ok(clashes(a,50,[{status:'waiting',slots:[a,b],duration:50}]));
 assert.ok(!clashes(b,50,[{status:'selected',answer:a,duration:50}]));
});
test('offer expiry is enforced by server and cannot change on retry',()=>{
 const {create,advance,call}=fixture();
 for(const hours of [0,73,1.5,'24',null])assert.ok(create({hours}).error);
 const offer=create({hours:2}).offers[0];
 assert.equal(offer.until-offer.created,7200000);
 assert.equal(create({hours:48}).offers[0].until,offer.until);
 advance(7199999);assert.ok(call('open',{token}).slots);
 advance(1);assert.ok(call('reply',{token,answer:a}).error);
});
test('old clients default to 24 hours',()=>{
 const offer=fixture().create().offers[0];assert.equal(offer.until-offer.created,86400000);
});
