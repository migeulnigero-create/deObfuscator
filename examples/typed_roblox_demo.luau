--!strict
local Players=game:GetService("Players") local RunService=game:GetService("RunService")
export type PlayerProfile={userId:number,displayName:string,coins:number,isVip:boolean}
@native
local function calculateReward(base:number,multiplier:number?,isVip:boolean):number local mult=if multiplier then multiplier else 1 local bonus=if isVip then 1.5 else 1.0 return math.floor(base*mult*bonus) end
local function buildProfile(player:Player):PlayerProfile return {userId=player.UserId,displayName=player.DisplayName,coins=calculateReward(100,2,true),isVip=true} end
Players.PlayerAdded:Connect(function(player:Player) local profile=buildProfile(player) print(`Hoş geldin {profile.displayName}! Başlangıç altını: {profile.coins}`) end)
