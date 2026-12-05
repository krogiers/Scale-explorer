/**
 * De verzonnen melodie als MusicXML (4.0, partwise): een leadsheet die opent in MuseScore, Sibelius, Finale, Dorico, …
 * Zelfde maatindeling als op het scherm (sheetBars): dezelfde noten, rusten, overbindingen, balken per tel, voortekens
 * en octaaf. De akkoorden staan erboven als <harmony>. Geschreven in je stemming, met <transpose>, zodat het programma
 * ook de concertversie kan tonen. Puur rekenwerk; downloadFile bewaart het als bestand.
 */
import type { Chord, MelodyNote, MelodyStep, Note, Quality } from '../core';
import { sheetBars, writtenShift, type SheetEvent } from './sheetLayout';

export interface MelodyXmlInfo {
  title: string;
  bpm: number;
  /** tellen per maat (kwarten) */
  meter: number;
  /** "achtsten lang-kort spelen" */
  swing: boolean;
  /** stemming: geschreven = zoveel letters en halve tonen boven concert */
  reading: { letters: number; semis: number };
  /** concertnoot → zoals je ze leest */
  spell: (n: Note) => Note;
  /** vandaag, als JJJJ-MM-DD (van buiten, zodat het testbaar blijft) */
  date?: string;
}

/** Deelstukken per kwart: 4, dus een zestiende is 1. */
const DIV = 4;
const STEPS = 'CDEFGAB';
const TYPES: Record<number, [string, number]> = {
  4: ['whole', 0], 3: ['half', 1], 2: ['half', 0], 1.5: ['quarter', 1], 1: ['quarter', 0], 0.75: ['eighth', 1], 0.5: ['eighth', 0], 0.25: ['16th', 0],
};
const KINDS: Record<Quality, string> = {
  maj: 'major', min: 'minor', dim: 'diminished', aug: 'augmented', maj7: 'major-seventh', '7': 'dominant',
  m7: 'minor-seventh', m7b5: 'half-diminished', dim7: 'diminished-seventh', mM7: 'major-minor', '?': 'other',
};
const ACC: Record<number, string> = { [-2]: 'flat-flat', [-1]: 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ticks = (beats: number) => Math.round(beats * DIV);

function harmony(c: Chord, spell: (n: Note) => Note, offset: number): string {
  const r = spell(c.root);
  return `<harmony print-frame="no"><root><root-step>${STEPS[r.letter]}</root-step>${r.acc ? `<root-alter>${r.acc}</root-alter>` : ''}</root>`
    + `<kind>${KINDS[c.quality]}</kind>${offset ? `<offset>${offset}</offset>` : ''}</harmony>`;
}

/** Balken zoals op het scherm: opeenvolgende noten korter dan een kwart binnen dezelfde tel, zonder rust ertussen. */
function beamsOf(events: SheetEvent[]): Map<SheetEvent, string> {
  const out = new Map<SheetEvent, string>();
  const groups: SheetEvent[][] = [];
  let cur: SheetEvent[] = [];
  const flush = () => { if (cur.length > 1) groups.push(cur); cur = []; };
  for (const e of events) {
    if (e.rest || e.dur >= 1) { flush(); continue; }
    if (cur.length && Math.floor(cur[0].at + 1e-9) !== Math.floor(e.at + 1e-9)) flush();
    cur.push(e);
  }
  flush();
  for (const g of groups) {
    g.forEach((e, i) => {
      const one = i === 0 ? 'begin' : i === g.length - 1 ? 'end' : 'continue';
      let xml = `<beam number="1">${one}</beam>`;
      // tweede balk voor zestienden: doorlopend tussen zestienden, anders een stompje
      if (e.dur === 0.25) {
        const prev = g[i - 1]?.dur === 0.25, next = g[i + 1]?.dur === 0.25;
        const two = prev && next ? 'continue' : prev ? 'end' : next ? 'begin' : i === 0 ? 'forward hook' : 'backward hook';
        xml += `<beam number="2">${two}</beam>`;
      }
      out.set(e, xml);
    });
  }
  return out;
}

/** De melodie met akkoorden als MusicXML-tekst. */
export function melodyXml(steps: MelodyStep[], notes: MelodyNote[][], info: MelodyXmlInfo): string {
  const { meter, spell, reading } = info;
  const bars = sheetBars(steps, notes, meter);
  const shift = writtenShift(bars, reading.semis);
  const octaves = (shift - reading.semis) / 12;
  const transpose = shift
    ? `<transpose>${reading.letters ? `<diatonic>${-reading.letters}</diatonic>` : ''}<chromatic>${-reading.semis}</chromatic>${octaves ? `<octave-change>${-octaves}</octave-change>` : ''}</transpose>`
    : '';
  let tieOpen = false; // de vorige noot liep overgebonden door
  const measures = bars.map((bar, m) => {
    const parts: string[] = [];
    if (m === 0) {
      parts.push(`<attributes><divisions>${DIV}</divisions><key><fifths>0</fifths></key><time><beats>${meter}</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef>${transpose}</attributes>`);
      parts.push(`<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${info.bpm}</per-minute></metronome></direction-type>`
        + `${info.swing ? '<direction-type><words>Swing</words></direction-type>' : ''}<sound tempo="${info.bpm}">${info.swing ? '<swing><first>2</first><second>1</second><swing-type>eighth</swing-type></swing>' : ''}</sound></direction>`);
    }
    const beams = beamsOf(bar.events);
    const shown = new Map<number, number>(); // trap op de balk → geldend voorteken in deze maat
    const chords = [...bar.chords];
    for (const e of bar.events) {
      // akkoorden die tijdens deze noot of rust beginnen, staan ervoor (met een verschuiving als ze later vallen)
      while (chords.length && chords[0].at < e.at + e.dur - 1e-9) {
        const c = chords.shift()!;
        parts.push(harmony(c.chord, spell, ticks(Math.max(0, c.at - e.at))));
      }
      const dur = `<duration>${ticks(e.dur)}</duration>`;
      if (e.rest) {
        tieOpen = false;
        const whole = e.at === 0 && e.dur === meter;
        const [type, dots] = TYPES[e.dur] ?? ['16th', 0];
        parts.push(whole ? `<note><rest measure="yes"/>${dur}<voice>1</voice></note>`
          : `<note><rest/>${dur}<voice>1</voice><type>${type}</type>${'<dot/>'.repeat(dots)}</note>`);
        continue;
      }
      const w = spell(e.note!);
      const midi = e.midi! + shift;
      const octave = Math.floor((midi - w.acc) / 12) - 1;
      const pos = octave * 7 + w.letter;
      const acc = !tieOpen && (shown.get(pos) ?? 0) !== w.acc ? `<accidental>${ACC[w.acc]}</accidental>` : '';
      shown.set(pos, w.acc);
      const [type, dots] = TYPES[e.dur] ?? ['16th', 0];
      const tieXml = (tieOpen ? '<tie type="stop"/>' : '') + (e.tie ? '<tie type="start"/>' : '');
      const tied = (tieOpen ? '<tied type="stop"/>' : '') + (e.tie ? '<tied type="start"/>' : '');
      parts.push(`<note><pitch><step>${STEPS[w.letter]}</step>${w.acc ? `<alter>${w.acc}</alter>` : ''}<octave>${octave}</octave></pitch>`
        + `${dur}${tieXml}<voice>1</voice><type>${type}</type>${'<dot/>'.repeat(dots)}${acc}<stem>${pos < 34 ? 'up' : 'down'}</stem>`
        + `${beams.get(e) ?? ''}${tied ? `<notations>${tied}</notations>` : ''}</note>`);
      tieOpen = !!e.tie;
    }
    if (m === bars.length - 1) parts.push('<barline location="right"><bar-style>light-heavy</bar-style></barline>');
    return `<measure number="${m + 1}">\n      ${parts.join('\n      ')}\n    </measure>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0">
  <movement-title>${esc(info.title)}</movement-title>
  <identification><encoding><software>Scale Explorer</software>${info.date ? `<encoding-date>${info.date}</encoding-date>` : ''}</encoding></identification>
  <part-list><score-part id="P1"><part-name>Melodie</part-name></score-part></part-list>
  <part id="P1">
    ${measures.join('\n    ')}
  </part>
</score-partwise>
`;
}

/** Tekst als bestand laten downloaden. */
export function downloadFile(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
