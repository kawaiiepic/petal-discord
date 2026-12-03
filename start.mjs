import { Client, Events, GatewayIntentBits, ActivityType } from "discord.js";
const token=process.env.DISCORD_BOT_TOKEN?.trim();
if(!token){console.error("DISCORD_BOT_TOKEN is required");process.exit(1);}
process.env.DISCORD_BOT_TOKEN=token;
// Register guild commands on each deployment. The Worker remains the interaction receiver.
await import("./scripts/register-discord-commands.mjs");
const client=new Client({
    intents:[GatewayIntentBits.Guilds],
    presence:{status:"online",activities:[{name:process.env.DISCORD_ACTIVITY || "Petal 🌸",type:ActivityType.Watching}]}
});
client.on(Events.ClientReady,c=>console.log("Petal gateway online as "+c.user.tag));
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
try{await client.login(token);}catch{console.error("Discord login failed; check the token and network");process.exit(1);}
