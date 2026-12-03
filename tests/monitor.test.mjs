import test from "node:test";
import assert from "node:assert/strict";
import {collectCommits,syncChangelog,syncRelease,commitMessage,withRolePing,selectNotificationRole} from "../monitor.mjs";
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

test("notification roles resolve uniquely or by explicit ID",()=>{
    const guild="111111111111111111",developer="222222222222222222",release="333333333333333333";
    const roles=[{id:guild,name:"@everyone"},{id:developer,name:"Developer"},{id:release,name:"New Releases"}];
    assert.equal(selectNotificationRole(roles,null,"Developer",guild).id,developer);
    assert.equal(selectNotificationRole(roles,null,"New Releases",guild).id,release);
    assert.equal(selectNotificationRole(roles,release,"Developer",guild).id,release);
    assert.equal(selectNotificationRole([...roles,{id:"444444444444444444",name:"Developer"}],null,"Developer",guild),null);
    assert.equal(selectNotificationRole(roles,guild,"Developer",guild),null);
    assert.equal(selectNotificationRole(roles,"invalid","Developer",guild),null);
});
test("notification allows only the chosen role and no mass mentions",()=>{
    const id="222222222222222222",guild="111111111111111111";
    const message={embeds:[{description:"@everyone <@&333333333333333333>"}]};
    const ping=withRolePing(message,id,guild);
    assert.equal(ping.content,"<@&"+id+">");
    assert.deepEqual(ping.allowedMentions,{parse:[],roles:[id],users:[]});
    assert.deepEqual(withRolePing(message,guild,guild).allowedMentions,{parse:[],roles:[],users:[]});
    assert.equal(withRolePing(message,null,guild).content,undefined);
});

test("decorative names resolve safely without selecting unrelated or ambiguous roles",()=>{
    const guild="111111111111111111",developer="222222222222222222",release="333333333333333333";
    const roles=[{id:developer,name:"💻・𝓓𝓮𝓿𝓮𝓵𝓸𝓹𝓮𝓻"},{id:release,name:"🌸 New Releases"}];
    assert.equal(selectNotificationRole(roles,null,"Developer",guild).id,developer);
    assert.equal(selectNotificationRole(roles,null,"New Releases",guild).id,release);
    assert.equal(selectNotificationRole([...roles,{id:"444444444444444444",name:"developer"}],null,"Developer",guild),null);
    assert.equal(selectNotificationRole([{id:developer,name:"Developer Team"}],null,"Developer",guild),null);
});

const stableRelease=(id=100)=>({id,tag_name:"v0.3."+id,name:"Petal test release",draft:false,prerelease:false,assets:["app-release.apk","petal-linux-x64.tar.gz","petal-windows-x64.zip","petal.ipa"].map(name=>({name,state:"uploaded",size:10}))});
test("release announces current stable release once even after old silent baseline",async()=>{
    const channel="1577881908459601930",state={announcement:"100"},posts=[];
    const get=async url=>{assert.ok(url.endsWith("/releases/latest"));return stableRelease();};
    assert.equal(await syncRelease(state,channel,async()=>{},async m=>posts.push(m),get,()=>{}),true);
    assert.equal(state.releaseDelivery[channel],"100");
    assert.equal(posts.length,1);
    assert.equal(await syncRelease(state,channel,async()=>{},async()=>assert.fail("duplicate release"),get,()=>{}),false);
    assert.equal(await syncRelease(state,"222222222222222222",async()=>{},async m=>posts.push(m),get,()=>{}),true);
    assert.equal(posts.length,2);
    assert.equal(await syncRelease(state,channel,async()=>{},async m=>posts.push(m),async()=>stableRelease(101),()=>{}),true);
    assert.equal(state.releaseDelivery[channel],"101");
});
test("release waits for assets and retries unsuccessful delivery",async()=>{
    const state={},channel="1577881908459601930",latest=stableRelease();
    assert.equal(await syncRelease(state,channel,async()=>assert.fail("premature state save"),async()=>assert.fail("premature post"),async()=>({...latest,assets:latest.assets.slice(1)}),()=>{}),false);
    await assert.rejects(syncRelease(state,channel,async()=>assert.fail("premature state save"),async()=>{throw Error("send failed");},async()=>latest,()=>{}),/send failed/);
    assert.equal(state.releaseDelivery,undefined);
    assert.equal(await syncRelease(state,channel,async()=>{},async()=>{},async()=>latest,()=>{}),true);
});
