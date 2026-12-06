import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, Matrix4, Scene, Vector3 } from 'three';
import fixture from '../world/fixture.json' with { type: 'json' };
import { CELL, metroLayout, skylineFit, streetLeg, towerSpec } from '../src/metro-layout.js';
import { createMetro } from '../src/metro.js';
import { ground } from '../src/spatial.js';

const byKind = kind => fixture.places.filter(p => p.kind === kind);
const world = { continent: fixture.continent, domains: byKind('domain'), towns: byKind('capability'), elements: byKind('element') };

test('fixture: stable sites, four silhouettes, and volume changes only height', () => {
  const { positions, specs } = metroLayout(world);
  const reversed = metroLayout({ ...world, towns: world.towns.toReversed(), elements: world.elements.toReversed() });
  assert.deepEqual(positions, reversed.positions);
  assert.equal(new Set([...specs.values()].map(s => s.style)).size, 4);
  for (const el of world.elements) {
    const {h,...footprint} = specs.get(el.uid), larger = towerSpec({...el, volume: el.volume+10});
    assert.ok(larger.h > h);
    assert.deepEqual({...larger,h}, {...footprint,h});
  }
});

test('4,220 unevenly distributed towers have distinct lots, streets, and bounded facades', () => {
  const domains = Array.from({length:11}, (_,i)=>({uid:`d${i}`,kind:'domain'}));
  const towns = Array.from({length:57}, (_,i)=>({uid:`c${i}`,kind:'capability',parentUid:domains[i%11].uid}));
  const elements = Array.from({length:4220}, (_,i)=>({
    uid:`element/common-prefix/${i}`,kind:'element',parentUid:towns[i<2100 ? 0 : i%57].uid,volume:i%7,
  }));
  const { positions, specs, bounds } = metroLayout({continent:fixture.continent,domains,towns,elements});
  const used = new Set();
  for(const node of [...domains,...towns,...elements]) {
    const {x,z}=positions.get(node.uid), key=`${x},${z}`;
    assert.equal(x%CELL,0); assert.equal(z%CELL,0); assert.ok(!used.has(key)); used.add(key);
    if(node.kind!=='element')continue;
    const {w,d,h}=specs.get(node.uid);
    assert.ok(CELL-Math.max(w,d)-.32>=5);
    for (const sign of [-1,1]) {
      assert.ok(bounds.containsPoint(new Vector3(x+sign*(w+.32)/2,ground+h,z+sign*(d+.32)/2)));
    }
    assert.ok(bounds.containsPoint(new Vector3(x,ground+h*.48,z+CELL/2)));
  }
  for (let i=0;i<domains.length;i++) for (const other of domains.slice(i+1)) {
    assert.ok(positions.get(domains[i].uid).distanceTo(positions.get(other.uid))>=112);
  }
});

test('shuttle follows clear streets at facade height; holding brightens only its window band', () => {
  const model=createMetro(world,new Scene()), route=fixture.roams[0].stops.map(uid=>model.buildings.get(uid));
  // THREE writes into a caller-owned color.
  const bandHex = b => {const c=new Color();b.band.batch.mesh.getColorAt(b.band.index,c);return c.getHexString();};
  const before=bandHex(route[0]);
  model.hold(route[0].el.uid); assert.notEqual(bandHex(route[0]),before);
  model.hold(route[1].el.uid); assert.equal(bandHex(route[0]),before); assert.notEqual(bandHex(route[1]),before);
  model.hold(null); assert.equal(bandHex(route[1]),before);
  for(let i=1;i<route.length;i++) {
    const a=route[i-1].anchor,b=route[i].anchor,path=streetLeg(a,b);
    assert.ok(path.getPoint(0).distanceTo(a)<1e-8);
    assert.ok(path.getPoint(1).distanceTo(b)<1e-8);
    for(let k=0;k<=64;k++) {
      const p=path.getPoint(k/64);
      assert.ok(p.y>=Math.min(a.y,b.y)-1e-8 && p.y<=Math.max(a.y,b.y)+1e-8);
      for(const el of world.elements) {
        const q=model.positions.get(el.uid),{w,d}=towerSpec(el);
        assert.ok(Math.abs(p.x-q.x)>w/2+2 || Math.abs(p.z-q.z)>d/2+2);
      }
    }
  }
});

test('overview and side-view extents contain bases, rooflines and the shuttle', () => {
  const layout=metroLayout(world);
  for(const dir of [new Vector3(.44,1,.48).normalize(),new Vector3(1.15,.49,.42).normalize()]) {
    const side=new Vector3(dir.z,0,-dir.x).normalize(), up=dir.clone().cross(side);
    const {target,width,height}=skylineFit(layout,dir);
    for (const {x,z,y,r,halfH} of layout.sites) {
      for (const dx of [-r,r]) for (const dz of [-r,r]) for (const dy of [-halfH,halfH]) {
        const q=new Vector3(x+dx,y+dy,z+dz).sub(target);
        assert.ok(Math.abs(q.dot(side))<=width/2+1e-8);
        assert.ok(Math.abs(q.dot(up))<=height/2+1e-8);
      }
    }
  }
});

test('towers wear more than one color, and street traffic actually moves', () => {
  const model = createMetro(world, new Scene());
  assert.ok(new Set([...model.buildings.values()].map(b => b.clad)).size > 1);
  const matrix = new Matrix4();
  const mesh = model.traffic;
  assert.ok(mesh && mesh.count >= 1);
  const samples = Math.min(mesh.count, 6);
  const at = () => {
    let text = '';
    for (let i = 0; i < samples; i++) {
      mesh.getMatrixAt(i, matrix);
      text += `${matrix.elements[12].toFixed(2)},${matrix.elements[14].toFixed(2)};`;
    }
    return text;
  };
  const before = at();
  model.cityLife(6);
  assert.notEqual(at(), before);
});

test('three districts each receive a veil and keep their own region', () => {
  const domains=Array.from({length:3},(_,i)=>({uid:`d${i}`,kind:'domain',title:`区${i}`}));
  const towns=domains.flatMap((domain,i)=>[{uid:`t${i}`,kind:'capability',title:`镇${i}`,parentUid:domain.uid}]);
  const layout=metroLayout({continent:fixture.continent,domains,towns,elements:[]});
  assert.deepEqual(layout.neighborhoods.map(item=>item.uid).sort(),['d0','d1','d2']);
  const model=createMetro({continent:fixture.continent,domains,towns,elements:[]},new Scene());
  assert.equal(model.districts.length,3);
  assert.ok(model.districts.every(item=>item.mesh.material.transparent&&item.w>0&&item.d>0));
});

test('empty and partial worlds still have usable bounds and distinct fallback sites', () => {
  const empty={...world,domains:[],towns:[],elements:[]};
  assert.ok(!metroLayout(empty).bounds.isEmpty());
  const partial=metroLayout({...empty,elements:world.elements});
  assert.equal(new Set(world.elements.map(el=>partial.positions.get(el.uid).toArray().join(','))).size,world.elements.length);
});
