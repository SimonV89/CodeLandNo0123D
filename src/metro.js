import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELL, metroLayout } from './metro-layout.js';
import { ground, noise, V } from './spatial.js';

// Offices share circuits in runs of three bays. All the glazing, mullions,
// blinds and ceiling lights live on the same surface, including on setbacks.
function curtainWall(shaders) {
  const mat = new THREE.MeshStandardMaterial({ roughness: .26, metalness: .32 });
  mat.onBeforeCompile = shader => {
    shader.uniforms.uCityTime = { value: 0 };
    shaders.push(shader);
    shader.vertexShader = `varying vec3 vFacade;\nvarying vec3 vFace;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFacade = (instanceMatrix * vec4(position, 1.)).xyz;
        vFace = normal;`);
    shader.fragmentShader = `uniform float uCityTime;
      varying vec3 vFacade;
      varying vec3 vFace;
      float officeHash(vec2 p) {
        vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
        q += dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      ${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        bool sideWall = abs(vFace.x) > .5;
        float u = sideWall ? vFacade.z : vFacade.x;
        float street = floor((sideWall ? vFacade.x : vFacade.z)*.5);
        vec2 bay = vec2(u*.94, vFacade.y*.62);
        vec2 cell = floor(bay), f = fract(bay);
        vec2 aa = max(fwidth(bay), vec2(.001));
        vec2 glazing = smoothstep(vec2(.03,.09),vec2(.03,.09)+aa,min(f,1.-f));
        float face = 1.-abs(vFace.y);
        float detail = face*(1.-smoothstep(.2,.8,max(aa.x,aa.y)));
        float tenant = officeHash(vec2(floor(cell.x/3.)+street,cell.y));
        float desk = officeHash(cell+vec2(street,17.));
        float pane = glazing.x*glazing.y;
        float blinds = step(.58,desk)*(1.-smoothstep(.25,.68,f.y));
        float ceiling = smoothstep(.72,.76+aa.y,f.y)*(1.-smoothstep(.8,.84+aa.y,f.y));
        // A broad reflected skyline reads even after individual panes disappear.
        float horizon = .35+.65*smoothstep(3.,25.,vFacade.y+3.*sin(u*.52+street));
        diffuseColor.rgb += face*horizon*vec3(.02,.04,.07);
        diffuseColor.rgb *= mix(1.,mix(.42,.92+.16*desk,pane),detail);
        float occupied = step(.62,tenant)*step(.12,desk);
        float flicker = .82+.18*step(.985,fract(tenant+uCityTime*.17));
        float rain = smoothstep(.84,.93,fract(vFacade.y*.42-uCityTime*.35+officeHash(vec2(floor(u),9.))));
        vec3 officeLight = mix(vec3(.1,.55,.68),mix(vec3(.86,.4,.16),vec3(.78,.28,.58),step(.62,tenant)),step(.38,desk));
        float column = step(.4, officeHash(vec2(floor(u*.22)+street, 4.)));
        float story = .5+.5*step(.46, fract(vFacade.y*.28+street));
        vec3 farLit = face*(1.-detail)*column*story*officeLight;
        vec3 windows = detail*pane*occupied*flicker*(1.15+.7*ceiling-.18*blinds)*officeLight
                     + face*rain*vec3(.05,.1,.12)
                     + farLit*.85;`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += windows;');
  };
  return mat;
}

// Rooftop air handlers: two impellers behind concentric guards and louvred
// intakes. One box per plant, even when the chase camera can see the grille.
function plantHousing() {
  const mat = new THREE.MeshStandardMaterial({ roughness: .57, metalness: .42 });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = `varying vec2 vPanel;\nvarying float vLid;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPanel = uv; vLid = normal.y;`);
    shader.fragmentShader = `varying vec2 vPanel;\nvarying float vLid;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 fan = fract(vPanel*vec2(2.,1.))-.5;
        float radius = length(fan), aa = max(fwidth(vPanel.x)*2.,fwidth(vPanel.y));
        float rim = 1.-smoothstep(.36,.38+aa,radius);
        float guard = .5+.5*cos(radius*92.);
        float vanes = .5+.5*cos(6.*atan(fan.y,fan.x+.00001)+radius*8.);
        float intake = .52+.25*cos(vPanel.y*44.);
        float relief = vLid>.5 ? mix(1.,.24+.32*guard+.14*vanes,rim) : intake;
        diffuseColor.rgb *= mix(.85,relief,1.-smoothstep(.025,.16,aa));`);
  };
  return mat;
}

// Wet asphalt. Lane dashes and curb lights are painted from the road's own
// axes, so a long avenue does not become hundreds of extra meshes.
function roadSurface(shaders) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .78, metalness: .04 });
  mat.onBeforeCompile = shader => {
    shader.uniforms.uCityTime = { value: 0 };
    shaders.push(shader);
    shader.vertexShader = `varying vec3 vLocal;\nvarying vec3 vWorld;\nvarying vec3 vScale;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLocal = position;
        vWorld = (instanceMatrix * vec4(position, 1.)).xyz;
        vScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));`);
    shader.fragmentShader = `uniform float uCityTime;
      varying vec3 vLocal;\nvarying vec3 vWorld;\nvarying vec3 vScale;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        bool alongX = vScale.x > vScale.z;
        float along = alongX ? vLocal.x : vLocal.z;
        float across = alongX ? vLocal.z : vLocal.x;
        float span = max(alongX ? vScale.x : vScale.z, .001);
        float aa = max(fwidth(across), .001);
        float wet = .55+.45*sin(vWorld.x*.41+vWorld.z*.17);
        diffuseColor.rgb = vec3(.15,.18,.23)*(.84+.16*wet);
        float laneA = 1.-smoothstep(.008,.02,abs(across-.16));
        float laneB = 1.-smoothstep(.008,.02,abs(across+.16));
        float flowA = fract(along*span*.12 - uCityTime*.26);
        float flowB = fract(along*span*.12 + uCityTime*.22);
        float dashA = smoothstep(.04,.1,flowA)*(1.-smoothstep(.28,.36,flowA));
        float dashB = smoothstep(.04,.1,flowB)*(1.-smoothstep(.28,.36,flowB));
        float curb = smoothstep(.4,.44,abs(across))*(1.-smoothstep(.48,.5+aa,abs(across)));
        vec3 go = vec3(.62,.78,.8);
        vec3 back = vec3(.78,.7,.58);
        diffuseColor.rgb = mix(diffuseColor.rgb, go, laneA*dashA*.65);
        diffuseColor.rgb = mix(diffuseColor.rgb, back, laneB*dashB*.6);
        vec3 curbLight = mix(vec3(.25,.82,.9), vec3(.95,.52,.18), step(.5,fract(floor(vWorld.x*.04)+floor(vWorld.z*.04)*.37)));
        diffuseColor.rgb = mix(diffuseColor.rgb, curbLight, curb*.75);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        bool alongX2 = vScale.x > vScale.z;
        float along2 = alongX2 ? vLocal.x : vLocal.z;
        float across2 = alongX2 ? vLocal.z : vLocal.x;
        float span2 = max(alongX2 ? vScale.x : vScale.z, .001);
        float laneA2 = 1.-smoothstep(.008,.02,abs(across2-.16));
        float laneB2 = 1.-smoothstep(.008,.02,abs(across2+.16));
        float flowA2 = fract(along2*span2*.12 - uCityTime*.26);
        float flowB2 = fract(along2*span2*.12 + uCityTime*.22);
        float dashA2 = smoothstep(.04,.1,flowA2)*(1.-smoothstep(.28,.36,flowA2));
        float dashB2 = smoothstep(.04,.1,flowB2)*(1.-smoothstep(.28,.36,flowB2));
        float curb2 = smoothstep(.4,.44,abs(across2))*(1.-smoothstep(.48,.5,abs(across2)));
        vec3 curbLight2 = mix(vec3(.2,.75,.86), vec3(.9,.46,.16), step(.5,fract(floor(vWorld.x*.04)+floor(vWorld.z*.04)*.37)));
        totalEmissiveRadiance += laneA2*dashA2*vec3(.25,.4,.42)*.22
          + laneB2*dashB2*vec3(.4,.32,.2)*.18
          + curb2*curbLight2*1.6;`);
  };
  return mat;
}

const FAMILIES = [
  { glass: '#6ec4d6', clad: '#3f7d8c', bronze: '#c4a06a', accent: '#b8fbff', podium: '#245058' },
  { glass: '#d4a6e4', clad: '#7a508c', bronze: '#e0b08a', accent: '#ffc4ea', podium: '#4e3458' },
  { glass: '#7dcead', clad: '#2f7a5c', bronze: '#b7c4a4', accent: '#d4ffe8', podium: '#245444' },
  { glass: '#e0b48a', clad: '#a8643c', bronze: '#f0d0a8', accent: '#ffe0b0', podium: '#5c3c28' },
  { glass: '#9eb8f4', clad: '#3e5c9a', bronze: '#b7c6e4', accent: '#d4e4ff', podium: '#2c3e64' },
  { glass: '#e89aaa', clad: '#8c4454', bronze: '#e0b0a8', accent: '#ffd0c8', podium: '#5c303c' },
];

function makeShuttle() {
  const craft = new THREE.Group();
  const metal = (color, roughness, metalness) => new THREE.MeshStandardMaterial({color,roughness,metalness});
  const hull = metal('#435564',.33,.58), frame = metal('#202e39',.42,.5);
  const alloy = metal('#9aa8ad',.32,.67), brass = metal('#bc9061',.39,.54);
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#6faabd', emissive: '#102d38', roughness: .12, metalness: .18,
    clearcoat: 1, transparent: true, opacity: .64, depthWrite: false,
  });
  const cyan = new THREE.MeshBasicMaterial({color:'#83e7ec'});
  const amber = new THREE.MeshBasicMaterial({color:'#ffc17c'});

  // Bake rigid fittings together by finish. Only the two rotor assemblies move.
  const body = new Map(), blades = new Map();
  function paint(material, geometry, bin = body) {
    if (!bin.has(material)) bin.set(material, []);
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.deleteAttribute('uv');
    bin.get(material).push(g);
  }
  function assemble(group, bin) {
    for (const [material, pieces] of bin) group.add(new THREE.Mesh(mergeGeometries(pieces),material));
  }
  function box(mat,x,y,z,w,h,d) {
    paint(mat,new THREE.BoxGeometry(w,h,d).translate(x,y,z));
  }
  function spar(mat,a,b,r1,r2=r1) {
    const axis = b.clone().sub(a), mid = a.clone().lerp(b,.5);
    paint(mat,new THREE.CylinderGeometry(r2,r1,axis.length(),12)
      .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0,1,0),axis.normalize()))
      .translate(mid.x,mid.y,mid.z));
  }
  function plate(points,thickness) {
    const shape = new THREE.Shape(points.map(([x,y])=>new THREE.Vector2(x,y)));
    return new THREE.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:false}).translate(0,0,-thickness/2);
  }

  // Coachbuilt shell, from tail to nose (+Z). Inset panes leave actual metal
  // window reveals; the rear quarter glazing exposes the illuminated cabin.
  const rings = [
    [-.98,.16,-.14,.02,.14],[-.72,.47,-.25,.04,.33],[-.37,.59,-.34,.04,.47],
    [.40,.63,-.38,.03,.53],[.76,.59,-.35,.02,.49],[1.36,.40,-.23,-.01,.20],[1.59,.18,-.13,-.02,.04],
  ].map(([z,w,chin,sill,roof])=>[
    V(w,sill,z), V(w*.65,roof,z), V(-w*.65,roof,z), V(-w,sill,z),
    V(-w*.83,chin+.075,z),V(-w*.46,chin,z),V(w*.46,chin,z),V(w*.83,chin+.075,z),
  ]);
  const skin = new Map();
  function triangle(mat,a,b,c) {
    if(!skin.has(mat)) skin.set(mat,[]);
    for(const p of [a,b,c]) skin.get(mat).push(p.x,p.y,p.z);
  }
  function quad(mat,a,b,c,d) { triangle(mat,a,b,c); triangle(mat,a,c,d); }
  for(let i=0;i<rings.length-1;i++) for(let j=0;j<rings[i].length;j++) {
    const k=(j+1)%rings[i].length, a=rings[i][j], b=rings[i][k], c=rings[i+1][k], d=rings[i+1][j];
    if(j>=3 || i===0 || i===5 || (j===1 && (i===2 || i===3))) {
      quad(j<3 || j===5 ? frame : hull,a,b,c,d);
      continue;
    }
    const at = (u,v) => a.clone().lerp(b,u).lerp(d.clone().lerp(c,u),v);
    const A=at(.045,.044), B=at(.955,.044), C=at(.955,.956), D=at(.045,.956);
    quad(alloy,a,b,B,A); quad(frame,b,c,C,B); quad(alloy,c,d,D,C); quad(frame,d,a,A,D);
    quad(glass,A,B,C,D);
  }
  for(const [end,back] of [[rings[0],true],[rings.at(-1),false]]) for(let j=1;j<end.length-1;j++) {
    triangle(hull,end[0],end[back?j+1:j],end[back?j:j+1]);
  }
  for(const [mat,verts] of skin) {
    const g=new THREE.BufferGeometry().setAttribute('position',new THREE.Float32BufferAttribute(verts,3));
    g.computeVertexNormals(); paint(mat,g);
  }

  box(amber,0,.026,.29,1.08,.035,1.40); // cabin sill lighting
  box(frame,0,.07,.29,.98,.054,1.39);
  box(frame,0,.15,1.02,.68,.12,.20);
  box(cyan,0,.213,1.02,.44,.012,.095); // instrument display beneath the windscreen
  for (const side of [-1, 1]) {
    box(frame,side*.23,.21,.56,.27,.25,.13); // seats behind the windscreen
    spar(cyan,V(side*.593,.023,-.37),V(side*.632,.013,.40),.016);
    const x=side*.57;
    spar(alloy,V(x,-.57,-.72),V(x,-.57,.96),.037);
    spar(alloy,V(x,-.57,.96),V(x,-.46,1.20),.037,.028);
    for(const z of [-.40,.64]) spar(frame,V(side*.35,-.21,z-.08),V(x,-.56,z),.054,.037);
    // Exhaust lip and dark bore are both visible from the pursuit camera.
    const exhaustX=side*.30;
    spar(hull,V(exhaustX,.39,-.49),V(exhaustX,.49,.20),.115,.15);
    spar(brass,V(exhaustX,.39,-.50),V(exhaustX,.39,-.54),.116);
    spar(frame,V(exhaustX,.39,-.543),V(exhaustX,.39,-.548),.082);
  }
  spar(hull,V(0,-.015,-.81),V(0,.24,-2.12),.19,.068);
  spar(alloy,V(0,.16,-.85),V(0,.30,-2.08),.026);
  // Profile plates start in XY. Rotate the fin into ZY and stabilizer into XZ.
  paint(hull,plate([[-2.21,.68],[-2.06,.65],[-1.80,.22],[-1.92,.14],[-2.16,.22]],.085).rotateY(-Math.PI/2));
  paint(brass,plate([[-.44,-.13],[0,-.05],[.44,-.13],[.38,.05],[0,.14],[-.38,.05]],.04)
    .rotateX(Math.PI/2).translate(0,.24,-1.73));
  box(amber,0,.673,-2.16,.077,.034,.095);
  spar(alloy,V(0,.52,.06),V(0,.83,.06),.068,.042);
  spar(frame,V(0,.54,.06),V(0,.62,.06),.148,.105);
  spar(brass,V(0,.77,.06),V(0,.84,.06),.106);

  const rotor = new THREE.Group();
  rotor.name='rotor'; rotor.position.set(0,.85,.06);
  for(let i=0;i<4;i++) {
    const angle=Math.PI*(i/2+.11);
    const wing=(profile,t,y=0)=>plate(profile,t).rotateX(Math.PI/2).translate(0,y,0).rotateY(angle);
    paint(frame,wing([[.04,-.045],[.34,-.065],[1.47,-.065],[1.72,-.01],[1.68,.108],[.38,.11],[.16,.045]],.033),blades);
    paint(brass,wing([[1.51,-.053],[1.62,-.029],[1.62,.105],[1.51,.105]],.006,.018),blades);
  }
  assemble(rotor,blades); craft.add(rotor);
  // The tail blades are one mesh, with their geometry (not the pivot) turned
  // into the YZ plane so rotation.x always leaves the axle fixed.
  const tailBlades=[];
  for(let i=0;i<3;i++) tailBlades.push(
    plate([[0,-.034],[.24,-.042],[.35,-.075],[.35,.012],[.12,.040],[0,.032]],.022)
      .rotateY(-Math.PI/2).rotateX(i*Math.PI*2/3));
  const tailRotor=new THREE.Mesh(mergeGeometries(tailBlades),alloy);
  tailRotor.name='tail-rotor'; tailRotor.position.set(.13,.41,-2.02);
  spar(brass,V(.02,.41,-2.02),V(.158,.41,-2.02),.044);
  craft.add(tailRotor); assemble(craft,body);
  return craft;
}

export function createMetro(world, scene) {
  const { positions, specs, parcels, neighborhoods, bounds, sites } = metroLayout(world);
  const center = bounds.getCenter(V()), size = bounds.getSize(V()), framePoints = [];
  for (const x of [bounds.min.x,bounds.max.x]) for (const y of [bounds.min.y,bounds.max.y]) {
    for (const z of [bounds.min.z,bounds.max.z]) framePoints.push(V(x,y,z));
  }
  const buildings = new Map(), pickables = [], roads = [], lanes = [];
  const facadeShaders = [];
  const cube = new THREE.BoxGeometry(), crown = new THREE.ConeGeometry(.5, 1, 8);
  const materials = {
    glass: curtainWall(facadeShaders),
    stone: new THREE.MeshStandardMaterial({ roughness: .64, metalness: .12 }),
    clad: new THREE.MeshStandardMaterial({ roughness: .4, metalness: .52 }),
    bronze: new THREE.MeshStandardMaterial({ roughness: .39, metalness: .47 }),
    plant: plantHousing(),
    band: new THREE.MeshBasicMaterial(),
    lamp: new THREE.MeshBasicMaterial(),
    asphalt: roadSurface(facadeShaders),
  };
  const batches = new Map();
  // Spatial batches keep picking and follow-view culling local even for
  // thousands of towers; instance IDs still resolve to individual places.
  function add(node, type, color, x, y, z, w, h, d, geometry = cube) {
    const key = `${Math.floor(x/192)}:${Math.floor(z/192)}:${type}:${geometry.id}:${!!node}`;
    if (!batches.has(key)) batches.set(key, { type, geometry, parts: [] });
    const batch = batches.get(key), index = batch.parts.length;
    batch.parts.push({ node, color, x, y: ground+y, z, w, h, d });
    return { batch, index, color };
  }

  const pad = Math.max(480, size.length() * 2.5);
  const pavement = new THREE.Mesh(new THREE.PlaneGeometry(size.x+2*pad,size.z+2*pad),
    new THREE.MeshStandardMaterial({ color: '#171d24', roughness: .72, metalness: .08 }));
  pavement.material.onBeforeCompile = shader => {
    shader.uniforms.pavingLimits = {value:new THREE.Vector4(bounds.min.x,bounds.min.z,bounds.max.x,bounds.max.z)};
    shader.vertexShader = `varying vec2 vPaving;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPaving = (modelMatrix * vec4(position,1.)).xz;`);
    shader.fragmentShader = `varying vec2 vPaving;\nuniform vec4 pavingLimits;\n${shader.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 course = vPaving / vec2(5.,3.);
        vec2 tile = vec2(course.x + .5*mod(floor(course.y),2.),course.y);
        vec2 seam = min(fract(tile),1.-fract(tile));
        vec2 aa = max(fwidth(course),vec2(.001));
        vec2 slab = smoothstep(vec2(.006),vec2(.006)+aa,seam);
        float detail = 1.-smoothstep(.12,.6,max(aa.x,aa.y));
        float damp = smoothstep(.1,1.3,sin(vPaving.x*.38+vPaving.y*.04)+sin(vPaving.y*.36));
        diffuseColor.rgb *= (1.-.18*damp)*mix(1.,.68+.32*slab.x*slab.y,detail);
        vec2 outside = max(pavingLimits.xy-vPaving,vPaving-pavingLimits.zw);
        float city = 1.-smoothstep(0.,10.,max(outside.x,outside.y));
        float inset = (1.-smoothstep(.016,.016+aa.y,seam.y))*(1.-smoothstep(.10,.10+aa.x,seam.x));
        diffuseColor.rgb += city*detail*inset*vec3(.025,.16,.17);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor -= .26*damp;');
  };
  pavement.rotation.x = -Math.PI/2; pavement.position.set(center.x,ground-.1,center.z);
  pavement.receiveShadow = true; scene.add(pavement);
  // Main avenues pass each district plaza. Block streets stop at their parcel edges.
  function avenue(x1,z1,x2,z2,width,major) {
    const horizontal = z1 === z2;
    const x=(x1+x2)/2, z=(z1+z2)/2, y=(major ? .04 : .012) + (horizontal ? .012 : 0);
    const length = horizontal ? Math.abs(x2-x1) : Math.abs(z2-z1);
    const walk = width + (major ? 1.7 : 1.15);
    add(null,'stone',major?'#3a322c':'#2e2926',x,y-.03,z,horizontal ? length : walk,.04,horizontal ? walk : length);
    add(null,'asphalt','#ffffff',x,y,z,horizontal ? length : width,.05,horizontal ? width : length);
    roads.push([V(x1,0,z1),V(x2,0,z2)]);
    if (length > 18) lanes.push({ a: V(x1,ground,z1), b: V(x2,ground,z2), width, major });
  }
  const xs = new Set(), zs = new Set();
  for (const d of world.domains) {
    const p = positions.get(d.uid);
    xs.add(p.x-CELL/2); zs.add(p.z-CELL/2);
  }
  for (const x of xs) avenue(x,bounds.min.z-22,x,bounds.max.z+22,4,true);
  for (const z of zs) avenue(bounds.min.x-22,z,bounds.max.x+22,z,4,true);
  for (const n of neighborhoods) {
    const x0=n.x-CELL/2,z0=n.z-CELL/2;
    for (const x of n.blockXs) if(!xs.has(x)) avenue(x,z0,x,z0+n.d,3.8,false);
    for (const z of n.blockZs) if(!zs.has(z)) avenue(x0,z,x0+n.w,z,3.8,false);
  }
  for (const {origin,cols,rows} of parcels) {
    const x=origin.x-CELL/2, z=origin.z-CELL/2;
    for(let i=0;i<=cols;i++) avenue(x+i*CELL,z,x+i*CELL,z+rows*CELL,2.9,false);
    for(let i=0;i<=rows;i++) avenue(x,z+i*CELL,x+cols*CELL,z+i*CELL,2.9,false);
    // At the plaza entrance, reflective crossings meet recessed curb markers.
    for(let i=-2;i<=2;i++) {
      add(null,'stone','#a3a99f',origin.x+i*.65,.084,z,.30,.025,2.7);
      add(null,'stone','#a3a99f',x,.084,origin.z+i*.65,2.7,.025,.30);
    }
    for (const side of [-1,1])
      add(null,'lamp','#67acb1',origin.x+side*2,.09,z, .10,.035,1.55);
  }
  for (const node of [...world.domains,...world.towns]) {
    const {x,z}=positions.get(node.uid), district=node.kind==='domain', w=district?10:6.8;
    add(null,'stone','#414d57',x,.035,z,12.5,.09,11.8);
    for(const side of [-1,1]) add(null,'bronze','#867a65',x,.10,z+side*5.25,11.8,.08,.28);
    add(node,'stone','#58646c',x,.13,z,w,.26,w*.75);
    add(node,'stone','#75828a',x,.36,z,w-.55,.22,w*.75-.55);
    // Illuminated blades and an avenue directory identify each plaza.
    for(let i=0;i<(district?3:2);i++) {
      const height=(district?2.1:1.26)-i*.34, px=x-w*.25+i*.62;
      add(node,'bronze','#806d57',px,.48+height/2,z,.24,height,2.3);
      add(node,'lamp',district?'#e4b077':'#8fc5cb',px,.48+height,z,.16,.048,2.18);
    }
    add(node,'bronze','#364651',x+w*.21,1.05,z,1.1,1.16,.44);
    add(node,'lamp','#79aeb9',x+w*.21,1.17,z+.225,.83,.50,.024);
  }
  for (const el of world.elements) {
    const p = positions.get(el.uid), {w,d,h,style} = specs.get(el.uid);
    const family = FAMILIES[Math.floor(noise(`${el.uid}:family`) * FAMILIES.length)];
    const glass = family.glass, cladding = family.clad, bronze = family.bronze, accent = family.accent;
    const address = noise(`${el.uid}:tenant`);
    add(null,'stone',family.podium,p.x,.035,p.z,11.4,.09,10.6);
    add(null,'stone',family.podium,p.x,.11,p.z,w+1.6,.12,d+1.6);
    const part = (type,color,y,sx,sy,sz,dx=0,dz=0,geo=cube) =>
      add(el,type,color,p.x+dx,y,p.z+dz,sx,sy,sz,geo);
    const tier = (bottom,top,sx,sz) => {
      part('glass',glass,(top+bottom)*h/2,sx,(top-bottom)*h,sz);
      part('bronze',bronze,top*h-.13,sx+.14,.26,sz+.14);
    };
    part('clad',cladding,.39,w+.32,.78,d+.32);
    tier(.78/h,style===1?.56:style===2?.72:.94,w,d);
    // Recessed entry under a projecting metal canopy; the tenant's accent
    // repeats on the address fin and one cornice, not across the whole tower.
    part('bronze','#303e49',1.18,w*.53,1.45,.16,0,d/2+.06);
    part('lamp',accent,1.22,.11,.95,.045,-w*.16,d/2+.15);
    part('bronze',bronze,1.98,w*.65,.16,.8,0,d/2+.24);
    part('lamp',accent,1.96,w*.57,.045,.045,0,d/2+.65);
    if(style===0) { // Exchange: framed corners, paired fan grilles and a radio mast.
      for (const dx of [-1,1]) for (const dz of [-1,1])
        part('bronze',bronze,h*.47,.16,h*.94,.16,dx*(w/2-.04),dz*(d/2-.04));
      part('plant','#8b98a1',.96*h,w*.60,.04*h,d*.36,0,-d*.13);
      part('bronze','#acb3ae',.97*h,.09,.06*h,.09,w*.34,d*.27);
      part('lamp',accent,.94*h,w*.78,.09,.045,0,d/2+.09);
    } else if(style===1) { // Setback terraces.
      tier(.56,.8,w*.78,d*.82); tier(.8,.96,w*.54,d*.62);
      part('plant','#788891',.98*h,w*.39,.04*h,d*.24);
      for (const [level,sx,sz] of [[.56,w,d],[.8,w*.78,d*.82]])
        part('lamp',accent,h*level-.10,sx*.85,.075,.05,0,sz/2+.083);
    } else if(style===2) { // Lantern: louvred neck below the bronze spire.
      tier(.72,.83,w*.67,d*.68);
      for (const level of [.75,.79]) part('bronze',cladding,h*level,w*.72,.085,d*.73);
      part('lamp',accent,.827*h,w*.64,.12,d*.73);
      part('bronze','#8798a2',h*.915,w*.55,h*.17,d*.55,0,0,crown);
    } else { // Hotel: ribbed elevator core beside the long glazed face.
      part('clad',cladding,h*.5,w*.19,h,d+.12,-w*.39);
      for(const dx of [-.44,-.36])
        part('bronze','#84919a',h*.48,.10,h*.96,d+.21,w*dx);
      part('plant','#87959d',h*.97,w*.51,h*.06,d*.39,w*.10);
      part('lamp',accent,.92*h,w*.46,.10,.045,w*.12,d/2+.03);
    }
    if(address>.49) { // Projecting sign, with a vertical stroke and backlit louvers.
      const dx=w*.32, mid=h*.30, signH=Math.min(3.1,h*.22);
      part('bronze','#303e49',mid,.36,signH,.70,dx,d/2+.23);
      part('lamp',accent,mid,.13,signH*.77,.035,dx,d/2+.59);
      for(const row of [-1,0,1]) part('lamp',accent,mid+row*signH*.19,.39,.066,.40,dx,d/2+.28);
    }
    const band = part('band','#658b98',h*.48,w+.18,.32,d+.18);
    const beaconX=style===0?w*.34:style===3?-w*.39:0, beaconZ=style===0?d*.27:0;
    part('lamp','#ebbd87',h+.035,.18,.07,.17,beaconX,beaconZ);
    buildings.set(el.uid,{el,band,anchor:V(p.x,ground+h*.48,p.z+CELL/2),radius:Math.hypot(w,d)*.54,height:h,clad:family.clad});
  }
  const matrix = new THREE.Matrix4(), tint = new THREE.Color();
  for (const batch of batches.values()) {
    const {parts,type} = batch;
    const mesh = new THREE.InstancedMesh(batch.geometry,materials[type],parts.length);
    const owners = [];
    parts.forEach(({node,color,x,y,z,w,h,d},i) => {
      mesh.setMatrixAt(i,matrix.makeScale(w,h,d).setPosition(x,y,z));
      mesh.setColorAt(i,tint.set(color));
      if(node) owners.push(node);
    });
    const solid = type!=='band' && type!=='lamp';
    mesh.castShadow = !!owners.length && solid; mesh.receiveShadow = solid;
    if(owners.length) { mesh.userData.owners=owners; pickables.push(mesh); }
    scene.add(mesh); batch.mesh=mesh; delete batch.parts;
  }
  let lit=null;
  function hold(uid) {
    const next=buildings.get(uid)?.band;
    if(next===lit) return;
    for(const [band,on] of [[lit,false],[next,true]]) if(band) {
      const {mesh}=band.batch;
      mesh.setColorAt(band.index,tint.set(on?'#e4ffff':band.color));
      mesh.instanceColor.needsUpdate=true;
    }
    lit=next;
  }
  const districts=[];
  if (world.domains.length>2) {
    const veil=['#7f97ab','#a08b72','#7d9a92','#8d84a3','#a07c74','#7390a0'];
    world.domains.forEach((domain,i)=>{
      const region=neighborhoods.find(item=>item.uid===domain.uid);
      if(!region) return;
      const mat=new THREE.MeshBasicMaterial({color:veil[i%veil.length],transparent:true,opacity:.15,depthWrite:false});
      mat.polygonOffset=true; mat.polygonOffsetFactor=-2; mat.polygonOffsetUnits=-2;
      mat.onBeforeCompile=shader=>{
        shader.vertexShader=`varying vec2 vDistrict;\n${shader.vertexShader}`.replace('#include <uv_vertex>','#include <uv_vertex>\nvDistrict=uv;');
        shader.fragmentShader=`varying vec2 vDistrict;\n${shader.fragmentShader}`.replace('#include <color_fragment>',`#include <color_fragment>
          float rim=1.-smoothstep(0.,.018,min(min(vDistrict.x,1.-vDistrict.x),min(vDistrict.y,1.-vDistrict.y)));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.95,.9,.82),rim);
          diffuseColor.a=mix(diffuseColor.a,min(1.,diffuseColor.a+.5),rim);`);
      };
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(region.w,region.d),mat);
      mesh.rotation.x=-Math.PI/2;
      mesh.position.set(region.x-CELL/2+region.w/2, ground+.16, region.z-CELL/2+region.d/2);
      mesh.userData.element=domain;
      scene.add(mesh); pickables.push(mesh);
      districts.push({uid:domain.uid,mesh,cx:mesh.position.x,cz:mesh.position.z,w:region.w,d:region.d});
    });
  }
  const vehicle=makeShuttle(); scene.add(vehicle);
  const life = streetLife(lanes, bounds, facadeShaders, scene);
  return { positions, center, buildings, pickables, framePoints, roads, vehicle, hold, bounds, sites, districts, cityLife: life.tick, traffic: life.traffic };
}

const BODY = [1, 1, 1];
const GLASS = [.58, .84, .9];
const RUBBER = [.14, .15, .16];
const METAL = [.22, .25, .28];

function painted(geometry, color) {
  const colors = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < geometry.attributes.position.count; i++) {
    colors[i * 3] = color[0]; colors[i * 3 + 1] = color[1]; colors[i * 3 + 2] = color[2];
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function solidBox(w, h, d, x, y, z, color) {
  return painted(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
}

function solidWheel(x, y, z, radius) {
  const geometry = new THREE.CylinderGeometry(radius, radius, .1, 8);
  geometry.rotateZ(Math.PI / 2);
  geometry.translate(x, y, z);
  return painted(geometry, RUBBER);
}

const LAMP = [1, .97, .86];
const TAIL = [.86, .18, .16];

function vehicleParts(kind) {
  const wheel = (x, z, radius = .18) => solidWheel(x, radius, z, radius);
  const lamps = (z, y, reach) => [
    solidBox(.12, .08, .06, -reach, y, z, z > 0 ? LAMP : TAIL),
    solidBox(.12, .08, .06, reach, y, z, z > 0 ? LAMP : TAIL),
  ];
  if (kind === 'bike') {
    return {
      paint: mergeGeometries([
        solidBox(.08, .05, .82, 0, .38, 0, BODY),
        solidBox(.05, .34, .05, 0, .52, .2, BODY),
      ]),
      detail: mergeGeometries([
        solidBox(.2, .28, .16, 0, .66, -.06, [.93, .84, .72]),
        solidBox(.16, .16, .16, 0, .9, -.06, [.98, .86, .74]),
        wheel(0, .4, .18), wheel(0, -.38, .18),
      ]),
    };
  }
  if (kind === 'bus') {
    return {
      paint: mergeGeometries([solidBox(1.02, .78, 4.3, 0, .64, 0, BODY)]),
      detail: mergeGeometries([
        solidBox(.96, .32, 3.2, 0, 1.08, -.05, GLASS),
        solidBox(.16, .1, .08, 0, .7, 2.12, LAMP),
        ...lamps(-2.12, .55, .28),
        wheel(-.62, 1.4), wheel(.62, 1.4), wheel(-.62, -1.4), wheel(.62, -1.4),
      ]),
    };
  }
  if (kind === 'van') {
    return {
      paint: mergeGeometries([solidBox(.92, .64, 2.4, 0, .54, 0, BODY)]),
      detail: mergeGeometries([
        solidBox(.78, .32, .72, 0, .92, .55, GLASS),
        ...lamps(1.18, .4, .28), ...lamps(-1.18, .4, .28),
        wheel(-.58, .74), wheel(.58, .74), wheel(-.58, -.74), wheel(.58, -.74),
      ]),
    };
  }
  return {
    paint: mergeGeometries([solidBox(.82, .34, 1.9, 0, .38, 0, BODY)]),
    detail: mergeGeometries([
      solidBox(.7, .32, .84, 0, .66, -.06, GLASS),
      ...lamps(.94, .36, .26), ...lamps(-.94, .36, .26),
      wheel(-.52, .58), wheel(.52, .58), wheel(-.52, -.58), wheel(.52, -.58),
    ]),
  };
}

function personParts() {
  return {
    paint: mergeGeometries([
      solidBox(.1, .42, .12, -.08, .21, 0, BODY),
      solidBox(.1, .42, .12, .08, .21, 0, BODY),
      solidBox(.34, .38, .18, 0, .58, 0, BODY),
      solidBox(.08, .32, .08, -.22, .54, 0, BODY),
      solidBox(.08, .32, .08, .22, .54, 0, BODY),
    ]),
    detail: mergeGeometries([solidBox(.18, .18, .18, 0, .88, 0, [.98, .86, .74])]),
  };
}

function signalPole() {
  return mergeGeometries([
    solidBox(.09, 2.3, .09, 0, 1.15, 0, METAL),
    solidBox(.08, .08, .62, 0, 2.22, .24, METAL),
    solidBox(.18, .78, .16, 0, 2.16, .52, [.1, .12, .14]),
  ]);
}

function streetCrossings(lanes) {
  const horizontal = [], vertical = [];
  for (const lane of lanes) {
    const dx = Math.abs(lane.b.x - lane.a.x), dz = Math.abs(lane.b.z - lane.a.z);
    if (dx >= dz && dx > 12) horizontal.push(lane);
    else if (dz > 12) vertical.push(lane);
  }
  const found = [];
  for (const east of horizontal) {
    const z = (east.a.z + east.b.z) / 2;
    const x0 = Math.min(east.a.x, east.b.x), x1 = Math.max(east.a.x, east.b.x);
    for (const north of vertical) {
      const x = (north.a.x + north.b.x) / 2;
      const z0 = Math.min(north.a.z, north.b.z), z1 = Math.max(north.a.z, north.b.z);
      if (x <= x0 + 4 || x >= x1 - 4 || z <= z0 + 4 || z >= z1 - 4) continue;
      found.push({ x, z, major: !!(east.major && north.major) });
    }
  }
  found.sort((a, b) => Number(b.major) - Number(a.major) || a.x - b.x || a.z - b.z);
  const kept = [];
  for (const item of found) {
    if (kept.some((other) => Math.hypot(other.x - item.x, other.z - item.z) < 24)) continue;
    kept.push(item);
    if (kept.length >= 36) break;
  }
  return kept;
}

// Real vehicles, walkers and signal heads. Counts stay capped for a large vault.
// North-south traffic moves on green; the cross street waits. Nobody is a bare slab.
function streetLife(lanes, bounds, shaders, scene) {
  let lengthSum = 0;
  const roads = [];
  for (const lane of lanes) {
    const span = lane.a.distanceTo(lane.b);
    if (span <= 10) continue;
    roads.push(lane);
    lengthSum += span;
  }
  if (!roads.length) return { tick: () => {}, traffic: null };
  const carCount = Math.min(84, Math.max(28, Math.round(lengthSum / 42)));
  const personCount = Math.min(120, Math.max(24, Math.round(lengthSum / 28)));
  const kinds = [
    { name: 'bike', until: .14, speed: 2.4 },
    { name: 'bus', until: .26, speed: 1.15 },
    { name: 'van', until: .48, speed: 1.45 },
    { name: 'sedan', until: 1, speed: 1.85 },
  ];
  const paint = new THREE.MeshBasicMaterial({ vertexColors: true });
  const adopt = (geometry, count) => {
    const mesh = new THREE.InstancedMesh(geometry, paint, count);
    mesh.castShadow = false; mesh.receiveShadow = false; mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  };
  const meshes = new Map(kinds.map((kind) => {
    const parts = vehicleParts(kind.name);
    const shell = adopt(parts.paint, carCount);
    const trim = adopt(parts.detail, carCount);
    shell.count = 0; trim.count = 0;
    return [kind.name, { shell, trim }];
  }));
  const walker = personParts();
  const bodyMesh = adopt(walker.paint, personCount);
  const headMesh = adopt(walker.detail, personCount);
  const paints = ['#f4f7ff', '#e7c15a', '#3aa8c4', '#d85d78', '#7dba8c', '#d4894a', '#8e79b8'];
  const coats = ['#f3efe6', '#3f6f92', '#c98462', '#2f3b46', '#6d8f78', '#a85d78'];
  const tint = new THREE.Color();
  const marks = [];
  let cursor = 0;
  for (const lane of roads) { cursor += lane.a.distanceTo(lane.b); marks.push(cursor); }
  const pickLane = (salt) => {
    const mark = noise(salt) * lengthSum;
    const index = marks.findIndex((end) => end >= mark);
    return roads[index < 0 ? roads.length - 1 : index];
  };
  const fleet = Array.from({ length: carCount }, (_, i) => {
    const roll = i === 0 ? .8 : noise(`car-kind:${i}`);
    const kind = kinds.find((item) => roll < item.until) || kinds[3];
    const mesh = meshes.get(kind.name);
    const slot = mesh.shell.count;
    mesh.shell.count = mesh.trim.count = slot + 1;
    mesh.shell.setColorAt(slot, tint.set(paints[Math.floor(noise(`car-paint:${i}`) * paints.length)]));
    return {
      mesh, slot, kind: kind.name,
      lane: pickLane(`car-lane:${i}`),
      t: noise(`car-t:${i}`),
      speed: kind.speed * (.9 + noise(`car-pace:${i}`) * .25),
      side: noise(`car-side:${i}`) < .5 ? -1 : 1,
    };
  });
  for (const mesh of meshes.values()) if (mesh.shell.instanceColor) mesh.shell.instanceColor.needsUpdate = true;
  const crowd = Array.from({ length: personCount }, (_, i) => {
    bodyMesh.setColorAt(i, tint.set(coats[Math.floor(noise(`walk-coat:${i}`) * coats.length)]));
    return {
      lane: pickLane(`walk-lane:${i}`),
      t: noise(`walk-t:${i}`),
      speed: .55 + noise(`walk-pace:${i}`) * .35,
      side: noise(`walk-side:${i}`) < .5 ? -1 : 1,
    };
  });
  bodyMesh.instanceColor.needsUpdate = true;
  const signals = streetCrossings(lanes);
  let poleMesh = null, lampMesh = null;
  if (signals.length) {
    poleMesh = new THREE.InstancedMesh(signalPole(), paint, signals.length);
    lampMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(.1, .12, .06), new THREE.MeshBasicMaterial({ color: '#ffffff' }), signals.length * 3);
    poleMesh.frustumCulled = false; lampMesh.frustumCulled = false;
    poleMesh.castShadow = false; lampMesh.castShadow = false;
    scene.add(poleMesh, lampMesh);
  }
  const motes = driftingMotes(bounds, shaders, scene);
  const rig = new THREE.Object3D();
  function put(mesh, index, x, y, z, yaw) {
    rig.position.set(x, y, z); rig.rotation.set(0, yaw, 0); rig.scale.set(1, 1, 1); rig.updateMatrix();
    mesh.setMatrixAt(index, rig.matrix);
  }
  const cycle = 5.4;
  function northGoes(time) {
    return time % (cycle * 2) < cycle;
  }
  let clock = 0;
  const tick = (dt, zoom = 1) => {
    clock += dt;
    const view = Math.max(zoom, .7);
    for (const shader of shaders) if (shader.uniforms.uCityTime) shader.uniforms.uCityTime.value = clock;
    const north = northGoes(clock);
    const amber = (clock % cycle) > cycle - .7;
    if (poleMesh) {
      signals.forEach((signal, i) => put(poleMesh, i, signal.x + 1.7, ground, signal.z + 1.7, 0));
      const lit = north && amber ? 1 : north ? 2 : 0;
      const colors = ['#ff5a5a', '#ffb43b', '#3dde7a'];
      signals.forEach((signal, i) => {
        for (let lamp = 0; lamp < 3; lamp++) {
          lampMesh.setColorAt(i * 3 + lamp, tint.set(lamp === lit ? colors[lamp] : '#2a2422'));
          put(lampMesh, i * 3 + lamp, signal.x + 1.7, ground + 2.38 - lamp * .22, signal.z + 2.28, 0);
        }
      });
      poleMesh.instanceMatrix.needsUpdate = true;
      lampMesh.instanceMatrix.needsUpdate = true;
      lampMesh.instanceColor.needsUpdate = true;
    }
    for (const mesh of meshes.values()) {
      mesh.shell.instanceMatrix.needsUpdate = true;
      mesh.trim.instanceMatrix.needsUpdate = true;
    }
    fleet.forEach((car) => {
      const span = car.lane.b.clone().sub(car.lane.a); span.y = 0;
      const length = Math.max(span.length(), .001);
      const axis = span.multiplyScalar(1 / length);
      const moving = car.side > 0 ? axis : axis.clone().negate();
      const next = (car.t + dt * car.speed / length) % 1;
      const travelOf = (value) => (car.side > 0 ? value : 1 - value);
      const place = (value) => car.lane.a.clone().lerp(car.lane.b, travelOf(value)).addScaledVector(V(-axis.z, 0, axis.x), car.side * car.lane.width * .16);
      let point = place(next);
      const alongX = Math.abs(moving.x) >= Math.abs(moving.z);
      const waiting = (alongX ? north : !north) || amber;
      if (waiting && signals.some((signal) => {
        const dx = signal.x - point.x, dz = signal.z - point.z;
        const along = dx * moving.x + dz * moving.z;
        const side = Math.abs(dx * moving.z - dz * moving.x);
        return along > .4 && along < 4.4 && side < 2.6;
      })) point = place(car.t);
      else car.t = next;
      const yaw = Math.atan2(moving.x, moving.z);
      put(car.mesh.shell, car.slot, point.x, ground, point.z, yaw);
      put(car.mesh.trim, car.slot, point.x, ground, point.z, yaw);
    });
    crowd.forEach((person, i) => {
      const span = person.lane.b.clone().sub(person.lane.a); span.y = 0;
      const length = Math.max(span.length(), .001);
      person.t = (person.t + dt * person.speed / length) % 1;
      const travel = person.side > 0 ? person.t : 1 - person.t;
      const axis = span.multiplyScalar(1 / length);
      const point = person.lane.a.clone().lerp(person.lane.b, travel)
        .addScaledVector(V(-axis.z, 0, axis.x), person.side * (person.lane.width * .5 + .62));
      const step = Math.sin(clock * 5 + i) * .03;
      const yaw = Math.atan2(axis.x * person.side, axis.z * person.side);
      put(bodyMesh, i, point.x, ground + step, point.z, yaw);
      put(headMesh, i, point.x, ground + step, point.z, yaw);
    });
    bodyMesh.instanceMatrix.needsUpdate = true;
    headMesh.instanceMatrix.needsUpdate = true;
    motes.material.size = Math.min(5.5, 2.2 + view * .22);
    motes.position.y = Math.sin(clock * .4) * .35;
  };
  tick(0);
  const traffic = meshes.get('sedan').shell;
  return { tick, traffic };
}

function driftingMotes(bounds, shaders, scene) {
  const count = 420, positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
  const span = bounds.getSize(V()), origin = bounds.min;
  for (let i = 0; i < count; i++) {
    positions[i * 3] = origin.x + noise(`mote-x:${i}`) * (span.x + 30) - 15;
    positions[i * 3 + 1] = ground + 2 + noise(`mote-y:${i}`) * Math.max(16, span.y * .8);
    positions[i * 3 + 2] = origin.z + noise(`mote-z:${i}`) * (span.z + 30) - 15;
    const warm = noise(`mote-c:${i}`) > .7;
    colors[i * 3] = warm ? 1 : .4; colors[i * 3 + 1] = warm ? .58 : .84; colors[i * 3 + 2] = warm ? .32 : 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({ size: 2.8, vertexColors: true, transparent: true, opacity: .9, depthWrite: false, sizeAttenuation: false });
  material.onBeforeCompile = shader => {
    shader.uniforms.uCityTime = { value: 0 };
    shaders.push(shader);
    shader.vertexShader = `uniform float uCityTime;\n${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.y += sin(uCityTime * .65 + position.x * .12) * 1.15;
        transformed.x += sin(uCityTime * .22 + position.z * .08) * .7;`);
  };
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);
  return points;
}
