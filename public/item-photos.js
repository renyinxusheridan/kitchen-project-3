(() => {
  const MAX_BYTES=72*1024;
  const node=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
  function placeholder(text) {
    const root=node('span','photo-placeholder');
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','1.5');svg.setAttribute('aria-hidden','true');
    const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M16 8h.01');svg.append(path);
    root.append(svg,node('span','',text));return root;
  }
  function createEditor(root,onChange=()=>{}) {
    let revision=0,processing=false,locked=false,dirty=false,photo,previewUrl=null,objectUrl=null;
    const preview=node('div','item-photo-preview'), choices=node('div','photo-choices'), message=node('p','input-hint photo-message');
    message.setAttribute('role','status');message.setAttribute('aria-live','polite');
    const buttons=[];
    for(const [title,camera] of [['Choose a photo',false],['Take a photo',true]]){
      const field=node('div','file-choice'),input=node('input','file-choice-input');input.type='file';input.accept='image/jpeg,image/png,image/webp';input.id='item-photo-'+crypto.randomUUID();input.setAttribute('aria-label',title);if(camera)input.setAttribute('capture','environment');
      const label=node('label','',title);label.htmlFor=input.id;field.append(input,label);choices.append(field);buttons.push(input);
      input.addEventListener('change',()=>{if(input.files?.[0])prepare(input.files[0]);input.value='';});
    }
    const remove=node('button','button secondary','Remove photo');remove.type='button';buttons.push(remove);
    const hint=node('p','input-hint','Optional. Used only for this item; recognition images are not attached automatically.');
    root.append(preview,choices,remove,hint,message);
    function sync(){for(const button of buttons)button.disabled=locked||processing;remove.hidden=!previewUrl;}
    function revoke(){if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null;}
    function render(){
      preview.replaceChildren();
      if(previewUrl){const image=node('img');image.src=previewUrl;image.alt='Item photo preview';image.addEventListener('error',()=>{if(image.parentElement===preview)preview.replaceChildren(placeholder('Photo unavailable'));});preview.append(image);}
      else preview.append(placeholder('No item photo'));
      sync();
    }
    function load(url=null,draft=undefined){
      ++revision;revoke();processing=false;dirty=draft!==undefined;photo=draft;previewUrl=draft?('data:'+draft.mimeType+';base64,'+draft.data):draft===null?null:url;
      message.textContent='';message.className='input-hint photo-message';render();
    }
    async function prepare(file){
      const id=++revision;processing=true;sync();message.className='input-hint photo-message';message.textContent='Preparing photo…';onChange();
      try{
        if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>20*1024*1024)throw Error('Choose a JPEG, PNG or WebP photo under 20 MB. Your previous photo is kept.');
        const image=await createImageBitmap(file);
        try{
          const scale=Math.min(1,640/Math.max(image.width,image.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
          const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
          let blob;
          for(const quality of [.84,.7,.55,.4]){blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(blob&&blob.size<=MAX_BYTES)break;}
          if(!blob||blob.size>MAX_BYTES)throw Error('This photo is too detailed to attach. Try a smaller photo. Your previous photo is kept.');
          const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(Error('The photo could not be read. Your previous photo is kept.'));reader.readAsDataURL(blob);});
          if(id!==revision)return;
          revoke();objectUrl=URL.createObjectURL(blob);previewUrl=objectUrl;photo={mimeType:'image/jpeg',data};dirty=true;render();message.textContent='Preview ready. Save to attach this photo.';
        }finally{image.close();}
      }catch(error){if(id===revision){message.textContent=(error.message||'Could not prepare the photo.')+(error.message?.includes('previous photo')?'':' Your previous photo is kept.');message.className='input-hint photo-message error';}}
      finally{if(id===revision){processing=false;sync();onChange();}}
    }
    remove.addEventListener('click',()=>{++revision;revoke();previewUrl=null;photo=null;dirty=true;message.textContent='Photo will be removed when you save.';render();onChange();});
    load();
    return {load,read:()=>dirty?photo:undefined,changed:()=>dirty,ready:()=>!processing,setDisabled(value){locked=value;sync();},dispose(){++revision;revoke();}};
  }
  function thumbnail(item,destination){
    const button=node('button','item-thumbnail');button.type='button';
    function empty(){button.replaceChildren(placeholder('Add photo'));button.setAttribute('aria-label','Add photo for '+item.name);}
    if(item.photoUrl){const image=node('img');image.src=item.photoUrl;image.alt='Photo of '+item.name;image.loading='lazy';image.addEventListener('error',empty);button.append(image);button.setAttribute('aria-label','View or edit photo for '+item.name);}
    else empty();
    button.addEventListener('click',()=>open(item,destination));return button;
  }
  const dialog=document.querySelector('#item-photo-dialog'),save=document.querySelector('#item-photo-save');
  let saving=false,current;
  const editor=createEditor(document.querySelector('#item-photo-editor'),()=>{save.disabled=saving||!editor.ready()||!editor.changed();});
  function cancel(){if(saving)return false;if((editor.changed()||!editor.ready())&&!confirm('Discard your photo changes? Cancel to keep reviewing.'))return false;editor.load();globalThis.kitchenUI.dismiss('item-photo-dialog');}
  function open(item,destination){
    current={item,destination};editor.load(item.photoUrl);save.disabled=true;
    document.querySelector('#item-photo-heading').textContent='Item photo · '+item.name;
    document.querySelector('#item-photo-message').textContent='';
    globalThis.kitchenUI.open('item-photo-dialog',{onCancel:cancel,busy:()=>saving,fallback:'#floating-add'});
  }
  save.addEventListener('click',async()=>{
    if(saving||!editor.ready()||!editor.changed())return;
    saving=true;save.disabled=true;editor.setDisabled(true);globalThis.kitchenUI.busy(true);
    const message=document.querySelector('#item-photo-message');message.textContent='Saving photo…';message.className='form-message';
    try{
      const url='/api/'+(current.destination==='shopping'?'shopping-items':'ingredients')+'/'+encodeURIComponent(current.item._id)+'/photo';
      const response=await fetch(url,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({photo:editor.read()})});const data=await response.json();
      if(!response.ok)throw Error(data.error||'Unable to save the photo.');
      await globalThis.kitchenUI.refreshAll();globalThis.kitchenUI.dismiss('item-photo-dialog');editor.load();globalThis.kitchenUI.toast('Item photo saved.');
    }catch(error){message.textContent=(error instanceof TypeError?'Unable to confirm the photo save. Refresh the list before retrying.':error.message)+' Your previously saved photo is kept if the update did not complete.';message.className='form-message error';}
    finally{saving=false;editor.setDisabled(false);save.disabled=!editor.ready()||!editor.changed();globalThis.kitchenUI.busy(false);}
  });
  document.querySelector('#item-photo-cancel').addEventListener('click',cancel);
  const formEditors={};
  for(const [id,mount] of [['ingredient-form','ingredient-photo-editor'],['shopping-form','shopping-photo-editor']]){
    const form=document.querySelector('#'+id);formEditors[id]=createEditor(document.querySelector('#'+mount),()=>form.dispatchEvent(new Event('photochange')));
    form.addEventListener('reset',()=>formEditors[id].load());
  }
  globalThis.itemPhotos={createEditor,thumbnail,forForm:form=>formEditors[form.id]};
})();
