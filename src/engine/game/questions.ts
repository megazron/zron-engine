/**
 * Clarifying questions. Before building, the prompt is read and the essentials a game needs are checked:
 * what kind of game (and camera), who you play, what you are trying to do, and whether anything is against
 * you. For each one the prompt leaves open, a short multiple-choice question is offered, with a default
 * already picked (the one the generator would choose by itself), so "Skip, choose for me" always works.
 * Answers are plain words added to the prompt, so the generator reads them like anything else you typed.
 * At most three questions, most important first. Works offline.
 */
import { generateOffline } from './offline';
import type { GameSpec } from './spec';

export interface QuestionOption { label: string; /** words added to the prompt; '' adds nothing */ add: string }
export interface Question { id: string; text: string; options: QuestionOption[]; /** index of the pre-selected option */ choice: number }

/** Questions for a new prompt (empty when the prompt already says enough). */
export function clarify(prompt: string): Question[] {
  const p = prompt.trim();
  const { detected: d, spec } = generateOffline(p);
  const qs: Question[] = [];
  const words = p.split(/\s+/).filter(Boolean).length;
  if (!d.genre && !d.kind) {
    qs.push({ id: 'genre', text: 'What kind of game should it be?', choice: 0, options: [
      { label: `Explore and collect (${spec.genre === 'collect' ? 'my pick' : 'calm'})`, add: '' },
      { label: 'A race against the clock', add: 'a race, 90 seconds' },
      { label: 'A side-scrolling platformer', add: 'side-scrolling platformer' },
      { label: 'Survive against enemies', add: 'survive for 2 minutes' },
      { label: 'Fight in an arena', add: 'arena, defeat the enemies' },
    ] });
  }
  if (!d.controller && spec.player.controller !== 'vehicle' && spec.player.controller !== 'side-scroller') {
    qs.push({ id: 'camera', text: 'How should the camera follow you?', choice: 0, options: [
      { label: 'Behind the character (third person)', add: '' },
      { label: 'Through their eyes (first person)', add: 'first-person' },
      { label: 'From above (top-down)', add: 'top-down' },
    ] });
  }
  if (!d.playerLook && spec.player.controller !== 'vehicle') {
    qs.push({ id: 'player', text: 'Who do you play?', choice: 0, options: [
      { label: `A ${spec.player.look} (my pick)`, add: '' },
      { label: 'A fox', add: 'play as a fox' },
      { label: 'A knight', add: 'play as a knight' },
      { label: 'An explorer', add: 'play as an explorer' },
      { label: 'A cat', add: 'play as a cat' },
    ] });
  }
  const hasThreat = d.entities.some((e) => e.kind === 'enemy' || e.kind === 'hazard');
  if (!hasThreat && !d.peaceful && spec.rules.goal !== 'race' && words < 25) {
    qs.push({ id: 'enemies', text: 'Should anything be against you?', choice: 0, options: [
      { label: 'Nothing, keep it relaxed', add: '' },
      { label: 'A few slow creatures to avoid', add: 'avoid 3 slow wolves' },
      { label: 'Guards that patrol', add: 'guards patrol' },
      { label: 'Lots of fast enemies', add: 'avoid 8 fast goblins' },
    ] });
  }
  if (!d.biome && qs.length < 3) {
    qs.push({ id: 'place', text: 'Where does it happen?', choice: 0, options: [
      { label: `${cap(spec.world.biome)} (my pick)`, add: '' },
      { label: 'A misty forest', add: 'in a misty forest' },
      { label: 'A snowy mountain', add: 'on a snowy mountain' },
      { label: 'A neon city at night', add: 'in a neon city at night' },
      { label: 'The moon', add: 'on the moon' },
    ] });
  }
  return qs.slice(0, 3);
}

/** Questions for a refine request the refiner could not read. */
export function clarifyRefine(spec: GameSpec): Question {
  const en = spec.entities.find((e) => e.kind === 'enemy');
  return { id: 'refine', text: 'I did not catch what to change. Which of these?', choice: 0, options: [
    { label: 'Cancel', add: '' },
    { label: spec.world.time === 'night' ? 'Make it day' : 'Make it night', add: spec.world.time === 'night' ? 'make it day' : 'make it night' },
    { label: en ? `More ${en.name.toLowerCase()}` : 'Add some enemies', add: en ? `more ${en.look}` : 'add 4 wolves' },
    { label: 'More time', add: 'more time' },
    { label: 'Another layout', add: 'another layout' },
  ] };
}

/** The prompt with the chosen answers added. */
export function applyAnswers(prompt: string, qs: Question[]): string {
  const adds = qs.map((q) => q.options[q.choice]?.add ?? '').filter(Boolean);
  return adds.length ? `${prompt.trim().replace(/[.,;]+$/, '')}, ${adds.join(', ')}` : prompt.trim();
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
