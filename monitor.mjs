import {readFile,writeFile,rename,mkdir} from "node:fs/promises";
import {createHash} from "node:crypto";
const dir=process.env.DISCORD_STATE_DIR||"/app/state",file=dir+"/monitor.json";
const api="https://api.github.com/repos/kawaiiepic/Petal";
const channelId=s=>/^\d{17,20}$/.test(s??"")?s:null;
const shaPattern=/^[a-f0-9]{40}$/;
// Only explicitly selected roles may be notified. Never parse mentions in GitHub content.
export function withRolePing(message,roleId,guildId){
    const id=channelId(roleId);
    if(!id||id===guildId)return {...message,allowedMentions:{parse:[],roles:[],users:[]}};
    return {...message,content:"<@&"+id+">",allowedMentions:{parse:[],roles:[id],users:[]}};
}
// Prefer literal names, then tolerate decorative Unicode fonts, emoji,
 // punctuation, case and spacing. Never guess when multiple roles match.
const normalizedRoleName=name=>String(name??"").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
export function selectNotificationRole(roles,configuredId,name,guildId){
    const candidates=[...roles].filter(role=>channelId(role.id)&&role.id!==guildId&&!role.managed);
    if(configuredId)return candidates.find(role=>role.id===configuredId)??null;
    const exact=candidates.filter(role=>role.name===name);
    if(exact.length)return exact.length===1?exact[0]:null;
    const key=normalizedRoleName(name);
    const matches=candidates.filter(role=>key&&normalizedRoleName(role.name)===key);
    return matches.length===1?matches[0]:null;
}
async function send(client,id,message,roleName,roleOverride){
    const channel=await client.channels.fetch(id);
    if(!channel?.isTextBased()||!channel.isSendable())throw Error("Channel cannot receive messages");
    const guild=channel.guild;
    if(!guild||guild.id!==process.env.DISCORD_GUILD_ID)throw Error("Notification channel is not in the configured Petal guild");
    let role=null;
    try{
        const roles=await guild.roles.fetch();
        role=selectNotificationRole(roles.values(),roleOverride,roleName,guild.id);
    }catch(error){
        console.warn("Petal notification role fetch failed: "+(error instanceof Error?error.message:"unknown error")+"; trying guild cache");
        role=selectNotificationRole(guild.roles.cache.values(),roleOverride,roleName,guild.id);
    }
    if(!role){
        const variable=roleName==="Developer"?"DISCORD_DEVELOPER_ROLE_ID":"DISCORD_NEW_RELEASES_ROLE_ID";
        console.warn("Petal notification role not found or ambiguous: "+roleName+"; set "+variable+" to its numeric role ID. Sending without ping.");
    }else{
        console.log("Petal notification role resolved: "+roleName+" ("+role.id+")");
        const permissions=channel.permissionsFor?.(client.user);
        if(!role.mentionable&&!permissions?.has("MentionEveryone"))console.warn("Petal cannot notify "+roleName+" unless the role is mentionable or the bot has Mention Everyone in this channel.");
    }
    const posted=await channel.send(withRolePing(message,role?.id,guild.id));
    if(role)console.log("Petal notification posted with role mention: "+role.id+"; Discord recorded mention="+(posted.mentions?.roles?.has(role.id)??false));
}
let githubBlockedUntil=0;
async function fetchJson(url){
    if(Date.now()<githubBlockedUntil)throw Error("GitHub API cooldown active");
    const response=await fetch(url,{headers:{Accept:"application/vnd.github+json","User-Agent":"Petal-Discord"},signal:AbortSignal.timeout(10000)});
    if(response.status===429||(response.status===403&&response.headers.get("x-ratelimit-remaining")==="0")){
        const retry=Number(response.headers.get("retry-after")??"0");
        const reset=Number(response.headers.get("x-ratelimit-reset")??"0")*1000;
        githubBlockedUntil=Math.max(Date.now()+60000,Date.now()+(Number.isFinite(retry)?retry*1000:0),Number.isFinite(reset)?reset+1000:0);
    }
    if(!response.ok)throw Error("GitHub HTTP "+response.status);
    return response.json();
}
const shortText=(s,max)=>String(s??"").replace(/[\x00-\x1f\x7f]/g," ").trim().slice(0,max);
const safeText=(s,max)=>shortText(s,max).replace(/[\\*_~\x60|<>\[\]]/g,ch=>"\\"+ch).slice(0,max);
export function commitEntry(row){
    if(!shaPattern.test(row?.sha??""))throw Error("Unexpected GitHub commit SHA");
    const message=String(row.commit?.message??"Untitled commit");
    const [subject,...body]=message.split(/\r?\n/);
    return {sha:row.sha,subject:shortText(subject,200)||"Untitled commit",body:shortText(body.join(" "),220),author:shortText(row.author?.login||row.commit?.author?.name||"Unknown author",80)};
}
export async function collectCommits(base,head,get=fetchJson){
    if(!shaPattern.test(base)||!shaPattern.test(head))throw Error("Invalid commit cursor");
    if(base===head)return {status:"identical",commits:[]};
    const prefix=api+"/compare/"+base+"..."+head+"?per_page=100&page=";
    const first=await get(prefix+"1");
    if(!["ahead","identical","behind","diverged"].includes(first.status))throw Error("Unexpected GitHub comparison");
    if(first.status==="behind"||first.status==="identical")return {status:first.status,commits:[]};
    if(!Number.isSafeInteger(first.total_commits)||first.total_commits<0||!Array.isArray(first.commits))throw Error("Invalid GitHub comparison");
    const rows=[...first.commits];
    for(let page=2;page<=Math.ceil(first.total_commits/100);page++){
        const next=await get(prefix+page);
        if(!Array.isArray(next.commits))throw Error("Invalid comparison page");
        rows.push(...next.commits);
    }
    const commits=rows.map(commitEntry);
    if(commits.length!==first.total_commits||new Set(commits.map(c=>c.sha)).size!==commits.length)throw Error("Incomplete GitHub comparison; will retry without advancing cursor");
    return {status:first.status,commits};
}
export function commitMessage(commits,head,offset){
    const lines=commits.map(c=>{
        const url="https://github.com/kawaiiepic/Petal/commit/"+c.sha;
        return "**["+c.sha.slice(0,7)+"]("+url+") · "+safeText(c.subject,200)+"**\n"+
            "By "+safeText(c.author,80)+(c.body?"\n"+safeText(c.body,220):"");
    });
    const nonce=createHash("sha256").update("petal-main:"+head+":"+offset).digest("hex").slice(0,24);
    return {nonce,enforceNonce:true,embeds:[{
        title:"🌸・𝓟𝓮𝓽𝓪𝓵 𝓒𝓱𝓪𝓷𝓰𝓮𝓵𝓸𝓰",
        color:15245503,
        description:"**"+commits.length+" new commit"+(commits.length===1?"":"s")+" · main**\n\n"+lines.join("\n\n"),
        footer:{text:"Made with love by BlossomVale ♡"}
    }]};
}
export async function syncChangelog(state,save,post,get=fetchJson,log=console.log){
    // New cursor deliberately ignores the old release-based state.changelog.
    if(!state.commitPending){
        const rows=await get(api+"/commits?sha=main&per_page=1");
        const head=rows?.[0]?.sha;
        if(!shaPattern.test(head??""))throw Error("Could not resolve Petal main");
        if(!shaPattern.test(state.commitHead??"")){
            // Publish the current commit once, so enabling the channel has visible feedback.
            state.commitPending={head,commits:[commitEntry(rows[0])],offset:0};
            await save();
            log("Petal commit changelog initialized; posting "+head.slice(0,7));
        }else if(state.commitHead===head){
            // Older versions recorded a baseline without ever posting it. Repair once.
            if(state.commitDeliveryVersion===2){log("Petal changelog up to date at "+head.slice(0,7));return;}
            state.commitPending={head,commits:[commitEntry(rows[0])],offset:0};
            await save();
            log("Petal changelog repairing initial notification for "+head.slice(0,7));
        }else{
        const result=await collectCommits(state.commitHead,head,get);
        if(result.status==="behind"||result.status==="diverged")log("Petal main history changed ("+result.status+"); tracking the new head");
            if(!result.commits.length){state.commitHead=head;state.commitDeliveryVersion=2;await save();return;}
            state.commitPending={head,commits:result.commits,offset:0};
            await save();
        }
    }
    const pending=state.commitPending;
    // Small batches cover every new commit in chronological order without flooding Discord.
    while(pending.offset<pending.commits.length){
        const batch=pending.commits.slice(pending.offset,pending.offset+4);
        await post(commitMessage(batch,pending.head,pending.offset));
        pending.offset+=batch.length;
        state.commitDeliveryVersion=2;
        await save();
        log("Petal changelog posted "+batch.length+" commit(s), through "+batch.at(-1).sha.slice(0,7));
    }
    state.commitHead=pending.head;
    state.commitDeliveryVersion=2;
    delete state.commitPending;
    await save();
}
// Track successful release delivery, not merely the last release observed.
// A new destination (or a legacy state file) receives the latest release once.
export async function syncRelease(state,channel,save,post,get=fetchJson,log=console.log){
    const latest=await get(api+"/releases/latest");
    if(!latest||latest.draft||latest.prerelease||!Number.isSafeInteger(latest.id)||!latest.tag_name)throw Error("No valid stable Petal release");
    const id=String(latest.id);
    if(state.releaseDelivery?.[channel]===id){log("Petal release announcements up to date at "+latest.tag_name);return false;}
    const names=new Set((latest.assets??[]).filter(a=>a.state==="uploaded"&&a.size>0).map(a=>a.name));
    const required=["app-release.apk","petal-linux-x64.tar.gz","petal-windows-x64.zip","petal.ipa"];
    if(!required.every(name=>names.has(name))){
        log("Petal release "+latest.tag_name+" is waiting for all four download assets");
        return false;
    }
    const url="https://github.com/kawaiiepic/Petal/releases/tag/"+encodeURIComponent(latest.tag_name);
    const nonce=createHash("sha256").update("petal-release:"+channel+":"+id).digest("hex").slice(0,24);
    await post({nonce,enforceNonce:true,embeds:[{
        title:"🌸・"+String(latest.name||latest.tag_name).slice(0,180),
        url,color:15245503,
        description:"A new Petal release is available!\n\n"+String(latest.body||"See GitHub for details.").slice(0,1200)+"\n\n[Download Petal]("+url+") · [iOS TestFlight](https://testflight.apple.com/join/fPpArZG7)",
        footer:{text:"Made with love by BlossomVale ♡"}
    }]});
    state.releaseDelivery={...state.releaseDelivery,[channel]:id};
    state.announcement=id;
    await save();
    log("Petal release announcement posted: "+latest.tag_name+" in "+channel);
    return true;
}
export function startMonitoring(client){
    const configured=process.env.DISCORD_ANNOUNCEMENTS_CHANNEL_ID?.trim();
    // The known Petal server has a designated releases channel; explicit configuration wins.
    const releaseChannel=channelId(configured||(process.env.DISCORD_GUILD_ID==="1575009819599966318"?"1577881908459601930":"")),changelog=channelId(process.env.DISCORD_CHANGELOG_CHANNEL_ID);
    const releaseRole=process.env.DISCORD_NEW_RELEASES_ROLE_ID?.trim(),developerRole=process.env.DISCORD_DEVELOPER_ROLE_ID?.trim();
    console.log("Petal release announcements: "+(releaseChannel?"enabled ("+releaseChannel+")":"disabled"));
    console.log("Petal commit changelog: "+(changelog?"enabled ("+changelog+")":"disabled; set DISCORD_CHANGELOG_CHANNEL_ID"));
    if(configured&&!releaseChannel)console.warn("DISCORD_ANNOUNCEMENTS_CHANNEL_ID is not a valid numeric Discord channel ID");
    if(process.env.DISCORD_CHANGELOG_CHANNEL_ID&&!changelog)console.warn("DISCORD_CHANGELOG_CHANNEL_ID is not a valid numeric Discord channel ID");
    if(!releaseChannel&&!changelog)return;
    let running=false,initialized=false,state={};
    const save=async()=>{await mkdir(dir,{recursive:true});await writeFile(file+".tmp",JSON.stringify(state),{mode:0o600});await rename(file+".tmp",file);};
    async function tick(){
        if(running||!client.isReady())return;running=true;
        try{
            if(!initialized){
                try{state=JSON.parse(await readFile(file,"utf8"));}catch(e){if(e.code!=="ENOENT")throw e;state={};}
                initialized=true;
            }
            if(releaseChannel){
                try{
                    await syncRelease(state,releaseChannel,save,message=>send(client,releaseChannel,message,"New Releases",releaseRole));
                }catch(e){console.error("Petal release monitor: "+(e instanceof Error?e.message:"unknown failure"));}
            }
            if(changelog){
                try{await syncChangelog(state,save,message=>send(client,changelog,message,"Developer",developerRole));}
                catch(e){console.error("Petal commit changelog: "+(e instanceof Error?e.message:"unknown failure"));}
            }
        }catch{console.error("Petal monitoring failed; check state volume and channel permissions");}
        finally{running=false;}
    }
    // Two endpoints at two-minute intervals would exhaust GitHub's anonymous hourly quota.
    void tick();setInterval(()=>void tick(),releaseChannel&&changelog?180000:120000).unref();
}
