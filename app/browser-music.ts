import type {Note,Score} from "./music";

export async function transcribeInBrowser(file:File,update:(progress:number)=>void):Promise<Score>{
  const context=new OfflineAudioContext(1,1,22050);
  let decoded:AudioBuffer;
  try{
    decoded=await context.decodeAudioData(await file.arrayBuffer());
  }catch{
    throw Error("This browser couldn’t decode the recording. Try a WAV or MP3 file.");
  }
  if(decoded.duration<.15||decoded.duration>900)throw Error("Choose a recording between 0.15 seconds and 15 minutes.");
  const sample=new Float32Array(decoded.length);
  for(let channel=0;channel<decoded.numberOfChannels;channel++){
    const input=decoded.getChannelData(channel);
    for(let i=0;i<sample.length;i++)sample[i]+=input[i]/decoded.numberOfChannels;
  }
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL("./transcription.worker.ts",import.meta.url));
    worker.onmessage=({data}:{data:{progress?:number;score?:Score;error?:string}})=>{
      if(typeof data.progress==="number"){update(data.progress);return;}
      worker.terminate();
      if(data.score)resolve(data.score);
      else reject(Error(data.error||"The browser could not transcribe this file."));
    };
    worker.onerror=()=>{
      worker.terminate();
      reject(Error("The transcription model could not start in this browser."));
    };
    worker.postMessage(sample,[sample.buffer]);
  });
}

export async function downloadMidi(notes:Note[],bpm:number,title:string){
  const {Midi}=await import("@tonejs/midi");
  const midi=new Midi();
  midi.name=title;
  midi.header.setTempo(bpm);
  for(const hand of ["left","right"] as const){
    const track=midi.addTrack();
    track.name=hand==="left"?"Left hand":"Right hand";
    track.channel=hand==="left"?0:1;
    for(const note of notes){
      if(note.hand===hand)track.addNote({midi:note.pitch,time:note.start,duration:note.end-note.start,velocity:note.velocity/127});
    }
  }
  const url=URL.createObjectURL(new Blob([new Uint8Array(midi.toArray())],{type:"audio/midi"}));
  const link=document.createElement("a");
  link.href=url;
  link.download=(title.replace(/[^\p{L}\p{N} _-]/gu,"")||"keyflow")+".mid";
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
