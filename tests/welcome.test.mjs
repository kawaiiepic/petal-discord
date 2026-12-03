import test from "node:test";
import assert from "node:assert/strict";
import {ordinal,welcomeConfiguration,welcomeMessage,welcomeMember} from "../welcome.mjs";
const guild="111111111111111111",channel="222222222222222222",id="333333333333333333";
const config=welcomeConfiguration({DISCORD_GUILD_ID:guild,DISCORD_WELCOME_CHANNEL_ID:channel,DISCORD_DOWNLOADS_CHANNEL_ID:"444444444444444444",DISCORD_REGISTRATION_CHANNEL_ID:"555555555555555555",DISCORD_ROLES_CHANNEL_ID:"666666666666666666"});
const member={id,user:{bot:false},guild:{id:guild,memberCount:113}};
test("ordinal handles teens and all suffixes",()=>{
    for(const [n,expected] of [[1,"1st"],[2,"2nd"],[3,"3rd"],[4,"4th"],[11,"11th"],[12,"12th"],[13,"13th"],[21,"21st"],[102,"102nd"],[113,"113th"]])assert.equal(ordinal(n),expected);
    assert.equal(ordinal(0),null);
});
test("welcome preserves the template and allows only the joining member to be pinged",()=>{
    const message=welcomeMessage(member,config);
    assert.ok(message.content.includes("Welcome to Petal, <@"+id+">! 🌸"));
    assert.ok(message.content.includes("<#444444444444444444>"));
    assert.ok(message.content.includes("<#555555555555555555>"));
    assert.ok(message.content.includes("<#666666666666666666>"));
    assert.ok(message.content.includes("You're our 113th member!"));
    assert.deepEqual(message.allowedMentions,{parse:[],users:[id],roles:[]});
});
test("welcomes only human members of the configured guild",async()=>{
    const posts=[];
    const client={channels:{fetch:async value=>{assert.equal(value,channel);return {guild:{id:guild},isTextBased:()=>true,isSendable:()=>true,send:async message=>posts.push(message)};}}};
    assert.equal(await welcomeMember(client,member,config),true);
    assert.equal(await welcomeMember(client,{...member,user:{bot:true}},config),false);
    assert.equal(await welcomeMember(client,{...member,guild:{id:"777777777777777777"}},config),false);
    assert.equal(await welcomeMember(client,member,{...config,enabled:false}),false);
    assert.equal(posts.length,1);
});
test("invalid welcome channel cannot receive a message",async()=>{
    const client={channels:{fetch:async()=>({guild:{id:"777777777777777777"},isTextBased:()=>true,isSendable:()=>true,send:async()=>assert.fail("wrong guild")})}};
    await assert.rejects(welcomeMember(client,member,config),/another guild/);
    assert.equal(welcomeConfiguration({DISCORD_GUILD_ID:guild,DISCORD_WELCOME_CHANNEL_ID:"bad"}).enabled,false);
});
