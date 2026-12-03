import test from "node:test";
import assert from "node:assert/strict";
import {collectCommits,syncChangelog,commitMessage} from "../monitor.mjs";
const sha=n=>n.toString(16).padStart(40,"0");
const row=n=>({sha:sha(n),commit:{message:"Fix "+n+"\nDetails",author:{name:"Developer"}}});
test("first run posts latest commit once without historical spam or changing release cursor",async()=>{
    const state={announcement:"55",changelog:"55"},posted=[];
    await syncChangelog(state,async()=>{},async m=>posted.push(m),async()=>[row(10)],()=>{});
    assert.equal(state.commitHead,sha(10));assert.equal(state.announcement,"55");assert.equal(posted.length,1);
    await syncChangelog(state,async()=>{},async()=>assert.fail("duplicate post"),async()=>[row(10)],()=>{});
});
test("migrates an older silent baseline once",async()=>{
    const state={commitHead:sha(10),announcement:"55"},posted=[];
    await syncChangelog(state,async()=>{},async m=>posted.push(m),async()=>[row(10)],()=>{});
    assert.equal(posted.length,1);assert.equal(state.commitDeliveryVersion,2);
    await syncChangelog(state,async()=>{},async()=>assert.fail("duplicate post"),async()=>[row(10)],()=>{});
});
test("comparison paginates and includes every commit",async()=>{
    const rows=Array.from({length:105},(_,i)=>row(i+2));
    const result=await collectCommits(sha(1),sha(106),async url=>{
        assert.match(url,new RegExp(sha(1)+"\\.\\.\\."+sha(106)));
        const page=Number(new URL(url).searchParams.get("page"));
        return {status:"ahead",total_commits:105,commits:rows.slice((page-1)*100,page*100)};
    });
    assert.equal(result.commits.length,105);assert.equal(result.commits.at(-1).sha,sha(106));
});
test("posts all new commits in batches and resumes after send failure",async()=>{
    const state={commitHead:sha(1),announcement:"55"},posted=[];
    const rows=Array.from({length:9},(_,i)=>row(i+2));
    let calls=0,saved;
    const get=async url=>{calls++;return url.includes("/compare/")?{status:"ahead",total_commits:9,commits:rows}:[row(10)];};
    const save=async()=>{saved=structuredClone(state);};
    await assert.rejects(syncChangelog(state,save,async m=>{if(posted.length===1)throw Error("Discord failed");posted.push(m);},get),/Discord failed/);
    assert.equal(saved.commitPending.offset,4);
    assert.equal(saved.commitHead,sha(1));
    await syncChangelog(state,save,async m=>posted.push(m),get);
    assert.equal(calls,2);
    assert.equal(posted.length,3);
    assert.equal(state.commitHead,sha(10));
    assert.equal(state.commitPending,undefined);
    assert.equal(state.announcement,"55");
    for(const row of rows)assert.equal(posted.filter(m=>m.embeds[0].description.includes("/commit/"+row.sha)).length,1);
    await syncChangelog(state,save,async()=>assert.fail("duplicate post"),get);
});
test("commit messages are bounded and use stable nonce",()=>{
    const item={sha:sha(1),subject:"*".repeat(200),body:"_".repeat(220),author:"[".repeat(80)};
    const m=commitMessage(Array(4).fill(item),sha(2),0);
    // Markdown escaping may expand input. Discord's description limit is 4096.
    assert.ok(m.embeds[0].description.length<=4096);
    assert.equal(m.nonce,commitMessage([item],sha(2),0).nonce);
    assert.notEqual(m.nonce,commitMessage([item],sha(2),4).nonce);
});

test("Markdown escaping preserves commit text without injecting markup",()=>{
    const m=commitMessage([{sha:sha(1),subject:"Fix *bold* [link]",body:"Use _safe_ text",author:"Dev"}],sha(1),0);
    assert.ok(m.embeds[0].description.includes("Fix \\*bold\\* \\[link\\]"));
    assert.ok(m.embeds[0].description.includes("Use \\_safe\\_ text"));
});
