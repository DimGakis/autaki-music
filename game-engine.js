(function () {
    'use strict';

    const noteNames = Object.freeze({
        C: 'Ντο', Cs: 'Ντο♯', D: 'Ρε', Ds: 'Ρε♯', E: 'Μι', F: 'Φα',
        Fs: 'Φα♯', G: 'Σολ', Gs: 'Σολ♯', A: 'Λα', As: 'Λα♯', B: 'Σι'
    });
    const noteOrder = Object.freeze(Object.keys(noteNames));
    const modes = Object.freeze([
        Object.freeze({ id: 'rabbit', name: 'Αφτάκι Κουνελάκι', count: 1 }),
        Object.freeze({ id: 'baby-elephant', name: 'Αφτάκι Baby Ελεφαντάκι', count: 2 }),
        Object.freeze({ id: 'elephant', name: 'Αφτάκι Ελεφαντάκι', count: 3, prerequisite: 'baby-elephant' }),
        Object.freeze({ id: 'bat', name: 'Αφτάκι Νυχτεριδάκι', count: 4, prerequisite: 'elephant' })
    ]);
    const defaultSettings = Object.freeze({
        octaveStart: 2, octaveEnd: 5, preferredNotes: Object.freeze(['Gs', 'As']), bias: 10
    });
    const storageKey = 'autaki.progress.v1';
    const unlockStreak = 100;
    const samples = [...Array(88)].map((_, offset) => {
        const pitch = offset - 3;
        return Object.freeze({
            index: offset + 1,
            name: noteOrder[(pitch % 12 + 12) % 12],
            octave: Math.floor(pitch / 12)
        });
    });

    function sample(name, octave) {
        const pitchClass = noteOrder.indexOf(name);
        if (pitchClass === -1 || !Number.isInteger(octave)) return undefined;
        return samples[octave * 12 + pitchClass + 3];
    }

    const challengeIntervals = [
        Array.from({ length: 11 }, (_, index) => [0, index + 1]),
        [[0, 4, 7], [0, 3, 7], [0, 3, 6], [0, 4, 8], [0, 2, 7], [0, 5, 7]],
        [[0, 4, 7, 11], [0, 4, 7, 10], [0, 3, 7, 10], [0, 3, 6, 10], [0, 3, 6, 9], [0, 4, 7, 14]]
    ];
    const challengeVoicings = challengeIntervals.map(shapes => shapes.flatMap(shape => {
        const intervals = Object.freeze(shape);
        return Array.from({ length: 12 }, (_, root) => root + 36).flatMap(root => {
            const harmony = Object.freeze({ root: samples[root + 3], intervals });
            return intervals.map(bassInterval => {
                const notes = intervals.map(interval => {
                    const distanceToBass = bassInterval - interval;
                    const octavesUp = distanceToBass > 0 ? Math.floor(distanceToBass / 12) + 1 : 0;
                    const pitch = root + interval + octavesUp * 12;
                    return samples[pitch + 3];
                }).sort(byPitch);
                return Object.freeze({ notes: Object.freeze(notes), harmony });
            });
        });
    }));

    function byPitch(left, right) {
        return left.index - right.index;
    }

    function answerKey(notes) {
        return notes.map(note => note.name).sort().join('/');
    }

    function randomItem(items) {
        return items[Math.floor(Math.random() * items.length)];
    }

    function savedValue(key) {
        try {
            return window.localStorage.getItem(key);
        } catch {
            return null;
        }
    }

    function saveProgress(progress) {
        try {
            window.localStorage.setItem(storageKey, JSON.stringify(progress));
        } catch {
            // The current game remains playable if storage is unavailable.
        }
    }

    function scoreRecord(value) {
        const best = Number(value?.best);
        const record = Number.isSafeInteger(best) && best >= 0 ? best : 0;
        return {
            best: record,
            box50: value?.box50 === true || record >= 50,
            box100: value?.box100 === true || record >= unlockStreak
        };
    }

    function progressRecords(value) {
        return Object.fromEntries(modes.map(({ id }) => [id, scoreRecord(value?.[id])]));
    }

    function savedProgress() {
        try {
            const saved = JSON.parse(savedValue(storageKey));
            if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
                return progressRecords(saved);
            }
        } catch {
            // Try the original game's keys if the replacement data cannot be read.
        }
        return null;
    }

    function initialProgress() {
        const existing = savedProgress();
        if (existing) return existing;

        const progress = progressRecords({
            rabbit: {
                best: savedValue('highScore'),
                box50: savedValue('box50Unlocked') === 'true',
                box100: savedValue('box100Unlocked') === 'true'
            }
        });
        saveProgress(progress);
        return progress;
    }

    function boundedInt(value, fallback, min, max) {
        return Number.isInteger(value) ? Math.max(min, Math.min(max, value)) : fallback;
    }

    function randomSingleNote(settings, previous) {
        const start = boundedInt(settings.octaveStart, defaultSettings.octaveStart, -1, 7);
        const end = boundedInt(settings.octaveEnd, defaultSettings.octaveEnd, -1, 7);
        const bias = boundedInt(settings.bias, defaultSettings.bias, 0, 100);
        const preferred = new Set(Array.isArray(settings.preferredNotes)
            ? settings.preferredNotes : defaultSettings.preferredNotes);
        let candidates = samples.filter(note =>
            note.octave >= Math.min(start, end) && note.octave <= Math.max(start, end)
        );
        const preferredCandidates = candidates.filter(note => preferred.has(note.name));
        if (bias === 100 && preferredCandidates.length) candidates = preferredCandidates;

        const differentNames = candidates.filter(note => note.name !== previous?.name);
        const differentPitches = candidates.filter(note => note.index !== previous?.index);
        if (differentNames.length) candidates = differentNames;
        else if (differentPitches.length) candidates = differentPitches;

        if (bias === 0 || bias === 100 || !preferredCandidates.length) return randomItem(candidates);
        const weighted = candidates.map(note => ({
            note,
            weight: preferred.has(note.name) ? 100 : 100 - bias
        }));
        let draw = Math.random() * weighted.reduce((sum, item) => sum + item.weight, 0);
        return weighted.find(item => (draw -= item.weight) < 0)?.note ?? weighted.at(-1).note;
    }

    class Session {
        #streaks = {};
        #previousRounds = {};
        #confirmed = [];

        constructor() {
            this.modeId = modes[0].id;
            this.progress = initialProgress();
            this.#clearRound();
        }

        get streak() {
            return this.#streaks[this.modeId] ?? 0;
        }

        get confirmed() {
            return [...this.#confirmed];
        }

        isLocked(modeId) {
            const prerequisite = modes.find(mode => mode.id === modeId)?.prerequisite;
            return Boolean(prerequisite && !this.progress[prerequisite].box100);
        }

        select(modeId) {
            if (this.modeId === modeId || this.isLocked(modeId) || !modes.some(mode => mode.id === modeId)) {
                return false;
            }
            this.modeId = modeId;
            this.#clearRound();
            return true;
        }

        restart() {
            this.#streaks[this.modeId] = 0;
            delete this.#previousRounds[this.modeId];
            this.#clearRound();
        }

        resetProgress() {
            this.progress = progressRecords();
            this.#streaks = {};
            this.#previousRounds = {};
            saveProgress(this.progress);
            if (this.isLocked(this.modeId)) this.modeId = modes[0].id;
            this.#clearRound();
        }

        next(settings = defaultSettings) {
            if (this.round && !this.answered) return this.round;

            const mode = modes.find(item => item.id === this.modeId);
            const previous = this.#previousRounds[this.modeId];
            this.#clearRound();
            if (mode.count === 1) {
                const note = randomSingleNote(settings ?? defaultSettings, previous?.notes[0]);
                this.round = Object.freeze({ notes: Object.freeze([note]) });
            } else {
                const previousKey = previous && answerKey(previous.notes);
                const choices = challengeVoicings[mode.count - 2];
                this.round = randomItem(choices.filter(choice => answerKey(choice.notes) !== previousKey));
            }

            this.#previousRounds[this.modeId] = this.round;
            return this.round;
        }

        submit(selection, { allowPartial = false } = {}) {
            if (!this.round || this.answered || typeof selection === 'string' ||
                typeof selection?.[Symbol.iterator] !== 'function') return null;

            const target = this.round.notes.map(note => note.name);
            const proposed = [...selection];
            const selected = new Set([...this.#confirmed, ...proposed]);
            if (!proposed.length || selected.size !== this.#confirmed.length + proposed.length ||
                selected.size > target.length || (!allowPartial && selected.size !== target.length) ||
                proposed.some(name => !noteOrder.includes(name))) {
                return null;
            }

            const matched = target.filter(name => selected.has(name));
            const missing = target.filter(name => !selected.has(name));
            const extras = [...selected].filter(name => !target.includes(name));
            const correct = extras.length === 0;
            const complete = !correct || missing.length === 0;
            const score = complete ? this.#scoreChallenge(correct) : null;
            const result = { correct, complete, matched, missing, extras,
                milestone: score?.milestone ?? null,
                recordMoment: score?.recordMoment ?? null
            };

            if (correct) this.#confirmed = [...matched];
            if (complete) this.answered = result;
            return result;
        }

        #clearRound() {
            this.round = null;
            this.answered = null;
            this.#confirmed = [];
        }

        #scoreChallenge(correct) {
            this.#streaks[this.modeId] = correct ? this.streak + 1 : 0;
            if (!correct) return null;

            const stored = savedProgress();
            if (stored) {
                for (const { id } of modes) {
                    this.progress[id].best = Math.max(this.progress[id].best, stored[id].best);
                    this.progress[id].box50 ||= stored[id].box50;
                    this.progress[id].box100 ||= stored[id].box100;
                }
            }

            const record = this.progress[this.modeId];
            const previousBest = record.best;
            const recordMoment = this.#recordMoment(previousBest);
            record.best = Math.max(record.best, this.streak);
            let milestone = null;
            if (this.streak === 50 && !record.box50) {
                record.box50 = true;
                milestone = 50;
            }
            if (this.streak === unlockStreak && !record.box100) {
                record.box100 = true;
                milestone = unlockStreak;
            }
            if (milestone || record.best !== previousBest) saveProgress(this.progress);
            return { milestone, recordMoment };
        }

        #recordMoment(previousBest) {
            const remaining = previousBest - this.streak;
            if (remaining < 0) return previousBest > 0 ? 'broken' : null;
            if (remaining === 0) return 'tied';
            if (remaining === 1) return 'one-away';
            if (remaining === 5) return 'five-away';
            return null;
        }
    }

    window.EarGame = Object.freeze({
        noteNames, noteOrder, modes, defaultSettings, sample, unlockStreak,
        createSession: () => new Session()
    });
}());
