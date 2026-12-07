"use client";
import {useMemo,useState} from "react";
import type {Note,Score} from "./music";
const black=new Set([1,3,6,8,10]);
const pitchName=(p:number)=>["C","C♯","D","E♭","E","F","F♯","G","A♭","A","B♭","B"][p%12]+(Math.floor(p/12)-1);
const scale=84,row=14;
export function Editor({score,time,onEdit,onSeek,onUndo,onRedo,canUndo,canRedo}:{score:Score;time:number;onEdit:(score:Score)=>void;onSeek:(time:number)=>void;onUndo:()=>void;onRedo:()=>void;canUndo:boolean;canRedo:boolean}){
  const [selected,setSelected]=useState<number|null>(null);
  const [track,setTrack]=useState<"left"|"right">("right");
  const [drag,setDrag]=useState<{index:number;x:number;y:number;start:number;pitch:number}|null>(null);
  const [ghost,setGhost]=useState<Note|null>(null);
  const range=useMemo(()=>{
    const pitches=score.notes.filter(n=>n.hand===track).map(n=>n.pitch);
    return {low:Math.max(21,Math.min(track==="left"?45:58,...pitches)-3),high:Math.min(108,Math.max(track==="left"?62:80,...pitches)+3)};
  },[score.notes,track]);
  const height=(range.high-range.low+1)*row;
  const width=Math.max(680,Math.ceil(score.duration+2)*scale);
  const current=selected!==null?score.notes[selected]:null;
  function commit(notes:Note[]){
    onEdit({...score,notes,duration:Math.max(1,notes.reduce((max,n)=>Math.max(n.end,max),0))});
  }
  function update(index:number,next:Note){commit(score.notes.map((n,i)=>i===index?next:n));}
  function add(start:number,pitch:number) {
    const at=Math.max(0,Math.round(start*8)/8);
    commit([...score.notes,{start:at,end:at+.5,velocity:86,pitch,hand:track}]);
    setSelected(score.notes.length);
  }
  function tempo(value:number){
    if(value<20||value>350||!Number.isFinite(value))return;
    const ratio=score.bpm/value;
    const maximum=score.notes.reduce((max,n)=>Math.max(n.end,max),0)*ratio;
    if(maximum>1100)return;
    onEdit({...score,bpm:value,duration:score.duration*ratio,notes:score.notes.map(n=>({...n,start:n.start*ratio,end:n.end*ratio})),chords:score.chords?.map(c=>({...c,time:c.time*ratio}))});
  }
  return <div className="roll">
    <div className="roll-actions"><div className="inline"><button className={"button secondary "+(track==="left"?"selected":"")} onClick={()=>{setTrack("left");setSelected(null);}}>Left hand</button><button className={"button secondary "+(track==="right"?"selected":"")} onClick={()=>{setTrack("right");setSelected(null);}}>Right hand</button></div>
    <div className="inline"><button className="button secondary" onClick={()=>add(time,track==="left"?48:60)}>Add note</button><button className="button secondary" disabled={!canUndo} onClick={()=>{setSelected(null);onUndo();}}>Undo</button><button className="button secondary" disabled={!canRedo} onClick={()=>{setSelected(null);onRedo();}}>Redo</button><label>Tempo (BPM)<input key={score.bpm} type="number" min="20" max="350" defaultValue={score.bpm} onBlur={e=>tempo(+e.target.value)} onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur();}}/></label></div></div>
    <div className="roll-scroll"><div className="roll-grid" style={{width:width+53,height:height+25}}>
      <div className="roll-ruler" style={{width}} onClick={e=>onSeek((e.clientX-e.currentTarget.getBoundingClientRect().left)/scale)}>{Array.from({length:Math.floor(width/scale)},(_,i)=><span key={i} style={{left:i*scale}}>{i}s</span>)}</div>
      <div className="roll-keys">{Array.from({length:range.high-range.low+1},(_,i)=><div key={i} className={black.has((range.high-i)%12)?"black":""}>{pitchName(range.high-i)}</div>)}</div>
      <div className="roll-notes" style={{width,height}} onDoubleClick={e=>{if(e.target!==e.currentTarget)return;const rect=e.currentTarget.getBoundingClientRect();add((e.clientX-rect.left)/scale,range.high-Math.floor((e.clientY-rect.top)/row));}}>
        <i className="roll-playhead" style={{left:time*scale}}/>
        {score.notes.map((original,index)=>{
          if(original.hand!==track)return null;
          const n=drag?.index===index&&ghost?ghost:original;
          return <button type="button" key={index} aria-label={pitchName(n.pitch)+" at "+n.start.toFixed(2)+" seconds"} className={"roll-note "+n.hand+(index===selected?" chosen":"")}
          style={{left:n.start*scale,top:(range.high-n.pitch)*row+1,width:Math.max(5,(n.end-n.start)*scale)}}
          onFocus={()=>setSelected(index)}
          onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setSelected(index);setDrag({index,x:e.clientX,y:e.clientY,start:n.start,pitch:n.pitch});}}
          onPointerMove={e=>{if(drag?.index!==index)return;const start=Math.min(1100,Math.max(0,Math.round((drag.start+(e.clientX-drag.x)/scale)*16)/16));setGhost({...original,start,end:Math.min(1101,start+original.end-original.start),pitch:Math.max(range.low,Math.min(range.high,drag.pitch-Math.round((e.clientY-drag.y)/row)))});}}
          onPointerUp={()=>{if(ghost&&(ghost.start!==original.start||ghost.pitch!==original.pitch))update(index,ghost);setDrag(null);setGhost(null);}}
          onPointerCancel={()=>{setDrag(null);setGhost(null);}}
          onKeyDown={e=>{if(e.key==="Delete"){commit(score.notes.filter((_,i)=>i!==index));setSelected(null);}}}/>;
        })}
      </div>
    </div></div>
    {current&&selected!==null&&<div className="roll-fields inline">
      <label>Pitch<input key={"pitch"+current.pitch} type="number" defaultValue={current.pitch} min="21" max="108" onBlur={e=>update(selected,{...current,pitch:Math.min(108,Math.max(21,+e.target.value))})}/></label>
      <label>Start (s)<input key={"start"+current.start} type="number" defaultValue={current.start} min="0" max="1100" step=".01" onBlur={e=>{const start=Math.min(1100,Math.max(0,+e.target.value));update(selected,{...current,start,end:Math.min(1101,start+current.end-current.start)});}}/></label>
      <label>Duration (s)<input key={"end"+current.end} type="number" defaultValue={+(current.end-current.start).toFixed(3)} min=".02" step=".01" onBlur={e=>update(selected,{...current,end:Math.min(1101,current.start+Math.max(.02,+e.target.value))})}/></label>
      <label>Velocity<input key={"vel"+current.velocity} type="number" defaultValue={current.velocity} min="1" max="127" onBlur={e=>update(selected,{...current,velocity:Math.min(127,Math.max(1,+e.target.value))})}/></label>
      <label>Hand<select value={current.hand} onChange={e=>{update(selected,{...current,hand:e.target.value as Note["hand"]});setTrack(e.target.value as Note["hand"]);}}><option value="left">Left</option><option value="right">Right</option></select></label>
      <button className="button secondary" onClick={()=>{commit(score.notes.filter((_,i)=>i!==selected));setSelected(null);}}>Delete note</button></div>}
    <p className="muted roll-tip">Double-click the grid to add a note. Drag notes to change pitch and timing. Click the ruler to seek.</p>
  </div>;
}
