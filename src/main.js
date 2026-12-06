import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import fixture from '../world/fixture.json';
import './style.css';

const loaded = await loadPublishedWorld(fixture);
const world = loaded.world;
const library = loaded.library;

function validWorld(published) {
  return Boolean(published?.continent?.uid && Array.isArray(published.places) && Array.isArray(published.roams));
}

async function loadPublishedWorld(fallback) {
  const params = new URLSearchParams(location.search);
  try {
    const catalogResponse = await fetch('/world/catalog.json', { cache: 'no-store' });
    if (catalogResponse.ok) {
      const catalog = await catalogResponse.json();
      const projects = Array.isArray(catalog.projects) ? catalog.projects : [];
      const project = projects.find((item) => item.id === params.get('project')) || projects.at(-1);
      const versions = project?.versions || [];
      const requested = Number(params.get('version'));
      const edition = versions.find((item) => item.version === requested) || versions.at(-1);
      if (edition?.file) {
        const response = await fetch(`/world/${edition.file}`, { cache: 'no-store' });
        if (response.ok) {
          const published = await response.json();
          if (validWorld(published)) {
            return {
              world: published,
              library: { projects, projectId: project.id, version: edition.version, publishedAt: edition.publishedAt },
            };
          }
        }
      }
    }
  } catch { /* 下面再试当前世界 */ }
  try {
    const response = await fetch('/world/current.json', { cache: 'no-store' });
    if (response.ok) {
      const published = await response.json();
      if (validWorld(published)) return { world: published, library: null };
    }
  } catch { /* 使用夹具 */ }
  return { world: fallback, library: null };
}

const $ = (id) => document.getElementById(id);
const tau = Math.PI * 2;
const ground = 2.4;
const seaLevel = -1.25;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const num = (n) => String(n).padStart(2, '0');
const unknown = '未知';
const field = (value) => value == null || value === '' ? unknown : String(value);
const places = new Map(world.places.map((p) => [p.uid, p]));
const ofKind = (kind) => world.places.filter((p) => p.kind === kind);
const domains = ofKind('domain'), towns = ofKind('capability'), elements = ofKind('element');
const roams = world.roams.filter((r) => r.source === 'declared' && r.stops.length && r.stops.every((uid) => places.get(uid)?.kind === 'element'));
const positions = new Map([[world.continent.uid, V()]]);
const encoder = new TextEncoder();

function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (const byte of encoder.encode(text)) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
}
const unit = (key) => fnv1a(key) / 0x100000000;
// Salt scenery separately; its density or ordering never moves a settlement.
function noise(key) {
  let h = fnv1a(`atlas:${key}`);
  h = Math.imul(h ^ (h >>> 16), 0x21f0aaad);
  h = Math.imul(h ^ (h >>> 15), 0x735a2d97);
  return ((h ^ (h >>> 15)) >>> 0) / 0x100000000;
}
for (const [nodes, radius] of [[domains, 70], [towns, 28], [elements, 14]]) {
  for (const p of nodes) {
    const a = unit(p.uid) * tau;
    const parent = positions.get(p.parentUid) ?? V();
    positions.set(p.uid, parent.clone().add(V(Math.cos(a) * radius, 0, Math.sin(a) * radius)));
  }
}
const pos = (node) => positions.get(typeof node === 'string' ? node : node.uid);
const landPoints = [...domains, ...towns, ...elements].map(pos);
const center = new THREE.Box3().setFromPoints(landPoints.length ? landPoints : [V()]).getCenter(V());
const discs = [...domains, ...towns, ...elements].map((p) => ({
  p: pos(p), r: p.kind === 'domain' ? 15 : p.kind === 'capability' ? 16.4 : ({ inland: 6.5, shore: 4.1, harbor: 2.1, warehouse: 6 })[p.biome] ?? 4,
}));
for (const d of domains) discs.push({ p: pos(d).clone().add(V(-7, 0, -6)), r: 12 });
function rayRadius(a) {
  const dx = Math.cos(a), dz = Math.sin(a);
  let longest = 12;
  for (const d of discs) {
    const x = d.p.x - center.x, z = d.p.z - center.z;
    const forward = x * dx + z * dz, side = x * dz - z * dx;
    if (Math.abs(side) <= d.r) longest = Math.max(longest, forward + Math.sqrt(d.r * d.r - side * side));
  }
  return longest;
}
const sides = 72;
// Cut small coves into the coast at docks without shifting their hashed sites.
const coves = elements.filter(p=>p.biome==='harbor').map(el=>{
  const p=pos(el), outward=p.clone().sub(pos(el.parentUid)??center).normalize();
  const bank=p.clone().addScaledVector(outward,-.6).sub(center), radius=bank.length();
  return {angle:Math.atan2(bank.z,bank.x),radius,width:Math.min(.45,6.6/Math.max(1,radius))};
});
const radii = Array.from({ length: sides }, (_, i) => {
  const a = i * tau / sides;
  let r = (rayRadius(a - .035) + 2 * rayRadius(a) + rayRadius(a + .035)) / 4
    + 1.3 + .8 * Math.sin(9 * a + .2) + .65 * noise(`edge.${i}`);
  for(const c of coves){
    const diff=Math.abs(Math.atan2(Math.sin(a-c.angle),Math.cos(a-c.angle)));
    if(diff<c.width)r=THREE.MathUtils.lerp(r,Math.min(r,c.radius),.5+.5*Math.cos(Math.PI*diff/c.width));
  }
  return r;
});
const coast = radii.map((r, i) => V(center.x + r * Math.cos(i * tau / sides), ground, center.z + r * Math.sin(i * tau / sides)));
function coastRadius(a) {
  const i = ((a / tau % 1 + 1) % 1) * sides, j = Math.floor(i) % sides;
  return THREE.MathUtils.lerp(radii[j], radii[(j + 1) % sides], i % 1);
}
function coastalPoint(a, factor) {
  const r = coastRadius(a) * factor;
  return V(center.x + Math.cos(a) * r, 0, center.z + Math.sin(a) * r);
}
const coastRatio = (x, z) => Math.hypot(x - center.x, z - center.z) / coastRadius(Math.atan2(z - center.z, x - center.x));
const palette = {
  ivory: '#fff0bd', plaster: '#f5da9f', timber: '#835735', wood: '#ad763f', woodLight: '#d49b53',
  roof: '#d7653d', roofLight: '#ee8d48', teal: '#397f71', tealDark: '#285e52',
  window: '#37584c', honey: '#ffcb65', stone: '#aba78c', pine: '#397c58', grass: '#8bb978',
  stoneLight: '#cbc5a5', stoneDark: '#8f8c75', brick: '#b56b4a', coral: '#e5694b', sky: '#4a93a8', skyDark: '#3a7a90',
  straw: '#ecbb58', canvas: '#fff0c1', iron: '#4f4135', leaf: '#7dab60', leafLight: '#97bc68',
};
// Shade (negative) or sun-bleach (positive) a palette color without leaving the family.
const tones = new Map(), toneMix = new THREE.Color();
function tone(color, amount) {
  const key = color + amount;
  if (!tones.has(key)) tones.set(key, `#${new THREE.Color(color).lerp(toneMix.set(amount < 0 ? '#33261f' : '#fff8de'), Math.abs(amount)).getHexString()}`);
  return tones.get(key);
}
const rawMats = new Map(), geomCache = new Map();
function cached(key, make) {
  if (!geomCache.has(key)) geomCache.set(key, make());
  return geomCache.get(key);
}
function raw(color) {
  if (!rawMats.has(color)) rawMats.set(color, new THREE.MeshBasicMaterial({ color }));
  return rawMats.get(color);
}
function shape(parent, geometry, color, x=0, y=0, z=0, sx=1, sy=1, sz=1) {
  const obj = new THREE.Mesh(geometry, raw(color));
  obj.position.set(x,y,z); obj.scale.set(sx,sy,sz); parent.add(obj); return obj;
}
function box(g,x,y,z,w,h,d,c) { return shape(g,cached('box',()=>new THREE.BoxGeometry()),c,x,y,z,w,h,d); }
function cyl(g,x,y,z,rt,rb,h,n,c) {
  const max = Math.max(rt,rb);
  const key = `c:${rt/max}:${rb/max}:${n}`;
  return shape(g,cached(key,()=>new THREE.CylinderGeometry(rt/max,rb/max,1,n)),c,x,y,z,max,h,max);
}
function rock(g,x,y,z,w,h,d,c) { return shape(g,cached('rock',()=>new THREE.IcosahedronGeometry(1,0)),c,x,y,z,w,h,d); }
function beam(g,a,b,width,color) {
  const dir=b.clone().sub(a), m=a.clone().add(b).multiplyScalar(.5);
  const obj=cyl(g,m.x,m.y,m.z,width,width,dir.length(),6,color);
  obj.quaternion.setFromUnitVectors(V(0,1,0),dir.normalize()); return obj;
}
function tri(g,points,color) {
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points.flatMap(p=>p.toArray()),3)); geo.computeVertexNormals();
  return shape(g,geo,color);
}
function quad(g,a,b,c,d,color) { return tri(g,[a,b,d,b,c,d],color); }
function lambert() { return new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true,side:THREE.DoubleSide}); }
const sceneryMat=lambert();
// Batch the tiny architectural pieces by feature, retaining an independent pick
// target and material for each building but not one draw call per roof tile.
function bake(group, material=sceneryMat) {
  group.updateWorldMatrix(true,true);
  const inverse=group.matrixWorld.clone().invert();
  const coords=[], colors=[], normals=[];
  const v=V(), normal=V(), transform=new THREE.Matrix4(), normMat=new THREE.Matrix3();
  group.traverse(o=>{
    if (!o.isMesh) return;
    transform.multiplyMatrices(inverse,o.matrixWorld); normMat.getNormalMatrix(transform);
    const geo=o.geometry, p=geo.attributes.position, n=geo.attributes.normal, idx=geo.index, col=o.material.color;
    for(let i=0;i<(idx?.count??p.count);i++) {
      const k=idx?idx.getX(i):i;
      v.fromBufferAttribute(p,k).applyMatrix4(transform);
      normal.fromBufferAttribute(n,k).applyNormalMatrix(normMat);
      coords.push(v.x,v.y,v.z); normals.push(normal.x,normal.y,normal.z); colors.push(col.r,col.g,col.b);
    }
  });
  const geometry=new THREE.BufferGeometry();
  for(const [name,arr] of [['position',coords],['normal',normals],['color',colors]]) geometry.setAttribute(name,new THREE.Float32BufferAttribute(arr,3));
  geometry.computeBoundingSphere();
  group.clear();
  const mesh=new THREE.Mesh(geometry,material); mesh.castShadow=true; mesh.receiveShadow=true; group.add(mesh); return mesh;
}

const scene=new THREE.Scene();
scene.background=new THREE.Color('#8acdc3');
const canvas=$('world'), stage=$('map-stage'), camera=new THREE.OrthographicCamera(-50,50,50,-50,.1,900);
let renderer;
try {
  renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
} catch { $('render-error').hidden=false; }
const controls=new OrbitControls(camera,canvas);
controls.enableDamping=true; controls.dampingFactor=.085; controls.enablePan=false;
controls.minPolarAngle=.12; controls.maxPolarAngle=Math.PI*.48; controls.minZoom=.65; controls.maxZoom=3;
controls.rotateSpeed=.55;
// A warmer key with a cooler sky fill: lit faces keep their color, shaded ones gain depth.
const sun=new THREE.DirectionalLight('#ffeec4',2.3);
sun.position.copy(center).add(V(-48,94,46)); sun.target.position.copy(center);
sun.castShadow=true; sun.shadow.mapSize.set(2048,2048);
Object.assign(sun.shadow.camera,{left:-63,right:63,top:65,bottom:-65,near:1,far:240});
sun.shadow.normalBias=.06; sun.shadow.bias=-.00022;
scene.add(sun,sun.target,new THREE.HemisphereLight('#f4f6e4','#b7d1b2',1.9));

const land=new THREE.Group(), decoration=new THREE.Group(), seaDecor=new THREE.Group(), foam=new THREE.Group();
scene.add(land,decoration,seaDecor,foam);
const sea=new THREE.Mesh(new THREE.PlaneGeometry(2000,2000),new THREE.MeshBasicMaterial({color:'#88cec5'}));
sea.rotation.x=-Math.PI/2; sea.position.set(center.x,seaLevel,center.z); scene.add(sea);
function ringPoint(p,f,y) { return V(center.x+(p.x-center.x)*f,y,center.z+(p.z-center.z)*f); }
function annulus(group,outer,inner,colors,key) {
  for(let i=0;i<outer.length;i++) {
    const j=(i+1)%outer.length,c=colors[Math.floor(noise(`${key}:${i}`)*colors.length)];
    quad(group,inner[i],inner[j],outer[j],outer[i],c);
  }
}
function strip(g,a,b,w,c,y) {
  const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
  if(length<.01)return;
  const x=-dz/length*w/2,z=dx/length*w/2;
  quad(g,V(a.x+x,y,a.z+z),V(b.x+x,y,b.z+z),V(b.x-x,y,b.z-z),V(a.x-x,y,a.z-z),c);
}
const lands=[.31,.61,.82,1].map((f,k)=>coast.map((p,i)=>ringPoint(p,f+(k===3?0:(noise(`meadow:${k}:${i}`)-.5)*.045),ground)));
const greens=['#95ba73','#9abe79','#9ac17b','#96bd76','#9bc37d','#a0c27b'];
for(let i=0;i<sides;i++) tri(land,[V(center.x,ground,center.z),lands[0][(i+1)%sides],lands[0][i]],greens[i%greens.length]);
for(let k=1;k<lands.length;k++) annulus(land,lands[k],lands[k-1],greens,`meadow${k}`);
// Loose clover and hay-colored patches break the lawn into meadows.
for(let i=0;i<54;i++) {
  const q=coastalPoint(noise(`pa${i}`)*tau,.1+.78*Math.sqrt(noise(`pf${i}`))),r=1.9+3.4*noise(`pr${i}`);
  const y=ground+.01+i*.0003,spin=noise(`ps${i}`)*tau,pts=[];
  for(let k=0;k<7;k++) {
    const t=spin+k*tau/7,reach=r*(.7+.5*noise(`pp${i}:${k}`));
    pts.push(V(q.x+Math.cos(t)*reach*1.3,y,q.z+Math.sin(t)*reach));
  }
  if(pts.some(p=>coastRatio(p.x,p.z)>.95))continue;
  const c=['#a5c97b','#8fb96f','#b0cd7f','#9dc57d','#89b46c'][i%5];
  for(let k=0;k<7;k++)tri(land,[V(q.x,y,q.z),pts[k],pts[(k+1)%7]],c);
}
let rim=lands.at(-1);
for(const [f,y,colors] of [
  [1.009,1.9,['#829f60','#91aa68']], [1.025,1.25,['#dab782','#dfbc80']],
  [1.034,-.2,['#bd8b63','#a87e5d','#c79567','#c69b71']], [1.056,-.64,['#d09f70','#c3946b']],
  [1.081,-.78,['#f2d394','#f4d99e']], [1.105,-1.34,['#efcf92','#e9c78a']],
]) {
  const next=coast.map(p=>ringPoint(p,f,y)); annulus(land,next,rim,colors,`cliff${f}`); rim=next;
}
// Concentric, irregular bands read as shallow water, with broken white surf.
const shallows=new THREE.Group(); scene.add(shallows);
let previous=coast.map(p=>ringPoint(p,1.095,seaLevel+.035));
for(const [f,c] of [[1.118,'#d8ecc5'],[1.15,'#c5e6c8'],[1.23,'#acdfc8'],[1.35,'#9bd9c9'],[1.5,'#90d3c7']]) {
  const next=coast.map((p,i)=>ringPoint(p,f+(noise(`tide${i}`)-.5)*.02,seaLevel+.035));
  annulus(shallows,next,previous,[c],'water'); previous=next;
}
for(let i=0;i<sides;i++) {
  const j=(i+1)%sides;
  if(noise(`foam${i}`)>=.35) {
    const a=ringPoint(coast[i],1.111,seaLevel+.08),b=ringPoint(coast[j],1.112,seaLevel+.08);
    strip(shallows,a,a.clone().lerp(b,.75),.19,'#f4f6e1',a.y);
  }
  // A second, thinner set of breakers rolls in further out.
  if(noise(`swell${i}`)>=.58) {
    const a=ringPoint(coast[i],1.172,seaLevel+.075),b=ringPoint(coast[j],1.168,seaLevel+.075);
    strip(shallows,a.clone().lerp(b,.2),a.clone().lerp(b,.72),.11,'#def0da',a.y);
  }
}
const flatWater=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
const waterBands=bake(shallows,flatWater); waterBands.castShadow=waterBands.receiveShadow=false;
// Broad, barely darker pools keep the open sea from reading as one flat sheet.
for(let i=0;i<44;i++) {
  const x=center.x+(noise(`dx${i}`)-.5)*520,z=center.z+(noise(`dz${i}`)-.5)*440,r=8+18*noise(`dr${i}`);
  const y=seaLevel+.01+i*.0005,spin=noise(`ds${i}`)*tau,pts=[];
  for(let k=0;k<8;k++) {
    const t=spin+k*tau/8,reach=r*(.7+.5*noise(`dp${i}:${k}`));
    pts.push(V(x+Math.cos(t)*reach*1.7,y,z+Math.sin(t)*reach));
  }
  if(pts.some(p=>coastRatio(p.x,p.z)<1.58))continue;
  const c=['#80c9c1','#84cbc3','#8fd2c9'][i%3];
  for(let k=0;k<8;k++)tri(seaDecor,[V(x,y,z),pts[k],pts[(k+1)%8]],c);
}
for(let i=0;i<900;i++) {
  const x=center.x+(noise(`wx${i}`)-.5)*340,z=center.z+(noise(`wz${i}`)-.5)*310;
  if(coastRatio(x,z)<1.17)continue;
  const len=.45+2.2*noise(`wl${i}`),y=seaLevel+.06,wide=.08+len*.021,c=i%4?'#a6dace':'#c6e8d8';
  // Three short runs make a shallow crest instead of a ruled line.
  const crest=[V(x,y,z),V(x+len*.3,y,z+len*.075),V(x+len*.7,y,z+len*.075),V(x+len,y,z)];
  for(let k=0;k<3;k++)strip(seaDecor,crest[k],crest[k+1],wide,c,y);
  if(i%4===0)strip(seaDecor,V(x+.3,0,z+.45),V(x+.4+len*.45,0,z+.47),.1,'#b3e1d3',y);
}
bake(seaDecor,flatWater).castShadow=false;
bake(land);

const canopy=[];
function tree(g,x,z,size,variety) {
  const base=ground+.03,turn=variety*41%tau;
  canopy.push([x,z,size]);
  cyl(g,x,base+.6*size,z,.17*size,.22*size,1.2*size,5,'#805e3b');
  if(variety<.58) {
    // Pines: three stacked tiers, lighter toward the tip and each a little turned.
    const tiers=variety<.3?['#3b7651','#468258','#548f5c']:['#55905b','#62995f','#73a666'];
    [[1.32,1.5,1.1],[2.02,1.38,.86],[2.72,1.3,.6]].forEach(([y,h,r],k)=>{
      cyl(g,x,base+y*size,z,0,r*size,h*size,6,tiers[k]).rotation.y=turn+k*.5;
    });
  } else if(variety<.66) {
    // Poplars: tall, narrow and yellow-green.
    rock(g,x,base+2.0*size,z,.62*size,1.35*size,.62*size,'#8cb55e').rotation.y=turn;
    rock(g,x,base+3.02*size,z,.43*size,.95*size,.43*size,'#a5c76a').rotation.y=turn+1;
  } else {
    // Broadleaf crowns; a few turn blossom-pink or gold, and some carry fruit.
    const [low,mid,high]=variety>=.97?['#d9a544','#e5b852','#f0cb6b']:variety>=.94?['#e0906c','#eba585','#f3bc9c']:['#75a35c','#88b162','#9cc06b'];
    rock(g,x,base+1.8*size,z,1.08*size,1.12*size,1.02*size,low).rotation.y=turn;
    rock(g,x-.44*size,base+2.2*size,z+.26*size,.68*size,.7*size,.66*size,mid).rotation.y=turn+2;
    rock(g,x+.36*size,base+2.5*size,z-.08*size,.74*size,.8*size,.76*size,high).rotation.y=turn+4;
    if(variety>=.86&&variety<.94)for(const [dx,dy,dz] of [[.7,1.7,.62],[-.2,1.45,.9],[.95,2.2,.2],[-.85,2,.5],[.2,2.75,.6]])
      rock(g,x+dx*size,base+dy*size,z+dz*size,.12*size,.12*size,.12*size,'#e8744a');
  }
}
function subGroup(parent,x,y,z) { const g=new THREE.Group();g.position.set(x,y,z); parent.add(g);return g; }
function flag(g,x,y,z,scale,color) {
  const top=y+scale*1.6,at=(dx,dy,dz)=>V(x+dx*scale,top+dy*scale,z+dz*scale);
  beam(g,V(x,y,z),V(x,top,z),scale*.055,'#805d3c');
  rock(g,x,top+scale*.04,z,scale*.09,scale*.09,scale*.09,palette.honey);
  // A swallow-tailed pennant, creased once so it reads as cloth in the wind.
  const a=at(0,-.03,0),b=at(0,-.56,0),c=at(.5,-.1,.17),d=at(.5,-.51,.17),e=at(1.03,-.07,-.04),f=at(1.03,-.53,-.04),notch=at(.78,-.3,.04);
  quad(g,a,c,d,b,color);tri(g,[c,e,notch,c,notch,d,d,notch,f],tone(color,.18));
}
function sail(g,x,y,z,w,h,c,side=1,band) {
  const luff=V(x,y,z),belly=V(x+side*w*.42,y+.1,z+.36),clew=V(x+side*w,y+.28,z),head=V(x,y+h,z);
  const cuts=band?[0,.2,.36,.999]:[0,.999],up=(p,t)=>p.clone().lerp(head,t);
  // Two facets give the cloth a belly; an optional colored band crosses both.
  for(let i=0;i<cuts.length-1;i++) {
    const t0=cuts[i],t1=cuts[i+1],col=band&&i===1?band:c;
    quad(g,up(luff,t0),up(belly,t0),up(belly,t1),up(luff,t1),col);
    quad(g,up(belly,t0),up(clew,t0),up(clew,t1),up(belly,t1),tone(col,-.08));
  }
}
// A faceted hull with a raised bow toward +X, a painted sheer strake and a plank deck.
function hull(g,length,width,height,color,strake,deck) {
  const rim=[[-.5,.46],[.14,.5],[.5,0],[.14,-.5],[-.5,-.46]],keel=[[-.42,.26],[.1,.3],[.36,0],[.1,-.3],[-.42,-.26]];
  const at=(i,t)=>{
    const a=keel[i],b=rim[i];
    return V(length*(a[0]+(b[0]-a[0])*t),height*(t-.2)+(i===2?height*.24*t:0),width*(a[1]+(b[1]-a[1])*t));
  };
  for(let i=0;i<5;i++) {
    const j=(i+1)%5;
    quad(g,at(i,0),at(j,0),at(j,.68),at(i,.68),color);quad(g,at(i,.68),at(j,.68),at(j,1),at(i,1),strake);
  }
  tri(g,[at(0,.9),at(1,.9),at(4,.9),at(1,.9),at(3,.9),at(4,.9),at(1,.9),at(2,.9),at(3,.9)],deck);
}
function vessel(g,style=0) {
  const [body,strake,main,jib]=[
    ['#84573a',palette.ivory,palette.canvas,'#dc7949'],
    ['#2f6a66',palette.honey,palette.canvas,palette.sky],
    ['#a9583f',palette.ivory,'#fbe6b4',palette.teal],
  ][style%3];
  hull(g,3.7,1.34,.66,body,strake,'#e6c084');
  box(g,-.8,.64,0,.86,.36,.66,palette.ivory);box(g,-.8,.85,0,1.0,.07,.8,body);
  box(g,-.36,.66,0,.02,.17,.36,palette.window);
  beam(g,V(.2,.4,0),V(.2,4.6,0),.062,'#7c5636');
  sail(g,.12,1.1,0,1.9,3.2,main,-1,jib);sail(g,.3,.9,0,1.3,2.6,jib);
  tri(g,[V(.2,4.62,0),V(.2,4.3,0),V(-.52,4.45,.06)],jib);
}
function skiff(g) {
  hull(g,2.3,1,.44,palette.sky,palette.ivory,'#e6c084');
  for(const x of [-.5,.3])box(g,x,.3,0,.2,.05,.84,palette.woodLight);
  for(const side of [-1,1]) {
    beam(g,V(-.05,.36,side*.34),V(.62,.14,side*1.2),.03,palette.wood);
    box(g,.66,.12,side*1.25,.24,.03,.12,palette.woodLight);
  }
  // Somebody is out fishing.
  box(g,-.5,.52,0,.26,.36,.3,palette.coral);rock(g,-.5,.82,0,.13,.13,.13,'#f0c18f');
  cyl(g,-.5,.95,0,.03,.27,.14,7,palette.straw);
  beam(g,V(-.42,.6,.12),V(-1.25,1.5,.5),.018,palette.timber);beam(g,V(-1.25,1.5,.5),V(-1.3,-.05,.55),.008,palette.ivory);
}
// Pale water and a broken ring of foam around anything that sits in the sea.
function wake(x,z,rx,rz,rot=0) {
  const c=Math.cos(rot),s=Math.sin(rot),y=seaLevel+.066,n=12;
  const at=(a,k,h)=>V(x+(c*Math.cos(a)*rx+s*Math.sin(a)*rz)*k,h,z+(c*Math.sin(a)*rz-s*Math.cos(a)*rx)*k);
  for(let i=0;i<n;i++) {
    const a=i*tau/n;
    tri(foam,[V(x,y,z),at(a,1,y),at(a+tau/n,1,y)],'#b6e3d1');
    if(noise(`wake:${x.toFixed(1)}:${z.toFixed(1)}:${i}`)>.3)strip(foam,at(a,1.03,y+.012),at(a+tau/n*.7,1.03,y+.012),.13,'#f2f6e3',y+.012);
  }
}
const harbors=elements.filter(el=>el.biome==='harbor').map(el=>{
  const p=pos(el),ahead=p.clone().sub(pos(el.parentUid)??center).setY(0).normalize();
  return {p,ahead,across:V(ahead.z,0,-ahead.x)};
});
function boat(a,f,size,rot,style=0) {
  const p=coastalPoint(a,f);
  if(harbors.some(h=>Math.hypot(h.p.x-p.x,h.p.z-p.z)<13))return;
  const g=subGroup(decoration,p.x,seaLevel,p.z);
  g.rotation.y=rot; g.scale.setScalar(size);
  if(style<3){vessel(g,style);wake(p.x,p.z,2.5*size,1.2*size,rot);}
  else{skiff(g);wake(p.x,p.z,1.7*size,.95*size,rot);}
}
boat(2.53,1.40,1.05,-.35); boat(-.24,1.54,.77,-.65,1);
boat(4.25,1.66,.88,2.3,2); boat(.98,1.2,.9,.6,3); boat(5.6,1.19,.9,-1.9,3);
function beacon(x,y,z) {
  const g=subGroup(decoration,x,y,z);
  cyl(g,0,.12,0,.6,.7,.24,8,palette.stone);
  [palette.coral,palette.ivory,palette.coral].forEach((c,i)=>cyl(g,0,.5+i*.52,0,.4-i*.05,.45-i*.05,.52,8,c));
  cyl(g,0,1.85,0,.5,.5,.08,8,palette.iron);cyl(g,0,2.06,0,.24,.24,.34,6,palette.honey);
  cyl(g,0,2.38,0,.04,.36,.3,8,palette.coral);rock(g,0,2.56,0,.06,.06,.06,palette.honey);
}
function buoy(x,z,color) {
  const g=subGroup(decoration,x,seaLevel,z);g.rotation.z=.13;
  cyl(g,0,.12,0,.34,.42,.44,8,color);cyl(g,0,.46,0,.2,.34,.26,8,palette.ivory);cyl(g,0,.74,0,.13,.2,.3,8,color);
  beam(g,V(0,.85,0),V(0,1.3,0),.025,palette.iron);rock(g,0,1.36,0,.09,.09,.09,palette.honey);
  wake(x,z,.8,.8);
}
function gull(x,y,z,rot) {
  const g=subGroup(decoration,x,y,z);g.rotation.y=rot;
  for(const side of [-1,1]) {
    const root=V(0,0,.12),back=V(0,0,-.1),elbow=V(side*.4,.17,.02),trail=V(side*.36,.14,-.17),tip=V(side*.86,.03,-.1);
    quad(g,root,elbow,trail,back,'#fffdf2');tri(g,[elbow,tip,trail],'#c9d6d2');
  }
  rock(g,0,-.01,.04,.07,.07,.21,'#fffdf2');rock(g,0,0,.26,.03,.03,.05,palette.honey);
}
for(const [k,[a,f,s]] of [[-2.52,1.23,1.8],[.23,1.28,1.3],[1.77,1.30,1.45],[-.96,1.31,1.0]].entries()) {
  const p=coastalPoint(a,f);
  for(let i=0;i<4;i++) {
    const t=i*.9, size=(1-i*.17)*s,x=p.x+Math.cos(t)*i,z=p.z+Math.sin(t)*i;
    if(harbors.some(h=>Math.hypot(h.p.x-x,h.p.z-z)<9+size))continue;
    rock(decoration,x,seaLevel+.04,z,size,1.2*size,.87*size,i%2?'#9ca492':'#84958b');
    wake(x,z,size*1.3,size*1.15);
  }
  if(k===0&&!harbors.some(h=>Math.hypot(h.p.x-p.x,h.p.z-p.z)<9+s))beacon(p.x,seaLevel+.86*s,p.z);
}
// Port and starboard markers off each pier, and a few gulls working the coast.
for(const h of harbors) {
  for(const [side,color] of [[-1,palette.coral],[1,palette.teal]]) {
    const q=h.p.clone().addScaledVector(h.ahead,10.5).addScaledVector(h.across,side*3.6);
    if(coastRatio(q.x,q.z)>1.2)buoy(q.x,q.z,color);
  }
  const g=h.p.clone().addScaledVector(h.ahead,5).addScaledVector(h.across,2.5);
  gull(g.x,ground+5.6,g.z,Math.atan2(h.across.x,h.across.z));
}
for(let i=0;i<7;i++) {
  const p=coastalPoint(noise(`gull.a${i}`)*tau,1.07+.3*noise(`gull.f${i}`));
  gull(p.x,seaLevel+4.4+3.4*noise(`gull.y${i}`),p.z,noise(`gull.r${i}`)*tau);
}
const roads=[];
function path(a,b,key,width) {
  const dx=b.x-a.x,dz=b.z-a.z,curve=(noise(`${key}.bend`)-.5)*.19;
  const mid=a.clone().lerp(b,.49);mid.x-=dz*curve;mid.z+=dx*curve;
  for(const [k,[p,q]] of [[a,mid],[mid,b]].entries()) {
    roads.push([p,q]);
    strip(decoration,p,q,width+.35,'#b9b378',ground+.035);
    strip(decoration,p,q,width,'#e1c68a',ground+.055);
    strip(decoration,p,q,width*.42,'#ecd69e',ground+.064);
    // Kerb stones, kept clear of the plazas and doorsteps at either end.
    const run=p.distanceTo(q)||1,ux=(q.x-p.x)/run,uz=(q.z-p.z)/run,count=Math.floor(run/2.3);
    for(let i=1;i<count;i++) {
      const x=p.x+ux*run*i/count,z=p.z+uz*run*i/count;
      if(Math.hypot(x-a.x,z-a.z)<4.4||Math.hypot(x-b.x,z-b.z)<4.4)continue;
      const off=((i+k)%2?1:-1)*(width/2+.3),size=.13+.1*noise(`${key}.kerb${k}:${i}`);
      rock(decoration,x-uz*off,ground+.07,z+ux*off,size*1.3,size*.8,size,i%3?'#cfc49c':'#b3ad8d');
    }
  }
  cyl(decoration,mid.x,ground+.04,mid.z,width*.52,width*.52,.06,8,'#e1c68a');
  cyl(decoration,mid.x,ground+.05,mid.z,width*.22,width*.22,.06,8,'#ecd69e');
  // The bend carries a fingerpost on town roads and a lantern on lanes.
  const reach=Math.hypot(dx,dz)||1,aside=width/2+.55,post=subGroup(decoration,mid.x+dz/reach*aside,ground,mid.z-dx/reach*aside);
  post.rotation.y=Math.atan2(dx,dz)+Math.PI/2;
  if(width>1.2) {
    beam(post,V(),V(0,1.55,0),.05,palette.timber);
    box(post,.2,1.3,0,.6,.2,.05,palette.ivory);tri(post,[V(.5,1.4,0),V(.5,1.2,0),V(.66,1.3,0)],palette.ivory);
    box(post,-.18,1.02,0,.54,.18,.05,palette.woodLight);tri(post,[V(-.45,1.11,0),V(-.45,.93,0),V(-.6,1.02,0)],palette.woodLight);
  } else lamp(post,0,0,0,1.15);
}
function lamp(g,x,y,z,height) {
  beam(g,V(x,y,z),V(x,y+height,z),.045,palette.iron);
  box(g,x,y+height+.13,z,.22,.26,.22,palette.honey);
  cyl(g,x,y+height+.33,z,.02,.21,.14,4,palette.iron).rotation.y=Math.PI/4;
}
for(const t of towns) if(pos(t.parentUid)) path(pos(t.parentUid),pos(t),t.uid,1.42);
for(const el of elements) if(pos(el.parentUid)) path(pos(el.parentUid),pos(el),el.uid,.99);
const ponds=[];
for(const el of elements.filter(p=>p.biome==='shore')){
  const p=pos(el),outward=p.clone().sub(pos(el.parentUid)??center).normalize();
  const bank=p.clone().addScaledVector(outward,4.7);
  if(coastRatio(bank.x,bank.z)>.94)continue;
  ponds.push(bank);
  for(const [w,d,y,color] of [[3.4,2.25,.042,'#d7c78c'],[2.97,1.93,.077,'#85c4b8'],[2.38,1.49,.104,'#68aaa6']]){
    const patch=cyl(decoration,bank.x,ground+y,bank.z,1,1,.04,10,color);patch.scale.set(w,.04,d);
  }
  for(let i=0;i<5;i++) {
    const tall=.53+i%2*.25;
    cyl(decoration,bank.x-2.28+i*.27,ground+.28,bank.z+1.12,.06,.10,tall,4,'#759254');
    if(i%2)cyl(decoration,bank.x-2.28+i*.27,ground+.3+tall/2,bank.z+1.12,.07,.07,.22,5,'#7a5335');
  }
  // Lily pads, one in bloom, and a duck.
  for(const [dx,dz,r] of [[-.95,.3,.3],[.7,-.5,.26],[1.25,.35,.2],[-.2,-.7,.17]]) {
    cyl(decoration,bank.x+dx,ground+.135,bank.z+dz,r,r,.02,7,'#7fb36b');
    if(r>.28)rock(decoration,bank.x+dx+.04,ground+.18,bank.z+dz,.08,.06,.08,'#f8cfc5');
  }
  rock(decoration,bank.x+.15,ground+.22,bank.z+.2,.2,.13,.14,'#fffbee');
  rock(decoration,bank.x+.33,ground+.34,bank.z+.2,.09,.09,.08,'#fffbee');
  rock(decoration,bank.x+.43,ground+.33,bank.z+.2,.05,.025,.035,palette.honey);
}
function segmentDistance(x,z,[a,b]) {
  const dx=b.x-a.x,dz=b.z-a.z;
  const t=THREE.MathUtils.clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz||1),0,1);
  return Math.hypot(x-a.x-t*dx,z-a.z-t*dz);
}
const extent=Math.max(...radii);
for(let i=0;i<620;i++) {
  const x=center.x+(noise(`tx${i}`)-.5)*extent*2,z=center.z+(noise(`tz${i}`)-.5)*extent*2;
  if(coastRatio(x,z)>.97 || landPoints.some(p=>Math.hypot(p.x-x,p.z-z)<4.4) || ponds.some(p=>Math.hypot(p.x-x,p.z-z)<3.6) || roads.some(r=>segmentDistance(x,z,r)<1.6))continue;
  const grove=(Math.sin(x*.31)*Math.cos(z*.27)+1)*.5;
  if(noise(`tv${i}`)<grove*.62) tree(decoration,x,z,.64+noise(`th${i}`)*.9,noise(`tt${i}`));
  else if(i%9===0) {
    rock(decoration,x,ground+.12,z,.72,.54,.56,'#9baf88').rotation.y=i;
    rock(decoration,x+.64,ground+.06,z+.3,.3,.24,.26,'#afbd98');
    if(i%2)rock(decoration,x-.08,ground+.52,z,.4,.1,.32,'#86b267');
  }
  else if(i%3===0) {
    // Flower drifts in a handful of meadow colors, each with a leaf at its foot.
    const c=['#e4ce68','#f1edc0','#ee9a7c','#e4ce68','#cfb1dd','#fff6dc'][i/3%6];
    for(let j=0;j<4;j++) {
      const fx=x+(j<3?j*.27:.1),fz=z+(j<3?Math.sin(j)*.34:.6);
      cyl(decoration,fx,ground+.18,fz,.14,.08,.23,5,c);
      rock(decoration,fx+.1,ground+.06,fz+.05,.13,.045,.09,'#6f9f5b');
    }
  }
  else if(i%7===0) {
    rock(decoration,x,ground+.3,z,.55,.42,.5,palette.leaf).rotation.y=i;
    rock(decoration,x+.42,ground+.24,z+.16,.36,.3,.34,palette.leafLight);
    if(i%2)for(const [bx,by,bz] of [[.2,.58,.3],[-.25,.46,.36],[.52,.4,.4]])rock(decoration,x+bx,ground+by,z+bz,.07,.07,.07,palette.coral);
  }
  else if(i%5===0) for(let j=0;j<3;j++)cyl(decoration,x+j*.17-.17,ground+.2,z+j%2*.15,0,.09,.4+j%2*.14,4,j%2?'#7cab5f':'#6c9c58');
}
// A small flock grazes the open meadow around each mill, wherever the scatter left room.
function sheep(x,z,turn) {
  const g=subGroup(decoration,x,ground,z),dark='#4c4038';g.rotation.y=turn;
  rock(g,0,.42,0,.42,.3,.3,'#fff7de');rock(g,-.16,.5,0,.26,.24,.27,'#fffbea');rock(g,.44,.52,0,.15,.16,.13,dark);
  for(const side of [-1,1]) {
    box(g,.42,.63,side*.13,.05,.05,.1,dark);
    for(const leg of [-.2,.2])cyl(g,leg,.12,side*.13,.04,.04,.24,4,dark);
  }
}
for(const d of domains) for(let i=0,herd=0;i<28&&herd<6;i++) {
  const a=noise(`sheep.a${d.uid}${i}`)*tau,r=5.2+5.6*noise(`sheep.r${d.uid}${i}`),x=pos(d).x+Math.cos(a)*r,z=pos(d).z+Math.sin(a)*r;
  if(coastRatio(x,z)>.9 || landPoints.some(p=>Math.hypot(p.x-x,p.z-z)<4.6) || ponds.some(p=>Math.hypot(p.x-x,p.z-z)<3.4)
    || roads.some(road=>segmentDistance(x,z,road)<1.5) || canopy.some(([tx,tz,size])=>Math.hypot(tx-x,tz-z)<1+size))continue;
  sheep(x,z,noise(`sheep.t${d.uid}${i}`)*tau);herd++;
}
// Flotsam, shells and the odd parasol on the sand below the cliffs.
for(let i=0;i<sides;i++) {
  const pick=noise(`beach${i}`),j=(i+1)%sides;
  if(pick<.38)continue;
  const along=coast[j].clone().sub(coast[i]).setY(0).normalize(),q=ringPoint(coast[i].clone().lerp(coast[j],.15+.7*noise(`beach.t${i}`)),1.068,-.69);
  if(harbors.some(h=>Math.hypot(h.p.x-q.x,h.p.z-q.z)<7.5))continue;
  const step=d=>V(q.x+along.x*d,q.y,q.z+along.z*d);
  if(pick<.6) {
    rock(decoration,q.x,q.y+.08,q.z,.36,.26,.3,'#b9b196').rotation.y=i;
    rock(decoration,step(.5).x,q.y+.04,step(.5).z,.18,.14,.16,'#a7a38c');
  } else if(pick<.74) {
    beam(decoration,step(-.6).setY(q.y+.07),step(.65).setY(q.y+.11),.075,'#a08460');
    beam(decoration,step(.1).setY(q.y+.09),V(step(.3).x+along.z*.4,q.y+.2,step(.3).z-along.x*.4),.04,'#a08460');
  } else if(pick<.88) {
    rock(decoration,q.x,q.y+.03,q.z,.17,.04,.17,palette.coral).rotation.y=i;
    rock(decoration,step(.45).x,q.y+.04,step(.45).z,.1,.06,.08,'#fff4d6');
    rock(decoration,step(-.4).x,q.y+.03,step(-.4).z,.07,.05,.07,'#f4d9c2');
  } else {
    beam(decoration,q,V(q.x+.1,q.y+1.12,q.z),.03,palette.ivory);
    cyl(decoration,q.x+.1,q.y+1.08,q.z,.08,.64,.28,8,i%2?palette.coral:palette.sky);
    cyl(decoration,q.x+.1,q.y+1.25,q.z,.02,.24,.08,8,palette.ivory);
    box(decoration,step(.85).x,q.y+.03,step(.85).z,.46,.03,.9,palette.honey).rotation.y=Math.atan2(along.x,along.z);
  }
}
// Extrude a roof profile ([x,y] pairs, eave to eave) along local Z: a lit skin, a
// darker soffit, and boards closing every edge so the roof has real thickness.
function roofSpan(g,profile,z,colors,trim,thick=.17) {
  const at=([x,y],e,drop=0)=>V(x,y-drop,e);
  for(let i=0;i<profile.length-1;i++) {
    const a=profile[i],b=profile[i+1],c=colors[i];
    quad(g,at(a,z),at(b,z),at(b,-z),at(a,-z),c);
    quad(g,at(a,z,thick),at(b,z,thick),at(b,-z,thick),at(a,-z,thick),tone(c,-.4));
    for(const e of [z,-z])quad(g,at(a,e),at(b,e),at(b,e,thick),at(a,e,thick),trim);
  }
  for(const p of [profile[0],profile.at(-1)])quad(g,at(p,z),at(p,-z),at(p,-z,thick),at(p,z,thick),trim);
}
function roofHeight(profile,x) {
  for(let i=0;i<profile.length-1;i++) {
    const [x0,y0]=profile[i],[x1,y1]=profile[i+1];
    if(x>=x0&&x<=x1)return THREE.MathUtils.lerp(y0,y1,(x-x0)/(x1-x0||1));
  }
  return profile[0][1];
}
// Raised courses along each slope, and the wall that fills in under a gable end.
function courses(g,profile,z,color,rows) {
  for(let i=0;i<profile.length-1;i++) {
    const [x0,y0]=profile[i],[x1,y1]=profile[i+1];
    for(let k=1;k<=rows;k++) {
      const f=k/(rows+1);
      box(g,x0+(x1-x0)*f,y0+(y1-y0)*f+.01,0,.09,.05,z*2-.08,color).rotation.z=Math.atan2(y1-y0,x1-x0);
    }
  }
}
function gable(g,profile,half,z,base,color,thick=.17) {
  const xs=[-half,...profile.map(p=>p[0]).filter(x=>Math.abs(x)<half),half];
  const top=x=>Math.max(base,roofHeight(profile,x)-thick);
  for(let i=0;i<xs.length-1;i++)quad(g,V(xs[i],base,z),V(xs[i+1],base,z),V(xs[i+1],top(xs[i+1]),z),V(xs[i],top(xs[i]),z),color);
}
function roof(g,w,d,eave,rise,c1,c2,trim=tone(c1,-.3)) {
  const profile=[[-w/2,eave],[0,eave+rise],[w/2,eave]];
  roofSpan(g,profile,d/2,[c1,c2],trim);
  beam(g,V(0,eave+rise+.02,-d/2-.05),V(0,eave+rise+.02,d/2+.05),.1,trim);
  return profile;
}
// `side` is true for a +X wall, or any Y rotation; `shutter` adds a painted pair.
function windowPane(g,x,y,z,w,h,side=false,shutter) {
  const pane=subGroup(g,x,y,z);pane.rotation.y=side===true?Math.PI/2:Number(side)||0;
  box(pane,0,0,0,w+.12,h+.12,.09,palette.timber);box(pane,0,0,.052,w,h,.06,palette.window);
  box(pane,0,0,.095,.075,h,.042,palette.honey); box(pane,0,-h*.06,.097,w,.068,.042,palette.honey);
  tri(pane,[V(-w*.42,h*.42,.084),V(-w*.1,h*.42,.084),V(-w*.42,h*.08,.084)],'#6f9c8d');
  box(pane,0,-h*.55,.08,w+.24,.12,.19,palette.woodLight);
  if(shutter)for(const s of [-1,1]) {
    box(pane,s*(w/2+.23),0,.03,.3,h+.1,.06,shutter);
    for(const dy of [-.22,.22])box(pane,s*(w/2+.23),dy*h,.065,.22,.04,.02,tone(shutter,-.28));
  }
}
function crate(g,x,y,z,s) {
  box(g,x,y+s*.5,z,s,s,s,'#b7874e');
  for(const dx of [-.4,.4])box(g,x+dx*s,y+s*.51,z+s*.51,.10*s,.89*s,.07*s,'#7c5c37');
  const slat=box(g,x,y+s*.51,z+s*.55,.10*s,1.08*s,.065*s,'#e0ad65');slat.rotation.z=-.75;
  box(g,x,y+s*1.005,z,s*.9,s*.03,s*.16,'#e0ad65');
}
function barrel(g,x,y,z,s=1) {
  cyl(g,x,y+.42*s,z,.27*s,.27*s,.84*s,8,'#a8703f');cyl(g,x,y+.42*s,z,.31*s,.31*s,.4*s,8,'#b57c47');
  for(const h of [.17,.67])cyl(g,x,y+h*s,z,.3*s,.3*s,.06*s,8,palette.iron);
  cyl(g,x,y+.85*s,z,.23*s,.23*s,.02*s,8,'#c99a5f');
}
function sack(g,x,y,z,s=1) {
  rock(g,x,y+.25*s,z,.33*s,.29*s,.28*s,'#ecdcae');rock(g,x,y+.55*s,z,.12*s,.09*s,.12*s,'#cdb886');
}
function fence(g,a,b) {
  const n=Math.max(1,Math.round(a.distanceTo(b)/.72));
  for(let i=0;i<=n;i++){const p=a.clone().lerp(b,i/n);box(g,p.x,p.y+.27,p.z,.08,.54,.08,palette.woodLight);}
  for(const h of [.2,.42])beam(g,V(a.x,a.y+h,a.z),V(b.x,b.y+h,b.z),.028,palette.woodLight);
}
// A sagging line of pennants between two points.
function bunting(g,a,b,count,sag=.35) {
  const colors=[palette.coral,palette.honey,palette.ivory,palette.sky,palette.teal];
  let last=a;
  for(let i=1;i<=count;i++) {
    const t=i/count,p=a.clone().lerp(b,t);p.y-=sag*4*t*(1-t);
    beam(g,last,p,.014,palette.iron);
    const m=last.clone().lerp(p,.5),half=p.clone().sub(last).multiplyScalar(.36);
    tri(g,[m.clone().sub(half),m.clone().add(half),V(m.x,m.y-.42,m.z)],colors[i%colors.length]);
    last=p;
  }
}
// Shore: a timber-framed cottage under a steep tiled gable, sea-blue joinery,
// a lean-to wing hung with a life ring and net floats, and a smoking chimney.
function house(g) {
  const foot='#a69877',wall=palette.ivory,wing='#f3daa3',blue=palette.sky;
  box(g,-.25,.22,0,3.76,.44,3.36,foot);box(g,1.9,.2,-.3,1.24,.4,2.44,foot);
  box(g,-.25,1.56,0,3.3,2.26,2.9,wall);
  for(const x of [-1.86,1.36])for(const z of [-1.41,1.41])box(g,x,1.56,z,.19,2.3,.19,palette.timber);
  box(g,-.25,.54,0,3.42,.15,3.02,palette.timber);box(g,-.25,2.62,0,3.46,.17,3.06,palette.wood);
  const top=subGroup(g,-.25,0,0),profile=roof(top,4.3,3.72,2.38,1.9,palette.roof,palette.roofLight,palette.ivory);
  courses(top,profile,1.86,tone(palette.roof,-.16),3);
  for(const z of [-1.45,1.45])gable(top,profile,1.65,z,2.69,wall);
  cyl(top,0,3.22,1.47,.34,.34,.08,8,palette.timber).rotation.x=Math.PI/2;
  cyl(top,0,3.22,1.5,.24,.24,.08,8,palette.window).rotation.x=Math.PI/2;
  box(top,0,3.22,1.545,.05,.46,.02,palette.honey);box(top,0,3.22,1.545,.46,.05,.02,palette.honey);
  box(top,0,3.86,1.47,.12,.56,.07,palette.timber);
  box(g,.62,3.84,-.72,.56,1.46,.6,palette.brick);box(g,.62,4.62,-.72,.72,.13,.76,tone(palette.brick,-.28));
  for(const z of [-.86,-.58])cyl(g,.62,4.75,z,.08,.1,.15,6,'#c98a5e');
  for(const [x,y,z,r] of [[.74,5.02,-.7,.16],[.98,5.27,-.62,.22],[1.32,5.5,-.5,.28]])rock(g,x,y,z,r,r*.86,r*.92,'#fffbec');
  // door under a small hood, with a lit pane and a stone step
  box(g,-1.02,1.17,1.47,.98,1.52,.1,palette.timber);box(g,-1.02,1.13,1.5,.76,1.38,.1,blue);
  box(g,-1.02,1.5,1.56,.44,.38,.02,'#ffe3a0');box(g,-1.02,.84,1.56,.5,.06,.02,tone(blue,-.3));
  rock(g,-.73,1.1,1.57,.05,.05,.05,palette.honey);
  box(g,-1.02,.3,1.84,1.3,.2,.6,palette.stoneLight);
  box(g,-1.02,2.12,1.76,1.4,.09,.7,palette.roof).rotation.x=.4;
  for(const x of [-1.62,-.42])beam(g,V(x,1.76,1.47),V(x,2,1.98),.035,palette.timber);
  windowPane(g,.52,1.68,1.47,.74,.72,false,blue);
  box(g,.52,1.02,1.66,1,.17,.26,palette.woodLight);rock(g,.52,1.12,1.67,.48,.05,.1,'#6f9f5b');
  for(let i=0;i<5;i++)rock(g,.14+i*.19,1.19,1.69,.1,.1,.09,[palette.coral,palette.honey,'#fff6d8'][i%3]);
  windowPane(g,-1.91,1.68,.35,.74,.72,-Math.PI/2,blue);windowPane(g,-.25,1.68,-1.46,.8,.72,Math.PI,blue);
  for(const [y,z,s] of [[1,-1,.42],[1.55,-1.08,.34],[2.05,-.98,.28]])rock(g,-1.93,y,z,.08,s,s*.9,'#73a25c');
  // lean-to wing on the camera side
  box(g,1.9,1.1,-.3,1.02,1.42,2.2,wing);
  for(const z of [-1.4,.8])tri(g,[V(1.39,1.8,z),V(2.41,1.8,z),V(1.39,2.26,z)],wing);
  box(g,2,2.05,-.3,1.5,.14,2.56,palette.roof).rotation.z=-.46;
  windowPane(g,2.42,1.2,-.35,.62,.5,true);
  cyl(g,1.9,1.18,.83,.3,.3,.09,10,palette.coral).rotation.x=Math.PI/2;
  cyl(g,1.9,1.18,.85,.15,.15,.09,10,wing).rotation.x=Math.PI/2;
  for(const [dx,dy] of [[.225,0],[-.225,0],[0,.225],[0,-.225]])box(g,1.9+dx,1.18+dy,.88,.15,.15,.02,palette.ivory);
  beam(g,V(2.5,1.66,-1.25),V(2.5,1.66,.65),.014,palette.iron);
  for(const [z,c] of [[-1.05,palette.coral],[-.74,palette.honey],[.42,blue]]) {
    beam(g,V(2.5,1.66,z),V(2.5,1.46,z),.01,palette.iron);rock(g,2.5,1.38,z,.1,.12,.1,c);
  }
  barrel(g,1.95,0,1.32,.78);
  rock(g,-2.08,.3,1.92,.5,.4,.45,palette.leaf);rock(g,-1.78,.22,2.2,.3,.26,.28,palette.leafLight);
  beam(g,V(-.05,0,2.3),V(-.05,.72,2.3),.035,palette.timber);box(g,-.05,.82,2.3,.24,.2,.36,palette.coral);
  box(g,.08,.92,2.2,.02,.16,.1,palette.honey);
}
// Harbor: a stone quay, a stair down to a planked T-head pier at the waterline, a harbor office
// with a striped awning, a signal mast dressed with bunting, a cargo derrick and,
// where there is really water, a sailboat at the berth.
function dock(g) {
  // The group is already placed and scaled when this runs, so the water line and
  // the open water around the pier can be read back without moving the site.
  const s=g.scale.x,turn=g.rotation.y,ahead=V(Math.sin(turn),0,Math.cos(turn)),across=V(ahead.z,0,-ahead.x);
  const water=(seaLevel-g.position.y)/g.scale.y;
  // The pier rides just above the tide on short piles; a stair brings the quay down to it.
  const fall=Math.max(0,.6-water-.55/g.scale.y),pier=subGroup(g,0,-fall,0),foot=water+fall-1;
  const wet=(x,z)=>{
    const q=g.position.clone().addScaledVector(across,x*s).addScaledVector(ahead,z*s);
    return coastRatio(q.x,q.z)>1.13;
  };
  box(g,0,-.82,-1.25,3.5,2.6,2.1,palette.stone);box(g,0,.5,-1.25,3.66,.14,2.26,palette.stoneLight);
  for(const [x,y] of [[-1.1,-.25],[.45,-.8],[1.2,-.15],[-.35,-1.4]])box(g,x,y,-.19,.62,.3,.04,palette.stoneDark);
  const steps=Math.max(1,Math.round(fall/.38)),run=2.4,rise=fall/steps,tread=run/steps;
  for(let k=1;k<=steps;k++)box(g,0,.52-k*rise,-.2+(k-.5)*tread,1.5,.1,tread+.06,k%3===1?'#d9a765':'#c89152');
  for(const x of [-.78,.78]) {
    const stringer=[V(x,.42,-.2),V(x,.45-fall,2.2)],rail=[V(x,1.32,-.2),V(x,1.35-fall,2.2)];
    beam(g,...stringer,.07,palette.timber);beam(g,...rail,.035,palette.woodLight);
    for(const f of [0,.5,1])beam(g,stringer[0].clone().lerp(stringer[1],f),rail[0].clone().lerp(rail[1],f),.04,palette.timber);
  }
  box(pier,0,.35,3,2.06,.26,1.7,palette.timber);box(pier,0,.35,4.5,3.3,.26,1.5,palette.timber);
  for(let i=0;i<4;i++)box(pier,0,.54,2.22+i*.46,2.3,.12,.42,i%3===1?'#d9a765':'#c89152');
  for(let i=0;i<3;i++)box(pier,0,.54,4.04+i*.47,3.5,.12,.43,i%2?'#d9a765':'#c89152');
  const pile=(x,z,post)=>{
    cyl(pier,x,(foot+.42)/2,z,.17,.2,.42-foot,7,palette.timber);
    if(post){cyl(pier,x,.8,z,.19,.19,.42,7,palette.timber);cyl(pier,x,1.05,z,.23,.23,.1,7,palette.woodLight);}
  };
  for(const z of [2.6,3.5])for(const x of [-.95,.95])pile(x,z,true);
  for(const x of [-1.5,1.5]){pile(x,5.02,true);pile(x,3.98,false);}
  for(const x of [-.95,.95]) {
    const dip=V(x,.82,3.05);
    beam(pier,V(x,.98,2.6),dip,.03,palette.ivory);beam(pier,dip,V(x,.98,3.5),.03,palette.ivory);
  }
  // harbor office on the quay
  const hut=subGroup(g,.88,.57,-1.45),board='#f6e2b0';
  box(hut,0,.66,0,1.46,1.32,1.3,board);
  for(const x of [-.69,.69])for(const z of [-.61,.61])box(hut,x,.66,z,.1,1.32,.1,palette.timber);
  const cover=roof(hut,1.96,1.76,1.24,.72,palette.skyDark,palette.sky,palette.ivory);
  for(const z of [-.65,.65])gable(hut,cover,.73,z,1.32,board);
  box(hut,-.3,.52,.66,.5,1,.05,palette.skyDark);rock(hut,-.14,.5,.7,.04,.04,.03,palette.honey);
  windowPane(hut,.34,.82,.66,.34,.38);
  box(hut,-.74,.76,0,.04,.5,.9,palette.window);box(hut,-.84,.48,0,.22,.06,1.02,palette.woodLight);
  for(let i=0;i<4;i++)box(hut,-1,1.08,-.45+i*.3,.62,.05,.3,i%2?palette.ivory:palette.coral).rotation.z=.42;
  cyl(hut,.75,.78,0,.26,.26,.08,10,palette.coral).rotation.z=Math.PI/2;
  cyl(hut,.77,.78,0,.13,.13,.08,10,board).rotation.z=Math.PI/2;
  for(const [dy,dz] of [[.195,0],[-.195,0],[0,.195],[0,-.195]])box(hut,.8,.78+dy,dz,.02,.13,.13,palette.ivory);
  // signal mast
  const mast=V(1.42,.57,-.36),truck=V(1.42,5.5,-.36);
  box(g,mast.x,.73,mast.z,.36,.32,.36,palette.stoneDark);
  beam(g,mast,V(mast.x,6.05,mast.z),.1,palette.timber);
  beam(g,V(mast.x-.95,4.85,mast.z),V(mast.x+.95,4.85,mast.z),.06,palette.wood);
  beam(g,V(mast.x-.7,4.85,mast.z),V(mast.x-.7,4.62,mast.z),.012,palette.iron);rock(g,mast.x-.7,4.48,mast.z,.16,.16,.16,palette.coral);
  beam(g,V(mast.x+.7,4.85,mast.z),V(mast.x+.7,4.66,mast.z),.012,palette.iron);cyl(g,mast.x+.7,4.48,mast.z,.02,.18,.36,6,palette.tealDark);
  flag(g,mast.x,5.62,mast.z,.8,palette.roof);
  lamp(g,-1.55,.57,-2.1,1);lamp(pier,1.45,.6,4.5,1.2);
  bunting(g,truck,V(-1.15,3.95-fall,4.5),8);bunting(g,truck,V(-1.55,1.92,-2.1),8,.25);
  // derrick on the T-head, swinging a crate out over open water, clear of the berthed mast
  const tip=V(-2.62,3.45,4.5);
  box(pier,-1.15,.76,4.5,.56,.3,.56,'#6a4a30');
  beam(pier,V(-1.15,.6,4.5),V(-1.15,3.98,4.5),.1,palette.timber);
  beam(pier,V(-1.15,1.2,4.5),tip,.075,palette.wood);beam(pier,V(-1.15,3.9,4.5),tip,.02,palette.ivory);
  rock(pier,tip.x,tip.y-.06,tip.z,.09,.09,.09,palette.iron);
  beam(pier,tip,V(tip.x,2,tip.z),.018,palette.ivory);crate(pier,tip.x,1.5,tip.z,.5);
  // cargo waiting on the quay and the pier
  crate(g,-1.05,.57,-1.3,.7);crate(g,-1,1.27,-1.34,.46);crate(g,-.3,.57,-1.9,.5);
  barrel(g,-1.3,.57,-.55,.8);barrel(pier,.62,.6,2.95,.7);sack(g,-.62,.57,-.62,.8);
  cyl(pier,-.2,.63,4.75,.3,.3,.06,10,palette.ivory);cyl(pier,-.2,.66,4.75,.13,.13,.06,10,'#c89152');
  const berth=wet(2.6,3.4)&&wet(2.6,7.2)&&wet(3.5,5.3)?[2.58,5.3,-Math.PI/2]:wet(-1.9,6.6)&&wet(1.9,6.6)&&wet(0,7.5)?[0,6.55,0]:null;
  if(berth) {
    const b=subGroup(g,berth[0],water,berth[1]);b.rotation.y=berth[2];b.updateMatrix();
    cyl(b,0,.05,0,1,1,1,12,'#cdeedd').scale.set(2.5,.03,1.25);
    vessel(b,1);
    beam(g,V(1.5,1-fall,5.02),V(1.8,.6,0).applyMatrix4(b.matrix),.02,palette.ivory);
  }
}
// Inland: a tapering stone watchtower with a battlemented wall-walk, a lit lantern
// room under a bell-cast teal spire, a corner turret, and banners down its flanks.
function tower(g) {
  const stone='#ecd3a0',shade='#cfb486',c8=Math.cos(Math.PI/8),t=subGroup(g,0,0,0);
  t.rotation.y=Math.PI/8;
  // With the octagon turned, flat walls face the door and the cardinal sides.
  const reach=y=>(1.66-.09*(y-.7))*c8;
  const face=(i,y,out=0)=>{
    const a=i*tau/8,r=reach(y)+out,f=subGroup(g,Math.sin(a)*r,y,Math.cos(a)*r);
    f.rotation.y=a;return f;
  };
  cyl(t,0,.2,0,2.04,2.2,.4,8,'#98957b');cyl(t,0,.55,0,1.82,1.94,.3,8,'#aeaa8d');
  cyl(t,0,2.7,0,1.3,1.66,4,8,stone);cyl(t,0,1.04,0,1.67,1.73,.68,8,shade);
  cyl(t,0,3.04,0,1.5,1.53,.17,8,palette.stoneLight);
  for(const [i,y,dx] of [[3,1.9,-.2],[3,3.6,.18],[5,2.5,.2],[5,3.55,-.15],[7,3.5,.15],[4,2,.2],[4,2.6,-.2],[0,4.46,-.18],[2,2.2,-.2],[6,2.3,.2],[1,1.9,0],[2,2.75,.22]])
    box(face(i,y,.01),dx,0,0,.38,.2,.07,(i+Math.round(y*10))%2?shade:tone(stone,.4));
  for(const [i,y] of [[3,2.6],[5,1.95],[3,4.2],[5,4.2],[7,4.15]]) {
    const slit=face(i,y,.012);
    box(slit,0,0,0,.22,.68,.06,palette.stoneLight);box(slit,0,0,.02,.09,.5,.06,palette.window);
  }
  // arched door with a lantern over it, and windows front and back
  box(g,0,1.36,1.5,1,1.36,.34,palette.stoneLight);cyl(g,0,2.02,1.5,.5,.5,.34,10,palette.stoneLight).rotation.x=Math.PI/2;
  box(g,0,1.3,1.64,.7,1.24,.1,palette.timber);cyl(g,0,1.9,1.64,.35,.35,.1,10,palette.timber).rotation.x=Math.PI/2;
  for(const y of [1.05,1.62])box(g,0,y,1.7,.7,.07,.02,palette.iron);
  rock(g,.2,1.32,1.71,.05,.05,.04,palette.honey);
  box(g,0,2.84,1.5,.06,.06,.4,palette.iron);box(g,0,2.68,1.66,.2,.24,.2,palette.honey);box(g,0,2.82,1.66,.25,.05,.25,palette.iron);
  windowPane(g,0,3.8,reach(3.8)+.02,.44,.72);windowPane(g,0,3.8,-reach(3.8)-.02,.44,.72,Math.PI);
  for(const i of [2,6]) {
    const banner=face(i,4.62,.2);
    beam(banner,V(-.46,0,0),V(.46,0,0),.04,palette.timber);
    quad(banner,V(-.36,-.03,0),V(.36,-.03,0),V(.36,-1.1,0),V(-.36,-1.1,0),palette.roof);
    tri(banner,[V(-.36,-1.1,0),V(0,-1.1,0),V(-.36,-1.42,0),V(.36,-1.1,0),V(0,-1.1,0),V(.36,-1.42,0)],palette.roof);
    quad(banner,V(0,-.3,.02),V(.2,-.56,.02),V(0,-.82,.02),V(-.2,-.56,.02),palette.honey);
  }
  // corner turret
  const tx=Math.SQRT1_2*1.52;
  cyl(g,tx,2.72,tx,.46,.1,.5,6,shade);cyl(g,tx,3.4,tx,.47,.47,.9,6,stone).rotation.y=Math.PI/12;
  cyl(g,tx,3.88,tx,.57,.53,.1,6,palette.tealDark);cyl(g,tx,4.32,tx,.03,.57,.8,6,palette.teal);
  const peep=subGroup(g,tx+.29,3.46,tx+.29);peep.rotation.y=Math.PI/4;box(peep,0,0,0,.2,.36,.06,palette.honey);
  for(const [y,dx,size] of [[1.62,.1,.44],[2.12,-.08,.36],[2.55,.12,.26]])rock(face(7,y,.03),dx,0,0,size,size*.9,.1,y>2?'#86b267':'#6f9f5b');
  rock(g,-2.1,.3,1.5,.5,.4,.45,palette.leaf);rock(g,-1.5,.22,2.05,.3,.24,.28,palette.leafLight);
  // corbelled wall-walk, battlements and the lit lantern room
  cyl(t,0,4.97,0,2.02,1.3,.54,8,shade);cyl(t,0,5.42,0,2.08,2.08,.36,8,stone);
  cyl(t,0,5.62,0,1.74,1.74,.06,8,palette.woodLight);
  cyl(t,0,6.2,0,1.4,1.36,1.24,8,palette.ivory);
  for(let i=0;i<8;i++) {
    const a=(i+.5)*tau/8,merlon=subGroup(t,Math.sin(a)*1.78,5.78,Math.cos(a)*1.78),pane=subGroup(t,Math.sin(a)*1.285,6.2,Math.cos(a)*1.285);
    merlon.rotation.y=pane.rotation.y=a;
    box(merlon,0,0,0,.74,.36,.28,stone);
    box(pane,0,0,0,.5,.72,.08,palette.timber);box(pane,0,-.02,.03,.36,.56,.07,palette.honey);box(pane,0,-.02,.07,.05,.56,.02,palette.timber);
  }
  cyl(t,0,6.9,0,1.62,1.56,.18,8,palette.tealDark);cyl(t,0,7.17,0,1.44,2.04,.42,8,palette.tealDark);
  cyl(t,0,8.04,0,.1,1.44,1.32,8,palette.teal);
  rock(g,0,8.72,0,.13,.13,.13,palette.honey);
  flag(g,0,8.64,0,1.0,palette.roofLight);
}
// Warehouse: a long plank barn under a gambrel roof with a vented cupola, sliding
// doors braced in cream, a loft hoist lifting a crate, and goods stacked outside.
function shed(g) {
  const plank='#dcae6c',seam='#b98651',dark='#4b3b2e',cream='#f4e3b3';
  const profile=[[-2.95,2.2],[-1.85,3.02],[0,3.44],[1.85,3.02],[2.95,2.2]];
  box(g,0,.25,0,5.56,.5,3.6,palette.stone);box(g,0,1.4,0,5.1,1.8,3.16,plank);
  for(const z of [-1.58,1.58])gable(g,profile,2.55,z,2.3,plank);
  for(let i=0;i<11;i++) {
    const x=-2.4+i*.48,top=Math.max(2.3,roofHeight(profile,x)-.17);
    for(const z of [-1.595,1.595])box(g,x,(.52+top)/2,z,.055,top-.52,.03,seam);
  }
  for(let i=0;i<7;i++)for(const x of [-2.565,2.565])box(g,x,1.4,-1.35+i*.45,.03,1.76,.055,seam);
  for(const x of [-2.5,2.5])for(const z of [-1.53,1.53])box(g,x,1.4,z,.2,1.84,.2,palette.timber);
  box(g,0,2.3,0,5.22,.12,3.28,palette.timber);
  roofSpan(g,profile,1.96,[palette.tealDark,'#2e695b','#3f8778',palette.teal],palette.woodLight);
  courses(g,profile,1.96,tone(palette.tealDark,-.25),2);
  beam(g,V(0,3.46,-2.01),V(0,3.46,2.01),.1,palette.woodLight);
  box(g,0,3.6,0,.9,.44,.9,cream);
  for(const side of [-1,1]){box(g,side*.455,3.6,0,.02,.26,.6,dark);box(g,0,3.6,side*.455,.6,.26,.02,dark);}
  cyl(g,0,3.98,0,.04,.8,.34,4,palette.tealDark).rotation.y=Math.PI/4;
  beam(g,V(0,4.1,0),V(0,4.46,0),.022,dark);box(g,.08,4.38,0,.36,.05,.02,palette.honey);
  // open bay between two sliding doors; a matching pair closes the back
  box(g,0,1.32,1.6,1.9,1.64,.05,dark);box(g,0,2.2,1.66,4.5,.1,.1,'#5c4a3a');
  for(const [x,z] of [[-1.56,1.66],[1.56,1.66],[-.58,-1.62],[.58,-1.62]]) {
    const leaf=subGroup(g,x,1.3,z);if(z<0)leaf.rotation.y=Math.PI;
    box(leaf,0,0,0,1.14,1.6,.08,palette.timber);
    for(const y of [-.72,.72])box(leaf,0,y,.05,1.14,.11,.03,cream);
    for(const dx of [-.52,.52])box(leaf,dx,0,.05,.1,1.6,.03,cream);
    for(const side of [-1,1])beam(leaf,V(-.47,-side*.67,.055),V(.47,side*.67,.055),.045,cream);
  }
  box(g,0,2.74,1.6,.86,.66,.05,cream);box(g,0,2.74,1.62,.66,.5,.05,dark);
  box(g,0,3.14,1.9,.13,.13,1,palette.timber);rock(g,0,3.05,2.3,.08,.08,.08,dark);
  beam(g,V(0,3.08,2.3),V(0,2.3,2.3),.02,cream);crate(g,0,1.84,2.3,.46);
  // loading step and stock
  box(g,0,.27,2.1,3.4,.46,.62,palette.wood);
  for(let i=0;i<7;i++)box(g,-1.5+i*.5,.5,2.1,.03,.02,.62,seam);
  crate(g,1.15,.5,2.08,.52);crate(g,2.15,0,2.05,.72);crate(g,2.12,.72,2.03,.48);
  barrel(g,-2.25,0,2.15,.9);barrel(g,-1.72,0,2.5,.78);sack(g,-1.2,.5,2.1,.9);sack(g,-.82,.5,2.22,.75);
  for(const z of [-.65,.55]){windowPane(g,2.56,1.5,z,.86,.55,true);windowPane(g,-2.56,1.5,z,.86,.55,-Math.PI/2);}
  for(const [x,y] of [[-2.96,.17],[-3.28,.17],[-3.12,.45]])cyl(g,x,y,-.2,.16,.16,1.7,7,x<-3.2||y>.4?'#b98a57':'#a57a4b').rotation.x=Math.PI/2;
}
// District marker: a plastered tower mill on a fieldstone plinth, a two-stage tiled
// cap, and four lattice sails wide enough to carry the silhouette from afar.
function mill(p) {
  const g=subGroup(decoration,p.x,ground,p.z),body='#f3dcab',c8=Math.cos(Math.PI/8),t=subGroup(g,0,0,0);
  g.rotation.y=.39;t.rotation.y=Math.PI/8;
  cyl(t,0,.2,0,2,2.14,.4,8,palette.stone);
  cyl(t,0,2.3,0,1.14,1.8,3.9,8,body);cyl(t,0,.86,0,1.74,1.86,.9,8,palette.stoneLight);
  cyl(t,0,2.62,0,1.44,1.47,.14,8,tone(body,-.14));
  cyl(t,0,4.33,0,1.3,1.2,.2,8,palette.timber);cyl(t,0,4.7,0,.92,1.38,.56,8,palette.roof);
  cyl(t,0,5.25,0,.08,.92,.56,8,palette.roofLight);rock(g,0,5.56,0,.11,.11,.11,palette.honey);
  // door, windows and a lantern by the step
  box(g,0,1.02,1.5,.92,1.36,.54,palette.stoneLight);cyl(g,0,1.7,1.5,.46,.46,.54,10,palette.stoneLight).rotation.x=Math.PI/2;
  box(g,0,1.02,1.75,.66,1.32,.08,palette.timber);cyl(g,0,1.68,1.75,.33,.33,.08,10,palette.timber).rotation.x=Math.PI/2;
  rock(g,.19,1.05,1.8,.05,.05,.04,palette.honey);box(g,0,.14,2.05,1.2,.2,.5,palette.stoneLight);
  windowPane(g,0,2.98,(1.8-.66*2.63/3.9)*c8+.02,.4,.5);
  windowPane(g,(1.8-.66*1.85/3.9)*c8+.02,2.2,0,.4,.5,true);windowPane(g,-(1.8-.66*1.85/3.9)*c8-.02,2.2,0,.4,.5,-Math.PI/2);
  const hub=1.9,rotor=subGroup(g,0,3.72,hub);rotor.rotation.z=.51;
  for(let i=0;i<4;i++) {
    const arm=subGroup(rotor,0,0,0);arm.rotation.z=i*Math.PI/2;
    box(arm,0,1.55,0,.13,3.1,.13,palette.timber);box(arm,.37,1.97,-.02,.6,2.1,.05,palette.ivory);
    box(arm,.69,1.97,0,.05,2.14,.07,palette.wood);
    for(let j=0;j<5;j++)box(arm,.37,.97+j*.5,.02,.66,.05,.06,palette.wood);
  }
  cyl(g,0,3.72,hub-.42,.15,.15,.84,8,palette.timber).rotation.x=Math.PI/2;
  cyl(g,0,3.72,hub+.1,.25,.25,.16,8,'#a57449').rotation.x=Math.PI/2;rock(g,0,3.72,hub+.2,.09,.09,.06,palette.honey);
  // The miller's yard: hay, flour sacks and a stretch of fence, wherever no road runs.
  const open=(x,z)=>{
    const q=V(x,0,z).applyAxisAngle(V(0,1,0),g.rotation.y).add(p);
    return !roads.some(road=>segmentDistance(q.x,q.z,road)<1.5);
  };
  if(open(2.15,1.75)&&open(2.75,1.05)&&open(2.45,2.5)) {
    cyl(g,2.15,.37,1.75,.37,.37,.52,9,'#e7c462').rotation.set(Math.PI/2,0,.5);
    cyl(g,2.75,.37,1.05,.37,.37,.52,9,'#dfb955').rotation.set(Math.PI/2,0,-.3);
    cyl(g,2.45,.26,2.5,.42,.42,.5,9,'#e7c462');
  }
  if(open(-1.05,2.05)&&open(-1.5,1.75)){sack(g,-1.05,0,2.05,.95);sack(g,-1.5,0,1.75,.8);sack(g,-1.2,.42,1.92,.7);}
  for(const [a,b] of [[V(-3.2,0,.9),V(-3.2,0,-1.9)],[V(-3.2,0,-1.9),V(-1.1,0,-3.1)]])
    if([0,.5,1].every(f=>open(a.x+(b.x-a.x)*f,a.z+(b.z-a.z)*f)))fence(g,a,b);
}
for(const d of domains) mill(pos(d));
// Town marker: a paved round with a roofed well, lanterns, a bench and the town flag.
for(const t of towns) {
  const p=pos(t),g=subGroup(decoration,p.x,ground,p.z);
  g.rotation.y=noise(`${t.uid}.plaza`)*tau;
  cyl(g,0,.1,0,1.92,2.04,.2,10,'#c0ab78');cyl(g,0,.24,0,1.52,1.6,.12,10,'#d9c692');
  cyl(g,0,.56,0,.62,.68,.56,8,palette.stone);cyl(g,0,.85,0,.47,.47,.02,8,'#6fb3ad');
  for(const x of [-.56,.56])beam(g,V(x,.84,0),V(x,1.78,0),.05,palette.timber);
  beam(g,V(-.56,1.5,0),V(.56,1.5,0),.045,palette.timber);
  beam(g,V(.1,1.5,0),V(.1,1.12,0),.012,palette.iron);cyl(g,.1,1.04,0,.1,.08,.16,6,palette.woodLight);
  cyl(g,0,2.06,0,.04,.98,.6,4,palette.roof).rotation.y=Math.PI/4;
  flag(g,0,2.3,0,1.0,palette.roof);
  lamp(g,-1.2,.3,-.95,1.1);lamp(g,1.2,.3,-.95,1.1);
  box(g,0,.48,1.18,.9,.07,.3,palette.woodLight);for(const x of [-.36,.36])box(g,x,.38,1.18,.07,.16,.26,palette.timber);
  for(const [x,z,c] of [[-1.25,.75,palette.coral],[1.25,.75,palette.honey]]) {
    cyl(g,x,.4,z,.2,.15,.22,6,palette.brick);rock(g,x,.58,z,.2,.15,.2,palette.leaf);rock(g,x+.05,.7,z,.08,.07,.08,c);
  }
}
bake(decoration);
bake(foam,flatWater).castShadow=false;

const buildings=new Map(), pickables=[], mapLabels=[];
const ringGeo=new THREE.RingGeometry(.87,1,32);ringGeo.rotateX(-Math.PI/2);
const ringMat=new THREE.MeshBasicMaterial({color:'#ffe49a',transparent:true,opacity:.88,depthWrite:false});
const selectedMat=new THREE.MeshBasicMaterial({color:'#fffbed',side:THREE.DoubleSide});
function underRing(radius,mat) {
  const m=new THREE.Mesh(ringGeo,mat);m.scale.setScalar(radius);m.visible=false;scene.add(m);return m;
}
const selection=underRing(1,selectedMat);
for(const el of elements) {
  const p=pos(el),g=new THREE.Group(),s=.73 + Math.sqrt(Math.max(0,Number(el.volume)||0))*.20;
  const parent=pos(el.parentUid)??center,away=V(p.x-parent.x,0,p.z-parent.z).normalize();
  const localTurn=el.biome==='harbor'?Math.atan2(away.x,away.z):.20+(noise(el.uid)-.5)*.95;
  g.position.set(p.x,ground+.08,p.z);g.rotation.y=localTurn;g.scale.set(s,s*(.94+.045*(Number(el.volume)||0)),s);
  ({shore:house,harbor:dock,inland:tower,warehouse:shed}[el.biome]??house)(g);
  const mat=lambert(),mesh=bake(g,mat);mesh.userData.element=el;scene.add(g);pickables.push(mesh);
  const front=el.biome==='harbor'?V(-away.z,0,away.x):V(Math.sin(localTurn),0,Math.cos(localTurn));
  const anchor=p.clone().addScaledVector(front,(el.biome==='harbor'?2.9:3.60)*s);anchor.y=ground+2.85*s;
  const halo=underRing((el.biome==='warehouse'?3.45:2.9)*s,ringMat);
  halo.position.set(p.x,ground+.12,p.z);
  buildings.set(el.uid,{el,mesh,mat,anchor,halo,s});
}
function addLabel(p,tag,name,style,lift,entity) {
  const node=document.createElement('span');node.className=`map-label ${style}`;
  const kind=document.createElement('small');kind.textContent=tag;node.append(kind,document.createTextNode(field(name)));
  $('labels').append(node);const entry={node,point:V(p.x,ground+.4,p.z),lift,entity};mapLabels.push(entry);return entry;
}
for(const d of domains)addLabel(pos(d),'区',d.title,'district',20,d);
for(const t of towns)addLabel(pos(t),'镇',t.title,'town',16,t);
const stopLabel=addLabel(center,'','','stop',48,null);
stopLabel.node.hidden=true;

function makeBroom() {
  const g=new THREE.Group();
  // The broom points along local +Z. Each part keeps its own color block so the
  // rider reads at a glance: straw bristles, a long handle with a lantern at the
  // nose, an indigo coat and hat, a face, and a red scarf streaming behind.
  const coat='#4f4a8c',coatDark='#3b376f',skin='#f3c391',hair='#7b482a',scarf=palette.coral,straw=palette.straw,wood='#7c5232',boot='#4a3526';
  const stick=subGroup(g,0,-.42,0);
  beam(stick,V(0,0,-1.12),V(0,0,1.7),.075,wood);rock(stick,0,0,1.72,.1,.1,.12,tone(wood,.3));
  cyl(stick,0,0,-1.6,.17,.5,1.1,7,tone(straw,-.22)).rotation.x=Math.PI/2;
  for(let i=0;i<8;i++) {
    const a=i*tau/8+.2,c=Math.cos(a),s=Math.sin(a);
    beam(stick,V(c*.13,s*.13,-1.02),V(c*.5,s*.5,-2.14-.14*(i%3)),.085,i%2?straw:tone(straw,.32));
  }
  cyl(stick,0,0,-1.08,.22,.22,.16,8,scarf).rotation.x=Math.PI/2;
  cyl(stick,0,0,-.94,.12,.2,.14,8,tone(wood,-.2)).rotation.x=Math.PI/2;
  beam(stick,V(0,-.02,1.58),V(0,-.3,1.58),.016,palette.iron);box(stick,0,-.42,1.58,.17,.2,.17,palette.honey);
  for(const y of [-.3,-.53])box(stick,0,y,1.58,.21,.04,.21,palette.iron);
  // legs astride the handle: breeches, striped stockings, boots
  for(const side of [-1,1]) {
    const hip=V(side*.17,-.3,-.16),knee=V(side*.36,-.5,.3),ankle=V(side*.37,-.98,.14);
    beam(g,hip,knee,.125,coatDark);beam(g,knee,ankle,.1,palette.ivory);
    for(const f of [.26,.6])beam(g,knee.clone().lerp(ankle,f),knee.clone().lerp(ankle,f+.17),.107,scarf);
    box(g,side*.37,-1.08,.21,.2,.2,.44,boot).rotation.x=.22;box(g,side*.37,-.97,.13,.23,.08,.24,tone(boot,.28));
  }
  // coat leaning into the flight, belt, and tails lifting behind
  cyl(g,0,.1,-.1,.25,.36,.84,7,coat).rotation.x=.2;cyl(g,0,-.27,-.2,.36,.46,.2,7,coatDark).rotation.x=.2;
  cyl(g,0,-.13,-.15,.345,.355,.09,7,palette.honey).rotation.x=.2;
  tri(g,[V(-.32,-.3,-.4),V(.32,-.3,-.4),V(.14,-.12,-1),V(-.32,-.3,-.4),V(.14,-.12,-1),V(-.16,-.2,-.88)],coatDark);
  // both hands on the handle
  for(const side of [-1,1]) {
    const shoulder=V(side*.3,.4,0),elbow=V(side*.37,.08,.34),hand=V(side*.1,-.33,.66);
    rock(g,shoulder.x*.94,shoulder.y+.02,shoulder.z,.13,.12,.13,coat);
    beam(g,shoulder,elbow,.1,coat);beam(g,elbow,hand,.09,coat);rock(g,hand.x,hand.y+.02,hand.z,.11,.1,.11,skin);
  }
  // head, hair and a floppy pointed hat tipped back off the face
  rock(g,0,.92,.1,.34,.35,.33,skin);rock(g,0,1.01,-.04,.37,.3,.35,hair);rock(g,0,.8,-.2,.3,.26,.2,hair);
  for(const side of [-1,1])box(g,side*.13,.95,.36,.06,.08,.04,'#33261f');
  for(const side of [-1,1])rock(g,side*.2,.84,.31,.06,.04,.03,'#ee9f86');
  cyl(g,0,1.17,0,.54,.56,.07,9,coatDark).rotation.x=-.16;
  cyl(g,0,1.4,-.04,.2,.36,.44,7,coat).rotation.x=-.2;
  cyl(g,0,1.78,-.24,.02,.2,.46,7,coat).rotation.x=-.75;
  cyl(g,0,1.25,-.01,.365,.375,.1,7,palette.honey).rotation.x=-.18;
  // scarf: a wrap at the neck and two tails snapping back in the slipstream
  cyl(g,0,.58,.02,.29,.31,.16,7,scarf).rotation.x=.2;
  quad(g,V(-.1,.68,-.22),V(-.17,.5,-.22),V(-.34,.62,-.86),V(-.24,.8,-.86),scarf);
  quad(g,V(-.24,.8,-.86),V(-.34,.62,-.86),V(-.18,.5,-1.44),V(-.08,.72,-1.44),tone(scarf,.2));
  quad(g,V(.08,.63,-.22),V(.16,.47,-.22),V(.32,.42,-.8),V(.22,.58,-.8),tone(scarf,-.12));
  tri(g,[V(.22,.58,-.8),V(.32,.42,-.8),V(.16,.36,-1.22)],scarf);
  bake(g);g.scale.setScalar(.86);scene.add(g);return g;
}
const broom=makeBroom();
let route=null,active=false,playing=false,progress=0,stopIndex=0,mode='overview',gaze='down',inspected=null,hovered=null;
let w=1,h=1,insetLeft=0,insetBottom=0,downSpan=80,sideSpan=80,span=80,routeLine=null,glide=null;
const downDir=V(.14,1,.2).normalize(),sideDir=V(1.35,.28,.48).normalize(),followDir=V(.12,1,.16).normalize();
const overviewFocus=V(center.x,ground+1,center.z), smoothedFocus=V(),aim=V(),targetCamera=V();
const markers=() => route?.stops.map(uid=>buildings.get(uid))??[];
function routePose(t) {
  const stops=markers();
  if(!stops.length) return {point:V(center.x,ground+3,center.z),direction:V(0,0,1),index:0};
  if(stops.length===1)return {point:stops[0].anchor.clone(),direction:V(0,0,1),index:0};
  const u=THREE.MathUtils.clamp(t,0,1)*(stops.length-1),i=Math.min(Math.floor(u),stops.length-2);
  const local=u-i;
  // A short hold at each end of a leg makes each declared stop perceptible.
  let f=THREE.MathUtils.clamp((local-.13)/.74,0,1);f=f*f*(3-2*f);
  const a=stops[i].anchor,b=stops[i+1].anchor;
  const direction=b.clone().sub(a);direction.y=0;direction.normalize();
  const bow=V(-direction.z,0,direction.x).multiplyScalar(i%2?-1.35:1.35);
  const point=a.clone().lerp(b,f).addScaledVector(bow,Math.sin(f*Math.PI));
  point.y+=Math.sin(f*Math.PI)*4.3;
  return {point,direction,index:f<.5?i:i+1};
}
function drawRoute() {
  if(routeLine){scene.remove(routeLine);routeLine.geometry.dispose();routeLine.material.dispose();routeLine=null;}
  if(!active||!route||route.stops.length<2)return;
  const points=[];const segments=(route.stops.length-1)*32;
  for(let i=0;i<=segments;i++)points.push(routePose(i/segments).point);
  const material=new THREE.LineDashedMaterial({color:'#fff3ae',dashSize:.79,gapSize:.56,transparent:true,opacity:.84});
  routeLine=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),material);
  routeLine.computeLineDistances();scene.add(routeLine);
}
function lightRoute() {
  const lit=new Set(active?route?.stops:[]);
  for(const {el,mesh,mat,halo} of buildings.values()){
    const on=lit.has(el.uid);mesh.material=mat;
    mat.emissive.setHex(on?0x24190b:0);halo.visible=on;
  }
  drawRoute();
}
function showDetail(el) {
  inspected=el;$('detail').hidden=!el;selection.visible=Boolean(el);
  if(!el)return;
  $('d-title').textContent=field(el.title);
  const kinds={element:'建筑',domain:'区',capability:'镇',project:'大陆'};
  const biomes={shore:'岸边',harbor:'港口',inland:'高塔',warehouse:'库房'};
  $('d-kind').textContent=[kinds[el.kind]??el.kind,biomes[el.biome]].filter(Boolean).join(' · ');
  $('d-summary').textContent=field(el.summary);$('d-path').textContent=field(el.path);
  const b=buildings.get(el.uid);selection.position.copy(b.halo.position);selection.position.y+=.04;
  selection.scale.setScalar(b.halo.scale.x*1.12);
}
const stopList=$('stops');
function setManifest() {
  stopList.replaceChildren();
  for(const [i,uid] of (route?.stops??[]).entries()) {
    const li=document.createElement('li'),n=document.createElement('span');
    n.className='stop-num';n.textContent=num(i+1);li.append(n,document.createTextNode(field(places.get(uid)?.title)));stopList.append(li);
  }
  $('manifest').hidden=!(route?.stops.length);
}
function updateStop() {
  const p=places.get(route?.stops[stopIndex]);
  $('scrub').setAttribute('aria-valuetext',p?field(p.title):'暂无站点');
  [...stopList.children].forEach((el,i)=>{el.classList.toggle('active',active&&i===stopIndex);if(active&&i===stopIndex)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');});
  if(!p)return;
  const at=pos(p);
  stopLabel.point.set(at.x,ground+.4,at.z);
  stopLabel.lift=52;
  const tag=document.createElement('small');tag.textContent=num(stopIndex+1);
  stopLabel.node.replaceChildren(tag,document.createTextNode(field(p.title)));
}
function updateTransport() {
  const state=!active?'待起飞':playing?'飞行中':progress>=1?'已抵达':'已暂停';
  const resumable=active&&!playing&&progress<1;
  $('state').textContent=state;$('state').classList.toggle('flying',playing);
  $('pause').disabled=!active||(!playing&&progress>=1);
  $('pause').setAttribute('aria-label',resumable?'继续':'暂停');
  $('pause').querySelector('use').setAttribute('href',resumable?'#i-play':'#i-pause');
}
function togglePause() {
  if(!active||progress>=1)return;
  playing=!playing;updateTransport();
}
function moveBroom(force=false) {
  const pose=routePose(progress);broom.position.copy(pose.point);
  broom.rotation.y=Math.atan2(pose.direction.x,pose.direction.z);
  if(stopIndex!==pose.index||force){stopIndex=pose.index;updateStop();}
  $('scrub').value=String(Math.round(progress*1000));
}
function revealMap() {
  if(!matchMedia('(max-width:760px)').matches)return;
  document.querySelector('.atlas').scrollTop=0;
}
function chooseRoam(candidate) {
  route=candidate||null;active=false;playing=false;progress=0;stopIndex=0;
  $('launch').disabled=!route;$('scrub').disabled=!route;$('replay').disabled=!route;
  setManifest();lightRoute();moveBroom(true);updateTransport();drawMinimap();
  if(mode==='follow'||gaze!=='down')settle('down');
}
function launch(candidate) {
  if(!candidate)return;
  route=candidate;active=true;playing=true;progress=0;glide=null;
  mode='follow';gaze='follow';controls.enabled=false;
  camera.zoom=1;hovered=null;showDetail(null);
  $('roams').value=route.action;updateViewButton();
  setManifest();lightRoute();moveBroom(true);updateTransport();drawMinimap();revealMap();
}
function updateProjection() {
  const halfH=span/2,units=span/h,halfW=w*units/2;
  const horizontal=insetLeft*units/2,vertical=insetBottom*units/2;
  camera.left=-halfW-horizontal;camera.right=halfW-horizontal;
  camera.top=halfH-vertical;camera.bottom=-halfH-vertical;camera.updateProjectionMatrix();
}
function spanFor(dir) {
  const side=V(dir.z,0,-dir.x).normalize(), up=dir.clone().cross(side).normalize();
  let mx=0,my=0;
  for(const p of coast) {
    const delta=p.clone().sub(overviewFocus);
    mx=Math.max(mx,Math.abs(delta.dot(side)));my=Math.max(my,Math.abs(delta.dot(up)));
  }
  const small=matchMedia('(max-width:760px)').matches;
  return Math.max(2*mx*h/Math.max(1,w-insetLeft)*(small?1.22:1.28),2*(my+8)*h/Math.max(1,h-insetBottom)*1.24);
}
function fit() {
  const small=matchMedia('(max-width:760px)').matches;
  w=Math.max(1,stage.clientWidth);h=Math.max(1,stage.clientHeight);
  renderer?.setSize(w,h,false);
  insetLeft=small?0:document.querySelector('.guide').getBoundingClientRect().right+12;
  insetBottom=small?0:document.querySelector('.timeline').getBoundingClientRect().height+24;
  downSpan=spanFor(downDir);sideSpan=spanFor(sideDir);
  if(mode==='overview'&&!glide)span=gaze==='side'?sideSpan:downSpan;
  updateProjection();updateScale();
}
function poseFor(name) {
  const dir=name==='side'?sideDir:downDir;
  const target=overviewFocus.clone();
  return {position:target.clone().addScaledVector(dir,156),target,span:name==='side'?sideSpan:downSpan,zoom:1};
}
function applyPose(pose) {
  camera.position.copy(pose.position);controls.target.copy(pose.target);
  span=pose.span;camera.zoom=pose.zoom;camera.lookAt(controls.target);updateProjection();
}
function releaseOrbit() {
  controls._sphericalDelta?.set(0,0,0);
  controls.enabled=true;controls.update();controls.saveState();
}
function settle(name) {
  glide=null;gaze=name;mode='overview';applyPose(poseFor(name));
  smoothedFocus.copy(overviewFocus);releaseOrbit();updateViewButton();
}
function glideTo(name) {
  glide={from:{position:camera.position.clone(),target:controls.target.clone(),span,zoom:camera.zoom},to:poseFor(name),t:0};
  gaze=name;mode='overview';controls.enabled=false;updateViewButton();
}
function updateViewButton() {
  const button=$('view');
  const next=gaze==='follow'?'#i-compass':gaze==='down'?'#i-side':active&&progress<1?'#i-flight':'#i-compass';
  button.querySelector('use').setAttribute('href',next);
  button.classList.toggle('is-side',gaze==='side');
  button.classList.toggle('is-follow',gaze==='follow');
  button.setAttribute('aria-label',gaze==='follow'?'切到俯视':gaze==='down'?'切到侧视':active&&progress<1?'回到飞行':'切到俯视');
}
function switchView() {
  if(mode==='follow'||gaze==='follow')glideTo('down');
  else if(gaze==='down')glideTo('side');
  else if(active&&progress<1){glide=null;mode='follow';gaze='follow';controls.enabled=false;updateViewButton();}
  else glideTo('down');
}
function resetView() {
  showDetail(null);glideTo('down');
}
function follow(dt,snap=false) {
  const b=buildings.get(route?.stops[stopIndex]);
  aim.copy(broom.position);aim.y=ground+2.4;
  if(b){const p=pos(b.el);aim.x=aim.x*.72+p.x*.28;aim.z=aim.z*.72+p.z*.28;}
  const k=snap?1:1-Math.exp(-dt*3.1);
  smoothedFocus.lerp(aim,k);
  targetCamera.copy(smoothedFocus).addScaledVector(followDir,96);camera.position.lerp(targetCamera,k);
  camera.lookAt(smoothedFocus);
  const followSpan=Math.max(86,104*h/Math.max(1,w-insetLeft),86*h/Math.max(1,h-insetBottom));
  span=THREE.MathUtils.lerp(span,followSpan,k);updateProjection();
}
function renderLabels() {
  const v=V(),placed=[];
  for(const item of mapLabels){
    const isStop=item===stopLabel;
    if(isStop?!active:mode==='follow'){item.node.hidden=true;continue;}
    v.copy(item.point).project(camera);
    if(v.z<-1||v.z>1){item.node.hidden=true;continue;}
    let x=(v.x+1)*w/2,y=(1-v.y)*h/2-(item.lift||16);
    const far=x<-w*.35||x>w*1.35||y<-h*.45||y>h*1.35;
    if(far){item.node.hidden=true;continue;}
    item.node.hidden=false;
    const boxW=item.node.offsetWidth||80,boxH=item.node.offsetHeight||22,pad=8;
    x=Math.min(Math.max(x,pad+boxW/2),w-pad-boxW/2);
    y=Math.min(Math.max(y,pad+boxH),h-pad);
    const tooClose=!isStop&&placed.some(p=>Math.abs(p.x-x)<74&&Math.abs(p.y-y)<22);
    if(tooClose){item.node.hidden=true;continue;}
    item.node.style.left=`${x.toFixed(1)}px`;item.node.style.top=`${y.toFixed(1)}px`;placed.push({x,y});
  }
}
function updateScale() {
  const unitsPerPx=(span/Math.max(.2,camera.zoom))/Math.max(1,h);
  const raw=unitsPerPx*88;
  const pow=10**Math.floor(Math.log10(Math.max(raw,1e-6)));
  const n=raw/pow,nice=(n<1.5?1:n<3.5?2:n<7.5?5:10)*pow;
  $('scale-bar').style.width=`${Math.max(28,nice/unitsPerPx).toFixed(1)}px`;
  $('scale-read').textContent=nice>=10?String(Math.round(nice)):nice.toFixed(1).replace(/\.0$/,'');
}
// Fixed north-up projection: the map uses world X/Z, never the main camera.
const mini=$('mini'),ctx=mini.getContext('2d');
const miniBounds=new THREE.Box3().setFromPoints(coast),miniCenter=miniBounds.getCenter(V());
const ms=Math.min(mini.width/(miniBounds.max.x-miniBounds.min.x+17),mini.height/(miniBounds.max.z-miniBounds.min.z+15));
const miniX=x=>mini.width/2+(x-miniCenter.x)*ms,miniY=z=>mini.height/2+(z-miniCenter.z)*ms;
function miniPath(points) {ctx.beginPath();points.forEach((v,i)=>ctx[i?'lineTo':'moveTo'](miniX(v.x),miniY(v.z)));}
function drawMinimap() {
  ctx.fillStyle='#b4dacf';ctx.fillRect(0,0,mini.width,mini.height);
  ctx.lineWidth=1;ctx.strokeStyle='#a5d0c3';
  for(let x=12;x<mini.width;x+=32){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,mini.height);ctx.stroke();}
  for(let y=10;y<mini.height;y+=32){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(mini.width,y);ctx.stroke();}
  miniPath(coast);ctx.closePath();ctx.strokeStyle='#e7e1ad';ctx.lineWidth=7;ctx.stroke();ctx.fillStyle='#94b87e';ctx.fill();ctx.strokeStyle='#719c70';ctx.lineWidth=1.4;ctx.stroke();
  for(const [a,b] of roads){miniPath([a,b]);ctx.strokeStyle='#d5cc98';ctx.lineWidth=1.5;ctx.stroke();}
  if(active){miniPath(markers().map(b=>b.anchor));ctx.strokeStyle='#b87a3e';ctx.lineWidth=2;ctx.stroke();}
  for(const b of buildings.values()){const p=pos(b.el);ctx.fillStyle=active&&!route.stops.includes(b.el.uid)?'#405b51':'#486e54';ctx.fillRect(miniX(p.x)-2.4,miniY(p.z)-2.4,4.8,4.8);}
  ctx.beginPath();ctx.arc(miniX(broom.position.x),miniY(broom.position.z),6,0,tau);ctx.fillStyle='#d97634';ctx.fill();ctx.strokeStyle='#fff9dc';ctx.lineWidth=2.6;ctx.stroke();
  ctx.fillStyle='#1d4a3e';ctx.font='700 11px sans-serif';ctx.fillText('北',mini.width/2-5,12);
}
const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
function hit(event) {
  const r=canvas.getBoundingClientRect();
  pointer.set((event.clientX-r.left)/r.width*2-1,-(event.clientY-r.top)/r.height*2+1);
  raycaster.setFromCamera(pointer,camera);return raycaster.intersectObjects(pickables,false)[0]?.object.userData.element??null;
}
let down=null;
canvas.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];});
canvas.addEventListener('pointercancel',()=>{down=null;});
canvas.addEventListener('pointerup',e=>{
  if(e.button===0&&down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<5)showDetail(hit(e));
  down=null;
});
canvas.addEventListener('pointermove',e=>{if(down||e.pointerType==='touch')return;hovered=hit(e);canvas.style.cursor=hovered?'pointer':mode==='overview'?'grab':'default';});
const groundPlane=new THREE.Plane(V(0,1,0),-ground),groundHit=V();
function zoomToward(point) {
  const next=Math.min(controls.maxZoom,camera.zoom*1.65);
  if(next<=camera.zoom+.02)return;
  if(mode==='follow'){camera.zoom=next;camera.updateProjectionMatrix();updateScale();return;}
  const ratio=camera.zoom/next;
  const target=controls.target.clone().lerp(point,1-ratio);target.y=controls.target.y;
  const offset=camera.position.clone().sub(controls.target);
  controls.target.copy(target);camera.position.copy(target).add(offset);
  camera.zoom=next;camera.lookAt(controls.target);camera.updateProjectionMatrix();
  controls._sphericalDelta?.set(0,0,0);controls.update();updateScale();
}
canvas.addEventListener('dblclick',e=>{
  if(hit(e))return;
  const r=canvas.getBoundingClientRect();
  pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);
  raycaster.setFromCamera(pointer,camera);
  if(raycaster.ray.intersectPlane(groundPlane,groundHit))zoomToward(groundHit);
});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'){showDetail(null);return;}
  if(e.repeat||(e.code!=='Space'&&e.key!==' '))return;
  const tag=document.activeElement?.tagName;
  if(tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA'||document.activeElement?.isContentEditable)return;
  e.preventDefault();togglePause();
});
const continentTitle=field(world.continent.title);
$('continent-title').textContent=continentTitle;
mountLibrary();
for(const roam of roams){const o=document.createElement('option');o.value=roam.action;o.textContent=roam.action;$('roams').append(o);}
$('roams').addEventListener('change',e=>{chooseRoam(roams.find(r=>r.action===e.target.value)||null);});
$('launch').addEventListener('click',()=>{if(route)launch(route);});
function mountLibrary() {
  const box=$('library-switch');
  if(!library?.projects?.length){box.hidden=true;return;}
  box.hidden=false;
  const projectSelect=$('project'),versionSelect=$('version');
  for(const project of library.projects){
    const option=document.createElement('option');
    option.value=project.id;option.textContent=project.title;projectSelect.append(option);
  }
  projectSelect.value=library.projectId;
  const fillVersions=()=>{
    const project=library.projects.find(item=>item.id===projectSelect.value);
    versionSelect.replaceChildren();
    for(const edition of project?.versions??[]){
      const option=document.createElement('option');
      option.value=String(edition.version);option.textContent=`v${edition.version}`;versionSelect.append(option);
    }
  };
  fillVersions();
  versionSelect.value=String(library.version);
  const openEdition=(projectId,version)=>{
    if(projectId===library.projectId&&version===library.version)return;
    const url=new URL(location.href);
    url.searchParams.set('project',projectId);url.searchParams.set('version',String(version));
    location.assign(url);
  };
  projectSelect.addEventListener('change',()=>{
    const project=library.projects.find(item=>item.id===projectSelect.value);
    const latest=project?.versions?.at(-1);
    if(latest)openEdition(project.id,latest.version);
  });
  versionSelect.addEventListener('change',()=>openEdition(projectSelect.value,Number(versionSelect.value)));
}
$('view').addEventListener('click',()=>{switchView();revealMap();});
$('pause').addEventListener('click',togglePause);
$('reset').addEventListener('click',()=>{resetView();revealMap();});
$('replay').addEventListener('click',()=>{if(route)launch(route);});
$('scrub').addEventListener('input',e=>{
  if(!route)return;
  const requested=Number(e.target.value)/1000;
  if(!active){launch(route);playing=false;}
  progress=requested;if(progress>=1)playing=false;
  moveBroom(true);if(mode==='follow')follow(0,true);updateTransport();drawMinimap();
});
for(const id of ['scrub','replay'])$(id).disabled=!route;
setManifest();moveBroom(true);updateTransport();fit();settle('down');drawMinimap();updateScale();
new ResizeObserver(fit).observe(stage);
let previousTime=performance.now(),lastMini=-1;
function frame(now) {
  const dt=Math.max(0,Math.min(.18,(now-previousTime)/1000));previousTime=now;
  if(playing&&route){
    progress=Math.min(1,progress+dt/(Math.max(1,route.stops.length-1)*5.4));
    moveBroom();
    if(progress>=1){playing=false;updateTransport();}
  }
  if(glide){
    glide.t=Math.min(1,glide.t+dt/.55);
    const k=glide.t*glide.t*(3-2*glide.t);
    applyPose({
      position:glide.from.position.clone().lerp(glide.to.position,k),
      target:glide.from.target.clone().lerp(glide.to.target,k),
      span:THREE.MathUtils.lerp(glide.from.span,glide.to.span,k),
      zoom:THREE.MathUtils.lerp(glide.from.zoom,glide.to.zoom,k),
    });
    if(glide.t>=1){applyPose(glide.to);glide=null;releaseOrbit();}
  }else if(mode==='follow')follow(dt);else controls.update();
  camera.updateMatrixWorld();renderLabels();updateScale();
  if(progress!==lastMini){drawMinimap();lastMini=progress;}
  renderer?.render(scene,camera);
}
renderer?.setAnimationLoop(frame);
if(!renderer)renderLabels();
