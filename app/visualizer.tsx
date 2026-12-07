"use client";
import {useEffect,useRef} from "react";
import type { Note, Settings } from "./music";
const black=new Set([1,3,6,8,10]);
export function Visualizer({notes,settings,clock,playing,wide=false,showKeys=true}:{notes:Note[];settings:Settings;clock:()=>number;playing:boolean;wide?:boolean;showKeys?:boolean}) {
  const canvas=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const el=canvas.current;
    const ctx=el?.getContext("2d");
    if(!el||!ctx)return;
    let raf=0;
    const background=settings.theme==="custom"&&settings.background?new Image():null;
    if(background)background.src=settings.background;
    function draw(){
      if(!el||!ctx)return;
      const width=el.clientWidth,height=el.clientHeight,dpr=Math.min(2,devicePixelRatio);
      if(el.width!==Math.round(width*dpr)||el.height!==Math.round(height*dpr)){
        el.width=Math.round(width*dpr);el.height=Math.round(height*dpr);
      }
      ctx.setTransform(dpr,0,0,dpr,0,0);
      const keys=showKeys?Math.min(77,height*.24):0;
      const hit=height-keys-1;
      const gradient=ctx.createLinearGradient(0,0,0,height);
      gradient.addColorStop(0,"#10111d");
      gradient.addColorStop(.65,settings.theme==="gradient"?"#13192d":"#0d0e15");
      gradient.addColorStop(1,"#181326");
      ctx.fillStyle=gradient;ctx.fillRect(0,0,width,height);
      if(background?.complete&&background.naturalWidth){
        const scale=Math.max(width/background.naturalWidth,hit/background.naturalHeight);
        const w=background.naturalWidth*scale,h=background.naturalHeight*scale;
        ctx.drawImage(background,(width-w)/2,(hit-h)/2,w,h);
        ctx.fillStyle="#0a081bb0";ctx.fillRect(0,0,width,height);
      }
      const low=wide&&!settings.zoomed?21:48, high=wide&&!settings.zoomed?108:84;
      const white=Array.from({length:high-low+1},(_,i)=>i+low).filter(p=>!black.has(p%12));
      const unit=width/white.length;
      const map=new Map<number,{x:number;w:number;black:boolean}>();
      white.forEach((p,i)=>map.set(p,{x:i*unit,w:unit,black:false}));
      for(let p=low;p<high;p++)if(black.has(p%12)&&map.has(p-1))map.set(p,{x:map.get(p-1)!.x+unit*.67,w:unit*.64,black:true});
      ctx.lineWidth=1;
      white.forEach((p,i)=>{
        ctx.strokeStyle=p%12===0?"#3a3859":"#24253a";
        ctx.beginPath();ctx.moveTo(i*unit+.5,0);ctx.lineTo(i*unit+.5,hit);ctx.stroke();
      });
      for(let i=1;i<7;i++){
        ctx.strokeStyle="#222439";ctx.beginPath();ctx.moveTo(0,hit*i/7);ctx.lineTo(width,hit*i/7);ctx.stroke();
      }
      const t=clock(), lead=settings.lead;
      const active=new Map<number,string>();
      for(const n of notes){
        if(n.start>t+lead+.1)break;
        const key=map.get(n.pitch);
        if(!key||n.end<t)continue;
        const color=n.hand==="left"?settings.left:settings.right;
        const bottom=Math.min(hit,hit-(n.start-t)*hit/lead);
        const top=Math.max(0,hit-(n.end-t)*hit/lead);
        const w=Math.max(3,key.w*.73), x=key.x+(key.w-w)/2;
        if(bottom>top) {
          ctx.shadowColor=color;ctx.shadowBlur=13;
          ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,top,w,bottom-top,Math.min(5,w/3));ctx.fill();ctx.shadowBlur=0;
          ctx.fillStyle="#ffffff66";ctx.fillRect(x+2,top+2,Math.max(0,w-4),Math.min(2,bottom-top));
          if(settings.labels&&bottom-top>23&&w>12){ctx.fillStyle="#130e21";ctx.font="10px sans-serif";ctx.fillText(String(n.pitch),x+2,top+14);}
        }
        if(n.start<=t)active.set(n.pitch,color);
      }
      ctx.fillStyle="#ba9dff";ctx.shadowColor="#8c56ff";ctx.shadowBlur=11;ctx.fillRect(0,hit,width,2);ctx.shadowBlur=0;
      if(showKeys) for(const [p,k] of map){
        const h=k.black?keys*.62:keys;
        const keyFill=ctx.createLinearGradient(0,hit,0,hit+h);
        const color=active.get(p);
        keyFill.addColorStop(0,color??(k.black?"#161627":"#babbd1"));
        keyFill.addColorStop(1,color??(k.black?"#232438":"#f8f8ff"));
        ctx.fillStyle=keyFill;ctx.strokeStyle="#303046";
        ctx.beginPath();ctx.roundRect(k.x+.55,hit+2,Math.max(1,k.w-1.1),h-2,[0,0,3,3]);ctx.fill();ctx.stroke();
        if(!k.black&&p%12===0&&k.w>12){ctx.fillStyle="#53536c";ctx.font="9px sans-serif";ctx.fillText("C"+(Math.floor(p/12)-1),k.x+3,hit+h-10);}
      }
      raf=requestAnimationFrame(draw);
    }
    draw();
    return()=>cancelAnimationFrame(raf);
  },[notes,settings,clock,playing,wide,showKeys]);
  return <canvas aria-label="Falling-note piano visualizer" ref={canvas}/>;
}
