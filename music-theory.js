(function () {
    'use strict';

    const letters = 'CDEFGAB';
    const majorScale = [0, 2, 4, 5, 7, 9, 11];
    const intervalNames = [
        '', 'πρώτη', 'δευτέρα', 'τρίτη', 'τετάρτη', 'πέμπτη', 'έκτη', 'εβδόμη',
        'οκτάβα', 'ενάτη', 'δεκάτη', 'ενδέκατη', 'δωδέκατη', 'δέκατη τρίτη',
        'δέκατη τέταρτη', 'δέκατη πέμπτη'
    ];
    const chordTypes = new Map([
        ['0,4,7', ['μείζονα', '']],
        ['0,3,7', ['ελάσσονα', 'm']],
        ['0,3,6', ['ελαττωμένη', 'dim']],
        ['0,4,8', ['αυξημένη', 'aug']],
        ['0,2,7', ['με δευτέρα αντί τρίτης', 'sus2']],
        ['0,5,7', ['με τετάρτη αντί τρίτης', 'sus4']],
        ['0,4,7,11', ['μείζονα με μεγάλη εβδόμη', 'maj7']],
        ['0,4,7,10', ['δεσπόζουσας εβδόμης', '7']],
        ['0,3,7,10', ['ελάσσονα με μικρή εβδόμη', 'm7']],
        ['0,3,6,10', ['ημιελαττωμένης εβδόμης', 'ø7']],
        ['0,3,6,9', ['ελαττωμένης εβδόμης', 'dim7']],
        ['0,4,7,14', ['μείζονα με προσθήκη μεγάλης ενάτης', 'add9']]
    ]);

    function intervalQuality(degree, difference) {
        const perfectFamily = degree === 0 || degree === 3 || degree === 4;
        if (difference === 0) return perfectFamily ? 'καθαρή' : 'μεγάλη';
        if (!perfectFamily && difference === -1) return 'μικρή';
        if (difference > 0) return difference === 1 ? 'αυξημένη' : 'διπλά αυξημένη';
        const diminishedSteps = perfectFamily ? -difference : -difference - 1;
        return diminishedSteps === 1 ? 'ελαττωμένη' : 'διπλά ελαττωμένη';
    }

    function describeInterval(lower, upper) {
        const distance = upper.index - lower.index;
        if (distance === 0) return 'Ταυτοφωνία';
        const steps = (upper.octave - lower.octave) * 7
            + letters.indexOf(upper.name[0]) - letters.indexOf(lower.name[0]);
        const degree = steps % 7;
        const reference = majorScale[degree] + Math.floor(steps / 7) * 12;
        const number = steps + 1;
        const quality = intervalQuality(degree, distance - reference);
        const name = quality + ' ' + (intervalNames[number] || number + 'η');
        if (distance === 1) return 'Ημιτόνιο · ' + name;
        if (distance === 6) return 'Τρίτονο · ' + name;
        return name[0].toLocaleUpperCase('el') + name.slice(1) + ' · ' + distance + ' ημιτόνια';
    }

    function chromaticDistance(root, note) {
        return ((note.index - root.index) % 12 + 12) % 12;
    }

    function identifiesChord(notes, root, intervals) {
        if (notes.length !== intervals.length) return false;
        const pitchClasses = new Set(notes.map(note => chromaticDistance(root, note)));
        return intervals.every(interval => pitchClasses.has(interval % 12));
    }

    function identifyWithoutHarmony(notes) {
        const possibilities = [];
        for (const root of notes) {
            for (const key of chordTypes.keys()) {
                const intervals = key.split(',').map(Number);
                if (identifiesChord(notes, root, intervals)) possibilities.push({ root, intervals });
            }
        }
        // Symmetric and suspended voicings can support several names in isolation.
        return possibilities.length === 1 ? possibilities[0] : null;
    }

    function describeChord(notes, harmony) {
        const knownHarmony = harmony?.root && harmony.intervals
            && chordTypes.has(harmony.intervals.join(','))
            && identifiesChord(notes, harmony.root, harmony.intervals);
        const chord = knownHarmony ? harmony : identifyWithoutHarmony(notes);
        if (!chord) return notes.length === 3 ? 'Τρίφωνη συγχορδία' : 'Τετράφωνη συγχορδία';

        const { root, intervals } = chord;
        const [quality, suffix] = chordTypes.get(intervals.join(','));
        const rootSymbol = root.name.replace(/s$/, '♯');
        const rootName = window.EarGame?.noteNames[root.name] || rootSymbol;
        const bass = chromaticDistance(root, notes[0]);
        const inversion = intervals.findIndex(interval => interval % 12 === bass);
        const position = inversion > 0 ? ' · ' + inversion + 'η αναστροφή' : '';
        return 'Συγχορδία ' + rootName + ' ' + quality + ' (' + rootSymbol + suffix + ')' + position;
    }

    function describe(notes, harmony) {
        if (!Array.isArray(notes) || notes.length < 2 || notes.length > 4) return '';
        const ordered = [...notes].sort((left, right) => left.index - right.index);
        return ordered.length === 2 ? describeInterval(...ordered) : describeChord(ordered, harmony);
    }

    window.EarTheory = Object.freeze({ describe });
}());
