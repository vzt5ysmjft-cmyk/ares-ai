const WINDOW_MS=600000;
const RATE_TTL_SECONDS=1200;
const MAX_PER_PROFILE=3;
const MAX_PER_IP=20;

async function digestHex(value,cryptoImpl){
  const digest=await cryptoImpl.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,"0")).join("");
}

export async function checkImageRateLimit({request,kv,clientId,now=Date.now(),cryptoImpl=globalThis.crypto}){
  const window=Math.floor(now/WINDOW_MS);
  try{
    // Hash the address before storing it; the raw IP is never written to KV.
    const sourceIp=request.headers.get("CF-Connecting-IP");
    if(sourceIp){
      const ipHash=(await digestHex(sourceIp,cryptoImpl)).slice(0,32);
      const ipKey="rate:image:ip:"+ipHash+":"+window;
      const ipRequests=Number(await kv.get(ipKey)||0);
      if(ipRequests>=MAX_PER_IP) return {status:429,error:"Превышен временный лимит генерации с этого подключения. Попробуй позже."};
      await kv.put(ipKey,String(ipRequests+1),{expirationTtl:RATE_TTL_SECONDS});
    }
    const profileKey="rate:image:"+clientId+":"+window;
    const profileRequests=Number(await kv.get(profileKey)||0);
    if(profileRequests>=MAX_PER_PROFILE) return {status:429,error:"Лимит генерации: не более 3 изображений за 10 минут. Попробуй позже."};
    await kv.put(profileKey,String(profileRequests+1),{expirationTtl:RATE_TTL_SECONDS});
    return null;
  }catch(error){
    return {status:503,error:"Сервис ограничения частоты генерации временно недоступен. Изображение не создано; попробуй позже."};
  }
}
