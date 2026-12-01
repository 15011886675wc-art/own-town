import { initialState } from '../src/data/seed.ts';
import { reducer } from '../src/data/store.ts';
let s = reducer(initialState, { type: 'startProject', name: '一号楼' });
console.log('start:', s.project.floors.length, s.project.name);
s = reducer(s, { type: 'addFloor', title: '地基', note: 'x' });
s = reducer(s, { type: 'addFloor', title: '一层', note: 'y' });
console.log('floors:', s.project.floors.length, s.project.floors.map(f=>f.title));
s = reducer(s, { type: 'topOut' });
console.log('town:', s.town.length, JSON.stringify(s.town[0], null, 1).slice(0,600));
