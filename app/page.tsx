"use client";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {motion} from "framer-motion";
import {AudioLines, ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronRight, CircleHelp, Compass, Download, Film, FolderOpen, Headphones, Heart, Home, Layers, ListMusic, Menu, Music2, Pause, Piano, Play, Plus, Repeat2, Search, SkipBack, Sparkles, Square, Upload, Volume2, X} from "lucide-react";
import {arrange,demo,defaults,type Note,type Score,type Settings} from "./music";
import {usePlayer} from "./player";
import {Visualizer} from "./visualizer";
import {Editor} from "./roll";
import {downloadTutorial} from "./tutorial";
import {matchingPublicScores,publicScoresForTitle,type PublicScore} from "./score-library";

const API=(process.env.NEXT_PUBLIC_API_URL||"").replace(/\/$/,"");
const suggestions=["Interstellar","Ludovico Einaudi","Billie Eilish","Norah Jones"];
const instruments=["Grand Piano","Concert Grand","Soft Piano","Bright Piano","Electric Piano","Cinematic Piano"];
type Song={provider:"apple"|"musicbrainz";trackId:number|string;trackName:string;artistName:string;collectionName?:string;artworkUrl100?:string;previewUrl?:string;trackViewUrl:string;trackTimeMillis?:number};
type Job={id:string;kind:string;status:string;progress:number;stage:string;error?:string;payload?:Score};
type Project={id:string;title:string;score:Score;favorite:boolean;date:string;settings?:Settings;difficulty?:string};
async function catalogResponse(url:string,signal:AbortSignal){
  const response=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(5000)])});
  if(!response.ok)throw Error("Catalog request failed");
  return response.json();
}
async function appleResults(url:string,signal:AbortSignal):Promise<Song[]>{
  const data=await catalogResponse(url,signal);
  if(!Array.isArray(data.results))throw Error("Invalid Apple catalog response");
  return data.results
    .filter((item:Song)=>item?.trackId&&item?.trackViewUrl)
    .map((item:Song)=>({...item,provider:"apple"}));
}

type Recording = {
  id:string;
  title:string;
  length?:number;
  releases?:{title:string}[];
  "artist-credit"?:{name:string;joinphrase?:string}[];
};
let lastMusicBrainzRequest=0;
async function musicBrainzResults(term:string,limit:number,signal:AbortSignal):Promise<Song[]>{
  const delay=1100-(Date.now()-lastMusicBrainzRequest);
  if(delay>0)await new Promise(resolve=>setTimeout(resolve,delay));
  signal.throwIfAborted();
  lastMusicBrainzRequest=Date.now();
  const escaped=term.replace(/[+!(){}\[\]^"~*?:\\/&|\-]/g,"\\$&");
  const params=new URLSearchParams({query:escaped,limit:String(limit),fmt:"json"});
  const data=await catalogResponse("https://musicbrainz.org/ws/2/recording?"+params,signal);
  if(!Array.isArray(data.recordings))throw Error("Invalid MusicBrainz catalog response");
  return data.recordings
    .filter((recording:Recording)=>recording?.title&&/^[0-9a-f-]{36}$/i.test(recording.id))
    .map((recording:Recording)=>({
      provider:"musicbrainz",
      trackId:recording.id,
      trackName:recording.title,
      artistName:recording["artist-credit"]?.map(credit=>credit.name+(credit.joinphrase||"")).join("")||"Unknown artist",
      collectionName:recording.releases?.[0]?.title,
      trackViewUrl:"https://musicbrainz.org/recording/"+recording.id,
      trackTimeMillis:recording.length
    }));
}

async function searchCatalog(term:string,limit:number,signal:AbortSignal){
  const query=new URLSearchParams({term,limit:String(limit)});
  let apple:Song[]|undefined;
  try{
    apple=await appleResults("/catalog?"+query,signal);
  }catch{
    signal.throwIfAborted();
    query.set("media","music");
    query.set("entity","song");
    query.set("country","US");
    try{
      apple=await appleResults("https://itunes.apple.com/search?"+query,signal);
    }catch{
      signal.throwIfAborted();
    }
  }
  if(apple?.length)return apple;
  try{
    return await musicBrainzResults(term,limit,signal);
  }catch(error){
    signal.throwIfAborted();
    if(apple)return apple;
    throw error;
  }
}
const ready = (status:string)=>["completed","failed","cancelled"].includes(status);
const formatTime=(seconds:number)=>Number.isFinite(seconds)?Math.floor(seconds/60)+":"+String(Math.floor(seconds%60)).padStart(2,"0"):"0:00";
const featured = [
  {title:"Afterglow",artist:"KeyFlow Originals",meta:"A minor · 96 BPM",style:"violet",icon:AudioLines,action:"demo"},
  {title:"Cinematic piano",artist:"Explore the Apple catalog",meta:"Discover piano soundtracks",style:"blue",icon:Layers,action:"cinematic piano"},
  {title:"Modern classical",artist:"Explore the Apple catalog",meta:"Discover contemporary piano",style:"rose",icon:Music2,action:"modern classical piano"},
  {title:"Soft piano",artist:"Explore the Apple catalog",meta:"Discover mellow piano tracks",style:"green",icon:Piano,action:"soft piano"}
];
const routes=[
  {label:"Home",id:"home",icon:Home},{label:"Explore",id:"explore",icon:Compass},
  {label:"My Tutorials",id:"tutorials",icon:ListMusic},{label:"My Piano Covers",id:"covers",icon:Film},
  {label:"Upload Song",id:"upload",icon:Upload},{label:"Pricing",id:"pricing",icon:Sparkles}
];
function pageFromHash(){
  const target=location.hash.slice(1);
  return routes.some(route=>route.id===target)||["studio","song","about"].includes(target)?target:"home";
}
function Logo(){return <div className="brand"><div className="logo"><Piano size={21}/><Sparkles size={12} className="logo-spark"/></div><span>KeyFlow <b>AI</b></span></div>;}
function AppButton({children,onClick,secondary=false,disabled=false}:{children:React.ReactNode;onClick:()=>void;secondary?:boolean;disabled?:boolean}){return <button className={secondary?"button secondary":"button primary"} onClick={onClick} disabled={disabled}>{children}</button>;}

export default function Page(){
  const [page,setPage]=useState("home"),[mobile,setMobile]=useState(false);
  const navigate=useCallback((target:string)=>{location.hash=target;setPage(target);setMobile(false);window.scrollTo(0,0);},[]);
  const [term,setTerm]=useState(""),[query,setQuery]=useState(""),[limit,setLimit]=useState(25),[visible,setVisible]=useState(12);
  const [searchAttempt,setSearchAttempt]=useState(0);
  const [results,setResults]=useState<Song[]>([]),[pending,setPending]=useState(false),[searchError,setSearchError]=useState("");
  const [song,setSong]=useState<Song|null>(null),[file,setFile]=useState<File|null>(null),[object,setObject]=useState(""),[fileDuration,setFileDuration]=useState(0),[waveform,setWaveform]=useState<number[]>([]);
  const [rights,setRights]=useState(false),[drag,setDrag]=useState(false),[uploadPercent,setUploadPercent]=useState<number|null>(null);
  const fileInput=useRef<HTMLInputElement>(null);
  const [message,setMessage]=useState("");
  const guestRequest=useRef<Promise<string>|null>(null);
  const [projects,setProjects]=useState<Project[]>([]);
  const [exports,setExports]=useState<{id:string;kind:string;title:string}[]>([]);
  const [publicScore,setPublicScore]=useState<PublicScore|null>(null);
  const [renderService,setRenderService]=useState<"unknown"|"online"|"offline">("unknown");
  const [localProgress,setLocalProgress]=useState<number|null>(null);
  const [loadingPiece,setLoadingPiece]=useState<string|null>(null);
  const scoreChoices=useMemo(()=>matchingPublicScores(query),[query]);
  const [title,setTitle]=useState("Afterglow"),[project,setProject]=useState(""),[score,setScore]=useState<Score>(demo),[job,setJob]=useState<Job|null>(null);
  const jobId=job?.id, jobStatus=job?.status;
  const [settings,setSettings]=useState<Settings>(defaults),[difficulty,setDifficulty]=useState("Original"),[hand,setHand]=useState("both");
  const [history,setHistory]=useState<{past:Score[];future:Score[]}>({past:[],future:[]});
  const [speed,setSpeed]=useState(1),[volume,setVolume]=useState(.65),[loop,setLoop]=useState<[number,number]|null>(null),[showKeys,setShowKeys]=useState(true);
  const [audio,setAudio]=useState(""),[video,setVideo]=useState(""),[studioTab,setStudioTab]=useState("Tutorial");
  const [presets,setPresets]=useState<{name:string;settings:Settings}[]>([]);
  const afterJob = useRef<"audio"|"video"|"export"|null>(null);
  const processed=useRef("");
  useEffect(()=>{
    const handler=()=>{setPage(pageFromHash());setMobile(false);};
    handler();window.addEventListener("hashchange",handler);
    try {setProjects(JSON.parse(localStorage.getItem("keyflow-projects")||"[]"));setPresets(JSON.parse(localStorage.getItem("keyflow-presets")||"[]"));} catch {}
    return()=>window.removeEventListener("hashchange",handler);
  },[]);
  useEffect(()=>{
    if(page!=="studio"&&page!=="upload")return;
    const control=new AbortController();
    const signal=AbortSignal.any([control.signal,AbortSignal.timeout(4000)]);
    void fetch(API+"/health",{signal,cache:"no-store"})
      .then(async response=>response.ok&&(await response.json()).ok===true)
      .then(online=>{if(!control.signal.aborted)setRenderService(online?"online":"offline");})
      .catch(()=>{if(!control.signal.aborted)setRenderService("offline");});
    return()=>control.abort();
  },[page]);
  useEffect(()=>{
    if(!file){setObject("");setWaveform([]);setFileDuration(0);return;}
    const url=URL.createObjectURL(file);
    setObject(url);setWaveform([]);setFileDuration(0);
    let current=true;
    void file.arrayBuffer().then(async bytes=>{
      const context=new AudioContext();
      try{
        const decoded=await context.decodeAudioData(bytes);
        const channel=decoded.getChannelData(0);
        const bins=96, step=Math.max(1,Math.floor(channel.length/bins));
        const points=Array.from({length:bins},(_,i)=>{
          let peak=0;
          for(let j=i*step;j<Math.min(channel.length,(i+1)*step);j+=16)peak=Math.max(peak,Math.abs(channel[j]));
          return peak;
        });
        if(current){setFileDuration(decoded.duration);setWaveform(points);}
      }finally{await context.close();}
    }).catch(()=>{});
    return()=>{current=false;URL.revokeObjectURL(url);};
  },[file]);
  useEffect(()=>{
    if(page!=="explore"||query.length<2){setPending(false);return;}
    const control=new AbortController();
    const timeout=window.setTimeout(async()=>{
      setPending(true);setSearchError("");
      try{
        const songs=await searchCatalog(query,limit,control.signal);
        if(!control.signal.aborted)setResults(songs);
      }catch{
        if(!control.signal.aborted){
          setResults([]);
          setSearchError("Music catalogs are temporarily unavailable. Try searching again.");
        }
      }
      finally{if(!control.signal.aborted)setPending(false);}
    },320);
    return()=>{window.clearTimeout(timeout);control.abort();};
  },[page,query,limit,searchAttempt]);

  function search(value:string){
    const clean=value.trim();
    if(clean.length<2)return;
    setTerm(clean);setQuery(clean);setLimit(25);setVisible(12);setSearchAttempt(attempt=>attempt+1);navigate("explore");
  }
  const arranged=useMemo(()=>arrange(score.notes,difficulty,hand),[score,difficulty,hand]);
  const studioDuration=useMemo(()=>arranged.reduce((end,n)=>Math.max(end,n.end),1)+1.5,[arranged]);
  const player=usePlayer(arranged,studioDuration,audio,speed,volume,loop);
  const homePlayer=usePlayer(demo.notes,demo.duration,"",1,.55,null,.8);
  useEffect(()=>{
    if(page!=="home"&&homePlayer.playing)homePlayer.pause();
    if(page!=="studio"&&player.playing)player.pause();
  },[page,homePlayer.playing,homePlayer.pause,player.playing,player.pause]);
  function invalidate(){player.pause();setAudio("");setVideo("");}
  function openDemo(){setPublicScore(null);invalidate();player.seek(0);setProject("");setTitle("Afterglow");setScore(demo);setHistory({past:[],future:[]});setSettings(defaults);setDifficulty("Original");setHand("both");setStudioTab("Tutorial");navigate("studio");}
  async function openPublicScore(piece:PublicScore){
    setLoadingPiece(piece.id);
    setMessage("");
    try{
      const response=await fetch("/scores/"+piece.id+".json");
      if(!response.ok)throw Error("The score could not be opened. Try again.");
      const arrangement:Score=await response.json();
      invalidate();
      player.seek(0);
      setProject("");
      setPublicScore(piece);
      setTitle(piece.title);
      setScore(arrangement);
      setHistory({past:[],future:[]});
      setSettings({...defaults,title:piece.title,artist:piece.composer});
      setDifficulty("Original");
      setHand("both");
      setStudioTab("Tutorial");
      navigate("studio");
    }catch(error){setMessage((error as Error).message);}
    finally{setLoadingPiece(null);}
  }
  async function token(){
    const existing=localStorage.getItem("keyflow-token");
    if(existing)return existing;
    guestRequest.current??=(async()=>{
      const response=await fetch(API+"/session",{method:"POST"});
      const data=await response.json().catch(()=>null);
      if(!response.ok||typeof data?.token!=="string"){
        throw Error(data?.detail||"The audio and video processing server is unavailable.");
      }
      localStorage.setItem("keyflow-token",data.token);
      return data.token as string;
    })().finally(()=>{guestRequest.current=null;});
    return guestRequest.current;
  }
  async function request(path:string, options:RequestInit={}){
    const guest=await token();
    const response=await fetch(API+path,{...options,headers:{...options.headers,Authorization:"Bearer "+guest}});
    if(!response.ok){
      if(response.status===401&&localStorage.getItem("keyflow-token")===guest)localStorage.removeItem("keyflow-token");
      const data=await response.json().catch(()=>null);
      throw Error(typeof data?.detail==="string"?data.detail:"The studio request failed. Check your connection and try again.");
    }
    return response;
  }
  const fetchJob=useRef(request);fetchJob.current=request;
  useEffect(()=>{
    if(page!=="covers"&&page!=="home")return;
    if(!localStorage.getItem("keyflow-token"))return;
    let active=true;
    void fetchJob.current("/exports").then(r=>r.json()).then(items=>{if(active)setExports(items);}).catch(()=>{if(active)setExports([]);});
    return()=>{active=false;};
  },[page]);
  async function mediaLink(id:string,mode:"inline"|"attachment"){
    const response=await request("/jobs/"+id+"/link?mode="+mode,{method:"POST"});
    const {path}=await response.json();
    return API+path;
  }
  useEffect(()=>{
    if(!jobId||!jobStatus||ready(jobStatus))return;
    let active=true;
    const poll=async()=>{
      try{
        const response=await fetchJob.current("/jobs/"+jobId);
        const next=await response.json();
        if(active)setJob(next);
      }catch(error){if(active)setJob(prev=>prev?{...prev,status:"failed",error:(error as Error).message}:null);}
    };
    const id=window.setInterval(poll,1000);
    void poll();
    return()=>{active=false;window.clearInterval(id);};
  },[jobId,jobStatus]);
  const handled=useRef<(j:Job)=>void>(()=>{});
  handled.current=(completed)=>{
    if(completed.payload?.notes){
      setPublicScore(null);invalidate();player.seek(0);setScore({...completed.payload,source:completed.payload.source??"server"});setHistory({past:[],future:[]});setDifficulty("Piano");setHand("both");setStudioTab("Tutorial");navigate("studio");
    } else if(afterJob.current==="audio"||afterJob.current==="video"){
      const purpose=afterJob.current;
      void mediaLink(completed.id,"inline").then(url=>{
        if(purpose==="audio"){player.pause();setAudio(url);}
        else setVideo(url);
      }).catch(error=>setMessage(error.message));
    }
    if(completed.kind!=="transcript"){
      setExports(old=>{
        const next=[{id:completed.id,kind:completed.kind,title},...old.filter(item=>item.id!==completed.id)];
        return next;
      });
    }
    afterJob.current=null;
  };
  useEffect(()=>{if(job?.status==="completed"&&processed.current!==job.id){processed.current=job.id;handled.current(job);}},[job]);

  function chooseFile(next?:File){
    setMessage("");
    if(!next)return;
    if(!/\.(mp3|wav|m4a|flac)$/i.test(next.name)){setMessage("Choose an MP3, WAV, M4A or FLAC file.");return;}
    if(next.size===0||next.size>64*1024*1024){setMessage("Choose a non-empty recording under 64 MB.");return;}
    setFile(next);setRights(false);
  }
  const busy=localProgress!==null||uploadPercent!==null||!!(job&&!ready(job.status));
  async function upload(){
    if(!file||!rights||busy)return;
    setMessage("");
    const uploadTitle=(song?.trackName||file.name.replace(/\.[^.]+$/,"")||"Untitled").slice(0,150);
    if(renderService!=="online"){
      setLocalProgress(-1);
      try{
        const {transcribeInBrowser}=await import("./browser-music");
        const arrangement=await transcribeInBrowser(file,setLocalProgress);
        setTitle(uploadTitle);
        setProject(crypto.randomUUID());
        setJob(null);
        handled.current({id:"",kind:"transcript",status:"completed",progress:100,stage:"Completed",payload:arrangement});
      }catch(error){setMessage((error as Error).message);}
      finally{setLocalProgress(null);}
      return;
    }
    setUploadPercent(0);
    try{
      const auth=await token(), id=crypto.randomUUID();
      const form=new FormData();form.append("file",file);form.append("project",id);form.append("licensed","true");
      const newJob=await new Promise<{id:string}>((resolve,reject)=>{
        const xhr=new XMLHttpRequest();
        xhr.open("POST",API+"/transcriptions");
        xhr.responseType="json";xhr.setRequestHeader("Authorization","Bearer "+auth);
        xhr.upload.onprogress=e=>{if(e.lengthComputable)setUploadPercent(Math.round(e.loaded/e.total*100));};
        xhr.onerror=()=>reject(Error("The upload connection failed."));
        xhr.onload=()=>{
          if(xhr.status===401&&localStorage.getItem("keyflow-token")===auth)localStorage.removeItem("keyflow-token");
          if(xhr.status===202)resolve(xhr.response);
          else reject(Error(xhr.response?.detail||"Upload failed."));
        };
        xhr.send(form);
      });
      setProject(id);setTitle(uploadTitle);setJob({id:newJob.id,status:"waiting",kind:"transcript",progress:0,stage:"Waiting"});
    }catch(error){setMessage((error as Error).message);}
    finally{setUploadPercent(null);}
  }
  async function createExport(kind:string,purpose:"audio"|"video"|"export",silent=false){
    if(busy||!arranged.length||renderService==="offline")return;
    setMessage("");
    const id=project||crypto.randomUUID();setProject(id);
    try{
      afterJob.current=purpose;
      const response=await request("/exports",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({project:id,notes:arranged,bpm:difficulty==="Beginner"?score.bpm/1.2:score.bpm,kind,title:title.slice(0,150),settings:{...settings,silent}})});
      const result=await response.json();setJob({id:result.id,kind,progress:0,status:"waiting",stage:"Waiting"});
    }catch(error){afterJob.current=null;setMessage((error as Error).message);}
  }
  async function download(id:string,kind:string,name=title){
    try{
      const anchor=document.createElement("a");anchor.href=await mediaLink(id,"attachment");anchor.download=name.replace(/[^\p{L}\p{N} _-]/gu,"")+"."+kind;anchor.rel="noreferrer";anchor.click();
    }catch(error){setMessage((error as Error).message);}
  }
  async function store(item:Project){
    const next=[item,...projects.filter(p=>p.id!==item.id)];
    localStorage.setItem("keyflow-projects",JSON.stringify(next));
    setProjects(next);
  }
  async function save(){
    const id=project||crypto.randomUUID();
    try{
      await store({id,title,score,favorite:projects.find(p=>p.id===id)?.favorite||false,date:projects.find(p=>p.id===id)?.date||new Date().toISOString(),settings,difficulty});
      setProject(id);setMessage("Saved to My Tutorials.");
    }catch(error){setMessage((error as Error).message);}
  }
  async function remove(item:Project){
    if(!confirm("Delete “"+item.title+"” from your library?"))return;
    try{
      const next=projects.filter(p=>p.id!==item.id);
      localStorage.setItem("keyflow-projects",JSON.stringify(next));
      setProjects(next);
    }catch(error){setMessage((error as Error).message);}
  }
  function openProject(item:Project){
    setPublicScore(null);invalidate();player.seek(0);setProject(item.id);setTitle(item.title);setScore(item.score);setSettings({...defaults,...item.settings});
    setHistory({past:[],future:[]});setDifficulty(item.difficulty??(item.score.source?"Piano":"Original"));setHand("both");setStudioTab("Tutorial");navigate("studio");
  }
  function edit(next:Score){invalidate();setHistory(old=>({past:[...old.past.slice(-49),score],future:[]}));setScore(next);}
  function undo(){
    if(!history.past.length)return;invalidate();setScore(history.past.at(-1)!);setHistory({past:history.past.slice(0,-1),future:[score,...history.future]});
  }
  function redo(){
    if(!history.future.length)return;invalidate();setScore(history.future[0]);setHistory({past:[...history.past,score],future:history.future.slice(1)});
  }
  function setVisual<K extends keyof Settings>(key:K,value:Settings[K]){
    if(key==="instrument")invalidate();
    setSettings(old=>({...old,[key]:value}));
  }

  async function chooseBackground(file?:File) {
    if(!file)return;
    if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>10*1024*1024){
      setMessage("Choose a PNG, JPEG or WebP image under 10 MB.");return;
    }
    try{
      const image=await createImageBitmap(file);
      try{
        const factor=Math.min(1,1440/Math.max(image.width,image.height));
        const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(image.width*factor));canvas.height=Math.max(1,Math.round(image.height*factor));
        const context=canvas.getContext("2d");if(!context)throw Error();
        context.fillStyle="#111120";context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
        const encoded=canvas.toDataURL("image/jpeg",.75);
        if(encoded.length>800000)throw Error();
        setSettings(old=>({...old,background:encoded,theme:"custom"}));
      }finally{image.close();}
    }catch{setMessage("The background image could not be read. Try a smaller image.");}
  }

  const activeRoute=routes.find(item=>item.id===page);
  const jobPanel=job&&<div className="job-panel"><div><b>{job.stage}</b><span>{job.status==="processing"?job.progress+"%":job.status}</span></div><progress value={job.progress} max={100}/>{job.error&&<p className="error">{job.error}</p>}
    {!ready(job.status)&&<button className="text-button" onClick={()=>void request("/jobs/"+job.id,{method:"DELETE"}).then(()=>setJob({...job,status:"cancelled",stage:"Cancelled"})).catch(e=>setMessage(e.message))}>Cancel job</button>}
    {job.status==="completed"&&job.kind!=="transcript"&&<AppButton onClick={()=>void download(job.id,job.kind)} secondary><Download size={16}/> Download {job.kind.toUpperCase()}</AppButton>}</div>;

  return <div className="shell">
    {mobile&&<button className="scrim" onClick={()=>setMobile(false)} aria-label="Close navigation"/>}
    <aside className={"sidebar "+(mobile?"opened":"")}>
      <button className="brand-button" onClick={()=>navigate("home")} aria-label="KeyFlow home"><Logo/></button>
      <div className="nav-group"><div className="nav-caption">WORKSPACE</div>{routes.slice(0,5).map(({label,id,icon:Icon})=><button key={id} className={"nav-item "+(page===id?"active":"")} onClick={()=>navigate(id)}><Icon size={18}/><span>{label}</span>{id==="upload"&&<Plus size={14} className="nav-plus"/>}</button>)}</div>
      <div className="nav-group secondary-nav"><div className="nav-caption">PREFERENCES</div>{routes.slice(5).map(({label,id,icon:Icon})=><button key={id} className={"nav-item "+(page===id?"active":"")} onClick={()=>navigate(id)}><Icon size={18}/><span>{label}</span></button>)}</div>
      <div className="sidebar-bottom"><div className="mini-card"><div className="mini-icon"><Sparkles size={15}/></div><b>Make it yours</b><p>Build your own piano arrangement from a recording.</p><button onClick={()=>{setSong(null);navigate("upload");}}>Open studio <ArrowRight size={14}/></button></div>
</div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="crumb"><button className="icon mobile-menu" aria-label="Open navigation" onClick={()=>setMobile(true)}><Menu size={21}/></button><span>Workspace</span><ChevronRight size={14}/><strong>{activeRoute?.label|| (page==="song"?"Song details":"Piano Studio")}</strong></div><div className="top-actions"><button className="icon help" title="About KeyFlow" aria-label="About KeyFlow" onClick={()=>navigate("about")}><CircleHelp size={19}/></button><AppButton onClick={()=>{setSong(null);navigate("upload");}} secondary><Plus size={16}/> New project</AppButton></div></header>
      <main>
        {message&&<div className="notice" role="status"><span>{message}</span><button className="icon" onClick={()=>setMessage("")} aria-label="Dismiss message"><X size={16}/></button></div>}
        {page==="home"&&<>
          <motion.section className="hero" initial={{opacity:0,y:7}} animate={{opacity:1,y:0}} transition={{duration:.35}}>
            <div className="hero-copy"><div className="eyebrow"><Sparkles size={13}/> AI PIANO STUDIO</div><h1>Turn Any Song Into<br className="desk-break"/> a <em>Piano Tutorial.</em></h1>
            <p>Discover songs, generate piano arrangements with AI and create beautiful piano cover videos in seconds.</p>
            <form className="hero-search" onSubmit={e=>{e.preventDefault();search(term);}}><Search size={20}/><input aria-label="Search for songs" placeholder="Search songs, artists, or albums..." value={term} onChange={e=>setTerm(e.target.value)}/><button type="submit">Search <ArrowRight size={16}/></button></form>
            <div className="hero-actions"><AppButton onClick={()=>{setSong(null);navigate("upload");}} secondary><Upload size={16}/> Upload Song</AppButton><span>MP3, WAV, M4A, FLAC</span></div></div>
            <div className="hero-demo"><div className="demo-chrome"><div><span className="dot"/><span>PIANO PREVIEW</span></div><button className="icon" title="Open piano studio" aria-label="Open piano studio" onClick={openDemo}><ArrowUpRight size={18}/></button></div>
            <div className="demo-canvas"><Visualizer notes={demo.notes} settings={defaults} clock={homePlayer.clock} playing={homePlayer.playing}/></div>
            <div className="demo-footer"><button className="demo-play" onClick={()=>void homePlayer.play().catch(e=>setMessage(e.message))} aria-label={homePlayer.playing?"Pause Afterglow":"Play Afterglow"}>{homePlayer.playing?<Pause size={16} fill="currentColor"/>:<Play size={16} fill="currentColor"/>}</button><div><b>Afterglow</b><small>KeyFlow Originals</small></div><span className="demo-wave"><AudioLines size={22}/></span><span className="demo-time">{formatTime(homePlayer.time)} / 0:40</span></div></div>
          </motion.section>
          <section className="quick"><span>POPULAR SEARCHES</span>{suggestions.map(s=><button key={s} onClick={()=>search(s)}><Search size={13}/>{s}</button>)}</section>
          <section className="discover"><div className="section-head"><div><h2>Featured in KeyFlow</h2><p>Play the original demo or discover your next arrangement.</p></div><button className="text-button" onClick={()=>search("piano")}>Explore songs <ArrowRight size={16}/></button></div>
          <div className="cards">{featured.map(c=><button className="feature" key={c.title} onClick={()=>c.action==="demo"?openDemo():search(c.action)}><div className={"art "+c.style}><div className="art-grid"/><c.icon size={48} strokeWidth={1.1}/><span className="art-play">{c.action==="demo"?<Play size={16} fill="currentColor"/>:<ArrowUpRight size={17}/>}</span></div><div className="feature-info"><b>{c.title}</b><span>{c.artist}</span><small>{c.meta}</small></div></button>)}</div></section>
          {projects.length>0&&<section className="discover"><div className="section-head"><div><h2>Recently saved tutorials</h2></div><button className="text-button" onClick={()=>navigate("tutorials")}>My Tutorials <ArrowRight size={16}/></button></div><div className="list">{projects.slice(0,3).map(item=><button key={item.id} className="list-row" onClick={()=>openProject(item)}><Piano size={19}/><b>{item.title}</b><ChevronRight size={17}/></button>)}</div></section>}
          {exports.some(item=>item.kind==="mp4")&&<section className="discover"><div className="section-head"><div><h2>Recent piano covers</h2></div><button className="text-button" onClick={()=>navigate("covers")}>My Piano Covers <ArrowRight size={16}/></button></div><div className="list">{exports.filter(item=>item.kind==="mp4").slice(0,3).map(item=><button key={item.id} className="list-row" onClick={()=>void download(item.id,item.kind,item.title)}><Film size={19}/><b>{item.title}</b><Download size={17}/></button>)}</div></section>}
          <section className="discover artist-section"><div className="section-head"><div><h2>Explore by artist</h2><p>Browse recordings in Apple’s catalog.</p></div></div><div className="quick">{["Ludovico Einaudi","Yiruma","Nina Simone","Ólafur Arnalds"].map(artist=><button key={artist} onClick={()=>search(artist)}><Music2 size={15}/>{artist}</button>)}</div></section>
        </>}

        {page==="explore"&&<section className="inner"><div className="page-head"><div className="eyebrow"><Compass size={14}/> SONG DISCOVERY</div><h1>Explore songs</h1><p>Find recordings in Apple Music and MusicBrainz.</p></div>
          <form className="hero-search explore-search" onSubmit={e=>{e.preventDefault();search(term);}}><Search size={20}/><input aria-label="Search catalog" placeholder="Search songs, artists, or albums..." value={term} onChange={e=>{setTerm(e.target.value);setQuery(e.target.value.trim());setVisible(12);setLimit(25);setResults([]);setSearchError("");}}/><button type="submit">Search <ArrowRight size={16}/></button></form>
          <div className="quick">{suggestions.map(s=><button key={s} onClick={()=>search(s)}>{s}</button>)}</div>
          {scoreChoices.length>0&&<section className="panel"><h2>Playable scores</h2><p className="muted">Open a piano tutorial directly from a public-domain score.</p><div className="list">{scoreChoices.map(piece=><div className="list-row" key={piece.id}><Piano size={19}/><div style={{flex:1}}><b>{piece.title}</b><div className="muted">{piece.composer}</div></div><AppButton secondary disabled={loadingPiece!==null} onClick={()=>void openPublicScore(piece)}>{loadingPiece===piece.id?"Opening…":"Open tutorial"} <ArrowRight size={14}/></AppButton></div>)}</div></section>}
          {pending?<p className="muted" role="status">Searching music catalogs…</p>:searchError?<div className="notice"><p className="error" role="alert">{searchError}</p><AppButton secondary onClick={()=>setSearchAttempt(attempt=>attempt+1)}>Retry search</AppButton></div>:query.length>=2&&results.length===0&&scoreChoices.length===0?<p className="muted">No songs found for “{query}”.</p>:null}
          {!pending&&results.length>0&&<><p className="muted">Results from {results[0].provider==="apple"?"Apple Music":"MusicBrainz"}</p><div className="catalog-list">{results.slice(0,visible).map(track=><button className="catalog-card" key={track.trackId} onClick={()=>{setSong(track);navigate("song");}}>{track.artworkUrl100?<img src={track.artworkUrl100} alt=""/>:<span className="album-empty"><Music2/></span>}<span><b>{track.trackName}</b><small>{track.artistName}{track.collectionName?" · "+track.collectionName:""}{publicScoresForTitle(track.trackName).length?" · Playable score":""}</small></span><span className="muted">{track.trackTimeMillis?formatTime(track.trackTimeMillis/1000):""}</span><ChevronRight size={17}/></button>)}</div>
          {(visible<results.length||results.length>=limit&&limit<75)&&<AppButton secondary onClick={()=>{setVisible(visible+12);if(visible>=results.length)setLimit(Math.min(75,limit+25));}}>Load more <ChevronDown size={16}/></AppButton>}</>}
          {!query&&<div className="panel empty"><Compass/><h2>Discover your next song</h2><AppButton onClick={()=>search("piano")}>Browse piano music <ArrowRight size={15}/></AppButton></div>}
        </section>}

        {page==="song"&&<section className="inner">{song?<><button className="text-button" onClick={()=>navigate("explore")}>← Back to Explore</button><div className="song-detail panel">
          {song.artworkUrl100&&<img src={song.artworkUrl100} alt={song.collectionName||"Album cover"}/>}<div><div className="eyebrow"><Music2 size={13}/> {song.provider==="apple"?"APPLE MUSIC":"MUSICBRAINZ"}</div><h1>{song.trackName}</h1><p>{song.artistName} {song.collectionName?" · "+song.collectionName:""}{song.trackTimeMillis?" · "+formatTime(song.trackTimeMillis/1000):""}</p><div className="inline"><a className="button secondary" href={song.trackViewUrl} target="_blank" rel="noreferrer">Open in {song.provider==="apple"?"Apple Music":"MusicBrainz"} <ArrowUpRight size={16}/></a><AppButton onClick={()=>navigate("upload")}><Upload size={16}/> Upload a recording</AppButton></div></div></div>
          {publicScoresForTitle(song.trackName).map(piece=><div className="panel" key={piece.id}><h2>Playable score available</h2><p className="muted">Open the public-domain score for {piece.title} to play and edit the tutorial.</p><AppButton disabled={loadingPiece!==null} onClick={()=>void openPublicScore(piece)}>Open score tutorial <ArrowRight size={14}/></AppButton></div>)}
          {song.previewUrl&&<div className="panel"><h2>Promotional preview</h2><p className="muted">Preview provided by Apple Music. Full recordings require a separate upload that you have permission to use.</p><audio controls preload="none" src={song.previewUrl}/></div>}</>:<div className="panel"><h2>Choose a song in Explore</h2><AppButton onClick={()=>navigate("explore")}>Explore songs</AppButton></div>}</section>}

        {page==="upload"&&<section className="inner"><div className="page-head"><div className="eyebrow"><Upload size={14}/> AUDIO TRANSCRIPTION</div><h1>Upload a song</h1><p>{song?"Upload a recording of “"+song.trackName+"” that you have permission to process.":"Turn your own recording into editable piano notes and a falling-note tutorial."}</p></div>
          {renderService==="offline"&&<p className="notice" role="status">Basic Pitch will analyze the recording on this device. Your audio stays in this browser.</p>}
          <input ref={fileInput} type="file" hidden accept=".mp3,.wav,.m4a,.flac" onChange={e=>{chooseFile(e.target.files?.[0]);e.target.value="";}}/>
          <div className={"drop panel "+(drag?"drag":"")} onDragOver={e=>{e.preventDefault();setDrag(true);}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);chooseFile(e.dataTransfer.files[0]);}}>
            {file?<><div className="upload-icon"><AudioLines/></div><h2>{file.name}</h2><p>{(file.size/1024/1024).toFixed(2)} MB · {file.name.split(".").pop()?.toUpperCase()}{fileDuration?" · "+formatTime(fileDuration):""}</p>{waveform.length>0&&<div className="waveform" aria-label="Recording waveform">{waveform.map((amp,i)=><i key={i} style={{height:Math.max(3,amp*70)}}/>)}</div>}<audio src={object} controls onLoadedMetadata={e=>setFileDuration(e.currentTarget.duration)}/><div className="inline"><AppButton secondary onClick={()=>fileInput.current?.click()} disabled={busy}>Replace file</AppButton><AppButton secondary onClick={()=>{setFile(null);setRights(false);}} disabled={busy}>Remove</AppButton></div></>:<><div className="upload-icon"><Upload/></div><h2>Drag and drop your audio here</h2><p>MP3, WAV, M4A or FLAC · Up to 64 MB and 15 minutes</p><AppButton onClick={()=>fileInput.current?.click()}><Plus size={17}/> Browse files</AppButton></>}
          </div>
          {file&&<div className="panel"><label className="check"><input type="checkbox" checked={rights} onChange={e=>setRights(e.target.checked)}/> I have permission to process this recording.</label><p className="muted">{renderService==="online"?"Source audio is deleted after processing. Temporary processing artifacts and export files expire after 24 hours.":"Transcription runs on this device. Save the tutorial or download its MIDI afterward."}</p><AppButton onClick={()=>void upload()} disabled={!rights||busy}><Sparkles size={17}/> Generate Tutorial</AppButton>{localProgress!==null&&<div className="upload-progress" role="status">{localProgress<0?"Decoding audio…":<>Detecting notes with Basic Pitch · {localProgress}% <progress value={localProgress} max={100}/></>}</div>}{uploadPercent!==null&&<div className="upload-progress"><progress value={uploadPercent} max={100}/> Uploading {uploadPercent}%</div>}</div>}
          {job?.kind==="transcript"&&jobPanel}
        </section>}

        {page==="studio"&&<section className="inner studio"><div className="page-head studio-head"><div><div className="eyebrow"><Piano size={14}/> PIANO STUDIO</div><h1>{title}</h1><p>{score.source==="browser"?"Timing from recording":score.key+" · "+score.bpm+" BPM"} · {arranged.length.toLocaleString()} notes</p></div><AppButton secondary onClick={()=>void save()}><FolderOpen size={17}/> Save project</AppButton></div>
          <div className="tabs">{["Tutorial","Piano roll","Piano cover","Export"].map(tab=><button key={tab} className={tab===studioTab?"selected":""} onClick={()=>setStudioTab(tab)}>{tab}</button>)}</div>
          {(studioTab==="Tutorial"||studioTab==="Piano roll")&&<div className="panel studio-screen">{studioTab==="Tutorial"?<div className="studio-canvas"><Visualizer notes={arranged} settings={settings} clock={player.clock} playing={player.playing} wide showKeys={showKeys}/></div>:<Editor score={score} time={player.time} onEdit={edit} onSeek={player.seek} onUndo={undo} onRedo={redo} canUndo={history.past.length>0} canRedo={history.future.length>0}/>}
          <div className="transport"><button className="icon" aria-label="Restart" title="Restart" onClick={()=>player.seek(0)}><SkipBack size={18}/></button><button className="demo-play" onClick={()=>void player.play().catch(e=>setMessage(e.message))} aria-label={player.playing?"Pause":"Play"}>{player.playing?<Pause size={17}/>:<Play size={17}/>}</button><button className="icon" title="Stop" aria-label="Stop" onClick={()=>{player.pause();player.seek(0);}}><Square size={15}/></button><span>{formatTime(player.time)}</span><input aria-label="Seek" type="range" min="0" max={studioDuration} step=".01" value={player.time} onChange={e=>player.seek(Number(e.target.value))}/><span>{formatTime(studioDuration)}</span><Volume2 size={17}/><input className="volume" aria-label="Volume" type="range" min="0" max="1" step=".01" value={volume} onChange={e=>setVolume(+e.target.value)}/></div><div className="studio-controls">
          <label>Arrangement<select value={difficulty} onChange={e=>{invalidate();setDifficulty(e.target.value);}}>{["Piano","Original","Beginner","Intermediate","Advanced"].map(item=><option key={item}>{item}</option>)}</select></label>
          <label>Hands<select value={hand} onChange={e=>{invalidate();setHand(e.target.value);}}><option value="both">Both hands</option><option value="left">Left hand</option><option value="right">Right hand</option></select></label>
          <label>Playback speed<select value={speed} onChange={e=>{player.pause();setSpeed(+e.target.value);}}>{[.25,.5,.75,1,1.25,1.5,2].map(s=><option value={s} key={s}>{s}×</option>)}</select></label>
          <button className={"button secondary "+(loop?"selected":"")} onClick={()=>setLoop(loop?null:[Math.min(player.time,Math.max(0,studioDuration-1)),Math.min(studioDuration,player.time+8)])}><Repeat2 size={16}/> {loop?"Clear loop":"Loop section"}</button>
          <label className="check"><input type="checkbox" checked={showKeys} onChange={e=>setShowKeys(e.target.checked)}/> Keyboard</label>
          <label className="check"><input type="checkbox" checked={settings.zoomed} onChange={e=>setVisual("zoomed",e.target.checked)}/> Zoom keyboard</label>
          {loop&&<div className="inline"><label>Loop start<input type="number" min={0} max={loop[1]-.1} step=".1" value={Number(loop[0].toFixed(2))} onChange={e=>setLoop([Math.max(0,Math.min(loop[1]-.1,+e.target.value)),loop[1]])}/></label><label>Loop end<input type="number" min={loop[0]+.1} max={studioDuration} step=".1" value={Number(loop[1].toFixed(2))} onChange={e=>setLoop([loop[0],Math.min(studioDuration,Math.max(loop[0]+.1,+e.target.value))])}/></label></div>}</div></div>}
          {studioTab==="Piano roll"&&difficulty==="Piano"&&<p className="muted">The piano roll edits the detected notes. Piano mode applies cleanup during playback and export.</p>}
          {studioTab==="Tutorial"&&difficulty==="Piano"&&<p className="muted">Piano mode reduces weak overtones and crowded chords while keeping the original timing. Choose Original to compare all detected notes.</p>}
          {studioTab==="Tutorial"&&<div className="panel"><h2>{publicScore?"Score edition":"Recording analysis"}</h2><p className="muted">{publicScore?<><span>Public-domain MIDI edition by {publicScore.edition} for the Mutopia Project. </span><a className="text-button" href={"https://www.mutopiaproject.org/cgibin/piece-info.cgi?id="+publicScore.reference} target="_blank" rel="noreferrer">View score source <ArrowUpRight size={14}/></a><a className="text-button" href={"/scores/"+publicScore.id+".mid"} download>Download original MIDI <Download size={14}/></a></>:score===demo?"Afterglow is an original demo composition.":score.source==="browser"?"Basic Pitch estimated pitches, timing and velocity from the recording. Open the piano roll to correct any notes.":"Basic Pitch detects the notes. Key, chords and hand assignment are estimates. Beginner, Intermediate and Advanced reduce note density by different amounts."}</p>{score.chords&&<div className="quick">{score.chords.map((chord,i)=><button key={i} onClick={()=>player.seek(Math.min(studioDuration,chord.time))}>{formatTime(chord.time)} · {chord.chord}</button>)}</div>}</div>}
          {publicScore?.cover&&(studioTab==="Piano cover"||studioTab==="Export")&&<div className="panel"><h2>Standard piano cover</h2><p className="muted">A ready-to-download performance of the original score with falling notes. Use the export controls below to render your edits.</p><video className="video" controls preload="none" src={"/scores/"+publicScore.id+".mp4"}/><div className="inline export-actions"><a className="button primary" href={"/scores/"+publicScore.id+".mp4"} download><Download size={16}/> Download standard MP4</a><a className="button secondary" href={"/scores/"+publicScore.id+".mid"} download><Download size={16}/> Download original MIDI</a></div></div>}
          {(studioTab==="Piano cover"||studioTab==="Export")&&<div className="panel"><h2>{studioTab==="Piano cover"?"Generate Piano Cover":"Download your arrangement"}</h2><p className="muted">Piano audio is synthesized from your arrangement. Transcriptions and covers may still be subject to composition rights.</p>{renderService==="offline"&&<p className="notice">Custom rendering needs the processing server. You can still download the interactive tutorial or MIDI.</p>}
            <div className="studio-controls"><label>Instrument<select value={settings.instrument} onChange={e=>setVisual("instrument",e.target.value)}>{instruments.map(item=><option key={item}>{item}</option>)}</select></label>
            <label>Background<select value={settings.theme} onChange={e=>setVisual("theme",e.target.value)}><option value="gradient">Dark gradient</option><option value="classic">Classic</option><option value="minimal">Minimal black</option>{settings.background&&<option value="custom">Custom image</option>}</select></label><label>Background image<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>void chooseBackground(e.target.files?.[0])}/></label>
            <label>Aspect ratio<select value={settings.aspect} onChange={e=>setVisual("aspect",e.target.value)}><option>16:9</option><option>9:16</option><option>1:1</option></select></label>
            <label>Resolution<select value={settings.resolution} onChange={e=>setVisual("resolution",+e.target.value)}><option value="1080">1080p</option><option value="1440">1440p</option><option value="2160">4K</option></select></label>
            <label>Left hand<input type="color" value={settings.left} onChange={e=>setVisual("left",e.target.value)}/></label><label>Right hand<input type="color" value={settings.right} onChange={e=>setVisual("right",e.target.value)}/></label>
            <label>Video title<input type="text" value={settings.title} maxLength={150} placeholder="Optional title" onChange={e=>setVisual("title",e.target.value)}/></label><label>Artist<input type="text" value={settings.artist} maxLength={150} placeholder="Optional artist" onChange={e=>setVisual("artist",e.target.value)}/></label>
            <label>Note lookahead<input type="number" min="1" max="8" step=".1" value={settings.lead} onChange={e=>setVisual("lead",Math.min(8,Math.max(1,+e.target.value)))}/></label>
            <label className="check"><input type="checkbox" checked={settings.labels} onChange={e=>setVisual("labels",e.target.checked)}/> Note labels</label><label className="check"><input type="checkbox" checked={settings.branding} onChange={e=>setVisual("branding",e.target.checked)}/> Branding</label><label className="check"><input type="checkbox" checked={settings.zoomed} onChange={e=>setVisual("zoomed",e.target.checked)}/> Zoom keyboard</label>
            <label>Presets<select value="" onChange={e=>{const preset=presets[+e.target.value];if(e.target.value&&preset){invalidate();setSettings({...defaults,...preset.settings});}}}><option value="">Load preset</option>{presets.map((p,i)=><option value={i} key={i}>{p.name}</option>)}</select></label>
            <AppButton secondary onClick={()=>{const name=prompt("Preset name");if(name?.trim()){const next=[...presets,{name:name.trim(),settings}];setPresets(next);localStorage.setItem("keyflow-presets",JSON.stringify(next));}}}>Save preset</AppButton></div>
            <div className="inline export-actions">{studioTab==="Piano cover"?<><AppButton onClick={()=>void createExport("wav","audio")} disabled={busy||renderService==="offline"}><Headphones size={16}/> Preview piano audio</AppButton><AppButton secondary onClick={()=>void createExport("mp4","video")} disabled={busy||renderService==="offline"}><Film size={16}/> Render cover video</AppButton></>:<>
            <AppButton onClick={()=>void createExport("mp4","video")} disabled={busy||renderService==="offline"}><Film size={16}/> Piano cover MP4</AppButton><AppButton secondary onClick={()=>downloadTutorial(arranged,settings,title)} disabled={!arranged.length}>Interactive tutorial</AppButton><AppButton secondary onClick={()=>void createExport("mp4","video",true)} disabled={busy||renderService==="offline"}>Silent tutorial MP4</AppButton><AppButton secondary onClick={()=>void import("./browser-music").then(({downloadMidi})=>downloadMidi(arranged,difficulty==="Beginner"?score.bpm/1.2:score.bpm,title)).catch(error=>setMessage(error.message))} disabled={!arranged.length}>MIDI</AppButton><AppButton secondary onClick={()=>void createExport("wav","export")} disabled={busy||renderService==="offline"}>WAV</AppButton><AppButton secondary onClick={()=>void createExport("mp3","export")} disabled={busy||renderService==="offline"}>MP3</AppButton></>}</div>
            {audio&&<div className="media-preview"><p>Generated piano performance</p><audio controls src={audio}/></div>}{video&&<video className="video" controls src={video}/>}
          </div>}
          {job&&jobPanel}
        </section>}

        {page==="tutorials"&&<section className="inner"><div className="page-head"><div className="eyebrow"><FolderOpen size={14}/> MY LIBRARY</div><h1>My Tutorials</h1><p>Reopen and edit your saved piano arrangements.</p></div>
          {projects.length?<div className="list">{[...projects].sort((a,b)=>Number(b.favorite)-Number(a.favorite)).map(item=><div className="list-row" key={item.id}><button className="row-title" onClick={()=>openProject(item)}><Piano size={19}/><b>{item.title}</b></button><button className="icon" aria-label={item.favorite?"Remove from favorites":"Add to favorites"} onClick={()=>void store({...item,favorite:!item.favorite}).catch(e=>setMessage(e.message))}><Heart size={18} fill={item.favorite?"currentColor":"none"}/></button><button className="text-button" onClick={()=>{const name=prompt("Tutorial name",item.title);if(name?.trim())void store({...item,title:name.trim().slice(0,150)}).catch(e=>setMessage(e.message));}}>Rename</button><button className="text-button" onClick={()=>void remove(item)}>Delete</button></div>)}</div>:<div className="panel empty"><ListMusic/><h2>No saved tutorials yet</h2><AppButton onClick={openDemo}>Open Afterglow <ArrowRight size={16}/></AppButton></div>}</section>}

        {page==="covers"&&<section className="inner"><div className="page-head"><div className="eyebrow"><Film size={14}/> MY LIBRARY</div><h1>My Piano Covers</h1><p>Download recent videos, audio and MIDI. Export files expire after 24 hours.</p></div>
          {exports.length?<div className="list">{exports.map(item=><div className="list-row" key={item.id}><Film size={19}/><b>{item.title}</b><span className="muted">{item.kind.toUpperCase()}</span><button className="icon" aria-label="Download" onClick={()=>void download(item.id,item.kind,item.title)}><Download size={19}/></button></div>)}</div>:<div className="panel empty"><Film/><h2>No exports yet</h2><AppButton onClick={openDemo}>Open Piano Studio <ArrowRight size={16}/></AppButton></div>}</section>}

        {page==="pricing"&&<section className="inner"><div className="page-head"><div className="eyebrow"><Sparkles size={14}/> PLANS</div><h1>KeyFlow plans</h1><p>Pro and Premium are planned. Checkout is currently unavailable.</p></div><div className="pricing">{[["Free","Studio preview","Piano tutorial player","MIDI and audio exports"],["Pro","Planned","Expanded transcription allowance","More audio and video processing"],["Premium","Planned","Higher processing allowances","Priority rendering"]].map(([plan,status,a,b])=><div className="panel price" key={plan}><h2>{plan}</h2><b>{status}</b><p><Check size={17}/>{a}</p><p><Check size={17}/>{b}</p>{plan==="Free"&&<AppButton onClick={openDemo}>Try the studio <ArrowRight size={15}/></AppButton>}</div>)}</div></section>}

        {page==="about"&&<section className="inner"><div className="page-head"><h1>About KeyFlow</h1></div><div className="panel"><h2>Recordings and rights</h2><p>Apple Music provides promotional previews for discovery. Upload only recordings you have permission to process. A generated cover or MIDI may still require permission to distribute.</p><h2>Temporary files</h2><p>Source audio is deleted after processing. Export files expire after 24 hours. Tutorials are saved in this browser. Save an arrangement to render it again later.</p></div></section>}
        <footer><span>© {new Date().getFullYear()} KeyFlow AI</span><button className="text-button" onClick={()=>navigate("about")}>Audio rights &amp; privacy</button></footer>
      </main>
    </div>
  </div>;
}
