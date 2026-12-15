import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPlacePrompt } from './place-prompt.mjs';

const attractions = [
  { id: 8, nome: 'Parco Naturale Regionale Litorale di Ugento', localita: 'Ugento', categoria: 'natura' },
  { id: 24, nome: 'Grotta Zinzulusa', localita: 'Castro', categoria: 'grotta' },
];

test('asks Gemini to choose only from available attractions when no place is provided', () => {
  const prompt = buildPlacePrompt({ availableAttractions: attractions });

  assert.match(prompt, /Scegli autonomamente una sola attrazione dalla lista/);
  assert.match(prompt, /ID deve appartenere alla lista/);
  assert.match(prompt, /Parco Naturale Regionale Litorale di Ugento/);
  assert.match(prompt, /Grotta Zinzulusa/);
  assert.match(prompt, /Google Search/);
  assert.match(prompt, /fonti attendibili/);
});

test('uses the requested place when one is provided', () => {
  const requestedAttraction = { id: 24, nome: 'Grotta Zinzulusa', localita: 'Castro', categoria: 'grotta' };
  const prompt = buildPlacePrompt({ requestedAttraction, availableAttractions: attractions });

  assert.match(prompt, /dedicata all'attrazione selezionata: Grotta Zinzulusa/);
  assert.match(prompt, /L'ID deve essere 24/);
  assert.doesNotMatch(prompt, /Scegli autonomamente/);
  assert.doesNotMatch(prompt, /Parco Naturale Regionale Litorale di Ugento/);
});