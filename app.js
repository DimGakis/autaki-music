(() => {
    "use strict";

    const game = window.EarGame;
    const audio = window.EarAudio;
    const session = game.createSession();
    const byId = id => document.getElementById(id);
    const settingsKey = "autaki-desktop-settings-v2";
    const stageCards = new Map();
    const pianoKeys = new Map();
    const preferenceKeys = new Map();
    const rewardTiles = new Map();
    const keyTimers = new Map();
    const choice = new Set();
    const modes = new Map(game.modes.map(mode => [mode.id, mode]));
    const whiteNotes = ["C", "D", "E", "F", "G", "A", "B"];
    const blackPositions = new Map([["Cs", 1], ["Ds", 2], ["Fs", 4], ["Gs", 5], ["As", 6]]);
    const keyboardNotes = new Map([
        ["KeyA", "C"], ["KeyW", "Cs"], ["KeyS", "D"], ["KeyE", "Ds"],
        ["KeyD", "E"], ["KeyF", "F"], ["KeyT", "Fs"], ["KeyG", "G"],
        ["KeyY", "Gs"], ["KeyH", "A"], ["KeyU", "As"], ["KeyJ", "B"]
    ]);
    const noteShortcuts = new Map([...keyboardNotes].map(([key, note]) => [note, key.slice(-1)]));
    const stageTitles = ["Βρες την νότα", "Βρες τις δύο νότες", "Βρες τις τρεις νότες", "Βρες τις τέσσερις νότες"];
    const streakEncouragement = {
        5: "Πέντε σωστοί γύροι στη σειρά. Μπράβο!",
        15: "Είσαι ταλέντο!",
        30: "Τριάντα σωστοί γύροι στη σειρά. Έχεις βρει τον ρυθμό σου!",
        65: "Είσαι μεγάααλο ταλέντο!",
        125: "Με τέτοιο ρυθμό, μέχρι και το πιάνο χορεύει!"
    };
    const theoryEncouragement = {
        8: "Μπράβο, Μυρτώ! Ξεχώρισες τις νότες!",
        24: "Άκουσες καθαρά κάθε νότα!",
        76: "Τα αφτιά σου έπιασαν κάθε νότα, Μυρτώ!"
    };

    const listenButton = byId("listen");
    const submitButton = byId("submit");
    const reviewButton = byId("review");
    const freePlayButton = byId("free-play");
    const feedbackArea = byId("feedback-area");
    const feedback = byId("feedback");
    const theory = byId("theory");
    const encouragement = byId("encouragement");
    const rewardReveal = byId("reward-reveal");
    const settingsDialog = byId("settings");
    const resetDialog = byId("confirm-reset");
    const restartDialog = byId("confirm-restart");
    const restartButton = byId("restart");

    const settings = loadSettings();
    let freePlay = false;
    let heardRound = false;
    let loadingRound = false;
    let soundSequence = 0;
    let playingTimer;
    let solutionNotes = null;

    function numberInRange(value, fallback, min, max) {
        return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
    }

    function loadSettings() {
        let saved;
        let legacy = false;
        try {
            const current = window.localStorage.getItem(settingsKey);
            legacy = current === null;
            saved = JSON.parse(current ?? window.localStorage.getItem("autaki-desktop-settings-v1"));
        } catch {
            // Settings default when browser storage is unavailable.
        }
        const defaults = game.defaultSettings;
        const octaveStart = numberInRange(saved?.octaveStart, defaults.octaveStart, -1, 7);
        const octaveEnd = numberInRange(saved?.octaveEnd, defaults.octaveEnd, octaveStart, 7);
        const preferred = Array.isArray(saved?.preferredNotes)
            ? game.noteOrder.filter(note => saved.preferredNotes.includes(note))
            : [...defaults.preferredNotes];
        const wasDefaultBias = legacy && saved?.bias === 0 && preferred.length === 0;
        return {
            octaveStart,
            octaveEnd: Math.max(octaveStart, octaveEnd),
            preferredNotes: wasDefaultBias ? [...defaults.preferredNotes] : preferred,
            bias: wasDefaultBias ? defaults.bias : numberInRange(saved?.bias, defaults.bias, 0, 100),
            volume: legacy && saved?.volume === 70 ? 100 : numberInRange(saved?.volume, 100, 0, 100),
            preview: saved?.preview !== false,
            shortcuts: saved?.shortcuts !== false,
            allowPartial: saved?.allowPartial === true
        };
    }

    function saveSettings() {
        try {
            window.localStorage.setItem(settingsKey, JSON.stringify(settings));
        } catch {
            // Settings still apply during this visit.
        }
    }

    function make(tag, className, content) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (content !== undefined) element.textContent = content;
        return element;
    }

    function initStages() {
        for (const mode of game.modes) {
            const card = make("button", "stage-card");
            card.type = "button";
            card.dataset.stage = mode.id;
            const title = make("span", "stage-card-text");
            title.append(
                make("span", "stage-count", mode.count === 1 ? "1 νότα" : mode.count + " νότες"),
                make("span", "stage-name", mode.name)
            );
            const thumbnail = make("img", "stage-thumb");
            thumbnail.src = "icons/" + mode.id + "-music.png";
            thumbnail.alt = "";
            thumbnail.draggable = false;
            const lock = make("span", "stage-lock");
            const lockIcon = make("span", "lock-symbol");
            lockIcon.setAttribute("aria-hidden", "true");
            lock.append(lockIcon, make("span", "lock-label", "Κλειδωμένη"));
            lock.hidden = true;
            card.append(title, thumbnail, lock);
            card.addEventListener("click", () => selectStage(mode.id));
            stageCards.set(mode.id, { card, lock });
            byId("stages").append(card);
        }
    }

    function initPiano() {
        const piano = byId("piano");
        for (const note of [...whiteNotes, ...blackPositions.keys()]) {
            const key = make("button", "piano-key " + (blackPositions.has(note) ? "black-key" : "white-key"));
            key.type = "button";
            key.dataset.note = note;
            key.setAttribute("aria-label", game.noteNames[note]);
            key.append(make("span", "note-name", game.noteNames[note]), make("kbd", "", noteShortcuts.get(note)));
            if (blackPositions.has(note)) {
                key.style.setProperty("--position", (100 * blackPositions.get(note) / 7) + "%");
            }
            key.addEventListener("click", () => chooseNote(note));
            pianoKeys.set(note, key);
            piano.append(key);
        }

        // A browser click may only represent one finger. Play each touch in free
        // piano while preserving native tap behavior for challenge answers.
        const playedTouches = new Set();
        piano.addEventListener("touchstart", event => {
            if (!freePlay || !audio.isRunning()) return;
            for (const touch of Array.from(event.changedTouches)) {
                const key = touch.target.closest?.(".piano-key");
                if (!key) continue;
                playedTouches.add(touch.identifier);
                chooseNote(key.dataset.note);
            }
        }, { passive: true });
        piano.addEventListener("touchend", event => {
            let played = false;
            for (const touch of Array.from(event.changedTouches)) {
                if (playedTouches.delete(touch.identifier)) {
                    played = true;
                    continue;
                }
                if (!freePlay) continue;
                const key = touch.target.closest?.(".piano-key");
                const releasedOver = document.elementFromPoint(touch.clientX, touch.clientY);
                if (!key || key !== releasedOver?.closest(".piano-key")) continue;
                // The release also gives a suspended audio context a trusted tap.
                chooseNote(key.dataset.note);
                played = true;
            }
            if (played) event.preventDefault();
        }, { passive: false });
        piano.addEventListener("touchcancel", event => {
            for (const touch of Array.from(event.changedTouches)) playedTouches.delete(touch.identifier);
        });
    }

    function rewardImage(milestone) {
        return "icons/rewards/" + session.modeId + "-" + milestone + ".png";
    }

    function initRewards() {
        for (const milestone of [50, 100]) {
            const tile = make("div", "reward-tile");
            tile.setAttribute("role", "img");
            const gift = make("span", "gift-box");
            gift.setAttribute("aria-hidden", "true");
            const trophy = make("img", "reward-trophy");
            trophy.alt = "";
            tile.append(gift, trophy, make("span", "gift-number", milestone));
            rewardTiles.set(milestone, { tile, gift, trophy });
            byId("reward-list").append(tile);
        }
    }

    function renderStage() {
        const mode = modes.get(session.modeId);
        document.body.dataset.stage = mode.id;
        document.body.dataset.freePlay = String(freePlay);
        byId("stage-brand").textContent = mode.name;
        document.title = mode.name + " · Παιχνίδι μουσικής ακοής";
        byId("round-title").textContent = freePlay ? "Ελεύθερο πιάνο" : stageTitles[mode.count - 1];
        byId("round-actions").hidden = freePlay;
        freePlayButton.setAttribute("aria-pressed", String(freePlay));
        for (const [id, { card, lock }] of stageCards) {
            const locked = session.isLocked(id);
            card.dataset.locked = String(locked);
            card.setAttribute("aria-pressed", String(!freePlay && mode.id === id));
            card.title = locked ? unlockHint(id) : "";
            lock.hidden = !locked;
        }
    }

    function renderProgress() {
        const record = session.progress[session.modeId];
        byId("progress").hidden = freePlay;
        byId("score-main").textContent = session.streak;
        byId("score-best").textContent = record.best;
        for (const [milestone, { tile, gift, trophy }] of rewardTiles) {
            const open = record["box" + milestone];
            tile.dataset.open = String(open);
            tile.setAttribute("aria-label", (open ? "Ανοιχτό κουτί " : "Κουτί ") + milestone);
            tile.title = (open ? "Ανοιχτό κουτί · " : "") + milestone + " συνεχόμενοι σωστοί γύροι";
            gift.hidden = open;
            trophy.hidden = !open;
            if (open) {
                const art = rewardImage(milestone);
                if (trophy.getAttribute("src") !== art) trophy.src = art;
            }
        }
        restartButton.disabled = freePlay || (!session.round && !session.streak);
    }

    function renderRound() {
        const { count } = modes.get(session.modeId);
        const result = session.answered;
        const confirmed = session.confirmed;
        const multi = count > 1 && !freePlay;
        const remaining = count - confirmed.length;
        const hasActiveRound = Boolean(session.round && !result && heardRound && !loadingRound && !freePlay);
        byId("listen-label").textContent = loadingRound ? "Φόρτωση ήχου…" :
            result ? "Επόμενος γύρος" : heardRound ? "Άκου ξανά" : "Άκου";
        listenButton.disabled = loadingRound;
        listenButton.setAttribute("aria-busy", String(loadingRound));
        reviewButton.hidden = !result || freePlay;
        byId("answer-bar").hidden = !multi;
        byId("shortcut-listen").hidden = freePlay;
        byId("shortcut-check").hidden = !multi;
        byId("shortcut-keys").hidden = !settings.shortcuts;

        if (multi) {
            const selected = [...confirmed, ...choice];
            byId("answer-label").textContent = "Οι νότες σου · " + selected.length + " από " + count;
            const chips = selected.map(note => {
                const chip = make("span", "note-chip", game.noteNames[note]);
                if (confirmed.includes(note)) chip.classList.add("is-confirmed");
                if (result?.matched.includes(note)) chip.classList.add("is-correct");
                if (result?.extras.includes(note)) chip.classList.add("is-wrong");
                return chip;
            });
            while (chips.length < count) {
                const empty = make("span", "note-chip is-empty", "·");
                empty.setAttribute("aria-hidden", "true");
                chips.push(empty);
            }
            byId("answer-notes").replaceChildren(...chips);
        }

        submitButton.disabled = !multi || !hasActiveRound || choice.size === 0 ||
            (!settings.allowPartial && choice.size !== remaining);

        for (const [note, key] of pianoKeys) {
            const found = confirmed.includes(note);
            const matched = result?.matched.includes(note) ?? false;
            const missing = result?.missing.includes(note) ?? false;
            if (multi) key.setAttribute("aria-pressed", String(found || choice.has(note)));
            else key.removeAttribute("aria-pressed");
            key.classList.toggle("is-confirmed", multi && found && !solutionNotes);
            key.classList.toggle("is-correct", !freePlay && matched && !solutionNotes);
            key.classList.toggle("is-wrong", !freePlay && (result?.extras.includes(note) ?? false));
            key.classList.toggle("is-missing", !freePlay && missing && !solutionNotes);
            key.classList.toggle("is-revealed", !freePlay && !solutionNotes && result?.correct === false && (matched || missing));
            key.classList.toggle("is-solution-note", solutionNotes?.has(note) ?? false);
            key.querySelector("kbd").hidden = !settings.shortcuts;
            if (settings.shortcuts) key.setAttribute("aria-keyshortcuts", noteShortcuts.get(note));
            else key.removeAttribute("aria-keyshortcuts");
        }
    }

    function setEncouragement(text) {
        encouragement.textContent = text;
        encouragement.hidden = !text;
    }

    function setFeedback(text = "", tone = "", detail = "", milestone = null, praise = "") {
        feedback.textContent = text;
        feedback.dataset.tone = tone;
        theory.textContent = detail;
        theory.hidden = !detail;
        setEncouragement(praise);
        feedbackArea.dataset.milestone = milestone ?? "";
        feedbackArea.hidden = !text;
        rewardReveal.hidden = !milestone;
        if (milestone) rewardReveal.src = rewardImage(milestone);
    }

    function setStageFeedback(text = "", tone = "") {
        const message = byId("stage-feedback");
        message.textContent = text;
        message.dataset.tone = tone;
        message.hidden = !text;
    }

    function stopPlayback() {
        soundSequence++;
        clearTimeout(playingTimer);
        listenButton.dataset.playing = "false";
        solutionNotes = null;
        for (const [key, timer] of keyTimers) {
            clearTimeout(timer);
            key.classList.remove("is-playing");
        }
        keyTimers.clear();
        audio.stop();
        loadingRound = false;
    }

    function resetView() {
        stopPlayback();
        heardRound = false;
        choice.clear();
        setFeedback();
        setStageFeedback();
        renderStage();
        renderRound();
        renderProgress();
    }

    function unlockHint(id) {
        const prerequisite = modes.get(modes.get(id).prerequisite);
        return "Κάνε σερί " + game.unlockStreak + " στο «" + prerequisite.name + "».";
    }

    function selectStage(id) {
        if (session.isLocked(id)) {
            setStageFeedback(unlockHint(id));
            return;
        }
        if (session.select(id)) {
            freePlay = false;
            resetView();
        } else if (freePlay) {
            toggleFreePlay();
        } else {
            setStageFeedback();
        }
    }

    function formatList(items) {
        if (items.length < 2) return items[0] ?? "";
        return items.slice(0, -1).join(", ") + " και " + items[items.length - 1];
    }

    function formatPitches(notes) {
        return formatList(notes.map(note => game.noteNames[note.name] + " " + note.octave));
    }

    function roundFeedback(result) {
        if (result.milestone) {
            return "Μπράβο! Άνοιξες το κουτί των " + result.milestone + "!";
        }
        const solution = formatPitches(session.round.notes);
        if (result.correct) return "Σωστά! " + solution + ".";
        return session.round.notes.length === 1
            ? "Η σωστή νότα ήταν η " + solution + "."
            : "Οι σωστές νότες ήταν " + solution + ".";
    }

    function milestoneEncouragement(result) {
        const streak = session.streak;
        const record = session.progress[session.modeId];
        if (result.milestone === 50) return "Πενήντα στη σειρά! Ώρα για χαμόγελα!";
        if (result.milestone === game.unlockStreak) return "Εκατό στη σειρά, Μυρτώ! Τι κατόρθωμα!";
        if (!record.box50) {
            if (streak === 40) return "Άλλοι 10 σωστοί γύροι για το πρώτο κουτί, Μυρτώ!";
            if (streak === 49) return "Άλλος ένας σωστός γύρος και ανοίγει το κουτί των 50!";
        }

        if (!record.box100) {
            const remaining = game.unlockStreak - streak;
            if (remaining === 3) return "3 ακόμη για το 100!";
            if (remaining === 2) return "Άλλα 2 για το 100!!";
            if (remaining === 1) return "Μυρτώ, άλλο 1, θα τα καταφέρεις!!!";
            if (remaining === 10) {
                const nextStage = game.modes.find(mode => mode.prerequisite === session.modeId && session.isLocked(mode.id));
                return nextStage
                    ? "Πάμε, Μυρτώ! Άλλοι 10 σωστοί γύροι για το «" + nextStage.name + "»!"
                    : "Άλλοι 10 σωστοί γύροι για το δεύτερο κουτί!";
            }
        }

        return "";
    }

    function recordEncouragement(moment, personalized) {
        switch (moment) {
            case "five-away": return "Σε 5 σωστούς γύρους φτάνεις το ρεκόρ σου!";
            case "one-away": return personalized
                ? "Έλα, Μυρτώ! Άλλος ένας σωστός γύρος και φτάνεις το ρεκόρ σου!"
                : "Άλλος ένας σωστός γύρος για το ρεκόρ σου!";
            case "tied": return "Ισοφάρισες το ρεκόρ σου!";
            case "broken": return "Νέο ρεκόρ!!!";
            default: return "";
        }
    }

    function roundEncouragement(result, hasTheory) {
        if (!result.correct || !result.complete) return "";
        const milestone = milestoneEncouragement(result);
        const record = recordEncouragement(result.recordMoment, !milestone);
        const streak = session.streak;
        const praise = streakEncouragement[streak] ?? (hasTheory ? theoryEncouragement[streak] : "");
        const contextual = milestone || praise || "";
        if (record && contextual && (milestone || result.recordMoment === "broken")) {
            return record + " " + contextual;
        }
        return record || contextual;
    }

    function showResult(result) {
        const detail = window.EarTheory.describe(session.round.notes, session.round.harmony);
        setFeedback(
            roundFeedback(result),
            result.correct ? "correct" : "wrong",
            detail,
            result.milestone,
            roundEncouragement(result, Boolean(detail))
        );
    }

    function toggleFreePlay() {
        stopPlayback();
        freePlay = !freePlay;
        setStageFeedback();
        if (!freePlay && session.answered) showResult(session.answered);
        else setFeedback();
        renderStage();
        renderRound();
        renderProgress();
    }

    function canHear() {
        if (settings.volume > 0) return true;
        setFeedback("Ανέβασε την ένταση στις Ρυθμίσεις.", "error");
        return false;
    }

    function showAudioError(error) {
        console.error(error);
        if (session.answered && !freePlay) {
            setEncouragement("");
            setStageFeedback("Ο ήχος δεν φόρτωσε. Δοκίμασε ξανά.");
        } else {
            setFeedback("Ο ήχος δεν φόρτωσε. Δοκίμασε ξανά.", "error");
        }
    }

    async function listen() {
        if (freePlay || loadingRound || !canHear()) return;
        stopPlayback();
        if (!session.round || session.answered || !heardRound) {
            choice.clear();
            heardRound = false;
        }
        const round = session.next(settings);
        const token = soundSequence;
        loadingRound = true;
        setStageFeedback();
        setFeedback();
        renderRound();
        renderProgress();
        try {
            const played = await audio.play(round.notes);
            if (token !== soundSequence) return;
            if (played) {
                heardRound = true;
                listenButton.dataset.playing = "true";
                playingTimer = setTimeout(() => {
                    listenButton.dataset.playing = "false";
                }, 850);
            }
        } catch (error) {
            if (token === soundSequence) showAudioError(error);
        } finally {
            if (token === soundSequence) {
                loadingRound = false;
                renderRound();
            }
        }
    }

    async function playKey(note) {
        if (!canHear()) return;
        if (freePlay) setFeedback();
        const key = pianoKeys.get(note);
        clearTimeout(keyTimers.get(key));
        key.classList.add("is-playing");
        keyTimers.set(key, setTimeout(() => {
            key.classList.remove("is-playing");
            keyTimers.delete(key);
        }, 160));
        const token = soundSequence;
        try {
            await audio.playKey(game.sample(note, 4));
        } catch (error) {
            if (token === soundSequence) showAudioError(error);
        }
    }

    function chooseNote(note) {
        if (freePlay) {
            void playKey(note);
            return;
        }
        if (loadingRound || session.answered) return;
        if (!heardRound) {
            if (settings.preview) void playKey(note);
            return;
        }

        const { count } = modes.get(session.modeId);
        const confirmed = session.confirmed;
        if (confirmed.includes(note)) return;
        if (choice.has(note)) choice.delete(note);
        else if (choice.size < count - confirmed.length) choice.add(note);
        else return;

        setFeedback();
        if (count === 1) submit();
        else renderRound();
    }

    function submit() {
        if (!heardRound || loadingRound || freePlay) return;
        const lockedStages = game.modes.filter(mode => session.isLocked(mode.id));
        const hadSubmitFocus = document.activeElement === submitButton;
        const result = session.submit([...choice], { allowPartial: settings.allowPartial });
        if (!result) return;
        if (!result.complete) {
            const justFound = formatPitches(session.round.notes.filter(note => choice.has(note.name)));
            choice.clear();
            setFeedback("Σωστά! " + justFound + ".", "correct");
        } else {
            if (result.correct) choice.clear();
            stopPlayback();
            showResult(result);
            const unlockedStages = lockedStages.filter(mode => !session.isLocked(mode.id));
            if (unlockedStages.length) {
                const names = formatList(unlockedStages.map(mode => "«" + mode.name + "»"));
                setStageFeedback("Ξεκλείδωσες " + names + "!", "success");
                renderStage();
            }
            const newRecord = result.recordMoment === "broken";
            if (settings.volume > 0 && (result.milestone || newRecord)) {
                const token = soundSequence;
                const celebration = result.milestone
                    ? audio.playReward(result.milestone, newRecord)
                    : audio.playRecord();
                celebration.catch(error => {
                    if (token === soundSequence) console.error(error);
                });
            }
        }
        renderRound();
        renderProgress();
        if (hadSubmitFocus) listenButton.focus({ preventScroll: true });
        if (result.complete && !result.correct) void review();
    }

    async function review() {
        if (!session.answered || freePlay || settings.volume === 0) return;
        stopPlayback();
        const token = soundSequence;
        const { notes } = session.round;
        try {
            if (session.answered.correct) {
                await audio.play(notes);
                return;
            }

            solutionNotes = new Set();
            renderRound();
            await audio.playSolution(notes, note => {
                if (token !== soundSequence) return;
                solutionNotes = note ? new Set([note.name]) : null;
                renderRound();
            });
        } catch (error) {
            if (token === soundSequence) {
                solutionNotes = null;
                renderRound();
                showAudioError(error);
            }
        }
    }

    function renderSettings() {
        byId("volume").value = settings.volume;
        byId("volume-value").value = settings.volume + "%";
        byId("bias").value = settings.bias;
        byId("bias-value").value = settings.bias + "%";
        byId("preview-notes").checked = settings.preview;
        byId("keyboard-shortcuts").checked = settings.shortcuts;
        byId("partial-check").checked = settings.allowPartial;
        byId("octave-start").value = settings.octaveStart;
        byId("octave-end").value = settings.octaveEnd;
        for (const [note, key] of preferenceKeys) {
            key.setAttribute("aria-pressed", String(settings.preferredNotes.includes(note)));
        }
    }

    function initSettings() {
        for (let octave = -1; octave <= 7; octave++) {
            byId("octave-start").append(new Option(String(octave), octave));
            byId("octave-end").append(new Option(String(octave), octave));
        }
        for (const note of game.noteOrder) {
            const key = make("button", "preference-button", game.noteNames[note]);
            key.type = "button";
            key.addEventListener("click", () => {
                const preferred = new Set(settings.preferredNotes);
                if (preferred.has(note)) preferred.delete(note);
                else preferred.add(note);
                settings.preferredNotes = [...preferred];
                renderSettings();
                saveSettings();
            });
            preferenceKeys.set(note, key);
            byId("preferred-notes").append(key);
        }
        byId("settings-open").addEventListener("click", () => {
            renderSettings();
            settingsDialog.showModal();
        });
        byId("settings-close").addEventListener("click", () => settingsDialog.close());
        restartButton.addEventListener("click", () => {
            restartDialog.returnValue = "";
            restartDialog.showModal();
        });
        restartDialog.addEventListener("close", () => {
            if (restartDialog.returnValue !== "restart") return;
            settingsDialog.close();
            session.restart();
            resetView();
            listenButton.focus({ preventScroll: true });
        });
        byId("volume").addEventListener("input", event => {
            settings.volume = Number(event.target.value);
            audio.setVolume(settings.volume / 100);
            byId("volume-value").value = settings.volume + "%";
            if (settings.volume > 0 && feedback.dataset.tone === "error") setFeedback();
            saveSettings();
        });
        byId("bias").addEventListener("input", event => {
            settings.bias = Number(event.target.value);
            byId("bias-value").value = settings.bias + "%";
            saveSettings();
        });
        for (const [id, property] of [["preview-notes", "preview"], ["keyboard-shortcuts", "shortcuts"], ["partial-check", "allowPartial"]]) {
            byId(id).addEventListener("change", event => {
                settings[property] = event.target.checked;
                saveSettings();
                renderRound();
            });
        }
        byId("octave-start").addEventListener("change", event => {
            settings.octaveStart = Number(event.target.value);
            settings.octaveEnd = Math.max(settings.octaveEnd, settings.octaveStart);
            renderSettings();
            saveSettings();
        });
        byId("octave-end").addEventListener("change", event => {
            settings.octaveEnd = Number(event.target.value);
            settings.octaveStart = Math.min(settings.octaveStart, settings.octaveEnd);
            renderSettings();
            saveSettings();
        });
        byId("reset-progress").addEventListener("click", () => {
            resetDialog.returnValue = "";
            resetDialog.showModal();
        });
        resetDialog.addEventListener("close", () => {
            if (resetDialog.returnValue !== "reset") return;
            session.resetProgress();
            resetView();
            byId("reset-progress").focus();
        });
    }

    function handleShortcuts(event) {
        const target = event.target instanceof Element ? event.target : null;
        if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
            settingsDialog.open || resetDialog.open || target?.closest("input, select, textarea, [contenteditable]")) return;
        const note = keyboardNotes.get(event.code);
        const interactive = target?.closest("button, a");
        const activeGameControl = interactive?.closest(".piano, .stage-card[aria-pressed='true']");
        if (settings.shortcuts && note) {
            event.preventDefault();
            chooseNote(note);
        } else if (event.code === "Space" && !freePlay && (!interactive || interactive === listenButton || activeGameControl)) {
            event.preventDefault();
            void listen();
        } else if (event.key === "Enter" && !submitButton.disabled &&
            (!interactive || interactive === submitButton || interactive === listenButton || activeGameControl)) {
            event.preventDefault();
            submit();
        }
    }

    initStages();
    initPiano();
    initRewards();
    initSettings();
    audio.setVolume(settings.volume / 100);
    resetView();

    listenButton.addEventListener("click", () => void listen());
    submitButton.addEventListener("click", submit);
    reviewButton.addEventListener("click", () => void review());
    freePlayButton.addEventListener("click", () => {
        settingsDialog.close();
        toggleFreePlay();
        if (freePlay && settings.volume > 0) {
            // Start from the trusted tap. The keys can retry after an interruption.
            void audio.unlock().catch(() => {});
        }
        const target = freePlay ? pianoKeys.get("C") : listenButton;
        target.focus({ preventScroll: !window.matchMedia("(pointer: coarse)").matches });
    });
    document.addEventListener("keydown", handleShortcuts);
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "hidden") return;
        stopPlayback();
        renderRound();
    });
})();
