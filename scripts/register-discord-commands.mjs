// Registers or updates only these guild commands; never overwrites unrelated commands.
const {DISCORD_APP_ID:app,DISCORD_GUILD_ID:guild,DISCORD_BOT_TOKEN:token}=process.env;
if(!/^\d{17,20}$/.test(app??"")||!/^\d{17,20}$/.test(guild??"")||!token){
    console.error("Set DISCORD_APP_ID, DISCORD_GUILD_ID and DISCORD_BOT_TOKEN in your local environment.");process.exit(1);
}
for(const command of [
    {name:"registration-panel",description:"Publish Petal's registration panel",type:1,default_member_permissions:"32"},
    {name:"register",description:"Privately receive a Petal registration code",type:1},
    {name:"registration-code",description:"Select the existing Petal code shared with Discord members",type:1,default_member_permissions:"32",options:[{name:"code",description:"Search invitations by label or select an available code",type:3,required:true,autocomplete:true,max_length:128}]},
    {name:"registration-status",description:"View live registration code usage and availability",type:1,default_member_permissions:"32"},
    {name:"registration-disable",description:"Stop issuing registration codes in Discord",type:1,default_member_permissions:"32"},
    {"name":"link","description":"Link a Petal account with a one-time pairing code","type":1,"options":[{"name":"code","description":"Pairing code from Petal Settings","type":3,"required":true,"max_length":16}]},
    {"name":"unlink","description":"Disconnect your Petal account","type":1},
    {"name":"profile","description":"View a linked profile","type":1,"options":[{"name":"user","description":"Discord member","type":6,"required":false}]},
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
]){
    const res=await fetch("https://discord.com/api/v10/applications/"+app+"/guilds/"+guild+"/commands",{
        method:"POST",headers:{Authorization:"Bot "+token,"Content-Type":"application/json"},body:JSON.stringify(command),
    });
    if(!res.ok){console.error("Discord rejected /"+command.name+" (HTTP "+res.status+")");process.exit(1);}
    console.log("Registered /"+command.name);
}

// Explicitly remove retired commands without disturbing any unrelated guild commands.
const commandsUrl="https://discord.com/api/v10/applications/"+app+"/guilds/"+guild+"/commands";
const authorization={Authorization:"Bot "+token};
const existing=await fetch(commandsUrl,{headers:authorization});
if(!existing.ok){console.error("Could not list retired Discord commands (HTTP "+existing.status+")");process.exit(1);}
for(const command of await existing.json()){
    if(command.type===1 && ["bug-report","suggest"].includes(command.name)){
        const removed=await fetch(commandsUrl+"/"+command.id,{method:"DELETE",headers:authorization});
        if(!removed.ok && removed.status!==404){console.error("Could not remove /"+command.name+" (HTTP "+removed.status+")");process.exit(1);}
        console.log("Removed retired /"+command.name);
    }
}
