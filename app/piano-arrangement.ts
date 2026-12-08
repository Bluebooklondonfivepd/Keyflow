import type {Note} from "./music";

const harmonics=new Set([12,19,24,28,31,36]);
const duration=(note:Note)=>note.end-note.start;

export function cleanPianoNotes(input:Note[]):Note[]{
  const notes=[...input].sort((a,b)=>a.start-b.start||a.pitch-b.pitch);
  const dynamics=notes.map(note=>note.velocity).sort((a,b)=>a-b);
  const typicalVelocity=dynamics[Math.floor(dynamics.length*.65)]??0;
  const lastPitch=new Map<number,Note>();
  const clean:Note[]=[];
  let neighborhoodStart=0;

  for(const note of notes){
    while(notes[neighborhoodStart].start<note.start-.075)neighborhoodStart++;
    let strongest=note.velocity;
    let weakHarmonic=false;
    for(let i=neighborhoodStart;i<notes.length&&notes[i].start<=note.start+.075;i++){
      const other=notes[i];
      strongest=Math.max(strongest,other.velocity);
      if(!harmonics.has(note.pitch-other.pitch)||Math.abs(note.start-other.start)>.055)continue;
      const relativeVolume=note.velocity/other.velocity;
      if(relativeVolume<=.44||(relativeVolume<=.62&&duration(note)<duration(other)*.68)){
        weakHarmonic=true;
      }
    }

    const previous=lastPitch.get(note.pitch);
    const weakRepeat=previous&&note.velocity<previous.velocity*.76&&(
      note.start<=previous.end+.045&&duration(note)<.2&&strongest>note.velocity*1.22
      ||note.start<=previous.end+.22&&duration(note)<.14
    );
    const shortNoise=duration(note)<.095&&note.velocity<Math.max(typicalVelocity*.61,strongest*.62);
    if(weakHarmonic||weakRepeat||shortNoise)continue;

    // End an overlapping voice at a clear re-attack so playback and MIDI agree.
    if(previous&&previous.end>note.start&&previous.start<note.start)previous.end=note.start;
    const playable={...note};
    lastPitch.set(note.pitch,playable);
    clean.push(playable);
  }

  // Keep the outer voices and strongest inner tones in unusually dense attacks.
  const result:Note[]=[];
  for(let start=0;start<clean.length;){
    let end=start+1;
    while(end<clean.length&&clean[end].start-clean[start].start<=.04)end++;
    const chord=clean.slice(start,end);
    for(const hand of ["left","right"] as const){
      const handNotes=chord.filter(note=>note.hand===hand).sort((a,b)=>a.pitch-b.pitch);
      if(handNotes.length<=4)result.push(...handNotes);
      else{
        const outer=hand==="left"?handNotes.shift()!:handNotes.pop()!;
        result.push(outer,...handNotes.sort((a,b)=>b.velocity-a.velocity).slice(0,3));
      }
    }
    start=end;
  }
  return result.sort((a,b)=>a.start-b.start||a.pitch-b.pitch);
}
