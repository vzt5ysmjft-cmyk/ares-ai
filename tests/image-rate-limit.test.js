import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { checkImageRateLimit } from "../image-rate-limit.js";

function fakeKV({failGet=false,failPut=false}={}){
  const values=new Map();
  return {
    values,
    async get(key){if(failGet) throw new Error("KV read failed");return values.get(key)??null;},
    async put(key,value){if(failPut) throw new Error("KV write failed");values.set(key,value);}
  };
}
function request(ip="203.0.113.8"){
  return {headers:{get(name){return name==="CF-Connecting-IP"?ip:null;}}};
}
const fixedNow=1_800_000_000_000;

test("allows three profile generations and blocks the fourth",async()=>{
  const kv=fakeKV();
  for(let i=0;i<3;i++) assert.equal(await checkImageRateLimit({request:request(),kv,clientId:"profile-A",now:fixedNow,cryptoImpl:webcrypto}),null);
  const blocked=await checkImageRateLimit({request:request(),kv,clientId:"profile-A",now:fixedNow,cryptoImpl:webcrypto});
  assert.equal(blocked.status,429);
  assert.match(blocked.error,/не более 3/);
});

test("IP ceiling blocks requests even when the client changes profile IDs",async()=>{
  const kv=fakeKV();
  for(let i=0;i<20;i++){
    const result=await checkImageRateLimit({request:request(),kv,clientId:"profile-"+i,now:fixedNow,cryptoImpl:webcrypto});
    assert.equal(result,null);
  }
  const blocked=await checkImageRateLimit({request:request(),kv,clientId:"another-profile",now:fixedNow,cryptoImpl:webcrypto});
  assert.equal(blocked.status,429);
  assert.match(blocked.error,/с этого подключения/);
});

test("fails closed when KV reads are unavailable",async()=>{
  const result=await checkImageRateLimit({request:request(),kv:fakeKV({failGet:true}),clientId:"profile-A",now:fixedNow,cryptoImpl:webcrypto});
  assert.equal(result.status,503);
  assert.match(result.error,/временно недоступен/);
});

test("fails closed when KV writes are unavailable",async()=>{
  const result=await checkImageRateLimit({request:request(),kv:fakeKV({failPut:true}),clientId:"profile-A",now:fixedNow,cryptoImpl:webcrypto});
  assert.equal(result.status,503);
});
