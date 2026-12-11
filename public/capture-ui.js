(() => {
  const $ = selector => document.querySelector(selector);
  const ui = globalThis.kitchenUI;
  const dialog = $('#capture-dialog');
  const status = $('#capture-message');
  const source = $('#capture-source');
  const controls = $('#capture-controls');
  const review = $('#capture-review');
  const rowsNode = $('#capture-rows');
  const save = $('#capture-save');
  let session = 0, method, stream, recorder, timer, scanTimer, request, media, objectUrl, rows = [], saving = false, lastBarcode = null, matchReview = null;
  const node = (tag,text,className) => { const el=document.createElement(tag); if (text !== undefined) el.textContent=text; if(className) el.className=className; return el; };
  const button = (text,action) => { const el=node('button',text,'button secondary'); el.type='button'; el.addEventListener('click',action); return el; };
  const message = (text,error=false) => { status.textContent=text; status.className='form-message'+(error?' error':''); };
  function stopDevices() {
    clearTimeout(timer); clearTimeout(scanTimer);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder = null;
    stream?.getTracks().forEach(track => track.stop()); stream=null;
  }
  function clearCapture() {
    ++session; request?.abort(); request=null; stopDevices();matchReview?.dispose();matchReview=null;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl=null; media=null; rows=[]; lastBarcode=null;
    dialog.classList.remove('capture-reviewing'); controls.before(source);
    $('#capture-retry').textContent='Retry capture';
    review.hidden=true; source.replaceChildren(); controls.replaceChildren(); rowsNode.replaceChildren();
  }
  function cancel() {
    if (saving) return;
    clearCapture(); ui.dismiss('capture-dialog');
  }
  function lockSave(value) {
    saving=value; ui.busy(value);
    for (const el of dialog.querySelectorAll('button,input,select')) el.disabled=value;
    save.textContent=value ? 'Saving…' : 'Confirm and save to My Kitchen';
  }
  function showBlob(blob,kind) {
    if(objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl=URL.createObjectURL(blob);
    const el=node(kind === 'photo' ? 'img' : 'audio');
    el.src=objectUrl;
    if(kind==='photo') { el.alt='Your grocery photo — compare it with the proposed items'; el.className='capture-preview'; }
    else { el.controls=true; el.className='capture-audio'; }
    source.replaceChildren(el);
  }
  async function json(url, options={}) {
    const response=await fetch(url,{...options, signal:request?.signal});
    const data=await response.json();
    if(!response.ok) throw Object.assign(Error(data.error || 'The request failed. Retry or use manual entry.'),{code:data.code,lookup:data.lookup});
    return data;
  }
  function friendly(error,device) {
    if(error.name==='NotAllowedError' || error.name==='SecurityError') return device+' permission was denied. Allow access in your browser’s site settings and retry, or use manual entry.';
    if(error.name==='NotFoundError') return 'No '+device.toLowerCase()+' was found. Use another device or manual entry.';
    if(error.name==='NotReadableError') return device+' is busy or unavailable. Close other apps using it, then retry.';
    if(error instanceof TypeError || error instanceof SyntaxError) return 'The capture could not be completed. Check your connection, retry, or use manual entry.';
    return error.message || 'Capture failed. Retry or use manual entry.';
  }
  function setup(kind) {
    clearCapture(); method=kind; message('');
    $('#capture-heading').textContent=kind==='barcode'?'Scan barcode':kind==='photo'?'Add from photo':'Add by voice';
    if(kind==='barcode') {
      controls.append(node('p','Point the rear camera at a food barcode. QR codes are unsupported. Nothing is saved until you confirm.','form-hint'),button('Start camera',startBarcode));
      const form=node('form'), label=node('label','Or enter the barcode number');
      const input=node('input'); input.id='capture-barcode'; input.inputMode='numeric'; input.pattern='[0-9]{8,14}'; input.required=true; label.htmlFor=input.id;
      const find=button('Look up barcode',()=>{}); find.type='submit';
      form.append(label,input,find); form.addEventListener('submit',event=>{event.preventDefault(); if(form.reportValidity()) lookup(input.value);}); controls.append(form);
    } else if(kind==='photo') {
      controls.append(node('p','Take or upload a grocery photo. You can view it before sending it to Gemini for draft suggestions.','form-hint'));
      for(const [label,capture] of [['Take a photo',true],['Upload a photo',false]]) {
        const input=node('input'); input.type='file'; input.accept='image/jpeg,image/png,image/webp'; if(capture) input.setAttribute('capture','environment');
        input.id=capture?'capture-take-photo':'capture-upload-photo'; input.setAttribute('aria-label',label); const field=node('div',undefined,'field');
        const title=node('label',label); title.htmlFor=input.id; field.append(title,input); controls.append(field);
        input.addEventListener('change',()=>{ if(input.files?.[0]) preparePhoto(input.files[0]); });
      }
    } else {
      controls.append(node('p','Record up to 30 seconds. For example: “1 bag containing 8 mandarins, and 2 cartons of oat milk.” Listen before sending it to Gemini.','form-hint'),button('Start recording',startVoice));
    }
  }
  function begin(kind) {
    setup(kind);
    ui.open('capture-dialog',{onCancel:cancel,busy:()=>saving,fallback:'[data-capture="'+kind+'"]'});
  }
  async function preparePhoto(file) {
    const id=++session; request?.abort(); message('Preparing photo…'); review.hidden=true; rows=[];
    try {
      if(file.size > 20*1024*1024 || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('Choose a JPEG, PNG or WebP photo under 20 MB.');
      const image=await createImageBitmap(file);
      const scale=Math.min(1,1600/Math.max(image.width,image.height));
      const canvas=document.createElement('canvas'); canvas.width=Math.max(1,Math.round(image.width*scale)); canvas.height=Math.max(1,Math.round(image.height*scale));
      const ctx=canvas.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(image,0,0,canvas.width,canvas.height); image.close();
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));
      if(id!==session) return;
      if(!blob || blob.size>3*1024*1024) throw Error('This photo is too large. Try a smaller photo.');
      media=blob; showBlob(blob,'photo'); message('Photo ready. Check it, then propose items.');
      controls.replaceChildren(button('Propose items from photo',extract));
    } catch(error) { if(id===session) message(friendly(error,'Camera'),true); }
  }
  async function extract() {
    if(!media || request) return;
    const id=session; request=new AbortController();
    for(const el of controls.querySelectorAll('button,input')) el.disabled=true;
    message('Asking Gemini for editable drafts…');
    try {
      const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(media);});
      if(id!==session) return;
      const result=await json('/api/captures/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:method,mimeType:media.type.startsWith('audio/mp4')?'audio/m4a':media.type.split(';')[0],data})});
      if(id!==session) return;
      if(!result.items?.length) throw Error('No groceries were identified. Retry with a clearer capture or use manual entry.');
      await showDrafts(result.items,result.transcript);
    } catch(error) { if(id===session && error.name!=='AbortError') message(friendly(error),true); }
    finally { if(id===session) {request=null;for(const el of controls.querySelectorAll('button,input')) el.disabled=false;} }
  }
  async function startVoice() {
    if(!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) { message('Recording is unavailable in this browser. Use HTTPS, try another browser, or use manual entry.',true); return; }
    const id=++session; stopDevices(); message('Waiting for microphone permission…');
    const start=controls.querySelector('button'); start.disabled=true;
    try {
      const acquired=await navigator.mediaDevices.getUserMedia({audio:true});
      if(id!==session) {acquired.getTracks().forEach(t=>t.stop());return;}
      stream=acquired;
      const type=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(type=>MediaRecorder.isTypeSupported(type));
      if(!type) throw Error('This browser cannot record a supported audio format. Try another browser or use manual entry.');
      const chunks=[]; let size=0;
      const active=new MediaRecorder(stream,{mimeType:type}); recorder=active;
      active.ondataavailable=event=>{if(event.data.size){chunks.push(event.data);size+=event.data.size;if(size>3*1024*1024 && active.state==='recording')active.stop();}};
      active.onerror=()=>{if(id===session){stopDevices();message('Recording failed. Retry or use manual entry.',true);}};
      active.onstop=()=>{
        acquired.getTracks().forEach(t=>t.stop()); clearTimeout(timer);
        if(id!==session)return;
        recorder=null;stream=null;
        const blob=new Blob(chunks,{type:type.split(';')[0]});
        if(!blob.size || blob.size>3*1024*1024){setup('voice');message('Recording was empty or too large. Try a shorter description.',true);return;}
        media=blob;showBlob(blob,'voice');controls.replaceChildren(button('Propose items from recording',extract));message('Recording ready. Listen, then propose items.');
      };
      active.start(500); timer=setTimeout(()=>{if(active.state==='recording')active.stop();},30000);
      controls.replaceChildren(button('Stop recording',()=>{if(active.state==='recording')active.stop();}));message('Recording… stops after 30 seconds.');
    } catch(error){if(id===session){stopDevices();start.disabled=false;message(friendly(error,'Microphone'),true);}}
  }
  async function startBarcode() {
    if(!navigator.mediaDevices?.getUserMedia){message('Camera access requires HTTPS and a supported browser. Enter a barcode number or use manual entry.',true);return;}
    const id=++session; request?.abort();request=null;stopDevices();message('Waiting for camera permission…');
    const start=controls.querySelector('button'); start.disabled=true;
    try {
      const acquired=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      if(id!==session){acquired.getTracks().forEach(t=>t.stop());return;}
      stream=acquired;
      const video=node('video');video.muted=true;video.autoplay=true;video.playsInline=true;video.className='capture-preview';video.srcObject=stream;source.replaceChildren(video);await video.play();
      const {BarcodeDetector,setZXingModuleOverrides}=await import('/vendor/barcode.js');
      setZXingModuleOverrides({locateFile:path=>path.endsWith('.wasm')?'/vendor/zxing_reader.wasm':path});
      if(id!==session)return;
      const detector=new BarcodeDetector({formats:['ean_8','ean_13','upc_a','upc_e','itf','code_128','qr_code']});
      message('Scanning… hold the barcode steady in good light.');
      timer=setTimeout(()=>{if(id===session){++session;stopDevices();start.disabled=false;message('No readable barcode found. Retry, enter its number, or use manual entry.',true);}},20000);
      async function scan(){
        try {
          const found=await detector.detect(video);
          if(id!==session || !stream)return;
          if(found.length){
            const item=found[0];stopDevices();start.disabled=false;
            if(item.format==='qr_code'){message('QR codes are unsupported. Retry with an EAN or UPC food barcode, or use manual entry.',true);return;}
            await lookup(item.rawValue);return;
          }
          scanTimer=setTimeout(scan,180);
        } catch(error){if(id===session){stopDevices();start.disabled=false;message('The barcode could not be read. Retry, enter its number, or use manual entry.',true);}}
      }
      scan();
    } catch(error){if(id===session){stopDevices();start.disabled=false;message(friendly(error,'Camera'),true);}}
  }
  async function lookup(code) {
    if(request)return;
    code=String(code).trim();lastBarcode=code;
    const input=$('#capture-barcode');if(input)input.value=code;
    $('#capture-retry').textContent='Retry lookup';
    stopDevices(); const id=session;request=new AbortController();message('Looking up '+code+'…');
    review.hidden=true;rows=[];rowsNode.replaceChildren();
    source.replaceChildren(node('p','Barcode: '+code,'input-hint'));
    try {
      const result=await json('/api/captures/barcode/'+encodeURIComponent(code)); if(id!==session)return;
      const p=result.product;source.replaceChildren();
      if(p.image){const image=node('img');image.src=p.image;image.alt=p.name||'Product photo from Open Food Facts';image.className='capture-preview';source.append(image);}
      source.append(node('p','Open Food Facts · '+code),node('p',[p.brands,p.packageSize].filter(Boolean).join(' · ')));
      if(p.ingredients){const details=node('details');details.append(node('summary','Product ingredients'),node('p',p.ingredients));source.append(details);}
      if(p.allergens)source.append(node('p','Reported allergens: '+p.allergens));
      if(result.lookup){const detail=node('p','Lookup '+result.lookup.requestId+' · HTTP '+result.lookup.upstreamStatus+' · '+result.lookup.attempts+' attempt(s)','input-hint');source.append(detail);}
      await showDrafts([{name:p.name,quantity:'',unit:'',packageSize:p.packageSize,sourceText:[p.name,p.brands,p.packageSize].filter(Boolean).join(' · ')}]);
    }catch(error){if(id===session && error.name!=='AbortError'){
      message(friendly(error),true);
      if(error.lookup){const details=node('details');details.append(node('summary','Lookup details'),node('p',[error.code,'Request '+error.lookup.requestId,error.lookup.upstreamStatus?'Upstream HTTP '+error.lookup.upstreamStatus:'Network/timeout',error.lookup.networkCode].filter(Boolean).join(' · '),'input-hint'));source.append(details);}
    }}
    finally{if(id===session)request=null;}
  }
  function field(row,key,label,type='text',max) {
    const input=node('input');input.id='draft-'+row.key+'-'+key;input.type=type;input.value=row.draft[key]??'';
    if(max)input.maxLength=max;
    if(['name','quantity','unit'].includes(key))input.required=true;
    if(type==='date'){input.min='0001-01-01';input.max='9999-12-31';}
    if(type==='number'){input.min='0';input.step=key==='contentsCount'?'1':'any';input.inputMode='decimal';}
    input.addEventListener('input',()=>{input.setCustomValidity('');row.draft[key]=input.value;});
    row.inputs[key]=input;
    const wrap=node('div',undefined,'field'),title=node('label',label);title.htmlFor=input.id;wrap.append(title,input);return wrap;
  }
  function reference(row,key,label,api,hint) {
    const wrap=node('div',undefined,'field'), title=node('label',label),select=node('select');select.id='draft-'+row.key+'-'+key;title.htmlFor=select.id;
    api.set(select,'');
    const matched=globalThis.captureDrafts.matchReference(api.values(),hint);
    if(matched)select.value=matched._id;
    row.draft[key]=select.value;row.inputs[key]=select;select.addEventListener('change',()=>row.draft[key]=select.value);
    wrap.append(title,select);
    if(hint && !matched){
      const suggestion=node('p','Suggested “'+hint+'” has no saved match. Choose a location or add it in Settings.','input-hint capture-suggestion');
      if(key==='categoryId')suggestion.textContent='Suggested category “'+hint+'” has no saved match.';
      wrap.append(suggestion);
      select.addEventListener('change',()=>{suggestion.hidden=!!select.value;});
    }
    return wrap;
  }
  async function showDrafts(items,transcript='') {
    const id=session;stopDevices();message('Preparing review…');
    // Re-fetch before matching: a capture can outlast initial loading or a
    // location can be added on another device. No reference is ever created.
    await Promise.allSettled([globalThis.categoryUI.refresh(),globalThis.storageUI.refresh()]);
    if(id!==session)return;
    controls.replaceChildren();rowsNode.replaceChildren();review.hidden=false;dialog.classList.add('capture-reviewing');
    if(method!=='photo') {
      const details=node('details',undefined,'capture-source-details');
      details.append(node('summary',method==='barcode'?'Product & lookup details':'Recording & captured wording'),...source.childNodes);
      if(transcript)details.append(node('p',transcript,'capture-wording'));
      source.replaceChildren(details);review.after(source);
    }
    rows=items.map(draft=>({key:crypto.randomUUID(),draft,inputs:{},submitted:null}));
    const labels={name:'name',quantity:'quantity',unit:'unit',contentsCount:'contents count',expiryDate:'expiry',storage:'location',category:'category',packageSize:'package size'};
    for(const [index,row] of rows.entries()) {
      const el=node('li',undefined,'bulk-review-row capture-row');row.el=el;
      const header=node('div',undefined,'capture-row-header');
      const remove=button('Remove item',()=>{if(saving)return;rows=rows.filter(r=>r!==row);el.remove();save.disabled=!rows.length;if(!rows.length)message('All drafts removed. Retry, use manual entry, or cancel.');});
      header.append(node('h3','Item '+(index+1)),remove);el.append(header);
      const uncertain=[...new Set([...(row.draft.uncertainFields||[]),...['name','quantity','unit'].filter(key=>row.draft[key]==null || row.draft[key]==='')])].map(key=>labels[key]).filter(Boolean);
      if(uncertain.length)el.append(node('p','Check: '+uncertain.join(', ')+'.','input-hint capture-uncertainty'));
      el.append(field(row,'name','Item name','text',100));
      const amount=node('div',undefined,'field-row');amount.append(field(row,'quantity','Quantity','number'),field(row,'unit','Unit','text',40));el.append(amount);
      const locationDate=node('div',undefined,'field-row');
      locationDate.append(reference(row,'storageId','Storage location (optional)',globalThis.storageUI,row.draft.storage),field(row,'expiryDate','Expiry date (optional)','date'));el.append(locationDate);
      if(row.draft.contentsCount!=='' && row.draft.contentsCount!=null)el.append(field(row,'contentsCount','Contents count (optional)','number'));
      const more=node('details',undefined,'capture-more');more.append(node('summary','More details'),reference(row,'categoryId','Category (optional)',globalThis.categoryUI,row.draft.category),field(row,'packageSize','Package size (optional)','text',60));
      if(!row.inputs.contentsCount)more.append(field(row,'contentsCount','Contents count (optional)','number'));
      el.append(more);
      if(row.draft.sourceText && !transcript){const wording=node('details',undefined,'capture-wording-details');wording.append(node('summary','Captured wording'),node('p',row.draft.sourceText,'capture-wording'));el.append(wording);}
      row.feedback=node('p',undefined,'form-message');row.feedback.setAttribute('role','status');el.append(row.feedback);rowsNode.append(el);
    }
    matchReview?.dispose();matchReview=globalThis.createCaptureMatchReview(rows,{isBusy:()=>saving});
    save.disabled=false;message('Review items before saving.');
  }
  review.addEventListener('submit',async event=>{
    event.preventDefault();if(saving || !rows.length)return;
    for(const row of rows){
      row.inputs.name.setCustomValidity(row.inputs.name.value.trim()?'':'Enter an item name.');
      row.inputs.quantity.setCustomValidity(Number(row.inputs.quantity.value)>0 && Number.isFinite(Number(row.inputs.quantity.value))?'':'Enter a quantity greater than zero.');
      row.inputs.unit.setCustomValidity(row.inputs.unit.value.trim()?'':'Enter a unit.');
      const count=row.inputs.contentsCount.value;
      row.inputs.contentsCount.setCustomValidity(!count || (Number.isSafeInteger(Number(count)) && Number(count)>0)?'':'Enter a whole contents count greater than zero, or leave blank.');
      row.inputs.packageSize.setCustomValidity((globalThis.captureDrafts.packageLabel(row.inputs.packageSize.value,count)||'').length<=60?'':'Keep the package size and contents label under 60 characters.');
    }
    if(!review.checkValidity()){for(const detail of review.querySelectorAll('details'))if([...detail.querySelectorAll('input,select')].some(input=>!input.validity.valid))detail.open=true;review.reportValidity();return;}
    if(!matchReview?.validate())return;
    lockSave(true);message('Saving confirmed items…');let successes=0;
    try {
      for(const row of [...rows]) {
        // Freeze this payload before dispatch. An uncertain network result retries exactly
        // this payload/key, so even a successful write with a lost response cannot duplicate.
        row.submitted ||= {name:row.inputs.name.value,quantity:Number(row.inputs.quantity.value),unit:row.inputs.unit.value,packageSize:globalThis.captureDrafts.packageLabel(row.inputs.packageSize.value,row.inputs.contentsCount.value),categoryId:row.inputs.categoryId.value||null,storageId:row.inputs.storageId.value||null,expiryDate:row.inputs.expiryDate.value||null,...matchReview.decision(row)};
        try {
          const response=await fetch('/api/captures/save',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':row.key},body:JSON.stringify(row.submitted)});
          const data=await response.json();
          if(!response.ok){if(response.status>=400 && response.status<500)row.submitted=null;if(data.code==='CAPTURE_MATCH_REVIEW_REQUIRED')matchReview.refresh(row);throw Error(data.error||'Unable to save this item.');}
          globalThis.kitchenUnits?.remember(row.submitted.unit);rows=rows.filter(r=>r!==row);row.el.remove();successes++;
        }catch(error){
          row.feedback.textContent=row.submitted?'Save result is uncertain. Retry this same confirmed item safely, or check My Kitchen before starting another capture.':friendly(error);
          row.feedback.className='form-message error';
        }
      }
      if(successes)await ui.refreshAll();
      if(!rows.length){ui.toast('Saved '+successes+' item'+(successes===1?'':'s')+' to My Kitchen.');lockSave(false);cancel();return;}
      message((successes?successes+' saved. ':'')+'Some items need attention. Retry the remaining items; saved items will not be added again.',true);
    }finally{
      lockSave(false);
      for(const row of rows)if(row.submitted)for(const input of Object.values(row.inputs))input.disabled=true;
      matchReview?.sync();
    }
  });
  for(const el of document.querySelectorAll('[data-capture]'))el.addEventListener('click',()=>begin(el.dataset.capture));
  $('#capture-cancel').addEventListener('click',cancel);
  $('#capture-manual').addEventListener('click',()=>{if(saving)return;cancel();$('#add-ingredient').click();});
  $('#capture-retry').addEventListener('click',()=>{if(saving)return;if(method==='barcode' && lastBarcode)lookup(lastBarcode);else setup(method);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden && stream){++session;stopDevices();message('Capture stopped while the app was hidden. Retry when ready.');for(const el of controls.querySelectorAll('button'))el.disabled=false;}});
  window.addEventListener('pagehide',()=>{++session;stopDevices();request?.abort();});
})();
