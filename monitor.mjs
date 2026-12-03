import {readFile,writeFile,rename,mkdir} from "node:fs/promises";
const dir=process.env.DISCORD_STATE_DIR||"/app/state",file=dir+"/monitor.json";
const channelId=s=>/^\d{17,20}$/.test(s??"")?s:null;
const options={allowedMentions:{parse:[]}};
async function send(client,id,message){
    const channel=await client.channels.fetch(id);
    if(!channel?.isTextBased()||!channel.isSendable())throw Error("Channel cannot receive messages");
    await channel.send({...message,...options});
}
async function fetchJson(url){const response=await fetch(url,{headers:{Accept:"application/json","User-Agent":"Petal-Discord"},signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error("HTTP "+response.status);return response.json();}
export function startMonitoring(client){
    const releaseChannel=channelId(process.env.DISCORD_ANNOUNCEMENTS_CHANNEL_ID),changelog=channelId(process.env.DISCORD_CHANGELOG_CHANNEL_ID),statusChannel=channelId(process.env.DISCORD_STATUS_CHANNEL_ID);
    if(!releaseChannel&&!changelog&&!statusChannel)return;
    let running=false,initialized=false,state={},failures=0,successes=0;
    const save=async()=>{await mkdir(dir,{recursive:true});await writeFile(file+".tmp",JSON.stringify(state),{mode:0o600});await rename(file+".tmp",file);};
    async function tick(){
        if(running||!client.isReady())return;running=true;
        try{
            if(!initialized){
                try{state=JSON.parse(await readFile(file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;state={};}
                initialized=true;
            }
            if(releaseChannel||changelog){
                try{
                    const releases=await fetchJson("https://api.github.com/repos/kawaiiepic/Petal/releases?per_page=10");
                    const newest=releases.find(x=>!x.draft&&!x.prerelease);
                    if(newest){
                        for(const [key,id,details] of [["announcement",releaseChannel,false],["changelog",changelog,true]]){
                            if(!id)continue;
                            if(!state[key]){state[key]=String(newest.id);await save();continue;}
                            if(state[key]!==String(newest.id)){
                                if(details&&id===releaseChannel){state[key]=String(newest.id);await save();continue;}
                                await send(client,id,{embeds:[{title:"🌸・"+(newest.name||newest.tag_name).slice(0,180),url:newest.html_url,color:15245503,description:details?(newest.body||"See GitHub for details.").slice(0,3800):"A new Petal release is available!\n\n"+(newest.body||"See GitHub for details.").slice(0,1200),footer:{text:"Made with love by BlossomVale ♡"}}]});
                                state[key]=String(newest.id);await save();
                            }
                        }
                    }
                }catch{console.error("Petal release monitor could not check or post releases");}
            }
            if(statusChannel){
                let healthy=false;
                try{const r=await fetch("https://petal-backend.blossomvale.dev/health",{signal:AbortSignal.timeout(10000)});healthy=r.ok;}catch{}
                if(healthy){successes++;failures=0;}else{failures++;successes=0;}
                const next=failures>=2?"offline":successes>=2?"online":null;
                if(next&&next!==state.health){
                    if(state.health||next==="offline")await send(client,statusChannel,{embeds:[{title:next==="online"?"🌸・Petal is back online":"⚠️・Petal service interruption",description:next==="online"?"The backend health check is responding again.":"The backend health check failed twice. We will post a recovery update when it responds again.",color:next==="online"?15245503:16753920}]});
                    state.health=next;await save();
                }
            }
        }catch{console.error("Petal monitoring failed; check state volume and channel permissions");}
        finally{running=false;}
    }
    void tick();setInterval(()=>void tick(),120000).unref();
}
