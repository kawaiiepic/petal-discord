import test from "node:test";
import assert from "node:assert/strict";
import {syncCommands,commands,sameCommand} from "../scripts/register-discord-commands.mjs";
const opts={app:"1525744175272951909",guild:"1575009819599966318",token:"test-token",log:()=>{}};
const desired=commands.slice(0,3);
const remote=desired.map((c,i)=>({...c,id:String(i+1),default_member_permissions:c.default_member_permissions??null,options:(c.options??[]).map(o=>({...o,required:!!o.required,autocomplete:!!o.autocomplete})),version:"123"}));
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers});
test("unchanged commands cause no writes",async()=>{
    const calls=[];
    const r=await syncCommands({...opts,desired,request:async(url,init)=>{calls.push(init.method);return json(remote);}});
    assert.deepEqual(calls,["GET"]);
    assert.equal(r.unchanged,3);
});
test("429 honors retry_after, resumes missing commands, updates existing and deletes only retired",async()=>{
    const calls=[],sleeps=[];let throttled=false;
    const r=await syncCommands({...opts,desired,sleep:async ms=>sleeps.push(ms),request:async(url,init)=>{
        calls.push([init.method,url.split("/").at(-1)]);
        if(init.method==="GET")return json([remote[0],{...remote[1],description:"Old"},{id:"8",name:"bug-report",type:1},{id:"9",name:"other",type:1}]);
        if(init.method==="POST"&&!throttled){throttled=true;return json({retry_after:2.5},429);}
        if(init.method==="DELETE")return new Response(null,{status:204});
        return json({});
    }});
    assert.deepEqual(r,{created:1,updated:1,unchanged:1,removed:1});
    assert.deepEqual(calls,[["GET","commands"],["PATCH","2"],["POST","commands"],["POST","commands"],["DELETE","8"]]);
    assert.ok(sleeps[0]>=2500);
});
test("permission changes are detected",()=>{assert.equal(sameCommand(remote[0],{...desired[0],default_member_permissions:null}),false);});
test("permanent errors do not exit process",async()=>{await assert.rejects(syncCommands({...opts,request:async()=>json({},403)}),/HTTP 403/);});
