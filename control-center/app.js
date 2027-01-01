"use strict";
(() => {
  const PROJECT = "https://cjjzpejwczllqwtquszm.supabase.co";
  // Identical public publishable key used by the existing MatchWine frontend.
  // Never replace with a service-role key or team-worker secret.
  const PUBLIC_KEY = "sb_publishable_g0jy3US3TGvAb0obYh36tA_sCRxNOjF";
  const API = PROJECT + "/functions/v1/matchwine-control-center";
  const PAGE_SIZE = 12;
  const $ = id => document.getElementById(id);
  const el = (tag, cls, value) => {const node=document.createElement(tag);if(cls)node.className=cls;if(value!==undefined)node.textContent=String(value);return node;};
  const categories = {abbinamenti:"Abbinamenti",curiosita:"Curiosità",vitigni:"Vitigni",territori:"Territori",cultura:"Cultura"};
  const labels = {
    preparing:"Preparazione",prepare_ai:"Preparazione editoriale",
    final_review:"Da approvare",approved:"Approvato",published:"Pubblicato",withdrawn:"Ritirato",rejected:"Rifiutato",
    not_published:"Non pubblicato",ai_review_failed:"Revisione non superata",uncertain:"Da verificare",failed:"Errore",
    awaiting_ai_review:"In attesa di revisione IA",ai_review_running:"Revisione IA",awaiting_ai_generation:"In attesa di copertina",
    generating:"Generazione in corso",stock_saving:"Salvataggio immagine",stock_choice:"Scelta copertina",stock_search_expired:"Ricerca immagine scaduta",
    stock_review:"Verifica immagine",no_stock:"Immagine non trovata",succeeded:"Completato",running:"In esecuzione",queued:"In coda",
    cancelled:"Annullato",pending:"In attesa",passed:"Superata",needs_attention:"Richiede attenzione",human_override:"Approvazione manuale",
    ready:"Pronto",auto_pass:"Revisione superata",planned:"Pianificato"
  };
  const errorLabels = {
    manual_disabled:"Gli ordini manuali sono in pausa.",invalid_brief:"Controlla i campi dell’incarico.",
    manual_limit:"Hai raggiunto il limite mensile degli ordini.",agent_disabled:"L’agente non è abilitato.",
    request_conflict:"Questo identificativo appartiene a un altro ordine. Aggiorna lo storico.",
    duplicate:"Incarico già presente. Controlla lo storico e le attività recenti.",
    image_budget_unavailable:"Copertine esaurite o disattivate. Puoi chiedere solo il testo.",
    reuse_unavailable:"L’incarico originale è cambiato. Aggiorna i dati prima di procedere.",
    UNAUTHORIZED:"La sessione non è valida. Accedi nuovamente.",FORBIDDEN:"Questo account non è autorizzato al Control Center.",
    AUTH_SERVICE_UNAVAILABLE:"Accesso temporaneamente non disponibile.",SERVICE_UNAVAILABLE:"Il servizio non è raggiungibile. Riprova.",
    ORIGIN_NOT_ALLOWED:"Apri il Control Center dal dominio ufficiale MatchWine.",not_ready:"La consegna non è pronta per questa operazione.",
    human_approval_required:"L'articolo deve essere approvato prima della pubblicazione.",article_sources_missing:"Mancano le fonti richieste: pubblicazione bloccata.",
    article_citations_missing:"Le citazioni non soddisfano i controlli: pubblicazione bloccata.",editorial_invalid:"Il formato editoriale non supera i controlli.",
    category_required:"Seleziona la categoria editoriale.",publication_exists:"Esiste già una pubblicazione per questa consegna.",
    withdrawn_requires_review:"Per ripubblicare serve una revisione separata.",approved_image_unavailable:"Copertina approvata non disponibile.",
    image_metadata_invalid:"I dati della copertina non sono validi.",image_rights_review_required:"Serve un controllo dei diritti dell’immagine.",
    ai_review_not_passed:"La revisione automatica non è stata superata.",image_not_available:"Copertina non disponibile.",
    scheduler_not_ready:"Il pianificatore non è pronto: automazione non riattivata."
  };
  let client, session=null, data=null, detail=null, coverUrl=null, view="overview", offset=0, busy=false, actionBusy=false;
  let generation=0, detailGeneration=0, confirmSpec=null, authEpoch=0, lastToken="", refreshPending=false;
  let authorized=false;
  const isOfficial = ["https://matchwine.it","https://www.matchwine.it"].includes(location.origin);
  const validCategory=v=>typeof v==="string"&&Object.hasOwn(categories,v);
  const validId=v=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v);
  const num = v=>Number.isSafeInteger(v)&&v>=0?v:null;
  const fmt = v=>num(v)===null?"—":new Intl.NumberFormat("it-IT").format(v);
  const display = v=>labels[v]||((typeof v==="string"&&v)?v.replace(/_/g," "):"Non disponibile");
  const categoryLabel = v=>validCategory(v)?categories[v]:"Senza categoria";
  const fmtDate=v=>{if(typeof v!=="string")return "—";const d=new Date(v);return Number.isNaN(d.getTime())?"—":new Intl.DateTimeFormat("it-IT",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Rome"}).format(d);};
  function friendlyAgent(v){const names={general_manager:"General Manager",social_marketing_manager:"Social Marketing Manager",magazine_manager:"Magazine Manager",radar:"Radar",growth_manager:"Growth Manager",social_manager:"Social Manager"};
    return names[v]||String(v||"Agente").replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase());}
  function badge(status, custom){
    const type=["published","succeeded","passed","ready"].includes(status)?"green":
      ["approved","final_review"].includes(status)?"wine":["failed","rejected","ai_review_failed"].includes(status)?"red":
      ["uncertain","needs_attention","awaiting_ai_generation","queued","running","awaiting_ai_review","ai_review_running"].includes(status)?"amber":"";
    return el("span","badge"+(type?" "+type:""),custom||display(status));
  }
  function statusOf(d){return d.publication_status==="published"||d.publication_status==="withdrawn"?d.publication_status:d.status;}
  function empty(node,text){node.replaceChildren(el("p","empty",text));}
  function setNotice(message,kind=""){
    const n=$("message");n.textContent=message||"";n.className="notice"+(kind?" "+kind:"");n.hidden=!message;
  }
  function authScreen(message,canLogin=true,canLogout=false){
    $("auth").hidden=false;$("shell").hidden=true;$("auth-message").textContent=message;
    $("login").disabled=!canLogin;$("auth-logout").hidden=!canLogout;
  }
  function revokeCover(){if(coverUrl){URL.revokeObjectURL(coverUrl);coverUrl=null;}}
  function closeDetail(){
    detailGeneration++;detail=null;revokeCover();$("detail-content").replaceChildren();
    if($("detail-dialog").open)$("detail-dialog").close();
  }
  function resetPrivate(){
    clearOrders();
    generation++;detailGeneration++;refreshPending=false;authorized=false;data=null;detail=null;offset=0;view="overview";busy=false;actionBusy=false;confirmSpec=null;
    revokeCover();
    for(const id of ["metrics","overview-deliveries","all-deliveries","overview-tasks","agent-tasks","agent-list","detail-content"])$(id).replaceChildren();
    $("last-update").textContent="Dati in aggiornamento…";$("automation-title").textContent="—";$("automation-description").textContent="—";
    $("automation-button").disabled=true;$("budget-used").textContent="—";$("budget-limit").textContent=" / —";$("budget-caption").textContent="—";
    $("budget-progress").value=0;$("delivery-count").textContent="Articoli in lavorazione";$("pagination-info").textContent="—";
    $("top-caption").textContent="Gestione editoriale";$("connection").textContent="Connessione in verifica";setNotice("");
    if($("confirm-dialog").open)$("confirm-dialog").close();if($("detail-dialog").open)$("detail-dialog").close();
    $("confirm-text").textContent="";$("reason").value="";$("category").value="";$("confirm-error").textContent="";
  }
  class ApiError extends Error{constructor(status,code){super(code);this.status=status;this.code=code;}}
  function errorText(e){return errorLabels[e?.code]||("Operazione non riuscita"+(typeof e?.code==="string"&&/^[a-z0-9_]{1,80}$/i.test(e.code)?" ("+e.code+")":"")+".");}
  async function api(body, image=false){
    if(!client)throw new ApiError(503,"SERVICE_UNAVAILABLE");
    const epoch=authEpoch;
    const {data:authData,error}=await client.auth.getSession();
    const token=authData?.session?.access_token;
    if(epoch!==authEpoch||error||!token)throw new ApiError(401,"UNAUTHORIZED");
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),30000);
    let response;try { response=await fetch(API,{method:"POST",headers:{"Authorization":"Bearer "+token,apikey:PUBLIC_KEY,"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store",credentials:"omit",redirect:"error",signal:controller.signal}); } finally {clearTimeout(timer);}
    if(epoch!==authEpoch)throw new ApiError(401,"UNAUTHORIZED");
    if(image&&response.ok){
      const mime=(response.headers.get("content-type")||"").split(";")[0];
      if(!["image/jpeg","image/png","image/webp"].includes(mime))throw new ApiError(502,"COVER_INVALID");
      const blob=await response.blob();if(!blob.size||blob.size>10*1024*1024)throw new ApiError(502,"COVER_INVALID");return blob;
    }
    let bodyResult;try{bodyResult=await response.json();}catch{throw new ApiError(response.status,"SERVICE_UNAVAILABLE");}
    if(!response.ok)throw new ApiError(response.status,bodyResult.error||bodyResult.status||"SERVICE_UNAVAILABLE");
    if(!bodyResult||typeof bodyResult.status!=="string")throw new ApiError(502,"UPSTREAM_RESPONSE_INVALID");return bodyResult;
  }
  function failAccess(error,initial=false){
    if(error?.status===401||error?.status===403){
      resetPrivate();authScreen(errorText(error),error.status===401,Boolean(session));return true;
    }
    if(initial){resetPrivate();authScreen(errorText(error),true,Boolean(session));return true;}
    return false;
  }
  function setView(next, move=true){
    if(!["overview","magazine","agents"].includes(next))return;
    view=next;
    if(next==="agents"&&authorized)loadOrders();
    for(const v of ["overview","magazine","agents"])$("view-"+v).hidden=v!==next;
    document.querySelectorAll("[data-view]").forEach(b=>{b.classList.toggle("active",b.dataset.view===next);if(b.dataset.view===next)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
    if(move)window.scrollTo({top:0,behavior:"auto"});
  }
  function drawDeliveries(node,items){
    node.replaceChildren();
    if(!Array.isArray(items)||!items.length){empty(node,"Nessuna consegna editoriale.");return;}
    for(const d of items){
      if(!validId(d.delivery_id))continue;
      const btn=el("button","delivery");btn.type="button";btn.addEventListener("click",()=>openDetail(d.delivery_id));
      const glyph=el("span","delivery-icon","▤");glyph.setAttribute("aria-hidden","true");const main=el("span","delivery-main");
      const title=el("span","delivery-title",d.title||"Articolo senza titolo");
      const meta=el("span","delivery-meta");meta.append(badge(statusOf(d)),el("span","",categoryLabel(d.category)),el("span","",fmtDate(d.created_at)));
      const arr=el("span","arrow","›");arr.setAttribute("aria-hidden","true");main.append(title,meta);btn.append(glyph,main,arr);node.append(btn);
    }
    if(!node.children.length)empty(node,"Nessuna consegna leggibile.");
  }
  function drawTasks(node,items){
    node.replaceChildren();if(!Array.isArray(items)||!items.length){empty(node,"Nessuna attività registrata.");return;}
    for(const t of items){
      const row=el("div","task-row");const main=el("div","task-main");main.append(el("strong","",t.title||friendlyAgent(t.agent_slug)),el("p","",friendlyAgent(t.agent_slug)+" · "+fmtDate(t.created_at)));
      if(t.error_code)main.append(el("p","",t.error_code));row.append(main,badge(t.status));node.append(row);
    }
  }
  function draw(){
    const s=data.summary;
    syncAgents();
    const state=$("connection");state.replaceChildren(el("span","state-dot"),document.createTextNode(" Connesso"));
    $("last-update").textContent="Aggiornato "+fmtDate(new Date().toISOString());
    $("top-caption").textContent=session?.user?.email||"Gestione editoriale";
    const on=s.automation_enabled===true, off=s.automation_enabled===false;
    $("automation-title").textContent=on?"Attiva":off?"In pausa":"Non disponibile";
    $("automation-description").textContent=on?"Gli agenti seguono il calendario editoriale.":off?"Il Radar non avvia nuove produzioni automatiche.":"Stato non confermato.";
    $("automation-icon").textContent=on?"▶":"Ⅱ";$("automation-icon").classList.toggle("running",on);
    $("automation-button").textContent=on?"Metti in pausa":off?"Riattiva automazione":"Non disponibile";
    $("automation-button").disabled=busy||actionBusy||(!on&&!off);
    const metrics=$("metrics");metrics.replaceChildren();
    for(const [name,value,cls] of [["Programmati da approvare",s.scheduled_ready_for_human,""],["Approvati da pubblicare",s.approved_unpublished,"approved"],["Pubblicati",s.published_articles,""],["Pipeline da verificare",s.pipeline_attention_required,"attention"]]){
      const cell=el("div","metric "+cls);cell.append(el("div","metric-label",name),el("strong","",fmt(value)));metrics.append(cell);
    }
    const used=num(s.image_attempts_this_month),limit=num(s.image_monthly_limit);
    $("budget-used").textContent=fmt(used);$("budget-limit").textContent=" / "+fmt(limit);
    $("budget-progress").max=limit&&limit>0?limit:1;$("budget-progress").value=used!==null&&limit!==null?Math.min(used,limit):0;
    $("budget-caption").textContent=used!==null&&limit!==null?fmt(Math.max(0,limit-used))+" tentativi disponibili nel mese.":"Budget non disponibile.";
    drawDeliveries($("all-deliveries"),data.deliveries);
    if(offset===0)drawDeliveries($("overview-deliveries"),data.deliveries.slice(0,4));
    $("delivery-count").textContent=fmt(data.total_deliveries)+" consegne totali";
    $("pagination-info").textContent=data.total_deliveries? (offset+1)+"–"+Math.min(offset+data.deliveries.length,data.total_deliveries)+" di "+data.total_deliveries:"0 consegne";
    $("previous").disabled=busy||offset===0;$("next").disabled=busy||offset+PAGE_SIZE>=data.total_deliveries;
    const al=$("agent-list");al.replaceChildren();
    if(!data.agents.length)empty(al,"Nessun agente registrato.");
    for(const a of data.agents){
      const cell=el("div","agent"),top=el("div","agent-top");
      top.append(el("h3","",friendlyAgent(a.slug)),badge(a.enabled===true?"ready":"pending",a.enabled===true?"Abilitato":a.enabled===false?"Disabilitato":"Non disponibile"));
      cell.append(top,el("p","",fmt(a.running_tasks)+" in esecuzione · "+fmt(a.queued_tasks)+" in coda"));al.append(cell);
    }
    drawTasks($("overview-tasks"),data.recent_tasks.slice(0,5));drawTasks($("agent-tasks"),data.recent_tasks);
  }
  function isOverview(d){return d&&d.status==="ok"&&d.summary&&Array.isArray(d.deliveries)&&Array.isArray(d.agents)&&Array.isArray(d.recent_tasks)&&num(d.total_deliveries)!==null;}
  async function loadOverview(requestOffset=offset,initial=false){
    if(busy){refreshPending=true;return;}
    const g=++generation;busy=true;$("refresh").disabled=true;$("automation-button").disabled=true;$("previous").disabled=true;$("next").disabled=true;
    try{
      const result=await api({action:"overview",limit:PAGE_SIZE,offset:requestOffset});
      if(g!==generation)return;
      if(!isOverview(result))throw new ApiError(502,"UPSTREAM_RESPONSE_INVALID");
      offset=requestOffset;data=result;authorized=true;busy=false;
      $("shell").hidden=false;$("auth").hidden=true;
      draw();setView(view,false);if(initial)setNotice("");
    }catch(e){
      if(g!==generation)return;
      if(!failAccess(e,initial)){
        setNotice(errorText(e),"error");$("connection").textContent="Aggiornamento non riuscito";
      }
    }finally{
      if(g===generation){busy=false;$("refresh").disabled=false;
        if(data&&authorized){$("automation-button").disabled=actionBusy||typeof data.summary.automation_enabled!=="boolean";$("previous").disabled=offset===0;$("next").disabled=offset+PAGE_SIZE>=data.total_deliveries;}
        if(refreshPending){refreshPending=false;setTimeout(()=>loadOverview(offset,!authorized),0);}
      }
    }
  }
  // Safe markdown: text nodes only, a small display subset, and HTTPS/HTTP
  // links created by DOM. No raw HTML, scripts or external image embeds.
  function safeLink(raw){
    try{const u=new URL(String(raw).replace(/^<|>$/g,""));if(["https:","http:"].includes(u.protocol)&&!u.username&&!u.password)return u.href;}catch{}
    return null;
  }
  function addInline(node,text){
    const re=/\[([^\]\n]{1,150})\]\((<https?:\/\/[^>\s]+>|https?:\/\/[^\s)]+)\)|\*\*([^*\n]{1,500})\*\*/g;
    let last=0;
    for(const m of text.matchAll(re)){
      node.append(document.createTextNode(text.slice(last,m.index)));
      if(m[3])node.append(el("strong","",m[3]));
      else {const url=safeLink(m[2]);if(url){const a=el("a","source-link",m[1]);a.href=url;a.target="_blank";a.rel="noopener noreferrer";node.append(a);}else node.append(document.createTextNode(m[0]));}
      last=m.index+m[0].length;
    }
    node.append(document.createTextNode(text.slice(last)));
  }
  function renderMarkdown(markdown){
    const container=el("div","article-body");if(typeof markdown!=="string"){container.append(el("p","","Testo non disponibile."));return container;}
    let paragraph=[],list=null;
    const flush=()=>{if(paragraph.length){const p=el("p");addInline(p,paragraph.join(" "));container.append(p);paragraph=[];}list=null;};
    for(const raw of markdown.split(/\r?\n/)){
      const trim=raw.trim();const h=/^#{1,6}\s+(.+)$/.exec(trim),li=/^(?:[-*+]\s+|\d+\.\s+)(.+)$/.exec(trim);
      if(!trim){flush();continue;}
      if(h){flush();const title=el("h4");addInline(title,h[1]);container.append(title);}
      else if(li){if(paragraph.length)flush();if(!list){list=el("ul");container.append(list);}const item=el("li");addInline(item,li[1]);list.append(item);}
      else{list=null;paragraph.push(trim);}
    }
    flush();return container;
  }
  function section(title){const s=el("section","detail-section");s.append(el("h3","",title));return s;}
  function textArray(x){return Array.isArray(x)?x.filter(v=>typeof v==="string").slice(0,25):[];}
  function actionButton(label,cls,fn){const b=el("button",cls,label);b.type="button";b.addEventListener("click",fn);return b;}
  function detailActions(d){
    const box=el("div","detail-actions");
    if(d.publication_status==="published"&&typeof d.published_slug==="string"){
      box.append(el("p","","Articolo pubblico · "+fmtDate(d.published_at)),actionButton("Ritira dal Magazine","secondary danger",()=>confirmOp("unpublish",d)));
    }else if(d.publication_status==="withdrawn"){box.append(el("p","","Articolo ritirato. Il ripristino richiede un flusso di revisione separato."));}
    else if(d.publication_status==="not_published"){
      const approved=d.approval_status==="approved"&&d.delivery_status==="approved";
      const pending=d.approval_status==="pending";
      if(approved&&d.cover_available===true&&d.editorial?.article_markdown){
        box.append(el("p","","Approvato ma non pubblico. La pubblicazione è un'operazione distinta."),actionButton("Pubblica articolo","primary",()=>confirmOp("publish",d)));
      }
      if(pending&&d.delivery_status==="final_review"&&d.cover_available===true)
        box.append(actionButton("Approva","primary",()=>confirmOp("approve",d)));
      if(pending&&d.delivery_status==="ai_review_failed"&&d.review_disposition==="needs_attention"&&d.cover_available===true)
        box.append(actionButton("Approva con motivazione","secondary",()=>confirmOp("approve_override",d)));
      if((pending||approved)&&d.cover_available===true&&d.editorial)
        box.append(actionButton("Rifiuta","secondary danger",()=>confirmOp("reject",d)));
      if(!box.children.length)box.append(el("p","","Nessuna azione disponibile in questo stato."));
    }
    return box;
  }
  function renderDetail(d){
    const target=$("detail-content");target.replaceChildren();const e=d.editorial||{};
    const header=el("div","detail-header"),tags=el("div","detail-tags");
    tags.append(badge(d.publication_status==="published"||d.publication_status==="withdrawn"?d.publication_status:d.delivery_status),badge("category",categoryLabel(d.category)));
    header.append(tags,el("h3","",e.title||"Consegna editoriale"),el("p","",e.excerpt||""));target.append(header);
    if(d.cover_available===true){
      const frame=el("div","cover-frame","Caricamento copertina…");frame.id="cover-frame";target.append(frame);
      if(d.cover_credit)target.append(el("p","cover-credit",d.cover_credit));
    }else{target.append(el("p","muted","Copertina non disponibile."));}
    if(d.review){
      const r=d.review,s=section("Revisione visiva"),grid=el("div","review-grid");
      for(const [k,l] of [["quality","Qualità"],["relevance","Pertinenza"],["composition","Composizione"],["food_accuracy","Accuratezza"]]){
        const v=num(r[k]),score=el("div","score",l);score.append(el("strong","",v!==null&&v<=100?v+"/100":"—"));grid.append(score);
      }
      s.append(grid);if(typeof r.reason==="string")s.append(el("p","",r.reason));
      if(d.human_override_reason)s.append(el("p","review-note","Motivazione approvazione manuale: "+d.human_override_reason));
      target.append(s);
    }
    if(d.error_code)target.append(el("p","review-note","Controllo richiesto: "+d.error_code));
    const warnings=[...textArray(d.verification_needed),...textArray(e.editorial_warnings)];
    if(warnings.length){const w=section("Verifiche richieste");for(const text of warnings)w.append(el("p","review-note",text));target.append(w);}
    const article=section("Articolo");article.append(renderMarkdown(e.article_markdown));target.append(article);
    const seo=section("Dati editoriali");
    for(const [key,value] of [["Titolo SEO",e.seo_title],["Meta description",e.meta_description],["Parola chiave",e.keyword],["Slug",e.slug],["Testo alternativo",e.alt_text]]){
      if(value){const p=el("p");p.append(el("strong","",key+": "),document.createTextNode(String(value)));seo.append(p);}
    }
    target.append(seo);
    const src=section("Fonti");const ul=el("ul","sources");
    for(const s of Array.isArray(d.sources)?d.sources:[]){const url=safeLink(s.url);if(!url)continue;const item=el("li");const a=el("a","source-link",(s.ref?s.ref+" · ":"")+(s.title||url));a.href=url;a.target="_blank";a.rel="noopener noreferrer";item.append(a);ul.append(item);}
    if(ul.children.length)src.append(ul);else src.append(el("p","","Nessuna fonte disponibile."));target.append(src,detailActions(d));
  }
  async function openDetail(id){
    if(!authorized||!validId(id)||actionBusy)return;
    $("detail-title").textContent="Articolo";
    const g=++detailGeneration;detail=null;revokeCover();$("detail-content").replaceChildren(el("p","muted","Caricamento della consegna…"));
    if(!$("detail-dialog").open)$("detail-dialog").showModal();$("detail-dialog").scrollTop=0;
    try{
      const d=await api({action:"delivery",delivery_id:id});
      if(g!==detailGeneration||!authorized)return;
      if(d.status!=="ok"||d.delivery_id!==id)throw new ApiError(502,"UPSTREAM_RESPONSE_INVALID");
      if(!validCategory(d.category)&&validCategory(orderCategories.get(id)))d.category=orderCategories.get(id);
      detail=d;renderDetail(d);
      if(d.cover_available===true){
        try{
          const blob=await api({action:"cover",delivery_id:id},true);
          if(g!==detailGeneration||!authorized)return;
          revokeCover();coverUrl=URL.createObjectURL(blob);
          const img=el("img");img.alt=d.editorial?.alt_text||"Copertina dell’articolo";img.src=coverUrl;$("cover-frame")?.replaceChildren(img);
        }catch(e){if(g===detailGeneration&&!failAccess(e))$("cover-frame")?.replaceChildren(el("p","","Copertina non caricata."));}
      }
    }catch(e){if(g===detailGeneration&&!failAccess(e))$("detail-content").replaceChildren(el("p","error-text",errorText(e)));}
  }
  function confirmOp(action, d){
    if(!authorized||actionBusy||busy)return;
    const title=d?.editorial?.title||"l’articolo";
    const specs={
      approve:["Approva articolo","Approvi “"+title+"”. Rimarrà privato fino a un’ulteriore conferma di pubblicazione.","Approva"],
      approve_override:["Approva con eccezione","La revisione visiva non è stata superata. Verifica personalmente l’immagine e indica il motivo. L’articolo rimarrà privato.","Approva con eccezione"],
      reject:["Rifiuta consegna","Rifiuti “"+title+"”. Non verrà pubblicato né rigenerato automaticamente.","Rifiuta"],
      publish:["Pubblica sul Magazine","“"+title+"” diventerà pubblico sul catalogo MatchWine, insieme alla copertina e alle fonti. La funzione non può ripubblicare una versione ritirata.","Pubblica ora"],
      unpublish:["Ritira articolo","“"+title+"” non sarà più restituito dal catalogo pubblico. Gli utenti che lo hanno già salvato potrebbero conservarne una copia.","Ritira ora"],
      enable:["Riattiva automazione","Il Radar potrà avviare le produzioni previste dal calendario e consumare il budget di ricerca e immagini. La pubblicazione rimane manuale.","Riattiva"],
      pause:["Metti in pausa","Non verranno avviate nuove produzioni automatiche. Le operazioni già in corso potrebbero completarsi.","Metti in pausa"]
    };
    if(!Object.hasOwn(specs,action))return;
    const spec=specs[action];confirmSpec={action,d};
    $("confirm-title").textContent=spec[0];$("confirm-text").textContent=spec[1];$("confirm-action").textContent=spec[2];
    $("reason-wrap").hidden=!["approve_override","reject"].includes(action);$("reason").value="";
    $("category-wrap").hidden=action!=="publish";$("category").value=validCategory(d?.category)?d.category:"";
    $("confirm-error").hidden=true;$("confirm-action").disabled=false;$("confirm-cancel").disabled=false;$("confirm-close").disabled=false;
    $("confirm-dialog").showModal();
  }
  async function perform(){
    if(!authorized||actionBusy||!confirmSpec)return;
    const {action,d}=confirmSpec;let body,doneText;
    if(action==="manual_create"||action==="manual_continue"){await sendOrder(d);return;}
    if(action==="enable"||action==="pause"){body={action:"set_automation",enabled:action==="enable",confirm:true};doneText=action==="enable"?"Automazione riattivata.":"Automazione in pausa.";}
    else if(action==="unpublish"){body={action,slug:d.published_slug,confirm:true};doneText="Articolo ritirato dal catalogo.";}
    else{
      body={action,delivery_id:d.delivery_id,confirm:true};
      if(action==="publish"){
        const c=$("category").value;if(!validCategory(c)){$("confirm-error").textContent="Seleziona la categoria."; $("confirm-error").hidden=false;return;}
        body.category=c;doneText="Articolo pubblicato nel catalogo.";
      }else if(action==="approve"){doneText="Articolo approvato, non pubblicato.";}
      else{
        const reason=$("reason").value.trim();
        if(Array.from(reason).length<10||Array.from(reason).length>500){$("confirm-error").textContent="Inserisci una motivazione da 10 a 500 caratteri."; $("confirm-error").hidden=false;return;}
        body.reason=reason;doneText=action==="reject"?"Consegna rifiutata.":"Approvazione manuale registrata, non pubblicata.";
      }
    }
    const expected={approve:["approved"],approve_override:["approved"],reject:["rejected","already_rejected"],publish:["published","already_published"],unpublish:["unpublished","already_unpublished"],enable:["updated","unchanged"],pause:["updated","unchanged"]};
    actionBusy=true;$("confirm-action").disabled=true;$("confirm-cancel").disabled=true;$("confirm-close").disabled=true;$("automation-button").disabled=true;$("confirm-error").hidden=true;
    const epoch=authEpoch;let uncertain=false;
    try{
      const result=await api(body);
      if(epoch!==authEpoch||!authorized)return;
      if(!expected[action].includes(result.status))throw new ApiError(409,result.status);
      $("confirm-dialog").close();confirmSpec=null;actionBusy=false;setNotice(doneText);
      const oldId=d?.delivery_id;
      await loadOverview(offset,false);
      if(authorized&&oldId&&$("detail-dialog").open)await openDetail(oldId);
    }catch(e){
      if(epoch!==authEpoch)return;
      if(!failAccess(e)){
        $("confirm-error").textContent=errorText(e);$("confirm-error").hidden=false;
        if(!e.status||e.status>=500){uncertain=true;$("confirm-error").textContent+=" Chiudi la finestra e aggiorna i dati prima di riprovare: l’esito potrebbe essere incerto.";}
      }
    }finally{
      if(epoch===authEpoch){actionBusy=false;$("confirm-action").disabled=uncertain;$("confirm-cancel").disabled=false;$("confirm-close").disabled=false;if(authorized&&data)$("automation-button").disabled=typeof data.summary.automation_enabled!=="boolean";}
    }
  }
  async function signOut(){
    if(!client||actionBusy)return;
    authEpoch++;resetPrivate();session=null;lastToken="";authScreen("Disconnessione…",false,false);
    try{const {error}=await client.auth.signOut({scope:"local"});if(error)throw error;authScreen("Accedi con il tuo account amministratore MatchWine.",true,false);}
    catch{authScreen("Impossibile confermare la disconnessione. Riprova.",false,true);}
  }
  async function signIn(){
    if(!client||!isOfficial)return;$("login").disabled=true;$("auth-message").textContent="Apertura accesso Google…";
    try{
      const {error}=await client.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+"/control-center/"}});
      if(error)throw error;
    }catch{authScreen("Accesso Google non riuscito. Riprova.",true,Boolean(session));}
  }
  function adoptSession(next){
    const token=next?.access_token||"";
    if(token===lastToken&&((token&&session)||(!token&&!session)))return;
    const changedUser=session?.user?.id!==next?.user?.id;
    lastToken=token;session=next||null;
    if(!token){authEpoch++;resetPrivate();authScreen("Accedi con il tuo account amministratore MatchWine.",true,false);return;}
    if(changedUser||!authorized){
      authEpoch++;resetPrivate();authScreen("Controllo autorizzazione amministratore…",false,true);
      loadOverview(0,true);
    }
    // Same user token refresh: each API call still verifies the new token server-side.
  }
  // STEP 47. Nessun dato del brief in localStorage. La coda procede anche a scheda chiusa.
  const orderCategories=new Map();
  let orderData=null,orderPage=0,orderGeneration=0,orderAttempt=null,orderLoading=false;
  const magazine="magazine_manager";
  const agentAvailable=slug=>data?.agents?.some(a=>a.slug===slug&&a.enabled===true)===true;
  function clearOrders(){
    orderGeneration++;orderLoading=false;orderPage=0;orderData=null;orderAttempt=null;orderCategories.clear();
    $("order-form").reset();$("order-inputs").disabled=true;$("order-list").replaceChildren();
    $("order-legacy").hidden=true;$("order-pages").hidden=true;$("order-page").textContent="";
    $("order-search").open=false;$("order-recovery").open=false;
    $("order-info").textContent="Verifica degli agenti…";$("order-budget").textContent="—";
    $("order-refresh").disabled=false;$("order-resume").disabled=true;
  }
  function syncAgents(){
    const a=$("order-agent");
    for(const option of a.options)option.disabled=!agentAvailable(option.value);
    if(!agentAvailable(a.value))a.value=Array.from(a.options).find(v=>!v.disabled)?.value||"";
    orderScope();
  }
  function orderScope(){
    const a=$("order-agent").value,m=a===magazine,cover=m&&$("order-cover").checked;
    const enabled=orderData?.enabled===true,limit=enabled&&orderData.used>=orderData.monthly_limit;
    const info=$("order-info");
    info.className="muted";
    info.textContent=!orderData?"Verifica del modulo…":!enabled?"Ordini manuali in pausa.":limit?
      "Limite mensile raggiunto.":!a?"Nessun agente abilitato.":"Solo bozze private. La pubblicazione richiede la tua conferma.";
    $("order-inputs").disabled=!enabled||limit||!agentAvailable(a)||actionBusy;
    $("order-reuse").disabled=!enabled||limit||!agentAvailable(magazine)||actionBusy;
    $("order-resume").disabled=!enabled||actionBusy;
    $("order-editorial").hidden=!m;$("order-category").disabled=!m;
    $("order-label").textContent=m?"Argomento dell’articolo":"Incarico";
    $("order-title").placeholder=m?"Quale vino scegliere con il risotto ai porcini?":a==="general_manager"?
      "Prepara il piano operativo dei prossimi 7 giorni":"Scrivi tre post per il lancio del Magazine";
    $("order-notes").placeholder=m?"Taglio editoriale, vini da approfondire o pubblico.":"Obiettivo, destinatari e formato della proposta.";
    $("order-search-label").textContent=m?"Ricerca delle fonti inclusa":"Aggiungi una ricerca web";
    $("order-query").placeholder=m?"Se vuota, si usa l’argomento":"Lascia vuoto per lavorare senza web";
    $("order-search-note").textContent=(m?"Fonti editoriali selezionate. ":a==="general_manager"?
      "Ricerca sul web pubblico. ":"Fonti delle piattaforme social e di marketing. ")+"Evita dati privati e credenziali.";
    $("order-scope").textContent=m&&orderData?.excellence_v3&&orderData?.editorial_workflow==="6.0.0"?
      "Redazione 6.0 · Ricerca, scrittura e revisione. Una riscrittura se necessaria. "+(cover?"Copertina solo dopo i controlli.":"Solo testo e metadati."):m&&orderData?.excellence_v3?
      "Excellence V3 · Due ricerche, revisione del testo e fino a due riscritture. "+(cover?"Copertina solo dopo i controlli.":"Solo testo e metadati."):m?(cover?"Articolo, SEO, una copertina e revisione visiva.":"Solo testo e metadati. Per la consegna nel Magazine serve la copertina."):
      ($("order-query").value.trim()?"Bozza con ricerca web.":"Bozza senza ricerca web.");
  }
  function showReview48(item,t){
    const r=t.editorial_v3;
    if(!r||typeof r!=="object")return;
    const stage={research:"Ricerca delle fonti",verify:"Seconda ricerca documentale",
      write:r.attempt>1?"Riscrittura":"Prima stesura",review:"Revisione del testo",
      passed:"Testo revisionato",blocked:"Testo fermato"}[r.phase];
    if(!stage)return;
    const line=el("p","muted",[t.state==="uncertain"?"Verifica lo stato del lavoro":stage,
      r.attempt>0?"Stesura "+fmt(r.attempt)+" di "+fmt(r.max_writes===2?2:3):null,r.words?fmt(r.words)+" parole":null].filter(Boolean).join(" · "));
    item.append(line);
    if(r.scores&&typeof r.scores==="object"){
      const panel=el("details",""),title=el("summary","","Valutazione del testo · IA");
      panel.append(title);
      const scores=[["enology","Enologia",95],["journalism","Scrittura",90],["originality","Originalità",90],
        ["usefulness","Utilità",90],["seo","SEO",90],["brand","Stile MatchWine",95]];
      for(const [k,l,min] of scores){
        const n=num(r.scores[k]);if(n!==null)panel.append(el("p",n<min?"error-text":"muted",l+" "+n+"/100 · minimo "+min));
      }
      panel.append(el("p","muted","Giudizi del revisore sul testo e sulle sintesi delle fonti. La pubblicazione richiede la tua conferma."));
      item.append(panel);
    }
    if(r.phase==="blocked"){
      const reason={MW48_REVISIONS_EXHAUSTED:"Il testo non ha superato i controlli in tre stesure.",
        MW48_NO_LOCAL_EVIDENCE:"Mancano riscontri collegabili alle fonti.",
        MW48_AUTHORIZATION_STOPPED:"Autorizzazione sospesa durante il lavoro.",
        MW51_REVISIONS_EXHAUSTED:"Il testo non ha superato la revisione dopo due stesure.",
        MW51_FORMAT_REVISIONS_EXHAUSTED:"Il formato non è risultato valido dopo due stesure.",
        MW51_NO_EVIDENCE:"Mancano riscontri documentali utilizzabili.",
        MW51_EVIDENCE_MISSING:"Mancano fonti per un punto essenziale del tema.",
        MW51_AUTHORIZATION_STOPPED:"Autorizzazione sospesa durante il lavoro.",
        MW51_REVIEW_CONTRACT_INVALID:"La revisione ha restituito un esito incoerente.",
        OPENAI_MAX_COMPLETION_TOKENS_REACHED:"La risposta del modello ha raggiunto il limite di output."}[t.error_code]||"Verifica l’errore prima di assegnare un altro incarico.";
      item.append(el("p","error-text",reason+" Nessuna copertina avviata."));
      for(const msg of textArray(r.issues))item.append(el("p","review-note",msg));
    }
  }
  function showOrders(){
    const rows=$("order-list"),d=orderData;rows.replaceChildren();
    $("order-budget").textContent=fmt(d.used)+" / "+fmt(d.monthly_limit)+" nel mese";
    $("order-legacy").hidden=!d.can_reuse;
    for(const t of d.items){
      if(!validId(t.id))continue;
      const item=el("article","order-item"),top=el("div","order-line"),links=el("div","order-links");
      top.append(el("p","muted",friendlyAgent(t.agent_slug)),badge(t.state));
      item.append(top,el("h3","",t.title),el("p","muted",[fmtDate(t.created_at),
        t.priority===5?"Alta":t.priority===1?"Bassa":"Normale",validCategory(t.category)?categoryLabel(t.category):""].filter(Boolean).join(" · ")));
      showReview48(item,t);
      if(t.error_code)item.append(el("p","error-text",t.error_code));
      if(t.state==="uncertain"||t.state==="needs_attention")item.append(el("p","muted","Controlla lo stato prima di dare un altro incarico."));
      if(validId(t.delivery_id)){
        if(validCategory(t.category))orderCategories.set(t.delivery_id,t.category);
        links.append(actionButton("Apri articolo","secondary small",()=>openDetail(t.delivery_id)));
      }
      if(t.has_result)links.append(actionButton("Leggi risultato","text-button",()=>orderResult(t.id)));
      item.append(links);rows.append(item);
    }
    if(!rows.children.length)empty(rows,"Qui vedrai i lavori assegnati dalla dashboard.");
    $("order-pages").hidden=d.total<=10;
    $("order-page").textContent=(orderPage+1)+"–"+Math.min(orderPage+10,d.total)+" di "+d.total;
    $("order-prev").disabled=orderPage===0;$("order-next").disabled=orderPage+10>=d.total;
    orderScope();
  }
  async function loadOrders(page=orderPage){
    if(!authorized||orderLoading||actionBusy)return;
    const g=++orderGeneration;
    orderLoading=true;$("order-refresh").disabled=true;
    try{
      const r=await api({action:"manual_list",offset:page});
      if(g!==orderGeneration||!authorized)return;
      if(r.status!=="ok"||!Array.isArray(r.items)||[r.used,r.monthly_limit,r.total].some(k=>num(k)===null))
        throw new ApiError(502,"UPSTREAM_RESPONSE_INVALID");
      orderPage=page;orderData=r;showOrders();
    }catch(e){
      if(g===orderGeneration&&!failAccess(e)){
        orderData=null;orderScope();$("order-info").className="muted error";
        $("order-info").textContent="Aggiornamento ordini non riuscito. "+errorText(e);
      }
    }finally{if(g===orderGeneration){orderLoading=false;$("order-refresh").disabled=false;}}
  }
  async function orderResult(id){
    if(!authorized||actionBusy||!validId(id))return;
    closeDetail();const g=++detailGeneration;
    $("detail-title").textContent="Risultato dell’incarico";
    const target=$("detail-content");empty(target,"Caricamento…");$("detail-dialog").showModal();$("detail-dialog").scrollTop=0;
    try{
      const r=await api({action:"manual_result",request_id:id});
      if(g!==detailGeneration||!authorized)return;
      if(r.id!==id||r.status!=="ok"||typeof r.output!=="string")throw new ApiError(502,"UPSTREAM_RESPONSE_INVALID");
      target.replaceChildren(el("p","eyebrow",friendlyAgent(r.agent_slug)),el("h2","",r.title),renderMarkdown(r.output));
      for(const [name,list] of [["Da verificare",r.verification_needed],["Azioni suggerite",r.next_actions]]){
        const items=textArray(list);if(items.length){const block=section(name);for(const v of items)block.append(el("p","",v));target.append(block);}
      }
    }catch(e){if(g===detailGeneration&&!failAccess(e))empty(target,errorText(e));}
  }
  function confirmOrder(reuse=false,resume=false){
    if(!authorized||!orderData?.enabled||actionBusy||$("confirm-dialog").open)return;
    let d={action:"manual_continue",confirm:true};
    let text="Controlla la coda di tutti gli agenti e avvia le fasi già autorizzate mai inviate. Possono comportare costi API.";
    if(!resume){
      const agent=reuse?magazine:$("order-agent").value,m=agent===magazine;
      if(!agentAvailable(agent))return;
      const fields={agent,title:reuse?"Cotechino e lenticchie: quale vino scegliere?":$("order-title").value.trim(),
        notes:reuse?"":$("order-notes").value.trim(),priority:reuse?3:Number($("order-priority").value),
        category:reuse?"abbinamenti":m?$("order-category").value:null,
        query:reuse?null:($("order-query").value.trim()||null),cover:reuse||(m&&$("order-cover").checked),reuse};
      if(Array.from(fields.title).length<3||(fields.query&&Array.from(fields.query).length<3)){
        setNotice("Scrivi almeno tre caratteri per argomento e domanda di ricerca, se presente.","error");return;
      }
      const signature=JSON.stringify(fields);
      if(orderAttempt?.signature!==signature)orderAttempt={signature,id:crypto.randomUUID()};
      d={action:"manual_create",request_id:orderAttempt.id,...fields,confirm:true};
      const v3=m&&orderData?.excellence_v3===true;
      const v6=v3&&orderData?.editorial_workflow==="6.0.0";
      const search=v6?"Ricerca web (fino a due passaggi, 3 chiamate strumento ciascuno), scrittura e revisione. Al massimo due stesure e due revisioni":v3?"Due ricerche web, fino a 3 chiamate strumento ciascuna. Fino a 3 stesure e 3 revisioni, incluse le correzioni automatiche":m?"Ricerca documentale fino a 3 chiamate":fields.query?"Ricerca web fino a 2 chiamate":"Senza ricerca web";
      text=friendlyAgent(agent)+" · "+(m?categoryLabel(fields.category):"Bozza privata")+"\n“"+fields.title+"”\n\n"+search+
        (v3?(fields.cover?". Una copertina e la sua revisione visiva solo dopo il superamento dei controlli.":". Solo testo e metadati."):(fields.cover?". Scrittura, preparazione editoriale, una copertina e revisione visiva.":". Una bozza di testo."))+
        (reuse?" Si riutilizza il task in coda con il suo brief originale.":"")+
        "\n\nAutorizzi i costi API di questo incarico. Nessuna pubblicazione automatica.";
    }
    confirmSpec={action:d.action,d};
    $("confirm-title").textContent=resume?"Prosegui la coda":reuse?"Riprendi l’incarico":"Conferma incarico";
    $("confirm-text").textContent=text;$("confirm-action").textContent=resume?"Prosegui":"Autorizza e avvia";
    $("reason-wrap").hidden=true;$("category-wrap").hidden=true;$("confirm-error").hidden=true;
    for(const id of ["confirm-action","confirm-cancel","confirm-close"])$(id).disabled=false;
    $("confirm-dialog").showModal();
  }
  async function sendOrder(d){
    const epoch=authEpoch,creating=d.action==="manual_create";
    actionBusy=true;orderGeneration++;orderLoading=false;$("order-refresh").disabled=false;
    for(const id of ["confirm-action","confirm-cancel","confirm-close"])$(id).disabled=true;
    $("confirm-error").hidden=true;
    try{
      const r=await api(d);
      if(epoch!==authEpoch||!authorized)return;
      if(creating?(!["queued","existing"].includes(r.status)||r.id!==d.request_id):r.status!=="ok")
        throw new ApiError(502,"UPSTREAM_RESPONSE_INVALID");
      if(creating&&!d.reuse){
        $("order-title").value="";$("order-query").value="";$("order-notes").value="";$("order-search").open=false;
      }
      orderAttempt=null;confirmSpec=null;$("confirm-dialog").close();actionBusy=false;
      setNotice(creating?(r.status==="existing"?"Ordine già registrato.":"Incarico registrato. Puoi chiudere la dashboard."):
        "Fasi inviate dalla coda · "+fmt(r.sent));
      orderPage=0;await loadOrders(0);await loadOverview(offset,false);
    }catch(e){
      if(epoch!==authEpoch||failAccess(e))return;
      $("confirm-error").textContent=(!e.status||e.status>=500)?
        "Esito incerto. Chiudi e aggiorna gli incarichi prima di riprovare.":errorText(e);
      $("confirm-error").hidden=false;
    }finally{if(epoch===authEpoch){actionBusy=false;$("confirm-cancel").disabled=false;$("confirm-close").disabled=false;}}
  }
  function setupOrders(){
    $("order-form").addEventListener("submit",e=>{e.preventDefault();confirmOrder();});
    $("order-agent").addEventListener("change",()=>{$("order-query").value="";orderScope();});
    $("order-cover").addEventListener("change",orderScope);$("order-query").addEventListener("input",orderScope);
    $("order-reuse").addEventListener("click",()=>confirmOrder(true));
    $("order-resume").addEventListener("click",()=>confirmOrder(false,true));
    $("order-refresh").addEventListener("click",()=>loadOrders());
    $("order-prev").addEventListener("click",()=>loadOrders(Math.max(0,orderPage-10)));
    $("order-next").addEventListener("click",()=>loadOrders(orderPage+10));
    $("new-article").addEventListener("click",()=>{
      if(!agentAvailable(magazine)){setNotice("Magazine Manager non abilitato.","error");return;}
      if($("order-agent").value!==magazine&&($("order-title").value||$("order-notes").value||$("order-query").value)){
        setView("agents");setNotice("Hai una bozza per un altro agente. Verifica i campi prima di cambiare agente.");return;
      }
      $("order-agent").value=magazine;orderScope();setView("agents");
    });
    setInterval(()=>{
      if(view==="agents"&&authorized&&document.visibilityState==="visible"&&!actionBusy&&!busy&&
        !$("confirm-dialog").open&&!$("detail-dialog").open&&
        orderData?.items.some(t=>["queued","running","prepare_ai","preparing","awaiting_ai_generation","generating","awaiting_ai_review","ai_review_running"].includes(t.state)))
        loadOrders();
    },20000);
  }

  function setup(){
    setupOrders();
    $("login").addEventListener("click",signIn);$("logout").addEventListener("click",signOut);$("auth-logout").addEventListener("click",signOut);
    $("refresh").addEventListener("click",()=>loadOverview(offset,false));
    document.querySelectorAll("[data-view],[data-go]").forEach(b=>b.addEventListener("click",()=>{
      const v=b.dataset.view||b.dataset.go;setView(v);
      if(v==="overview"&&offset!==0)loadOverview(0,false);
    }));
    $("previous").addEventListener("click",()=>loadOverview(Math.max(0,offset-PAGE_SIZE),false));
    $("next").addEventListener("click",()=>loadOverview(offset+PAGE_SIZE,false));
    $("automation-button").addEventListener("click",()=>confirmOp(data?.summary?.automation_enabled===true?"pause":"enable"));
    $("detail-close").addEventListener("click",closeDetail);
    $("detail-dialog").addEventListener("cancel",e=>{e.preventDefault();if(!actionBusy)closeDetail();});
    const cancel=()=>{if(actionBusy)return;confirmSpec=null;$("confirm-dialog").close();};
    $("confirm-close").addEventListener("click",cancel);$("confirm-cancel").addEventListener("click",cancel);
    $("confirm-dialog").addEventListener("cancel",e=>{e.preventDefault();cancel();});
    $("confirm-action").addEventListener("click",perform);
    // Browser back-forward cache must not restore a private preview.
    window.addEventListener("pagehide",()=>{authEpoch++;resetPrivate();authScreen("Verifica della sessione…",false,false);});
    window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
    document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&authorized&&!busy&&!actionBusy)loadOverview(offset,false);});
  }
  async function init(){
    setup();
    if(!isOfficial){authScreen("Apri questa pagina su matchwine.it dopo averla distribuita. Nessun accesso locale o di anteprima.",false);return;}
    if(!window.supabase?.createClient){authScreen("Impossibile caricare il servizio di autenticazione. Aggiorna la pagina.",false);return;}
    client=window.supabase.createClient(PROJECT,PUBLIC_KEY,{auth:{storageKey:"matchwine-control-center-auth-v1",flowType:"pkce",persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
    // Run asynchronously outside the auth event callback to avoid auth lock re-entry.
    client.auth.onAuthStateChange((_event,next)=>setTimeout(()=>adoptSession(next),0));
    try{const {data:initial,error}=await client.auth.getSession();if(error)throw error;
      if(initial?.session)adoptSession(initial.session);else if(!session)authScreen("Accedi con il tuo account amministratore MatchWine.",true,false);
    }catch{authScreen("Sessione non disponibile. Accedi nuovamente.",true,false);}
    if("serviceWorker" in navigator)navigator.serviceWorker.register("./sw.js",{scope:"./"}).catch(()=>{});
  }
  init().catch(()=>authScreen("Impossibile inizializzare il Control Center. Aggiorna la pagina.",false));
})();
