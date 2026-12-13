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
  const task = $('#capture-task');
  const taskHeading = $('#capture-task-heading');
  const primarySlot = $('#capture-primary-action');
  const retry = $('#capture-retry');
  let phase = 'idle', retryableError = false;
  function syncState() {
    dialog.dataset.phase=phase;
    retry.hidden=method==='manual' || ['capturing','processing'].includes(phase) || !(media || lastBarcode || retryableError);
    retry.disabled=saving;
    save.hidden=review.hidden || (phase!=='review' && (phase!=='error' || controls.childElementCount>0 || primarySlot.childElementCount>0));
    primarySlot.hidden=!primarySlot.childElementCount || !save.hidden;
    task.hidden=method==='manual' && !source.childElementCount && !controls.childElementCount;
    $('#capture-no-barcode').hidden=method!=='barcode' || !review.hidden || ['capturing','processing'].includes(phase);
    $('#capture-manual').hidden=method==='manual';
  }
  function setPhase(next) { phase=next; syncState(); }
  function primaryAction(text, action) {
    const el=button(text,action);el.className='button primary';primarySlot.replaceChildren(el);syncState();return el;
  }
  function updateRequiredSummary() {
    let missing=0;
    for(const row of rows) {
      if(!row.issues)continue;
      const count=Object.values(row.inputs).filter(input=>input.getAttribute('aria-invalid')==='true').length;
      missing+=count;
      row.issues.textContent=count ? count+' required '+(count===1?'detail':'details')+' missing' : '';
      row.issues.hidden=!count;
    }
    const summary=$('#capture-required-summary');
    summary.hidden=!missing;
    summary.textContent=missing ? 'Some required details were not identified. Complete the highlighted fields before saving.' : '';
  }
  let destination = 'kitchen', edited = false;
  const destinationName = () => destination === 'shopping' ? 'Shopping List' : 'My Kitchen';
  let session = 0, method, stream, recorder, timer, scanTimer, request, media, objectUrl, rows = [], saving = false, lastBarcode = null, matchReview = null;
  const node = (tag,text,className) => { const el=document.createElement(tag); if (text !== undefined) el.textContent=text; if(className) el.className=className; return el; };
  const button = (text,action) => { const el=node('button',text,'button secondary'); el.type='button'; el.addEventListener('click',action); return el; };
  const message = (text,error=false) => { status.textContent=text; status.className='form-message capture-status'+(error?' error':''); if(error){retryableError=true;phase='error';} syncState(); };
  function stopDevices() {
    clearTimeout(timer); clearTimeout(scanTimer);
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    recorder = null;
    stream?.getTracks().forEach(track => track.stop()); stream=null;
  }
  function clearCapture(keepDrafts = false) {
    ++session; request?.abort(); request=null; stopDevices();
    if (!keepDrafts) { matchReview?.dispose(); matchReview=null;rows.forEach(row=>row.photoEditor?.dispose()); rows=[]; edited=false; }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl=null; media=null; lastBarcode=null;
    dialog.classList.toggle('capture-reviewing', keepDrafts && rows.length > 0); task.append(controls,source);
    primarySlot.replaceChildren();retryableError=false;phase='idle';
    $('#capture-retry').textContent='Retry capture';
    review.hidden=!keepDrafts || !rows.length; source.replaceChildren(); controls.replaceChildren();
    if (!keepDrafts) rowsNode.replaceChildren();
    updateRequiredSummary();syncState();
  }
  function cancel(force = false) {
    if (saving) return false;
    if (!force && (edited || rows.some(row => row.submitted)) && !confirm('Discard edited drafts? Cancel to keep reviewing. If a save result was uncertain, retry it before starting again.')) return false;
    clearCapture(); ui.dismiss('capture-dialog');
  }
  function lockSave(value) {
    saving=value; ui.busy(value);
    for (const el of dialog.querySelectorAll('button,input,select')) el.disabled=value;
    save.textContent=value ? 'Saving…' : 'Confirm and save to ' + destinationName();
    syncState();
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
    if(error.name==='NotFoundError') return 'No '+(device||'Device').toLowerCase()+' was found. Use another device or manual entry.';
    if(error.name==='NotReadableError') return device+' is busy or unavailable. Close other apps using it, then retry.';
    if(error instanceof TypeError || error instanceof SyntaxError) return 'The capture could not be completed. Check your connection, retry, or use manual entry.';
    return error.message || 'Capture failed. Retry or use manual entry.';
  }
  function setup(kind, keepDrafts = false) {
    clearCapture(keepDrafts); method=kind; message(keepDrafts && rows.length ? 'Your reviewed drafts are kept below. New results will be added for review.' : '');
    $('#capture-switch').value='';
    $('#capture-destination').textContent='Adding to ' + destinationName() + (destination==='shopping' ? ' · planned purchase' : '');
    save.textContent='Confirm and save to ' + destinationName();
    $('#capture-heading').textContent=kind==='barcode'?'Scan barcode':kind==='photo'?'Add from photo':kind==='voice'?'Add by voice':'Add manually';
    taskHeading.textContent=kind==='barcode'?'Scan a barcode':kind==='photo'?'Choose a photo':kind==='voice'?'Record your groceries':'Item details';
    if(kind==='barcode') {
      const camera=node('div',undefined,'camera-entry');
      camera.append(node('p','Point the rear camera at a food barcode. QR codes are unsupported. Nothing is saved until you confirm.','form-hint'));
      const start=button('Start camera',startBarcode);start.className='button primary';camera.append(start);controls.append(camera);
      const form=node('form',undefined,'barcode-entry'), heading=node('h4','Enter barcode number instead'),label=node('label','Barcode number');
      const input=node('input'); input.id='capture-barcode'; input.inputMode='numeric'; input.pattern='[0-9]{8,14}'; input.required=true; label.htmlFor=input.id;
      const find=button('Look up barcode',()=>{}); find.type='submit';
      form.append(heading,label,input,find);
      const choosePath=manual=>{start.className='button '+(manual?'secondary':'primary');find.className='button '+(manual?'primary':'secondary');};
      form.addEventListener('focusin',()=>choosePath(true));start.addEventListener('focus',()=>choosePath(false));
      form.addEventListener('submit',event=>{event.preventDefault(); if(form.reportValidity()) lookup(input.value);});controls.append(form);
    } else if(kind==='photo') {
      controls.append(node('p','Take or upload a grocery photo. Check it before identifying items.','form-hint'));
      const choices=node('div',undefined,'photo-choices');
      for(const [label,capture] of [['Take a photo',true],['Upload a photo',false]]) {
        const input=node('input'); input.type='file'; input.accept='image/jpeg,image/png,image/webp'; if(capture) input.setAttribute('capture','environment');
        input.id=capture?'capture-take-photo':'capture-upload-photo'; input.className='file-choice-input'; input.setAttribute('aria-label',label);
        const field=node('div',undefined,'file-choice');
        const title=node('label',label);title.htmlFor=input.id;field.append(input,title);choices.append(field);
        input.addEventListener('change',()=>{ if(input.files?.[0]) preparePhoto(input.files[0]); });
      }
      controls.append(choices,node('p','JPEG, PNG or WebP · up to 20 MB','input-hint'));
    } else if(kind==='voice') {
      const start=button('Start recording',startVoice);start.className='button primary';
      controls.append(node('p','Record up to 30 seconds. For example: “1 bag containing 8 mandarins, and 2 cartons of oat milk.” Listen before identifying items.','form-hint'),start);
    }
    setPhase(kind==='manual'?'review':'idle');
  }

  async function begin(kind, target = ui.view().selected, seeds = []) {
    destination=target;
    setup(kind);edited=seeds.length>0;
    ui.open('capture-dialog',{onCancel:()=>cancel(),busy:()=>saving,fallback:'#floating-add'});
    if(seeds.length){const id=session;await showDrafts(seeds,'',false);if(id!==session || !dialog.open)return;edited=true;setup(kind,true);}
  }
  async function preparePhoto(file) {
    const id=++session; request?.abort();request=null;setPhase('processing'); message('Preparing photo…');
    try {
      if(file.size > 20*1024*1024 || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('Choose a JPEG, PNG or WebP photo under 20 MB.');
      const image=await createImageBitmap(file);
      const scale=Math.min(1,1600/Math.max(image.width,image.height));
      const canvas=document.createElement('canvas'); canvas.width=Math.max(1,Math.round(image.width*scale)); canvas.height=Math.max(1,Math.round(image.height*scale));
      const ctx=canvas.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(image,0,0,canvas.width,canvas.height); image.close();
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.85));
      if(id!==session) return;
      if(!blob || blob.size>3*1024*1024) throw Error('This photo is too large. Try a smaller photo.');
      media=blob; showBlob(blob,'photo');controls.replaceChildren();primaryAction('Identify items',extract);setPhase('ready');message('Photo ready. Check it, then identify items.');
    } catch(error) { if(id===session) message(friendly(error,'Camera'),true); }
  }
  async function extract() {
    if(!media || request) return;
    const id=session; request=new AbortController();setPhase('processing');
    for(const el of [...controls.querySelectorAll('button,input'),...primarySlot.querySelectorAll('button')]) el.disabled=true;
    message('Identifying items…');
    try {
      const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(media);});
      if(id!==session) return;
      const result=await json('/api/captures/extract',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:method,mimeType:media.type.startsWith('audio/mp4')?'audio/m4a':media.type.split(';')[0],data})});
      if(id!==session) return;
      if(!result.items?.length) throw Error('No groceries were identified. Retry with a clearer capture or use manual entry.');
      await showDrafts(result.items,result.transcript);
    } catch(error) { if(id===session && error.name!=='AbortError') message(friendly(error),true); }
    finally { if(id===session) {request=null;for(const el of [...controls.querySelectorAll('button,input'),...primarySlot.querySelectorAll('button')]) el.disabled=false;syncState();} }
  }
  async function startVoice() {
    if(!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) { message('Recording is unavailable in this browser. Use HTTPS, try another browser, or use manual entry.',true); return; }
    const id=++session; stopDevices();setPhase('capturing'); message('Waiting for microphone permission…');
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
        if(!blob.size || blob.size>3*1024*1024){setup('voice',true);message('Recording was empty or too large. Try a shorter description.',true);return;}
        media=blob;showBlob(blob,'voice');controls.replaceChildren();primaryAction('Identify items',extract);setPhase('ready');message('Recording ready. Listen, then identify items.');
      };
      active.start(500); timer=setTimeout(()=>{if(active.state==='recording')active.stop();},30000);
      const stop=button('Stop recording',()=>{if(active.state==='recording')active.stop();});stop.className='button primary';controls.replaceChildren(stop);message('Recording… stops after 30 seconds.');
    } catch(error){if(id===session){stopDevices();start.disabled=false;message(friendly(error,'Microphone'),true);}}
  }
  async function startBarcode() {
    if(!navigator.mediaDevices?.getUserMedia){message('Camera access requires HTTPS and a supported browser. Enter a barcode number or use manual entry.',true);return;}
    const id=++session; request?.abort();request=null;stopDevices();setPhase('capturing');message('Waiting for camera permission…');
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
    stopDevices(); const id=session;request=new AbortController();setPhase('processing');message('Looking up '+code+'…');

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
      message(error.code==='PRODUCT_NOT_FOUND' ? 'Product not found in Open Food Facts. The barcode was read, but the database has no matching record. Retry, switch method, or enter the product manually.' : friendly(error),true);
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
    api.set(select,row.draft[key]||'');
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
  async function showDrafts(items,transcript='',highlightRequired=method!=='manual') {
    const id=session;stopDevices();message('Preparing review…');
    // Re-fetch before matching: a capture can outlast initial loading or a
    // location can be added on another device. No reference is ever created.
    await Promise.allSettled([globalThis.categoryUI.refresh(),globalThis.storageUI.refresh()]);
    if(id!==session)return;
    controls.replaceChildren();primarySlot.replaceChildren();review.hidden=false;dialog.classList.add('capture-reviewing');
    taskHeading.textContent=method==='photo'?'Your photo':method==='manual'?'Item details':'Capture details';
    if(method!=='photo' && method!=='manual') {
      const details=node('details',undefined,'capture-source-details');
      details.append(node('summary',method==='barcode'?'Product & lookup details':'Recording & captured wording'),...source.childNodes);
      if(transcript)details.append(node('p',transcript,'capture-wording'));
      source.replaceChildren(details);
    }
    const newRows=items.map(draft=>({key:crypto.randomUUID(),draft,inputs:{},submitted:null}));
    rows.push(...newRows);
    const labels={name:'name',quantity:'quantity',unit:'unit',contentsCount:'contents count',expiryDate:'expiry',storage:'location',category:'category',packageSize:'package size'};
    for(const [index,row] of newRows.entries()) {
      const el=node('li',undefined,'bulk-review-row capture-row');row.el=el;
      const header=node('div',undefined,'capture-row-header');
      const remove=button('Remove item',()=>{if(saving)return;edited=true;rows=rows.filter(r=>r!==row);row.photoEditor?.dispose();el.remove();save.disabled=!rows.length;updateRequiredSummary();syncState();if(!rows.length)message('All drafts removed. Retry, use manual entry, or cancel.');});
      header.append(node('h3','Item '+(rows.length-newRows.length+index+1)),remove);el.append(header);
      row.issues=node('p','', 'draft-issues');row.issues.hidden=true;el.append(row.issues);
      const uncertain=[...new Set((row.draft.uncertainFields||[]).filter(key=>!['name','quantity','unit'].includes(key)))].map(key=>labels[key]).filter(Boolean);
      if(uncertain.length)el.append(node('p','Check optional details: '+uncertain.join(', ')+'.','input-hint capture-uncertainty'));
      el.append(field(row,'name','Item name','text',100));
      const amount=node('div',undefined,'field-row');amount.append(field(row,'quantity',destination==='shopping'?'Planned quantity':'Quantity','number'),field(row,'unit','Unit','text',40));el.append(amount);
      const locationDate=node('div',undefined,'field-row');
      locationDate.append(reference(row,'storageId','Storage location (optional)',globalThis.storageUI,row.draft.storage),field(row,'expiryDate','Expiry date (optional)','date'));locationDate.hidden=destination==='shopping';el.append(locationDate);
      if(row.draft.contentsCount!=='' && row.draft.contentsCount!=null)el.append(field(row,'contentsCount','Contents count (optional)','number'));
      const more=node('details',undefined,'capture-more');more.append(node('summary','More details'),reference(row,'categoryId','Category (optional)',globalThis.categoryUI,row.draft.category),field(row,'packageSize','Package size (optional)','text',60));
      if(!row.inputs.contentsCount)more.append(field(row,'contentsCount','Contents count (optional)','number'));
      const photoDetails=node('details',undefined,'item-photo-details');photoDetails.append(node('summary','Item photo (optional)'));const photoMount=node('div',undefined,'item-photo-editor');photoDetails.append(photoMount);more.append(photoDetails);
      row.photoEditor=globalThis.itemPhotos.createEditor(photoMount,()=>{edited=true;save.disabled=saving||rows.some(item=>item.photoEditor&&!item.photoEditor.ready());});
      if(Object.hasOwn(row.draft,'displayPhoto'))row.photoEditor.load(null,row.draft.displayPhoto);
      el.append(more);
      if(row.draft.sourceText && !transcript){const wording=node('details',undefined,'capture-wording-details');wording.append(node('summary','Captured wording'),node('p',row.draft.sourceText,'capture-wording'));el.append(wording);}
      row.feedback=node('p',undefined,'form-message');row.feedback.setAttribute('role','status');el.append(row.feedback);rowsNode.append(el);
      for(const key of ['name','quantity','unit'])globalThis.kitchenValidation.bind(row.inputs[key],key,{initial:highlightRequired});
    }
    if(matchReview)matchReview.add(newRows);
    else matchReview=globalThis.createCaptureMatchReview(rows,{isBusy:()=>saving,destination});
    save.disabled=false;setPhase('review');updateRequiredSummary();message('');
    if(newRows[0]) { newRows[0].inputs.name.focus({preventScroll:true}); newRows[0].el.scrollIntoView({block:'start'}); }
  }
  review.addEventListener('submit',async event=>{
    event.preventDefault();if(saving || !rows.length || rows.some(row=>!row.photoEditor.ready()))return;
    for(const row of rows){
      const count=row.inputs.contentsCount.value;
      row.inputs.contentsCount.setCustomValidity(!count || (Number.isSafeInteger(Number(count)) && Number(count)>0)?'':'Enter a whole contents count greater than zero, or leave blank.');
      row.inputs.packageSize.setCustomValidity((globalThis.captureDrafts.packageLabel(row.inputs.packageSize.value,count)||'').length<=60?'':'Keep the package size and contents label under 60 characters.');
    }
    if(!globalThis.kitchenValidation.validate(review))return;
    if(!review.checkValidity()){for(const detail of review.querySelectorAll('details'))if([...detail.querySelectorAll('input,select')].some(input=>!input.validity.valid))detail.open=true;globalThis.kitchenValidation.focusFirst(review);return;}
    if(!matchReview?.validate())return;
    lockSave(true);message('Saving confirmed items…');let successes=0;
    try {
      for(const row of [...rows]) {
        // Freeze this payload before dispatch. An uncertain network result retries exactly
        // this payload/key, so even a successful write with a lost response cannot duplicate.
        row.submitted ||= {...(destination==='shopping'?{destination}:{}),name:row.inputs.name.value,quantity:Number(row.inputs.quantity.value),unit:row.inputs.unit.value,packageSize:globalThis.captureDrafts.packageLabel(row.inputs.packageSize.value,row.inputs.contentsCount.value),categoryId:row.inputs.categoryId.value||null,storageId:row.inputs.storageId.value||null,expiryDate:row.inputs.expiryDate.value||null,...matchReview.decision(row),...(row.photoEditor.read()!==undefined?{photo:row.photoEditor.read()}:{})};
        try {
          const response=await fetch('/api/captures/save',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':row.key},body:JSON.stringify(row.submitted)});
          const data=await response.json();
          if(!response.ok){if(response.status>=400 && response.status<500)row.submitted=null;if(data.code==='CAPTURE_MATCH_REVIEW_REQUIRED')matchReview.refresh(row);throw Error(data.error||'Unable to save this item.');}
          globalThis.kitchenUnits?.remember(row.submitted.unit);rows=rows.filter(r=>r!==row);row.photoEditor.dispose();row.el.remove();successes++;
        }catch(error){
          row.feedback.textContent=row.submitted?'Save result is uncertain. Retry this same confirmed item safely, or check '+destinationName()+' before starting another capture.':friendly(error);
          row.feedback.className='form-message error';
        }
      }
      if(successes)await ui.refreshAll();
      if(!rows.length){ui.toast('Saved '+successes+' item'+(successes===1?'':'s')+' to '+destinationName()+'.');lockSave(false);cancel(true);return;}
      message((successes?successes+' saved. ':'')+'Some items need attention. Retry the remaining items; saved items will not be added again.',true);
    }finally{
      lockSave(false);
      for(const row of rows)if(row.submitted)for(const input of Object.values(row.inputs))input.disabled=true;
      matchReview?.sync();for(const row of rows)row.photoEditor.setDisabled(!!row.submitted);
      save.disabled=!rows.length||rows.some(row=>!row.photoEditor.ready());
    }
  });
  globalThis.kitchenCapture={begin};
  review.addEventListener('kitchen:validationchange',updateRequiredSummary);
  review.addEventListener('input',()=>{edited=true;});
  review.addEventListener('change',()=>{edited=true;});
  review.addEventListener('click',event=>{if(event.target.closest('.capture-match button'))edited=true;});
  $('#capture-cancel').addEventListener('click',()=>cancel());
  $('#capture-no-barcode').addEventListener('click',()=>message('No barcode available? Loose produce may not have one. Switch to Photo or Voice, or enter it manually.'));
  function switchMethod(kind) {
    if(saving)return;
    if(rows.some(row=>row.submitted)){message('Retry the uncertain save before switching methods, or cancel and check '+destinationName()+'.',true);return;}
    setup(kind,true);
    if(kind==='manual' && !rows.length) {
      void showDrafts([{name:'',quantity:'',unit:'',packageSize:''}]);
    }
    if(kind==='manual'){
      message('Enter or correct the fields below. Your drafts and matches are kept.');
      rows[0]?.inputs.name.focus();
    }
    controls.querySelector('button,input')?.focus();
  }
  $('#capture-manual').addEventListener('click',()=>switchMethod('manual'));
  $('#capture-switch').addEventListener('change',event=>{if(event.target.value)switchMethod(event.target.value);});
  $('#capture-retry').addEventListener('click',()=>{
    if(saving)return;
    if(rows.some(row=>row.submitted)){message('Retry the uncertain item with Confirm and save. Its original save key prevents duplicates.',true);return;}
    if(rows.length && !confirm('Retry recognition and replace these drafts? Cancel to keep your work, or switch input method to keep drafts and add more.'))return;
    if(rows.length){matchReview?.dispose();matchReview=null;rows.forEach(row=>row.photoEditor?.dispose());rows=[];rowsNode.replaceChildren();review.hidden=true;edited=false;}
    if(method==='barcode' && lastBarcode)lookup(lastBarcode);
    else if(media)extract();
    else if(method==='manual'){setup('manual');void showDrafts([{name:'',quantity:'',unit:'',packageSize:''}]);}
    else setup(method);
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden && stream){++session;stopDevices();message('Capture stopped while the app was hidden. Retry when ready.');for(const el of controls.querySelectorAll('button'))el.disabled=false;}});
  window.addEventListener('pagehide',()=>{++session;stopDevices();request?.abort();});
})();
