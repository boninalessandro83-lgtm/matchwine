// MatchWine Magazine web renderer v1.0.0 — runs only at /magazine and /magazine/*.
// No database credentials, admin access, cookies, AI calls, dependencies or writes.
// The existing public Supabase API is the sole source of published articles.
export const config = {path:["/magazine","/magazine/*"]};
const API="https://cjjzpejwczllqwtquszm.supabase.co/functions/v1/matchwine-magazine-public";
const SITE="https://matchwine.it";
const BASE="/magazine/";
const VERSION="1.0.0";
const PAGE=12, SM_PAGE=24, MAX_OFFSET=10000, MAX_JSON=256*1024, MAX_IMAGE=10*1024*1024;
const CATS={
  abbinamenti:{name:"Abbinamenti",description:"Il dialogo tra ciò che mettiamo nel piatto e ciò che versiamo nel calice."},
  curiosita:{name:"Curiosità",description:"Storie, aneddoti e scoperte dal mondo dell’enogastronomia."},
  vitigni:{name:"Vitigni",description:"Conoscere le uve, le loro caratteristiche e ciò che raccontano nel vino."},
  territori:{name:"Territori",description:"Paesaggi, tradizioni e luoghi che danno identità ai sapori."},
  cultura:{name:"Cultura",description:"La storia, le persone e le tradizioni dietro il cibo e il vino."}
};
const MAIN_DESC="Il magazine enogastronomico di MatchWine: abbinamenti, curiosità, vitigni, territori e cultura del cibo e del vino.";
const RX_SLUG=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const isObj=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const text=(x,max,min=1)=>typeof x==="string"&&Array.from(x).length<=max&&x.trim().length>=min;
const slug=x=>text(x,160)&&RX_SLUG.test(x);
const cat=x=>typeof x==="string"&&Object.hasOwn(CATS,x);
const count=x=>Number.isSafeInteger(x)&&x>=0;
const date=x=>text(x,40)&&Number.isFinite(Date.parse(x));
const link=x=>{
  if(!text(x,1500)||/[\s<>]/.test(x))return null;
  try {const u=new URL(x);return (u.protocol==="https:"||u.protocol==="http:")&&!u.username&&!u.password&&u.hostname.includes(".")?u.href:null;}catch{return null;}
};
const articlePath=id=>BASE+id+"/";
const imagePath=id=>BASE+"copertina/"+id;
const catPath=(category,page=1)=>{
  const q=new URLSearchParams();if(category)q.set("categoria",category);if(page>1)q.set("pagina",String(page));
  return BASE+(q.size?"?"+q.toString():"");
};
const formatDate=x=>new Intl.DateTimeFormat("it-IT",{dateStyle:"long",timeZone:"Europe/Rome"}).format(new Date(x));
const shortDate=x=>new Date(x).toISOString().slice(0,10);
class Fault extends Error{constructor(status){super("MAGAZINE_"+status);this.status=status;}}
function baseHeaders(type,nonce=null){
  const csp="default-src 'none'; script-src "+(nonce?"'nonce-"+nonce+"'":"'none'")+"; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
  return new Headers({
    "Content-Type":type,"Cache-Control":"no-store","Netlify-CDN-Cache-Control":"no-store",
    "X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"strict-origin-when-cross-origin",
    "Content-Security-Policy":csp,"Permissions-Policy":"camera=(), microphone=(), geolocation=()",
    "X-MatchWine-Magazine-Version":VERSION
  });
}
function apiUrl(args){const u=new URL(API);for(const [k,v] of Object.entries(args))if(v!==null&&v!==undefined)u.searchParams.set(k,String(v));return u;}
async function discard(r){try{await r.body?.cancel();}catch{}}
async function upstream(args){
  let r;try {r=await fetch(apiUrl(args),{method:"GET",redirect:"error",cache:"no-store",headers:{Accept:"application/json"},signal:AbortSignal.timeout(12000)});}catch{throw new Fault(503);}
  if(r.status===404){await discard(r);throw new Fault(404);}
  if(!r.ok||!(r.headers.get("content-type")||"").toLowerCase().startsWith("application/json")){await discard(r);throw new Fault(503);}
  const announced=r.headers.get("content-length");
  if(announced!==null&&(!/^\d+$/.test(announced)||Number(announced)>MAX_JSON)){await discard(r);throw new Fault(503);}
  if(!r.body)throw new Fault(503);
  const reader=r.body.getReader(),pieces=[];let size=0;
  try{
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
      if(size>MAX_JSON){await reader.cancel();throw new Fault(503);}pieces.push(value);}
  }catch{throw new Fault(503);}finally{reader.releaseLock();}
  const b=new Uint8Array(size);let offset=0;for(const p of pieces){b.set(p,offset);offset+=p.length;}
  let data;try{data=JSON.parse(new TextDecoder().decode(b));}catch{throw new Fault(503);}
  if(!isObj(data)||data.status!=="ok")throw new Fault(503);return data;
}
function listItem(raw){
  if(!isObj(raw)||!slug(raw.slug)||!cat(raw.category)||!text(raw.title,180)||!text(raw.excerpt,500)||
    !text(raw.cover_alt,250)||!["openai","pixabay"].includes(raw.cover_source)||!date(raw.published_at))throw new Fault(503);
  return {slug:raw.slug,category:raw.category,title:raw.title,excerpt:raw.excerpt,cover_alt:raw.cover_alt,
      cover_source:raw.cover_source,published_at:raw.published_at};
}
async function list(category,limit,offset){
  const r=await upstream({action:"list",category,limit,offset});
  if(!count(r.total)||!Array.isArray(r.articles)||r.articles.length>limit||r.articles.length>r.total)throw new Fault(503);
  return {total:r.total,articles:r.articles.map(listItem)};
}
async function detail(id){
  const r=await upstream({action:"article",slug:id}),v=r.article,a=listItem(v);
  if(a.slug!==id||!text(v.seo_title,100)||!text(v.meta_description,220)||!text(v.article_markdown,40000,500)||
     !text(v.cover_credit,250)||!Array.isArray(v.sources)||v.sources.length<1||v.sources.length>25)throw new Fault(503);
  const seen=new Set(),sources=v.sources.map(s=>{
    if(!isObj(s)||!/^R[1-9][0-9]?$/.test(s.ref||"")||seen.has(s.ref)||!link(s.url)||!text(s.title,200,0))throw new Fault(503);
    seen.add(s.ref);return {ref:s.ref,url:link(s.url),title:s.title};
  });
  let creditUrl=null,licenseUrl=null;
  if(a.cover_source==="pixabay"){
    creditUrl=link(v.cover_source_url);licenseUrl=link(v.cover_license_url);
    if(!creditUrl||new URL(creditUrl).protocol!=="https:"||!["pixabay.com","www.pixabay.com"].includes(new URL(creditUrl).hostname)||
      licenseUrl!=="https://pixabay.com/service/license-summary/")throw new Fault(503);
  }
  return {...a,seo_title:v.seo_title,meta_description:v.meta_description,article_markdown:v.article_markdown,sources,
    cover_credit:v.cover_credit,cover_source_url:creditUrl,cover_license_url:licenseUrl};
}
async function cover(id,head){
  let r;try{r=await fetch(apiUrl({action:"cover",slug:id}),{method:head?"HEAD":"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(30000)});}
  catch{throw new Fault(503);}
  if(r.status===404){await discard(r);throw new Fault(404);}
  const mime=(r.headers.get("content-type")||"").split(";")[0].toLowerCase(),announced=r.headers.get("content-length");
  if(!r.ok||!["image/jpeg","image/png","image/webp"].includes(mime)||
    (announced!==null&&(!/^\d+$/.test(announced)||Number(announced)<1||Number(announced)>MAX_IMAGE))){await discard(r);throw new Fault(503);}
  const h=baseHeaders(mime);
  // Do not copy upstream headers or expose object paths. The downstream API
  // has already validated image bytes and publication state.
  if(head){if(announced!==null)h.set("Content-Length",announced);return new Response(null,{status:200,headers:h});}
  if(!r.body)throw new Fault(503);
  let length=0;const limiter=new TransformStream({transform(chunk,controller){
    length+=chunk.byteLength;if(length>MAX_IMAGE){controller.error(new Error("INVALID_COVER"));return;}controller.enqueue(chunk);
  }});
  return new Response(r.body.pipeThrough(limiter),{status:200,headers:h});
}
const externalAttrs=' target="_blank" rel="noopener noreferrer"';
function safeInline(markdown,sources){
  // Tokenize a restrained Markdown subset. Unrecognized syntax, including
  // embedded HTML, is always escaped. Only published source links and official
  // MatchWine links are allowed in the article text.
  const sourceByRef=new Map(sources.map(s=>[s.ref,s])),sourceUrls=new Set(sources.map(s=>s.url));
  const tokens=/\[([^\]\n]{1,250})\]\((<https?:\/\/[^>\s]+>|https?:\/\/[^\s)]+)\)|\*\*([^*\n]{1,500})\*\*|__([^_\n]{1,500})__|\*([^*\n]{1,500})\*|\[(R[1-9][0-9]?)\]/g;
  let html="",last=0;
  for(const m of String(markdown).matchAll(tokens)){
    html+=esc(markdown.slice(last,m.index));
    if(m[1]){
      const raw=m[2].replace(/^<|>$/g,""),url=link(raw),source=sourceByRef.get(m[1]);
      if(source&&url===source.url)html+='<a class="citation" href="#fonte-'+esc(source.ref)+'">['+esc(source.ref)+']</a>';
      else if(url&&sourceUrls.has(url))html+='<a href="'+esc(url)+'"'+externalAttrs+'>'+esc(m[1])+'</a>';
      else if(url&&new URL(url).protocol==="https:"&&["matchwine.it","www.matchwine.it"].includes(new URL(url).hostname))
        html+='<a href="'+esc(url)+'">'+esc(m[1])+'</a>';
      else html+=esc(m[1]); // Unsafe or undocumented URL is not made clickable.
    }else if(m[3]||m[4])html+="<strong>"+esc(m[3]||m[4])+"</strong>";
    else if(m[5])html+="<em>"+esc(m[5])+"</em>";
    else if(m[6]&&sourceByRef.has(m[6]))html+='<a class="citation" href="#fonte-'+esc(m[6])+'">['+esc(m[6])+']</a>';
    else html+=esc(m[0]);
    last=m.index+m[0].length;
  }
  return html+esc(markdown.slice(last));
}
function markdownBody(md,sources){
  const inline=x=>safeInline(x,sources);
  let out=[],paragraph=[],list=[],listType=null,quote=[];
  function flushParagraph(){if(paragraph.length){out.push("<p>"+inline(paragraph.join(" "))+"</p>");paragraph=[];}}
  function flushList(){if(list.length){out.push("<"+listType+">"+list.map(x=>"<li>"+inline(x)+"</li>").join("")+"</"+listType+">");list=[];listType=null;}}
  function flushQuote(){if(quote.length){out.push("<blockquote><p>"+inline(quote.join(" "))+"</p></blockquote>");quote=[];}}
  function flushAll(){flushParagraph();flushList();flushQuote();}
  for(const line of md.split(/\r?\n/)){
    const s=line.trim();if(!s){flushAll();continue;}
    const h=/^(#{1,6})\s+(.+)$/.exec(s),ul=/^[-+*]\s+(.+)$/.exec(s),ol=/^\d+[.)]\s+(.+)$/.exec(s),q=/^>\s*(.+)$/.exec(s);
    if(h){flushAll();const tag=h[1].length<=2?"h2":h[1].length===3?"h3":"h4";out.push("<"+tag+">"+inline(h[2])+"</"+tag+">");}
    else if(ul||ol){flushParagraph();flushQuote();const type=ul?"ul":"ol";if(listType&&listType!==type)flushList();listType=type;list.push((ul||ol)[1]);}
    else if(q){flushParagraph();flushList();quote.push(q[1]);}
    else{flushList();flushQuote();paragraph.push(s);}
  }
  flushAll();return out.join("\n");
}
function nav(active,allActive){
  let arr=[["","Tutti"],...Object.entries(CATS).map(([k,v])=>[k,v.name])];
  return '<nav class="categories" aria-label="Categorie del Magazine"><div class="wrap category-inner">'+arr.map(([k,label])=>{
    const current=(k===active&&Boolean(active))||(!k&&allActive);return '<a href="'+esc(catPath(k))+'"'+(current?' class="current" aria-current="page"':'')+'>'+esc(label)+'</a>';
  }).join("")+'</div></nav>';
}
function header(active,allActive){
  return '<a class="skip" href="#main">Salta al contenuto</a><header class="masthead"><div class="wrap masthead-inner"><a class="brand" href="'+BASE+'" aria-label="MatchWine Magazine"><img src="/magazine-assets/logo.webp" width="1095" height="289" alt="MatchWine"><span>MAGAZINE</span></a><a class="home-link" href="/">Torna a MatchWine <span aria-hidden="true">↗</span></a></div>'+nav(active,allActive)+'</header>';
}
function footer(){
  return '<footer class="footer"><div class="wrap footer-inner"><div><a href="'+BASE+'" class="footer-brand">MatchWine <span>Magazine</span></a><p>A ciascun piatto il suo calice.</p></div><div class="footer-links"><a href="/">Sommelier digitale</a><a href="/privacy.html">Privacy e informazioni legali</a></div><p class="copyright">© '+new Date().getUTCFullYear()+' MatchWine</p></div></footer>';
}
function layout({title,description,canonical,active="",allActive=false,body,article=null,noindex=false,status=200,head=false}){
  const nonce=article?crypto.randomUUID().replace(/-/g,""):null;
  const h=baseHeaders("text/html; charset=utf-8",nonce);
  if(noindex)h.set("X-Robots-Tag","noindex, nofollow");
  if(status===503)h.set("Retry-After","120");
  const url=SITE+canonical;
  let metadata='<meta property="og:type" content="'+(article?'article':'website')+'"><meta property="og:site_name" content="MatchWine"><meta property="og:locale" content="it_IT"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(description)+'"><meta property="og:url" content="'+esc(url)+'">';
  if(article)metadata+='<meta property="og:image" content="'+SITE+imagePath(article.slug)+'"><meta property="og:image:alt" content="'+esc(article.cover_alt)+'"><meta property="article:published_time" content="'+esc(article.published_at)+'"><meta property="article:section" content="'+esc(CATS[article.category].name)+'"><meta name="twitter:card" content="summary_large_image">';
  let ld="";
  if(article){
    const value={"@context":"https://schema.org","@type":"Article",headline:article.title,description:article.meta_description,
      image:[SITE+imagePath(article.slug)],datePublished:article.published_at,mainEntityOfPage:url,inLanguage:"it-IT",
      publisher:{"@type":"Organization",name:"MatchWine",url:SITE,logo:{"@type":"ImageObject",url:SITE+"/magazine-assets/logo.webp"}}};
    ld='<script type="application/ld+json" nonce="'+nonce+'">'+JSON.stringify(value).replace(/[<>&\u2028\u2029]/g,c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"))+'</script>';
  }
  const doc='<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#641b31"><title>'+esc(title)+'</title><meta name="description" content="'+esc(description)+'"><meta name="robots" content="'+(noindex?'noindex,nofollow':'index,follow,max-image-preview:large')+'"><link rel="canonical" href="'+esc(url)+'"><link rel="stylesheet" href="/magazine-assets/style.css">'+metadata+ld+'</head><body>'+header(active,allActive)+'<main id="main">'+body+'</main>'+footer()+'</body></html>';
  return new Response(head?null:doc,{status,headers:h});
}
function card(a,featured=false){
  const href=articlePath(a.slug),cover=imagePath(a.slug),len=featured?"":" loading=\"lazy\"";
  return '<article class="'+(featured?"feature":"article-card")+'"><a class="card-image" href="'+href+'" tabindex="-1" aria-hidden="true"><img src="'+cover+'" width="1536" height="864" alt=""'+len+' decoding="async"></a><div class="card-content"><div class="article-meta"><a class="category-label" href="'+esc(catPath(a.category))+'">'+esc(CATS[a.category].name)+'</a><time datetime="'+esc(a.published_at)+'">'+esc(formatDate(a.published_at))+'</time></div><h2><a href="'+href+'">'+esc(a.title)+'</a></h2><p>'+esc(a.excerpt)+'</p><a class="read-more" href="'+href+'">Leggi l’articolo <span aria-hidden="true">→</span></a></div></article>';
}
function pagination(category,page,total){
  if(total<=PAGE)return "";const pages=Math.min(Math.ceil(total/PAGE),Math.floor(MAX_OFFSET/PAGE)+1);
  return '<nav class="pagination" aria-label="Pagine del magazine">'+(page>1?'<a href="'+esc(catPath(category,page-1))+'">← Precedente</a>':'<span></span>')+'<span>Pagina '+page+' di '+pages+'</span>'+(page<pages?'<a href="'+esc(catPath(category,page+1))+'">Successiva →</a>':'<span></span>')+'</nav>';
}
function archive(category,page,articles,total,head){
  const isHome=!category&&page===1;
  const title=category?CATS[category].name+" | MatchWine Magazine":"MatchWine Magazine | Cultura del vino e del cibo";
  const description=category?CATS[category].description:MAIN_DESC;
  const hero=isHome?'<section class="intro"><div class="wrap intro-inner"><div class="intro-brand"><span></span> IL MAGAZINE DI MATCHWINE <span></span></div><h1>Il gusto di conoscere<span>.</span></h1><p>Abbinamenti, curiosità e storie dal mondo dell’enogastronomia.</p></div></section>':'<section class="category-intro wrap"><a class="breadcrumb" href="'+BASE+'">Magazine</a><h1>'+esc(category?CATS[category].name:"Tutti gli articoli")+'</h1><p>'+esc(description)+'</p></section>';
  let items="";
  if(!articles.length){
    items='<section class="empty-state"><div class="empty-rule"></div><h2>'+(category?"Nessun articolo in questa categoria":"Il Magazine sta per iniziare")+'</h2><p>'+(category?"Torna al Magazine per esplorare le altre categorie.":"Stiamo preparando i primi articoli della redazione. Torna a trovarci per scoprire nuove storie, curiosità e abbinamenti.")+'</p>'+(category?'<a class="button" href="'+BASE+'">Tutti gli articoli</a>':'<a class="button" href="/">Scopri MatchWine</a>')+'</section>';
  }else if(isHome){
    items='<section class="feature-section" aria-label="Ultimo articolo"><div class="section-label"><h2>In evidenza</h2><span></span></div>'+card(articles[0],true)+'</section>';
    if(articles.length>1)items+='<section class="latest"><div class="section-label"><h2>Ultimi articoli</h2><span></span></div><div class="card-grid">'+articles.slice(1).map(a=>card(a)).join("")+'</div></section>';
  }else{items='<section class="latest"><div class="section-label"><h2>Articoli</h2><span></span></div><div class="card-grid">'+articles.map(a=>card(a)).join("")+'</div></section>';}
  return layout({title:(page>1?title+" – Pagina "+page:title),description,canonical:catPath(category,page),active:category,allActive:!category,noindex:Boolean(category&&!articles.length),
    body:hero+'<div class="wrap archive-content">'+items+pagination(category,page,total)+'</div>',head});
}
function articlePage(a,head){
  let credit=esc(a.cover_credit);
  if(a.cover_source==="pixabay")credit+=' · <a href="'+esc(a.cover_source_url)+'"'+externalAttrs+'>Foto originale</a> · <a href="'+esc(a.cover_license_url)+'"'+externalAttrs+'>Licenza</a>';
  const reading=Math.max(1,Math.ceil(a.article_markdown.trim().split(/\s+/).length/220));
  const sources='<section class="sources" aria-labelledby="sources"><h2 id="sources">Fonti</h2><ol>'+a.sources.map(s=>'<li id="fonte-'+esc(s.ref)+'"><span class="source-ref">'+esc(s.ref)+'</span><a href="'+esc(s.url)+'"'+externalAttrs+'>'+esc(s.title||new URL(s.url).hostname)+'</a><span class="source-domain">'+esc(new URL(s.url).hostname)+'</span></li>').join("")+'</ol></section>';
  const body='<article class="article-page"><div class="wrap article-header"><div class="breadcrumbs"><a href="'+BASE+'">Magazine</a><span aria-hidden="true">/</span><a href="'+esc(catPath(a.category))+'">'+esc(CATS[a.category].name)+'</a></div><div class="article-title"><h1>'+esc(a.title)+'</h1><p class="standfirst">'+esc(a.excerpt)+'</p><div class="byline"><span>Redazione MatchWine</span><time datetime="'+esc(a.published_at)+'">'+esc(formatDate(a.published_at))+'</time><span>Circa '+reading+' min di lettura</span></div></div><figure class="hero-cover"><img src="'+imagePath(a.slug)+'" width="1536" height="864" alt="'+esc(a.cover_alt)+'" fetchpriority="high"><figcaption>'+credit+'</figcaption></figure></div><div class="reading-column"><div class="article-text">'+markdownBody(a.article_markdown,a.sources)+'</div>'+sources+'<aside class="article-cta"><p class="category-label">MatchWine</p><h2>Qual è il calice giusto per il tuo piatto?</h2><p>Esplora gli abbinamenti con il sommelier digitale.</p><a class="button" href="/">Trova il tuo abbinamento <span aria-hidden="true">→</span></a></aside><a class="back-archive" href="'+BASE+'">← Torna al Magazine</a></div></article>';
  return layout({title:a.seo_title+" | MatchWine Magazine",description:a.meta_description,canonical:articlePath(a.slug),active:a.category,article:a,body,head});
}
function errorPage(status,head){
  const title=status===404?"Pagina non trovata":status===400?"Indirizzo non valido":status===405?"Metodo non supportato":"Magazine temporaneamente non disponibile";
  const message=status===404?"L’articolo potrebbe non essere ancora pubblicato oppure essere stato ritirato.":status===503?"Riprova tra qualche minuto.": "Torna al Magazine per continuare la navigazione.";
  return layout({title:title+" | MatchWine",description:message,canonical:BASE,body:'<section class="wrap error-state"><h1>'+esc(title)+'</h1><p>'+esc(message)+'</p><a class="button" href="'+BASE+'">Torna al Magazine</a></section>',noindex:true,status,head});
}
function xmlResponse(doc,head){
  return new Response(head?null:'<?xml version="1.0" encoding="UTF-8"?>'+doc,{headers:baseHeaders("application/xml; charset=utf-8")});
}
function urlset(articles,includeArchive,head){
  const u=includeArchive?[{url:BASE}]:[];
  for(const a of articles)u.push({url:articlePath(a.slug),date:shortDate(a.published_at)});
  return xmlResponse('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+u.map(x=>'<url><loc>'+esc(SITE+x.url)+'</loc>'+(x.date?'<lastmod>'+x.date+'</lastmod>':'')+'</url>').join("")+'</urlset>',head);
}
async function sitemap(part,head){
  const offset=part?(part-1)*SM_PAGE:0;
  if(offset>MAX_OFFSET)throw new Fault(404);
  const r=await list(null,SM_PAGE,offset);
  if(part){if(part>1&&!r.articles.length)throw new Fault(404);return urlset(r.articles,part===1,head);}
  if(r.total<=SM_PAGE)return urlset(r.articles,true,head);
  const n=Math.min(Math.ceil(r.total/SM_PAGE),Math.floor(MAX_OFFSET/SM_PAGE)+1),paths=Array.from({length:n},(_,i)=>SITE+BASE+"sitemap-"+(i+1)+".xml");
  return xmlResponse('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+paths.map(u=>'<sitemap><loc>'+esc(u)+'</loc></sitemap>').join("")+'</sitemapindex>',head);
}
export default async function handler(req){
  const head=req.method==="HEAD";
  let mediaRequest=false;
  try{
    if(req.method!=="GET"&&!head){const r=errorPage(405,head);r.headers.set("Allow","GET, HEAD");return r;}
    const u=new URL(req.url);
    if(u.search.length>2048||u.pathname.length>230)throw new Fault(400);
    if(u.pathname==="/magazine"||u.pathname===BASE){
      const params=u.searchParams,category=params.get("categoria"),rawPage=params.get("pagina");
      if(params.getAll("categoria").length>1||params.getAll("pagina").length>1||category!==null&&!cat(category)||
        rawPage!==null&&!/^[1-9][0-9]{0,3}$/.test(rawPage))throw new Fault(400);
      // Tracking parameters are ignored; only recognized editorial filters
      // affect the API and canonical URL.
      const page=rawPage===null?1:Number(rawPage),offset=(page-1)*PAGE;
      if(offset>MAX_OFFSET)throw new Fault(404);
      const r=await list(category,PAGE,offset);
      if(page>1&&(offset>=r.total||!r.articles.length))throw new Fault(404);
      return archive(category,page,r.articles,r.total,head);
    }
    const media=/^\/magazine\/copertina\/([a-z0-9-]+)\/?$/.exec(u.pathname);
    if(media){mediaRequest=true;if(!slug(media[1]))throw new Fault(404);return await cover(media[1],head);}
    if(u.pathname===BASE+"sitemap.xml")return await sitemap(null,head);
    const sm=/^\/magazine\/sitemap-([1-9][0-9]{0,3})\.xml$/.exec(u.pathname);
    if(sm)return await sitemap(Number(sm[1]),head);
    const article=/^\/magazine\/([a-z0-9-]+)\/?$/.exec(u.pathname);
    if(!article||!slug(article[1]))throw new Fault(404);
    return articlePage(await detail(article[1]),head);
  }catch(e){
    const status=e instanceof Fault?e.status:503;
    if(mediaRequest)return new Response(head?null:status===404?"Not found":"Cover unavailable",{status,headers:baseHeaders("text/plain; charset=utf-8")});
    return errorPage(status,head);
  }
}
