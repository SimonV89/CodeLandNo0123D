import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import fixture from '../world/fixture.json';
import { ground, tau, V } from './spatial.js';
import { skylineFit, streetLeg } from './metro-layout.js';
import { legPace, speedAt } from './flight-clock.js';
import { jumpTour, previousTour, renderSay, resolveTour, skipTour, spokenText, tickTour, typedText } from './tour.js';
import { brief, lotIndex, lotsNear, selectPassed } from './passings.js';
import './style.css';

const $ = (id) => document.getElementById(id);
function mountSceneSwitch() {
  const key='codeland-scene', url=new URL(location.href);
  let choice=url.searchParams.get('scene');
  try { choice ??= localStorage.getItem(key); } catch { /* Storage may be disabled. */ }
  const name=choice==='island'?'island':'metro';
  document.documentElement.dataset.scene=name;
  document.title=name==='metro'?'代码都市':'代码群岛';
  $('world').setAttribute('aria-label',name==='metro'?'可旋转的三维都市':'可旋转的三维大陆');
  for(const radio of $('scene-switch').querySelectorAll('input')) {
    radio.checked=radio.value===name;
    radio.addEventListener('change',()=>{
      if(!radio.checked)return;
      try { localStorage.setItem(key,radio.value);url.searchParams.delete('scene'); }
      catch { url.searchParams.set('scene',radio.value); }
      location.assign(url.href);
    });
  }
  return name==='metro';
}
const metro=mountSceneSwitch();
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

const num = (n) => String(n).padStart(2, '0');
const unknown = '未知';
const field = (value) => value == null || value === '' ? unknown : String(value);
const places = new Map(world.places.map((p) => [p.uid, p]));
const ofKind = (kind) => world.places.filter((p) => p.kind === kind);
const domains = ofKind('domain'), towns = ofKind('capability'), elements = ofKind('element');
const roams = world.roams.filter((r) => r.source === 'declared' && r.stops.length && r.stops.every((uid) => places.get(uid)?.kind === 'element'));
const scene = new THREE.Scene();
const makeScene = metro ? (await import('./metro.js')).createMetro : (await import('./island.js')).createIsland;
const model = makeScene({ continent: world.continent, domains, towns, elements }, scene);
const { positions, center, buildings, pickables, framePoints, vehicle } = model;
const pos = node => positions.get(typeof node === 'string' ? node : node.uid);
scene.background = new THREE.Color(metro ? '#121a28' : '#8acdc3');
const canvas=$('world'), stage=$('map-stage'), camera=new THREE.OrthographicCamera(-50,50,50,-50,.1,900);
const persp=new THREE.PerspectiveCamera(78,1,.15,900);
const viewDistance=metro?Math.max(100,model.bounds.getSize(V()).length()*1.25):156;
if(metro){
  camera.far=Math.max(900,viewDistance*3);
  scene.fog=new THREE.FogExp2('#121a28',.28/viewDistance);
}
let renderer;
try {
  renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  // Metro's shadow casters are static. A shuttle move need not redraw a city
  // of several thousand towers into the sun's shadow map.
  if(metro){renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;}
} catch { $('render-error').hidden=false; }
const controls=new OrbitControls(camera,canvas);
controls.enableDamping=true; controls.dampingFactor=.085; controls.enablePan=false;
controls.minPolarAngle=.12; controls.maxPolarAngle=Math.PI*.48; controls.minZoom=.65; controls.maxZoom=metro?64:3;
controls.zoomSpeed=metro?1.85:1;
controls.rotateSpeed=.55;
// A warmer key with a cooler sky fill: lit faces keep their color, shaded ones gain depth.
const sun=new THREE.DirectionalLight(metro?'#e7eef8':'#ffeec4',metro?2.05:2.3);
sun.position.copy(center).add(V(-48,94,46)); sun.target.position.copy(center);
sun.castShadow=true; sun.shadow.mapSize.set(2048,2048);
Object.assign(sun.shadow.camera,{left:-63,right:63,top:65,bottom:-65,near:1,far:240});
sun.shadow.normalBias=.06; sun.shadow.bias=-.00022;
if(metro){
  sun.position.copy(center).addScaledVector(V(-.7,1,.55).normalize(),viewDistance);
  const reach=viewDistance*.55;
  Object.assign(sun.shadow.camera,{left:-reach,right:reach,top:reach,bottom:-reach,far:viewDistance*2});
  sun.shadow.camera.updateProjectionMatrix();
}
scene.add(sun,sun.target,new THREE.HemisphereLight(metro?'#9eb8d4':'#f4f6e4',metro?'#3a2a22':'#b7d1b2',metro?1.15:1.9));

const mapLabels=[];
const labelMatrix=new THREE.Matrix4(), lastLabelMatrix=new THREE.Matrix4();
let labelsDirty=true,lastLabelMode;
const ringGeo=new THREE.RingGeometry(.87,1,32);ringGeo.rotateX(-Math.PI/2);
const selection=new THREE.Mesh(ringGeo,new THREE.MeshBasicMaterial({color:'#fffbed',side:THREE.DoubleSide}));
selection.visible=false;scene.add(selection);
function kindIcon(id, label) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('class','ico kind-ico'); svg.setAttribute('aria-label',label); svg.setAttribute('role','img');
  const use=document.createElementNS('http://www.w3.org/2000/svg','use'); use.setAttribute('href',`#${id}`); svg.append(use);
  return svg;
}
function addLabel(p,icon,name,style,lift,entity) {
  const node=document.createElement('span');node.className=`map-label ${style}`;
  if(icon)node.append(kindIcon(icon,style==='district'?'区':'镇'));
  node.append(document.createTextNode(field(name)));
  $('labels').append(node);const entry={node,point:V(p.x,ground+.4,p.z),lift,entity,role:style};mapLabels.push(entry);return entry;
}
for(const d of domains)addLabel(pos(d),'i-district',d.title,'district',20,d);
for(const t of towns)addLabel(pos(t),'i-town',t.title,'town',16,t);
const stopLabel=addLabel(center,'','','stop',48,null);
stopLabel.node.hidden=true;
const districtMode=metro&&domains.length>2;
let focusedDistrict=null;

let route=null,active=false,playing=false,progress=0,stopIndex=0,mode='overview',gaze='down',plannedGaze='overhead',flightPace='fast',inspected=null,hovered=null;
let tourState=null,tourGaze=null,tourNames=[],tourProblem=false;
const viewCamera = () => mode === 'cockpit' ? persp : camera;
let w=1,h=1,insetLeft=0,insetRight=0,insetBottom=0,downSpan=80,sideSpan=80,span=80,routeLine=null,glide=null;
const downDir=(metro?V(.44,1,.48):V(.14,1,.2)).normalize();
const sideDir=(metro?V(1.15,.49,.42):V(1.35,.28,.48)).normalize();
const followDir=(metro?V(.42,1,.54):V(.12,1,.16)).normalize();
const overviewFocus=metro?center.clone():V(center.x,ground+1,center.z), smoothedFocus=V(),aim=V(),targetCamera=V();
const cockpitPos=V(), cockpitLook=V(), forward=V(), toPoint=V(), projected=V();
const passRadius=metro?18:16;
const passSites=[...buildings.values()].map(b=>{
  const p=pos(b.el);
  return {uid:b.el.uid,x:p.x,z:p.z,y:b.anchor.y,title:field(b.el.title),summary:brief(b.el.summary,32)};
});
const passLots=lotIndex(passSites,32);
const passingCards=Array.from({length:3},()=>{
  const node=document.createElement('p');node.className='passing';node.hidden=true;
  const title=document.createElement('b'),text=document.createElement('span');
  node.append(title,text);$('passings').append(node);return {node,title,text};
});
let passingKey=null;
const skyline=metro?new Map([downDir,sideDir].map(dir=>[dir,skylineFit(model,dir)])):null;
let stops=[], legs=[], legFacts=[], routeLength=0;
function nearestSite(x, z) {
  let best=Infinity;
  for(const site of lotsNear(passLots,x,z,24)) best=Math.min(best,Math.hypot(site.x-x,site.z-z));
  return best;
}
function geometricPose(i, f) {
  const a=stops[i].anchor,b=stops[i+1].anchor;
  if(metro){
    if(a.equals(b))return {point:a.clone(),direction:V(0,0,1)};
    return {point:legs[i].getPoint(f),direction:legs[i].getTangent(f)};
  }
  const direction=b.clone().sub(a);direction.y=0;
  if(direction.lengthSq()<1e-8)direction.set(0,0,1);
  direction.normalize();
  const bow=V(-direction.z,0,direction.x).multiplyScalar(i%2?-1.35:1.35);
  const point=a.clone().lerp(b,f).addScaledVector(bow,Math.sin(f*Math.PI));
  point.y+=Math.sin(f*Math.PI)*4.3;
  return {point,direction};
}
function measureLegs() {
  legFacts=[];routeLength=0;
  if(stops.length<2)return;
  for(let i=0;i<stops.length-1;i++){
    const samples=[];
    let prev=geometricPose(i,0).point;
    for(let step=1;step<=12;step++){
      const point=geometricPose(i,step/12).point;
      const mid=prev.clone().lerp(point,.5);
      samples.push({distance:prev.distanceTo(point),nearest:nearestSite(mid.x,mid.z)});
      prev=point;
    }
    const pace=legPace(samples);
    legFacts.push({length:pace.length,factor:pace.factor,start:routeLength});
    routeLength+=pace.length;
  }
}
function setRoute(candidate) {
  if(route===candidate)return;
  route=candidate;
  stops=route?.stops.map(uid=>buildings.get(uid))??[];
  legs=metro?stops.slice(1).map((b,i)=>streetLeg(stops[i].anchor,b.anchor)):[];
  measureLegs();
}
function routePose(t) {
  if(!stops.length) return {point:V(center.x,ground+3,center.z),direction:V(0,0,1),index:0};
  if(stops.length===1||routeLength<=0)return {point:stops[0].anchor.clone(),direction:V(0,0,1),index:0,held:true};
  let remain=THREE.MathUtils.clamp(t,0,1)*routeLength,i=0;
  for(;i<legFacts.length-1&&remain>legFacts[i].length;i++) remain-=legFacts[i].length;
  const f=legFacts[i].length>0?THREE.MathUtils.clamp(remain/legFacts[i].length,0,1):0;
  const pose=geometricPose(i,f);
  const index=f<.5?i:i+1;
  const anchor=stops[index].anchor;
  const held=Math.hypot(pose.point.x-anchor.x,pose.point.z-anchor.z)<10;
  return {...pose,index,held};
}
function drawRoute() {
  if(routeLine){scene.remove(routeLine);routeLine.geometry.dispose();routeLine.material.dispose();routeLine=null;}
  if(!active||!route||route.stops.length<2)return;
  const points=metro?legs.flatMap(leg=>leg.getPoints(8)):[];
  if(!metro){const segments=(stops.length-1)*32;for(let i=0;i<=segments;i++)points.push(routePose(i/segments).point);}
  const material=new THREE.LineDashedMaterial({color:metro?'#c5dcdf':'#fff3ae',dashSize:.79,gapSize:.56,transparent:true,opacity:.84});
  routeLine=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),material);
  routeLine.computeLineDistances();scene.add(routeLine);
}
function lightRoute() {
  const lit=new Set(active?route?.stops:[]);
  if(!metro)for(const {el,mesh,mat,halo} of buildings.values()){
    const on=lit.has(el.uid);mesh.material=mat;
    mat.emissive.setHex(on?0x24190b:0);halo.visible=on;
  }
  drawRoute();
}
function showDetail(el) {
  inspected=el;$('detail').hidden=!el;selection.visible=Boolean(el);
  if(!el)return;
  $('d-title').textContent=field(el.title);
  const kindIds={element:'i-tower',domain:'i-district',capability:'i-town',project:'i-districts'};
  const kindNames={element:'建筑',domain:'区',capability:'镇',project:'大陆'};
  const biomes={shore:'岸边',harbor:'港口',inland:'高塔',warehouse:'库房'};
  const kindBox=$('d-kind'); kindBox.replaceChildren();
  if(kindIds[el.kind])kindBox.append(kindIcon(kindIds[el.kind],kindNames[el.kind]));
  if(!metro&&biomes[el.biome])kindBox.append(document.createTextNode(biomes[el.biome]));
  const chain=[];
  let parent=places.get(el.parentUid);
  while(parent&&chain.length<4){chain.unshift(parent);parent=places.get(parent.parentUid);}
  $('d-place').hidden=!chain.length;
  $('d-place').textContent=chain.map(item=>field(item.title)).join(' / ');
  $('d-summary').textContent=field(el.summary);
  const town=places.get(el.parentUid);
  const role=el.kind==='element'&&town?.summary?`它完成「${field(town.title)}」：${town.summary}`:'';
  $('d-role').hidden=!role;$('d-role').textContent=role;
  const files=Array.isArray(el.files)&&el.files.length?el.files:(el.path?[el.path]:[]);
  const box=$('d-files');
  box.replaceChildren();
  if(el.kind==='element'){
    const heading=document.createElement('p');
    heading.className='files-label';
    heading.textContent=files.length>1?'这些源码一起表达这件事':'对应的源码';
    box.append(heading);
    if(!files.length){
      const empty=document.createElement('p');empty.textContent='还没有记下源码路径。';box.append(empty);
    }else{
      const list=document.createElement('ul');
      for(const file of files){const li=document.createElement('li');li.textContent=file;list.append(li);}
      box.append(list);
    }
  }
  const b=buildings.get(el.uid);selection.position.copy(pos(el)).y=ground+.16;
  selection.scale.setScalar((b?.radius??(el.kind==='domain'?6:4.2))*1.12);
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
  labelsDirty=true;
  const p=places.get(route?.stops[stopIndex]);
  $('scrub').setAttribute('aria-valuetext',p?field(p.title):'暂无站点');
  [...stopList.children].forEach((el,i)=>{el.classList.toggle('active',active&&i===stopIndex);if(active&&i===stopIndex)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');});
  if(!p)return;
  const at=pos(p);
  stopLabel.point.set(at.x,metro?buildings.get(p.uid).anchor.y:ground+.4,at.z);
  stopLabel.lift=52;
  const tag=document.createElement('small');tag.textContent=num(stopIndex+1);
  stopLabel.node.replaceChildren(tag,document.createTextNode(field(p.title)));
}
function updateTransport() {
  if(tourState){
    const label=tourState.done?'导览结束':tourState.playing?'导览中':'导览已暂停';
    $('state').textContent=label;$('state').classList.toggle('flying',tourState.playing);
    $('pause').disabled=false;
    $('pause').setAttribute('aria-label',tourState.playing?'暂停':'继续');
    $('pause').querySelector('use').setAttribute('href',tourState.playing?'#i-pause':'#i-play');
    return;
  }
  const state=!active?'待起飞':playing?'飞行中':progress>=1?'已抵达':'已暂停';
  const resumable=active&&!playing&&progress<1;
  $('state').textContent=state;$('state').classList.toggle('flying',playing);
  $('pause').disabled=!active||(!playing&&progress>=1);
  $('pause').setAttribute('aria-label',resumable?'继续':'暂停');
  $('pause').querySelector('use').setAttribute('href',resumable?'#i-play':'#i-pause');
}
function togglePause() {
  if(tourState){
    if(tourState.done)replayTour();
    else tourState={...tourState,playing:!tourState.playing};
    paintTour();updateTransport();
    return;
  }
  if(!active||progress>=1)return;
  playing=!playing;updateTransport();
}
function moveVehicle(force=false) {
  const pose=routePose(progress);vehicle.position.copy(pose.point);
  vehicle.rotation.y=Math.atan2(pose.direction.x,pose.direction.z);
  if(metro)model.hold(active&&pose.held?route.stops[pose.index]:null);
  vehicle.visible=!tourState&&(!metro||stops.length>0);
  if(stopIndex!==pose.index||force){stopIndex=pose.index;updateStop();}
  $('scrub').value=String(Math.round(progress*1000));
}
function revealMap() {
  if(!matchMedia('(max-width:760px)').matches)return;
  document.querySelector('.atlas').scrollTop=0;
}
function chooseRoam(candidate) {
  if(tourState||tourProblem)dismissTour(false);
  setRoute(candidate||null);active=false;playing=false;progress=0;stopIndex=0;
  $('launch').disabled=!route;$('scrub').disabled=!route;$('replay').disabled=!route;
  setManifest();lightRoute();moveVehicle(true);updateTransport();drawMinimap();
  const leave=focusedDistrict;clearDistrictFocus();
  if(leave||mode==='follow'||mode==='cockpit'||gaze!=='down')settle('down');
  updateFlightGaze();
}
function launch(candidate) {
  if(!candidate)return;
  if(tourState||tourProblem)dismissTour(false);
  setRoute(candidate);active=true;playing=true;progress=0;glide=null;clearDistrictFocus();
  camera.zoom=1;hovered=null;showDetail(null);
  $('roams').value=route.action;updateViewButton();
  setManifest();lightRoute();moveVehicle(true);updateTransport();drawMinimap();revealMap();
  applyPlannedGaze(true);
  updateFlightGaze();
}
function updateProjection() {
  const halfH=span/2,units=span/h,halfW=w*units/2;
  const horizontal=(insetLeft-insetRight)*units/2,vertical=insetBottom*units/2;
  camera.left=-halfW-horizontal;camera.right=halfW-horizontal;
  camera.top=halfH-vertical;camera.bottom=-halfH-vertical;camera.updateProjectionMatrix();
}
function spanFor(dir) {
  if(metro){
    const {width,height}=skyline.get(dir);
    return Math.max(26,width*h/Math.max(1,w-insetLeft-insetRight),height*h/Math.max(1,h-insetBottom))*1.16;
  }
  const side=V(dir.z,0,-dir.x).normalize(), up=dir.clone().cross(side).normalize();
  let mx=0,my=0;
  for(const p of framePoints) {
    const delta=p.clone().sub(overviewFocus);
    mx=Math.max(mx,Math.abs(delta.dot(side)));my=Math.max(my,Math.abs(delta.dot(up)));
  }
  const small=matchMedia('(max-width:760px)').matches;
  return Math.max(2*mx*h/Math.max(1,w-insetLeft)*(small?1.22:1.28),2*(my+8)*h/Math.max(1,h-insetBottom)*1.24);
}
function fit() {
  labelsDirty=true;
  const small=matchMedia('(max-width:760px)').matches;
  w=Math.max(1,stage.clientWidth);h=Math.max(1,stage.clientHeight);
  renderer?.setSize(w,h,false);
  insetLeft=small?0:document.querySelector('.guide').getBoundingClientRect().right+12;
  insetRight=metro?(small?54:72):0;
  insetBottom=small?(metro?42:0):document.querySelector('.timeline').getBoundingClientRect().height+24;
  downSpan=spanFor(downDir);sideSpan=spanFor(sideDir);
  if(tourState){
    const pose=tourFrame();
    if(glide)glide.to=pose;else applyPose(pose);
  }else{
    if(mode==='overview'&&!glide)span=focusedDistrict&&gaze==='down'?districtPose(focusedDistrict).span:gaze==='side'?sideSpan:downSpan;
    if(glide)glide.to=focusedDistrict&&gaze==='down'?districtPose(focusedDistrict):poseFor(gaze);
  }
  persp.aspect=w/Math.max(1,h);persp.far=camera.far;persp.updateProjectionMatrix();
  updateProjection();updateScale();
}
function poseFor(name) {
  const dir=name==='side'?sideDir:downDir;
  const target=(metro?skyline.get(dir).target:overviewFocus).clone();
  return {position:target.clone().addScaledVector(dir,viewDistance),target,span:name==='side'?sideSpan:downSpan,zoom:1};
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
  const next=gaze==='follow'?'#i-compass':gaze==='down'?'#i-side':'#i-compass';
  button.querySelector('use').setAttribute('href',next);
  button.classList.toggle('is-side',gaze==='side');
  button.classList.toggle('is-follow',gaze==='follow');
  button.hidden=active||Boolean(tourState);
  button.setAttribute('aria-label',gaze==='down'?'切到侧视':'切到俯视');
}
function updateFlightGaze() {
  for(const button of $('flight-views').querySelectorAll('button')) button.setAttribute('aria-pressed',String(button.dataset.gaze===plannedGaze));
  for(const button of $('flight-pace').querySelectorAll('button')) button.setAttribute('aria-pressed',String(button.dataset.pace===flightPace));
  if(!active){passingKey=null;$('passings').hidden=true;}
}
function applyPlannedGaze(snap) {
  camera.zoom=1;
  if(plannedGaze==='god'){
    mode='overview';gaze='down';glide=null;applyPose(poseFor('down'));controls.enabled=true;
  }else if(plannedGaze==='cockpit'){
    mode='cockpit';gaze='cockpit';glide=null;controls.enabled=false;cockpit(0,!!snap);
  }else{
    mode='follow';gaze='follow';glide=null;controls.enabled=false;follow(0,!!snap);
  }
  vehicle.visible=!tourState&&(!metro||stops.length>0);
  updateViewButton();
}
function clearDistrictFocus() {
  focusedDistrict=null;
  for(const item of model.districts??[]) item.mesh.material.opacity=.15;
  $('district-back').hidden=true;labelsDirty=true;
}
function districtPose(uid) {
  const region=model.districts.find(item=>item.uid===uid);
  const target=V(region.cx,ground+6,region.cz);
  const side=V(downDir.z,0,-downDir.x).normalize(), up=downDir.clone().cross(side).normalize();
  let mx=0,my=0;
  for(const x of [-region.w/2,region.w/2]) for(const z of [-region.d/2,region.d/2]) for(const y of [0,36]){
    const delta=V(region.cx+x,ground+y,region.cz+z).sub(target);
    mx=Math.max(mx,Math.abs(delta.dot(side)));my=Math.max(my,Math.abs(delta.dot(up)));
  }
  const fitted=Math.max(26,2*mx*h/Math.max(1,w-insetLeft-insetRight),2*(my+4)*h/Math.max(1,h-insetBottom))*1.18;
  return {position:target.clone().addScaledVector(downDir,viewDistance),target,span:fitted,zoom:1};
}
function glideToPose(pose, name='down') {
  glide={from:{position:camera.position.clone(),target:controls.target.clone(),span,zoom:camera.zoom},to:pose,t:0};
  gaze=name;mode='overview';controls.enabled=false;updateViewButton();
}
function enterDistrict(uid) {
  if(!model.districts?.some(item=>item.uid===uid))return;
  focusedDistrict=uid;labelsDirty=true;showDetail(null);
  for(const item of model.districts) item.mesh.material.opacity=item.uid===uid?.38:.07;
  $('district-back').hidden=false;
  glideToPose(districtPose(uid));
}
function leaveDistrict() {
  clearDistrictFocus();settle('down');
}
function districtOf(node) {
  let cur=node; const seen=new Set();
  while(cur&&!seen.has(cur.uid)){
    seen.add(cur.uid);
    if(cur.kind==='domain')return cur;
    cur=places.get(cur.parentUid);
  }
  return null;
}
function switchView() {
  if(active||tourState)return;
  if(focusedDistrict)clearDistrictFocus();
  if(gaze==='down')glideTo('side');
  else glideTo('down');
}
function resetView() {
  if(tourState||tourProblem)dismissTour(false);
  showDetail(null);
  clearDistrictFocus();
  if(active){
    progress=0;playing=true;stopIndex=0;
    moveVehicle(true);applyPlannedGaze(true);updateTransport();drawMinimap();
    return;
  }
  glideTo('down');
}
function follow(dt,snap=false) {
  const b=buildings.get(route?.stops[stopIndex]);
  aim.copy(vehicle.position);if(!metro)aim.y=ground+2.4;
  if(b&&(!metro||vehicle.position.distanceTo(b.anchor)<10)){
    const p=pos(b.el);aim.x=aim.x*.72+p.x*.28;aim.z=aim.z*.72+p.z*.28;
  }
  const k=snap?1:1-Math.exp(-dt*3.1);
  smoothedFocus.lerp(aim,k);
  if(metro)smoothedFocus.sub(aim).clampLength(0,4).add(aim);
  targetCamera.copy(smoothedFocus).addScaledVector(followDir,96);
  if(metro)camera.position.copy(targetCamera);else camera.position.lerp(targetCamera,k);
  controls.target.copy(smoothedFocus);
  camera.lookAt(smoothedFocus);
  const followSpan=Math.max(86,104*h/Math.max(1,w-insetLeft),86*h/Math.max(1,h-insetBottom));
  span=THREE.MathUtils.lerp(span,followSpan,k);updateProjection();
}
function cockpit(dt,snap=false) {
  const pose=routePose(progress);
  const dir=V(pose.direction.x,0,pose.direction.z);
  if(dir.lengthSq()<1e-8)dir.set(0,0,1);
  dir.normalize();
  // Sit just behind the cabin so the vehicle stays in frame and the street stays ahead.
  const eye=pose.point.clone().addScaledVector(dir,metro?-7.6:-4.4);
  eye.y+=metro?2.5:1.8;
  const look=pose.point.clone().addScaledVector(dir,metro?14:8);
  look.y=pose.point.y+(metro?.4:.2);
  const k=snap?1:1-Math.exp(-dt*5.5);
  cockpitPos.lerp(eye,k);cockpitLook.lerp(look,k);
  persp.position.copy(cockpitPos);persp.up.set(0,1,0);persp.lookAt(cockpitLook);
}
function renderLabels() {
  const cam=viewCamera();
  if(metro){
    labelMatrix.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse);
    if(!labelsDirty&&mode===lastLabelMode&&labelMatrix.equals(lastLabelMatrix))return;
    lastLabelMatrix.copy(labelMatrix);lastLabelMode=mode;labelsDirty=false;
  }
  const v=V(),placed=[];
  for(const item of mapLabels){
    const isStop=item===stopLabel;
    if(isStop?!active:mode==='follow'||mode==='cockpit'){item.node.hidden=true;continue;}
    if(districtMode&&item.role==='town'&&item.entity?.parentUid!==focusedDistrict){item.node.hidden=true;continue;}
    if(districtMode&&item.role==='district'&&focusedDistrict&&item.entity?.uid!==focusedDistrict){item.node.hidden=true;continue;}
    v.copy(item.point).project(cam);
    if(v.z<-1||v.z>1){item.node.hidden=true;continue;}
    let x=(v.x+1)*w/2,y=(1-v.y)*h/2-(item.lift||16);
    const far=x<-w*.35||x>w*1.35||y<-h*.45||y>h*1.35;
    if(far){item.node.hidden=true;continue;}
    item.node.hidden=false;
    const boxW=item.node.offsetWidth||80,boxH=item.node.offsetHeight||22,pad=8;
    x=Math.min(Math.max(x,pad+boxW/2),w-pad-boxW/2);
    y=Math.min(Math.max(y,pad+boxH),h-pad);
    const tooClose=item.role!=='district'&&!isStop&&placed.some(p=>Math.abs(p.x-x)<74&&Math.abs(p.y-y)<22);
    if(tooClose){item.node.hidden=true;continue;}
    item.node.style.left=`${x.toFixed(1)}px`;item.node.style.top=`${y.toFixed(1)}px`;placed.push({x,y});
  }
}
function renderPassings() {
  const layer=$('passings');
  if(mode!=='cockpit'||!active){layer.hidden=true;passingKey=null;return;}
  layer.hidden=false;
  const pose=routePose(progress);
  const behind=metro?12:7;
  const picked=selectPassed(lotsNear(passLots,pose.point.x,pose.point.z,passRadius),pose.point,pose.direction,{radius:passRadius,behind,limit:3});
  const key=picked.map(site=>site.uid).join('|');
  if(key!==passingKey){
    passingKey=key;
    passingCards.forEach((card,i)=>{
      const site=picked[i];
      card.node.hidden=!site;
      if(!site)return;
      card.title.textContent=site.title;
      const line=site.summary&&site.summary!==site.title?site.summary:'';
      card.text.hidden=!line;card.text.textContent=line;
    });
  }
  persp.updateMatrixWorld();persp.getWorldDirection(forward);
  const rightX=-forward.z,rightZ=forward.x;
  let left=0,right=0;
  picked.forEach((site,i)=>{
    const card=passingCards[i];
    toPoint.set(site.x-persp.position.x,site.y-persp.position.y,site.z-persp.position.z);
    const along=toPoint.dot(forward);
    if(along<-behind){card.node.hidden=true;return;}
    card.node.hidden=false;
    const boxW=card.node.offsetWidth||180,boxH=card.node.offsetHeight||46;
    const minX=insetLeft+8+boxW/2,maxX=Math.max(minX,w-insetRight-8-boxW/2);
    const minY=52+boxH,maxY=Math.max(minY,h-insetBottom-8);
    let x,y;
    // A facade beside the cabin is outside the forward view. Keep its line on that edge.
    if(along<1.2){
      const side=toPoint.x*rightX+toPoint.z*rightZ;
      const stack=side>0?right++:left++;
      x=side>0?maxX:minX;y=Math.min(maxY,h*.42+stack*(boxH+8));
    }else{
      projected.set(site.x,site.y,site.z).project(persp);
      x=(projected.x+1)*w/2;y=(1-projected.y)*h/2;
      x=Math.min(Math.max(x,minX),maxX);y=Math.min(Math.max(y,minY),maxY);
    }
    card.node.style.left=`${x.toFixed(1)}px`;card.node.style.top=`${y.toFixed(1)}px`;
  });
}
function updateScale() {
  const unitsPerPx=mode==='cockpit'
    ?2*Math.tan(THREE.MathUtils.degToRad(persp.fov)/2)*Math.max(8,persp.position.distanceTo(cockpitLook))/Math.max(1,h)
    :(span/Math.max(.2,camera.zoom))/Math.max(1,h);
  const raw=unitsPerPx*128;
  const pow=10**Math.floor(Math.log10(Math.max(raw,1e-6)));
  const n=raw/pow,nice=(n<1.5?1:n<3.5?2:n<7.5?5:10)*pow;
  $('scale-bar').style.height=`${Math.max(36,Math.min(h*.34,nice/unitsPerPx)).toFixed(1)}px`;
  $('scale-read').textContent=nice>=10?String(Math.round(nice)):nice.toFixed(1).replace(/\.0$/,'');
}
// Fixed north-up projection: the map uses world X/Z, never the main camera.
const mini=$('mini'),ctx=mini.getContext('2d');
const miniBounds=new THREE.Box3().setFromPoints(framePoints),miniCenter=miniBounds.getCenter(V());
const ms=Math.min(mini.width/(miniBounds.max.x-miniBounds.min.x+17),mini.height/(miniBounds.max.z-miniBounds.min.z+15));
const miniX=x=>mini.width/2+(x-miniCenter.x)*ms,miniY=z=>mini.height/2+(z-miniCenter.z)*ms;
const miniBase=document.createElement('canvas');miniBase.width=mini.width;miniBase.height=mini.height;
let cachedRoute, cachedActive;
function paintMiniBase() {
  const c=miniBase.getContext('2d');
  const path=points=>{c.beginPath();points.forEach((v,i)=>c[i?'lineTo':'moveTo'](miniX(v.x),miniY(v.z)));};
  c.fillStyle=metro?'#34414e':'#b4dacf';c.fillRect(0,0,mini.width,mini.height);
  if(!metro){
    c.lineWidth=1;c.strokeStyle='#a5d0c3';
    for(let x=12;x<mini.width;x+=32){c.beginPath();c.moveTo(x,0);c.lineTo(x,mini.height);c.stroke();}
    for(let y=10;y<mini.height;y+=32){c.beginPath();c.moveTo(0,y);c.lineTo(mini.width,y);c.stroke();}
    path(framePoints);c.closePath();c.strokeStyle='#e7e1ad';c.lineWidth=7;c.stroke();c.fillStyle='#94b87e';c.fill();c.strokeStyle='#719c70';c.lineWidth=1.4;c.stroke();
  }
  c.strokeStyle=metro?'#64717e':'#d5cc98';c.lineWidth=metro?1:1.5;
  for(const road of model.roads){path(road);c.stroke();}
  if(active){
    path(metro?legs.flatMap(leg=>leg.getPoints(8)):stops.map(b=>b.anchor));
    c.strokeStyle=metro?'#a1cbd2':'#b87a3e';c.lineWidth=2;c.stroke();
  }
  const lit=new Set(active?route.stops:[]),mark=metro?THREE.MathUtils.clamp(ms*5,1,7):4.8;
  for(const b of buildings.values()){
    const p=pos(b.el);
    c.fillStyle=metro?(lit.has(b.el.uid)?'#deecee':'#b4a797'):(active&&!lit.has(b.el.uid)?'#405b51':'#486e54');
    c.fillRect(miniX(p.x)-mark/2,miniY(p.z)-mark/2,mark,mark);
  }
}
function drawMinimap() {
  if(cachedRoute!==route||cachedActive!==active){paintMiniBase();cachedRoute=route;cachedActive=active;}
  ctx.drawImage(miniBase,0,0);
  if(vehicle.visible){
    ctx.beginPath();ctx.arc(miniX(vehicle.position.x),miniY(vehicle.position.z),6,0,tau);
    ctx.fillStyle=metro?'#89bfc9':'#d97634';ctx.fill();ctx.strokeStyle=metro?'#f0f3ed':'#fff9dc';ctx.lineWidth=2.6;ctx.stroke();
  }
  ctx.fillStyle=metro?'#f1e4d1':'#1d4a3e';ctx.font='700 11px sans-serif';ctx.fillText('北',mini.width/2-5,12);
}
const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
function hit(event) {
  const r=canvas.getBoundingClientRect();
  pointer.set((event.clientX-r.left)/r.width*2-1,-(event.clientY-r.top)/r.height*2+1);
  raycaster.setFromCamera(pointer,viewCamera());
  const hit=raycaster.intersectObjects(pickables,false)[0];
  return hit?.object.userData.owners?.[hit.instanceId]??hit?.object.userData.element??null;
}
let down=null;
canvas.addEventListener('pointerdown',e=>{down=[e.clientX,e.clientY];});
canvas.addEventListener('pointercancel',()=>{down=null;});
canvas.addEventListener('pointerup',e=>{
  if(e.button===0&&down&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<5){
    const picked=hit(e);
    const district=districtMode&&!focusedDistrict&&!active&&!tourState?districtOf(picked):null;
    if(district)enterDistrict(district.uid);else showDetail(picked);
  }
  down=null;
});
canvas.addEventListener('pointermove',e=>{if(down||e.pointerType==='touch')return;hovered=hit(e);canvas.style.cursor=hovered?'pointer':mode==='overview'?'grab':'default';});
const groundPlane=new THREE.Plane(V(0,1,0),-ground),groundHit=V();
function zoomToward(point) {
  const next=Math.min(controls.maxZoom,camera.zoom*1.65);
  if(next<=camera.zoom+.02)return;
  if(mode==='follow'||mode==='cockpit'){
    if(mode==='follow'){camera.zoom=next;camera.updateProjectionMatrix();updateScale();}
    return;
  }
  const ratio=camera.zoom/next;
  const target=controls.target.clone().lerp(point,1-ratio);target.y=controls.target.y;
  const offset=camera.position.clone().sub(controls.target);
  controls.target.copy(target);camera.position.copy(target).add(offset);
  camera.zoom=next;camera.lookAt(controls.target);camera.updateProjectionMatrix();
  controls._sphericalDelta?.set(0,0,0);controls.update();updateScale();
}
canvas.addEventListener('dblclick',e=>{
  const r=canvas.getBoundingClientRect();
  pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);
  raycaster.setFromCamera(pointer,viewCamera());
  if(raycaster.ray.intersectPlane(groundPlane,groundHit))zoomToward(groundHit);
});
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'){if(inspected)showDetail(null);else if(focusedDistrict)leaveDistrict();return;}
  if(e.repeat||(e.code!=='Space'&&e.key!==' '))return;
  const tag=document.activeElement?.tagName;
  if(tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA'||document.activeElement?.isContentEditable)return;
  e.preventDefault();togglePause();
});
function tourFocus(step) {
  return places.get(step.focus.uid)||(step.focus.kind==='project'?world.continent:null);
}
function tourSubject(step) {
  const focus=tourFocus(step);
  const gaze=tourGaze||step.gaze;
  if(gaze!=='out'||!focus||focus.kind==='project'||focus.kind==='domain')return gaze==='out'?world.continent:focus;
  return places.get(focus.parentUid)||world.continent;
}
function tourMembers(subject) {
  if(!subject||subject.kind==='project')return elements;
  if(subject.kind==='element')return [subject];
  const wanted=new Set([subject.uid]);
  let grew=true;
  while(grew){
    grew=false;
    for(const place of world.places){
      if(wanted.has(place.parentUid)&&!wanted.has(place.uid)){wanted.add(place.uid);grew=true;}
    }
  }
  const found=elements.filter(el=>wanted.has(el.uid));
  return found.length?found:[subject];
}
function tourFrame() {
  const step=tourState.steps[tourState.index];
  const gaze=tourGaze||step.gaze;
  const dir=gaze==='side'?sideDir:downDir;
  const box=new THREE.Box3();
  for(const node of tourMembers(tourSubject(step))){
    const p=pos(node);
    if(!p)continue;
    const building=buildings.get(node.uid);
    const radius=building?.radius??4;
    const top=building?.anchor?building.anchor.y+(building.height||8):ground+8;
    box.expandByPoint(V(p.x-radius,ground,p.z-radius));
    box.expandByPoint(V(p.x+radius,top,p.z+radius));
  }
  if(box.isEmpty())return poseFor(gaze==='side'?'side':'down');
  const target=box.getCenter(V());
  target.y=ground+Math.min(18,Math.max(0,box.max.y-ground)*.35);
  const side=V(dir.z,0,-dir.x);
  if(side.lengthSq()<1e-8)side.set(1,0,0);
  side.normalize();
  const up=dir.clone().cross(side).normalize();
  let mx=0,my=0;
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
    const delta=V(x,y,z).sub(target);
    mx=Math.max(mx,Math.abs(delta.dot(side)));
    my=Math.max(my,Math.abs(delta.dot(up)));
  }
  const padding=gaze==='near'?1.08:1.24;
  const fitted=Math.max(gaze==='near'?14:22,2*mx*h/Math.max(1,w-insetLeft-insetRight),2*(my+3)*h/Math.max(1,h-insetBottom))*padding;
  return {position:target.clone().addScaledVector(dir,viewDistance),target,span:fitted,zoom:1};
}
function markTourSubject() {
  const step=tourState.steps[tourState.index];
  const framed=tourSubject(step);
  const domain=framed?.kind==='domain'?framed:framed?.kind==='project'?null:districtOf(framed);
  if(model.districts){
    if(domain&&model.districts.some(item=>item.uid===domain.uid)){
      focusedDistrict=domain.uid;
      for(const item of model.districts)item.mesh.material.opacity=item.uid===domain.uid?.38:.07;
    }else{
      focusedDistrict=null;
      for(const item of model.districts)item.mesh.material.opacity=.15;
    }
    $('district-back').hidden=true;
  }
  const ring=step.focus.kind==='element'||step.focus.kind==='capability'?places.get(step.focus.uid):null;
  if(ring&&pos(ring)){
    selection.visible=true;
    selection.position.copy(pos(ring));selection.position.y=ground+.16;
    selection.scale.setScalar((buildings.get(ring.uid)?.radius??4.2)*(ring.kind==='element'?1.4:2.1));
  }else selection.visible=false;
  labelsDirty=true;
}
function paintTour() {
  const screen=$('tour-screen');
  if(!tourState){if(!tourProblem)screen.hidden=true;return;}
  screen.hidden=false;
  const step=tourState.steps[tourState.index];
  const place=tourFocus(step)||world.continent;
  const kindIds={element:'i-tower',domain:'i-district',capability:'i-town',project:'i-districts'};
  const kindNames={element:'建筑',domain:'区',capability:'镇',project:'大陆'};
  const kicker=$('tour-kicker');
  const marker=`${place.uid}:${tourState.index}`;
  if(kicker.dataset.step!==marker){
    kicker.dataset.step=marker;
    kicker.replaceChildren(kindIcon(kindIds[place.kind]||'i-districts',kindNames[place.kind]||'大陆'));
    kicker.append(document.createTextNode(`${kindNames[place.kind]||''}  ${num(tourState.index+1)} / ${num(tourState.steps.length)}`));
    $('tour-place').textContent=field(place.title);
  }
  const script=spokenText(step,tourState.voice);
  const text=typedText(script,tourState.elapsed);
  const say=$('tour-say');
  const typing=tourState.playing&&[...text].length<[...script].length;
  if(say.dataset.typed!==text||say.dataset.typing!==String(typing)){
    say.dataset.typed=text;say.dataset.typing=String(typing);
    say.innerHTML=renderSay(text);
    if(typing){const caret=document.createElement('i');caret.className='caret';say.append(caret);}
  }
  const outline=$('tour-outline');
  for(let i=0;i<outline.children.length;i++) outline.children[i].classList.toggle('is-current',i===tourState.index);
  for(const button of $('tour-voices').querySelectorAll('button')) button.setAttribute('aria-pressed',String(button.dataset.voice===(tourState.voice||'professional')));
  const gaze=tourGaze||step.gaze;
  for(const button of $('tour-gazes').querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.tourGaze===gaze));
  $('tour-prev').disabled=tourState.index===0&&tourState.elapsed===0&&!tourState.done;
  const pause=$('tour-pause');
  pause.hidden=false;pause.textContent=tourState.done?'重播':tourState.playing?'暂停':'继续';
  $('tour-gazes').hidden=false;$('tour-prev').hidden=false;$('tour-next').hidden=false;
}
function beginTourStep() {
  tourGaze=null;mode='overview';controls.enabled=false;vehicle.visible=false;
  markTourSubject();
  const gaze=(tourState.steps[tourState.index].gaze)==='side'?'side':'down';
  glideToPose(tourFrame(),gaze);
  paintTour();updateTransport();
}
function startTour(resolved) {
  tourProblem=false;
  playing=false;
  showDetail(null);
  tourState={title:resolved.title,steps:resolved.steps,index:0,elapsed:0,playing:true,done:false,voice:'professional'};
  fillTourOutline();
  beginTourStep();revealMap();
}
function fillTourOutline() {
  const list=$('tour-outline');
  list.replaceChildren();
  if(!tourState)return;
  tourState.steps.forEach((step,index)=>{
    const item=document.createElement('li');
    const button=document.createElement('button');
    button.type='button';
    const place=tourFocus(step);
    button.textContent=`${num(index+1)}  ${field(place?.title||step.focus?.title)}`;
    button.addEventListener('click',()=>{
      if(!tourState)return;
      tourState=jumpTour(tourState,index);
      beginTourStep();
    });
    item.append(button);
    list.append(item);
  });
}
function replayTour() {
  tourState={...tourState,index:0,elapsed:0,playing:true,done:false};
  beginTourStep();
}
function dismissTour(restore) {
  const had=tourState;
  tourState=null;tourGaze=null;tourProblem=false;
  $('tour-screen').hidden=true;
  $('tour-gazes').hidden=false;$('tour-pause').hidden=false;$('tour-prev').hidden=false;$('tour-next').hidden=false;
  selection.visible=false;
  if(model.districts){
    focusedDistrict=null;
    for(const item of model.districts)item.mesh.material.opacity=.15;
    $('district-back').hidden=true;labelsDirty=true;
  }
  if(!had)return;
  vehicle.visible=!metro||stops.length>0;
  if(!restore)return;
  if(active)applyPlannedGaze(true);else settle('down');
  updateTransport();
}
function showTourProblem(errors) {
  dismissTour(true);
  tourProblem=true;
  $('tour-screen').hidden=false;
  $('tour-kicker').textContent='导览';
  $('tour-place').textContent='脚本不能播放';
  $('tour-say').textContent=errors.join(' ');
  $('tour-outline').replaceChildren();
  $('tour-gazes').hidden=true;$('tour-pause').hidden=true;$('tour-prev').hidden=true;$('tour-next').hidden=true;
}
function playScript(script) {
  const resolved=resolveTour(script,world,tourNames);
  if(!resolved.ok){showTourProblem(resolved.errors);return;}
  startTour(resolved.tour);
}
async function loadTourList() {
  const select=$('tours');
  try {
    const [indexResponse,namesResponse]=await Promise.all([
      fetch('/tours/index.json',{cache:'no-store'}),
      fetch('/tours/names.json',{cache:'no-store'}),
    ]);
    if(namesResponse.ok){
      const names=await namesResponse.json();
      if(Array.isArray(names))tourNames=names;
    }
    const index=indexResponse.ok?await indexResponse.json():[];
    const mine=(Array.isArray(index)?index:[]).filter(item=>!item.projectUid||item.projectUid===world.continent.uid);
    for(const item of mine){
      const option=document.createElement('option');
      option.value=item.file;option.textContent=item.title||item.id;select.append(option);
    }
  }catch{ /* 没有导览目录时仍可载入一份脚本 */ }
  select.addEventListener('change',()=>{$('tour-start').disabled=!select.value;});
  $('tour-start').addEventListener('click',async()=>{
    if(!select.value)return;
    try{
      const response=await fetch(`/tours/${encodeURIComponent(select.value)}`,{cache:'no-store'});
      if(!response.ok){showTourProblem(['读不到这份导览。']);return;}
      playScript(await response.json());
    }catch{showTourProblem(['这份导览不是可读的 JSON。']);}
  });
  $('tour-load').addEventListener('click',()=>$('tour-file').click());
  $('tour-file').addEventListener('change',async()=>{
    const file=$('tour-file').files?.[0];
    $('tour-file').value='';
    if(!file)return;
    try{playScript(JSON.parse(await file.text()));}
    catch{showTourProblem(['这份脚本不是可读的 JSON。']);}
  });
  $('tour-pause').addEventListener('click',togglePause);
  $('tour-stop').addEventListener('click',()=>dismissTour(true));
  $('tour-next').addEventListener('click',()=>{
    if(!tourState)return;
    const next=skipTour(tourState);
    const stepped=next.index!==tourState.index;
    tourState=next;
    if(stepped&&!tourState.done)beginTourStep();
    else{paintTour();updateTransport();}
  });
  $('tour-prev').addEventListener('click',()=>{
    if(!tourState)return;
    tourState=previousTour(tourState);
    beginTourStep();
  });
  $('tour-gazes').addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button||!tourState)return;
    tourGaze=button.dataset.tourGaze;
    controls.enabled=false;
    markTourSubject();
    glideToPose(tourFrame(),tourGaze==='side'?'side':'down');
    paintTour();
  });
  $('tour-voices').addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button||!tourState)return;
    tourState={...tourState,voice:button.dataset.voice==='casual'?'casual':'professional',elapsed:0};
    const say=$('tour-say');
    delete say.dataset.typed;
    paintTour();
  });
  mountTourFrame();
}
function mountTourFrame() {
  const screen=$('tour-screen');
  const stage=$('map-stage');
  const pin=()=>{
    const rect=screen.getBoundingClientRect();
    const box=stage.getBoundingClientRect();
    screen.style.left=`${rect.left-box.left}px`;
    screen.style.top=`${rect.top-box.top}px`;
    screen.style.right='auto';
    screen.style.bottom='auto';
    screen.style.width=`${rect.width}px`;
    screen.style.height=`${rect.height}px`;
    return {box,width:rect.width,height:rect.height};
  };
  $('tour-drag').addEventListener('pointerdown',event=>{
    if(event.target.closest('button'))return;
    const origin=pin();
    const offsetX=event.clientX-(origin.box.left+Number.parseFloat(screen.style.left));
    const offsetY=event.clientY-(origin.box.top+Number.parseFloat(screen.style.top));
    const move=ev=>{
      const x=Math.min(Math.max(8,ev.clientX-origin.box.left-offsetX),Math.max(8,origin.box.width-origin.width-8));
      const y=Math.min(Math.max(8,ev.clientY-origin.box.top-offsetY),Math.max(8,origin.box.height-origin.height-8));
      screen.style.left=`${x}px`;
      screen.style.top=`${y}px`;
    };
    const end=()=>{
      $('tour-drag').removeEventListener('pointermove',move);
      $('tour-drag').removeEventListener('pointerup',end);
    };
    $('tour-drag').addEventListener('pointermove',move);
    $('tour-drag').addEventListener('pointerup',end);
  });
  $('tour-resize').addEventListener('pointerdown',event=>{
    event.preventDefault();
    const origin=pin();
    const startX=event.clientX,startY=event.clientY;
    const move=ev=>{
      const top=Number.parseFloat(screen.style.top)||0;
      const width=Math.min(Math.max(280,origin.width+ev.clientX-startX),origin.box.width-24);
      const height=Math.min(Math.max(220,origin.height+ev.clientY-startY),Math.max(220,origin.box.height-top-8));
      screen.style.width=`${width}px`;
      screen.style.height=`${height}px`;
    };
    const end=()=>{
      $('tour-resize').removeEventListener('pointermove',move);
      $('tour-resize').removeEventListener('pointerup',end);
    };
    $('tour-resize').addEventListener('pointermove',move);
    $('tour-resize').addEventListener('pointerup',end);
  });
}
const continentTitle=field(world.continent.title);
$('continent-title').textContent=continentTitle;
mountLibrary();
loadTourList();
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
$('flight-views').addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(!button)return;
  plannedGaze=button.dataset.gaze;updateFlightGaze();
  if(active)applyPlannedGaze(true);
});
$('flight-pace').addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(!button)return;
  flightPace=button.dataset.pace;updateFlightGaze();
});
$('district-back').addEventListener('click',()=>{if(focusedDistrict)leaveDistrict();});
$('pause').addEventListener('click',togglePause);
$('reset').addEventListener('click',()=>{resetView();revealMap();});
$('replay').addEventListener('click',()=>{if(route)launch(route);});
$('scrub').addEventListener('input',e=>{
  if(!route)return;
  const requested=Number(e.target.value)/1000;
  if(!active){launch(route);playing=false;}
  progress=requested;if(progress>=1)playing=false;
  moveVehicle(true);if(mode==='follow')follow(0,true);if(mode==='cockpit')cockpit(0,true);updateTransport();drawMinimap();
});
for(const id of ['scrub','replay'])$(id).disabled=!route;
setManifest();moveVehicle(true);updateTransport();fit();settle('down');drawMinimap();updateScale();updateFlightGaze();
new ResizeObserver(fit).observe(stage);
let previousTime=performance.now(),lastMini=-1;
function frame(now) {
  const dt=Math.max(0,Math.min(.18,(now-previousTime)/1000));previousTime=now;
  if(tourState?.playing){
    const next=tickTour(tourState,dt);
    const stepped=next.index!==tourState.index;
    tourState=next;
    if(stepped&&!tourState.done)beginTourStep();
    else paintTour();
    if(tourState.done)updateTransport();
  }
  if(playing&&route){
    let pace=1;
    if(stops.length<2||routeLength<=0)pace=routeLength>0?routeLength/5.4:1;
    else if(flightPace==='slow'&&routeLength>0){
      const distance=THREE.MathUtils.clamp(progress,0,1)*routeLength;
      let cursor=0,factor=1;
      for(const leg of legFacts){if(distance<=cursor+leg.length){factor=leg.factor;break;}cursor+=leg.length;}
      const poseNow=routePose(progress);
      pace=speedAt(nearestSite(poseNow.point.x,poseNow.point.z))/factor;
    }else if(flightPace==='fast'&&routeLength>0){
      const distance=THREE.MathUtils.clamp(progress,0,1)*routeLength;
      let cursor=0,leg=legFacts[0];
      for(const item of legFacts){if(distance<=cursor+item.length){leg=item;break;}cursor+=item.length;}
      pace=(leg?.length||1)/5.4;
    }
    progress=Math.min(1,progress+(pace*dt)/Math.max(routeLength,1));
    moveVehicle();
    if(progress>=1){playing=false;updateTransport();}
  }
  const cameraMoves=!tourState||tourState.playing;
  if(cameraMoves&&glide){
    glide.t=Math.min(1,glide.t+dt/.55);
    const k=glide.t*glide.t*(3-2*glide.t);
    applyPose({
      position:glide.from.position.clone().lerp(glide.to.position,k),
      target:glide.from.target.clone().lerp(glide.to.target,k),
      span:THREE.MathUtils.lerp(glide.from.span,glide.to.span,k),
      zoom:THREE.MathUtils.lerp(glide.from.zoom,glide.to.zoom,k),
    });
    if(glide.t>=1){applyPose(glide.to);glide=null;if(!tourState)releaseOrbit();}
  }else if(cameraMoves&&mode==='follow')follow(dt);else if(cameraMoves&&mode==='cockpit')cockpit(dt);else if(cameraMoves)controls.update();
  if(metro)model.cityLife?.(dt, camera.zoom);
  if(metro)vehicle.traverse(part=>{
    if(part.name==='rotor')part.rotation.y+=dt*16;
    if(part.name==='tail-rotor')part.rotation.x+=dt*22;
  });
  viewCamera().updateMatrixWorld();renderLabels();renderPassings();updateScale();
  if(progress!==lastMini){drawMinimap();lastMini=progress;}
  renderer?.render(scene,viewCamera());
}
renderer?.setAnimationLoop(frame);
if(!renderer)renderLabels();
