import {pathToFileURL} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
export const commands=[
    {name:"registration-panel",description:"Publish Petal's registration panel",type:1,default_member_permissions:"32"},
    {name:"register",description:"Privately receive a Petal registration code",type:1},
    {name:"registration-code",description:"Select the existing Petal code shared with Discord members",type:1,default_member_permissions:"32",options:[{name:"code",description:"Search invitations by label or select an available code",type:3,required:true,autocomplete:true,max_length:128}]},
    {name:"registration-status",description:"View live registration code usage and availability",type:1,default_member_permissions:"32"},
    {name:"registration-disable",description:"Stop issuing registration codes in Discord",type:1,default_member_permissions:"32"},
    {"name":"link","description":"Connect Discord from Petal Settings","type":1,"options":[{"name":"code","description":"Legacy pairing code for older Petal versions (optional)","type":3,"required":false,"max_length":16}]},
    {"name":"unlink","description":"Disconnect your Petal account","type":1},
    {"name":"profile","description":"View a public Petal profile or linked Discord member","type":1,"options":[{"name":"user","description":"Discord member sharing their profile (optional)","type":6,"required":false},{"name":"name","description":"Public Petal profile name or ID (no linking needed)","type":3,"required":false,"max_length":100}]},
    {"name":"profile-sharing","description":"Choose whether other members can view your profile name","type":1,"options":[{"name":"enabled","description":"Share your linked profile name","type":5,"required":true}]},
    {"name":"stats","description":"View your private Petal watching statistics","type":1},
    {"name":"friends","description":"View the Petal profiles you follow","type":1},
    {"name":"movie","description":"Find a movie on TMDB","type":1,"options":[{"name":"name","description":"Movie title","type":3,"required":true,"max_length":100}]},
    {"name":"show","description":"Find a TV show or anime on TMDB","type":1,"options":[{"name":"name","description":"Show title","type":3,"required":true,"max_length":100}]},
    {"name":"recommend","description":"Get a recommendation based on your liked titles","type":1},
    {"name":"watchlist","description":"View your private recent watchlist","type":1},
    {"name":"watchparty","description":"Organize a community watch party","type":1,"options":[{"name":"title","description":"Movie or show title","type":3,"required":true,"max_length":100},{"name":"time","description":"ISO date and time including timezone","type":3,"required":true,"max_length":100}]},
    {"name":"upcoming","description":"Show upcoming movies and TV shows","type":1},
    {"name":"episode-reminders","description":"Opt into private DMs for watchlisted shows","type":1,"options":[{"name":"enabled","description":"Enable episode reminders","type":5,"required":true}]},
    {"name":"poll","description":"Publish a feature poll","type":1,"default_member_permissions":"32","options":[{"name":"question","description":"Poll question","type":3,"required":true,"max_length":200},{"name":"choices","description":"2–10 choices separated by |","type":3,"required":true,"max_length":500}]},
    {"name":"admin-stats","description":"View aggregate Petal account statistics","type":1,"default_member_permissions":"32"},
    {"name":"registration-create","description":"Generate a new Petal invitation","type":1,"default_member_permissions":"32","options":[{"name":"label","description":"Invitation label","type":3,"required":true,"max_length":100},{"name":"uses","description":"Maximum successful registrations","type":4,"required":true,"min_value":1,"max_value":1000}]},
    {"name":"registration-revoke","description":"Revoke a Petal invitation","type":1,"default_member_permissions":"32","options":[{"name":"code","description":"Full invitation code","type":3,"required":true,"max_length":128}]},
    {"name":"status","description":"Check the Petal backend and database","type":1},
];
const retired=new Set(["bug-report","suggest"]);
const normalizeOption=o=>({
    type:o.type,name:o.name,description:o.description,required:!!o.required,autocomplete:!!o.autocomplete,
    min_length:o.min_length??null,max_length:o.max_length??null,min_value:o.min_value??null,max_value:o.max_value??null,
    choices:(o.choices??[]).map(c=>({name:c.name,value:c.value})),options:(o.options??[]).map(normalizeOption),channel_types:o.channel_types??[]
});
const normalize=c=>({type:c.type??1,name:c.name,description:c.description,default_member_permissions:c.default_member_permissions??null,options:(c.options??[]).map(normalizeOption)});
export const sameCommand=(a,b)=>JSON.stringify(normalize(a))===JSON.stringify(normalize(b));
export async function syncCommands({app=process.env.DISCORD_APP_ID,guild=process.env.DISCORD_GUILD_ID,token=process.env.DISCORD_BOT_TOKEN?.trim(),request=fetch,sleep=delay,log=console.log,desired=commands}={}){
    if(!/^\d{17,20}$/.test(app??"")||!/^\d{17,20}$/.test(guild??"")||!token)throw Error("Set DISCORD_APP_ID, DISCORD_GUILD_ID and DISCORD_BOT_TOKEN.");
    const url="https://discord.com/api/v10/applications/"+app+"/guilds/"+guild+"/commands";
    const headers={Authorization:"Bot "+token,"Content-Type":"application/json"};
    let notBefore=0;
    async function wait(ms){while(ms>0){const chunk=Math.min(ms,2147480000);await sleep(chunk);ms-=chunk;}}
    async function call(method,path="",body){
        for(;;){
            if(notBefore>Date.now())await wait(notBefore-Date.now());
            const res=await request(url+path,{method,headers,...(body!==undefined?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
            if(res.status===429){
                let data={};try{data=await res.json();}catch{}
                const seconds=[data?.retry_after,res.headers.get("Retry-After"),res.headers.get("X-RateLimit-Reset-After")].filter(v=>v!==null&&v!==undefined&&v!=="").map(Number).filter(v=>Number.isFinite(v)&&v>=0);
                const ms=Math.max(1000,Math.ceil((seconds.length?Math.max(...seconds):60)*1000))+250;
                log("Discord command sync rate limited; retrying in "+Math.ceil(ms/1000)+"s (bot stays online).");
                await wait(ms);notBefore=0;continue;
            }
            if(res.headers.get("X-RateLimit-Remaining")==="0"){
                const seconds=Number(res.headers.get("X-RateLimit-Reset-After")??"0");
                if(Number.isFinite(seconds)&&seconds>0)notBefore=Date.now()+Math.ceil(seconds*1000)+250;
            }
            if(!res.ok && !(method==="DELETE"&&res.status===404))throw Error("Discord command sync "+method+" failed (HTTP "+res.status+")");
            return res;
        }
    }
    const existing=await (await call("GET")).json();
    if(!Array.isArray(existing))throw Error("Unexpected Discord command list");
    let created=0,updated=0,unchanged=0,removed=0;
    for(const command of desired){
        const previous=existing.find(c=>c.type===(command.type??1)&&c.name===command.name);
        if(previous&&sameCommand(previous,command)){unchanged++;continue;}
        const body={...command,default_member_permissions:command.default_member_permissions??null,options:command.options??[]};
        if(previous){const {type,...edit}=body;await call("PATCH","/"+previous.id,edit);updated++;log("Updated /"+command.name);}
        else{await call("POST","",body);created++;log("Registered /"+command.name);}
    }
    for(const command of existing){
        if(command.type===1&&retired.has(command.name)){
            await call("DELETE","/"+command.id);removed++;log("Removed retired /"+command.name);
        }
    }
    log("Discord commands synced: "+created+" created, "+updated+" updated, "+unchanged+" unchanged, "+removed+" removed.");
    return {created,updated,unchanged,removed};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
    try{await syncCommands();}catch(error){console.error(error instanceof Error?error.message:"Command sync failed");process.exitCode=1;}
}
