import assert from 'node:assert/strict';
import test from 'node:test';
await import('../assets/dashboard/dashboard-draft.js');
const {create}=globalThis.AgentControlDraft;
function storage(){
  const data=new Map();
  return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
}
test('reload restores unsubmitted task text without executing or auto-submitting anything',()=>{
  const data=storage(),first=create(data);first.save('review this task');
  assert.equal(create(data).read(),'review this task');
  assert.equal(create(data).pending,false);
});
test('successful acknowledgement clears only the submitted draft',()=>{
  const data=storage(),draft=create(data);
  assert.equal(draft.begin('old task'),true);assert.equal(draft.begin('duplicate'),false);
  assert.equal(draft.succeeded('old task','new task'),false);
  assert.equal(draft.read(),'new task');
  assert.equal(draft.begin('new task'),true);
  assert.equal(draft.succeeded('new task','new task'),true);
  assert.equal(draft.read(),'');
});
test('uncertain transport outcome keeps the draft and cannot duplicate a POST',()=>{
  const draft=create(storage());assert.equal(draft.begin('maybe accepted'),true);
  draft.uncertain('maybe accepted');
  assert.equal(draft.read(),'maybe accepted');
  assert.equal(draft.pending,false); // Only the human may submit again.
});
test('storage unavailable cannot block user-controlled input',()=>{
  const broken={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');},removeItem(){throw Error('blocked');}};
  const draft=create(broken);assert.equal(draft.read(),'');
  assert.equal(draft.begin('one'),true);assert.equal(draft.succeeded('one','one'),true);
});
