(() => {
    "use strict";

    const assetRoot = new URL(".", document.currentScript.src);
    const runsFromFile = assetRoot.protocol === "file:";
    const noteNames = ["C", "Cs", "D", "Ds", "E", "F", "Fs", "G", "Gs", "A", "As", "B"];
    const maxDecodedSounds = 24;
    const maxKeyVoices = 4;
    // Reserve headroom for four voices without changing the level of notes already playing.
    const keyVoiceGain = 0.24;
    const decodedSounds = new Map();
    const loadingSounds = new Map();
    const loadingBanks = new Map();
    const keyVoices = new Set();

    let context;
    let output;
    let volume = 1;
    let activePlayback;
    let playbackGeneration = 0;

    async function unlock() {
        if (!context) {
            context = new AudioContext();
            output = context.createGain();
            output.gain.value = volume;
            output.connect(context.destination);
        }
        if (isRunning()) return;

        // Some mobile browsers leave resume pending during audio interruptions.
        let timeout;
        try {
            await Promise.race([
                context.resume(),
                new Promise((_, reject) => {
                    timeout = setTimeout(() => reject(new Error("Audio did not resume")), 3000);
                })
            ]);
        } finally {
            clearTimeout(timeout);
        }
        if (!isRunning()) throw new Error("Audio is unavailable");
    }

    function isRunning() {
        return context?.state === "running";
    }

    function setVolume(value) {
        volume = Math.min(1, Math.max(0, value));
        if (output) {
            const now = context.currentTime;
            output.gain.cancelScheduledValues(now);
            output.gain.setTargetAtTime(volume, now, 0.01);
        }
    }

    function stop() {
        playbackGeneration += 1;
        if (!context) return;
        const now = context.currentTime;
        for (const voice of keyVoices) releaseKey(voice, now);
        if (!activePlayback) return;

        const { gain, sources, stepTimers } = activePlayback;
        activePlayback = undefined;
        for (const timer of stepTimers) clearTimeout(timer);
        gain.gain.setTargetAtTime(0, now, 0.004);
        for (const source of sources) {
            source.stop(now + 0.018);
        }
    }

    function releaseKey(voice, now) {
        if (voice.released) return now;
        voice.released = true;
        if (voice.startTime > now) {
            voice.source.stop(now);
            return voice.startTime;
        }
        const endTime = now + 0.018;
        voice.gain.gain.setTargetAtTime(0, now, 0.004);
        voice.source.stop(endTime);
        return endTime;
    }

    function loadLocalBank(group) {
        if (window.EarAudioBank?.[group]) {
            return Promise.resolve(window.EarAudioBank[group]);
        }
        if (!loadingBanks.has(group)) {
            // Local audio files cannot be fetched for decoding under file://. A sibling
            // classic script can supply their bytes without a server or setup.
            const script = document.createElement("script");
            script.src = new URL(`audio-bank/${group}.js`, assetRoot);
            const loading = new Promise((resolve, reject) => {
                script.onload = () => {
                    const bank = window.EarAudioBank?.[group];
                    if (bank) resolve(bank);
                    else reject(new Error(`Missing sound bank: ${group}`));
                };
                script.onerror = () => reject(new Error(`Could not open sound bank: ${group}`));
                document.head.append(script);
            }).finally(() => {
                script.remove();
                loadingBanks.delete(group);
            });
            loadingBanks.set(group, loading);
        }
        return loadingBanks.get(group);
    }

    async function readSound({ directory, file, group }) {
        if (runsFromFile) {
            const bank = await loadLocalBank(group);
            const encoded = bank[file];
            if (!encoded) throw new Error(`Missing sound: ${file}`);
            return Uint8Array.from(atob(encoded), character => character.charCodeAt(0)).buffer;
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 12000);
        try {
            const response = await fetch(new URL(`${directory}/${file}`, assetRoot), { signal: controller.signal });
            if (!response.ok) throw new Error(`Could not load sound: ${file} (${response.status})`);
            return await response.arrayBuffer();
        } finally {
            clearTimeout(timeout);
        }
    }

    function getBuffer(sound) {
        const key = `${sound.directory}/${sound.file}`;
        if (decodedSounds.has(key)) {
            const buffer = decodedSounds.get(key);
            decodedSounds.delete(key);
            decodedSounds.set(key, buffer);
            return Promise.resolve(buffer);
        }
        if (!loadingSounds.has(key)) {
            const loading = readSound(sound)
                .then(bytes => context.decodeAudioData(bytes))
                .then(buffer => {
                    decodedSounds.set(key, buffer);
                    if (decodedSounds.size > maxDecodedSounds) {
                        decodedSounds.delete(decodedSounds.keys().next().value);
                    }
                    return buffer;
                })
                .finally(() => loadingSounds.delete(key));
            loadingSounds.set(key, loading);
        }
        return loadingSounds.get(key);
    }

    async function loadBuffers(sounds, generation) {
        try {
            await unlock();
            if (generation !== playbackGeneration) return undefined;
            return await Promise.all(sounds.map(getBuffer));
        } catch (error) {
            if (generation === playbackGeneration) throw error;
            return undefined;
        }
    }

    function makeRecordChime() {
        const frequencies = [523.25, 659.25, 783.99, 1046.5];
        const noteDuration = 0.26;
        const spacing = 0.075;
        const rate = context.sampleRate;
        const length = Math.ceil(((frequencies.length - 1) * spacing + noteDuration) * rate);
        const buffer = context.createBuffer(1, length, rate);
        const outputSamples = buffer.getChannelData(0);
        frequencies.forEach((frequency, index) => {
            const offset = Math.floor(index * spacing * rate);
            for (let frame = 0; frame < Math.floor(noteDuration * rate); frame++) {
                const time = frame / rate;
                const phase = 2 * Math.PI * frequency * time;
                const envelope = Math.min(1, time / 0.008) * (1 - time / noteDuration) ** 2;
                outputSamples[offset + frame] += envelope *
                    (0.18 * Math.sin(phase) + 0.06 * Math.sin(2.01 * phase));
            }
        });
        return buffer;
    }

    async function playSounds(sounds, { onStep, recordChime = false } = {}) {
        stop();
        const generation = playbackGeneration;
        const buffers = await loadBuffers(sounds, generation);
        if (!buffers || generation !== playbackGeneration) return false;

        const sequential = Boolean(onStep) && buffers.length > 1;
        const gain = context.createGain();
        gain.gain.value = sequential ? 0.7 : 1 / Math.max(1, buffers.length);
        gain.connect(output);
        const chordOutput = sequential ? context.createGain() : gain;
        if (sequential) {
            chordOutput.gain.value = 1 / buffers.length;
            chordOutput.connect(gain);
        }
        const sources = new Set();
        const stepTimers = [];
        const playback = { gain, sources, stepTimers };
        activePlayback = playback;
        const startTime = context.currentTime + 0.025;

        function scheduleVoice(buffer, at, destination) {
            const source = context.createBufferSource();
            source.buffer = buffer;
            source.connect(destination);
            sources.add(source);
            source.onended = () => {
                source.disconnect();
                sources.delete(source);
                if (sources.size === 0) {
                    if (sequential) chordOutput.disconnect();
                    gain.disconnect();
                    if (activePlayback === playback) activePlayback = undefined;
                }
            };
            source.start(at);
        }

        function scheduleStep(at, index) {
            stepTimers.push(setTimeout(() => {
                if (activePlayback === playback) onStep(index);
            }, Math.max(0, (at - context.currentTime) * 1000)));
        }

        // Schedule the whole solution on the audio clock, so the notes can ring
        // through subsequent onsets without a gap from loading or UI timers.
        if (sequential) {
            buffers.forEach((buffer, index) => {
                const at = startTime + index;
                scheduleVoice(buffer, at, gain);
                scheduleStep(at, index);
            });
        }
        let chordTime = sequential ? startTime + buffers.length : startTime;
        if (recordChime) {
            const chime = makeRecordChime();
            scheduleVoice(chime, startTime, gain);
            chordTime += chime.duration;
        }
        for (const buffer of buffers) scheduleVoice(buffer, chordTime, chordOutput);
        if (onStep) scheduleStep(chordTime, null);
        return true;
    }

    function sampleSound({ name, octave }) {
        const semitone = noteNames.indexOf(name);
        const index = 4 + octave * 12 + semitone;
        if (semitone < 0 || !Number.isInteger(octave) || index < 1 || index > 88) {
            throw new RangeError(`Unknown piano note: ${name}${octave}`);
        }
        return {
            directory: "samples",
            file: `${index}_${name}${octave}.mp3`,
            group: `octave-${octave}`,
        };
    }

    async function playKey(note) {
        const generation = playbackGeneration;
        const buffers = await loadBuffers([sampleSound(note)], generation);
        if (!buffers || generation !== playbackGeneration) return false;

        const now = context.currentTime;
        const playing = [...keyVoices].filter(voice => !voice.released);
        const availableAt = playing.length >= maxKeyVoices ? releaseKey(playing[0], now) : now;

        const gain = context.createGain();
        gain.gain.value = keyVoiceGain;
        gain.connect(output);
        const source = context.createBufferSource();
        source.buffer = buffers[0];
        source.connect(gain);
        const startTime = Math.max(now + 0.012, availableAt);
        const voice = { source, gain, startTime, released: false };
        keyVoices.add(voice);
        source.onended = () => {
            source.disconnect();
            gain.disconnect();
            keyVoices.delete(voice);
        };
        source.start(startTime);
        return true;
    }

    async function play(notes) {
        if (!Array.isArray(notes) || notes.length < 1 || notes.length > 4) {
            throw new RangeError("Playback requires one to four notes");
        }
        return playSounds(notes.map(sampleSound));
    }

    function playSolution(notes, onStep) {
        const ordered = [...notes].sort((a, b) => a.octave - b.octave ||
            noteNames.indexOf(a.name) - noteNames.indexOf(b.name));
        return playSounds(ordered.map(sampleSound), {
            onStep: index => onStep(index === null ? null : ordered[index])
        });
    }

    function playRecord() {
        return playSounds([], { recordChime: true });
    }

    async function playReward(milestone, newRecord = false) {
        if (milestone !== 50 && milestone !== 100) {
            throw new RangeError(`Unknown reward: ${milestone}`);
        }
        return playSounds([{
            directory: "sounds",
            file: `reward-${milestone}.wav`,
            group: "rewards",
        }], { recordChime: newRecord });
    }

    window.EarAudio = Object.freeze({ play, playKey, playReward, playRecord, playSolution, stop, setVolume, unlock, isRunning });
})();
