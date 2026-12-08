import {cleanPianoNotes} from "./piano-arrangement";

export type Note = {pitch:number; start:number; end:number; velocity:number; hand:"left"|"right"};
export type Score = {notes:Note[]; bpm:number; key:string; duration:number; chords?:{time:number;chord:string}[]; source?:"browser"|"server"};
export type Settings = {instrument:string; aspect:string; resolution:number; left:string; right:string; theme:string; background:string; title:string; artist:string; branding:boolean; labels:boolean; zoomed:boolean; lead:number; silent:boolean};
export const defaults: Settings = {instrument:"Grand Piano",aspect:"16:9",resolution:1080,left:"#a777ff",right:"#35dcf1",theme:"gradient",background:"",title:"",artist:"",branding:true,labels:false,zoomed:false,lead:3.2,silent:false};
const progressions = [[45,52,57,60,64],[41,48,53,57,60],[48,55,60,64,67],[43,50,55,59,62]];
const motifs = [[72,76,79,76,74,72,69,67],[72,77,81,77,76,72,69,65],[76,79,84,79,76,74,72,67],[74,79,83,79,77,74,71,67]];
// Afterglow is an original sixteen-bar demo that ships with the app.
export const demo: Score = {bpm:96,key:"A minor",duration:40,notes:Array.from({length:16},(_,i)=>{
  const base=i*2.5;
  const chord=progressions[i%4];
  return [...chord.map((pitch,j):Note=>({pitch,start:base+j*.31,end:base+j*.31+.92,velocity:67+j*3,hand:j<3?"left":"right"})),
    ...motifs[i%4].map((pitch,j):Note=>({pitch,start:base+j*.3125,end:base+j*.3125+.25,velocity:85-j*2,hand:"right"}))];
}).flat().sort((a,b)=>a.start-b.start)};
export function arrange(notes:Note[], difficulty:string, hand:string) {
  const source=difficulty==="Piano"?cleanPianoNotes(notes):notes;
  const candidates=source.filter(n=>hand==="both"||n.hand===hand).sort((a,b)=>a.start-b.start);
  if (difficulty==="Original"||difficulty==="Piano") return candidates;
  const time = difficulty==="Beginner" ? .16 : difficulty==="Intermediate" ? .09 : .05;
  const limit = difficulty==="Beginner" ? 1 : difficulty==="Intermediate" ? 3 : 5;
  const buckets = new Map<string,Note[]>();
  for (const note of candidates) {
    const id=note.hand+Math.round(note.start/time);
    const group=buckets.get(id)||[];
    group.push(note);
    buckets.set(id,group);
  }
  return [...buckets.values()].flatMap(group=>group.sort((a,b)=>a.hand==="right"?b.pitch-a.pitch:a.pitch-b.pitch).slice(0,limit))
    .map(n=>difficulty==="Beginner"?{...n,start:n.start*1.2,end:n.end*1.2}:n).sort((a,b)=>a.start-b.start);
}
