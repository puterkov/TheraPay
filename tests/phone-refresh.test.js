import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mobileOnly,mapMorningClient,selectedPayload,contactChanges} from '../onboarding/model.js';
import {sandboxPlan_} from '../onboarding/contact-policy.js';
import {readFresh,mergeDraft,checkCards} from '../onboarding/refresh.js';
const client=(id,extra={})=>({id,name:'sample '+id,active:true,emails:[],...extra});
const map=c=>mapMorningClient(c,350);
test('pasted Israeli mobiles remain identical in selection, sync and import payload',()=>{
 for(const phone of ['\u200e+972 58-123-4567\u200f','\u2066+972\u00a058‑123–4567\u2069','+972 (0)58−123־4567','+972-058-123-4567','00972 58-123-4567','058\u200b123\u00ad4567']){
   const c=client('A',{phone});
   assert.equal(mobileOnly(phone),'0581234567');
   assert.equal(sandboxPlan_([],[c],350)[0].after.phone,'0581234567');
   assert.equal(selectedPayload([{...map(c),phone,selected:true}],true)[0].phone,'0581234567');
 }
 for(const bad of ['+1 58-123-4567','+972-2-1234567','0581234567 extension','0581234567/0501234567','+0581234567','++972581234567','058123456','+97200581234567'])assert.equal(mobileOnly(bad),'');
});
test('draft merge uses Morning IDs, preserves edits and unchecks inactive, missing and new clients',()=>{
 const a=client('A',{phone:'0581234567',emails:['a@example.org']});
 const b=client('B',{phone:'0525555555',emails:['b@example.org']});
 const before=[a,b,client('C'),client('D')].map(c=>({...map(c),selected:true}));
 Object.assign(before[0],{phone:'',phoneEdited:true,email:'private@example.org',rate:'430',rateEdited:true});
 const {merged,unavailable}=mergeDraft(before,[{...b,phone:'0505555555'},client('E'),{...a,emails:['new@example.org']},client('C',{active:false})],map);
 assert.equal(unavailable,2);
 assert.deepEqual(merged.map(c=>c.selected),[true,false,true,false]);
 assert.equal(merged[0].phone,'0505555555');
 assert.equal(merged[2].phone,'');assert.equal(merged[2].rate,'430');
 assert.equal(merged[2].email,'private@example.org');
 assert.deepEqual(merged[2].originalEmails,['new@example.org']);
 assert.deepEqual(contactChanges(merged,true).map(c=>c.id),['A']);
});
test('only selected active clients missing a valid phone are checked, in bounded batches',async()=>{
 const clients=Array.from({length:10},(_,i)=>client('c'+i));
 clients[0].phone='0581234567';clients[1].active=false;clients[2].mobile='0525555555';
 const ids=new Set(clients.slice(0,-1).map(c=>c.id));
 const calls=[];
 await checkCards(clients,ids,async(action,{ids})=>{
   assert.equal(action,'getMorningPhones');calls.push(ids);
   return {environment:'production',phones:ids.map(id=>({id,mobile:'0511234567'}))};
 },'production',()=>{});
 assert.deepEqual(calls,[['c3','c4','c5','c6','c7'],['c8']]);
 assert.equal(clients[8].mobile,'0511234567');
 assert.equal(clients[9].mobile,undefined);
});
test('unverified replies and interrupted batches never partially update contacts',async()=>{
 const clients=Array.from({length:6},(_,i)=>client('c'+i));
 const ids=new Set(clients.map(c=>c.id));
 for(const invalid of [{environment:'sandbox',phones:[{id:'c5',mobile:''}]},{environment:'production',phones:[{id:'A',mobile:''}]},null]){
   await assert.rejects(checkCards(clients,ids,async(action,{ids})=>{
     if(ids.length===1){if(!invalid)throw Error('offline');return invalid;}
     return {environment:'production',phones:ids.map(id=>({id,mobile:'0511234567'}))};
   },'production',()=>{}));
   assert.ok(clients.every(c=>c.mobile===undefined));
 }
});
test('incomplete re-read cannot replace the saved list',async()=>{
 await assert.rejects(readFresh(async page=>({items:page===1?[client('A')]:[],page,total:2,pages:2}),()=>{}),/במלואה/);
});
