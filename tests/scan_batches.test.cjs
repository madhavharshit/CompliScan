const test = require("node:test");
const assert = require("node:assert/strict");
const { batches, analyze } = require("../static/recapture.js");

const shots = Array.from({ length: 6 }, (_, i) => ({ name: "IMG"+i, file: { size: 2048 } }));
const noop = () => {};

function server() {
  const calls = [], images = [];
  return {
    calls,
    async send(group, target) {
      calls.push({group, target});
      const revision = calls.length - 1;
      images.push(...group.map((shot,i) => ({
        image_id: "image_" + (revision ? "recapture_" : "") + (i+1), filename: shot.name
      })));
      return { run_id: "abc", revision, images: [...images], compliance: {} };
    }
  };
}

test("six selected photos use one run with ordered, revision-checked additions", async () => {
  const api = server(), progress = [];
  const outcome = await analyze(shots,true,null,api.send,(...args)=>progress.push(args));
  assert.deepEqual(progress,[[0,3,0],[1,3,2],[2,3,4]]);
  assert.deepEqual(api.calls.map(c=>c.target),[
    null, {runId:"abc",count:2,revision:0,key:"package"}, {runId:"abc",count:4,revision:1,key:"package"}
  ]);
  assert.deepEqual(api.calls.flatMap(c=>c.group),shots);
  assert.equal(outcome.result.images.length,6);
  assert.deepEqual(outcome.remaining,[]);
});

test("cloud byte limit also splits pairs and local scans keep one request", () => {
  const files=[{file:{size:8*1024*1024}},{file:{size:5*1024*1024}},shots[0]];
  assert.deepEqual(batches(files,true).map(g=>g.length),[1,2]);
  assert.deepEqual(batches(files,false),[files]);
});

test("a rejected photo remains available while accepted positions stay saved",async ()=>{
  const api=server();
  const out=await analyze(shots.slice(0,3),true,null,async(group,target)=>{
    if (target) assert.equal(target.count,1);
    return api.send(group,target).then(r=>{
      if (!target) return {...r,images:[r.images[1]]};
      return {...r,images:r.images.slice(1)};
    });
  },noop);
  assert.deepEqual(out.remaining,[shots[0]]);
  assert.equal(out.result.revision,1);
  assert.equal(out.error,undefined);
});

test("a failed addition preserves the last save without replay or a second inspection",async ()=>{
  const api=server();
  let attempts=0;
  const interrupted=await analyze(shots,true,null,async(group,target)=>{
    attempts++;
    if (target) throw new Error("lost response");
    return api.send(group,target);
  },noop);
  assert.equal(attempts,2);
  assert.equal(interrupted.result.revision,0);
  assert.deepEqual(interrupted.remaining,shots.slice(2));
  assert.match(interrupted.error.message,/lost/);
});

test("failure before first save and stale revisions cannot advance the queue",async ()=>{
  const prior={key:"date",runId:"original",revision:5,count:2};
  for(const reply of [null,{}, {run_id:"new",revision:6}, {run_id:"original",revision:5}]){
    let calls=0;
    await assert.rejects(analyze(shots,true,prior,async(group,target)=>{
      assert.deepEqual(target,prior);
      calls++;
      if (!reply) throw new Error("offline");
      return {...reply,compliance:{},images:[{},{},{image_id:"image_stamp_1"}]};
    },noop));
    assert.equal(calls,1);
  }
});
