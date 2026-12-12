/**
 * Luau Studio — Hazır Test ve Demo Örnekleri
 */
(function (root) {
  'use strict';

  const SAMPLES = {
    obfuscated: {
      name: 'Gizlenmiş & Tek Satır Luau (Obfuscated)',
      code: `--!optimize 2
local lIlIl1I1=game["\\071\\101\\116\\083\\101\\114\\118\\105\\099\\101"](game,"\\x50\\x6c\\x61\\x79\\x65\\x72\\x73");local _0x4f2a=game["GetService"](game,"\\x52\\x65\\x70\\x6c\\x69\\x63\\x61\\x74\\x65\\x64\\x53\\x74\\x6f\\x72\\x61\\x67\\x65");local _0x1c9b={["\\x6d\\x61\\x78\\x53\\x70\\x65\\x65\\x64"]=0x00000018,["\\x6a\\x75\\x6d\\x70\\x50\\x6f\\x77\\x65\\x72"]=0b110010,["\\x74\\x61\\x67"]="\\083\\116\\117\\100\\105\\111\\095\\086\\049"};local function L_1_(lIl1I1l,L_2_)if not lIl1I1l then return nil end;local _0x99a=lIl1I1l["Character"] or lIl1I1l["CharacterAdded"]:Wait();local _0x77b=_0x99a:FindFirstChildOfClass("\\x48\\x75\\x6d\\x61\\x6e\\x6f\\x69\\x64");if _0x77b then _0x77b["WalkSpeed"]=L_2_["maxSpeed"];_0x77b["JumpPower"]=L_2_["jumpPower"];print("\\x41\\x79\\x61\\x72\\x6c\\x61\\x72\\x20\\x75\\x79\\x67\\x75\\x6c\\x61\\x6e\\x64\\x69\\x3a",lIl1I1l["Name"],(0x10+0x08))end;return _0x77b end;lIlIl1I1["PlayerAdded"]:Connect(function(L_3_)L_1_(L_3_,_0x1c9b)end);`
    },
    mathObfTable: {
      name: 'Aritmetik Gizlenmiş Tablo (Luraph / MoonSec Tarzı)',
      code: `local t = {
    ["5"] = -907816 - (-907845),
    c = 1615920703 % 10845105,
    p = 906428 + -906412;
    i = 218572 - 218527;
    V = 640407 - 640374;
    D = -157440 - (-157478);
    n = -534783 - (-534823),
    ["2"] = -47558 - (-47580),
    k = -659367 + 659371,
    T = -866188 - (-866215),
    ["1"] = 520169413 % 14861982;
    K = 393377615 % 1812800;
    F = 2794906371 % 15614002,
    A = 146858600 % 825048;
    R = 1056184027 % 5588275;
    ["+"] = 905955 + -905944;
    B = -619244 + 619294;
    d = 61197925 % 2781721,
    b = -241603 + 241621;
    ["0"] = 1454425990 % 5960762;
    u = 585762 + -585702;
    t = 325617 + -325596,
}`
    },
    typedRoblox: {
      name: 'Modern Tip Açıklamalı Roblox Luau',
      code: `--!strict
local Players=game:GetService("Players") local RunService=game:GetService("RunService")
export type PlayerProfile={userId:number,displayName:string,coins:number,isVip:boolean}
@native
local function calculateReward(base:number,multiplier:number?,isVip:boolean):number local mult=if multiplier then multiplier else 1 local bonus=if isVip then 1.5 else 1.0 return math.floor(base*mult*bonus) end
local function buildProfile(player:Player):PlayerProfile return {userId=player.UserId,displayName=player.DisplayName,coins=calculateReward(100,2,true),isVip=true} end
Players.PlayerAdded:Connect(function(player:Player) local profile=buildProfile(player) print(\`Hoş geldin {profile.displayName}! Başlangıç altını: {profile.coins}\`) end)`
    },
    stateMachine: {
      name: 'Sıkıştırılmış Durum Makinesi (State Machine)',
      code: `local s=0x1;local acc=0;local out={};while s~=0x0 do if s==0x1 then acc=(10+20);s=0x2 elseif s==0x2 then table["insert"](out,"\\x41\\x64\\x69\\x6d\\x20\\x31");if acc>0x14 then s=0x3 else s=0x0 end elseif s==0x3 then table["insert"](out,"\\x54\\x61\\x6d\\x61\\x6d\\x6c\\x61\\x6e\\x64\\x69");s=0x0 end end;for i,v in out do print(i,v)end`
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = SAMPLES;
  if (root) root.LuauSamples = SAMPLES;
})(typeof window !== 'undefined' ? window : globalThis);
