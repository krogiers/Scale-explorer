import { describe, expect, it } from 'vitest';
import { chordsOf, makeMelody, MELODY_STYLES, scaleOf, seededRng, type Note } from '../core';
import { melodyXml, type MelodyXmlInfo } from './musicXml';

const C = scaleOf(0, 1);
const step = (degree: number, beats = 4) => ({ scale: C, chord: chordsOf(C, 4)[degree], beats });
const concert: MelodyXmlInfo = { title: 'Test & co', bpm: 120, meter: 4, swing: false, reading: { letters: 0, semis: 0 }, spell: (n) => n };
/** B♭-instrument: een grote secunde hoger geschreven (eenvoudige spelling volstaat voor deze noten). */
const up2 = (n: Note): Note => ({ pc: (n.pc + 2) % 12, letter: (n.letter + 1) % 7, acc: n.acc });
const all = (xml: string, re: RegExp) => [...xml.matchAll(re)].map((m) => m[1]);

describe('melodie als MusicXML', () => {
  it('schrijft noten, rusten, akkoorden en kop', () => {
    const xml = melodyXml([step(0, 2), step(4, 2)], [[{ at: 1, dur: 1, midi: 64 }], [{ at: 0, dur: 2, midi: 67 }]], concert);
    expect(xml).toContain('<movement-title>Test &amp; co</movement-title>');
    expect(xml).toContain('<time><beats>4</beats><beat-type>4</beat-type></time>');
    expect(xml).toContain('<per-minute>120</per-minute>');
    expect(xml).not.toContain('<transpose>');
    expect(all(xml, /<step>(\w)<\/step>/g)).toEqual(['E', 'G']);
    expect(all(xml, /<octave>(\d)<\/octave>/g)).toEqual(['4', '4']);
    expect(all(xml, /<kind>([\w-]+)<\/kind>/g)).toEqual(['major-seventh', 'dominant']);
    expect(all(xml, /<root-step>(\w)<\/root-step>/g)).toEqual(['C', 'G']);
    expect(xml).toContain('<bar-style>light-heavy</bar-style>');
  });
  it('bindt over de maatstreep over en schrijft in de stemming, met transpositie', () => {
    const xml = melodyXml([step(0, 8)], [[{ at: 2, dur: 4, midi: 60 }, { at: 6, dur: 2, midi: 62 }]], { ...concert, reading: { letters: 1, semis: 2 }, spell: up2 });
    // laag (C4–D4) + B♭: een octaaf hoger op de balk (D5), zoals op het scherm; de transpositie rekent dat terug
    expect(xml).toContain('<transpose><diatonic>-1</diatonic><chromatic>-2</chromatic><octave-change>-1</octave-change></transpose>');
    expect(all(xml, /<octave>(\d)<\/octave>/g)).toEqual(['5', '5', '5']);
    expect(all(xml, /<step>(\w)<\/step>/g)).toEqual(['D', 'D', 'E']);
    expect(all(xml, /<tie type="(\w+)"\/>/g)).toEqual(['start', 'stop']);
  });
  it('elke maat is precies vol, overbindingen sluiten, in elke stijl', () => {
    const steps = [0, 3, 4, 0].map((d) => step(d));
    for (const style of MELODY_STYLES) {
      for (const meter of [3, 4]) {
        const s3 = steps.map((s) => ({ ...s, beats: meter }));
        const mel = makeMelody(s3, meter, seededRng(7), style);
        const xml = melodyXml(s3, mel, { ...concert, meter, swing: true });
        const measures = xml.split('<measure ').slice(1);
        expect(measures).toHaveLength(4);
        for (const m of measures) {
          // duur zonder die van de akkoorden (offset) of het tempo
          const sum = all(m, /<duration>(\d+)<\/duration>/g).reduce((a, d) => a + Number(d), 0);
          expect(sum, `${style} ${meter}/4`).toBe(meter * 4);
        }
        expect(all(xml, /<tie type="(start)"/g).length).toBe(all(xml, /<tie type="(stop)"/g).length);
        expect(xml).toContain('<swing><first>2</first>');
        expect(xml).not.toMatch(/undefined|NaN/);
      }
    }
  });
});
