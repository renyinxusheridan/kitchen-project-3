(() => {
  const make=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
  function button(text,action){const el=make('button',text,'button secondary');el.type='button';el.addEventListener('click',action);return el;}
  function describe(food){
    const amounts=(food.totals||[]).slice(0,3).map(total=>total.quantity+' '+total.unit+(total.packageSize?' ('+total.packageSize+')':''));
    if((food.totals||[]).length>3)amounts.push('more unit groups');
    return [food.categoryName,...amounts,food.storageName,food.expiryDate?'earliest expiry '+food.expiryDate.slice(0,10):'no expiry'].filter(Boolean).join(' · ');
  }
  globalThis.createCaptureMatchReview = function(rows,{isBusy=()=>false,destination='kitchen'}={}) {
    let disposed=false;
    const requests=new Set(),controllers=new Map();
    async function query(names){
      const abort=new AbortController();requests.add(abort);
      try{
        const response=await fetch('/api/captures/matches',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({names}),signal:abort.signal});
        const data=await response.json();if(!response.ok)throw Error(data.error||'Could not check existing inventory.');return data;
      }finally{requests.delete(abort);}
    }
    function bind(row){
      const box=make('section',undefined,'capture-match');box.setAttribute('aria-label','Match existing item');
      row.inputs.unit.closest('.field-row').after(box);
      const c={row,box,mode:null,target:null,data:null,inventory:[],remember:false,version:0,timer:null,failed:false,frozen:false};controllers.set(row,c);
      function choose(food){
        if(c.frozen || isBusy())return;c.target=food;c.mode=food?'selected':'separate';c.remember=false;if(row.photoEditor&&!row.photoEditor.changed())row.photoEditor.load(food?.photoUrl);row.feedback.textContent='';render();
      }
      function chooseView(parent,foods,label){
        let current=foods.length===1?foods[0]:null;
        const details=make('p',current?describe(current):'Choose a candidate to see its stock details.','input-hint capture-match-details');
        let select;
        if(foods.length===1)parent.append(make('strong',current.name));
        else{
          select=make('select');select.id='capture-match-'+row.key+'-'+label.replace(/\W/g,'');
          const title=make('label',label);title.htmlFor=select.id;select.append(new Option('Choose an existing item',''));
          for(const food of foods)select.append(new Option(food.name+' · '+(food.totals?.[0]?food.totals[0].quantity+' '+food.totals[0].unit:'no stock')+' · '+food.storageName,food._id));parent.append(title,select);
        }
        parent.append(details);
        const use=button('Use existing item',()=>{if(current)choose(current);});use.disabled=!current;
        if(select)select.addEventListener('change',()=>{current=foods.find(food=>food._id===select.value)||null;details.textContent=current?describe(current):'Choose a candidate to see its stock details.';use.disabled=!current;});
        parent.append(use);
      }
      function render(){
        if(disposed || !row.el.isConnected)return;
        box.replaceChildren();
        if(c.mode==='selected'){
          box.append(make('p',(destination==='shopping'?'Planning a purchase for “':'Adding a batch to “')+c.target.name+'”','capture-match-summary'),make('p','Existing name and category stay unchanged.','input-hint'));
          if(globalThis.captureDrafts.aliasChoiceAllowed(c.data?.aliasPolicy,c.target._id)){
            const label=make('label',undefined,'capture-alias');const check=make('input');check.type='checkbox';check.checked=c.remember;
            check.addEventListener('change',()=>{c.remember=check.checked;});label.append(check,make('span','Remember this alternative name as a suggestion'));box.append(label);
          }else if(c.data?.aliasPolicy.blocked)box.append(make('p','Generic name: choose its type each time; no alias is saved.','input-hint'));
          box.append(button('Change match',()=>{c.mode='pending';c.target=null;c.remember=false;if(row.photoEditor&&!row.photoEditor.changed())row.photoEditor.load();render();}));
        }else if(c.mode==='separate'){
          box.append(make('p','Keep as new item','capture-match-summary'),button('Change match',()=>{c.mode='pending';render();}));
        }else if(!c.data && !c.failed){
          box.append(make('p','Checking existing items…','input-hint'),button('Keep as new item',()=>choose(null)));
        }else if(c.failed){
          box.append(make('p','Could not check inventory. Retry, or keep this as a new item.','input-hint'),button('Retry matching',()=>refresh(c)),button('Keep as new item',()=>choose(null)));
        }else{
          const candidates=c.data.candidateIds.map(id=>c.inventory.find(food=>food._id===id)).filter(Boolean);
          if(c.mode==='new')box.append(make('p','No existing match found · new item','input-hint'));
          else if(candidates.length){
            box.append(make('p','Is this an existing item?','capture-match-summary'),make('p','Similar names can be different products.','input-hint'));
            chooseView(box,candidates,'Possible existing items');box.append(button('Keep as new item',()=>choose(null)));
          }else box.append(make('p','Choose an existing item or keep this as new.','input-hint'),button('Keep as new item',()=>choose(null)));
          if(c.inventory.length){
            const more=make('details');more.append(make('summary',candidates.length?'Choose another inventory item':'Match existing item'));
            // Always use a selector for this full list, even when it has one row.
            const select=make('select');select.id='capture-all-'+row.key;
            const label=make('label','Inventory item');label.htmlFor=select.id;select.append(new Option('Choose an existing item',''));
            for(const food of c.inventory)select.append(new Option(food.name+' · '+(food.totals?.[0]?food.totals[0].quantity+' '+food.totals[0].unit:'no stock')+' · '+food.storageName,food._id));
            const detail=make('p','','input-hint');const use=button('Use existing item',()=>{const food=c.inventory.find(food=>food._id===select.value);if(food)choose(food);});use.disabled=true;
            select.addEventListener('change',()=>{const food=c.inventory.find(food=>food._id===select.value);detail.textContent=food?describe(food):'';use.disabled=!food;});more.append(label,select,detail,use);box.append(more);
          }
        }
        row.inputs.categoryId.disabled=c.mode==='selected'||c.frozen||isBusy();
        if(c.frozen || isBusy())for(const el of box.querySelectorAll('button,input,select'))el.disabled=true;
      }
      function changed(){
        if(c.frozen)return;if(row.photoEditor&&!row.photoEditor.changed())row.photoEditor.load();c.version++;c.mode=null;c.target=null;c.remember=false;c.data=null;c.failed=false;clearTimeout(c.timer);render();
        c.timer=setTimeout(()=>refresh(c),350);
      }
      row.inputs.name.addEventListener('input',changed);c.changed=changed;c.render=render;
      render();return c;
    }
    function apply(c,data,inventory,version){
      if(disposed || c.version!==version || !c.row.el.isConnected)return;
      c.data=data;c.inventory=inventory;c.failed=false;
      if(!['selected','separate'].includes(c.mode))c.mode=data.candidateIds.length?'pending':'new';
      c.render();
    }
    async function refresh(c){
      if(disposed || c.frozen)return;clearTimeout(c.timer);const version=++c.version;c.mode=null;c.target=null;c.remember=false;c.data=null;c.failed=false;c.render();
      try{const data=await query([c.row.inputs.name.value]);apply(c,data.matches[0],data.inventory,version);}
      catch(error){if(!disposed && c.version===version){c.failed=true;c.render();}}
    }
    function add(newRows) {
      for(const row of newRows)bind(row);
      const versions=newRows.map(row=>controllers.get(row).version);
      return query(newRows.map(row=>row.inputs.name.value)).then(data=>{newRows.forEach((row,index)=>apply(controllers.get(row),data.matches[index],data.inventory,versions[index]));}).catch(()=>{
        for(const row of newRows){const c=controllers.get(row);if(!disposed && c.version===versions[newRows.indexOf(row)]){c.failed=true;c.render();}}
      });
    }
    const ready=add(rows);
    return {
      ready, add,
      validate(){
        for(const c of controllers.values())if(c.row.el.isConnected && !c.row.submitted && !['selected','separate','new'].includes(c.mode)){
          c.row.feedback.textContent='Choose Use existing item or Keep as new item before saving.';c.row.feedback.className='form-message error';c.box.querySelector('select,button')?.focus();return false;
        }
        return true;
      },
      decision(row){const c=controllers.get(row);return {matchMode:c.mode,...(c.mode==='selected'?{matchId:c.target._id,rememberAlias:c.remember}:{})};},
      refresh(row){const c=controllers.get(row);if(c)refresh(c);},
      sync(){for(const c of controllers.values()){c.frozen=!!c.row.submitted;c.render();}},
      dispose(){disposed=true;for(const request of requests)request.abort();for(const c of controllers.values()){clearTimeout(c.timer);c.row.inputs.name.removeEventListener('input',c.changed);}}
    };
  };
})();
