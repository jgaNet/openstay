// The memories of a trip kept on the device (web/src/lib/memories.ts, ADR 244): a photo's date and place read from its file, and the
// visit it is sorted under, without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { nearestVisit, readExif } from '../../web/src/lib/memories.ts';
import { jpegWithExif } from './exif.mjs';

const view = buffer => new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

test('a phone’s photo says the day, the time and the point it was taken at', async () => {
  const photo = await jpegWithExif({ when: '2027:07:12 19:24:05', lat: 43.8367, lng: -4.3601 });
  const taken = readExif(view(photo));
  assert.equal(taken.day, '2027-07-12');
  assert.equal(taken.time, '19:24');
  assert.ok(Math.abs(taken.lat - 43.8367) < 1e-4, String(taken.lat));
  assert.ok(Math.abs(taken.lng + 4.3601) < 1e-4, String(taken.lng));
});

test('a file that is not a JPEG, or has no Exif, says nothing', async () => {
  assert.equal(readExif(view(Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'))), null);
  const { default: sharp } = await import('sharp');
  const plain = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } })
    .jpeg()
    .toBuffer();
  assert.equal(readExif(view(plain)), null);
});

const visits = [
  { id: 'V1', day: '2027-07-12', time: '10:00', duration: 120, place: { name: 'Arènes', lat: 43.8348, lng: 4.3597 } },
  { id: 'V2', day: '2027-07-12', time: '19:00', duration: 90, place: { name: 'Halles', lat: 43.8381, lng: 4.3585 } },
  { id: 'V3', day: '2027-07-13', time: '19:00', duration: 60, place: null },
];

test('a photo is of the nearest visit of its day within a kilometre, whatever its time', () => {
  assert.equal(nearestVisit(visits, { day: '2027-07-12', time: '15:00', lat: 43.8349, lng: 4.3598 }), 'V1');
  assert.equal(nearestVisit(visits, { day: '2027-07-12', time: '11:00', lat: 43.838, lng: 4.3586 }), 'V2');
});

test('with no point, a photo is of the visit under way or the closest within an hour and a half', () => {
  assert.equal(nearestVisit(visits, { day: '2027-07-12', time: '11:30', lat: null, lng: null }), 'V1');
  assert.equal(nearestVisit(visits, { day: '2027-07-12', time: '21:30', lat: null, lng: null }), 'V2');
  assert.equal(nearestVisit(visits, { day: '2027-07-12', time: '16:00', lat: null, lng: null }), null);
  assert.equal(nearestVisit(visits, { day: '2027-07-13', time: '19:30', lat: 48.85, lng: 2.35 }), 'V3');
});

test('a photo of a day with no visit, or far from every one with no time, is of the day alone', () => {
  assert.equal(nearestVisit(visits, { day: '2027-07-14', time: '10:00', lat: null, lng: null }), null);
  assert.equal(nearestVisit(visits, { day: '2027-07-12', time: null, lat: 48.85, lng: 2.35 }), null);
});
