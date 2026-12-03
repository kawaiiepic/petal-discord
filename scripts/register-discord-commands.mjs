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
]){
    const res=await fetch("https://discord.com/api/v10/applications/"+app+"/guilds/"+guild+"/commands",{
        method:"POST",headers:{Authorization:"Bot "+token,"Content-Type":"application/json"},body:JSON.stringify(command),
    });
    if(!res.ok){console.error("Discord rejected /"+command.name+" (HTTP "+res.status+")");process.exit(1);}
    console.log("Registered /"+command.name);
}
