const { randomUUID } = require('node:crypto');
const { fail } = require('./categories');

const networkCodes = new Set(['ENOTFOUND','EAI_AGAIN','ECONNRESET','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET']);
function createBarcodeLookup({ fetchImpl = globalThis.fetch, wait = ms => new Promise(resolve => setTimeout(resolve,ms)), now = Date.now, log = data => console.info(JSON.stringify(data)), timeoutMs = 10000 } = {}) {
  const cache = new Map();
  const pending = new Map();
  function error(status,code,message,upstreamStatus=null,retryable=false,retryAfterSeconds=null) {
    return Object.assign(fail(status,message),{code,upstreamStatus,retryable,retryAfterSeconds});
  }
  function productOf(p) {
    return {
      name: typeof p.product_name === 'string' ? p.product_name.slice(0,100) : '',
      brands: typeof p.brands === 'string' ? p.brands.slice(0,300) : '',
      packageSize: typeof p.quantity === 'string' ? p.quantity.slice(0,60) : '',
      image: typeof p.image_front_url === 'string' && /^https:\/\/(?:[a-z0-9-]+\.)*openfoodfacts\.org\//i.test(p.image_front_url) ? p.image_front_url : '',
      ingredients: typeof p.ingredients_text === 'string' ? p.ingredients_text.slice(0,2000) : '',
      allergens: typeof p.allergens === 'string' ? p.allergens.slice(0,500) : ''
    };
  }
  async function attempt(code) {
    let response;
    try {
      response = await fetchImpl('https://world.openfoodfacts.org/api/v2/product/'+code+'.json?fields=product_name,brands,quantity,image_front_url,ingredients_text,allergens',{
        headers: { 'User-Agent':'KitchenProject3/1.0 (https://kitchen-project-3.vercel.app)', Accept:'application/json' }, signal:AbortSignal.timeout(timeoutMs)
      });
    } catch(cause) {
      const timeout = ['TimeoutError','AbortError'].includes(cause.name) || ['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT'].includes(cause.cause?.code);
      throw Object.assign(error(timeout?504:503,timeout?'OFF_TIMEOUT':'OFF_NETWORK_ERROR',timeout?'Open Food Facts took too long to respond. Retry this barcode.':'Could not connect to Open Food Facts. Retry this barcode.',null,true),{
        networkCode:networkCodes.has(cause.cause?.code)?cause.cause.code:null
      });
    }
    const status = response.status || 200;
    if (status === 429) {
      const raw = response.headers?.get('retry-after');
      const retryAfter = Math.min(3600,Math.max(1,Math.ceil(Number(raw) || (Date.parse(raw)-now())/1000 || 60)));
      throw error(429,'OFF_RATE_LIMIT','Open Food Facts is limiting requests. Wait '+retryAfter+' seconds, then retry this barcode.',status,true,retryAfter);
    }
    if (status >= 500) throw error(502,'OFF_SERVER_ERROR','Open Food Facts returned a server error (HTTP '+status+'). Retry this barcode.',status,true);
    if (!response.ok && status !== 404) throw error(502,'OFF_REQUEST_REJECTED','Open Food Facts rejected the lookup (HTTP '+status+'). Retry later or use manual entry.',status);
    let data;
    try { data = await response.json(); }
    catch(cause) {
      if (['TimeoutError','AbortError'].includes(cause.name)) throw error(504,'OFF_TIMEOUT','Open Food Facts took too long to respond. Retry this barcode.',status,true);
      if (networkCodes.has(cause.cause?.code)) throw Object.assign(error(503,'OFF_NETWORK_ERROR','The connection to Open Food Facts was interrupted. Retry this barcode.',status,true),{networkCode:cause.cause.code});
      throw error(502,'OFF_INVALID_RESPONSE','Open Food Facts returned an unreadable response. Retry this barcode.',status,true);
    }
    if (data?.status === 0 && (response.ok || status === 404)) throw error(404,'PRODUCT_NOT_FOUND','This barcode was not found in Open Food Facts. Check the number, retry, or use manual entry.',status);
    if (!response.ok || data?.status !== 1 || !data.product || typeof data.product !== 'object') throw error(502,'OFF_INVALID_RESPONSE','Open Food Facts returned an unexpected response. Retry this barcode.',status,true);
    return { product:productOf(data.product), upstreamStatus:status };
  }
  return async function lookup(code) {
    // Store-specific numeric codes can have non-GTIN lengths. Never pad or alter them.
    if (!/^\d{8,14}$/.test(code)) throw error(400,'INVALID_BARCODE','Enter the full numeric barcode (8–14 digits), or use manual entry. QR codes are unsupported.');
    const cached = cache.get(code);
    if (cached && now()-cached.at < 300000) return {...cached.value,lookup:{...cached.value.lookup,cacheHit:true}};
    if (pending.has(code)) return pending.get(code);
    const requestId = randomUUID(), started=now();
    const work = (async()=>{
      for(let number=1;number<=2;number++) {
        try {
          const result=await attempt(code);
          log({event:'barcode_lookup',requestId,attempt:number,outcome:'found',upstreamStatus:result.upstreamStatus,elapsedMs:now()-started});
          const value={code,product:result.product,lookup:{requestId,attempts:number,cacheHit:false,upstreamStatus:result.upstreamStatus,elapsedMs:now()-started}};
          cache.set(code,{at:now(),value});if(cache.size>100)cache.delete(cache.keys().next().value);
          return value;
        }catch(cause){
          const problem = cause.code ? cause : error(503,'OFF_NETWORK_ERROR','Product lookup failed. Retry this barcode or use manual entry.',null,true);
          log({event:'barcode_lookup',requestId,attempt:number,outcome:problem.code,upstreamStatus:problem.upstreamStatus,networkCode:problem.networkCode||null,elapsedMs:now()-started});
          if(number===1 && problem.retryable && problem.code!=='OFF_RATE_LIMIT') {await wait(600+Math.floor(Math.random()*300));continue;}
          problem.lookup={requestId,attempts:number,upstreamStatus:problem.upstreamStatus,networkCode:problem.networkCode||null,elapsedMs:now()-started};
          throw problem;
        }
      }
    })();
    pending.set(code,work);
    try{return await work;}finally{pending.delete(code);}
  };
}
module.exports={createBarcodeLookup};
