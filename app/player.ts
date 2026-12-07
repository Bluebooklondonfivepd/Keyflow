import {useCallback,useEffect,useRef,useState} from "react";
import type {Note} from "./music";
export function usePlayer(notes:Note[], duration:number, audioUrl:string, speed:number, volume:number, loop:[number,number]|null, initial=0) {
  const ctx=useRef<AudioContext|null>(null);
  const audio=useRef<HTMLAudioElement|null>(null);
  const nodes=useRef<{osc:OscillatorNode;end:number}[]>([]);
  const running=useRef(false), position=useRef(initial), start=useRef(0);
  const index=useRef(0), last=useRef(-1);
  const [playing,setPlaying]=useState(false),[time,setTime]=useState(initial);
  const clock=useCallback(()=>running.current?(audio.current?.currentTime??Math.min(duration,(ctx.current!.currentTime-start.current)*speed)):position.current,[duration,speed]);
  const pause=useCallback(()=>{
    position.current=clock();running.current=false;audio.current?.pause();
    for(const {osc} of nodes.current){try{osc.stop();}catch{}}
    nodes.current=[];setPlaying(false);setTime(position.current);
  },[clock]);
  const seek=useCallback((value:number)=>{
    const next=Math.max(0,Math.min(duration,value));
    position.current=next;last.current=-1;setTime(next);
    if(audio.current)audio.current.currentTime=next;
    if(running.current&&ctx.current){
      start.current=ctx.current.currentTime-next/speed;
      for(const {osc} of nodes.current){try{osc.stop();}catch{}}
      nodes.current=[];
    }
  },[duration,speed]);
  const play=useCallback(async()=>{
    if(running.current){pause();return;}
    if(position.current>=duration)seek(0);
    if(audio.current){await audio.current.play();}
    else {
      ctx.current??=new AudioContext();
      await ctx.current.resume();
      start.current=ctx.current.currentTime-position.current/speed;
    }
    running.current=true;setPlaying(true);
  },[pause,seek,duration,speed]);
  useEffect(()=>{
    if(audioUrl){audio.current=new Audio(audioUrl);audio.current.preload="auto";audio.current.currentTime=position.current;}
    const element=audio.current;
    return()=>{element?.pause();audio.current=null;};
  },[audioUrl]);
  useEffect(()=>{if(audio.current){audio.current.volume=volume;audio.current.playbackRate=speed;}},[audioUrl,speed,volume]);
  useEffect(()=>{
    if(!playing)return;
    last.current=-1;
    const id=window.setInterval(()=>{
      const t=clock();
      if(loop&&t>=loop[1]){seek(loop[0]);last.current=-1;return;}
      if(t>=duration||audio.current?.ended){pause();return;}
      setTime(t);
      const ac=ctx.current;
      if(!ac||audio.current)return;
      nodes.current=nodes.current.filter(n=>n.end>ac.currentTime);
      if(last.current<0||t<last.current||t-last.current>.35) {
        index.current=notes.findIndex(n=>n.start>=t-.06);
        if(index.current<0)index.current=notes.length;
      }
      last.current=t;
      while(index.current<notes.length&&notes[index.current].start<t+.11){
        const n=notes[index.current++];
        const at=Math.max(ac.currentTime,start.current+n.start/speed);
        const release=at+Math.max(.06,(n.end-n.start)/speed);
        const f=440*2**((n.pitch-69)/12);
        const gain=ac.createGain();
        gain.connect(ac.destination);
        gain.gain.setValueAtTime(.0001,at);
        gain.gain.exponentialRampToValueAtTime(Math.max(.0002,volume*n.velocity/127*.12),at+.009);
        gain.gain.exponentialRampToValueAtTime(Math.max(.00011,volume*n.velocity/127*.025),release);
        gain.gain.exponentialRampToValueAtTime(.0001,release+.24);
        const osc=ac.createOscillator();
        osc.setPeriodicWave(ac.createPeriodicWave(new Float32Array(6),new Float32Array([0,1,.37,.17,.08,.035])));
        osc.frequency.value=f;osc.connect(gain);osc.start(at);osc.stop(release+.25);
        osc.onended=()=>{osc.disconnect();gain.disconnect();};
        nodes.current.push({osc,end:release+.25});
      }
    },32);
    return()=>window.clearInterval(id);
  },[playing,notes,speed,volume,loop,duration,clock,pause,seek]);
  useEffect(()=>()=>{void ctx.current?.close();},[]);
  return {playing,time,clock,play,pause,seek};
}
