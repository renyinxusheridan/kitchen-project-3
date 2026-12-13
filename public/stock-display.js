((root) => {
  const units = new Map();
  for (const [one,many,aliases] of [
    ['box','boxes'],['bag','bags'],['piece','pieces'],['pack','packs'],['bottle','bottles'],['carton','cartons'],['bunch','bunches'],['jar','jars'],['can','cans'],['loaf','loaves'],['clove','cloves'],['portion','portions'],
    ['g','g',['gram','grams']],['kg','kg',['kilogram','kilograms']],['mL','mL',['ml','millilitre','millilitres','milliliter','milliliters']],['L','L',['l','litre','litres','liter','liters']]
  ]) for(const alias of [one,many,...(aliases||[])])units.set(alias.toLowerCase(),{one,many});
  function unitInfo(unit) { const original=String(unit||'').trim().replace(/\s+/g,' ');return units.get(original.toLowerCase()) || {one:original,many:original}; }
  function quantity(value,unit) { const info=unitInfo(unit);return new Intl.NumberFormat('en',{maximumFractionDigits:12}).format(value)+' '+(Number(value)===1?info.one:info.many); }
  function groups(item) {
    const source=Array.isArray(item.batches)?item.batches:item.totals||[{quantity:item.quantity,unit:item.unit,packageSize:item.packageSize}];
    const result=new Map();
    for(const batch of source){
      if(!(batch.quantity>0))continue;
      const unit=unitInfo(batch.unit),size=String(batch.packageSize||'').trim();
      const key=JSON.stringify([unit.one,size]);
      if(result.has(key))result.get(key).quantity+=Number(batch.quantity);
      else result.set(key,{quantity:Number(batch.quantity),unit:unit.one,packageSize:size});
    }
    return [...result.values()];
  }
  function amounts(item) { return groups(item).map(group=>quantity(group.quantity,group.unit)+(group.packageSize?' ('+group.packageSize+')':'')).join(' + ') || 'No stock'; }
  function expirySummary(item,now=new Date(),expiry=root.kitchenExpiry) {
    const batches=(item.batches||[item]).filter(batch=>batch.quantity>0);
    const expired=batches.filter(batch=>expiry.dayDifference(batch.expiryDate,now)<0 && expiry.dayDifference(batch.expiryDate,now)!==null).length;
    const soon=batches.filter(batch=>{const days=expiry.dayDifference(batch.expiryDate,now);return days!==null&&days>=0&&days<=3;}).length;
    const labels=[];
    if(expired)labels.push({tone:'expired',text:expired+' '+(expired===1?'batch':'batches')+' expired'});
    if(soon)labels.push({tone:'soon',text:soon+' '+(soon===1?'batch expires':'batches expire')+' soon'});
    return labels;
  }
  const api={quantity,groups,amounts,expirySummary};root.kitchenStock=api;
  if(typeof module==='object')module.exports=api;
})(globalThis);
