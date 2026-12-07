import contextlib
import base64
import binascii
import io
import math
import os
import subprocess
import tempfile
from functools import lru_cache
from pathlib import Path

PIANO_PROGRAMS = {"Grand Piano": 0, "Concert Grand": 0, "Soft Piano": 0,
                  "Bright Piano": 1, "Electric Piano": 4, "Cinematic Piano": 0}
SAMPLE_RATE = 44100

def ffmpeg(*args):
    outcome = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
                              "-y", *map(str, args)], capture_output=True, timeout=240)
    if outcome.returncode:
        raise ValueError("FFmpeg could not decode or encode this media.")

@lru_cache(maxsize=1)
def pitch_model():
    import onnxruntime as ort
    from basic_pitch import FilenameSuffix, build_icassp_2022_model_path
    from basic_pitch.inference import Model

    class OnnxPitchModel(Model):
        def __init__(self):
            options = ort.SessionOptions()
            options.intra_op_num_threads = int(os.getenv("KEYFLOW_MODEL_THREADS", "2"))
            options.inter_op_num_threads = 1
            self.model_type = Model.MODEL_TYPES.ONNX
            self.model = ort.InferenceSession(
                str(build_icassp_2022_model_path(FilenameSuffix.onnx)),
                sess_options=options,
                providers=["CPUExecutionProvider"],
            )

    return OnnxPitchModel()

def transcribe(source, destination, progress):
    progress(6, "Decoding audio")
    import librosa
    import numpy as np
    from basic_pitch.inference import predict

    decoded = destination / "analysis.wav"
    try:
        ffmpeg("-i", source, "-vn", "-t", "901", "-ac", "1", "-ar", "22050", decoded)
        y, sr = librosa.load(decoded, sr=22050)
        length = len(y) / sr
        if not 0.15 <= length <= 900:
            raise ValueError("Upload a recording between 0.15 seconds and 15 minutes.")
        progress(15, "Detecting notes with Basic Pitch")
        model = pitch_model()
        notes = []
        # Bounded windows keep memory usage independent of recording length.
        window = 40
        for start in range(0, math.ceil(length), window):
            end = min(length, start + window)
            offset = max(0, start - 0.5)
            clip = destination / "clip.wav"
            ffmpeg("-ss", offset, "-i", decoded, "-t", end - offset + 0.5, clip)
            _, _, events = predict(clip, model, minimum_frequency=27.5, maximum_frequency=4186.01)
            for onset, release, pitch, amplitude, _ in events:
                onset += offset
                if start <= onset < end and 21 <= pitch <= 108 and release + offset > onset:
                    notes.append({"start": round(onset, 4), "end": round(min(length, release + offset), 4),
                                  "pitch": int(pitch), "velocity": int(np.clip(amplitude * 127, 1, 127)),
                                  "hand": "left" if pitch < 60 else "right"})
            progress(15 + int(53 * end / length), "Detecting notes with Basic Pitch")
        if not notes:
            raise ValueError("Basic Pitch found no piano-range notes in this recording.")
        progress(72, "Estimating tempo, key and chord progression")
        tempo, beats = librosa.beat.beat_track(y=y, sr=sr)
        chroma = librosa.feature.chroma_stft(y=y, sr=sr)
        labels = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"]
        major = np.array([6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88])
        minor = np.array([6.33,2.68,3.52,5.38,2.60,3.53,2.54,4.75,3.98,2.69,3.34,3.17])
        profile = chroma.mean(axis=1)
        keys = [(float(np.dot(profile, np.roll(scale / scale.sum(), root))), labels[root] + mode)
                for root in range(12) for mode, scale in ((" major", major), (" minor", minor))]
        chords = []
        markers = list(beats[::4]) or [0]
        for index, beat in enumerate(markers):
            following = markers[index+1] if index+1 < len(markers) else chroma.shape[1]
            segment = chroma[:, beat:max(beat+1, following)].mean(axis=1)
            scored = [(sum(segment[(root + interval) % 12] for interval in (0, third, 7)), labels[root] + quality)
                      for root in range(12) for quality, third in (("", 4), ("m", 3))]
            chords.append({"time":float(librosa.frames_to_time(beat, sr=sr)), "chord":max(scored)[1]})
        progress(93, "Saving detected notes and hand assignments")
        return {"notes": sorted(notes, key=lambda n:(n["start"], n["pitch"])),
                "bpm":round(float(np.asarray(tempo).reshape(-1)[0]) or 120, 1),
                "key":max(keys)[1], "chords":chords, "duration":length}
    finally:
        decoded.unlink(missing_ok=True)
        (destination / "clip.wav").unlink(missing_ok=True)
        source.unlink(missing_ok=True)

def midi_file(notes, bpm, program, path):
    import pretty_midi
    midi = pretty_midi.PrettyMIDI(initial_tempo=bpm)
    for hand, name in (("left","Left hand"), ("right","Right hand")):
        track = pretty_midi.Instrument(program, name=name)
        track.notes = [pretty_midi.Note(n["velocity"], n["pitch"], n["start"], n["end"]) for n in notes if n["hand"] == hand]
        midi.instruments.append(track)
    midi.write(str(path))

def render_audio(notes, instrument, path, progress):
    import fluidsynth
    import numpy as np
    import wave
    font = os.environ.get("SOUNDFONT", "/usr/share/sounds/sf2/default-GM.sf2")
    if not Path(font).is_file():
        raise ValueError("Configure a licensed piano SoundFont using SOUNDFONT.")
    synth = fluidsynth.Synth(gain=0.7, samplerate=SAMPLE_RATE)
    try:
        sample_bank = synth.sfload(font)
        if sample_bank < 0:
            raise ValueError("The configured SoundFont could not be loaded.")
        for channel in (0, 1):
            synth.program_select(channel, sample_bank, 0, PIANO_PROGRAMS[instrument])
            if instrument == "Soft Piano":
                synth.cc(channel, 7, 80)
            if instrument == "Cinematic Piano":
                synth.cc(channel, 91, 110)
            if instrument == "Concert Grand":
                synth.cc(channel, 91, 65)
        timeline = []
        for n in notes:
            channel = int(n["hand"] == "right")
            timeline.append((round(n["start"] * SAMPLE_RATE), 1, channel, n["pitch"], n["velocity"]))
            timeline.append((round(n["end"] * SAMPLE_RATE), 0, channel, n["pitch"], 0))
        timeline.sort()
        finish = timeline[-1][0] + int(SAMPLE_RATE * 1.5)
        previous = 0
        with wave.open(str(path), "wb") as output:
            output.setparams((2, 2, SAMPLE_RATE, 0, "NONE", "not compressed"))
            def samples(count):
                while count > 0:
                    chunk = min(count, SAMPLE_RATE)
                    data = np.asarray(synth.get_samples(chunk), dtype="<i2")
                    output.writeframesraw(data.tobytes())
                    count -= chunk
            active = {}
            for frame, on, channel, pitch, velocity in timeline:
                samples(frame - previous)
                previous = frame
                voice = (channel, pitch)
                if on:
                    active[voice] = active.get(voice, 0) + 1
                    synth.noteon(channel, pitch, velocity)
                else:
                    active[voice] = max(0, active.get(voice, 1) - 1)
                    if not active[voice]:
                        synth.noteoff(channel, pitch)
            samples(finish - previous)
        return finish / SAMPLE_RATE
    finally:
        synth.delete()

def render_video(notes, audio, duration, settings, target, progress):
    from PIL import Image, ImageDraw, ImageFont, ImageOps
    size = settings["resolution"]
    aspect = settings["aspect"]
    width, height = {"16:9": (size*16//9, size), "9:16": (size, size*16//9),
                     "1:1": (size, size)}[aspect]
    width += width % 2
    height += height % 2
    fps = 30
    low, high = (48, 84) if settings["zoomed"] else (21, 108)
    black = {1, 3, 6, 8, 10}
    white = [p for p in range(low, high + 1) if p % 12 not in black]
    unit = width / len(white)
    positions = {p:(i*unit, unit) for i,p in enumerate(white)}
    positions.update({p:(positions[p-1][0] + unit * .68, unit*.64) for p in range(low, high+1)
                      if p%12 in black and p-1 in positions})
    key_y = int(height*.88)
    colors = {"left":settings["left"], "right":settings["right"]}
    base = Image.new("RGB",(width,height),"#08090e")
    bg = ImageDraw.Draw(base)
    if settings["theme"] == "gradient":
        for y in range(key_y):
            shade = y / key_y
            bg.line((0,y,width,y), fill=(int(15+shade*14),int(12+shade*7),int(31+shade*29)))
    if settings["theme"] == "classic":
        bg.rectangle((0,0,width,key_y),fill="#101020")
    if settings["theme"] == "custom":
        try:
            raw = base64.b64decode(settings["background"].partition(",")[2],validate=True)
            with Image.open(io.BytesIO(raw),formats=["JPEG"]) as custom:
                if custom.width * custom.height > 1440 * 1440:
                    raise ValueError("The background image exceeds the supported dimensions.")
                fitted = ImageOps.fit(custom.convert("RGB"),(width,key_y))
                base.paste(Image.blend(fitted,Image.new("RGB",fitted.size,"#0b0919"),.66),(0,0))
        except (OSError,binascii.Error,Image.DecompressionBombError):
            raise ValueError("Choose a valid custom background image.")
    for p in white:
        if p%12 == 0:
            x = positions[p][0]
            bg.line((x,0,x,key_y),fill="#2b2540")
    font_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
    try:
        title_font = ImageFont.truetype(font_path, max(20,width//36))
        label_font = ImageFont.truetype(font_path, max(10, int(unit*.26)))
    except OSError:
        title_font = label_font = ImageFont.load_default()
    if settings["title"]:
        bg.text((width*.035,height*.055), settings["title"],fill="#eeeeff",font=title_font)
    if settings["artist"]:
        bg.text((width*.035,height*.105), settings["artist"], fill="#dbd2ec", font=label_font)
    if settings["branding"]:
        bg.text((width*.035,height*.135), "KeyFlow AI",fill="#a393c4",font=label_font)
    command = ["ffmpeg","-y","-hide_banner","-loglevel","error","-f","rawvideo","-pix_fmt","rgb24",
               "-video_size",f"{width}x{height}","-framerate",str(fps),"-i","pipe:0"]
    if audio:
        command += ["-i",str(audio),"-map","0:v","-map","1:a","-c:a","aac","-b:a","256k"]
    command += ["-c:v","libx264","-preset","veryfast","-crf","18","-pix_fmt","yuv420p","-movflags","+faststart",str(target)]
    visible = sorted((n for n in notes if n["pitch"] in positions), key=lambda n:n["start"])
    next_note = 0
    active = []
    speed = key_y / settings["lead"]
    total = math.ceil(duration * fps)
    with tempfile.TemporaryFile() as errors, subprocess.Popen(command, stdin=subprocess.PIPE,stderr=errors) as encoder:
        try:
            for frame in range(total):
                t = frame/fps
                if frame % fps == 0:
                    progress(25+int(68*frame/total), f"Rendering frame {frame:,} of {total:,}")
                while next_note < len(visible) and visible[next_note]["start"] <= t + settings["lead"]:
                    active.append(visible[next_note])
                    next_note += 1
                active = [n for n in active if n["end"] >= t]
                picture = base.copy()
                draw = ImageDraw.Draw(picture)
                down = {}
                for n in active:
                    x, w = positions[n["pitch"]]
                    bottom = min(key_y,key_y-(n["start"]-t)*speed)
                    top = max(0,key_y-(n["end"]-t)*speed)
                    if bottom >= top:
                        draw.rounded_rectangle((x+1,top,max(x+2,x+w-1),bottom),radius=max(1,int(w*.13)),fill=colors[n["hand"]])
                        if settings["labels"] and bottom - top > 18:
                            draw.text((x+2,top+2),str(n["pitch"]),fill="#ffffff",font=label_font)
                    if n["start"] <= t:
                        down[n["pitch"]] = colors[n["hand"]]
                draw.line((0,key_y,width,key_y),fill="#b68cff",width=3)
                for p in white + [p for p in positions if p not in white]:
                    x,w = positions[p]
                    is_black = p not in white
                    bottom = key_y + (height-key_y)*(.63 if is_black else 1)
                    draw.rectangle((x,key_y+3,x+w-1,bottom),fill=down.get(p,"#201f29" if is_black else "#e9e7f1"),outline="#1a1726")
                encoder.stdin.write(picture.tobytes())
            encoder.stdin.close()
            if encoder.wait(timeout=120):
                raise ValueError("The video encoder did not complete successfully.")
        except BaseException:
            with contextlib.suppress(Exception):
                encoder.kill()
                encoder.wait()
            raise
