import { Client, Events, GatewayIntentBits, ActivityType } from "discord.js";
import {startMonitoring} from "./monitor.mjs";
import {welcomeConfiguration,welcomeMember} from "./welcome.mjs";
import {syncCommands,commands} from "./scripts/register-discord-commands.mjs";
const token=process.env.DISCORD_BOT_TOKEN?.trim();
if(!token){console.error("DISCORD_BOT_TOKEN is required");process.exit(1);}
process.env.DISCORD_BOT_TOKEN=token;
// Synchronize commands independently of the gateway connection.
async function registerWhenReady(){
    try{await syncCommands();}
    catch(error){
        console.error("Command synchronization failed: "+(error instanceof Error?error.message:"unknown error")+"; retrying in five minutes.");
        setTimeout(()=>void registerWhenReady(),300000).unref();
    }
}
// HTTP interactions must be routed to the Worker, not this presence-only gateway.
const endpoint=process.env.DISCORD_INTERACTIONS_URL || "https://petal-backend.blossomvale.dev/discord/interactions";
try {
    const url="https://discord.com/api/v10/applications/@me";
    const headers={Authorization:"Bot "+token,"Content-Type":"application/json"};
    const response=await fetch(url,{headers,signal:AbortSignal.timeout(10000)});
    if(!response.ok)throw new Error("Application lookup failed (HTTP "+response.status+")");
    const app=await response.json();
    if(app.id!==process.env.DISCORD_APP_ID)throw new Error("Application ID does not match bot token");
    if(!app.interactions_endpoint_url){
        const update=await fetch(url,{method:"PATCH",headers,body:JSON.stringify({interactions_endpoint_url:endpoint}),signal:AbortSignal.timeout(15000)});
        if(!update.ok)throw new Error("Endpoint setup failed (HTTP "+update.status+"). Verify the Worker public key and deployment.");
        const configured=await update.json();
        if(configured.interactions_endpoint_url!==endpoint)throw new Error("Endpoint was not saved");
        console.log("Discord interactions endpoint configured: "+endpoint);
    }else if(app.interactions_endpoint_url!==endpoint){
        console.error("Discord interactions endpoint mismatch. Update it in Developer Portal to "+endpoint);
    }else console.log("Discord interactions endpoint verified: "+endpoint);
}catch(error){console.error("Discord interactions setup: "+(error instanceof Error?error.message:"unknown error"));}

const welcome=welcomeConfiguration();
console.log("Petal welcome messages: "+(welcome.enabled?"enabled ("+welcome.channel+")":"disabled; set DISCORD_WELCOME_CHANNEL_ID"));
if(welcome.enabled)console.log("Welcome messages require Server Members Intent in the Discord Developer Portal.");
const client=new Client({
    intents:[GatewayIntentBits.Guilds,...(welcome.enabled?[GatewayIntentBits.GuildMembers]:[])],
    presence:{status:"online",activities:[{name:process.env.DISCORD_ACTIVITY || "Petal 🌸",type:ActivityType.Watching}]}
});
client.on(Events.GuildMemberAdd,async member=>{
    try{if(await welcomeMember(client,member,welcome))console.log("Petal welcome message posted");}
    catch(error){console.error("Petal welcome message failed: "+(error instanceof Error?error.message:"unknown error"));}
});
client.on(Events.InteractionCreate,async interaction=>{
    // A Gateway-delivered interaction means the HTTP endpoint is not active.
    // Do not issue invitations here: the Worker owns registration and authorization.
    const known=commands.map(c=>c.name);
    if(interaction.guildId!==process.env.DISCORD_GUILD_ID)return;
    const petal=(interaction.isChatInputCommand() || interaction.isAutocomplete())?known.includes(interaction.commandName):interaction.isButton() && (interaction.customId==="petal:registration:v1" || interaction.customId.startsWith("petal:party:"));
    if(!petal)return;
    console.error("Petal interaction reached Gateway instead of Worker; check Interactions Endpoint URL.");
    try{
        if(interaction.isAutocomplete())await interaction.respond([]);
        else if(interaction.isRepliable())await interaction.reply({content:"Petal registration service is not connected. Please contact staff.",flags:64});
    }catch{console.error("Could not acknowledge misrouted interaction");}
});
client.once(Events.ClientReady,c=>{console.log("Petal gateway online as "+c.user.tag);startMonitoring(c);void registerWhenReady();});
client.on(Events.ShardResume,id=>console.log("Discord gateway resumed: "+id));
client.on(Events.ShardReconnecting,id=>console.log("Discord gateway reconnecting: "+id));
client.on(Events.ShardError,()=>console.error("Discord gateway error; reconnect handled by discord.js"));
client.on(Events.Error,()=>console.error("Discord client error"));
let lastReady=Date.now();
const watchdog=setInterval(()=>{
    if(client.isReady())lastReady=Date.now();
    else if(Date.now()-lastReady>300000){console.error("Gateway disconnected for five minutes; restarting");client.destroy();process.exit(1);}
},30000);
watchdog.unref();
for(const signal of ["SIGINT","SIGTERM"])process.once(signal,()=>{clearInterval(watchdog);client.destroy();process.exit(0);});
try{await client.login(token);}catch(error){console.error("Discord login failed: "+(error instanceof Error?error.message:"unknown error"));if(welcome.enabled)console.error("Check Server Members Intent in the Developer Portal, or remove DISCORD_WELCOME_CHANNEL_ID to disable welcomes.");process.exit(1);}
