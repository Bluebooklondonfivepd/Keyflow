import type {Note,Settings} from "./music";

function runTutorial() {
  const data = JSON.parse(document.querySelector("#score")!.textContent!) as {notes:Note[];settings:Settings;title:string};
  document.querySelector("h1")!.textContent=data.title;
  const canvas=document.querySelector("canvas")!;
  const ctx=canvas.getContext("2d")!;
  const play=document.querySelector<HTMLButtonElement>("#play")!;
  const seek=document.querySelector<HTMLInputElement>("#seek")!;
  const rate=document.querySelector<HTMLSelectElement>("#rate")!;
  const left=document.querySelector<HTMLInputElement>("#left")!;
  const right=document.querySelector<HTMLInputElement>("#right")!;
  const clock=document.querySelector<HTMLOutputElement>("output")!;
  const duration=data.notes.reduce((end,n)=>Math.max(end,n.end),1)+.5;
  seek.max=String(duration);
  let audio:AudioContext|null=null, anchor=0, position=0, playing=false, cursor=0, speed=1;
  const voices=new Set<OscillatorNode>();
  const now=()=>playing?Math.min(duration,(audio!.currentTime-anchor)*speed):position;
  const visible=(n:Note)=>n.hand==="left"?left.checked:right.checked;
  function stop(){
    position=now();
    playing=false;
    play.textContent="Play";
    for(const voice of voices){try{voice.stop();}catch{}}
    voices.clear();
  }
  async function start(){
    audio??=new AudioContext();
    await audio.resume();
    if(position>=duration)position=0;
    anchor=audio.currentTime-position/speed;
    cursor=data.notes.findIndex(note=>note.start>=position);
    if(cursor===-1)cursor=data.notes.length;
    playing=true;
    play.textContent="Pause";
  }
  play.onclick=()=>{if(playing)stop();else void start();};
  document.querySelector<HTMLButtonElement>("#restart")!.onclick=()=>{stop();position=0;};
  seek.oninput=()=>{const active=playing;stop();position=+seek.value;if(active)void start();};
  rate.onchange=()=>{const active=playing;stop();speed=+rate.value;if(active)void start();};
  const black=new Set([1,3,6,8,10]);
  const min=data.settings.zoomed?48:21,max=data.settings.zoomed?84:108;
  const white=Array.from({length:max-min+1},(_,i)=>i+min).filter(p=>!black.has(p%12));
  function frame(){
    const time=now();
    if(playing&&time>=duration)stop();
    if(playing&&audio)while(cursor<data.notes.length&&data.notes[cursor].start<time+.1){
      const note=data.notes[cursor++];
      if(!visible(note))continue;
      const osc=audio.createOscillator(),gain=audio.createGain();
      const startTime=Math.max(audio.currentTime,anchor+note.start/speed),endTime=startTime+(note.end-note.start)/speed;
      osc.frequency.value=440*2**((note.pitch-69)/12);
      osc.setPeriodicWave(audio.createPeriodicWave(new Float32Array(4),new Float32Array([0,1,.38,.12])));
      gain.gain.setValueAtTime(.0001,startTime);
      gain.gain.exponentialRampToValueAtTime(.11*note.velocity/127,startTime+.009);
      gain.gain.exponentialRampToValueAtTime(.0001,endTime+.18);
      osc.connect(gain);gain.connect(audio.destination);
      osc.start(startTime);osc.stop(endTime+.2);voices.add(osc);
      osc.onended=()=>{voices.delete(osc);osc.disconnect();gain.disconnect();};
    }
    seek.value=String(time);
    clock.value=Math.floor(time/60)+":"+String(Math.floor(time%60)).padStart(2,"0");
    const width=canvas.clientWidth,height=canvas.clientHeight;
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    const hit=height*.81,unit=width/white.length;
    ctx.fillStyle="#121224";ctx.fillRect(0,0,width,height);
    const layout=new Map<number,[number,number,boolean]>();
    white.forEach((p,i)=>{
      layout.set(p,[i*unit,unit,false]);
      if(p%12===0){ctx.fillStyle="#312743";ctx.fillRect(i*unit,0,1,hit);}
    });
    for(let pitch=min;pitch<=max;pitch++){
      const before=layout.get(pitch-1);
      if(black.has(pitch%12)&&before)layout.set(pitch,[before[0]+unit*.7,unit*.6,true]);
    }
    const active=new Map<number,string>();
    for(const note of data.notes){
      if(note.start>time+data.settings.lead)break;
      const key=layout.get(note.pitch);
      if(!key||!visible(note)||note.end<time)continue;
      const color=note.hand==="left"?data.settings.left:data.settings.right;
      if(note.start<=time)active.set(note.pitch,color);
      const startY=Math.max(0,hit-(note.end-time)*hit/data.settings.lead);
      const endY=Math.min(hit,hit-(note.start-time)*hit/data.settings.lead);
      ctx.fillStyle=color;
      ctx.fillRect(key[0]+1,startY,Math.max(1,key[1]-2),Math.max(0,endY-startY));
      if(data.settings.labels&&key[1]>14&&endY-startY>16){
        ctx.fillStyle="#191426";ctx.font="10px system-ui";ctx.fillText(String(note.pitch),key[0]+2,startY+13);
      }
    }
    for(const [pitch,[x,w,isBlack]] of layout){
      ctx.fillStyle=active.get(pitch)||(isBlack?"#262539":"#eeedf7");
      ctx.fillRect(x,hit+1,Math.max(1,w-1),(height-hit)*(isBlack?.63:1));
    }
    ctx.fillStyle="#b78aff";ctx.fillRect(0,hit,width,2);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

export function downloadTutorial(notes:Note[],settings:Settings,title:string){
  const score=JSON.stringify({notes,settings,title}).replaceAll("<","\\u003c");
  const file=new Blob([`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KeyFlow AI Piano Tutorial</title>
<style>body{background:#101018;color:#f8f0ff;font:16px system-ui;margin:0;padding:24px}main{max-width:1100px;margin:auto}canvas{width:100%;height:clamp(230px,55vh,600px);border:1px solid #573b79;border-radius:12px}h1{margin:8px 0 16px}section{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-top:12px}button,select{background:#38265b;color:white;border:1px solid #7955ab;border-radius:6px;padding:7px 10px}input{accent-color:#a76ef9}small{color:#c3aef1}#seek{min-width:75px;flex:1}</style>
<main><small>KeyFlow AI Piano Tutorial</small><h1></h1><canvas aria-label="Falling-note piano keyboard"></canvas><section><button id="play">Play</button><button id="restart">Restart</button><input id="seek" aria-label="Seek" type="range" min="0" value="0" step=".01"><output>0:00</output><label>Speed <select id="rate"><option value=".25">0.25×</option><option value=".5">0.5×</option><option value=".75">0.75×</option><option selected value="1">1×</option><option value="1.25">1.25×</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label><label><input type="checkbox" id="left" checked> Left</label><label><input type="checkbox" id="right" checked> Right</label></section></main>
<script id="score" type="application/json">${score}</script><script>(${runTutorial.toString()})();</script></html>`],{type:"text/html;charset=utf-8"});
  const url=URL.createObjectURL(file);
  const link=document.createElement("a");link.href=url;link.download=(title.replace(/[^\p{L}\p{N} _-]/gu,"")||"keyflow")+".html";link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
