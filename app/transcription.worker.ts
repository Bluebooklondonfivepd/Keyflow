import {noteFramesToTime,outputToNotesPoly} from "@spotify/basic-pitch/esm/toMidi";
import type {InferenceSession,Tensor} from "onnxruntime-web";
import type {Note,Score} from "./music";

const sampleRate=22050;
const frameHop=256;
const overlapFrames=30;
const halfOverlap=overlapFrames/2;
const modelSamples=sampleRate*2-frameHop;
const modelHop=modelSamples-overlapFrames*frameHop;
const windowSamples=sampleRate*30;
const padding=Math.floor(sampleRate/2);
const pitches="StatefulPartitionedCall:1";
const onsets="StatefulPartitionedCall:2";

async function detectWindow(model:InferenceSession,TensorType:typeof Tensor,samples:Float32Array,update:(progress:number)=>void){
  // Basic Pitch pads the beginning, overlaps windows, and discards their edge frames.
  const padded=new Float32Array(halfOverlap*frameHop+samples.length);
  padded.set(samples,halfOverlap*frameHop);
  const noteFrames:number[][]=[],onsetFrames:number[][]=[];
  const frameCount=Math.floor(samples.length*Math.floor(sampleRate/frameHop)/sampleRate);
  for(let offset=0;offset<padded.length&&noteFrames.length<frameCount;offset+=modelHop){
    const input=new Float32Array(modelSamples);
    input.set(padded.subarray(offset,offset+modelSamples));
    const result=await model.run({[model.inputNames[0]]:new TensorType("float32",input,[1,modelSamples,1])},[pitches,onsets]);
    const notes=result[pitches];
    const starts=result[onsets];
    const [,frames,bins]=notes.dims;
    for(let frame=halfOverlap;frame<frames-halfOverlap&&noteFrames.length<frameCount;frame++){
      noteFrames.push(Array.from((notes.data as Float32Array).subarray(frame*bins,(frame+1)*bins)));
      onsetFrames.push(Array.from((starts.data as Float32Array).subarray(frame*bins,(frame+1)*bins)));
    }
    update(noteFrames.length/frameCount);
  }
  return noteFramesToTime(outputToNotesPoly(noteFrames,onsetFrames));
}

self.onmessage=async ({data}:{data:Float32Array})=>{
  try{
    const runtimeUrl=new URL("/models/onnx/ort.wasm.min.mjs",self.location.origin).href;
    const {env,InferenceSession,Tensor}:typeof import("onnxruntime-web")=await import(/* webpackIgnore: true */ runtimeUrl);
    env.wasm.numThreads=1;
    env.wasm.wasmPaths=new URL("/models/onnx/",self.location.origin).href;
    const model=await InferenceSession.create(new URL("/models/basic-pitch/nmp.onnx",self.location.origin).href,{executionProviders:["wasm"]});
    const notes:Note[]=[];
    try{
      for(let start=0;start<data.length;start+=windowSamples){
        const end=Math.min(data.length,start+windowSamples);
        const offset=Math.max(0,start-padding);
        const events=await detectWindow(model,Tensor,data.subarray(offset,Math.min(data.length,end+padding)),progress=>{
          self.postMessage({progress:Math.round(100*(start+(end-start)*progress)/data.length)});
        });
        for(const event of events){
          const onset=offset/sampleRate+event.startTimeSeconds;
          const release=Math.min(data.length/sampleRate,onset+event.durationSeconds);
          const pitch=event.pitchMidi;
          if(onset<start/sampleRate||onset>=end/sampleRate||release<=onset||pitch<21||pitch>108)continue;
          notes.push({start:onset,end:release,pitch,velocity:Math.max(1,Math.min(127,Math.round(event.amplitude*127))),hand:pitch<60?"left":"right"});
        }
      }
    }finally{
      await model.release();
    }
    if(!notes.length)throw Error("Basic Pitch didn’t detect any piano-range notes in this recording.");
    notes.sort((a,b)=>a.start-b.start||a.pitch-b.pitch);
    const score:Score={notes,bpm:120,key:"Key not analyzed",duration:data.length/sampleRate,source:"browser"};
    self.postMessage({score});
  }catch(error){
    self.postMessage({error:error instanceof Error?error.message:"The browser could not transcribe this file."});
  }
};
