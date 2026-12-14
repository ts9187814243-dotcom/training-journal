import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadBar, equipment, warmupSets, records, scores, alternatives, changePair, pendingPartner
} from '../public/js/training.js';
import { planFromLog, readBackup, sessionEntries, workoutStats } from '../public/js/journal.js';
import { calendarStats } from '../public/js/calendar.js';

test('plate calculator chooses matching pairs, including non-greedy and fractional loads', () => {
  assert.deepEqual(loadBar(100,20,[25,20,10,5]),{total:100,exact:true,side:[20,20]});
  assert.deepEqual(loadBar(145,45,[35,25,10]),{total:145,exact:true,side:[25,25]});
  assert.deepEqual(loadBar(22.5,20,[1.25]),{total:22.5,exact:true,side:[1.25]});
  assert.deepEqual(loadBar(97,20,[20,10]),{total:80,exact:false,side:[20,10]});
  assert.deepEqual(loadBar(20,20,[]),{total:20,exact:true,side:[]});
  for(const target of [19,NaN,Infinity,1e9]) assert.equal(loadBar(target,20,[1]),null);
  for(const {bar,plates} of Object.values(equipment)){
    for(let target=bar;target<=300;target+=0.5){
      const {total,side}=loadBar(target,bar,plates);
      assert.equal(bar+2*side.reduce((sum,n)=>sum+n,0),total);
      assert.ok(total<=target);
    }
  }
});

test('warm-up sets respect minimum, step, working weight and duplicate rounding', () => {
  assert.deepEqual(warmupSets(100,20,2.5).map(s=>[s.w,s.r]),[[40,8],[60,5],[80,3]]);
  assert.deepEqual(warmupSets(22.5,20,2.5),[{w:20,r:8,warmup:true}]);
  assert.deepEqual(warmupSets(20,20,2.5),[]);
  assert.deepEqual(warmupSets(50,0,0),[]);
});

test('supersets use working rounds in either order and never link to omitted sets', () => {
  const a={ex:'A',sets:[{w:10,r:10,warmup:true,done:true},{w:50,r:5,done:true},{w:50,r:5}]};
  const b={ex:'B',sets:[{seconds:10},{seconds:20}]};
  const c={ex:'C',sets:[{w:30,r:7}]};
  const entries=[a,b,c];
  changePair(entries,a,b);
  assert.equal(pendingPartner(entries,a,a.sets[0]),null);
  assert.equal(pendingPartner(entries,a,a.sets[1]),b);
  assert.equal(sessionEntries(entries,true)[0].partner,undefined);
  b.sets[0].done=true;
  assert.equal(pendingPartner(entries,b,b.sets[0]),null);
  b.sets[1].done=true;
  assert.equal(pendingPartner(entries,b,b.sets[1]),a);
  changePair(entries,c,b);
  assert.equal(a.partner,undefined);
  assert.equal(b.partner,'C');
  changePair(entries,c);
  assert.equal(b.partner,undefined);
});

test('duration and warm-up data survive save, history, plan and backup, without live timers', () => {
  const raw=[
    {ex:'Press',partner:'Hold',sets:[{w:30,r:8,warmup:true},{w:60,r:5}]},
    {ex:'Hold',partner:'Press',sets:[{w:5,seconds:'45',clock:{elapsed:45000,since:null}}]}
  ];
  const entries=sessionEntries(raw);
  assert.deepEqual(entries[1].sets,[{w:5,seconds:45}]);
  assert.deepEqual(workoutStats(entries),{total:3,sets:3,reps:5,volume:300,warmups:1,seconds:45});
  const log={name:'Test',date:'2026-12-14',entries};
  const plan=planFromLog(log);
  assert.deepEqual(plan.pairs,[['Press','Hold']]);
  assert.deepEqual(plan.prescriptions.Hold,entries[1].sets);
  assert.equal(plan.prescriptions.Press[0].warmup,true);
  const restore=()=>readBackup(JSON.stringify({logs:[log],workouts:[plan]}));
  assert.deepEqual(restore().logs,[log]);
  assert.deepEqual(restore().workouts,[plan]);
  plan.pairs.push(['Press','Hold']);
  assert.throws(restore);
  plan.pairs.pop();
  entries[1].sets[0].seconds=0;
  assert.throws(restore);
  assert.throws(()=>sessionEntries(entries));
});

test('records require a prior benchmark and never treat seconds or warm-ups as reps or tonnage', () => {
  const before=[{w:5,seconds:30}];
  const now=[{w:10,seconds:40},{w:200,r:3,warmup:true}];
  assert.deepEqual(records(now,scores([])),[]);
  assert.deepEqual(records(now,scores(before)),[{metric:'seconds',value:40}]);
  const logs=[before,now].map((sets,i)=>({date:'2026-12-1'+i,entries:[{ex:'Hold',sets}]}));
  const {days,totals}=calendarStats(logs,'2026-12','2026-12-14',3);
  assert.deepEqual(totals,{workouts:2,sets:2,volume:0});
  assert.deepEqual(days.get('2026-12-11').records,[{exercise:'Hold',metric:'seconds',value:40}]);
});

test('alternatives prioritize similar movements, excluding exercises already planned', () => {
  const library=[
    {n:'Жим штанги лёжа',p:'bench',g:'Грудь',e:'Штанга'},
    {n:'Сведение рук в кроссовере',p:'crossover',g:'Грудь',e:'Блок'},
    {n:'Жим гантелей лёжа',p:'dbbench',g:'Грудь',e:'Гантели'},
    {n:'Подтягивания',p:'pull',g:'Спина',e:'Свой вес'}
  ];
  const result=alternatives(library,library[0].n,[library[0].n]);
  assert.deepEqual(result.map(i=>i.p),['dbbench','crossover']);
});
