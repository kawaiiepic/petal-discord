const snowflake=value=>typeof value==="string"&&/^\d{17,20}$/.test(value);
export function ordinal(count){
    if(!Number.isSafeInteger(count)||count<1)return null;
    const last=count%100;
    const suffix=last>=11&&last<=13?"th":({1:"st",2:"nd",3:"rd"}[count%10]??"th");
    return count+suffix;
}
export function welcomeConfiguration(env=process.env){
    const guild=env.DISCORD_GUILD_ID?.trim(),channel=env.DISCORD_WELCOME_CHANNEL_ID?.trim();
    const downloads=env.DISCORD_DOWNLOADS_CHANNEL_ID?.trim(),registration=env.DISCORD_REGISTRATION_CHANNEL_ID?.trim(),roles=env.DISCORD_ROLES_CHANNEL_ID?.trim();
    return {guild,channel,downloads,registration,roles,enabled:snowflake(guild)&&snowflake(channel)};
}
const channelMention=(id,name)=>snowflake(id)?"<#"+id+">":"#"+name;
export function welcomeMessage(member,config){
    if(!snowflake(member.id))throw Error("Invalid member ID");
    const order=ordinal(member.guild.memberCount);
    const lines=[
        "**୨୧・𝓐 𝓷𝓮𝔀 𝓹𝓮𝓽𝓪𝓵 𝓱𝓪𝓼 𝓫𝓵𝓸𝓸𝓶𝓮𝓭!**",
        "",
        "Welcome to Petal, <@"+member.id+">! 🌸",
        "",
        "♡ Download Petal in "+channelMention(config.downloads,"downloads")+".",
        "♡ Request access in "+channelMention(config.registration,"registration")+".",
        "♡ Personalize your roles in "+channelMention(config.roles,"roles")+".",
        "",
        order?"You're our "+order+" member!":"We're glad you're here!"
    ];
    return {content:lines.join("\n"),allowedMentions:{parse:[],users:[member.id],roles:[]}};
}
export async function welcomeMember(client,member,config){
    if(!config.enabled||member.guild.id!==config.guild||member.user.bot)return false;
    const channel=await client.channels.fetch(config.channel);
    if(!channel||channel.guild?.id!==config.guild||!channel.isTextBased()||!channel.isSendable())throw Error("Welcome channel is not sendable or belongs to another guild");
    await channel.send(welcomeMessage(member,config));
    return true;
}
